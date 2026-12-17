from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import mixins, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.catalogue.models import BookCopy, BookTitle
from apps.core.audit import log_action
from apps.core.permissions import Capability, IsApprovedUser, has_capability

from . import services
from .models import Loan, LoanPolicy, Reservation
from .serializers import LoanPolicySerializer, LoanSerializer, MemberSummarySerializer, ReservationSerializer

DESK = Capability("circulation.manage")


def member_payload(user):
    active = Loan.objects.filter(user=user, status=Loan.Status.ACTIVE).select_related("copy__book", "user", "processed_by")
    return {
        "member": MemberSummarySerializer(user).data,
        "eligibility": services.member_eligibility(user),
        "active_loans": LoanSerializer(active, many=True).data,
        "ready_reservations": ReservationSerializer(
            Reservation.objects.filter(user=user, status=Reservation.Status.READY).select_related("book", "copy", "user"), many=True
        ).data,
    }


class ScanMemberView(APIView):
    """Step 1 of checkout: scan QR (or type library ID). Never creates a loan (FR-QR-05)."""

    permission_classes = [DESK]

    def post(self, request):
        code = (request.data.get("code") or "").strip()
        user = services.find_member(code)
        log_action(request.user, "member.scanned", user, request=request, via="qr" if len(code) > 30 else "id")
        return Response(member_payload(user))


class CopyLookupView(APIView):
    """Step 2: scan/search a copy and check it can be lent."""

    permission_classes = [DESK]

    def get(self, request):
        copy = services.find_copy(request.query_params.get("code", ""))
        loan = Loan.objects.filter(copy=copy, status=Loan.Status.ACTIVE).select_related("user", "copy__book", "processed_by").first()
        hold = Reservation.objects.filter(copy=copy, status=Reservation.Status.READY).select_related("user").first()
        return Response(
            {
                "copy_id": copy.copy_id,
                "book_id": copy.book.book_id,
                "book_pk": copy.book.pk,
                "title": copy.book.title,
                "authors": copy.book.authors,
                "edition": copy.book.edition,
                "location": copy.location,
                "status": copy.status,
                "status_display": copy.get_status_display(),
                "can_checkout": copy.status == BookCopy.Status.AVAILABLE or bool(hold),
                "on_hold_for": {"id": hold.user.pk, "name": hold.user.full_name, "library_id": hold.user.library_id} if hold else None,
                "current_loan": LoanSerializer(loan).data if loan else None,
            }
        )


class CheckoutView(APIView):
    """Step 3: staff confirm -> loan is created (use case 4.2)."""

    permission_classes = [DESK]

    def post(self, request):
        if request.data.get("confirm") is not True:
            raise ValidationError({"detail": "Please confirm the checkout."})
        member = get_object_or_404(User, pk=request.data.get("member_id"))
        loan = services.checkout(request.user, member, request.data.get("copy_id", ""), request=request)
        return Response(LoanSerializer(loan).data, status=201)


class ReturnView(APIView):
    permission_classes = [DESK]

    def post(self, request):
        loan = services.return_copy(request.user, request.data.get("copy_id", ""), request.data.get("condition", "GOOD"), request=request)
        data = LoanSerializer(loan).data
        copy = BookCopy.objects.get(pk=loan.copy_id)
        data["copy_new_status"] = copy.get_status_display()
        hold = Reservation.objects.filter(copy=copy, status=Reservation.Status.READY).select_related("user").first()
        data["held_for"] = f"{hold.user.full_name} ({hold.user.library_id})" if hold else None
        return Response(data)


class LoanViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """Staff see all loans (FR-CIR-04/05); members see only their own (FR-USR-03, NFR-05)."""

    serializer_class = LoanSerializer
    permission_classes = [IsApprovedUser]
    filter_backends = []
    ordering = ["-checkout_date"]

    def get_queryset(self):
        qs = Loan.objects.select_related("copy__book", "user", "processed_by", "returned_to")
        p = self.request.query_params
        staff = has_capability(self.request.user, "circulation.manage")
        if not staff or p.get("mine"):
            qs = qs.filter(user=self.request.user)
        else:
            if p.get("member"):
                qs = qs.filter(user_id=p["member"])
            if p.get("book"):
                qs = qs.filter(copy__book_id=p["book"])
            q = (p.get("q") or "").strip()
            if q:
                qs = qs.filter(
                    Q(user__full_name__icontains=q) | Q(user__library_id__iexact=q) | Q(user__institutional_id__iexact=q)
                    | Q(copy__copy_id__iexact=q) | Q(copy__book__book_id__iexact=q) | Q(copy__book__title__icontains=q)
                )
        status = p.get("status")
        today = timezone.localdate()
        if status == "overdue":
            qs = qs.filter(status=Loan.Status.ACTIVE, due_date__lt=today)
        elif status == "fines":
            qs = qs.filter(fine_amount__gt=0, fine_paid=False, fine_waived=False)
        elif status in Loan.Status.values:
            qs = qs.filter(status=status)
        if p.get("from"):
            qs = qs.filter(checkout_date__date__gte=p["from"])
        if p.get("to"):
            qs = qs.filter(checkout_date__date__lte=p["to"])
        return qs.order_by("-checkout_date")

    @action(detail=True, methods=["post"])
    def renew(self, request, pk=None):
        loan = self.get_object()
        if loan.user_id != request.user.pk and not has_capability(request.user, "circulation.manage"):
            raise PermissionDenied()
        return Response(LoanSerializer(services.renew(request.user, loan, request=request)).data)

    @action(detail=True, methods=["post"], url_path="settle-fine", permission_classes=[DESK])
    def settle_fine(self, request, pk=None):
        """Record an offline payment or waiver (no payment gateway, SRS 8.4)."""
        loan = self.get_object()
        if loan.status == Loan.Status.ACTIVE:
            raise ValidationError({"detail": "Record the return first; the fine is final only after return."})
        mode = request.data.get("mode", "paid")
        if mode == "waived":
            loan.fine_waived = True
        else:
            loan.fine_paid = True
        loan.fine_paid_at = timezone.now()
        loan.save(update_fields=["fine_paid", "fine_waived", "fine_paid_at"])
        log_action(request.user, f"fine.{mode}", loan, request=request, amount=str(loan.fine_amount))
        return Response(LoanSerializer(loan).data)


class ReservationViewSet(mixins.ListModelMixin, mixins.CreateModelMixin, viewsets.GenericViewSet):
    serializer_class = ReservationSerializer
    permission_classes = [IsApprovedUser]
    filter_backends = []

    def get_queryset(self):
        qs = Reservation.objects.select_related("book", "user", "copy")
        p = self.request.query_params
        if not has_capability(self.request.user, "circulation.manage") or p.get("mine"):
            qs = qs.filter(user=self.request.user)
        if p.get("status") == "open":
            qs = qs.filter(status__in=Reservation.OPEN)
        elif p.get("status"):
            qs = qs.filter(status=p["status"])
        return qs.order_by("-request_date")

    def create(self, request, *args, **kwargs):
        book = get_object_or_404(BookTitle, pk=request.data.get("book"))
        res = services.reserve(request.user, book, request=request)
        return Response(ReservationSerializer(res).data, status=201)

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        res = get_object_or_404(Reservation, pk=pk)
        if res.user_id != request.user.pk and not has_capability(request.user, "circulation.manage"):
            raise PermissionDenied()
        return Response(ReservationSerializer(services.cancel_reservation(request.user, res, request=request)).data)


class LoanPolicyViewSet(mixins.ListModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    serializer_class = LoanPolicySerializer
    pagination_class = None

    def get_permissions(self):
        return [Capability("settings.manage" if self.action != "list" else "circulation.manage")()]

    def get_queryset(self):
        for mt in User.MemberType.values:
            LoanPolicy.for_member_type(mt)
        return LoanPolicy.objects.all()

    def perform_update(self, serializer):
        before = LoanPolicySerializer(serializer.instance).data
        obj = serializer.save()
        log_action(self.request.user, "policy.updated", obj, request=self.request, before=before, after=LoanPolicySerializer(obj).data)
