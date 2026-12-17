from rest_framework import serializers

from .models import AuditLog, LibrarySettings, Notification


class NotificationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Notification
        fields = ["id", "type", "message", "link", "is_read", "created_at"]
        read_only_fields = ["type", "message", "link", "created_at"]


class LibrarySettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = LibrarySettings
        exclude = ["id"]
        read_only_fields = ["updated_at"]

    def validate(self, attrs):
        for f in ("fine_per_day", "max_fine_per_loan"):
            if f in attrs and attrs[f] < 0:
                raise serializers.ValidationError({f: ["Must be zero or more."]})
        return attrs


class PublicSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = LibrarySettings
        fields = ["library_name", "institution_name", "fines_enabled", "currency", "renewals_enabled", "reservations_enabled", "blog_comments_enabled"]


class AuditLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = AuditLog
        fields = ["id", "actor", "actor_label", "action", "entity_type", "entity_id", "entity_label", "timestamp", "ip_address", "metadata"]
