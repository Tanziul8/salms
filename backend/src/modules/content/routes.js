// Publications repository (FR-PUB-01..07) and blog (FR-BLOG-01..06), both moderated.
const express = require("express");
const config = require("../../config");
const { db, insert, icontains, iexact } = require("../../db");
const { form } = require("../../lib/validate");
const { badRequest, notFound, forbidden, notAuthenticated } = require("../../lib/errors");
const { requireApproved } = require("../../lib/auth");
const { hasCapability, isActive } = require("../../lib/permissions");
const { logAction, notify } = require("../../lib/audit");
const { paginate } = require("../../lib/pagination");
const { multipart, fileField, validateUpload, saveFile, deleteFile, streamFile, extOf } = require("../../lib/files");
const { loadSettings } = require("../../lib/settings");
const { PubStatus, PubKind, PubVisibility, BlogStatus, BlogCategory } = require("../../lib/choices");
const { iso, localDate } = require("../../lib/time");
const { staffUsers } = require("../accounts/users");
const { checkDepartment } = require("../../lib/departments");

const router = express.Router();
const isModerator = (user) => hasCapability(user, "content.moderate");

async function notifyModerators(message, link, type) {
  for (const u of await staffUsers()) await notify(u.id, message, type, link);
}

// =========================================================================== publications
const PUB_EDITABLE = ["DRAFT", "REVISION_REQUESTED"];
const pubEntity = (p) => ({ type: "Publication", id: p.id, label: p.record_id || `Draft #${p.id}: ${p.title}` });

const pubQuery = () => db("publications")
  .join("users as s", "s.id", "publications.submitter_id")
  .leftJoin("users as r", "r.id", "publications.reviewer_id")
  .select("publications.*", "s.full_name as submitter_name", "r.full_name as reviewer_name");

function publicationVisible(user, p) {
  if (isModerator(user) || (user && p.submitter_id === user.id)) return true;
  if (p.status !== "PUBLISHED") return false; // FR-PUB-05
  return p.visibility === "PUBLIC" || isActive(user);
}

async function serializePubs(rows, user) {
  const ids = rows.filter((p) => user && (p.submitter_id === user.id || isModerator(user))).map((p) => p.id);
  const comments = ids.length
    ? await db("review_comments").join("users as a", "a.id", "review_comments.author_id").whereIn("publication_id", ids)
      .select("review_comments.*", "a.full_name as author_name").orderBy("review_comments.created_at").orderBy("review_comments.id")
    : [];
  return rows.map((p) => ({
    id: p.id, record_id: p.record_id, title: p.title, authors: p.authors, abstract: p.abstract, keywords: p.keywords,
    kind: p.kind, kind_display: PubKind.label(p.kind), department: p.department, has_file: Boolean(p.file_path),
    original_filename: p.original_filename, external_link: p.external_link, doi: p.doi, visibility: p.visibility,
    status: p.status, status_display: PubStatus.label(p.status), rights_confirmed: Boolean(p.rights_confirmed),
    rights_confirmed_at: iso(p.rights_confirmed_at), submitter_name: p.submitter_name, reviewer_name: p.reviewer_name || null,
    created_at: iso(p.created_at), updated_at: iso(p.updated_at), submitted_at: iso(p.submitted_at), decided_at: iso(p.decided_at),
    published_at: iso(p.published_at),
    // Review comments are for the submitter and reviewers only.
    comments: comments.filter((c) => c.publication_id === p.id).map((c) => ({ id: c.id, author_name: c.author_name, message: c.message, decision: c.decision, created_at: iso(c.created_at) })),
    is_owner: Boolean(user && p.submitter_id === user.id),
  }));
}
const serializePub = async (p, user) => (await serializePubs([p], user))[0];

/** By number or by record ID like "PUB-2026-0001"; hidden ones look like "not found". */
async function getPublication(req) {
  const key = String(req.params.id);
  const q = pubQuery().where((w) => { iexact(w, "publications.record_id", key); if (/^\d+$/.test(key)) w.orWhere("publications.id", Number(key)); });
  const p = await q.first();
  if (!p || !publicationVisible(req.user, p)) throw notFound();
  return p;
}

router.get("/publications", async (req, res) => {
  const p = req.query;
  const user = req.user;
  const q = pubQuery();
  if (p.mine) {
    if (user) q.where("publications.submitter_id", user.id);
    else q.whereRaw("1 = 0");
  } else if (p.review && isModerator(user)) {
    q.whereNot("publications.status", "DRAFT");
  } else {
    q.where("publications.status", "PUBLISHED");
    if (!isActive(user)) q.where("publications.visibility", "PUBLIC");
  }
  if (p.status) q.where("publications.status", p.status);
  if (p.kind) q.where("publications.kind", p.kind);
  for (const t of String(p.q || "").trim().split(/\s+/).filter(Boolean)) {
    q.where((w) => {
      icontains(w, "publications.title", t); icontains(w, "publications.authors", t, true); icontains(w, "publications.keywords", t, true);
      icontains(w, "publications.abstract", t, true); iexact(w, "publications.record_id", t, true);
    });
  }
  const col = p.mine || p.review ? "publications.updated_at" : "publications.published_at";
  q.orderBy(col, "desc").orderBy("publications.id", "desc");
  res.json(await paginate(req, q, (rows) => serializePubs(rows, user)));
});

router.get("/publications/:id", async (req, res) => res.json(await serializePub(await getPublication(req), req.user)));

async function validatePublication(req, existing = null) {
  const f = form(req.body || {}, { partial: Boolean(existing) })
    .str("title", { required: true, max: 300 })
    .str("authors", { required: true, max: 500 })
    .str("abstract", { required: true })
    .str("keywords", { required: true, max: 300 })
    .str("kind", { choices: PubKind.values, def: "PAPER" })
    .str("department", { max: 120 })
    .str("external_link", { max: 500, url: true })
    .str("doi", { max: 100 })
    .str("visibility", { choices: PubVisibility.values, def: "PUBLIC" });
  checkDepartment(f, "department", { keep: existing?.department });
  const file = fileField(req, "file");
  if (file) {
    try { f.out._file = { ext: await validateUpload(file, ["pdf", "docx"]), file }; } catch (e) { f.errors.file = e.body.file; }
  }
  const data = f.done();
  const { _file, ...row } = data;
  if (_file) {
    row.file_path = await saveFile("publications", _file.file.buffer, _file.ext);
    row.original_filename = _file.file.originalname.slice(0, 255);
  }
  return row;
}

router.post("/publications", requireApproved, multipart, async (req, res) => {
  const row = await validatePublication(req);
  const now = new Date();
  const id = await insert(db, "publications", { ...row, submitter_id: req.user.id, status: "DRAFT", created_at: now, updated_at: now });
  const p = await pubQuery().where("publications.id", id).first();
  await logAction(req.user, "publication.created", pubEntity(p), { req });
  res.status(201).json(await serializePub(p, req.user));
});

async function ownedEditable(req) {
  const p = await getPublication(req);
  if (p.submitter_id !== req.user.id) throw forbidden("Only the submitter can edit this submission.");
  if (!PUB_EDITABLE.includes(p.status)) throw badRequest({ detail: `A submission that is '${PubStatus.label(p.status)}' cannot be edited.` });
  return p;
}

const updatePublication = async (req, res) => {
  const p = await ownedEditable(req);
  const row = await validatePublication(req, p);
  await db("publications").where({ id: p.id }).update({ ...row, updated_at: new Date() });
  if (row.file_path && p.file_path) deleteFile(p.file_path);
  await logAction(req.user, "publication.updated", pubEntity(p), { req });
  res.json(await serializePub(await pubQuery().where("publications.id", p.id).first(), req.user));
};
router.patch("/publications/:id", requireApproved, multipart, updatePublication);
router.put("/publications/:id", requireApproved, multipart, updatePublication);

router.delete("/publications/:id", requireApproved, async (req, res) => {
  const p = await ownedEditable(req);
  if (p.status !== "DRAFT") throw badRequest({ detail: "Only drafts can be deleted." });
  await logAction(req.user, "publication.draft_deleted", pubEntity(p), { req });
  await db("publications").where({ id: p.id }).del();
  deleteFile(p.file_path);
  res.status(204).end();
});

router.post("/publications/:id/submit", requireApproved, async (req, res) => {
  const p = await ownedEditable(req);
  if (req.body?.rights_confirmed !== true) { // FR-PUB-07
    throw badRequest({ rights_confirmed: ["You must confirm you have the right to submit this work and that it follows institutional policy."] });
  }
  if (!p.file_path && !p.external_link && !p.doi) throw badRequest({ detail: "Attach the document or give a DOI/external link before submitting." });
  const now = new Date();
  await db("publications").where({ id: p.id }).update({ rights_confirmed: true, rights_confirmed_at: now, status: "SUBMITTED", submitted_at: now, updated_at: now });
  await logAction(req.user, "publication.submitted", pubEntity(p), { req });
  await notifyModerators(`New publication submission: ${p.title}`, `/admin/publications/${p.id}`, "PUBLICATION");
  res.json(await serializePub(await pubQuery().where("publications.id", p.id).first(), req.user));
});

/** Review workflow step. Nobody may review their own submission. */
function moderatePub(allowedFrom, newStatus, action, messageRequired = false) {
  return async (req, res) => {
    if (!isModerator(req.user)) throw forbidden();
    const p = await getPublication(req);
    if (p.submitter_id === req.user.id) throw forbidden("You cannot review your own submission.");
    if (!allowedFrom.includes(p.status)) throw badRequest({ detail: `Not allowed while the submission is '${PubStatus.label(p.status)}'.` });
    const message = String(req.body?.message || "").trim();
    if (messageRequired && !message) throw badRequest({ message: ["Please write feedback for the submitter."] });
    const now = new Date();
    const update = { status: newStatus, reviewer_id: req.user.id, updated_at: now };
    if (["APPROVED", "REJECTED", "REVISION_REQUESTED"].includes(newStatus)) update.decided_at = now;
    if (newStatus === "PUBLISHED") {
      update.published_at = now;
      if (!p.record_id) update.record_id = `PUB-${localDate().slice(0, 4)}-${String(p.id).padStart(4, "0")}`; // FR-PUB-06
    }
    await db.transaction(async (trx) => {
      await trx("publications").where({ id: p.id }).update(update);
      if (message || newStatus !== "UNDER_REVIEW") {
        await trx("review_comments").insert({ publication_id: p.id, author_id: req.user.id, message: message || PubStatus.label(newStatus), decision: newStatus, created_at: now });
      }
      await logAction(req.user, action, pubEntity({ ...p, ...update }), { req, q: trx, new_status: newStatus, message });
    });
    await notify(p.submitter_id, `Your submission '${p.title}' is now: ${PubStatus.label(newStatus)}.`, "PUBLICATION", `/me/publications/${p.id}`);
    res.json(await serializePub(await pubQuery().where("publications.id", p.id).first(), req.user));
  };
}

router.post("/publications/:id/start-review", requireApproved, moderatePub(["SUBMITTED"], "UNDER_REVIEW", "publication.review_started"));
router.post("/publications/:id/request-revision", requireApproved, moderatePub(["SUBMITTED", "UNDER_REVIEW"], "REVISION_REQUESTED", "publication.revision_requested", true));
router.post("/publications/:id/approve", requireApproved, moderatePub(["SUBMITTED", "UNDER_REVIEW"], "APPROVED", "publication.approved"));
router.post("/publications/:id/reject", requireApproved, moderatePub(["SUBMITTED", "UNDER_REVIEW"], "REJECTED", "publication.rejected", true));
router.post("/publications/:id/publish", requireApproved, moderatePub(["APPROVED"], "PUBLISHED", "publication.published"));
router.post("/publications/:id/unpublish", requireApproved, moderatePub(["PUBLISHED"], "APPROVED", "publication.unpublished", true));

router.post("/publications/:id/comment", requireApproved, async (req, res) => {
  const p = await getPublication(req);
  if (p.submitter_id !== req.user.id && !isModerator(req.user)) throw forbidden();
  const message = String(req.body?.message || "").trim();
  if (!message) throw badRequest({ message: ["Comment cannot be empty."] });
  await db("review_comments").insert({ publication_id: p.id, author_id: req.user.id, message, decision: "", created_at: new Date() });
  if (req.user.id !== p.submitter_id) await notify(p.submitter_id, `New reviewer comment on '${p.title}'.`, "PUBLICATION", `/me/publications/${p.id}`);
  res.json(await serializePub(p, req.user));
});

router.get("/publications/:id/file", async (req, res) => {
  const p = await getPublication(req);
  if (!p.file_path) throw notFound("No file attached.");
  await streamFile(res, p.file_path, p.original_filename || `${p.record_id || p.id}.pdf`, req.query.download === "1");
});

// FR-PUB-06: citation in APA and BibTeX.
router.get("/publications/:id/citation", async (req, res) => {
  const p = await getPublication(req);
  if (p.status !== "PUBLISHED") throw badRequest({ detail: "Citations are available after publication." });
  const lib = await loadSettings();
  const year = localDate(p.published_at).slice(0, 4);
  const url = `${config.FRONTEND_URL}/publications/${p.record_id}`;
  const authors = p.authors.split(",").map((a) => a.trim()).filter(Boolean);
  const repo = `${lib.institution_name} Institutional Repository`;
  const apa = `${authors.join(", ")} (${year}). ${p.title}. ${repo}. ${p.doi ? "https://doi.org/" + p.doi : url}`;
  const key = (authors.length ? authors[0].split(/\s+/).pop() : "anon").toLowerCase() + year;
  const bibtex = `@misc{${key},\n  title = {${p.title}},\n  author = {${authors.join(" and ")}},\n  year = {${year}},\n`
    + `  howpublished = {${repo}},\n  note = {${p.record_id}},\n  url = {${url}}` + (p.doi ? `,\n  doi = {${p.doi}}` : "") + "\n}";
  res.json({ record_id: p.record_id, url, apa, bibtex });
});

// =========================================================================== blog
const blogEntity = (p) => ({ type: "BlogPost", id: p.id, label: p.title });
const blogQuery = () => db("blog_posts").join("users as a", "a.id", "blog_posts.author_id")
  .select("blog_posts.*", "a.full_name as author_name", "a.department as author_department");

const postVisible = (user, p) => p.status === "PUBLISHED" || isModerator(user) || Boolean(user && p.author_id === user.id);
const tagList = (tags) => String(tags || "").split(",").map((t) => t.trim()).filter(Boolean);

async function serializePosts(rows, user) {
  const ids = rows.map((p) => p.id);
  const counts = ids.length
    ? await db("blog_comments").whereIn("post_id", ids).where("is_hidden", false).groupBy("post_id").select("post_id").count({ n: "*" })
    : [];
  const countOf = Object.fromEntries(counts.map((c) => [c.post_id, Number(c.n)]));
  return rows.map((p) => ({
    id: p.id, slug: p.slug, title: p.title, summary: p.summary, body: p.body, category: p.category, category_display: BlogCategory.label(p.category),
    tags: p.tags, tag_list: tagList(p.tags), has_cover: Boolean(p.cover_path), status: p.status, status_display: BlogStatus.label(p.status),
    moderation_note: p.moderation_note || "", author_name: p.author_name, author_department: p.author_department,
    comments_enabled: Boolean(p.comments_enabled), comment_count: countOf[p.id] || 0, created_at: iso(p.created_at), updated_at: iso(p.updated_at),
    submitted_at: iso(p.submitted_at), published_at: iso(p.published_at), is_owner: Boolean(user && p.author_id === user.id),
  }));
}
const serializePost = async (p, user) => (await serializePosts([p], user))[0];
const reloadPost = (id) => blogQuery().where("blog_posts.id", id).first();

/** By slug or number; hidden posts look like "not found". */
async function getPost(req) {
  const key = String(req.params.id);
  const p = await blogQuery().where((w) => { w.where("blog_posts.slug", key); if (/^\d+$/.test(key)) w.orWhere("blog_posts.id", Number(key)); }).first();
  if (!p || !postVisible(req.user, p)) throw notFound();
  return p;
}

function slugify(text) {
  return String(text).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\w\s-]/g, "").trim().replace(/[-\s]+/g, "-").slice(0, 200);
}
async function uniqueSlug(title) {
  const base = slugify(title) || "post";
  let slug = base, n = 2;
  while (await db("blog_posts").where({ slug }).first()) slug = `${base}-${n++}`;
  return slug;
}

router.get("/blog", async (req, res) => {
  const p = req.query;
  const user = req.user;
  const q = blogQuery();
  if (p.mine) {
    if (user) q.where("blog_posts.author_id", user.id);
    else q.whereRaw("1 = 0");
  } else if (p.moderation && isModerator(user)) q.whereNot("blog_posts.status", "DRAFT");
  else q.where("blog_posts.status", "PUBLISHED");
  if (p.status) q.where("blog_posts.status", p.status);
  if (p.category) q.where("blog_posts.category", p.category);
  if (p.tag) icontains(q, "blog_posts.tags", p.tag);
  for (const t of String(p.q || "").trim().split(/\s+/).filter(Boolean)) {
    q.where((w) => { icontains(w, "blog_posts.title", t); icontains(w, "blog_posts.body", t, true); icontains(w, "blog_posts.tags", t, true); icontains(w, "a.full_name", t, true); });
  }
  // Newest published first; drafts (no publish date) by last change.
  q.orderByRaw("CASE WHEN blog_posts.published_at IS NULL THEN 1 ELSE 0 END").orderBy("blog_posts.published_at", "desc").orderBy("blog_posts.updated_at", "desc");
  res.json(await paginate(req, q, (rows) => serializePosts(rows, user)));
});

router.get("/blog/:id", async (req, res) => res.json(await serializePost(await getPost(req), req.user)));

async function validatePost(req, existing = null) {
  const f = form(req.body || {}, { partial: Boolean(existing) })
    .str("title", { required: true, max: 200 })
    .str("summary", { max: 300 })
    .str("body", { required: true })
    .str("category", { choices: BlogCategory.values, def: "EDUCATIONAL" })
    .str("tags", { max: 200 })
    .bool("comments_enabled", { def: true });
  const cover = fileField(req, "cover_image");
  if (cover) {
    try { f.out._cover = { ext: await validateUpload(cover, config.ALLOWED_IMAGE_EXTENSIONS, 5), file: cover }; } catch (e) { f.errors.cover_image = e.body.cover_image || e.body.file; }
  }
  return f.done();
}

router.post("/blog", requireApproved, multipart, async (req, res) => {
  const { _cover, ...data } = await validatePost(req);
  const now = new Date();
  const id = await insert(db, "blog_posts", {
    ...data, slug: await uniqueSlug(data.title), author_id: req.user.id, status: "DRAFT", moderation_note: "",
    cover_path: _cover ? await saveFile("blog", _cover.file.buffer, _cover.ext) : "", created_at: now, updated_at: now,
  });
  const post = await reloadPost(id);
  await logAction(req.user, "blog.created", blogEntity(post), { req });
  res.status(201).json(await serializePost(post, req.user));
});

const updatePost = async (req, res) => {
  const post = await getPost(req);
  const isOwner = post.author_id === req.user.id;
  if (!isOwner && !isModerator(req.user)) throw forbidden("Only moderators can edit another user's post."); // FR-BLOG-04
  if (isOwner && !isModerator(req.user) && !["DRAFT", "REJECTED"].includes(post.status)) {
    throw badRequest({ detail: "You can edit a post only while it is a draft or after it was rejected." });
  }
  const { _cover, ...data } = await validatePost(req, post);
  const update = { ...data, updated_at: new Date() };
  if (_cover) update.cover_path = await saveFile("blog", _cover.file.buffer, _cover.ext);
  else if (req.body?.cover_image === "") update.cover_path = "";
  if (isOwner && post.status === "REJECTED") update.status = "DRAFT";
  await db("blog_posts").where({ id: post.id }).update(update);
  if (update.cover_path !== undefined && post.cover_path) deleteFile(post.cover_path);
  await logAction(req.user, isOwner ? "blog.updated" : "blog.moderator_edited", blogEntity(post), { req });
  res.json(await serializePost(await reloadPost(post.id), req.user));
};
router.patch("/blog/:id", requireApproved, multipart, updatePost);
router.put("/blog/:id", requireApproved, multipart, updatePost);

router.delete("/blog/:id", requireApproved, async (req, res) => {
  const post = await getPost(req);
  if (post.author_id !== req.user.id || post.status !== "DRAFT") throw forbidden("Only your own drafts can be deleted. Ask a moderator to archive published posts.");
  await logAction(req.user, "blog.draft_deleted", blogEntity(post), { req });
  await db("blog_posts").where({ id: post.id }).del();
  deleteFile(post.cover_path);
  res.status(204).end();
});

router.post("/blog/:id/submit", requireApproved, async (req, res) => {
  const post = await getPost(req);
  if (post.author_id !== req.user.id) throw forbidden();
  if (!["DRAFT", "REJECTED"].includes(post.status)) throw badRequest({ detail: "This post has already been submitted." });
  await db("blog_posts").where({ id: post.id }).update({ status: "SUBMITTED", submitted_at: new Date() });
  await logAction(req.user, "blog.submitted", blogEntity(post), { req });
  await notifyModerators(`Blog post awaiting moderation: ${post.title}`, "/admin/blog", "PUBLICATION");
  res.json(await serializePost(await reloadPost(post.id), req.user));
});

function moderatePost(allowedFrom, newStatus, action, noteRequired = false) {
  return async (req, res) => {
    if (!isModerator(req.user)) throw forbidden();
    const post = await getPost(req);
    if (!allowedFrom.includes(post.status)) throw badRequest({ detail: `Not allowed while the post is '${BlogStatus.label(post.status)}'.` });
    const note = String(req.body?.note || "").trim();
    if (noteRequired && !note) throw badRequest({ note: ["Please give a reason."] });
    const update = { status: newStatus, moderation_note: note, moderated_by_id: req.user.id, updated_at: new Date() };
    if (newStatus === "PUBLISHED" && !post.published_at) update.published_at = new Date();
    await db("blog_posts").where({ id: post.id }).update(update);
    await logAction(req.user, action, blogEntity(post), { req, note });
    await notify(post.author_id, `Your blog post '${post.title}' is now ${BlogStatus.label(newStatus).toLowerCase()}.` + (note ? ` Note: ${note}` : ""), "BLOG", "/me/posts");
    res.json(await serializePost(await reloadPost(post.id), req.user));
  };
}
router.post("/blog/:id/publish", requireApproved, moderatePost(["SUBMITTED", "ARCHIVED"], "PUBLISHED", "blog.published"));
router.post("/blog/:id/reject", requireApproved, moderatePost(["SUBMITTED"], "REJECTED", "blog.rejected", true));
router.post("/blog/:id/archive", requireApproved, moderatePost(["PUBLISHED", "SUBMITTED"], "ARCHIVED", "blog.archived"));

router.get("/blog/:id/cover", async (req, res) => {
  const post = await getPost(req);
  if (!post.cover_path) throw notFound();
  await streamFile(res, post.cover_path, `cover-${post.id}.${extOf(post.cover_path)}`, false, post.status === "PUBLISHED" ? "public, max-age=3600" : "private, no-store");
});

const serializeComment = (c) => ({ id: c.id, author_name: c.author_name, body: c.body, is_hidden: Boolean(c.is_hidden), created_at: iso(c.created_at) });
const commentsQuery = () => db("blog_comments").join("users as a", "a.id", "blog_comments.author_id").select("blog_comments.*", "a.full_name as author_name");

router.get("/blog/:id/comments", async (req, res) => {
  const post = await getPost(req);
  const q = commentsQuery().where("blog_comments.post_id", post.id).orderBy("blog_comments.created_at").orderBy("blog_comments.id");
  if (!isModerator(req.user)) q.where("blog_comments.is_hidden", false);
  res.json((await q).map(serializeComment));
});

router.post("/blog/:id/comments", async (req, res) => {
  const post = await getPost(req);
  if (!req.user) throw notAuthenticated();
  if (!isActive(req.user)) throw forbidden("Log in with an approved account to comment.");
  const settings = await loadSettings();
  if (post.status !== "PUBLISHED" || !post.comments_enabled || !settings.blog_comments_enabled) throw badRequest({ detail: "Comments are disabled for this post." });
  const { body } = form(req.body).str("body", { required: true, max: 2000 }).done();
  const id = await insert(db, "blog_comments", { post_id: post.id, author_id: req.user.id, body, is_hidden: false, created_at: new Date() });
  res.status(201).json(serializeComment(await commentsQuery().where("blog_comments.id", id).first()));
});

router.post("/blog/:id/comments/:commentId/hide", requireApproved, async (req, res) => {
  if (!isModerator(req.user)) throw forbidden();
  const post = await getPost(req);
  const c = await commentsQuery().where({ "blog_comments.id": Number(req.params.commentId) || 0, "blog_comments.post_id": post.id }).first();
  if (!c) throw notFound();
  const hidden = !c.is_hidden;
  await db("blog_comments").where({ id: c.id }).update({ is_hidden: hidden });
  await logAction(req.user, hidden ? "blog.comment_hidden" : "blog.comment_shown", { type: "BlogComment", id: c.id, label: `Comment #${c.id} on ${post.title}` }, { req });
  res.json(serializeComment({ ...c, is_hidden: hidden }));
});

module.exports = router;
