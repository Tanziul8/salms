from django.conf import settings
from django.db import models


class AuditLog(models.Model):
    """FR-REP-04/05, NFR-10: who did what, when, to which record."""

    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="audit_entries"
    )
    actor_label = models.CharField(max_length=255, blank=True)  # kept even if the account is later removed
    action = models.CharField(max_length=64, db_index=True)
    entity_type = models.CharField(max_length=64, db_index=True)
    entity_id = models.CharField(max_length=64, blank=True, db_index=True)
    entity_label = models.CharField(max_length=255, blank=True)
    timestamp = models.DateTimeField(auto_now_add=True, db_index=True)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    metadata = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["-timestamp"]

    def __str__(self):
        return f"{self.timestamp:%Y-%m-%d %H:%M} {self.actor_label} {self.action} {self.entity_type}#{self.entity_id}"


class Notification(models.Model):
    class Type(models.TextChoices):
        ACCOUNT = "ACCOUNT", "Account"
        LOAN = "LOAN", "Loan"
        DUE_REMINDER = "DUE_REMINDER", "Due reminder"
        OVERDUE = "OVERDUE", "Overdue"
        RESERVATION = "RESERVATION", "Reservation"
        PUBLICATION = "PUBLICATION", "Publication"
        BLOG = "BLOG", "Blog"
        SYSTEM = "SYSTEM", "System"

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="notifications")
    type = models.CharField(max_length=20, choices=Type.choices, default=Type.SYSTEM)
    message = models.CharField(max_length=500)
    link = models.CharField(max_length=255, blank=True)
    is_read = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]


class LibrarySettings(models.Model):
    """Singleton holding institution policy (FR-CIR-06, FR-CIR-10: nothing hard-coded)."""

    library_name = models.CharField(max_length=200, default="University Central Library")
    institution_name = models.CharField(max_length=200, default="Your University")
    fines_enabled = models.BooleanField(default=True)
    fine_per_day = models.DecimalField(max_digits=8, decimal_places=2, default=5)
    max_fine_per_loan = models.DecimalField(max_digits=8, decimal_places=2, default=500)
    currency = models.CharField(max_length=10, default="BDT")
    grace_days = models.PositiveSmallIntegerField(default=0)
    renewals_enabled = models.BooleanField(default=True)
    reservations_enabled = models.BooleanField(default=True)
    reservation_hold_days = models.PositiveSmallIntegerField(default=3)
    block_checkout_when_overdue = models.BooleanField(default=True)
    reminder_days_before_due = models.PositiveSmallIntegerField(default=2)
    blog_comments_enabled = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name_plural = "library settings"

    def save(self, *args, **kwargs):
        self.pk = 1
        super().save(*args, **kwargs)

    @classmethod
    def load(cls) -> "LibrarySettings":
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj
