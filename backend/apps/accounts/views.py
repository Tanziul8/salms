from django.conf import settings
from django.contrib.auth import password_validation
from django.contrib.auth.tokens import default_token_generator
from django.core.mail import send_mail
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from rest_framework import generics, mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenObtainPairView

from apps.core.audit import log_action, notify
from apps.core.models import LibrarySettings, Notification
from apps.core.permissions import Capability, IsApprovedUser, has_capability

from .models import QRToken, User, UserPreference
from .qr import qr_png_data_url
from .serializers import (
    AdminUserSerializer,
    ChangePasswordSerializer,
    CorrectionSerializer,
    LoginSerializer,
    PasswordResetConfirmSerializer,
    PasswordResetRequestSerializer,
    PreferenceSerializer,
    ProfileUpdateSerializer,
    RegistrationSerializer,
    UserSerializer,
)


class AuthThrottleMixin:
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"


# --------------------------------------------------------------------------- auth
class RegisterView(AuthThrottleMixin, generics.CreateAPIView):
    """FR-REG-01/02: visitor registers; account stays PENDING."""

    permission_classes = [AllowAny]
    authentication_classes = []
    serializer_class = RegistrationSerializer

    def perform_create(self, serializer):
        user = serializer.save()
        log_action(user, "user.registered", user, request=self.request)
        for staff in User.objects.filter(role__in=[User.Role.SUPER_ADMIN, User.Role.LIBRARIAN], status=User.Status.ACTIVE):
            notify(staff, f"New registration from {user.full_name} ({user.institutional_id})", Notification.Type.ACCOUNT, "/admin/registrations")

    def create(self, request, *args, **kwargs):
        super().create(request, *args, **kwargs)
        return Response(
            {"detail": "Registration submitted. You can log in to check your status; borrowing is enabled after approval."},
            status=status.HTTP_201_CREATED,
        )


class LoginView(AuthThrottleMixin, TokenObtainPairView):
    serializer_class = LoginSerializer


class LogoutView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        try:
            RefreshToken(request.data.get("refresh", "")).blacklist()
        except TokenError:
            pass
        return Response(status=status.HTTP_204_NO_CONTENT)


class PasswordResetRequestView(AuthThrottleMixin, APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        s = PasswordResetRequestSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        user = User.objects.filter(email__iexact=s.validated_data["email"]).first()
        if user and user.status not in (User.Status.REJECTED, User.Status.DEACTIVATED):
            uid = urlsafe_base64_encode(force_bytes(user.pk))
            token = default_token_generator.make_token(user)
            link = f"{settings.FRONTEND_URL}/reset-password?uid={uid}&token={token}"
            send_mail(
                "Reset your library account password",
                f"Hello {user.full_name},\n\nUse this link to set a new password:\n{link}\n\nIf you did not ask for this, ignore this email.",
                settings.DEFAULT_FROM_EMAIL,
                [user.email],
                fail_silently=True,
            )
        # Same answer whether or not the email exists (no account enumeration).
        return Response({"detail": "If that email is registered, a reset link has been sent."})


class PasswordResetConfirmView(AuthThrottleMixin, APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        s = PasswordResetConfirmSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        try:
            user = User.objects.get(pk=force_str(urlsafe_base64_decode(s.validated_data["uid"])))
        except (User.DoesNotExist, ValueError, TypeError, OverflowError):
            user = None
        if user is None or not default_token_generator.check_token(user, s.validated_data["token"]):
            raise ValidationError({"detail": "This reset link is invalid or has expired."})
        password_validation.validate_password(s.validated_data["new_password"], user)
        user.set_password(s.validated_data["new_password"])
        user.save(update_fields=["password"])
        log_action(user, "user.password_reset", user, request=request)
        return Response({"detail": "Password updated. You can now log in."})


class ChangePasswordView(APIView):
    def post(self, request):
        s = ChangePasswordSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        if not request.user.check_password(s.validated_data["current_password"]):
            raise ValidationError({"current_password": ["Current password is incorrect."]})
        password_validation.validate_password(s.validated_data["new_password"], request.user)
        request.user.set_password(s.validated_data["new_password"])
        request.user.save(update_fields=["password"])
        log_action(request.user, "user.password_changed", request.user, request=request)
        return Response({"detail": "Password changed."})


# --------------------------------------------------------------------------- me
class MeView(APIView):
    """FR-USR-01/02."""

    def get(self, request):
        return Response(UserSerializer(request.user).data)

    def patch(self, request):
        s = ProfileUpdateSerializer(request.user, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        s.save()
        return Response(UserSerializer(request.user).data)


class ResubmitRegistrationView(APIView):
    """Applicant corrects details after FR-REG-03 'request correction'."""

    def post(self, request):
        user = request.user
        if user.status != User.Status.CORRECTION_REQUESTED:
            raise ValidationError({"detail": "Your registration does not need correction."})
        s = CorrectionSerializer(user, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        s.save(status=User.Status.PENDING)
        log_action(user, "user.registration_resubmitted", user, request=request)
        return Response(UserSerializer(user).data)


class MyCardView(APIView):
    """FR-QR-03: digital library card with QR code."""

    permission_classes = [IsApprovedUser]

    def get(self, request):
        user = request.user
        user.assign_library_id()
        token = user.active_qr_token()
        lib = LibrarySettings.load()
        return Response(
            {
                "library_name": lib.library_name,
                "institution_name": lib.institution_name,
                "full_name": user.full_name,
                "library_id": user.library_id,
                "institutional_id": user.institutional_id,
                "department": user.department,
                "member_type": user.get_member_type_display(),
                "status": user.get_status_display(),
                "issued_at": token.created_at,
                "qr_image": qr_png_data_url(token.qr_payload),
            }
        )


class MyPreferenceView(generics.RetrieveUpdateAPIView):
    serializer_class = PreferenceSerializer

    def get_object(self):
        return UserPreference.objects.get_or_create(user=self.request.user)[0]


# --------------------------------------------------------------------------- staff: users
class UserViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    """FR-REG-03/04/05, FR-USR-05."""

    queryset = User.objects.all()
    filterset_fields = ["status", "role", "member_type", "department"]
    search_fields = ["full_name", "email", "institutional_id", "library_id", "department"]
    ordering_fields = ["date_joined", "full_name", "institutional_id"]

    def get_permissions(self):
        if self.action in ("list", "retrieve"):
            return [Capability("users.view")()]
        if self.action in ("approve", "reject", "request_correction"):
            return [Capability("registrations.approve")()]
        if self.action == "set_role":
            return [Capability("roles.assign")()]
        return [Capability("users.manage")()]

    def get_serializer_class(self):
        return AdminUserSerializer if self.action in ("create", "update", "partial_update") else UserSerializer

    def _guard_staff_target(self, target):
        """Librarians may manage members only; staff accounts need roles.assign."""
        if target.role != User.Role.MEMBER and not has_capability(self.request.user, "roles.assign"):
            raise PermissionDenied("Only a super administrator can change staff accounts.")

    def perform_create(self, serializer):
        role = serializer.validated_data.get("role", User.Role.MEMBER)
        if role != User.Role.MEMBER and not has_capability(self.request.user, "roles.assign"):
            raise PermissionDenied("Only a super administrator can create staff accounts.")
        user = serializer.save(approved_by=self.request.user, approved_at=timezone.now())
        user.assign_library_id()
        log_action(self.request.user, "user.created", user, request=self.request, role=user.role)

    def perform_update(self, serializer):
        self._guard_staff_target(serializer.instance)
        before = {f: getattr(serializer.instance, f) for f in serializer.validated_data if f != "password"}
        user = serializer.save()
        changes = {f: [str(before[f]), str(getattr(user, f))] for f in before if before[f] != getattr(user, f)}
        if "password" in serializer.validated_data:
            changes["password"] = "changed"
        log_action(self.request.user, "user.updated", user, request=self.request, changes=changes)

    def create(self, request, *args, **kwargs):
        response = super().create(request, *args, **kwargs)
        response.data = UserSerializer(User.objects.get(email=response.data["email"])).data
        return response

    def update(self, request, *args, **kwargs):
        super().update(request, *args, **kwargs)
        return Response(UserSerializer(self.get_object()).data)

    def _set_status(self, request, new_status, action_name, message, *, note_required=False, allowed_from=None):
        user = self.get_object()
        self._guard_staff_target(user)
        if user == request.user:
            raise ValidationError({"detail": "You cannot change the status of your own account."})
        if allowed_from and user.status not in allowed_from:
            raise ValidationError({"detail": f"Not allowed while the account is '{user.get_status_display()}'."})
        note = (request.data.get("note") or "").strip()
        if note_required and not note:
            raise ValidationError({"note": ["Please give a reason."]})
        old = user.status
        user.status = new_status
        user.status_note = note
        fields = ["status", "status_note"]
        if new_status == User.Status.ACTIVE and not user.approved_at:
            user.approved_at = timezone.now()
            user.approved_by = request.user
            fields += ["approved_at", "approved_by"]
        user.save(update_fields=fields)
        if new_status == User.Status.ACTIVE:
            user.assign_library_id()
            user.active_qr_token()
        log_action(request.user, action_name, user, request=request, old_status=old, new_status=new_status, note=note)
        full_message = message + (f" Note: {note}" if note else "")
        notify(user, full_message, Notification.Type.ACCOUNT, "/me")
        send_mail("Library account update", f"Hello {user.full_name},\n\n{full_message}", settings.DEFAULT_FROM_EMAIL, [user.email], fail_silently=True)
        return Response(UserSerializer(user).data)

    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        return self._set_status(
            request, User.Status.ACTIVE, "user.approved", "Your library registration has been approved.",
            allowed_from=[User.Status.PENDING, User.Status.CORRECTION_REQUESTED, User.Status.REJECTED],
        )

    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        return self._set_status(
            request, User.Status.REJECTED, "user.rejected", "Your library registration was rejected.",
            note_required=True, allowed_from=[User.Status.PENDING, User.Status.CORRECTION_REQUESTED],
        )

    @action(detail=True, methods=["post"], url_path="request-correction")
    def request_correction(self, request, pk=None):
        return self._set_status(
            request, User.Status.CORRECTION_REQUESTED, "user.correction_requested",
            "Please correct your registration details and resubmit.", note_required=True,
            allowed_from=[User.Status.PENDING],
        )

    @action(detail=True, methods=["post"])
    def deactivate(self, request, pk=None):
        with transaction.atomic():
            response = self._set_status(
                request, User.Status.DEACTIVATED, "user.deactivated", "Your library account has been deactivated.",
                note_required=True, allowed_from=[User.Status.ACTIVE],
            )
            QRToken.objects.filter(user_id=pk, revoked_at__isnull=True).update(revoked_at=timezone.now(), revoke_reason="Account deactivated")
        return response

    @action(detail=True, methods=["post"])
    def reactivate(self, request, pk=None):
        return self._set_status(
            request, User.Status.ACTIVE, "user.reactivated", "Your library account has been reactivated.",
            allowed_from=[User.Status.DEACTIVATED],
        )

    @action(detail=True, methods=["post"], url_path="set-role")
    def set_role(self, request, pk=None):
        user = self.get_object()
        role = request.data.get("role")
        if role not in User.Role.values:
            raise ValidationError({"role": ["Unknown role."]})
        if user == request.user:
            raise ValidationError({"detail": "You cannot change your own role."})
        old = user.role
        user.role = role
        user.save(update_fields=["role"])
        log_action(request.user, "user.role_changed", user, request=request, old_role=old, new_role=role)
        notify(user, f"Your role is now {user.get_role_display()}.", Notification.Type.ACCOUNT)
        return Response(UserSerializer(user).data)

    @action(detail=True, methods=["post"], url_path="reissue-card")
    def reissue_card(self, request, pk=None):
        """SRS 7.2: revoke the old QR token (lost/replaced card) and issue a new one."""
        user = self.get_object()
        if user.status != User.Status.ACTIVE:
            raise ValidationError({"detail": "Only active members have library cards."})
        user.assign_library_id()
        reason = (request.data.get("reason") or "Card reissued").strip()
        QRToken.issue(user, reason=reason)
        log_action(request.user, "card.reissued", user, request=request, reason=reason)
        notify(user, "Your library card was reissued. Old printed cards no longer work.", Notification.Type.ACCOUNT, "/me/card")
        return Response({"detail": "A new card has been issued. The old QR code is now invalid."})
