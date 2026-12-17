import csv
from datetime import timedelta

from django.db.models import Count, Q, Sum
from django.db.models.functions import TruncDate
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import mixins, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.catalogue.models import BookCopy, BookTitle, Category
from apps.circulation.models import Loan, Reservation
from apps.content.models import BlogPost, Publication
from apps.digital.models import DigitalResource

from .audit import log_action
from .models import AuditLog, LibrarySettings, Notification
from .permissions import Capability, has_capability
from .serializers import AuditLogSerializer, LibrarySettingsSerializer, NotificationSerializer, PublicSettingsSerializer


class HealthView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        return Response({"status": "ok"})


class NotificationViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    serializer_class = NotificationSerializer
    permission_classes = [IsAuthenticated]
    filter_backends = []

    def get_queryset(self):
        qs = Notification.objects.filter(user=self.request.user)
        if self.request.query_params.get("unread"):
            qs = qs.filter(is_read=False)
        return qs

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        response.data["unread_count"] = Notification.objects.filter(user=request.user, is_read=False).count()
        return response

    @action(detail=True, methods=["post"])
    def read(self, request, pk=None):
        Notification.objects.filter(user=request.user, pk=pk).update(is_read=True)
        return Response({"ok": True})

    @action(detail=False, methods=["post"], url_path="read-all")
    def read_all(self, request):
        Notification.objects.filter(user=request.user, is_read=False).update(is_read=True)
        return Response({"ok": True})


class SettingsView(APIView):
    def get_permissions(self):
        return [AllowAny()] if self.request.method == "GET" else [Capability("settings.manage")()]

    def get(self, request):
        obj = LibrarySettings.load()
        if has_capability(request.user, "circulation.manage"):
            return Response(LibrarySettingsSerializer(obj).data)
        return Response(PublicSettingsSerializer(obj).data)

    def patch(self, request):
        obj = LibrarySettings.load()
        before = LibrarySettingsSerializer(obj).data
        s = LibrarySettingsSerializer(obj, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        s.save()
        changes = {k: [before[k], v] for k, v in s.data.items() if before.get(k) != v and k != "updated_at"}
        log_action(request.user, "settings.updated", obj, request=request, changes=changes)
        return Response(s.data)


class AuditLogViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    serializer_class = AuditLogSerializer
    permission_classes = [Capability("audit.view")]
    filter_backends = []

    def get_queryset(self):
        qs = AuditLog.objects.all()
        p = self.request.query_params
        if p.get("action"):
            qs = qs.filter(action__startswith=p["action"])
        if p.get("entity_type"):
            qs = qs.filter(entity_type=p["entity_type"])
        if p.get("entity_id"):
            qs = qs.filter(entity_id=p["entity_id"])
        if p.get("actor"):
            qs = qs.filter(Q(actor_label__icontains=p["actor"]))
        if p.get("q"):
            qs = qs.filter(Q(entity_label__icontains=p["q"]) | Q(action__icontains=p["q"]))
        if p.get("from"):
            qs = qs.filter(timestamp__date__gte=p["from"])
        if p.get("to"):
            qs = qs.filter(timestamp__date__lte=p["to"])
        return qs


class DashboardView(APIView):
    """FR-REP-01."""

    permission_classes = [Capability("reports.view")]

    def get(self, request):
        today = timezone.localdate()
        active_loans = Loan.objects.filter(status=Loan.Status.ACTIVE)
        last_30 = timezone.now() - timedelta(days=30)
        copies = BookCopy.objects.exclude(status=BookCopy.Status.ARCHIVED)
        daily = (
            Loan.objects.filter(checkout_date__gte=timezone.now() - timedelta(days=13))
            .annotate(day=TruncDate("checkout_date")).values("day").annotate(n=Count("id")).order_by("day")
        )
        top_books = (
            Loan.objects.filter(checkout_date__gte=last_30).values("copy__book__id", "copy__book__title")
            .annotate(n=Count("id")).order_by("-n")[:5]
        )
        return Response(
            {
                "members": User.objects.filter(role=User.Role.MEMBER, status=User.Status.ACTIVE).count(),
                "pending_registrations": User.objects.filter(status__in=[User.Status.PENDING]).count(),
                "titles": BookTitle.objects.filter(is_archived=False).count(),
                "copies": copies.count(),
                "copies_available": copies.filter(status=BookCopy.Status.AVAILABLE).count(),
                "copies_by_status": {r["status"]: r["n"] for r in BookCopy.objects.values("status").annotate(n=Count("id"))},
                "active_loans": active_loans.count(),
                "overdue_loans": active_loans.filter(due_date__lt=today).count(),
                "due_today": active_loans.filter(due_date=today).count(),
                "open_reservations": Reservation.objects.filter(status__in=Reservation.OPEN).count(),
                "digital_resources": DigitalResource.objects.filter(is_active=True).count(),
                "publications_pending": Publication.objects.filter(status__in=["SUBMITTED", "UNDER_REVIEW"]).count(),
                "publications_published": Publication.objects.filter(status="PUBLISHED").count(),
                "blog_pending": BlogPost.objects.filter(status="SUBMITTED").count(),
                "loans_last_14_days": [{"day": str(d["day"]), "count": d["n"]} for d in daily],
                "top_books_30_days": [{"id": t["copy__book__id"], "title": t["copy__book__title"], "loans": t["n"]} for t in top_books],
                "unpaid_fines": str(Loan.objects.filter(fine_paid=False, fine_waived=False).exclude(status=Loan.Status.ACTIVE).aggregate(s=Sum("fine_amount"))["s"] or 0),
            }
        )


def _csv_response(filename, header, rows):
    resp = HttpResponse(content_type="text/csv")
    resp["Content-Disposition"] = f'attachment; filename="{filename}"'
    w = csv.writer(resp)
    w.writerow(header)
    w.writerows(rows)
    return resp


class ReportView(APIView):
    """FR-REP-02/03: circulation, overdue and inventory reports, JSON or CSV (?format=csv)."""

    permission_classes = [Capability("reports.view")]

    def get(self, request, kind):
        p = request.query_params
        as_csv = p.get("export") == "csv"
        if kind in ("circulation", "overdue"):
            qs = Loan.objects.select_related("copy__book", "user", "processed_by").order_by("-checkout_date")
            if kind == "overdue":
                qs = qs.filter(status=Loan.Status.ACTIVE, due_date__lt=timezone.localdate()).order_by("due_date")
            if p.get("from"):
                qs = qs.filter(checkout_date__date__gte=p["from"])
            if p.get("to"):
                qs = qs.filter(checkout_date__date__lte=p["to"])
            if p.get("status"):
                qs = qs.filter(status=p["status"])
            header = ["Loan", "Copy ID", "Book ID", "Title", "Member", "Library ID", "Checkout", "Due", "Returned", "Status", "Days overdue", "Fine", "Processed by"]
            rows = [
                [l.pk, l.copy.copy_id, l.copy.book.book_id, l.copy.book.title, l.user.full_name, l.user.library_id,
                 timezone.localtime(l.checkout_date).strftime("%Y-%m-%d"), l.due_date, timezone.localtime(l.return_date).strftime("%Y-%m-%d") if l.return_date else "",
                 l.get_status_display(), l.days_overdue, l.fine_amount, l.processed_by.full_name]
                for l in qs[:5000]
            ]
        elif kind == "inventory":
            qs = BookCopy.objects.select_related("book").prefetch_related("book__categories").order_by("floor", "almirah_no", "row_no", "copy_id")
            if p.get("status"):
                qs = qs.filter(status=p["status"])
            if p.get("category"):
                qs = qs.filter(book__categories__id=p["category"])
            if p.get("floor"):
                qs = qs.filter(floor=p["floor"])
            header = ["Copy ID", "Book ID", "Title", "Authors", "Edition", "Categories", "Floor", "Almirah", "Row", "Status", "Acquired"]
            rows = [
                [c.copy_id, c.book.book_id, c.book.title, c.book.authors, c.book.edition, "; ".join(x.name for x in c.book.categories.all()),
                 c.floor, c.almirah_no, c.row_no, c.get_status_display(), c.acquisition_date or ""]
                for c in qs[:10000]
            ]
        elif kind == "categories":
            qs = Category.objects.annotate(
                titles=Count("books", distinct=True),
                copies=Count("books__copies", distinct=True),
                loans=Count("books__copies__loans", distinct=True),
            ).order_by("name")
            header = ["Category", "Titles", "Copies", "Total loans"]
            rows = [[c.name, c.titles, c.copies, c.loans] for c in qs]
        else:
            return Response({"detail": "Unknown report."}, status=404)
        if as_csv:
            log_action(request.user, "report.exported", None, request=request, entity_type="Report", entity_id=kind, rows=len(rows))
            return _csv_response(f"{kind}-report-{timezone.localdate()}.csv", header, rows)
        return Response({"header": header, "rows": [[str(c) for c in r] for r in rows[:500]], "total": len(rows)})
