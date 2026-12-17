from rest_framework import serializers

from .models import BookCopy, BookTitle, Category


class CategorySerializer(serializers.ModelSerializer):
    book_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Category
        fields = ["id", "name", "description", "is_active", "book_count"]

    def validate_name(self, value):
        value = value.strip()
        qs = Category.objects.filter(name__iexact=value)
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("A category with this name already exists.")
        return value


class CopySerializer(serializers.ModelSerializer):
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    location = serializers.CharField(read_only=True)
    book_title = serializers.CharField(source="book.title", read_only=True)
    book_code = serializers.CharField(source="book.book_id", read_only=True)

    class Meta:
        model = BookCopy
        fields = [
            "id", "copy_id", "copy_number", "book", "book_title", "book_code", "floor", "almirah_no", "row_no",
            "location", "status", "status_display", "acquisition_date", "acquisition_source", "price", "notes",
            "created_at",
        ]
        read_only_fields = ["copy_id", "copy_number", "created_at"]

    def validate_status(self, value):
        # Borrowed/Reserved are set only by circulation, never by hand.
        if value in (BookCopy.Status.BORROWED, BookCopy.Status.RESERVED):
            if not self.instance or self.instance.status != value:
                raise serializers.ValidationError("Borrowed/Reserved status is set automatically by circulation.")
        if self.instance and self.instance.status == BookCopy.Status.BORROWED and value != BookCopy.Status.BORROWED:
            raise serializers.ValidationError("This copy is on loan. Record a return first.")
        return value


class PublicCopySerializer(serializers.ModelSerializer):
    """What members/guests see: location + status, no acquisition/price data."""

    status_display = serializers.CharField(source="get_status_display", read_only=True)
    location = serializers.CharField(read_only=True)

    class Meta:
        model = BookCopy
        fields = ["copy_id", "floor", "almirah_no", "row_no", "location", "status", "status_display"]


class BookListSerializer(serializers.ModelSerializer):
    categories = CategorySerializer(many=True, read_only=True)
    total_copies = serializers.IntegerField(read_only=True)
    available_copies = serializers.IntegerField(read_only=True)

    class Meta:
        model = BookTitle
        fields = [
            "id", "book_id", "title", "authors", "edition", "publisher", "publication_year", "isbn",
            "categories", "total_copies", "available_copies", "is_archived",
        ]


class BookDetailSerializer(BookListSerializer):
    copies = serializers.SerializerMethodField()
    category_ids = serializers.PrimaryKeyRelatedField(
        source="categories", queryset=Category.objects.all(), many=True, write_only=True, required=False
    )

    class Meta(BookListSerializer.Meta):
        fields = BookListSerializer.Meta.fields + ["description", "keywords", "category_ids", "copies", "created_at", "updated_at"]
        read_only_fields = ["book_id", "created_at", "updated_at"]

    def get_copies(self, obj):
        request = self.context.get("request")
        from apps.core.permissions import has_capability

        qs = obj.copies.all()
        if request and has_capability(request.user, "catalogue.manage"):
            return CopySerializer(qs, many=True).data
        return PublicCopySerializer(qs.exclude(status=BookCopy.Status.ARCHIVED), many=True).data

    def validate_publication_year(self, value):
        if value and not (1000 <= value <= 2100):
            raise serializers.ValidationError("Enter a valid year.")
        return value


class BookCreateSerializer(BookDetailSerializer):
    """Create a title and (optionally) its first copies in one step."""

    initial_copies = serializers.ListField(child=serializers.DictField(), write_only=True, required=False)
    confirm_duplicate = serializers.BooleanField(write_only=True, required=False, default=False)

    class Meta(BookDetailSerializer.Meta):
        fields = BookDetailSerializer.Meta.fields + ["initial_copies", "confirm_duplicate"]
