from django.conf import settings
from django.db import models
from django.utils import timezone
from django.utils.text import slugify

from apps.core.files import private_upload_path


class Publication(models.Model):
    """FR-PUB-01..07."""

    class Status(models.TextChoices):
        DRAFT = "DRAFT", "Draft"
        SUBMITTED = "SUBMITTED", "Submitted"
        UNDER_REVIEW = "UNDER_REVIEW", "Under review"
        REVISION_REQUESTED = "REVISION_REQUESTED", "Revision requested"
        APPROVED = "APPROVED", "Approved"
        REJECTED = "REJECTED", "Rejected"
        PUBLISHED = "PUBLISHED", "Published"

    class Visibility(models.TextChoices):
        PUBLIC = "PUBLIC", "Public"
        INSTITUTION = "INSTITUTION", "Institution members only"

    class Kind(models.TextChoices):
        ARTICLE = "ARTICLE", "Journal/conference article"
        THESIS = "THESIS", "Thesis/dissertation"
        PROJECT = "PROJECT", "Project report"
        PAPER = "PAPER", "Student paper"
        OTHER = "OTHER", "Other"

    record_id = models.CharField(max_length=20, unique=True, null=True, blank=True)  # persistent ID, FR-PUB-06
    submitter = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="publications")
    title = models.CharField(max_length=300)
    authors = models.CharField(max_length=500)
    abstract = models.TextField()
    keywords = models.CharField(max_length=300)
    kind = models.CharField(max_length=10, choices=Kind.choices, default=Kind.PAPER)
    department = models.CharField(max_length=120, blank=True)
    file = models.FileField(upload_to=private_upload_path("publications"), null=True, blank=True)
    original_filename = models.CharField(max_length=255, blank=True)
    external_link = models.URLField(blank=True)
    doi = models.CharField(max_length=100, blank=True)
    visibility = models.CharField(max_length=12, choices=Visibility.choices, default=Visibility.PUBLIC)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.DRAFT, db_index=True)
    rights_confirmed = models.BooleanField(default=False)
    rights_confirmed_at = models.DateTimeField(null=True, blank=True)
    reviewer = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="reviewed_publications")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    submitted_at = models.DateTimeField(null=True, blank=True)
    decided_at = models.DateTimeField(null=True, blank=True)
    published_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-updated_at"]

    def __str__(self):
        return self.record_id or f"Draft #{self.pk}: {self.title}"

    EDITABLE_BY_SUBMITTER = (Status.DRAFT, Status.REVISION_REQUESTED)

    def assign_record_id(self):
        if not self.record_id:
            self.record_id = f"PUB-{timezone.now().year}-{self.pk:04d}"


class ReviewComment(models.Model):
    publication = models.ForeignKey(Publication, on_delete=models.CASCADE, related_name="comments")
    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    message = models.TextField()
    decision = models.CharField(max_length=20, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at"]


class BlogPost(models.Model):
    """FR-BLOG-01..06."""

    class Status(models.TextChoices):
        DRAFT = "DRAFT", "Draft"
        SUBMITTED = "SUBMITTED", "Submitted"
        PUBLISHED = "PUBLISHED", "Published"
        REJECTED = "REJECTED", "Rejected"
        ARCHIVED = "ARCHIVED", "Archived"

    class Category(models.TextChoices):
        EDUCATIONAL = "EDUCATIONAL", "Educational article"
        STORY = "STORY", "Story"
        BOOK_REVIEW = "BOOK_REVIEW", "Book review"
        NEWS = "NEWS", "Library news"
        OTHER = "OTHER", "Other"

    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="blog_posts")
    title = models.CharField(max_length=200)
    slug = models.SlugField(max_length=220, unique=True, blank=True)
    summary = models.CharField(max_length=300, blank=True)
    body = models.TextField()
    category = models.CharField(max_length=12, choices=Category.choices, default=Category.EDUCATIONAL)
    tags = models.CharField(max_length=200, blank=True, help_text="Comma-separated")
    cover_image = models.ImageField(upload_to=private_upload_path("blog"), null=True, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.DRAFT, db_index=True)
    moderation_note = models.TextField(blank=True)
    moderated_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    comments_enabled = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    submitted_at = models.DateTimeField(null=True, blank=True)
    published_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-published_at", "-updated_at"]

    def __str__(self):
        return self.title

    def save(self, *args, **kwargs):
        if not self.slug:
            base = slugify(self.title)[:200] or "post"
            slug, n = base, 2
            while BlogPost.objects.filter(slug=slug).exclude(pk=self.pk).exists():
                slug, n = f"{base}-{n}", n + 1
            self.slug = slug
        super().save(*args, **kwargs)

    @property
    def tag_list(self):
        return [t.strip() for t in self.tags.split(",") if t.strip()]


class BlogComment(models.Model):
    post = models.ForeignKey(BlogPost, on_delete=models.CASCADE, related_name="comments")
    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    body = models.TextField(max_length=2000)
    is_hidden = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at"]
