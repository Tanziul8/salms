from django.conf import settings
from django.db.models import Q
from django.utils import timezone
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from apps.accounts.models import User
from apps.core.audit import log_action, notify
from apps.core.files import stream_file
from apps.core.models import LibrarySettings, Notification
from apps.core.permissions import IsApprovedUser, has_capability

from .models import BlogComment, BlogPost, Publication, ReviewComment
from .serializers import BlogCommentSerializer, BlogPostSerializer, PublicationSerializer

S = Publication.Status


def _is_moderator(user):
    return has_capability(user, "content.moderate")


def _active(user):
    return bool(user and user.is_authenticated and user.status == User.Status.ACTIVE)


def _notify_moderators(message, link):
    for u in User.objects.filter(role__in=[User.Role.LIBRARIAN, User.Role.SUPER_ADMIN], status=User.Status.ACTIVE):
        notify(u, message, Notification.Type.PUBLICATION, link)


# =========================================================================== publications
def publication_visible(user, pub: Publication) -> bool:
    if _is_moderator(user) or (user.is_authenticated and pub.submitter_id == user.pk):
        return True
    if pub.status != S.PUBLISHED:  # FR-PUB-05
        return False
    return pub.visibility == Publication.Visibility.PUBLIC or _active(user)


class PublicationViewSet(mixins.ListModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet):
    serializer_class = PublicationSerializer
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    filter_backends = []

    def get_permissions(self):
        if self.action in ("list", "retrieve", "file", "citation"):
            return [AllowAny()]
        return [IsApprovedUser()]

    def get_queryset(self):
        user = self.request.user
        p = self.request.query_params
        qs = Publication.objects.select_related("submitter", "reviewer")
        if p.get("mine"):
            qs = qs.filter(submitter=user) if user.is_authenticated else qs.none()
        elif p.get("review") and _is_moderator(user):
            qs = qs.exclude(status=S.DRAFT)
        else:
            qs = qs.filter(status=S.PUBLISHED)
            if not _active(user):
                qs = qs.filter(visibility=Publication.Visibility.PUBLIC)
        if p.get("status"):
            qs = qs.filter(status=p["status"])
        if p.get("kind"):
            qs = qs.filter(kind=p["kind"])
        for token in (p.get("q") or "").split():
            qs = qs.filter(Q(title__icontains=token) | Q(authors__icontains=token) | Q(keywords__icontains=token) | Q(abstract__icontains=token) | Q(record_id__iexact=token))
        order = "-published_at" if not (p.get("mine") or p.get("review")) else "-updated_at"
        return qs.order_by(order, "-id")

    def get_object(self):
        key = self.kwargs["pk"]
        obj = Publication.objects.select_related("submitter", "reviewer").filter(Q(record_id__iexact=key) | Q(pk=key if str(key).isdigit() else 0)).first()
        if obj is None or not publication_visible(self.request.user, obj):
            raise NotFound()
        return obj

    def retrieve(self, request, pk=None):
        return Response(self.get_serializer(self.get_object()).data)

    def perform_create(self, serializer):
        obj = serializer.save(submitter=self.request.user, status=S.DRAFT)
        log_action(self.request.user, "publication.created", obj, request=self.request)

    def _owned_editable(self):
        obj = self.get_object()
        if obj.submitter_id != self.request.user.pk:
            raise PermissionDenied("Only the submitter can edit this submission.")
        if obj.status not in Publication.EDITABLE_BY_SUBMITTER:
            raise ValidationError({"detail": f"A submission that is '{obj.get_status_display()}' cannot be edited."})
        return obj

    def update(self, request, *args, **kwargs):
        obj = self._owned_editable()
        s = self.get_serializer(obj, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        s.save()
        log_action(request.user, "publication.updated", obj, request=request)
        return Response(s.data)

    def destroy(self, request, *args, **kwargs):
        obj = self._owned_editable()
        if obj.status != S.DRAFT:
            raise ValidationError({"detail": "Only drafts can be deleted."})
        log_action(request.user, "publication.draft_deleted", obj, request=request)
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=["post"])
    def submit(self, request, pk=None):
        obj = self._owned_editable()
        if request.data.get("rights_confirmed") is not True:  # FR-PUB-07
            raise ValidationError({"rights_confirmed": ["You must confirm you have the right to submit this work and that it follows institutional policy."]})
        if not obj.file and not obj.external_link and not obj.doi:
            raise ValidationError({"detail": "Attach the document or give a DOI/external link before submitting."})
        obj.rights_confirmed = True
        obj.rights_confirmed_at = timezone.now()
        obj.status = S.SUBMITTED
        obj.submitted_at = timezone.now()
        obj.save()
        log_action(request.user, "publication.submitted", obj, request=request)
        _notify_moderators(f"New publication submission: {obj.title}", f"/admin/publications/{obj.pk}")
        return Response(self.get_serializer(obj).data)

    def _moderate(self, request, allowed_from, new_status, action_name, *, message_required=False):
        if not _is_moderator(request.user):
            raise PermissionDenied()
        obj = self.get_object()
        if obj.submitter_id == request.user.pk:
            raise PermissionDenied("You cannot review your own submission.")
        if obj.status not in allowed_from:
            raise ValidationError({"detail": f"Not allowed while the submission is '{obj.get_status_display()}'."})
        message = (request.data.get("message") or "").strip()
        if message_required and not message:
            raise ValidationError({"message": ["Please write feedback for the submitter."]})
        obj.status = new_status
        obj.reviewer = request.user
        now = timezone.now()
        if new_status in (S.APPROVED, S.REJECTED, S.REVISION_REQUESTED):
            obj.decided_at = now
        if new_status == S.PUBLISHED:
            obj.published_at = now
            obj.assign_record_id()
        obj.save()
        if message or new_status != S.UNDER_REVIEW:
            ReviewComment.objects.create(publication=obj, author=request.user, message=message or obj.get_status_display(), decision=new_status)
        log_action(request.user, action_name, obj, request=request, new_status=new_status, message=message)
        notify(obj.submitter, f"Your submission '{obj.title}' is now: {obj.get_status_display()}.", Notification.Type.PUBLICATION, f"/me/publications/{obj.pk}")
        return Response(self.get_serializer(obj).data)

    @action(detail=True, methods=["post"], url_path="start-review")
    def start_review(self, request, pk=None):
        return self._moderate(request, [S.SUBMITTED], S.UNDER_REVIEW, "publication.review_started")

    @action(detail=True, methods=["post"], url_path="request-revision")
    def request_revision(self, request, pk=None):
        return self._moderate(request, [S.SUBMITTED, S.UNDER_REVIEW], S.REVISION_REQUESTED, "publication.revision_requested", message_required=True)

    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        return self._moderate(request, [S.SUBMITTED, S.UNDER_REVIEW], S.APPROVED, "publication.approved")

    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        return self._moderate(request, [S.SUBMITTED, S.UNDER_REVIEW], S.REJECTED, "publication.rejected", message_required=True)

    @action(detail=True, methods=["post"])
    def publish(self, request, pk=None):
        return self._moderate(request, [S.APPROVED], S.PUBLISHED, "publication.published")

    @action(detail=True, methods=["post"])
    def unpublish(self, request, pk=None):
        return self._moderate(request, [S.PUBLISHED], S.APPROVED, "publication.unpublished", message_required=True)

    @action(detail=True, methods=["post"])
    def comment(self, request, pk=None):
        obj = self.get_object()
        if obj.submitter_id != request.user.pk and not _is_moderator(request.user):
            raise PermissionDenied()
        message = (request.data.get("message") or "").strip()
        if not message:
            raise ValidationError({"message": ["Comment cannot be empty."]})
        ReviewComment.objects.create(publication=obj, author=request.user, message=message)
        target = obj.submitter if request.user.pk != obj.submitter_id else None
        if target:
            notify(target, f"New reviewer comment on '{obj.title}'.", Notification.Type.PUBLICATION, f"/me/publications/{obj.pk}")
        return Response(self.get_serializer(obj).data)

    @action(detail=True, methods=["get"])
    def file(self, request, pk=None):
        obj = self.get_object()
        if not obj.file:
            raise NotFound("No file attached.")
        return stream_file(obj.file, obj.original_filename or f"{obj.record_id or obj.pk}.pdf", as_attachment=request.query_params.get("download") == "1")

    @action(detail=True, methods=["get"])
    def citation(self, request, pk=None):
        """FR-PUB-06."""
        obj = self.get_object()
        if obj.status != S.PUBLISHED:
            raise ValidationError({"detail": "Citations are available after publication."})
        lib = LibrarySettings.load()
        year = obj.published_at.year
        url = f"{settings.FRONTEND_URL}/publications/{obj.record_id}"
        authors = [a.strip() for a in obj.authors.split(",") if a.strip()]
        apa = f"{', '.join(authors)} ({year}). {obj.title}. {lib.institution_name} Institutional Repository. {('https://doi.org/' + obj.doi) if obj.doi else url}"
        key = (authors[0].split()[-1] if authors else "anon").lower() + str(year)
        bibtex = (
            f"@misc{{{key},\n  title = {{{obj.title}}},\n  author = {{{' and '.join(authors)}}},\n  year = {{{year}}},\n"
            f"  howpublished = {{{lib.institution_name} Institutional Repository}},\n  note = {{{obj.record_id}}},\n  url = {{{url}}}"
            + (f",\n  doi = {{{obj.doi}}}" if obj.doi else "") + "\n}"
        )
        return Response({"record_id": obj.record_id, "url": url, "apa": apa, "bibtex": bibtex})


# =========================================================================== blog
B = BlogPost.Status


def post_visible(user, post):
    return post.status == B.PUBLISHED or _is_moderator(user) or (user.is_authenticated and post.author_id == user.pk)


class BlogPostViewSet(mixins.ListModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet):
    serializer_class = BlogPostSerializer
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    filter_backends = []

    def get_permissions(self):
        if self.action in ("list", "retrieve", "cover", "comments"):
            return [AllowAny()]
        return [IsApprovedUser()]

    def get_queryset(self):
        user = self.request.user
        p = self.request.query_params
        qs = BlogPost.objects.select_related("author")
        if p.get("mine"):
            qs = qs.filter(author=user) if user.is_authenticated else qs.none()
        elif p.get("moderation") and _is_moderator(user):
            qs = qs.exclude(status=B.DRAFT)
        else:
            qs = qs.filter(status=B.PUBLISHED)
        if p.get("status"):
            qs = qs.filter(status=p["status"])
        if p.get("category"):
            qs = qs.filter(category=p["category"])
        if p.get("tag"):
            qs = qs.filter(tags__icontains=p["tag"])
        for token in (p.get("q") or "").split():
            qs = qs.filter(Q(title__icontains=token) | Q(body__icontains=token) | Q(tags__icontains=token) | Q(author__full_name__icontains=token))
        return qs

    def get_object(self):
        key = self.kwargs["pk"]
        post = BlogPost.objects.select_related("author").filter(Q(slug=key) | Q(pk=key if str(key).isdigit() else 0)).first()
        if post is None or not post_visible(self.request.user, post):
            raise NotFound()
        return post

    def retrieve(self, request, pk=None):
        return Response(self.get_serializer(self.get_object()).data)

    def perform_create(self, serializer):
        obj = serializer.save(author=self.request.user, status=B.DRAFT)
        log_action(self.request.user, "blog.created", obj, request=self.request)

    def update(self, request, *args, **kwargs):
        post = self.get_object()
        is_owner = post.author_id == request.user.pk
        if not is_owner and not _is_moderator(request.user):  # FR-BLOG-04
            raise PermissionDenied("Only moderators can edit another user's post.")
        if is_owner and not _is_moderator(request.user) and post.status not in (B.DRAFT, B.REJECTED):
            raise ValidationError({"detail": "You can edit a post only while it is a draft or after it was rejected."})
        s = self.get_serializer(post, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        if request.data.get("cover_image") == "" and post.cover_image:
            post.cover_image.delete(save=False)
        s.save()
        if is_owner and post.status == B.REJECTED:
            post.status = B.DRAFT
            post.save(update_fields=["status"])
        log_action(request.user, "blog.updated" if is_owner else "blog.moderator_edited", post, request=request)
        return Response(self.get_serializer(post).data)

    def destroy(self, request, *args, **kwargs):
        post = self.get_object()
        if post.author_id != request.user.pk or post.status != B.DRAFT:
            raise PermissionDenied("Only your own drafts can be deleted. Ask a moderator to archive published posts.")
        log_action(request.user, "blog.draft_deleted", post, request=request)
        post.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=["post"])
    def submit(self, request, pk=None):
        post = self.get_object()
        if post.author_id != request.user.pk:
            raise PermissionDenied()
        if post.status not in (B.DRAFT, B.REJECTED):
            raise ValidationError({"detail": "This post has already been submitted."})
        post.status = B.SUBMITTED
        post.submitted_at = timezone.now()
        post.save(update_fields=["status", "submitted_at"])
        log_action(request.user, "blog.submitted", post, request=request)
        _notify_moderators(f"Blog post awaiting moderation: {post.title}", "/admin/blog")
        return Response(self.get_serializer(post).data)

    def _moderate(self, request, allowed_from, new_status, action_name, *, note_required=False):
        if not _is_moderator(request.user):
            raise PermissionDenied()
        post = self.get_object()
        if post.status not in allowed_from:
            raise ValidationError({"detail": f"Not allowed while the post is '{post.get_status_display()}'."})
        note = (request.data.get("note") or "").strip()
        if note_required and not note:
            raise ValidationError({"note": ["Please give a reason."]})
        post.status = new_status
        post.moderation_note = note
        post.moderated_by = request.user
        if new_status == B.PUBLISHED and not post.published_at:
            post.published_at = timezone.now()
        post.save()
        log_action(request.user, action_name, post, request=request, note=note)
        notify(post.author, f"Your blog post '{post.title}' is now {post.get_status_display().lower()}." + (f" Note: {note}" if note else ""), Notification.Type.BLOG, f"/me/posts")
        return Response(self.get_serializer(post).data)

    @action(detail=True, methods=["post"])
    def publish(self, request, pk=None):
        return self._moderate(request, [B.SUBMITTED, B.ARCHIVED], B.PUBLISHED, "blog.published")

    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        return self._moderate(request, [B.SUBMITTED], B.REJECTED, "blog.rejected", note_required=True)

    @action(detail=True, methods=["post"])
    def archive(self, request, pk=None):
        return self._moderate(request, [B.PUBLISHED, B.SUBMITTED], B.ARCHIVED, "blog.archived")

    @action(detail=True, methods=["get"])
    def cover(self, request, pk=None):
        post = self.get_object()
        if not post.cover_image:
            raise NotFound()
        response = stream_file(post.cover_image, f"cover-{post.pk}.{post.cover_image.name.rsplit('.', 1)[-1]}", as_attachment=False)
        if post.status == B.PUBLISHED:
            response["Cache-Control"] = "public, max-age=3600"
        return response

    @action(detail=True, methods=["get", "post"])
    def comments(self, request, pk=None):
        post = self.get_object()
        if request.method == "GET":
            qs = post.comments.select_related("author")
            if not _is_moderator(request.user):
                qs = qs.filter(is_hidden=False)
            return Response(BlogCommentSerializer(qs, many=True).data)
        if not _active(request.user):
            raise PermissionDenied("Log in with an approved account to comment.")
        if post.status != B.PUBLISHED or not post.comments_enabled or not LibrarySettings.load().blog_comments_enabled:
            raise ValidationError({"detail": "Comments are disabled for this post."})
        s = BlogCommentSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        s.save(post=post, author=request.user)
        return Response(s.data, status=201)

    @action(detail=True, methods=["post"], url_path=r"comments/(?P<comment_id>\d+)/hide")
    def hide_comment(self, request, pk=None, comment_id=None):
        if not _is_moderator(request.user):
            raise PermissionDenied()
        c = BlogComment.objects.filter(pk=comment_id, post__pk=self.get_object().pk).first()
        if c is None:
            raise NotFound()
        c.is_hidden = not c.is_hidden
        c.save(update_fields=["is_hidden"])
        log_action(request.user, "blog.comment_hidden" if c.is_hidden else "blog.comment_shown", c, request=request, entity_type="BlogComment")
        return Response(BlogCommentSerializer(c).data)
