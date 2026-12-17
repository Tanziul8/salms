from django.contrib.auth import password_validation
from django.db.models import Q
from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer

from apps.core.permissions import has_capability

from .models import User, UserPreference


class UserSerializer(serializers.ModelSerializer):
    """What a member sees about themselves, and what staff see in lists."""

    role_display = serializers.CharField(source="get_role_display", read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    member_type_display = serializers.CharField(source="get_member_type_display", read_only=True)
    capabilities = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id", "email", "full_name", "institutional_id", "department", "phone", "member_type",
            "member_type_display", "role", "role_display", "status", "status_display", "status_note",
            "library_id", "date_joined", "approved_at", "last_login", "capabilities",
        ]
        read_only_fields = fields

    def get_capabilities(self, obj):
        from apps.core.permissions import ROLE_CAPABILITIES

        return sorted(ROLE_CAPABILITIES.get(obj.role, set())) if obj.status == "ACTIVE" else []


class RegistrationSerializer(serializers.ModelSerializer):
    """FR-REG-01, FR-REG-07."""

    password = serializers.CharField(write_only=True, min_length=8, style={"input_type": "password"})

    class Meta:
        model = User
        fields = ["email", "full_name", "institutional_id", "department", "phone", "member_type", "password"]
        extra_kwargs = {"department": {"required": True, "allow_blank": False}}

    def validate_email(self, value):
        value = value.lower().strip()
        qs = User.objects.filter(email__iexact=value)
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("An account with this email already exists.")
        return value

    def validate_institutional_id(self, value):
        value = value.strip().upper()
        qs = User.objects.filter(institutional_id__iexact=value)
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("This student/staff ID is already registered.")
        return value

    def validate(self, attrs):
        password = attrs.get("password")
        if password:
            password_validation.validate_password(password, User(email=attrs.get("email", ""), full_name=attrs.get("full_name", "")))
        return attrs

    def create(self, validated_data):
        return User.objects.create_user(status=User.Status.PENDING, role=User.Role.MEMBER, **validated_data)


class CorrectionSerializer(RegistrationSerializer):
    """Applicant fixes details after the admin requested a correction."""

    class Meta(RegistrationSerializer.Meta):
        fields = ["full_name", "institutional_id", "department", "phone", "member_type"]


class ProfileUpdateSerializer(serializers.ModelSerializer):
    """FR-USR-01: members may change only these fields; identity fields are staff-managed."""

    class Meta:
        model = User
        fields = ["phone", "department"]


class AdminUserSerializer(RegistrationSerializer):
    """Staff create (FR-REG-04) and edit users."""

    password = serializers.CharField(write_only=True, required=False, min_length=8)

    class Meta(RegistrationSerializer.Meta):
        fields = RegistrationSerializer.Meta.fields + ["role", "status"]
        extra_kwargs = {"department": {"required": False}, "role": {"required": False}, "status": {"read_only": True}}

    def validate_role(self, value):
        request = self.context["request"]
        current = self.instance.role if self.instance else User.Role.MEMBER
        if value != current and not has_capability(request.user, "roles.assign"):
            raise serializers.ValidationError("Only a super administrator can assign staff roles.")
        return value

    def create(self, validated_data):
        # No password given -> unusable password; the user sets one via "forgot password".
        password = validated_data.pop("password", None)
        return User.objects.create_user(password=password, status=User.Status.ACTIVE, **validated_data)

    def update(self, instance, validated_data):
        password = validated_data.pop("password", None)
        for k, v in validated_data.items():
            setattr(instance, k, v)
        if password:
            instance.set_password(password)
        instance.save()
        return instance


class PreferenceSerializer(serializers.ModelSerializer):
    class Meta:
        model = UserPreference
        fields = ["preferred_subjects", "interests", "language", "use_for_ai", "updated_at"]
        read_only_fields = ["updated_at"]


class LoginSerializer(TokenObtainPairSerializer):
    def validate(self, attrs):
        email = (attrs.get(self.username_field) or "").lower().strip()
        attrs[self.username_field] = email
        user = User.objects.filter(Q(email__iexact=email)).first()
        if user and user.check_password(attrs.get("password", "")):
            if user.status == User.Status.REJECTED:
                raise serializers.ValidationError({"detail": "Your registration was rejected. " + (user.status_note or "")})
            if user.status == User.Status.DEACTIVATED:
                raise serializers.ValidationError({"detail": "Your account has been deactivated. Please contact the library."})
        data = super().validate(attrs)
        data["user"] = UserSerializer(self.user).data
        return data


class PasswordResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField()


class PasswordResetConfirmSerializer(serializers.Serializer):
    uid = serializers.CharField()
    token = serializers.CharField()
    new_password = serializers.CharField(min_length=8)


class ChangePasswordSerializer(serializers.Serializer):
    current_password = serializers.CharField()
    new_password = serializers.CharField(min_length=8)
