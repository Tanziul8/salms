from rest_framework.exceptions import AuthenticationFailed
from rest_framework_simplejwt.authentication import JWTAuthentication

BLOCKED_STATUSES = {"REJECTED", "DEACTIVATED"}


class StatusAwareJWTAuthentication(JWTAuthentication):
    """Re-checks account status on every request so deactivation is immediate."""

    def get_user(self, validated_token):
        user = super().get_user(validated_token)
        if user.status in BLOCKED_STATUSES:
            raise AuthenticationFailed("This account is not active.", code="account_inactive")
        return user
