// User records, library IDs and QR card tokens.
const crypto = require("crypto");
const { db, insert, iexact } = require("../../db");
const { Role, UserStatus, MemberType } = require("../../lib/choices");
const { capabilitiesOf } = require("../../lib/permissions");
const { hashPassword } = require("../../lib/passwords");
const { iso, localDate } = require("../../lib/time");

const QR_PREFIX = "SALMS:";

/**
 * API path of the user's profile photo, or null. The version changes when the
 * photo does, so browsers can cache it safely. Load it with the login token.
 */
const photoUrl = (u) => (u.photo ? `/users/${u.id}/photo?v=${new Date(u.photo_updated_at || 0).getTime()}` : null);

/** What a member sees about themselves, and what staff see in lists. */
function serializeUser(u) {
  return {
    id: u.id,
    email: u.email,
    full_name: u.full_name,
    institutional_id: u.institutional_id,
    department: u.department,
    phone: u.phone,
    member_type: u.member_type,
    member_type_display: MemberType.label(u.member_type),
    role: u.role,
    role_display: Role.label(u.role),
    status: u.status,
    status_display: UserStatus.label(u.status),
    status_note: u.status_note || "",
    library_id: u.library_id,
    date_joined: iso(u.date_joined),
    approved_at: iso(u.approved_at),
    last_login: iso(u.last_login),
    photo_url: photoUrl(u),
    capabilities: capabilitiesOf(u),
  };
}

const getUser = (id, q = db) => q("users").where({ id }).first();

/** Create a user. `password` may be empty: the account then needs "forgot password" to log in. */
async function createUser(data, q = db) {
  const row = {
    email: String(data.email).trim().toLowerCase(),
    password: data.password ? await hashPassword(data.password) : "",
    full_name: data.full_name,
    institutional_id: String(data.institutional_id).trim().toUpperCase(),
    department: data.department || "",
    phone: data.phone || "",
    member_type: data.member_type || "STUDENT",
    role: data.role || "MEMBER",
    status: data.status || "PENDING",
    status_note: data.status_note || "",
    approved_at: data.approved_at || null,
    approved_by_id: data.approved_by_id || null,
    date_joined: data.date_joined || new Date(),
  };
  const id = await insert(q, "users", row);
  return getUser(id, q);
}

async function emailTaken(email, exceptId, q = db) {
  const query = iexact(q("users"), "email", String(email).trim());
  if (exceptId) query.whereNot("id", exceptId);
  return Boolean(await query.first());
}

async function institutionalIdTaken(iid, exceptId, q = db) {
  const query = iexact(q("users"), "institutional_id", String(iid).trim());
  if (exceptId) query.whereNot("id", exceptId);
  return Boolean(await query.first());
}

/** FR-QR-01: unique library ID, created when the account is approved. */
async function assignLibraryId(user, q = db) {
  if (!user.library_id) {
    const year = localDate().slice(0, 4);
    user.library_id = `LIB-${year}-${String(user.id).padStart(5, "0")}`;
    await q("users").where({ id: user.id }).update({ library_id: user.library_id });
  }
  return user.library_id;
}

// ---- QR tokens (SRS 7.2) -------------------------------------------------------
// The QR code holds a random token, never personal data. Reissuing a card revokes the old token.
async function issueQrToken(userId, reason = "Reissued", q = db) {
  await q("qr_tokens").where({ user_id: userId }).whereNull("revoked_at").update({ revoked_at: new Date(), revoke_reason: reason });
  const token = crypto.randomBytes(32).toString("base64url");
  const id = await insert(q, "qr_tokens", { user_id: userId, token, created_at: new Date(), revoke_reason: "" });
  return q("qr_tokens").where({ id }).first();
}

async function activeQrToken(user, q = db) {
  let token = await q("qr_tokens").where({ user_id: user.id }).whereNull("revoked_at").orderBy("created_at", "desc").first();
  if (!token && user.status === "ACTIVE" && user.library_id) token = await issueQrToken(user.id, "Reissued", q);
  return token;
}

const qrPayload = (token) => `${QR_PREFIX}${token.token}`;
const parseQr = (raw) => {
  let v = String(raw || "").trim();
  if (v.startsWith(QR_PREFIX)) v = v.slice(QR_PREFIX.length);
  return v;
};

const staffUsers = (q = db) => q("users").whereIn("role", ["SUPER_ADMIN", "LIBRARIAN"]).where({ status: "ACTIVE" });

module.exports = {
  QR_PREFIX, serializeUser, photoUrl, getUser, createUser, emailTaken, institutionalIdTaken, assignLibraryId,
  issueQrToken, activeQrToken, qrPayload, parseQr, staffUsers,
};
