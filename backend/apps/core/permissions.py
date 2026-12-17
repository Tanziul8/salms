"""Role-based access control (SRS 2.2, NFR-04).

Every protected endpoint declares the capability it needs. The mapping from
roles to capabilities lives in ROLE_CAPABILITIES, so roles can be changed in
one place without touching views.
"""
from rest_framework.permissions import SAFE_METHODS, BasePermission

SUPER_ADMIN = "SUPER_ADMIN"
LIBRARIAN = "LIBRARIAN"
MEMBER = "MEMBER"

ALL_CAPABILITIES = {
    "users.view",
    "users.manage",          # edit/deactivate members, create member accounts
    "registrations.approve",
    "roles.assign",          # change roles, create librarians/admins
    "catalogue.manage",
    "circulation.manage",
    "digital.manage",
    "content.moderate",      # publications + blog
    "reports.view",
    "settings.manage",
    "audit.view",
}

ROLE_CAPABILITIES = {
    SUPER_ADMIN: set(ALL_CAPABILITIES),
    LIBRARIAN: {
        "users.view",
        "users.manage",
        "registrations.approve",
        "catalogue.manage",
        "circulation.manage",
        "digital.manage",
        "content.moderate",
        "reports.view",
    },
    MEMBER: set(),
}


def has_capability(user, capability: str) -> bool:
    if not user or not user.is_authenticated:
        return False
    if user.status != "ACTIVE":
        return False
    return capability in ROLE_CAPABILITIES.get(user.role, set())


def is_staff_user(user) -> bool:
    return bool(user and user.is_authenticated and user.role in (SUPER_ADMIN, LIBRARIAN) and user.status == "ACTIVE")


def Capability(capability: str, read_only_public: bool = False):
    """Permission class factory: Capability("catalogue.manage")."""

    class _HasCapability(BasePermission):
        message = "You do not have permission to perform this action."

        def has_permission(self, request, view):
            if read_only_public and request.method in SAFE_METHODS:
                return True
            return has_capability(request.user, capability)

    _HasCapability.__name__ = f"Has_{capability.replace('.', '_')}"
    return _HasCapability


class IsApprovedUser(BasePermission):
    """Logged in AND account approved (status ACTIVE)."""

    message = "Your account must be approved before you can use this feature."

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and request.user.status == "ACTIVE")


class StaffWriteOrReadOnly(BasePermission):
    """Anyone may read; only holders of `capability` may write. Set view.write_capability."""

    def has_permission(self, request, view):
        if request.method in SAFE_METHODS:
            return True
        return has_capability(request.user, getattr(view, "write_capability", ""))
