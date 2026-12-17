from decimal import Decimal

from django.conf import settings
from django.db import models
from django.utils import timezone

from apps.catalogue.models import BookCopy, BookTitle


class LoanPolicy(models.Model):
    """FR-CIR-06: configurable loan rules, one row per member type."""

    member_type = models.CharField(max_length=20, unique=True)
    max_loans = models.PositiveSmallIntegerField(default=3)
    loan_days = models.PositiveSmallIntegerField(default=14)
    max_renewals = models.PositiveSmallIntegerField(default=2)
    renewal_days = models.PositiveSmallIntegerField(default=14)
    max_reservations = models.PositiveSmallIntegerField(default=3)

    class Meta:
        ordering = ["member_type"]

    def __str__(self):
        return f"{self.member_type}: {self.max_loans} books / {self.loan_days} days"

    DEFAULTS = {
        "STUDENT": dict(max_loans=3, loan_days=14, max_renewals=2, renewal_days=14, max_reservations=3),
        "FACULTY": dict(max_loans=10, loan_days=30, max_renewals=3, renewal_days=30, max_reservations=5),
        "RESEARCHER": dict(max_loans=5, loan_days=21, max_renewals=2, renewal_days=21, max_reservations=3),
        "STAFF": dict(max_loans=5, loan_days=21, max_renewals=2, renewal_days=21, max_reservations=3),
    }

    @classmethod
    def for_member_type(cls, member_type: str) -> "LoanPolicy":
        policy = cls.objects.filter(member_type=member_type).first()
        if policy is None:
            policy = cls.objects.create(member_type=member_type, **cls.DEFAULTS.get(member_type, cls.DEFAULTS["STUDENT"]))
        return policy


class Loan(models.Model):
    """FR-CIR-02."""

    class Status(models.TextChoices):
        ACTIVE = "ACTIVE", "Active"
        RETURNED = "RETURNED", "Returned"
        LOST = "LOST", "Lost"

    copy = models.ForeignKey(BookCopy, on_delete=models.PROTECT, related_name="loans")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="loans")
    checkout_date = models.DateTimeField(default=timezone.now)
    due_date = models.DateField()
    return_date = models.DateTimeField(null=True, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.ACTIVE, db_index=True)
    renew_count = models.PositiveSmallIntegerField(default=0)
    processed_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="processed_loans")
    returned_to = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="received_returns")
    return_condition = models.CharField(max_length=12, blank=True)
    fine_amount = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal("0"))
    fine_paid = models.BooleanField(default=False)
    fine_paid_at = models.DateTimeField(null=True, blank=True)
    fine_waived = models.BooleanField(default=False)
    last_reminder_on = models.DateField(null=True, blank=True)
    notes = models.CharField(max_length=300, blank=True)

    class Meta:
        ordering = ["-checkout_date"]
        constraints = [
            # A copy can be on only one active loan at a time.
            models.UniqueConstraint(fields=["copy"], condition=models.Q(status="ACTIVE"), name="one_active_loan_per_copy"),
        ]

    def __str__(self):
        return f"Loan #{self.pk} {self.copy.copy_id} -> {self.user.institutional_id}"

    @property
    def is_overdue(self):
        return self.status == self.Status.ACTIVE and self.due_date < timezone.localdate()

    @property
    def days_overdue(self):
        end = timezone.localtime(self.return_date).date() if self.return_date else timezone.localdate()
        return max(0, (end - self.due_date).days)


class Reservation(models.Model):
    """FR-CIR-07: queue for a title; when a copy comes back it is held for the first person."""

    class Status(models.TextChoices):
        WAITING = "WAITING", "Waiting"
        READY = "READY", "Ready for pickup"
        FULFILLED = "FULFILLED", "Fulfilled"
        CANCELLED = "CANCELLED", "Cancelled"
        EXPIRED = "EXPIRED", "Expired"

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="reservations")
    book = models.ForeignKey(BookTitle, on_delete=models.CASCADE, related_name="reservations")
    copy = models.ForeignKey(BookCopy, null=True, blank=True, on_delete=models.SET_NULL, related_name="holds")
    request_date = models.DateTimeField(auto_now_add=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.WAITING, db_index=True)
    ready_until = models.DateField(null=True, blank=True)
    closed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["request_date"]

    OPEN = (Status.WAITING, Status.READY)

    @property
    def queue_position(self):
        if self.status != self.Status.WAITING:
            return None
        return Reservation.objects.filter(book=self.book, status=self.Status.WAITING, request_date__lt=self.request_date).count() + 1
