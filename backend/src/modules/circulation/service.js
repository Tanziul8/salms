// Circulation business rules. Routes stay thin; every rule lives here.
// FR-CIR-01..10, FR-QR-04..06, use case 4.2.
const { db, insert, iexact } = require("../../db");
const { circulationError } = require("../../lib/errors");
const { logAction, notify } = require("../../lib/audit");
const { sendMail } = require("../../lib/mail");
const { loadSettings } = require("../../lib/settings");
const { LoanStatus, ReservationStatus, CopyStatus, MemberType, UserStatus } = require("../../lib/choices");
const { localDate, addDays, daysBetween, prettyDate, iso } = require("../../lib/time");
const { location } = require("../catalogue/service");
const U = require("../accounts/users");

const OPEN_RESERVATION = ["WAITING", "READY"];

// ---------------------------------------------------------------- loan rules per member type
const POLICY_DEFAULTS = {
  STUDENT: { max_loans: 3, loan_days: 14, max_renewals: 2, renewal_days: 14, max_reservations: 3 },
  FACULTY: { max_loans: 10, loan_days: 30, max_renewals: 3, renewal_days: 30, max_reservations: 5 },
  RESEARCHER: { max_loans: 5, loan_days: 21, max_renewals: 2, renewal_days: 21, max_reservations: 3 },
  STAFF: { max_loans: 5, loan_days: 21, max_renewals: 2, renewal_days: 21, max_reservations: 3 },
};

async function policyFor(memberType, q = db) {
  let p = await q("loan_policies").where({ member_type: memberType }).first();
  if (!p) {
    try {
      await q("loan_policies").insert({ member_type: memberType, ...(POLICY_DEFAULTS[memberType] || POLICY_DEFAULTS.STUDENT) });
    } catch {
      /* created by a parallel request */
    }
    p = await q("loan_policies").where({ member_type: memberType }).first();
  }
  return p;
}
async function ensurePolicies(q = db) {
  for (const mt of MemberType.values) await policyFor(mt, q);
}

// ---------------------------------------------------------------- money (kept in whole cents to avoid rounding errors)
const toCents = (v) => Math.round(Number(v || 0) * 100);
const money = (cents) => (cents / 100).toFixed(2);

/** FR-CIR-10: rate, grace period and cap all come from the library settings. */
function fineCents(loan, s) {
  if (!s.fines_enabled) return 0;
  const end = loan.return_date ? localDate(loan.return_date) : localDate();
  const days = daysBetween(loan.due_date, end) - Number(s.grace_days || 0);
  if (days <= 0) return 0;
  let cents = days * toCents(s.fine_per_day);
  const cap = toCents(s.max_fine_per_loan);
  if (cap) cents = Math.min(cents, cap);
  return cents;
}

const isOverdue = (loan) => loan.status === "ACTIVE" && loan.due_date < localDate();
const daysOverdue = (loan) => Math.max(0, daysBetween(loan.due_date, loan.return_date ? localDate(loan.return_date) : localDate()));

// ---------------------------------------------------------------- loans: query + JSON shape
function loansQuery(q = db) {
  return q("loans")
    .join("book_copies as c", "c.id", "loans.book_copy_id")
    .join("book_titles as bt", "bt.id", "c.book_title_id")
    .join("users as u", "u.id", "loans.user_id")
    .join("users as pb", "pb.id", "loans.processed_by_id")
    .leftJoin("users as rt", "rt.id", "loans.returned_to_id")
    .select(
      "loans.*", "c.copy_id as copy_code", "c.floor", "c.almirah_no", "c.row_no", "c.book_title_id",
      "bt.book_id as book_code", "bt.title as book_title", "bt.authors as book_authors",
      "u.full_name as member_name", "u.library_id as member_library_id", "u.institutional_id as member_institutional_id",
      "pb.full_name as processed_by_name", "rt.full_name as returned_to_name",
    );
}

function serializeLoan(l, s) {
  return {
    id: l.id,
    copy_id: l.copy_code,
    book_pk: l.book_title_id,
    book_id: l.book_code,
    book_title: l.book_title,
    book_authors: l.book_authors,
    location: location(l),
    member_id: l.user_id,
    member_name: l.member_name,
    member_library_id: l.member_library_id,
    member_institutional_id: l.member_institutional_id,
    checkout_date: iso(l.checkout_date),
    due_date: l.due_date,
    return_date: iso(l.return_date),
    status: l.status,
    status_display: LoanStatus.label(l.status),
    is_overdue: isOverdue(l),
    days_overdue: daysOverdue(l),
    renew_count: l.renew_count,
    processed_by_name: l.processed_by_name,
    returned_to_name: l.returned_to_name || null,
    return_condition: l.return_condition,
    fine_amount: money(toCents(l.fine_amount)),
    fine_paid: Boolean(l.fine_paid),
    fine_waived: Boolean(l.fine_waived),
    current_fine: money(l.status === "ACTIVE" ? fineCents(l, s) : toCents(l.fine_amount)),
    currency: s.currency,
    notes: l.notes,
  };
}
async function serializeLoans(rows, q = db) {
  const s = await loadSettings(q);
  return rows.map((l) => serializeLoan(l, s));
}
const getLoan = (id, q = db) => loansQuery(q).where("loans.id", id).first();

// ---------------------------------------------------------------- reservations: query + JSON shape
function reservationsQuery(q = db) {
  return q("reservations")
    .join("book_titles as bt", "bt.id", "reservations.book_title_id")
    .join("users as u", "u.id", "reservations.user_id")
    .leftJoin("book_copies as c", "c.id", "reservations.book_copy_id")
    .select(
      "reservations.*", "bt.title as book_title", "bt.book_id as book_code", "u.full_name as member_name",
      "u.library_id as member_library_id", "c.copy_id as copy_code", "c.floor", "c.almirah_no", "c.row_no",
    );
}

async function serializeReservations(rows, q = db) {
  const out = [];
  for (const r of rows) {
    let position = null;
    if (r.status === "WAITING") {
      const ahead = await q("reservations").where({ book_title_id: r.book_title_id, status: "WAITING" }).where("request_date", "<", r.request_date).count({ n: "*" }).first();
      position = Number(ahead.n) + 1;
    }
    out.push({
      id: r.id, book: r.book_title_id, book_title: r.book_title, book_code: r.book_code, member_name: r.member_name,
      member_library_id: r.member_library_id, copy_code: r.copy_code || null, location: r.copy_code ? location(r) : null,
      request_date: iso(r.request_date), status: r.status, status_display: ReservationStatus.label(r.status),
      ready_until: r.ready_until || null, queue_position: position, closed_at: iso(r.closed_at),
    });
  }
  return out;
}
const getReservation = (id, q = db) => reservationsQuery(q).where("reservations.id", id).first();

// ---------------------------------------------------------------- lookups
/** FR-QR-04/06: turn a scanned QR into an active member, or explain why not. */
async function resolveQr(raw, q = db) {
  const value = U.parseQr(raw);
  if (!value) throw circulationError("No QR code was scanned.", "qr_empty");
  const token = await q("qr_tokens").where({ token: value }).first();
  if (!token) throw circulationError("Invalid QR code: this card is not recognised.", "qr_invalid");
  if (token.revoked_at) {
    throw circulationError(
      `This card was revoked on ${prettyDate(localDate(token.revoked_at))} (${token.revoke_reason || "replaced"}). Ask the member for their current card.`,
      "qr_revoked",
    );
  }
  const user = await U.getUser(token.user_id, q);
  if (user.status !== "ACTIVE") throw circulationError(`This member's account is ${UserStatus.label(user.status).toLowerCase()}.`, "member_inactive");
  return user;
}

/** Manual fallback without a scanner: library ID or student/staff ID (or a typed token). */
async function findMember(identifier, q = db) {
  const id = String(identifier || "").trim();
  if (id.startsWith(U.QR_PREFIX)) return resolveQr(id, q);
  const user = (await iexact(q("users"), "library_id", id).first()) || (await iexact(q("users"), "institutional_id", id).first());
  if (!user) {
    if (id.length > 30) return resolveQr(id, q); // a USB scanner types the token itself
    throw circulationError("No member found with that library ID or student/staff ID.", "member_not_found");
  }
  return user;
}

async function findCopy(code, q = db) {
  const c = String(code || "").trim().toUpperCase();
  const copy = await iexact(q("book_copies"), "copy_id", c).first();
  if (!copy) throw circulationError(`No book copy with ID '${c}'.`, "copy_not_found");
  return copy;
}

async function outstandingFinesCents(userId, s, q = db) {
  const settled = await q("loans").where({ user_id: userId, fine_paid: false, fine_waived: false }).whereNot("status", "ACTIVE").sum({ t: "fine_amount" }).first();
  let total = toCents(settled?.t);
  for (const l of await q("loans").where({ user_id: userId, status: "ACTIVE" })) total += fineCents(l, s);
  return total;
}

async function memberEligibility(user, q = db) {
  const s = await loadSettings(q);
  const policy = await policyFor(user.member_type, q);
  const active = await q("loans").where({ user_id: user.id, status: "ACTIVE" });
  const overdue = active.filter(isOverdue);
  const reasons = [];
  if (user.status !== "ACTIVE") reasons.push(`Account status is ${UserStatus.label(user.status)}.`);
  if (active.length >= policy.max_loans) reasons.push(`Loan limit reached (${policy.max_loans} books for ${MemberType.label(user.member_type).toLowerCase()}s).`);
  if (overdue.length && s.block_checkout_when_overdue) reasons.push(`Has ${overdue.length} overdue book(s). Return them first.`);
  return {
    eligible: reasons.length === 0,
    reasons,
    active_loans: active.length,
    max_loans: policy.max_loans,
    loan_days: policy.loan_days,
    overdue_loans: overdue.length,
    outstanding_fines: s.fines_enabled ? money(await outstandingFinesCents(user.id, s, q)) : null,
    currency: s.currency,
  };
}

const serializeMemberSummary = (u) => ({
  id: u.id, full_name: u.full_name, library_id: u.library_id, institutional_id: u.institutional_id, department: u.department,
  member_type: MemberType.label(u.member_type), status: u.status, status_display: UserStatus.label(u.status),
  photo_url: U.photoUrl(u),
});

// ---------------------------------------------------------------- checkout / return
/** FR-CIR-01/02/09, FR-QR-05: staff confirmed; create the loan. */
async function checkout(staff, memberId, copyCode, req) {
  const result = await db.transaction(async (trx) => {
    const member = await trx("users").where({ id: memberId }).forUpdate().first();
    const found = await findCopy(copyCode, trx);
    const copy = await trx("book_copies").where({ id: found.id }).forUpdate().first();
    const book = await trx("book_titles").where({ id: copy.book_title_id }).first();

    const elig = await memberEligibility(member, trx);
    if (!elig.eligible) throw circulationError("Cannot lend to this member: " + elig.reasons.join(" "), "member_not_eligible");

    let hold = null;
    if (copy.status === "RESERVED") {
      hold = await trx("reservations").where({ book_copy_id: copy.id, status: "READY" }).first();
      if (!hold || hold.user_id !== member.id) throw circulationError("This copy is on hold for another member's reservation.", "copy_on_hold");
    } else if (copy.status !== "AVAILABLE") {
      throw circulationError(`Copy ${copy.copy_id} cannot be borrowed: it is ${CopyStatus.label(copy.status)}.`, "copy_unavailable");
    }
    if (book.is_archived) throw circulationError("This title is archived.", "copy_unavailable");

    const policy = await policyFor(member.member_type, trx);
    const due = addDays(localDate(), policy.loan_days);
    let loanId;
    try {
      loanId = await insert(trx, "loans", {
        book_copy_id: copy.id, user_id: member.id, processed_by_id: staff.id, checkout_date: new Date(), due_date: due,
        status: "ACTIVE", active_copy_key: copy.id, fine_amount: 0,
      });
    } catch (e) {
      throw circulationError(`Copy ${copy.copy_id} is already on loan.`, "copy_unavailable");
    }
    await trx("book_copies").where({ id: copy.id }).update({ status: "BORROWED", updated_at: new Date() });

    // Fulfil this member's reservation for the same title, if any.
    const openRes = hold || (await trx("reservations").where({ user_id: member.id, book_title_id: book.id }).whereIn("status", OPEN_RESERVATION).first());
    if (openRes) await trx("reservations").where({ id: openRes.id }).update({ status: "FULFILLED", closed_at: new Date() });

    await logAction(staff, "loan.checkout", { type: "Loan", id: loanId, label: `Loan #${loanId} ${copy.copy_id} -> ${member.institutional_id}` },
      { req, q: trx, copy: copy.copy_id, member: member.library_id, due });
    await notify(member.id, `You borrowed '${book.title}' (${copy.copy_id}). Due ${prettyDate(due)}.`, "LOAN", "/me/loans", trx);
    return loanId;
  });
  return getLoan(result);
}

/** FR-CIR-03: close the loan; the copy becomes available, damaged or lost. */
async function returnCopy(staff, copyCode, condition = "GOOD", req) {
  const cond = String(condition || "GOOD").toUpperCase();
  const loanId = await db.transaction(async (trx) => {
    const found = await findCopy(copyCode, trx);
    const copy = await trx("book_copies").where({ id: found.id }).forUpdate().first();
    const loan = await trx("loans").where({ book_copy_id: copy.id, status: "ACTIVE" }).forUpdate().first();
    if (!loan) throw circulationError(`Copy ${copy.copy_id} is not currently on loan.`, "not_on_loan");
    if (!["GOOD", "DAMAGED", "LOST"].includes(cond)) throw circulationError("Condition must be GOOD, DAMAGED or LOST.");
    const s = await loadSettings(trx);
    const returnDate = new Date();
    const fine = fineCents({ ...loan, return_date: returnDate }, s);
    await trx("loans").where({ id: loan.id }).update({
      return_date: returnDate, returned_to_id: staff.id, return_condition: cond,
      status: cond === "LOST" ? "LOST" : "RETURNED", fine_amount: money(fine), active_copy_key: null,
    });
    const newStatus = cond === "LOST" ? "LOST" : cond === "DAMAGED" ? "DAMAGED" : "AVAILABLE";
    await trx("book_copies").where({ id: copy.id }).update({ status: newStatus, updated_at: new Date() });
    if (newStatus === "AVAILABLE") await promoteReservation({ ...copy, status: newStatus }, trx);

    const book = await trx("book_titles").where({ id: copy.book_title_id }).first();
    const member = await U.getUser(loan.user_id, trx);
    await logAction(staff, "loan.return", { type: "Loan", id: loan.id, label: `Loan #${loan.id} ${copy.copy_id} -> ${member.institutional_id}` },
      { req, q: trx, copy: copy.copy_id, condition: cond, fine: money(fine) });
    let msg = `Return recorded for '${book.title}' (${copy.copy_id}).`;
    if (fine) msg += ` Overdue fine: ${money(fine)} ${s.currency}.`;
    await notify(loan.user_id, msg, "LOAN", "/me/loans", trx);
    return loan.id;
  });
  return getLoan(loanId);
}

/** Hold a returned copy for the first person waiting for that title. */
async function promoteReservation(copy, q = db) {
  const s = await loadSettings(q);
  if (!s.reservations_enabled) return null;
  const res = await q("reservations").where({ book_title_id: copy.book_title_id, status: "WAITING" }).orderBy("request_date").orderBy("id").first();
  if (!res) return null;
  const readyUntil = addDays(localDate(), Number(s.reservation_hold_days));
  await q("reservations").where({ id: res.id }).update({ status: "READY", book_copy_id: copy.id, ready_until: readyUntil });
  await q("book_copies").where({ id: copy.id }).update({ status: "RESERVED", updated_at: new Date() });
  const book = await q("book_titles").where({ id: copy.book_title_id }).first();
  const member = await U.getUser(res.user_id, q);
  const msg = `'${book.title}' is ready for pickup. Collect it by ${prettyDate(readyUntil)} (copy ${copy.copy_id}, ${location(copy)}).`;
  await notify(member.id, msg, "RESERVATION", "/me/loans", q);
  await sendMail(member.email, "Your reserved book is ready", msg);
  return res;
}

// ---------------------------------------------------------------- renew / reserve
async function renew(actor, loanId, req) {
  await db.transaction(async (trx) => {
    const s = await loadSettings(trx);
    const loan = await trx("loans").where({ id: loanId }).forUpdate().first();
    if (!s.renewals_enabled) throw circulationError("Renewals are currently disabled by the library.");
    if (loan.status !== "ACTIVE") throw circulationError("Only active loans can be renewed.");
    if (isOverdue(loan)) throw circulationError("Overdue loans cannot be renewed online. Please return the book to the library.");
    const member = await U.getUser(loan.user_id, trx);
    const policy = await policyFor(member.member_type, trx);
    if (loan.renew_count >= policy.max_renewals) throw circulationError(`Renewal limit reached (${policy.max_renewals}).`);
    const copy = await trx("book_copies").where({ id: loan.book_copy_id }).first();
    const waiting = await trx("reservations").where({ book_title_id: copy.book_title_id, status: "WAITING" }).whereNot("user_id", loan.user_id).first();
    if (waiting) throw circulationError("Another member has reserved this title, so it cannot be renewed.");
    const today = localDate();
    const newDue = addDays(loan.due_date > today ? loan.due_date : today, policy.renewal_days);
    await trx("loans").where({ id: loan.id }).update({ due_date: newDue, renew_count: loan.renew_count + 1 });
    await logAction(actor, "loan.renewed", { type: "Loan", id: loan.id, label: `Loan #${loan.id} ${copy.copy_id}` }, { req, q: trx, old_due: loan.due_date, new_due: newDue });
  });
  return getLoan(loanId);
}

async function reserve(user, book, req) {
  const id = await db.transaction(async (trx) => {
    const s = await loadSettings(trx);
    if (!s.reservations_enabled) throw circulationError("Reservations are currently disabled by the library.");
    if (user.status !== "ACTIVE") throw circulationError("Your account must be approved before reserving books.");
    if (book.is_archived) throw circulationError("This title is archived.");
    const lendable = await trx("book_copies").where({ book_title_id: book.id }).whereNotIn("status", ["LOST", "ARCHIVED", "DAMAGED"]).first();
    if (!lendable) throw circulationError("This title has no copies that can be lent.");
    if (await trx("book_copies").where({ book_title_id: book.id, status: "AVAILABLE" }).first()) {
      throw circulationError("A copy is available on the shelf now, so there is no need to reserve. Visit the library to borrow it.");
    }
    if (await trx("reservations").where({ user_id: user.id, book_title_id: book.id }).whereIn("status", OPEN_RESERVATION).first()) {
      throw circulationError("You already have a reservation for this title.");
    }
    const onLoan = await trx("loans").join("book_copies as c", "c.id", "loans.book_copy_id").where({ "loans.user_id": user.id, "c.book_title_id": book.id, "loans.status": "ACTIVE" }).first();
    if (onLoan) throw circulationError("You already have this title on loan.");
    const policy = await policyFor(user.member_type, trx);
    const open = await trx("reservations").where({ user_id: user.id }).whereIn("status", OPEN_RESERVATION).count({ n: "*" }).first();
    if (Number(open.n) >= policy.max_reservations) throw circulationError(`Reservation limit reached (${policy.max_reservations}).`);
    const rid = await insert(trx, "reservations", { user_id: user.id, book_title_id: book.id, request_date: new Date(), status: "WAITING" });
    await logAction(user, "reservation.created", { type: "Reservation", id: rid, label: `Reservation #${rid} ${book.book_id}` }, { req, q: trx, book: book.book_id });
    return rid;
  });
  return getReservation(id);
}

async function cancelReservation(actor, resId, req, status = "CANCELLED") {
  await db.transaction(async (trx) => {
    const res = await trx("reservations").where({ id: resId }).forUpdate().first();
    if (!OPEN_RESERVATION.includes(res.status)) throw circulationError("This reservation is already closed.");
    await trx("reservations").where({ id: res.id }).update({ status, closed_at: new Date() });
    if (res.book_copy_id) {
      const copy = await trx("book_copies").where({ id: res.book_copy_id }).first();
      if (copy && copy.status === "RESERVED") {
        await trx("book_copies").where({ id: copy.id }).update({ status: "AVAILABLE", updated_at: new Date() });
        await promoteReservation({ ...copy, status: "AVAILABLE" }, trx);
      }
    }
    await logAction(actor, `reservation.${status.toLowerCase()}`, { type: "Reservation", id: res.id, label: `Reservation #${res.id}` }, { req, q: trx });
  });
  return getReservation(resId);
}

// ---------------------------------------------------------------- daily jobs (run_daily_jobs)
async function expireReservations() {
  const today = localDate();
  let n = 0;
  for (const res of await reservationsQuery().where("reservations.status", "READY").where("reservations.ready_until", "<", today)) {
    await cancelReservation(null, res.id, null, "EXPIRED");
    await notify(res.user_id, `Your hold on '${res.book_title}' expired because it was not collected.`, "RESERVATION");
    n++;
  }
  return n;
}

/** FR-CIR-08: in-app + email reminders before the due date and while overdue. */
async function sendDueReminders() {
  const s = await loadSettings();
  const today = localDate();
  const soon = addDays(today, Number(s.reminder_days_before_due));
  let sent = 0;
  const rows = await loansQuery().where("loans.status", "ACTIVE").where("loans.due_date", "<=", soon)
    .where((w) => w.whereNull("loans.last_reminder_on").orWhereNot("loans.last_reminder_on", today))
    .select("u.email as member_email");
  for (const l of rows) {
    let type, msg;
    if (l.due_date < today) {
      type = "OVERDUE";
      msg = `OVERDUE: '${l.book_title}' was due ${prettyDate(l.due_date)}. Please return it.`;
      if (s.fines_enabled) msg += ` Current fine: ${money(fineCents(l, s))} ${s.currency}.`;
    } else {
      type = "DUE_REMINDER";
      msg = `Reminder: '${l.book_title}' is due ${prettyDate(l.due_date)}.`;
    }
    await notify(l.user_id, msg, type, "/me/loans");
    await sendMail(l.member_email, "Library due-date reminder", msg);
    await db("loans").where({ id: l.id }).update({ last_reminder_on: today });
    sent++;
  }
  return sent;
}

module.exports = {
  OPEN_RESERVATION, POLICY_DEFAULTS, policyFor, ensurePolicies, toCents, money, fineCents, isOverdue,
  loansQuery, serializeLoan, serializeLoans, getLoan, reservationsQuery, serializeReservations, getReservation,
  resolveQr, findMember, findCopy, memberEligibility, serializeMemberSummary,
  checkout, returnCopy, promoteReservation, renew, reserve, cancelReservation, expireReservations, sendDueReminders,
};
