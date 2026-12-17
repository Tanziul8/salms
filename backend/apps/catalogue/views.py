import csv

from django.db import transaction
from django.db.models import Count, Q
from django.http import HttpResponse
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from apps.core.audit import log_action
from apps.core.permissions import Capability, has_capability

from .models import BookCopy, BookTitle, Category
from .serializers import (
    BookCreateSerializer,
    BookDetailSerializer,
    BookListSerializer,
    CategorySerializer,
    CopySerializer,
)
from .services import CSV_COLUMNS, find_duplicates, import_books_csv, search_books


def _is_manager(request):
    return has_capability(request.user, "catalogue.manage")


class CategoryViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    serializer_class = CategorySerializer
    pagination_class = None
    search_fields = ["name"]

    def get_permissions(self):
        if self.action in ("list", "retrieve"):
            return [AllowAny()]
        return [Capability("catalogue.manage")()]

    def get_queryset(self):
        qs = Category.objects.annotate(book_count=Count("books", filter=Q(books__is_archived=False)))
        if not (_is_manager(self.request) and self.request.query_params.get("all")):
            qs = qs.filter(is_active=True)
        return qs

    def perform_create(self, serializer):
        obj = serializer.save()
        log_action(self.request.user, "category.created", obj, request=self.request)

    def perform_update(self, serializer):
        obj = serializer.save()
        log_action(self.request.user, "category.updated", obj, request=self.request, data=self.request.data)


class BookViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    """FR-BK-01..10. Public read (guests can browse the catalogue), staff write."""

    filter_backends = []  # custom search below
    ordering = ["title"]

    def get_permissions(self):
        if self.action in ("list", "retrieve"):
            return [AllowAny()]
        return [Capability("catalogue.manage")()]

    def get_queryset(self):
        qs = BookTitle.objects.prefetch_related("categories")
        params = self.request.query_params
        show_archived = _is_manager(self.request) and params.get("archived") in ("1", "true", "all")
        if not show_archived:
            qs = qs.filter(is_archived=False)
        elif params.get("archived") in ("1", "true"):
            qs = qs.filter(is_archived=True)
        qs = search_books(qs, params)
        sort = params.get("sort", "title")
        allowed = {"title", "-title", "-created_at", "publication_year", "-publication_year", "-available_copies"}
        return qs.order_by(sort if sort in allowed else "title", "id")

    def get_serializer_class(self):
        if self.action == "list":
            return BookListSerializer
        if self.action == "create":
            return BookCreateSerializer
        return BookDetailSerializer

    def retrieve(self, request, *args, **kwargs):
        lookup = kwargs.get("pk", "")
        base = BookTitle.objects.prefetch_related("categories")
        if not _is_manager(request):
            base = base.filter(is_archived=False)
        qs = search_books(base, {})
        obj = qs.filter(book_id__iexact=lookup).first() if not str(lookup).isdigit() else qs.filter(pk=lookup).first()
        if obj is None:
            return Response({"detail": "Book not found."}, status=status.HTTP_404_NOT_FOUND)
        return Response(BookDetailSerializer(obj, context={"request": request}).data)

    def create(self, request, *args, **kwargs):
        s = BookCreateSerializer(data=request.data, context={"request": request})
        s.is_valid(raise_exception=True)
        data = dict(s.validated_data)
        copies = data.pop("initial_copies", [])
        confirm = data.pop("confirm_duplicate", False)
        categories = data.pop("categories", [])
        if not confirm:
            dups = find_duplicates(data.get("isbn", ""), data.get("title", ""), data.get("authors", ""), data.get("edition", ""))
            if dups:
                return Response(
                    {
                        "detail": "This looks like an existing catalogue record. Add copies to it instead, or confirm to create anyway.",
                        "duplicates": [{"id": b.id, "book_id": b.book_id, "title": b.title, "authors": b.authors, "edition": b.edition, "isbn": b.isbn, "reason": r} for b, r in dups],
                    },
                    status=status.HTTP_409_CONFLICT,
                )
        with transaction.atomic():
            book = BookTitle.objects.create(**data)
            book.categories.set(categories)
            for c in copies:
                cs = CopySerializer(data={**c, "book": book.pk})
                cs.is_valid(raise_exception=True)
                cs.save()
            log_action(request.user, "book.created", book, request=request, copies=len(copies), duplicate_confirmed=confirm)
        book = search_books(BookTitle.objects.filter(pk=book.pk), {}).first()
        return Response(BookDetailSerializer(book, context={"request": request}).data, status=status.HTTP_201_CREATED)

    def perform_update(self, serializer):
        before = {f: str(getattr(serializer.instance, f)) for f in serializer.validated_data if f != "categories"}
        book = serializer.save()
        changes = {f: [before[f], str(getattr(book, f))] for f in before if before[f] != str(getattr(book, f))}
        if "categories" in serializer.validated_data:
            changes["categories"] = [c.name for c in book.categories.all()]
        log_action(self.request.user, "book.updated", book, request=self.request, changes=changes)

    def get_object(self):
        return BookTitle.objects.get(pk=self.kwargs["pk"])

    @action(detail=True, methods=["post"])
    def archive(self, request, pk=None):
        book = self.get_object()
        if book.copies.filter(status=BookCopy.Status.BORROWED).exists():
            raise ValidationError({"detail": "Some copies are on loan. Record their return before archiving."})
        book.is_archived = True
        book.save(update_fields=["is_archived"])
        book.copies.exclude(status__in=[BookCopy.Status.LOST]).update(status=BookCopy.Status.ARCHIVED)
        log_action(request.user, "book.archived", book, request=request)
        return Response({"detail": "Book archived."})

    @action(detail=True, methods=["post"])
    def unarchive(self, request, pk=None):
        book = self.get_object()
        book.is_archived = False
        book.save(update_fields=["is_archived"])
        log_action(request.user, "book.unarchived", book, request=request)
        return Response({"detail": "Book restored. Copies stay Archived until you set them Available."})

    @action(detail=False, methods=["get"], url_path="check-duplicates")
    def check_duplicates(self, request):
        p = request.query_params
        dups = find_duplicates(p.get("isbn", ""), p.get("title", ""), p.get("authors", ""), p.get("edition", ""), p.get("exclude"))
        return Response([{"id": b.id, "book_id": b.book_id, "title": b.title, "authors": b.authors, "edition": b.edition, "reason": r} for b, r in dups])

    @action(detail=False, methods=["post"], url_path="import-csv", parser_classes=[MultiPartParser, FormParser])
    def import_csv(self, request):
        f = request.FILES.get("file")
        if not f:
            raise ValidationError({"file": ["Choose a CSV file."]})
        if not f.name.lower().endswith(".csv") or f.size > 5 * 1024 * 1024:
            raise ValidationError({"file": ["Upload a .csv file under 5 MB."]})
        dry_run = request.data.get("dry_run") in ("1", "true", "True")
        report = import_books_csv(f, dry_run=dry_run)
        if report["ok"] and not dry_run:
            log_action(request.user, "book.csv_imported", None, request=request, entity_type="BookTitle", created=report["created"], skipped=report["skipped"])
        return Response(report, status=200 if report["ok"] else 400)

    @action(detail=False, methods=["get"], url_path="csv-template")
    def csv_template(self, request):
        resp = HttpResponse(content_type="text/csv")
        resp["Content-Disposition"] = 'attachment; filename="catalogue_import_template.csv"'
        w = csv.writer(resp)
        w.writerow(CSV_COLUMNS)
        w.writerow(["Electronic Devices and Circuit Theory", "Robert Boylestad, Louis Nashelsky", "11th", "Pearson", "2013", "9780132622264", "Engineering;Electronics", "Introductory electronics textbook", "diodes, transistors, amplifiers", "2", "2", "A5", "3"])
        return resp


class CopyViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    """Physical copies (staff only)."""

    serializer_class = CopySerializer
    permission_classes = [Capability("catalogue.manage")]
    filterset_fields = ["book", "status", "floor"]
    search_fields = ["copy_id", "book__title", "book__book_id"]

    def get_queryset(self):
        return BookCopy.objects.select_related("book")

    def perform_create(self, serializer):
        copy = serializer.save()
        log_action(self.request.user, "copy.created", copy, request=self.request, location=copy.location)

    def perform_update(self, serializer):
        before = {f: str(getattr(serializer.instance, f)) for f in serializer.validated_data}
        copy = serializer.save()
        changes = {f: [before[f], str(getattr(copy, f))] for f in before if before[f] != str(getattr(copy, f))}
        log_action(self.request.user, "copy.updated", copy, request=self.request, changes=changes)
