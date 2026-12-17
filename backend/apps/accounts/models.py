import secrets

from django.conf import settings
from django.contrib.auth.models import AbstractUser, BaseUserManager
from django.db import models
from django.utils import timezone


class UserManager(BaseUserManager):
    use_in_migrations = True

    def create_user(self, email, password=None, **extra):
        if not email:
            raise ValueError("Email is required")
        email = self.normalize_email(email).lower()
        user = self.model(email=email, **extra)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, email, password=None, **extra):
        extra.setdefault("role", User.Role.SUPER_ADMIN)
        extra.setdefault("status", User.Status.ACTIVE)
        extra.setdefault("is_staff", True)
        extra.setdefault("is_superuser", True)
        extra.setdefault("full_name", "Super Administrator")
        extra.setdefault("institutional_id", f"ADMIN-{secrets.token_hex(3).upper()}")
        user = self.create_user(email, password, **extra)
        user.assign_library_id()
        return user


class User(AbstractUser):
    class Role(models.TextChoices):
        SUPER_ADMIN = "SUPER_ADMIN", "Super Administrator"
        LIBRARIAN = "LIBRARIAN", "Librarian"
        MEMBER = "MEMBER", "Member"

    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending approval"
        CORRECTION_REQUESTED = "CORRECTION_REQUESTED", "Correction requested"
        ACTIVE = "ACTIVE", "Active"
        REJECTED = "REJECTED", "Rejected"
        DEACTIVATED = "DEACTIVATED", "Deactivated"

    class MemberType(models.TextChoices):
        STUDENT = "STUDENT", "Student"
        FACULTY = "FACULTY", "Faculty"
        RESEARCHER = "RESEARCHER", "Researcher"
        STAFF = "STAFF", "Staff"

    username = None
    first_name = None
    last_name = None
    email = models.EmailField(unique=True)
    full_name = models.CharField(max_length=150)
    institutional_id = models.CharField(max_length=50, unique=True)
    department = models.CharField(max_length=120, blank=True)
    phone = models.CharField(max_length=30, blank=True)
    member_type = models.CharField(max_length=20, choices=MemberType.choices, default=MemberType.STUDENT)
    role = models.CharField(max_length=20, choices=Role.choices, default=Role.MEMBER, db_index=True)
    status = models.CharField(max_length=24, choices=Status.choices, default=Status.PENDING, db_index=True)
    status_note = models.TextField(blank=True)
    library_id = models.CharField(max_length=30, unique=True, null=True, blank=True)
    approved_at = models.DateTimeField(null=True, blank=True)
    approved_by = models.ForeignKey("self", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = []

    objects = UserManager()

    class Meta:
        ordering = ["-date_joined"]

    def __str__(self):
        return f"{self.full_name} ({self.institutional_id})"

    def save(self, *args, **kwargs):
        self.email = self.email.lower()
        self.institutional_id = self.institutional_id.strip().upper()
        super().save(*args, **kwargs)

    @property
    def is_library_staff(self):
        return self.role in (self.Role.SUPER_ADMIN, self.Role.LIBRARIAN)

    def assign_library_id(self):
        """FR-QR-01: unique library ID, created when the account is approved."""
        if not self.library_id:
            year = timezone.now().year
            self.library_id = f"LIB-{year}-{self.pk:05d}"
            self.save(update_fields=["library_id"])
        return self.library_id

    def active_qr_token(self):
        token = self.qr_tokens.filter(revoked_at__isnull=True).first()
        if token is None and self.status == self.Status.ACTIVE and self.library_id:
            token = QRToken.issue(self)
        return token


def _new_token():
    # 32 random bytes -> non-guessable, contains no personal data (SRS 7.2)
    return secrets.token_urlsafe(32)


class QRToken(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="qr_tokens")
    token = models.CharField(max_length=64, unique=True, default=_new_token)
    created_at = models.DateTimeField(auto_now_add=True)
    revoked_at = models.DateTimeField(null=True, blank=True)
    revoke_reason = models.CharField(max_length=200, blank=True)

    class Meta:
        ordering = ["-created_at"]

    QR_PREFIX = "SALMS:"

    @property
    def qr_payload(self):
        return f"{self.QR_PREFIX}{self.token}"

    @classmethod
    def issue(cls, user, reason: str = "Reissued"):
        cls.objects.filter(user=user, revoked_at__isnull=True).update(revoked_at=timezone.now(), revoke_reason=reason)
        return cls.objects.create(user=user)

    @classmethod
    def parse(cls, raw: str) -> str:
        raw = (raw or "").strip()
        if raw.startswith(cls.QR_PREFIX):
            raw = raw[len(cls.QR_PREFIX):]
        return raw


class UserPreference(models.Model):
    """FR-AI-09: user-controlled personalisation data."""

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="preference")
    preferred_subjects = models.CharField(max_length=300, blank=True)
    interests = models.CharField(max_length=300, blank=True)
    language = models.CharField(max_length=20, default="en")
    use_for_ai = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)
