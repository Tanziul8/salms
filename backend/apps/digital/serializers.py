from django.conf import settings
from rest_framework import serializers

from apps.catalogue.models import Category
from apps.catalogue.serializers import CategorySerializer
from apps.core.files import validate_upload

from .models import DigitalResource


class DigitalResourceSerializer(serializers.ModelSerializer):
    categories = CategorySerializer(many=True, read_only=True)
    category_ids = serializers.PrimaryKeyRelatedField(source="categories", queryset=Category.objects.all(), many=True, write_only=True, required=False)
    file = serializers.FileField(write_only=True, required=False)
    resource_type_display = serializers.CharField(source="get_resource_type_display", read_only=True)
    access_level_display = serializers.CharField(source="get_access_level_display", read_only=True)
    can_access = serializers.SerializerMethodField()
    has_file = serializers.SerializerMethodField()
    external_url = serializers.URLField(required=False, allow_blank=True)

    class Meta:
        model = DigitalResource
        fields = [
            "id", "title", "authors", "resource_type", "resource_type_display", "categories", "category_ids",
            "publisher", "publication_year", "description", "keywords", "file", "has_file", "original_filename",
            "file_size", "file_type", "external_url", "access_level", "access_level_display", "allowed_member_types",
            "allow_download", "is_active", "disabled_reason", "uploaded_at", "updated_at", "view_count", "can_access",
        ]
        read_only_fields = ["original_filename", "file_size", "file_type", "uploaded_at", "updated_at", "view_count", "is_active", "disabled_reason"]

    def get_can_access(self, obj):
        return obj.can_access(self.context["request"].user)

    def get_has_file(self, obj):
        return bool(obj.file)

    def to_representation(self, obj):
        data = super().to_representation(obj)
        # Never hand out an external link the user may not open (FR-DL-05).
        if not data["can_access"]:
            data["external_url"] = ""
        return data

    def validate_file(self, f):
        self._ext = validate_upload(f, settings.ALLOWED_DOCUMENT_EXTENSIONS)
        return f

    def validate(self, attrs):
        has_file = attrs.get("file") or (self.instance and self.instance.file)
        url = attrs.get("external_url", self.instance.external_url if self.instance else "")
        if not has_file and not url:
            raise serializers.ValidationError({"file": ["Upload a file or give an external link."]})
        access = attrs.get("access_level", self.instance.access_level if self.instance else None)
        if access == DigitalResource.Access.RESTRICTED and not attrs.get("allowed_member_types", self.instance.allowed_member_types if self.instance else []):
            raise serializers.ValidationError({"allowed_member_types": ["Choose who may open a restricted resource."]})
        if "file" in attrs:
            f = attrs["file"]
            attrs["original_filename"] = f.name[:255]
            attrs["file_size"] = f.size
            attrs["file_type"] = self._ext
        return attrs
