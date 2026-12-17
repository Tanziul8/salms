"""Circulation business rules. Views stay thin; every rule lives here."""
from datetime import timedelta
from decimal import Decimal

from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction
from django.db.models import Sum
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.accounts.models import QRToken, User
from apps.catalogue.models import BookCopy, BookTitle
from apps.core.audit import log_action, notify
from apps.core.models import LibrarySettings, Notification

from .models import Loan, LoanPolicy, Reservation


class CirculationError(ValidationError):
    def __init__(self, message, code="circulation_error"):
        super().__init__({"detail": message, "code": code})


# ------------------------------------------------------------------ lookups
def resolve_qr(raw: str) -> User:
    """FR-QR-04/06: resolve a scanned QR token to an active member, or explain why not."""
    token_value = QRToken.parse(raw)
    if not token_value:
        raise CirculationError("No QR code was scanned.", "qr_empty")
    token = QRToken.objects.select_related("user").filter(token=token_value).first()
    if token is None:
        raise CirculationError("Invalid QR code: this card is not recognised.", "qr_invalid")
    if token.revoked_at:
        raise CirculationError(
            f"This card was revoked on {timezone.localtime(token.revoked_at):%d %b %Y} ({token.revoke_reason or 'replaced'}). Ask the member for their current card.",
            "qr_revoked",
        )
    if token.user.status != User.Status.ACTIVE:
        raise CirculationError(f"This member's account is {token.user.get_status_display().lower()}.", "member_inactive")
    return token.user


def find_member(identifier: str) -> User:
    """Manual fallback when there is no scanner: library ID or student/staff ID."""
    identifier = (identifier or "").strip()
    if identifier.startswith(QRToken.QR_PREFIX):
        return resolve_qr(identifier)
    user = User.objects.filter(library_id__iexact=identifier).first() or User.objects.filter(institutional_id__iexact=identifier).first()
    if user is None:
        # A USB scanner types the token itself; try it as a token too.
        if len(identifier) > 30:
            return resolve_qr(identifier)
        raise CirculationError("No member found with that library ID or student/staff ID.", "member_not_found")
    return user


def find_copy(code: str) -> BookCopy:
    code = (code or "").strip().upper()
    copy = BookCopy.objects.select_related("book").filter(copy_id__iexact=code).first()
    if copy is None:
        raise CirculationError(f"No book copy with ID '{code}'.", "copy_not_found")
    return copy


def outstanding_fines(user) -> Decimal:
    settled = Loan.objects.filter(user=user, fine_paid=False, fine_waived=False).exclude(status=Loan.Status.ACTIVE)
    total = settled.aggregate(s=Sum("fine_amount"))["s"] or Decimal("0")
    for loan in Loan.objects.filter(user=user, status=Loan.Status.ACTIVE):
        total += calculate_fine(loan)
    return total


def member_eligibility(user: User) -> dict:
    lib = LibrarySettings.load()
    policy = LoanPolicy.for_member_type(user.member_type)
    active = Loan.objects.filter(user=user, status=Loan.Status.ACTIVE)
    overdue = [l for l in active if l.is_overdue]
    reasons = []
    if user.status != User.Status.ACTIVE:
        reasons.append(f"Account status is {user.get_status_display()}.")
    if active.count() >= policy.max_loans:
        reasons.append(f"Loan limit reached ({policy.max_loans} books for {user.get_member_type_display().lower()}s).")
    if overdue and lib.block_checkout_when_overdue:
        reasons.append(f"Has {len(overdue)} overdue book(s). Return them first.")
    return {
        "eligible": not reasons,
        "reasons": reasons,
        "active_loans": active.count(),
        "max_loans": policy.max_loans,
        "loan_days": policy.loan_days,
        "overdue_loans": len(overdue),
        "outstanding_fines": str(outstanding_fines(user)) if lib.fines_enabled else None,
        "currency": lib.currency,
    }


# ------------------------------------------------------------------ fines
def calculate_fine(loan: Loan, as_of=None) -> Decimal:
    """FR-CIR-10: rate, grace period and cap all come from LibrarySettings."""
    lib = LibrarySettings.load()
    if not lib.fines_enabled:
        return Decimal("0")
    end = as_of or (timezone.localtime(loan.return_date).date() if loan.return_date else timezone.localdate())
    days = (end - loan.due_date).days - lib.grace_days
    if days <= 0:
        return Decimal("0")
    fine = Decimal(days) * lib.fine_per_day
    if lib.max_fine_per_loan:
        fine = min(fine, lib.max_fine_per_loan)
    return fine.quantize(Decimal("0.01"))


# ------------------------------------------------------------------ checkout / return
@transaction.atomic
def checkout(staff: User, member: User, copy_code: str, request=None) -> Loan:
    """FR-CIR-01/02/09, FR-QR-05, use case 4.2."""
    member = User.objects.select_for_update().get(pk=member.pk)
    copy = BookCopy.objects.select_for_update().select_related("book").get(pk=find_copy(copy_code).pk)

    elig = member_eligibility(member)
    if not elig["eligible"]:
        raise CirculationError("Cannot lend to this member: " + " ".join(elig["reasons"]), "member_not_eligible")

    hold = None
    if copy.status == BookCopy.Status.RESERVED:
        hold = Reservation.objects.filter(copy=copy, status=Reservation.Status.READY).first()
        if hold is None or hold.user_id != member.pk:
            raise CirculationError("This copy is on hold for another member's reservation.", "copy_on_hold")
    elif copy.status != BookCopy.Status.AVAILABLE:
        raise CirculationError(f"Copy {copy.copy_id} cannot be borrowed: it is {copy.get_status_display()}.", "copy_unavailable")
    if copy.book.is_archived:
        raise CirculationError("This title is archived.", "copy_unavailable")

    policy = LoanPolicy.for_member_type(member.member_type)
    loan = Loan.objects.create(
        copy=copy, user=member, processed_by=staff,
        due_date=timezone.localdate() + timedelta(days=policy.loan_days),
    )
    copy.status = BookCopy.Status.BORROWED
    copy.save(update_fields=["status", "updated_at"])

    # Fulfil this member's reservation for the same title, if any.
    open_res = hold or Reservation.objects.filter(user=member, book=copy.book, status__in=Reservation.OPEN).first()
    if open_res:
        open_res.status = Reservation.Status.FULFILLED
        open_res.closed_at = timezone.now()
        open_res.save(update_fields=["status", "closed_at"])

    log_action(staff, "loan.checkout", loan, request=request, copy=copy.copy_id, member=member.library_id, due=str(loan.due_date))
    notify(member, f"You borrowed '{copy.book.title}' ({copy.copy_id}). Due {loan.due_date:%d %b %Y}.", Notification.Type.LOAN, "/me/loans")
    return loan


@transaction.atomic
def return_copy(staff: User, copy_code: str, condition: str = "GOOD", request=None) -> Loan:
    """FR-CIR-03: close the loan and update the copy status."""
    copy = BookCopy.objects.select_for_update().select_related("book").get(pk=find_copy(copy_code).pk)
    loan = Loan.objects.select_for_update().filter(copy=copy, status=Loan.Status.ACTIVE).first()
    if loan is None:
        raise CirculationError(f"Copy {copy.copy_id} is not currently on loan.", "not_on_loan")
    condition = (condition or "GOOD").upper()
    if condition not in ("GOOD", "DAMAGED", "LOST"):
        raise CirculationError("Condition must be GOOD, DAMAGED or LOST.")

    loan.return_date = timezone.now()
    loan.returned_to = staff
    loan.return_condition = condition
    loan.status = Loan.Status.LOST if condition == "LOST" else Loan.Status.RETURNED
    loan.fine_amount = calculate_fine(loan)
    loan.save()

    if condition == "LOST":
        copy.status = BookCopy.Status.LOST
    elif condition == "DAMAGED":
        copy.status = BookCopy.Status.DAMAGED
    else:
        copy.status = BookCopy.Status.AVAILABLE
    copy.save(update_fields=["status", "updated_at"])
    if copy.status == BookCopy.Status.AVAILABLE:
        promote_reservation(copy)

    log_action(staff, "loan.return", loan, request=request, copy=copy.copy_id, condition=condition, fine=str(loan.fine_amount))
    msg = f"Return recorded for '{copy.book.title}' ({copy.copy_id})."
    if loan.fine_amount:
        msg += f" Overdue fine: {loan.fine_amount} {LibrarySettings.load().currency}."
    notify(loan.user, msg, Notification.Type.LOAN, "/me/loans")
    return loan


def promote_reservation(copy: BookCopy):
    """Hold a returned copy for the first person waiting for that title."""
    lib = LibrarySettings.load()
    if not lib.reservations_enabled:
        return None
    res = Reservation.objects.filter(book=copy.book, status=Reservation.Status.WAITING).order_by("request_date").first()
    if res is None:
        return None
    res.status = Reservation.Status.READY
    res.copy = copy
    res.ready_until = timezone.localdate() + timedelta(days=lib.reservation_hold_days)
    res.save(update_fields=["status", "copy", "ready_until"])
    copy.status = BookCopy.Status.RESERVED
    copy.save(update_fields=["status", "updated_at"])
    msg = f"'{copy.book.title}' is ready for pickup. Collect it by {res.ready_until:%d %b %Y} (copy {copy.copy_id}, {copy.location})."
    notify(res.user, msg, Notification.Type.RESERVATION, "/me/loans")
    send_mail("Your reserved book is ready", msg, settings.DEFAULT_FROM_EMAIL, [res.user.email], fail_silently=True)
    return res


# ------------------------------------------------------------------ renew / reserve
@transaction.atomic
def renew(actor: User, loan: Loan, request=None) -> Loan:
    lib = LibrarySettings.load()
    loan = Loan.objects.select_for_update().select_related("copy__book").get(pk=loan.pk)
    if not lib.renewals_enabled:
        raise CirculationError("Renewals are currently disabled by the library.")
    if loan.status != Loan.Status.ACTIVE:
        raise CirculationError("Only active loans can be renewed.")
    if loan.is_overdue:
        raise CirculationError("Overdue loans cannot be renewed online. Please return the book to the library.")
    policy = LoanPolicy.for_member_type(loan.user.member_type)
    if loan.renew_count >= policy.max_renewals:
        raise CirculationError(f"Renewal limit reached ({policy.max_renewals}).")
    if Reservation.objects.filter(book=loan.copy.book, status=Reservation.Status.WAITING).exclude(user=loan.user).exists():
        raise CirculationError("Another member has reserved this title, so it cannot be renewed.")
    old_due = loan.due_date
    loan.due_date = max(loan.due_date, timezone.localdate()) + timedelta(days=policy.renewal_days)
    loan.renew_count += 1
    loan.save(update_fields=["due_date", "renew_count"])
    log_action(actor, "loan.renewed", loan, request=request, old_due=str(old_due), new_due=str(loan.due_date))
    return loan


@transaction.atomic
def reserve(user: User, book: BookTitle, request=None) -> Reservation:
    lib = LibrarySettings.load()
    if not lib.reservations_enabled:
        raise CirculationError("Reservations are currently disabled by the library.")
    if user.status != User.Status.ACTIVE:
        raise CirculationError("Your account must be approved before reserving books.")
    if book.is_archived:
        raise CirculationError("This title is archived.")
    if not book.copies.exclude(status__in=[BookCopy.Status.LOST, BookCopy.Status.ARCHIVED, BookCopy.Status.DAMAGED]).exists():
        raise CirculationError("This title has no copies that can be lent.")
    if book.copies.filter(status=BookCopy.Status.AVAILABLE).exists():
        raise CirculationError("A copy is available on the shelf now, so there is no need to reserve. Visit the library to borrow it.")
    if Reservation.objects.filter(user=user, book=book, status__in=Reservation.OPEN).exists():
        raise CirculationError("You already have a reservation for this title.")
    if Loan.objects.filter(user=user, copy__book=book, status=Loan.Status.ACTIVE).exists():
        raise CirculationError("You already have this title on loan.")
    policy = LoanPolicy.for_member_type(user.member_type)
    if Reservation.objects.filter(user=user, status__in=Reservation.OPEN).count() >= policy.max_reservations:
        raise CirculationError(f"Reservation limit reached ({policy.max_reservations}).")
    res = Reservation.objects.create(user=user, book=book)
    log_action(user, "reservation.created", res, request=request, book=book.book_id)
    return res


@transaction.atomic
def cancel_reservation(actor: User, res: Reservation, request=None, status=Reservation.Status.CANCELLED):
    res = Reservation.objects.select_for_update().get(pk=res.pk)
    if res.status not in Reservation.OPEN:
        raise CirculationError("This reservation is already closed.")
    copy = res.copy
    res.status = status
    res.closed_at = timezone.now()
    res.save(update_fields=["status", "closed_at"])
    if copy and copy.status == BookCopy.Status.RESERVED:
        copy.status = BookCopy.Status.AVAILABLE
        copy.save(update_fields=["status", "updated_at"])
        promote_reservation(copy)
    log_action(actor, f"reservation.{status.lower()}", res, request=request)
    return res


# ------------------------------------------------------------------ scheduled jobs
def expire_reservations():
    today = timezone.localdate()
    n = 0
    for res in Reservation.objects.filter(status=Reservation.Status.READY, ready_until__lt=today):
        cancel_reservation(None, res, status=Reservation.Status.EXPIRED)
        notify(res.user, f"Your hold on '{res.book.title}' expired because it was not collected.", Notification.Type.RESERVATION)
        n += 1
    return n


def send_due_reminders():
    """FR-CIR-08: in-app + email reminders. Run daily (cron / scheduler)."""
    lib = LibrarySettings.load()
    today = timezone.localdate()
    soon = today + timedelta(days=lib.reminder_days_before_due)
    sent = 0
    for loan in Loan.objects.select_related("user", "copy__book").filter(status=Loan.Status.ACTIVE, due_date__lte=soon).exclude(last_reminder_on=today):
        if loan.due_date < today:
            kind, msg = Notification.Type.OVERDUE, f"OVERDUE: '{loan.copy.book.title}' was due {loan.due_date:%d %b %Y}. Please return it."
            if lib.fines_enabled:
                msg += f" Current fine: {calculate_fine(loan)} {lib.currency}."
        else:
            kind, msg = Notification.Type.DUE_REMINDER, f"Reminder: '{loan.copy.book.title}' is due {loan.due_date:%d %b %Y}."
        notify(loan.user, msg, kind, "/me/loans")
        send_mail("Library due-date reminder", msg, settings.DEFAULT_FROM_EMAIL, [loan.user.email], fail_silently=True)
        loan.last_reminder_on = today
        loan.save(update_fields=["last_reminder_on"])
        sent += 1
    return sent
