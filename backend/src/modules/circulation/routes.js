// Circulation desk, loans, reservations and loan rules.
const express = require("express");
const { db, icontains, iexact } = require("../../db");
const { form } = require("../../lib/validate");
const { badRequest, notFound, forbidden } = require("../../lib/errors");
const { requireApproved, requireCap } = require("../../lib/auth");
const { hasCapability } = require("../../lib/permissions");
const { logAction } = require("../../lib/audit");
const { paginate } = require("../../lib/pagination");
const { localDate, isDate, startOfLocalDay, endOfLocalDay } = require("../../lib/time");
const { CopyStatus, LoanStatus } = require("../../lib/choices");
const { location } = require("../catalogue/service");
const C = require("./service");

const router = express.Router();
const DESK = requireCap("circulation.manage");
const isDesk = (req) => hasCapability(req.user, "circulation.manage");

async function memberPayload(user) {
  const active = await C.loansQuery().where({ "loans.user_id": user.id, "loans.status": "ACTIVE" }).orderBy("loans.checkout_date", "desc");
  const ready = await C.reservationsQuery().where({ "reservations.user_id": user.id, "reservations.status": "READY" });
  return {
    member: C.serializeMemberSummary(user),
    eligibility: await C.memberEligibility(user),
    active_loans: await C.serializeLoans(active),
    ready_reservations: await C.serializeReservations(ready),
  };
}

// ================================================================= desk (use case 4.2)
// Step 1: scan the member's QR (or type the library ID). Never creates a loan (FR-QR-05).
router.post("/circulation/scan-member", DESK, async (req, res) => {
  const code = String(req.body?.code || "").trim();
  const user = await C.findMember(code);
  await logAction(req.user, "member.scanned", { type: "User", id: user.id, label: `${user.full_name} (${user.institutional_id})` }, { req, via: code.length > 30 ? "qr" : "id" });
  res.json(await memberPayload(user));
});

// Step 2: scan or type the copy ID and check it can be lent.
router.get("/circulation/copy-lookup", DESK, async (req, res) => {
  const copy = await C.findCopy(req.query.code);
  const book = await db("book_titles").where({ id: copy.book_title_id }).first();
  const loan = await C.loansQuery().where({ "loans.book_copy_id": copy.id, "loans.status": "ACTIVE" }).first();
  const hold = await db("reservations").join("users as u", "u.id", "reservations.user_id")
    .where({ "reservations.book_copy_id": copy.id, "reservations.status": "READY" }).select("u.id", "u.full_name", "u.library_id").first();
  res.json({
    copy_id: copy.copy_id, book_id: book.book_id, book_pk: book.id, title: book.title, authors: book.authors, edition: book.edition,
    location: location(copy), status: copy.status, status_display: CopyStatus.label(copy.status),
    can_checkout: copy.status === "AVAILABLE" || Boolean(hold),
    on_hold_for: hold ? { id: hold.id, name: hold.full_name, library_id: hold.library_id } : null,
    current_loan: loan ? (await C.serializeLoans([loan]))[0] : null,
  });
});

// Step 3: staff confirm, then the loan is created.
router.post("/circulation/checkout", DESK, async (req, res) => {
  if (req.body?.confirm !== true) throw badRequest({ detail: "Please confirm the checkout." });
  const memberId = Number(req.body.member_id);
  const member = Number.isInteger(memberId) ? await db("users").where({ id: memberId }).first() : null;
  if (!member) throw notFound();
  const loan = await C.checkout(req.user, member.id, req.body.copy_id, req);
  res.status(201).json((await C.serializeLoans([loan]))[0]);
});

router.post("/circulation/return", DESK, async (req, res) => {
  const loan = await C.returnCopy(req.user, req.body?.copy_id, req.body?.condition || "GOOD", req);
  const data = (await C.serializeLoans([loan]))[0];
  const copy = await db("book_copies").where({ id: loan.book_copy_id }).first();
  data.copy_new_status = CopyStatus.label(copy.status);
  const hold = await db("reservations").join("users as u", "u.id", "reservations.user_id")
    .where({ "reservations.book_copy_id": copy.id, "reservations.status": "READY" }).select("u.full_name", "u.library_id").first();
  data.held_for = hold ? `${hold.full_name} (${hold.library_id})` : null;
  res.json(data);
});

// ================================================================= loans
/** Staff see all loans (FR-CIR-04/05); members see only their own (FR-USR-03, NFR-05). */
function visibleLoans(req) {
  const q = C.loansQuery();
  if (!isDesk(req) || req.query.mine) q.where("loans.user_id", req.user.id);
  return q;
}

router.get("/loans", requireApproved, async (req, res) => {
  const p = req.query;
  const q = visibleLoans(req);
  if (isDesk(req) && !p.mine) {
    if (p.member) q.where("loans.user_id", Number(p.member) || 0);
    if (p.book) q.where("c.book_title_id", Number(p.book) || 0);
    const term = String(p.q || "").trim();
    if (term) {
      q.where((w) => {
        icontains(w, "u.full_name", term);
        iexact(w, "u.library_id", term, true);
        iexact(w, "u.institutional_id", term, true);
        iexact(w, "c.copy_id", term, true);
        iexact(w, "bt.book_id", term, true);
        icontains(w, "bt.title", term, true);
      });
    }
  }
  if (p.status === "overdue") q.where("loans.status", "ACTIVE").where("loans.due_date", "<", localDate());
  else if (p.status === "fines") q.where("loans.fine_amount", ">", 0).where({ "loans.fine_paid": false, "loans.fine_waived": false });
  else if (LoanStatus.values.includes(p.status)) q.where("loans.status", p.status);
  if (isDate(p.from)) q.where("loans.checkout_date", ">=", startOfLocalDay(p.from));
  if (isDate(p.to)) q.where("loans.checkout_date", "<", endOfLocalDay(p.to));
  q.orderBy("loans.checkout_date", "desc").orderBy("loans.id", "desc");
  res.json(await paginate(req, q, C.serializeLoans));
});

async function findVisibleLoan(req) {
  const id = Number(req.params.id);
  const loan = Number.isInteger(id) ? await visibleLoans(req).where("loans.id", id).first() : null;
  if (!loan) throw notFound();
  return loan;
}

router.get("/loans/:id", requireApproved, async (req, res) => res.json((await C.serializeLoans([await findVisibleLoan(req)]))[0]));

router.post("/loans/:id/renew", requireApproved, async (req, res) => {
  const loan = await findVisibleLoan(req);
  if (loan.user_id !== req.user.id && !isDesk(req)) throw forbidden();
  res.json((await C.serializeLoans([await C.renew(req.user, loan.id, req)]))[0]);
});

// Record an offline payment or waiver (no payment gateway, SRS 8.4).
router.post("/loans/:id/settle-fine", DESK, async (req, res) => {
  const loan = await findVisibleLoan(req);
  if (loan.status === "ACTIVE") throw badRequest({ detail: "Record the return first; the fine is final only after return." });
  const mode = req.body?.mode === "waived" ? "waived" : "paid";
  await db("loans").where({ id: loan.id }).update({ [mode === "waived" ? "fine_waived" : "fine_paid"]: true, fine_paid_at: new Date() });
  await logAction(req.user, `fine.${mode}`, { type: "Loan", id: loan.id, label: `Loan #${loan.id} ${loan.copy_code}` }, { req, amount: C.money(C.toCents(loan.fine_amount)) });
  res.json((await C.serializeLoans([await C.getLoan(loan.id)]))[0]);
});

// ================================================================= reservations (FR-CIR-07)
router.get("/reservations", requireApproved, async (req, res) => {
  const p = req.query;
  const q = C.reservationsQuery();
  if (!isDesk(req) || p.mine) q.where("reservations.user_id", req.user.id);
  if (p.status === "open") q.whereIn("reservations.status", C.OPEN_RESERVATION);
  else if (p.status) q.where("reservations.status", p.status);
  q.orderBy("reservations.request_date", "desc").orderBy("reservations.id", "desc");
  res.json(await paginate(req, q, C.serializeReservations));
});

router.post("/reservations", requireApproved, async (req, res) => {
  const bookId = Number(req.body?.book);
  const book = Number.isInteger(bookId) ? await db("book_titles").where({ id: bookId }).first() : null;
  if (!book) throw notFound();
  const r = await C.reserve(req.user, book, req);
  res.status(201).json((await C.serializeReservations([r]))[0]);
});

router.post("/reservations/:id/cancel", requireApproved, async (req, res) => {
  const id = Number(req.params.id);
  const r = Number.isInteger(id) ? await db("reservations").where({ id }).first() : null;
  if (!r) throw notFound();
  if (r.user_id !== req.user.id && !isDesk(req)) throw forbidden();
  res.json((await C.serializeReservations([await C.cancelReservation(req.user, r.id, req)]))[0]);
});

// ================================================================= loan rules (FR-CIR-06)
const serializePolicy = (p) => ({
  id: p.id, member_type: p.member_type, max_loans: p.max_loans, loan_days: p.loan_days,
  max_renewals: p.max_renewals, renewal_days: p.renewal_days, max_reservations: p.max_reservations,
});

router.get("/loan-policies", DESK, async (req, res) => {
  await C.ensurePolicies();
  res.json((await db("loan_policies").orderBy("member_type")).map(serializePolicy));
});

const updatePolicy = async (req, res) => {
  const id = Number(req.params.id);
  const before = Number.isInteger(id) ? await db("loan_policies").where({ id }).first() : null;
  if (!before) throw notFound();
  const f = form(req.body, { partial: true });
  for (const k of ["max_loans", "loan_days", "max_renewals", "renewal_days", "max_reservations"]) f.int(k, { min: 0, max: 32767, nullable: false });
  const data = f.done();
  if (Object.keys(data).length) await db("loan_policies").where({ id }).update(data);
  const after = await db("loan_policies").where({ id }).first();
  await logAction(req.user, "policy.updated", { type: "LoanPolicy", id, label: `${after.member_type}: ${after.max_loans} books / ${after.loan_days} days` },
    { req, before: serializePolicy(before), after: serializePolicy(after) });
  res.json(serializePolicy(after));
};
router.patch("/loan-policies/:id", requireCap("settings.manage"), updatePolicy);
router.put("/loan-policies/:id", requireCap("settings.manage"), updatePolicy);

module.exports = router;
