// Password hashing (NFR-03) and strength rules, plus password-reset tokens.
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const config = require("../config");

const ROUNDS = parseInt(process.env.BCRYPT_ROUNDS || "12", 10);

const hashPassword = (plain) => bcrypt.hash(plain, ROUNDS);
const checkPassword = (plain, hash) => (hash ? bcrypt.compare(String(plain || ""), hash) : Promise.resolve(false));

// A short list of the most common passwords; extend it as needed.
const COMMON = new Set(`password password1 password123 12345678 123456789 1234567890 qwerty123 qwertyuiop iloveyou
admin123 welcome1 welcome123 abc12345 football baseball sunshine princess letmein1 monkey123 dragon123 trustno1
11111111 00000000 87654321 passw0rd p@ssw0rd superman batman123 starwars computer internet library1 student1
bangladesh dhaka123 asdfghjk zxcvbnm1 qwerty12 changeme master123 hello123`.split(/\s+/));

/** Returns a list of problems (empty list = password is fine). */
function passwordProblems(password, { email = "", fullName = "" } = {}) {
  const p = String(password || "");
  const problems = [];
  if (p.length < 8) problems.push("This password is too short. It must contain at least 8 characters.");
  if (COMMON.has(p.toLowerCase())) problems.push("This password is too common.");
  if (/^\d+$/.test(p)) problems.push("This password is entirely numeric.");
  const lower = p.toLowerCase();
  const parts = [String(email).split("@")[0], ...String(fullName).split(/\s+/)].map((s) => s.toLowerCase()).filter((s) => s.length >= 4);
  if (parts.some((s) => lower.includes(s) || s.includes(lower))) problems.push("The password is too similar to your name or email.");
  return problems;
}

// ---- password reset links ----------------------------------------------------
// The token is tied to the current password hash, so it stops working once used.
const RESET_VALID_SECONDS = 3 * 24 * 3600;

function resetSignature(user, ts) {
  return crypto.createHmac("sha256", config.SECRET_KEY).update(`${user.id}|${user.password}|${user.last_login || ""}|${ts}`).digest("hex").slice(0, 32);
}

function makeResetToken(user) {
  const ts = Math.floor(Date.now() / 1000).toString(36);
  return `${ts}-${resetSignature(user, ts)}`;
}

function checkResetToken(user, token) {
  const [ts, sig] = String(token || "").split("-");
  if (!ts || !sig) return false;
  const age = Date.now() / 1000 - parseInt(ts, 36);
  if (!(age >= 0 && age <= RESET_VALID_SECONDS)) return false;
  const expected = resetSignature(user, ts);
  return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

const encodeUid = (id) => Buffer.from(String(id)).toString("base64url");
const decodeUid = (uid) => {
  const n = Number(Buffer.from(String(uid || ""), "base64url").toString());
  return Number.isInteger(n) && n > 0 ? n : null;
};

module.exports = { hashPassword, checkPassword, passwordProblems, makeResetToken, checkResetToken, encodeUid, decodeUid };
