from django.db import models
from django.db.models import Max


class Category(models.Model):
    """FR-BK-06."""

    name = models.CharField(max_length=100, unique=True)
    description = models.TextField(blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name"]
        verbose_name_plural = "categories"

    def __str__(self):
        return self.name


class BookTitle(models.Model):
    """Catalogue-level record (one per title/edition). FR-BK-02/03."""

    book_id = models.CharField(max_length=20, unique=True, blank=True)
    title = models.CharField(max_length=300, db_index=True)
    authors = models.CharField(max_length=300, help_text="Comma-separated author names")
    edition = models.CharField(max_length=50, blank=True)
    publisher = models.CharField(max_length=200, blank=True)
    publication_year = models.PositiveSmallIntegerField(null=True, blank=True)
    isbn = models.CharField(max_length=20, blank=True, db_index=True)
    description = models.TextField(blank=True)
    keywords = models.CharField(max_length=500, blank=True)
    categories = models.ManyToManyField(Category, related_name="books", blank=True)  # FR-BK-07
    is_archived = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["title"]

    def __str__(self):
        return f"{self.book_id} {self.title}"

    def save(self, *args, **kwargs):
        self.isbn = normalize_isbn(self.isbn)
        super().save(*args, **kwargs)
        if not self.book_id:
            self.book_id = f"BK-{self.pk:05d}"
            super().save(update_fields=["book_id"])

    def next_copy_id(self):
        existing = self.copies.aggregate(m=Max("copy_number"))["m"] or 0
        return existing + 1


class BookCopy(models.Model):
    """One physical item with its own shelf location and status. FR-BK-04/05."""

    class Status(models.TextChoices):
        AVAILABLE = "AVAILABLE", "Available"
        BORROWED = "BORROWED", "Borrowed"
        RESERVED = "RESERVED", "Reserved (on hold)"
        LOST = "LOST", "Lost"
        DAMAGED = "DAMAGED", "Damaged"
        ARCHIVED = "ARCHIVED", "Archived"

    book = models.ForeignKey(BookTitle, on_delete=models.PROTECT, related_name="copies")
    copy_number = models.PositiveIntegerField()
    copy_id = models.CharField(max_length=30, unique=True, blank=True, help_text="Also printed as the barcode")
    floor = models.CharField(max_length=10)
    almirah_no = models.CharField("Almirah / shelf unit", max_length=10)
    row_no = models.CharField(max_length=10)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.AVAILABLE, db_index=True)
    acquisition_date = models.DateField(null=True, blank=True)
    acquisition_source = models.CharField(max_length=200, blank=True)
    price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    notes = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["book_id", "copy_number"]
        unique_together = [("book", "copy_number")]
        verbose_name_plural = "book copies"

    def __str__(self):
        return self.copy_id

    @property
    def location(self):
        return f"Floor {self.floor}, Almirah {self.almirah_no}, Row {self.row_no}"

    def save(self, *args, **kwargs):
        if not self.copy_number:
            self.copy_number = self.book.next_copy_id()
        if not self.copy_id:
            self.copy_id = f"CP-{self.book.pk:05d}-{self.copy_number:02d}"
        super().save(*args, **kwargs)


def normalize_isbn(value: str) -> str:
    return "".join(ch for ch in (value or "") if ch.isdigit() or ch in "Xx").upper()
