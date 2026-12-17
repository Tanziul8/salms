from django.conf import settings
from django.db import models

from apps.catalogue.models import Category
from apps.core.files import private_upload_path


class DigitalResource(models.Model):
    """FR-DL-01/02."""

    class Type(models.TextChoices):
        EBOOK = "EBOOK", "E-book"
        ARTICLE = "ARTICLE", "Article"
        THESIS = "THESIS", "Thesis"
        REPORT = "REPORT", "Report"
        LEARNING = "LEARNING", "Learning material"
        OTHER = "OTHER", "Other"

    class Access(models.TextChoices):
        PUBLIC = "PUBLIC", "Public (anyone)"
        INSTITUTION = "INSTITUTION", "Institution members only"
        RESTRICTED = "RESTRICTED", "Restricted (selected member types)"

    title = models.CharField(max_length=300)
    authors = models.CharField(max_length=300)
    resource_type = models.CharField(max_length=12, choices=Type.choices, default=Type.EBOOK)
    categories = models.ManyToManyField(Category, blank=True, related_name="digital_resources")
    publisher = models.CharField(max_length=200, blank=True)
    publication_year = models.PositiveSmallIntegerField(null=True, blank=True)
    description = models.TextField(blank=True)
    keywords = models.CharField(max_length=500, blank=True)
    file = models.FileField(upload_to=private_upload_path("digital"), null=True, blank=True)
    original_filename = models.CharField(max_length=255, blank=True)
    file_size = models.PositiveBigIntegerField(default=0)
    file_type = models.CharField(max_length=10, blank=True)
    external_url = models.URLField(blank=True)
    access_level = models.CharField(max_length=12, choices=Access.choices, default=Access.INSTITUTION)
    allowed_member_types = models.JSONField(default=list, blank=True, help_text="Used when access is RESTRICTED")
    allow_download = models.BooleanField(default=True, help_text="If off, members can view in the browser only")
    is_active = models.BooleanField(default=True)
    disabled_reason = models.CharField(max_length=300, blank=True)
    uploaded_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    uploaded_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    view_count = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["-uploaded_at"]

    def __str__(self):
        return self.title

    def can_access(self, user) -> bool:
        """FR-DL-04."""
        from apps.core.permissions import has_capability

        if has_capability(user, "digital.manage"):
            return True
        if not self.is_active:
            return False
        if self.access_level == self.Access.PUBLIC:
            return True
        if not (user and user.is_authenticated and user.status == "ACTIVE"):
            return False
        if self.access_level == self.Access.INSTITUTION:
            return True
        return user.member_type in (self.allowed_member_types or [])
