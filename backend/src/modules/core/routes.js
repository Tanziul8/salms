// Health check, notifications, library settings, audit log, dashboard and reports.
const express = require("express");
const { db, icontains, fromJson } = require("../../db");
const { form } = require("../../lib/validate");
const { notFound } = require("../../lib/errors");
const { requireAuth, requireCap } = require("../../lib/auth");
const { hasCapability } = require("../../lib/permissions");
const { logAction } = require("../../lib/audit");
const { paginate } = require("../../lib/pagination");
const { loadSettings, saveSettings, settingsFull, settingsPublic } = require("../../lib/settings");
const { localDate, addDays, isDate, startOfLocalDay, endOfLocalDay, iso } = require("../../lib/time");
const { CopyStatus, LoanStatus } = require("../../lib/choices");
const { toCsv } = require("../catalogue/service");
const C = require("../circulation/service");

const router = express.Router();

router.get("/health", async (req, res) => {
  await db.raw("SELECT 1");
  res.json({ status: "ok" });
});

// ================================================================= notifications
const serializeNotification = (n) => ({ id: n.id, type: n.type, message: n.message, link: n.link, is_read: Boolean(n.is_read), created_at: iso(n.created_at) });

router.get("/notifications", requireAuth, async (req, res) => {
  const q = db("notifications").where({ user_id: req.user.id });
  if (req.query.unread) q.where("is_read", false);
  q.orderBy("created_at", "desc").orderBy("id", "desc");
  const page = await paginate(req, q, async (rows) => rows.map(serializeNotification));
  const unread = await db("notifications").where({ user_id: req.user.id, is_read: false }).count({ n: "*" }).first();
  res.json({ ...page, unread_count: Number(unread.n) });
});

router.post("/notifications/read-all", requireAuth, async (req, res) => {
  await db("notifications").where({ user_id: req.user.id, is_read: false }).update({ is_read: true });
  res.json({ ok: true });
});

router.post("/notifications/:id/read", requireAuth, async (req, res) => {
  await db("notifications").where({ user_id: req.user.id, id: Number(req.params.id) || 0 }).update({ is_read: true });
  res.json({ ok: true });
});

// ================================================================= settings (FR-CIR-06/10)
// The university's departments and offices, for the department dropdowns.
router.get("/departments", (req, res) => {
  const { DEPARTMENTS, OFFICES } = require("../../lib/departments");
  res.json({ departments: DEPARTMENTS, offices: OFFICES });
});

router.get("/settings", async (req, res) => {
  const s = await loadSettings();
  res.json(hasCapability(req.user, "circulation.manage") ? settingsFull(s) : settingsPublic(s));
});

router.patch("/settings", requireCap("settings.manage"), async (req, res) => {
  const before = settingsFull(await loadSettings());
  const data = form(req.body, { partial: true })
    .str("library_name", { required: true, max: 200 }).str("institution_name", { required: true, max: 200 }).str("currency", { required: true, max: 10 })
    .bool("fines_enabled").decimal("fine_per_day").decimal("max_fine_per_loan")
    .int("grace_days", { min: 0, max: 365, nullable: false }).int("reservation_hold_days", { min: 0, max: 365, nullable: false })
    .int("reminder_days_before_due", { min: 0, max: 365, nullable: false })
    .bool("renewals_enabled").bool("reservations_enabled").bool("block_checkout_when_overdue").bool("blog_comments_enabled")
    .done();
  const after = settingsFull(await saveSettings(data));
  const changes = {};
  for (const [k, v] of Object.entries(after)) if (k !== "updated_at" && before[k] !== v) changes[k] = [before[k], v];
  await logAction(req.user, "settings.updated", { type: "LibrarySettings", id: 1, label: "Library settings" }, { req, changes });
  res.json(after);
});

// ================================================================= audit log (FR-REP-04/05)
router.get("/audit-logs", requireCap("audit.view"), async (req, res) => {
  const p = req.query;
  const q = db("audit_logs");
  if (p.action) q.where("action", "like", `${String(p.action).replace(/[\\%_]/g, "\\$&")}%`);
  if (p.entity_type) q.where("entity_type", p.entity_type);
  if (p.entity_id) q.where("entity_id", p.entity_id);
  if (p.actor) icontains(q, "actor_label", p.actor);
  if (p.q) q.where((w) => { icontains(w, "entity_label", p.q); icontains(w, "action", p.q, true); });
  if (isDate(p.from)) q.where("timestamp", ">=", startOfLocalDay(p.from));
  if (isDate(p.to)) q.where("timestamp", "<", endOfLocalDay(p.to));
  q.orderBy("timestamp", "desc").orderBy("id", "desc");
  res.json(await paginate(req, q, async (rows) => rows.map((a) => ({
    id: a.id, actor: a.actor_id, actor_label: a.actor_label, action: a.action, entity_type: a.entity_type, entity_id: a.entity_id,
    entity_label: a.entity_label, timestamp: iso(a.timestamp), ip_address: a.ip_address, metadata: fromJson(a.metadata, {}),
  }))));
});

// ================================================================= dashboard (FR-REP-01)
const n = async (query) => Number((await query.count({ n: "*" }).first()).n);

router.get("/dashboard", requireCap("reports.view"), async (req, res) => {
  const today = localDate();
  const since14 = startOfLocalDay(addDays(today, -13));
  const since30 = new Date(Date.now() - 30 * 86400000);

  // Checkouts per local day for the last 14 days (grouped here so it works on any database).
  const recent = await db("loans").where("checkout_date", ">=", since14).select("checkout_date");
  const perDay = {};
  for (const r of recent) { const d = localDate(r.checkout_date); perDay[d] = (perDay[d] || 0) + 1; }

  const top = await db("loans").join("book_copies as c", "c.id", "loans.book_copy_id").join("book_titles as bt", "bt.id", "c.book_title_id")
    .where("loans.checkout_date", ">=", since30).groupBy("bt.id", "bt.title").select("bt.id", "bt.title").count({ n: "loans.id" })
    .orderBy("n", "desc").orderBy("bt.title").limit(5);
  const byStatus = await db("book_copies").groupBy("status").select("status").count({ n: "*" });
  const unpaid = await db("loans").where({ fine_paid: false, fine_waived: false }).whereNot("status", "ACTIVE").sum({ t: "fine_amount" }).first();

  res.json({
    members: await n(db("users").where({ role: "MEMBER", status: "ACTIVE" })),
    pending_registrations: await n(db("users").where({ status: "PENDING" })),
    titles: await n(db("book_titles").where({ is_archived: false })),
    copies: await n(db("book_copies").whereNot("status", "ARCHIVED")),
    copies_available: await n(db("book_copies").where({ status: "AVAILABLE" })),
    copies_by_status: Object.fromEntries(byStatus.map((r) => [r.status, Number(r.n)])),
    active_loans: await n(db("loans").where({ status: "ACTIVE" })),
    overdue_loans: await n(db("loans").where({ status: "ACTIVE" }).where("due_date", "<", today)),
    due_today: await n(db("loans").where({ status: "ACTIVE", due_date: today })),
    open_reservations: await n(db("reservations").whereIn("status", C.OPEN_RESERVATION)),
    digital_resources: await n(db("digital_resources").where({ is_active: true })),
    publications_pending: await n(db("publications").whereIn("status", ["SUBMITTED", "UNDER_REVIEW"])),
    publications_published: await n(db("publications").where({ status: "PUBLISHED" })),
    blog_pending: await n(db("blog_posts").where({ status: "SUBMITTED" })),
    loans_last_14_days: Object.keys(perDay).sort().map((day) => ({ day, count: perDay[day] })),
    top_books_30_days: top.map((t) => ({ id: t.id, title: t.title, loans: Number(t.n) })),
    unpaid_fines: C.money(C.toCents(unpaid?.t)),
  });
});

// ================================================================= reports (FR-REP-02/03), JSON or CSV
router.get("/reports/:kind", requireCap("reports.view"), async (req, res) => {
  const p = req.query;
  const kind = req.params.kind;
  let header, rows;

  if (kind === "circulation" || kind === "overdue") {
    const q = C.loansQuery();
    if (kind === "overdue") q.where("loans.status", "ACTIVE").where("loans.due_date", "<", localDate()).orderBy("loans.due_date");
    else q.orderBy("loans.checkout_date", "desc");
    if (isDate(p.from)) q.where("loans.checkout_date", ">=", startOfLocalDay(p.from));
    if (isDate(p.to)) q.where("loans.checkout_date", "<", endOfLocalDay(p.to));
    if (p.status) q.where("loans.status", p.status);
    const s = await loadSettings();
    header = ["Loan", "Copy ID", "Book ID", "Title", "Member", "Library ID", "Checkout", "Due", "Returned", "Status", "Days overdue", "Fine", "Processed by"];
    rows = (await q.limit(5000)).map((l) => {
      const j = C.serializeLoan(l, s);
      return [l.id, l.copy_code, l.book_code, l.book_title, l.member_name, l.member_library_id, localDate(l.checkout_date), l.due_date,
        l.return_date ? localDate(l.return_date) : "", LoanStatus.label(l.status), j.days_overdue, j.fine_amount, l.processed_by_name];
    });
  } else if (kind === "inventory") {
    const q = db("book_copies as c").join("book_titles as bt", "bt.id", "c.book_title_id")
      .select("c.*", "bt.book_id as book_code", "bt.title", "bt.authors", "bt.edition", "bt.id as title_pk")
      .orderBy("c.floor").orderBy("c.almirah_no").orderBy("c.row_no").orderBy("c.copy_id");
    if (p.status) q.where("c.status", p.status);
    if (p.floor) q.where("c.floor", p.floor);
    if (/^\d+$/.test(String(p.category || ""))) {
      q.whereExists(function () { this.select(1).from("book_title_categories as btc").whereRaw("btc.book_title_id = bt.id").where("btc.category_id", Number(p.category)); });
    }
    const copies = await q.limit(10000);
    const links = await db("book_title_categories as btc").join("categories as cat", "cat.id", "btc.category_id").select("btc.book_title_id", "cat.name").orderBy("cat.name");
    const catNames = {};
    for (const l of links) (catNames[l.book_title_id] ||= []).push(l.name);
    header = ["Copy ID", "Book ID", "Title", "Authors", "Edition", "Categories", "Floor", "Almirah", "Row", "Status", "Acquired"];
    rows = copies.map((c) => [c.copy_id, c.book_code, c.title, c.authors, c.edition, (catNames[c.title_pk] || []).join("; "), c.floor, c.almirah_no, c.row_no, CopyStatus.label(c.status), c.acquisition_date || ""]);
  } else if (kind === "categories") {
    const cats = await db("categories").select(
      "categories.name",
      db.raw("(SELECT COUNT(*) FROM book_title_categories btc WHERE btc.category_id = categories.id) AS titles"),
      db.raw("(SELECT COUNT(*) FROM book_copies c JOIN book_title_categories btc ON btc.book_title_id = c.book_title_id WHERE btc.category_id = categories.id) AS copies"),
      db.raw("(SELECT COUNT(*) FROM loans l JOIN book_copies c ON c.id = l.book_copy_id JOIN book_title_categories btc ON btc.book_title_id = c.book_title_id WHERE btc.category_id = categories.id) AS loans"),
    ).orderBy("name");
    header = ["Category", "Titles", "Copies", "Total loans"];
    rows = cats.map((c) => [c.name, Number(c.titles), Number(c.copies), Number(c.loans)]);
  } else {
    throw notFound("Unknown report.");
  }

  if (p.export === "csv") {
    await logAction(req.user, "report.exported", { type: "Report", id: kind }, { req, rows: rows.length });
    res.set({ "Content-Type": "text/csv", "Content-Disposition": `attachment; filename="${kind}-report-${localDate()}.csv"` });
    return res.send(toCsv(header, rows));
  }
  res.json({ header, rows: rows.slice(0, 500).map((r) => r.map((c) => String(c ?? ""))), total: rows.length });
});

module.exports = router;
