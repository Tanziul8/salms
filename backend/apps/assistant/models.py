from django.conf import settings
from django.db import models


class AIUsageLog(models.Model):
    """FR-AI-10: usage metrics only. The chat text itself is NOT stored."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    provider = models.CharField(max_length=30)
    ai_used = models.BooleanField(default=False)
    outcome = models.CharField(max_length=30)  # ok | no_results | ai_unavailable | ai_error | rate_limited
    latency_ms = models.PositiveIntegerField(default=0)
    results_found = models.PositiveSmallIntegerField(default=0)
    recommendations_shown = models.PositiveSmallIntegerField(default=0)
    ungrounded_ids_dropped = models.PositiveSmallIntegerField(default=0)
    prompt_chars = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["-created_at"]
