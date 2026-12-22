// Registration, login, profile, library card, and staff user management.
// FR-REG-01..08, FR-USR-01..05, FR-QR-01..03.
const express = require("express");
const QRCode = require("qrcode");
const config = require("../../config");
const { db, icontains, iexact } = require("../../db");
const { form } = require("../../lib/validate");
const { badRequest, forbidden, notFound, ApiError } = require("../../lib/errors");
const { requireAuth, requireApproved, requireCap, issueTokens, refreshTokens, revokeRefresh } = require("../../lib/auth");
const { hasCapability } = require("../../lib/permissions");
const { checkPassword, hashPassword, passwordProblems, makeResetToken, checkResetToken, encodeUid, decodeUid } = require("../../lib/passwords");
const { logAction, notify, label } = require("../../lib/audit");
const { sendMail } = require("../../lib/mail");
const { paginate } = require("../../lib/pagination");
const { authLimit } = require("../../lib/ratelimit");
const { loadSettings } = require("../../lib/settings");
const { Role, UserStatus, MemberType } = require("../../lib/choices");
const { iso } = require("../../lib/time");
const { checkDepartment } = require("../../lib/departments");
const { multipart, fileField, validateUpload, saveFile, deleteFile, streamFile, extOf } = require("../../lib/files");
const U = require("./users");

const router = express.Router();
const limitAuth = authLimit();

// ---------------------------------------------------------------- shared validation
/** Registration-style fields. `existing` = user being edited (for uniqueness checks). */
async function validateIdentity(body, { partial = false, existing = null, passwordRequired = true, passwordAllowed = true } = {}) {
  const f = form(body, { partial });
  if (!existing || "email" in body) f.str("email", { required: true, max: 254, email: true, transform: (v) => v.toLowerCase() });
  f.str("full_name", { required: true, max: 150 });
  f.str("institutional_id", { required: true, max: 50, transform: (v) => v.toUpperCase() });
  f.str("department", { required: !existing && passwordRequired, max: 120 });
  checkDepartment(f, "department", { keep: existing?.department });
  f.str("phone", { max: 30 });
  f.str("member_type", { choices: MemberType.values, def: "STUDENT" });
  if (passwordAllowed) {
    f.str("password", { required: passwordRequired, max: 128 });
    if (f.out.password && f.out.password.length < 8) f.error("password", "Ensure this field has at least 8 characters.");
  }
  if (f.out.email && !f.errors.email && (await U.emailTaken(f.out.email, existing?.id))) f.error("email", "An account with this email already exists.");
  if (f.out.institutional_id && (await U.institutionalIdTaken(f.out.institutional_id, existing?.id))) f.error("institutional_id", "This student/staff ID is already registered.");
  if (f.out.password && !f.errors.password) {
    for (const p of passwordProblems(f.out.password, { email: f.out.email || existing?.email, fullName: f.out.full_name || existing?.full_name })) f.error("password", p);
  }
  return f;
}

// ================================================================= auth
router.post("/auth/register", limitAuth, async (req, res) => {
  const data = (await validateIdentity(req.body)).done();
  const user = await U.createUser({ ...data, status: "PENDING", role: "MEMBER" });
  await logAction(user, "user.registered", label.user(user), { req });
  for (const staff of await U.staffUsers()) {
    await notify(staff.id, `New registration from ${user.full_name} (${user.institutional_id})`, "ACCOUNT", "/admin/registrations");
  }
  res.status(201).json({ detail: "Registration submitted. You can log in to check your status; borrowing is enabled after approval." });
});

router.post("/auth/login", limitAuth, async (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const password = String(req.body?.password || "");
  if (!email || !password) {
    const errors = {};
    if (!email) errors.email = ["This field is required."];
    if (!password) errors.password = ["This field is required."];
    throw badRequest(errors);
  }
  const user = await iexact(db("users"), "email", email).first();
  const ok = user && (await checkPassword(password, user.password));
  if (ok && user.status === "REJECTED") throw badRequest({ detail: "Your registration was rejected. " + (user.status_note || "") });
  if (ok && user.status === "DEACTIVATED") throw badRequest({ detail: "Your account has been deactivated. Please contact the library." });
  if (!ok) throw new ApiError(401, { detail: "No active account found with the given credentials" });
  const now = new Date();
  await db("users").where({ id: user.id }).update({ last_login: now });
  const tokens = await issueTokens(user.id);
  res.json({ ...tokens, user: U.serializeUser({ ...user, last_login: now }) });
});

router.post("/auth/refresh", async (req, res) => {
  if (!req.body?.refresh) throw badRequest({ refresh: ["This field is required."] });
  res.json(await refreshTokens(req.body.refresh));
});

router.post("/auth/logout", requireAuth, async (req, res) => {
  await revokeRefresh(req.body?.refresh);
  res.status(204).end();
});

router.post("/auth/password-reset", limitAuth, async (req, res) => {
  const { email } = form(req.body).str("email", { required: true, email: true }).done();
  const user = await iexact(db("users"), "email", email).first();
  if (user && !["REJECTED", "DEACTIVATED"].includes(user.status)) {
    const link = `${config.FRONTEND_URL}/reset-password?uid=${encodeUid(user.id)}&token=${makeResetToken(user)}`;
    await sendMail(user.email, "Reset your library account password",
      `Hello ${user.full_name},\n\nUse this link to set a new password:\n${link}\n\nIf you did not ask for this, ignore this email.`);
  }
  // Same answer whether or not the email exists (no account enumeration).
  res.json({ detail: "If that email is registered, a reset link has been sent." });
});

router.post("/auth/password-reset/confirm", limitAuth, async (req, res) => {
  const f = form(req.body).str("uid", { required: true }).str("token", { required: true }).str("new_password", { required: true });
  const data = f.done();
  const id = decodeUid(data.uid);
  const user = id ? await U.getUser(id) : null;
  if (!user || !checkResetToken(user, data.token)) throw badRequest({ detail: "This reset link is invalid or has expired." });
  const problems = passwordProblems(data.new_password, { email: user.email, fullName: user.full_name });
  if (problems.length) throw badRequest({ new_password: problems });
  await db("users").where({ id: user.id }).update({ password: await hashPassword(data.new_password) });
  await logAction(user, "user.password_reset", label.user(user), { req });
  res.json({ detail: "Password updated. You can now log in." });
});

router.post("/auth/change-password", requireAuth, async (req, res) => {
  const data = form(req.body).str("current_password", { required: true }).str("new_password", { required: true }).done();
  if (!(await checkPassword(data.current_password, req.user.password))) throw badRequest({ current_password: ["Current password is incorrect."] });
  const problems = passwordProblems(data.new_password, { email: req.user.email, fullName: req.user.full_name });
  if (problems.length) throw badRequest({ new_password: problems });
  await db("users").where({ id: req.user.id }).update({ password: await hashPassword(data.new_password) });
  await logAction(req.user, "user.password_changed", label.user(req.user), { req });
  res.json({ detail: "Password changed." });
});

// ================================================================= me
router.get("/me", requireAuth, (req, res) => res.json(U.serializeUser(req.user)));

// FR-USR-01: members may change only phone and department; identity fields are staff-managed.
router.patch("/me", requireAuth, async (req, res) => {
  const f = form(req.body, { partial: true }).str("phone", { max: 30 }).str("department", { max: 120 });
  const data = checkDepartment(f, "department", { keep: req.user.department }).done();
  if (Object.keys(data).length) await db("users").where({ id: req.user.id }).update(data);
  res.json(U.serializeUser(await U.getUser(req.user.id)));
});

// Applicant corrects details after staff asked for a correction (FR-REG-03).
router.post("/me/resubmit", requireAuth, async (req, res) => {
  const user = req.user;
  if (user.status !== "CORRECTION_REQUESTED") throw badRequest({ detail: "Your registration does not need correction." });
  const body = { ...req.body };
  delete body.email;
  const data = (await validateIdentity(body, { partial: true, existing: user, passwordAllowed: false })).done();
  await db("users").where({ id: user.id }).update({ ...data, status: "PENDING" });
  await logAction(user, "user.registration_resubmitted", label.user(user), { req });
  res.json(U.serializeUser(await U.getUser(user.id)));
});

// FR-QR-03: digital library card.
router.get("/me/card", requireApproved, async (req, res) => {
  const user = req.user;
  await U.assignLibraryId(user);
  const token = await U.activeQrToken(user);
  const lib = await loadSettings();
  res.json({
    library_name: lib.library_name,
    institution_name: lib.institution_name,
    full_name: user.full_name,
    library_id: user.library_id,
    institutional_id: user.institutional_id,
    department: user.department,
    member_type: MemberType.label(user.member_type),
    status: UserStatus.label(user.status),
    issued_at: iso(token.created_at),
    photo_url: U.photoUrl(user),
    qr_image: await QRCode.toDataURL(U.qrPayload(token), { errorCorrectionLevel: "M", margin: 2, scale: 8 }),
  });
});

// ---- profile photo (optional) ---------------------------------------------------
// Kept in private storage. Only the user and staff who check members (member
// records or the lending desk) can see it; it is never public.
const PHOTO_MAX_MB = 2;

const canSeePhoto = (viewer, owner) =>
  viewer.id === owner.id || hasCapability(viewer, "users.view") || hasCapability(viewer, "circulation.manage");

/** Store the new photo path (or none) and remove the old file. */
async function setPhoto(user, rel) {
  await db("users").where({ id: user.id }).update({ photo: rel, photo_updated_at: rel ? new Date() : null });
  if (user.photo && user.photo !== rel) deleteFile(user.photo);
  return U.getUser(user.id);
}

router.put("/me/photo", requireAuth, multipart, async (req, res) => {
  const file = fileField(req, "photo");
  if (!file) throw badRequest({ photo: ["Choose a photo to upload."] });
  const ext = await validateUpload(file, config.ALLOWED_IMAGE_EXTENSIONS, PHOTO_MAX_MB);
  const rel = await saveFile("photos", file.buffer, ext);
  const user = await setPhoto(req.user, rel);
  await logAction(req.user, "user.photo_changed", label.user(req.user), { req });
  res.json(U.serializeUser(user));
});

router.delete("/me/photo", requireAuth, async (req, res) => {
  const user = await setPhoto(req.user, null);
  await logAction(req.user, "user.photo_removed", label.user(req.user), { req });
  res.json(U.serializeUser(user));
});

router.get("/users/:id/photo", requireAuth, async (req, res) => {
  const owner = await findUser(req);
  if (!canSeePhoto(req.user, owner)) throw forbidden("You cannot see this photo.");
  if (!owner.photo) throw notFound();
  // The address carries a version, so the browser may keep it for a day.
  await streamFile(res, owner.photo, `photo.${extOf(owner.photo)}`, false, "private, max-age=86400");
});

// Staff remove an unsuitable photo; the member is told why.
router.post("/users/:id/remove-photo", requireCap("users.manage"), async (req, res) => {
  const owner = await findUser(req);
  if (!owner.photo) throw badRequest({ detail: "This member has no profile photo." });
  const reason = String(req.body?.reason || "").trim().slice(0, 200);
  const user = await setPhoto(owner, null);
  await logAction(req.user, "user.photo_removed", label.user(owner), { req, reason });
  await notify(owner.id, `Library staff removed your profile photo${reason ? `: ${reason}` : "."} You can upload a different one.`, "ACCOUNT", "/me/profile");
  res.json(U.serializeUser(user));
});

// FR-AI-09: personalisation data the user controls.
async function loadPreference(userId) {
  let p = await db("user_preferences").where({ user_id: userId }).first();
  if (!p) {
    await db("user_preferences").insert({ user_id: userId, updated_at: new Date() });
    p = await db("user_preferences").where({ user_id: userId }).first();
  }
  return p;
}
const serializePreference = (p) => ({
  preferred_subjects: p.preferred_subjects, interests: p.interests, language: p.language, use_for_ai: Boolean(p.use_for_ai), updated_at: iso(p.updated_at),
});

router.get("/me/preferences", requireAuth, async (req, res) => res.json(serializePreference(await loadPreference(req.user.id))));
const savePreference = async (req, res) => {
  await loadPreference(req.user.id);
  const data = form(req.body, { partial: true })
    .str("preferred_subjects", { max: 300 }).str("interests", { max: 300 }).str("language", { max: 20 }).bool("use_for_ai").done();
  await db("user_preferences").where({ user_id: req.user.id }).update({ ...data, updated_at: new Date() });
  res.json(serializePreference(await loadPreference(req.user.id)));
};
router.put("/me/preferences", requireAuth, savePreference);
router.patch("/me/preferences", requireAuth, savePreference);

// ================================================================= staff: users
const SEARCH_FIELDS = ["full_name", "email", "institutional_id", "library_id", "department"];
const ORDERING = ["date_joined", "full_name", "institutional_id"];

router.get("/users", requireCap("users.view"), async (req, res) => {
  const p = req.query;
  const q = db("users");
  for (const f of ["status", "role", "member_type", "department"]) if (p[f]) q.where(f, p[f]);
  for (const term of String(p.search || "").split(/\s+/).filter(Boolean)) {
    q.where((w) => SEARCH_FIELDS.forEach((f, i) => icontains(w, f, term, i > 0)));
  }
  const ordering = String(p.ordering || "-date_joined");
  const field = ordering.replace(/^-/, "");
  q.orderBy(ORDERING.includes(field) ? field : "date_joined", ordering.startsWith("-") || !ORDERING.includes(field) ? "desc" : "asc").orderBy("id", "desc");
  res.json(await paginate(req, q, async (rows) => rows.map(U.serializeUser)));
});

async function findUser(req) {
  const id = Number(req.params.id);
  const user = Number.isInteger(id) ? await U.getUser(id) : null;
  if (!user) throw notFound();
  return user;
}

router.get("/users/:id", requireCap("users.view"), async (req, res) => res.json(U.serializeUser(await findUser(req))));

// FR-REG-04: staff create accounts (active straight away).
router.post("/users", requireCap("users.manage"), async (req, res) => {
  const f = await validateIdentity(req.body, { passwordRequired: false });
  f.str("role", { choices: Role.values, def: "MEMBER" });
  const data = f.done();
  if (data.role !== "MEMBER" && !hasCapability(req.user, "roles.assign")) throw forbidden("Only a super administrator can create staff accounts.");
  const user = await U.createUser({ ...data, status: "ACTIVE", approved_by_id: req.user.id, approved_at: new Date() });
  await U.assignLibraryId(user);
  await logAction(req.user, "user.created", label.user(user), { req, role: user.role });
  res.status(201).json(U.serializeUser(await U.getUser(user.id)));
});

/** Librarians may manage members only; staff accounts need roles.assign. */
function guardStaffTarget(req, target) {
  if (target.role !== "MEMBER" && !hasCapability(req.user, "roles.assign")) throw forbidden("Only a super administrator can change staff accounts.");
}

const updateUser = async (req, res) => {
  const user = await findUser(req);
  guardStaffTarget(req, user);
  const f = await validateIdentity(req.body, { partial: true, existing: user, passwordRequired: false });
  f.str("role", { choices: Role.values });
  if (f.out.role && f.out.role !== user.role && !hasCapability(req.user, "roles.assign")) f.error("role", "Only a super administrator can assign staff roles.");
  const data = f.done();
  const changes = {};
  for (const [k, v] of Object.entries(data)) if (k !== "password" && String(user[k] ?? "") !== String(v ?? "")) changes[k] = [String(user[k] ?? ""), String(v ?? "")];
  if (data.password) {
    data.password = await hashPassword(data.password);
    changes.password = "changed";
  } else delete data.password;
  if (Object.keys(data).length) await db("users").where({ id: user.id }).update(data);
  await logAction(req.user, "user.updated", label.user(user), { req, changes });
  res.json(U.serializeUser(await U.getUser(user.id)));
};
router.patch("/users/:id", requireCap("users.manage"), updateUser);
router.put("/users/:id", requireCap("users.manage"), updateUser);

/** Shared by approve / reject / request-correction / deactivate / reactivate. */
async function setStatus(req, res, { newStatus, action, message, noteRequired = false, allowedFrom = null, after = null }) {
  const user = await findUser(req);
  guardStaffTarget(req, user);
  if (user.id === req.user.id) throw badRequest({ detail: "You cannot change the status of your own account." });
  if (allowedFrom && !allowedFrom.includes(user.status)) throw badRequest({ detail: `Not allowed while the account is '${UserStatus.label(user.status)}'.` });
  const note = String(req.body?.note || "").trim();
  if (noteRequired && !note) throw badRequest({ note: ["Please give a reason."] });
  const oldStatus = user.status;
  const update = { status: newStatus, status_note: note };
  if (newStatus === "ACTIVE" && !user.approved_at) Object.assign(update, { approved_at: new Date(), approved_by_id: req.user.id });
  await db.transaction(async (trx) => {
    await trx("users").where({ id: user.id }).update(update);
    Object.assign(user, update);
    if (newStatus === "ACTIVE") {
      await U.assignLibraryId(user, trx);
      await U.activeQrToken(user, trx);
    }
    if (after) await after(trx, user);
    await logAction(req.user, action, label.user(user), { req, q: trx, old_status: oldStatus, new_status: newStatus, note });
  });
  const full = message + (note ? ` Note: ${note}` : "");
  await notify(user.id, full, "ACCOUNT", "/me");
  await sendMail(user.email, "Library account update", `Hello ${user.full_name},\n\n${full}`);
  res.json(U.serializeUser(await U.getUser(user.id)));
}

router.post("/users/:id/approve", requireCap("registrations.approve"), (req, res) =>
  setStatus(req, res, { newStatus: "ACTIVE", action: "user.approved", message: "Your library registration has been approved.", allowedFrom: ["PENDING", "CORRECTION_REQUESTED", "REJECTED"] }));

router.post("/users/:id/reject", requireCap("registrations.approve"), (req, res) =>
  setStatus(req, res, { newStatus: "REJECTED", action: "user.rejected", message: "Your library registration was rejected.", noteRequired: true, allowedFrom: ["PENDING", "CORRECTION_REQUESTED"] }));

router.post("/users/:id/request-correction", requireCap("registrations.approve"), (req, res) =>
  setStatus(req, res, { newStatus: "CORRECTION_REQUESTED", action: "user.correction_requested", message: "Please correct your registration details and resubmit.", noteRequired: true, allowedFrom: ["PENDING"] }));

router.post("/users/:id/deactivate", requireCap("users.manage"), (req, res) =>
  setStatus(req, res, {
    newStatus: "DEACTIVATED", action: "user.deactivated", message: "Your library account has been deactivated.", noteRequired: true, allowedFrom: ["ACTIVE"],
    // Old printed cards stop working at once.
    after: (trx, user) => trx("qr_tokens").where({ user_id: user.id }).whereNull("revoked_at").update({ revoked_at: new Date(), revoke_reason: "Account deactivated" }),
  }));

router.post("/users/:id/reactivate", requireCap("users.manage"), (req, res) =>
  setStatus(req, res, { newStatus: "ACTIVE", action: "user.reactivated", message: "Your library account has been reactivated.", allowedFrom: ["DEACTIVATED"] }));

router.post("/users/:id/set-role", requireCap("roles.assign"), async (req, res) => {
  const user = await findUser(req);
  const role = req.body?.role;
  if (!Role.values.includes(role)) throw badRequest({ role: ["Unknown role."] });
  if (user.id === req.user.id) throw badRequest({ detail: "You cannot change your own role." });
  await db("users").where({ id: user.id }).update({ role });
  await logAction(req.user, "user.role_changed", label.user(user), { req, old_role: user.role, new_role: role });
  await notify(user.id, `Your role is now ${Role.label(role)}.`, "ACCOUNT");
  res.json(U.serializeUser(await U.getUser(user.id)));
});

// SRS 7.2: revoke the old QR token (lost/replaced card) and issue a new one.
router.post("/users/:id/reissue-card", requireCap("users.manage"), async (req, res) => {
  const user = await findUser(req);
  if (user.status !== "ACTIVE") throw badRequest({ detail: "Only active members have library cards." });
  await U.assignLibraryId(user);
  const reason = String(req.body?.reason || "Card reissued").trim() || "Card reissued";
  await U.issueQrToken(user.id, reason);
  await logAction(req.user, "card.reissued", label.user(user), { req, reason });
  await notify(user.id, "Your library card was reissued. Old printed cards no longer work.", "ACCOUNT", "/me/card");
  res.json({ detail: "A new card has been issued. The old QR code is now invalid." });
});

module.exports = router;
