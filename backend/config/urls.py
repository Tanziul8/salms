from django.urls import include, path
from rest_framework.routers import DefaultRouter
from rest_framework_simplejwt.views import TokenRefreshView

from apps.accounts import views as acc
from apps.assistant import views as ai
from apps.catalogue import views as cat
from apps.circulation import views as circ
from apps.content import views as content
from apps.core import views as core
from apps.digital import views as digital

router = DefaultRouter()
router.register("users", acc.UserViewSet, basename="user")
router.register("categories", cat.CategoryViewSet, basename="category")
router.register("books", cat.BookViewSet, basename="book")
router.register("copies", cat.CopyViewSet, basename="copy")
router.register("loans", circ.LoanViewSet, basename="loan")
router.register("reservations", circ.ReservationViewSet, basename="reservation")
router.register("loan-policies", circ.LoanPolicyViewSet, basename="loan-policy")
router.register("digital", digital.DigitalResourceViewSet, basename="digital")
router.register("publications", content.PublicationViewSet, basename="publication")
router.register("blog", content.BlogPostViewSet, basename="blog")
router.register("notifications", core.NotificationViewSet, basename="notification")
router.register("audit-logs", core.AuditLogViewSet, basename="audit-log")

api = [
    path("health/", core.HealthView.as_view()),
    # auth
    path("auth/register/", acc.RegisterView.as_view()),
    path("auth/login/", acc.LoginView.as_view()),
    path("auth/refresh/", TokenRefreshView.as_view()),
    path("auth/logout/", acc.LogoutView.as_view()),
    path("auth/password-reset/", acc.PasswordResetRequestView.as_view()),
    path("auth/password-reset/confirm/", acc.PasswordResetConfirmView.as_view()),
    path("auth/change-password/", acc.ChangePasswordView.as_view()),
    # me
    path("me/", acc.MeView.as_view()),
    path("me/card/", acc.MyCardView.as_view()),
    path("me/preferences/", acc.MyPreferenceView.as_view()),
    path("me/resubmit/", acc.ResubmitRegistrationView.as_view()),
    # circulation desk
    path("circulation/scan-member/", circ.ScanMemberView.as_view()),
    path("circulation/copy-lookup/", circ.CopyLookupView.as_view()),
    path("circulation/checkout/", circ.CheckoutView.as_view()),
    path("circulation/return/", circ.ReturnView.as_view()),
    # assistant
    path("assistant/chat/", ai.ChatView.as_view()),
    path("assistant/status/", ai.AssistantStatusView.as_view()),
    path("assistant/metrics/", ai.AIMetricsView.as_view()),
    # admin
    path("settings/", core.SettingsView.as_view()),
    path("dashboard/", core.DashboardView.as_view()),
    path("reports/<str:kind>/", core.ReportView.as_view()),
    path("", include(router.urls)),
]

urlpatterns = [path("api/", include(api))]
