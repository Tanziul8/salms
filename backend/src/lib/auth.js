// Login tokens (JWT) and the guards that protect routes (FR-REG-06, NFR-04).
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const config = require("../config");
const { db } = require("../db");
const { hasCapability } = require("./permissions");
const { notAuthenticated, forbidden, ApiError } = require("./errors");

const BLOCKED_STATUSES = ["REJECTED", "DEACTIVATED"];

function signAccess(userId) {
  return jwt.sign({ type: "access" }, config.SECRET_KEY, { subject: String(userId), expiresIn: config.JWT_ACCESS_MINUTES * 60 });
}

async function issueTokens(userId, q = db) {
  const jti = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + config.JWT_REFRESH_HOURS * 3600 * 1000);
  await q("refresh_tokens").insert({ jti, user_id: userId, expires_at: expiresAt });
  const refresh = jwt.sign({ type: "refresh", jti }, config.SECRET_KEY, { subject: String(userId), expiresIn: config.JWT_REFRESH_HOURS * 3600 });
  return { access: signAccess(userId), refresh };
}

const invalidToken = (detail = "Given token not valid for any token type") => new ApiError(401, { detail, code: "token_not_valid" });

function verify(token, type) {
  try {
    const payload = jwt.verify(token, config.SECRET_KEY);
    if (payload.type !== type) throw new Error("wrong type");
    return payload;
  } catch {
    throw invalidToken(type === "refresh" ? "Token is invalid or expired" : undefined);
  }
}

/** Swap a refresh token for a new pair. The old one is revoked (rotation). */
async function refreshTokens(refreshToken) {
  const payload = verify(String(refreshToken || ""), "refresh");
  return db.transaction(async (trx) => {
    const row = await trx("refresh_tokens").where({ jti: payload.jti }).forUpdate().first();
    if (!row || row.revoked_at) throw invalidToken("Token is blacklisted");
    const user = await trx("users").where({ id: row.user_id }).first();
    if (!user || BLOCKED_STATUSES.includes(user.status)) throw invalidToken("This account is not active.");
    await trx("refresh_tokens").where({ jti: payload.jti }).update({ revoked_at: new Date() });
    return issueTokens(user.id, trx);
  });
}

async function revokeRefresh(refreshToken) {
  try {
    const payload = jwt.verify(String(refreshToken || ""), config.SECRET_KEY);
    if (payload.type === "refresh") await db("refresh_tokens").where({ jti: payload.jti }).update({ revoked_at: new Date() });
  } catch {
    /* already invalid: nothing to do */
  }
}

/**
 * Runs on every request. Reads "Authorization: Bearer <token>" and loads the user.
 * Account status is checked every time, so deactivation takes effect immediately.
 */
async function authenticate(req, _res, next) {
  req.user = null;
  const header = req.get("authorization") || "";
  const [scheme, token] = header.split(" ");
  if (scheme !== "Bearer" || !token) return next();
  const payload = verify(token, "access");
  const user = await db("users").where({ id: Number(payload.sub) }).first();
  if (!user) throw invalidToken("User not found");
  if (BLOCKED_STATUSES.includes(user.status)) throw new ApiError(401, { detail: "This account is not active.", code: "account_inactive" });
  req.user = user;
  next();
}

// ---- route guards ----------------------------------------------------------
const requireAuth = (req, _res, next) => {
  if (!req.user) throw notAuthenticated();
  next();
};

/** Logged in AND approved (status ACTIVE). */
const requireApproved = (req, _res, next) => {
  if (!req.user) throw notAuthenticated();
  if (req.user.status !== "ACTIVE") throw forbidden("Your account must be approved before you can use this feature.");
  next();
};

/** Needs a capability, e.g. requireCap("catalogue.manage"). */
const requireCap = (capability) => (req, _res, next) => {
  if (!req.user) throw notAuthenticated();
  if (!hasCapability(req.user, capability)) throw forbidden();
  next();
};

module.exports = { issueTokens, refreshTokens, revokeRefresh, authenticate, requireAuth, requireApproved, requireCap, BLOCKED_STATUSES };
