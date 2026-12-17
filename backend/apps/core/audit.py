from .models import AuditLog, Notification


def _client_ip(request):
    if request is None:
        return None
    forwarded = request.META.get("HTTP_X_FORWARDED_FOR")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.META.get("REMOTE_ADDR")


def log_action(actor, action: str, obj=None, *, request=None, entity_type: str = "", entity_id="", label: str = "", **metadata):
    """Record an audit entry. `obj` may be any model instance."""
    if obj is not None:
        entity_type = entity_type or obj.__class__.__name__
        entity_id = entity_id or str(obj.pk)
        label = label or str(obj)[:255]
    actor_obj = actor if (actor is not None and getattr(actor, "is_authenticated", False)) else None
    return AuditLog.objects.create(
        actor=actor_obj,
        actor_label=(f"{actor_obj.full_name} <{actor_obj.email}>" if actor_obj else "system")[:255],
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id),
        entity_label=label,
        ip_address=_client_ip(request),
        metadata=metadata,
    )


def notify(user, message: str, type: str = Notification.Type.SYSTEM, link: str = ""):
    return Notification.objects.create(user=user, message=message[:500], type=type, link=link)
