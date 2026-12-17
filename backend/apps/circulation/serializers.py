from rest_framework import serializers

from apps.core.models import LibrarySettings

from .models import Loan, LoanPolicy, Reservation
from .services import calculate_fine


class LoanSerializer(serializers.ModelSerializer):
    copy_id = serializers.CharField(source="copy.copy_id", read_only=True)
    book_pk = serializers.IntegerField(source="copy.book.pk", read_only=True)
    book_id = serializers.CharField(source="copy.book.book_id", read_only=True)
    book_title = serializers.CharField(source="copy.book.title", read_only=True)
    book_authors = serializers.CharField(source="copy.book.authors", read_only=True)
    location = serializers.CharField(source="copy.location", read_only=True)
    member_id = serializers.IntegerField(source="user.pk", read_only=True)
    member_name = serializers.CharField(source="user.full_name", read_only=True)
    member_library_id = serializers.CharField(source="user.library_id", read_only=True)
    member_institutional_id = serializers.CharField(source="user.institutional_id", read_only=True)
    processed_by_name = serializers.CharField(source="processed_by.full_name", read_only=True)
    returned_to_name = serializers.CharField(source="returned_to.full_name", read_only=True, default=None)
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    is_overdue = serializers.BooleanField(read_only=True)
    days_overdue = serializers.IntegerField(read_only=True)
    current_fine = serializers.SerializerMethodField()
    currency = serializers.SerializerMethodField()

    class Meta:
        model = Loan
        fields = [
            "id", "copy_id", "book_pk", "book_id", "book_title", "book_authors", "location",
            "member_id", "member_name", "member_library_id", "member_institutional_id",
            "checkout_date", "due_date", "return_date", "status", "status_display", "is_overdue", "days_overdue",
            "renew_count", "processed_by_name", "returned_to_name", "return_condition",
            "fine_amount", "fine_paid", "fine_waived", "current_fine", "currency", "notes",
        ]

    def get_current_fine(self, obj):
        return str(calculate_fine(obj) if obj.status == Loan.Status.ACTIVE else obj.fine_amount)

    def get_currency(self, obj):
        return LibrarySettings.load().currency


class ReservationSerializer(serializers.ModelSerializer):
    book_title = serializers.CharField(source="book.title", read_only=True)
    book_code = serializers.CharField(source="book.book_id", read_only=True)
    member_name = serializers.CharField(source="user.full_name", read_only=True)
    member_library_id = serializers.CharField(source="user.library_id", read_only=True)
    copy_code = serializers.CharField(source="copy.copy_id", read_only=True, default=None)
    location = serializers.CharField(source="copy.location", read_only=True, default=None)
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    queue_position = serializers.IntegerField(read_only=True)

    class Meta:
        model = Reservation
        fields = [
            "id", "book", "book_title", "book_code", "member_name", "member_library_id", "copy_code", "location",
            "request_date", "status", "status_display", "ready_until", "queue_position", "closed_at",
        ]
        read_only_fields = ["status", "ready_until", "closed_at"]


class LoanPolicySerializer(serializers.ModelSerializer):
    class Meta:
        model = LoanPolicy
        fields = ["id", "member_type", "max_loans", "loan_days", "max_renewals", "renewal_days", "max_reservations"]
        read_only_fields = ["member_type"]


class MemberSummarySerializer(serializers.Serializer):
    """FR-QR-04: only what the circulation desk needs."""

    id = serializers.IntegerField()
    full_name = serializers.CharField()
    library_id = serializers.CharField()
    institutional_id = serializers.CharField()
    department = serializers.CharField()
    member_type = serializers.CharField(source="get_member_type_display")
    status = serializers.CharField()
    status_display = serializers.CharField(source="get_status_display")
