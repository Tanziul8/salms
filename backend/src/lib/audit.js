// Audit log (FR-REP-04/05, NFR-10) and in-app notifications.
const { db, toJson } = require("../db");

function clientIp(req) {
  if (!req) return null;
  const fwd = req.get?.("x-forwarded-for");
  const ip = fwd ? fwd.split(",")[0].trim() : req.socket?.remoteAddress || null;
  return ip ? ip.replace(/^::ffff:/, "").slice(0, 45) : null;
}

/**
 * Record who did what to which record.
 *   logAction(req.user, "loan.checkout", { type: "Loan", id: loan.id, label: "Loan #5" }, { req, copy: "CP-..." })
 */
async function logAction(actor, action, entity = {}, { req, q = db, ...metadata } = {}) {
  await q("audit_logs").insert({
    actor_id: actor?.id ?? null,
    actor_label: (actor ? `${actor.full_name} <${actor.email}>` : "system").slice(0, 255),
    action,
    entity_type: entity.type || "",
    entity_id: entity.id !== undefined && entity.id !== null ? String(entity.id) : "",
    entity_label: String(entity.label || "").slice(0, 255),
    timestamp: new Date(),
    ip_address: clientIp(req),
    metadata: toJson(metadata),
  });
}

async function notify(userId, message, type = "SYSTEM", link = "", q = db) {
  await q("notifications").insert({ user_id: userId, message: String(message).slice(0, 500), type, link, is_read: false, created_at: new Date() });
}

/** Label helpers so audit entries read well. */
const label = {
  user: (u) => ({ type: "User", id: u.id, label: `${u.full_name} (${u.institutional_id})` }),
  book: (b) => ({ type: "BookTitle", id: b.id, label: `${b.book_id} ${b.title}` }),
  copy: (c) => ({ type: "BookCopy", id: c.id, label: c.copy_id }),
  category: (c) => ({ type: "Category", id: c.id, label: c.name }),
};

module.exports = { logAction, notify, label, clientIp };
