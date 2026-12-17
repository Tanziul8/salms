from datetime import timedelta

from django.db.models import Avg, Count, Q
from django.utils import timezone
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.core.permissions import Capability, IsApprovedUser

from .models import AIUsageLog
from .providers import get_provider
from .services import chat


class ChatInput(serializers.Serializer):
    message = serializers.CharField(max_length=1000)
    history = serializers.ListField(child=serializers.DictField(), required=False, max_length=12)


class ChatView(APIView):
    permission_classes = [IsApprovedUser]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "ai"

    def post(self, request):
        s = ChatInput(data=request.data)
        s.is_valid(raise_exception=True)
        return Response(chat(request.user, s.validated_data["message"], s.validated_data.get("history")))


class AssistantStatusView(APIView):
    permission_classes = [IsApprovedUser]

    def get(self, request):
        return Response({"ai_configured": get_provider().name != "none"})


class AIMetricsView(APIView):
    """FR-AI-10: aggregate usage for staff; no chat content exists to show."""

    permission_classes = [Capability("reports.view")]

    def get(self, request):
        since = timezone.now() - timedelta(days=int(request.query_params.get("days", 30)))
        qs = AIUsageLog.objects.filter(created_at__gte=since)
        agg = qs.aggregate(
            total=Count("id"), ai_used=Count("id", filter=Q(ai_used=True)), avg_latency=Avg("latency_ms"),
            avg_results=Avg("results_found"), no_results=Count("id", filter=Q(outcome="no_results")),
        )
        agg["outcomes"] = list(qs.values("outcome").annotate(n=Count("id")).order_by("-n"))
        agg["ungrounded_dropped"] = sum(qs.values_list("ungrounded_ids_dropped", flat=True))
        return Response(agg)
