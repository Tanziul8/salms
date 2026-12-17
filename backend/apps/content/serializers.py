from django.conf import settings
from rest_framework import serializers

from apps.core.files import validate_upload

from .models import BlogComment, BlogPost, Publication, ReviewComment


class ReviewCommentSerializer(serializers.ModelSerializer):
    author_name = serializers.CharField(source="author.full_name", read_only=True)

    class Meta:
        model = ReviewComment
        fields = ["id", "author_name", "message", "decision", "created_at"]


class PublicationSerializer(serializers.ModelSerializer):
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    kind_display = serializers.CharField(source="get_kind_display", read_only=True)
    submitter_name = serializers.CharField(source="submitter.full_name", read_only=True)
    reviewer_name = serializers.CharField(source="reviewer.full_name", read_only=True, default=None)
    file = serializers.FileField(write_only=True, required=False)
    has_file = serializers.SerializerMethodField()
    comments = serializers.SerializerMethodField()
    is_owner = serializers.SerializerMethodField()

    class Meta:
        model = Publication
        fields = [
            "id", "record_id", "title", "authors", "abstract", "keywords", "kind", "kind_display", "department",
            "file", "has_file", "original_filename", "external_link", "doi", "visibility", "status", "status_display",
            "rights_confirmed", "rights_confirmed_at", "submitter_name", "reviewer_name", "created_at", "updated_at",
            "submitted_at", "decided_at", "published_at", "comments", "is_owner",
        ]
        read_only_fields = [
            "record_id", "original_filename", "status", "rights_confirmed_at", "created_at", "updated_at",
            "submitted_at", "decided_at", "published_at",
        ]

    def get_has_file(self, obj):
        return bool(obj.file)

    def get_is_owner(self, obj):
        return obj.submitter_id == self.context["request"].user.pk

    def get_comments(self, obj):
        # Review comments are for the submitter and reviewers only.
        from apps.core.permissions import has_capability

        user = self.context["request"].user
        if obj.submitter_id == user.pk or has_capability(user, "content.moderate"):
            return ReviewCommentSerializer(obj.comments.all(), many=True).data
        return []

    def validate_file(self, f):
        validate_upload(f, ["pdf", "docx"])
        return f

    def validate(self, attrs):
        if "file" in attrs:
            attrs["original_filename"] = attrs["file"].name[:255]
        return attrs


class BlogPostSerializer(serializers.ModelSerializer):
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    category_display = serializers.CharField(source="get_category_display", read_only=True)
    author_name = serializers.CharField(source="author.full_name", read_only=True)
    author_department = serializers.CharField(source="author.department", read_only=True)
    cover_image = serializers.ImageField(write_only=True, required=False, allow_null=True)
    has_cover = serializers.SerializerMethodField()
    tag_list = serializers.ListField(read_only=True)
    comment_count = serializers.SerializerMethodField()
    is_owner = serializers.SerializerMethodField()

    class Meta:
        model = BlogPost
        fields = [
            "id", "slug", "title", "summary", "body", "category", "category_display", "tags", "tag_list",
            "cover_image", "has_cover", "status", "status_display", "moderation_note", "author_name",
            "author_department", "comments_enabled", "comment_count", "created_at", "updated_at", "submitted_at",
            "published_at", "is_owner",
        ]
        read_only_fields = ["slug", "status", "moderation_note", "created_at", "updated_at", "submitted_at", "published_at"]

    def get_has_cover(self, obj):
        return bool(obj.cover_image)

    def get_comment_count(self, obj):
        return obj.comments.filter(is_hidden=False).count()

    def get_is_owner(self, obj):
        return obj.author_id == self.context["request"].user.pk

    def validate_cover_image(self, f):
        if f:
            validate_upload(f, settings.ALLOWED_IMAGE_EXTENSIONS, max_mb=5)
        return f


class BlogCommentSerializer(serializers.ModelSerializer):
    author_name = serializers.CharField(source="author.full_name", read_only=True)

    class Meta:
        model = BlogComment
        fields = ["id", "author_name", "body", "is_hidden", "created_at"]
        read_only_fields = ["is_hidden"]
