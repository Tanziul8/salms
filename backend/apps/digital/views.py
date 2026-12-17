from django.db.models import F, Q
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotAuthenticated, NotFound, PermissionDenied
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from apps.core.audit import log_action
from apps.core.files import stream_file
from apps.core.permissions import Capability, has_capability

from .models import DigitalResource
from .serializers import DigitalResourceSerializer


class DigitalResourceViewSet(viewsets.ModelViewSet):
    """FR-DL-01..08. Metadata is browsable; files go only through `file/`, after a permission check."""

    serializer_class = DigitalResourceSerializer
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    filter_backends = []
    http_method_names = ["get", "post", "patch", "head", "options"]

    def get_permissions(self):
        if self.action in ("list", "retrieve", "file"):
            return [AllowAny()]
        return [Capability("digital.manage")()]

    def get_queryset(self):
        qs = DigitalResource.objects.prefetch_related("categories")
        p = self.request.query_params
        if not has_capability(self.request.user, "digital.manage"):
            qs = qs.filter(is_active=True)
        elif p.get("active") in ("0", "false"):
            qs = qs.filter(is_active=False)
        q = (p.get("q") or "").strip()
        for token in q.split():
            qs = qs.filter(Q(title__icontains=token) | Q(authors__icontains=token) | Q(keywords__icontains=token) | Q(description__icontains=token))
        if p.get("title"):
            qs = qs.filter(title__icontains=p["title"])
        if p.get("author"):
            qs = qs.filter(authors__icontains=p["author"])
        if p.get("type"):
            qs = qs.filter(resource_type=p["type"])
        if p.get("category"):
            qs = qs.filter(categories__id=p["category"])
        if p.get("access"):
            qs = qs.filter(access_level=p["access"])
        return qs.distinct().order_by("-uploaded_at")

    def perform_create(self, serializer):
        obj = serializer.save(uploaded_by=self.request.user)
        log_action(self.request.user, "digital.created", obj, request=self.request, access=obj.access_level)

    def perform_update(self, serializer):
        obj = serializer.save()
        changed = sorted(k for k in serializer.validated_data.keys())
        log_action(self.request.user, "digital.updated", obj, request=self.request, fields=changed)

    @action(detail=True, methods=["post"])
    def disable(self, request, pk=None):
        """FR-DL-07: remove access but keep metadata and history."""
        obj = self.get_object()
        obj.is_active = False
        obj.disabled_reason = (request.data.get("reason") or "").strip()[:300]
        obj.save(update_fields=["is_active", "disabled_reason"])
        log_action(request.user, "digital.disabled", obj, request=request, reason=obj.disabled_reason)
        return Response(self.get_serializer(obj).data)

    @action(detail=True, methods=["post"])
    def enable(self, request, pk=None):
        obj = self.get_object()
        obj.is_active = True
        obj.disabled_reason = ""
        obj.save(update_fields=["is_active", "disabled_reason"])
        log_action(request.user, "digital.enabled", obj, request=request)
        return Response(self.get_serializer(obj).data)

    @action(detail=True, methods=["get"])
    def file(self, request, pk=None):
        obj = DigitalResource.objects.filter(pk=pk).first()
        if obj is None:
            raise NotFound()
        if not obj.can_access(request.user):
            if not request.user.is_authenticated:
                raise NotAuthenticated("Please log in to open this resource.")
            raise PermissionDenied("You do not have access to this resource.")
        if not obj.file:
            raise NotFound("This resource is an external link, not a stored file.")
        download = request.query_params.get("download") in ("1", "true")
        if download and not obj.allow_download and not has_capability(request.user, "digital.manage"):
            raise PermissionDenied("This resource can be viewed but not downloaded.")
        DigitalResource.objects.filter(pk=obj.pk).update(view_count=F("view_count") + 1)
        name = obj.original_filename or f"resource-{obj.pk}.{obj.file_type}"
        return stream_file(obj.file, name, as_attachment=download)
