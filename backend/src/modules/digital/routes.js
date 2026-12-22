// Digital library: FR-DL-01..08.
// Metadata can be browsed; files are only sent through /digital/:id/file after a permission check.
const express = require("express");
const config = require("../../config");
const { db, insert, icontains, toJson, fromJson } = require("../../db");
const { form } = require("../../lib/validate");
const { badRequest, notFound, forbidden, notAuthenticated } = require("../../lib/errors");
const { requireCap } = require("../../lib/auth");
const { hasCapability, isActive } = require("../../lib/permissions");
const { logAction } = require("../../lib/audit");
const { paginate } = require("../../lib/pagination");
const { multipart, fileField, validateUpload, saveFile, deleteFile, streamFile } = require("../../lib/files");
const { ResourceType, Access, MemberType } = require("../../lib/choices");
const { iso } = require("../../lib/time");
const { categoriesFor } = require("../catalogue/service");

const router = express.Router();
const MANAGE = requireCap("digital.manage");
const isManager = (req) => hasCapability(req.user, "digital.manage");
const entity = (r) => ({ type: "DigitalResource", id: r.id, label: r.title });

/** FR-DL-04: who may open a resource. */
function canAccess(r, user) {
  if (hasCapability(user, "digital.manage")) return true;
  if (!r.is_active) return false;
  if (r.access_level === "PUBLIC") return true;
  if (!isActive(user)) return false;
  if (r.access_level === "INSTITUTION") return true;
  return fromJson(r.allowed_member_types, []).includes(user.member_type);
}

async function serialize(rows, user) {
  const cats = await categoriesFor(rows.map((r) => r.id), "digital_resource_categories", "digital_resource_id");
  return rows.map((r) => {
    const access = canAccess(r, user);
    return {
      id: r.id, title: r.title, authors: r.authors, resource_type: r.resource_type, resource_type_display: ResourceType.label(r.resource_type),
      categories: cats[r.id], publisher: r.publisher, publication_year: r.publication_year, description: r.description || "", keywords: r.keywords,
      has_file: Boolean(r.file_path), original_filename: r.original_filename, file_size: Number(r.file_size), file_type: r.file_type,
      // Never hand out an external link the user may not open (FR-DL-05).
      external_url: access ? r.external_url : "",
      access_level: r.access_level, access_level_display: Access.label(r.access_level),
      allowed_member_types: fromJson(r.allowed_member_types, []), allow_download: Boolean(r.allow_download),
      is_active: Boolean(r.is_active), disabled_reason: r.disabled_reason, uploaded_at: iso(r.uploaded_at), updated_at: iso(r.updated_at),
      view_count: r.view_count, can_access: access,
    };
  });
}
const serializeOne = async (r, user) => (await serialize([r], user))[0];

async function getResource(id) {
  const r = /^\d+$/.test(String(id)) ? await db("digital_resources").where({ id: Number(id) }).first() : null;
  if (!r) throw notFound();
  return r;
}

router.get("/digital", async (req, res) => {
  const p = req.query;
  const q = db("digital_resources").select("digital_resources.*");
  if (!isManager(req)) q.where("is_active", true);
  else if (["0", "false"].includes(p.active)) q.where("is_active", false);
  for (const t of String(p.q || "").trim().split(/\s+/).filter(Boolean)) {
    q.where((w) => { icontains(w, "title", t); icontains(w, "authors", t, true); icontains(w, "keywords", t, true); icontains(w, "description", t, true); });
  }
  if (p.title) icontains(q, "title", p.title);
  if (p.author) icontains(q, "authors", p.author);
  if (p.type) q.where("resource_type", p.type);
  if (p.access) q.where("access_level", p.access);
  if (/^\d+$/.test(String(p.category || ""))) {
    q.whereExists(function () {
      this.select(1).from("digital_resource_categories as d").whereRaw("d.digital_resource_id = digital_resources.id").where("d.category_id", Number(p.category));
    });
  }
  q.orderBy("uploaded_at", "desc").orderBy("id", "desc");
  res.json(await paginate(req, q, (rows) => serialize(rows, req.user)));
});

router.get("/digital/:id", async (req, res) => {
  const r = await getResource(req.params.id);
  if (!r.is_active && !isManager(req)) throw notFound();
  res.json(await serializeOne(r, req.user));
});

/** Validate metadata + optional file (multipart form or JSON). */
async function validateResource(req, existing = null) {
  const body = req.body || {};
  const f = form(body, { partial: Boolean(existing) })
    .str("title", { required: true, max: 300 })
    .str("authors", { required: true, max: 300 })
    .str("resource_type", { choices: ResourceType.values, def: "EBOOK" })
    .str("publisher", { max: 200 })
    .int("publication_year", { min: 0, max: 32767 })
    .str("description")
    .str("keywords", { max: 500 })
    .str("external_url", { max: 500, url: true })
    .str("access_level", { choices: Access.values, def: "INSTITUTION" })
    .bool("allow_download", { def: true });

  if (f.has("allowed_member_types")) {
    let v = body.allowed_member_types;
    if (typeof v === "string") {
      try { v = v.trim() ? JSON.parse(v) : []; } catch { v = v.split(",").map((s) => s.trim()).filter(Boolean); }
    }
    if (!Array.isArray(v) || v.some((x) => !MemberType.values.includes(x))) f.error("allowed_member_types", "Choose valid member types.");
    else f.out.allowed_member_types = v;
  }
  if (f.has("category_ids")) {
    const ids = [].concat(body.category_ids || []).filter((x) => x !== "").map(Number);
    const found = ids.length ? await db("categories").whereIn("id", ids).pluck("id") : [];
    if (ids.some((x) => !found.includes(x))) f.error("category_ids", "Invalid category.");
    else f.out.category_ids = ids;
  }

  const file = fileField(req, "file");
  if (file) {
    try {
      f.out._file = { ext: await validateUpload(file, config.ALLOWED_DOCUMENT_EXTENSIONS), file };
    } catch (e) {
      f.errors.file = e.body.file;
    }
  }
  const hasFile = f.out._file || existing?.file_path;
  const url = f.out.external_url ?? existing?.external_url ?? "";
  if (!hasFile && !url && !f.errors.file) f.error("file", "Upload a file or give an external link.");
  const access = f.out.access_level ?? existing?.access_level;
  const allowed = f.out.allowed_member_types ?? fromJson(existing?.allowed_member_types, []);
  if (access === "RESTRICTED" && !allowed.length) f.error("allowed_member_types", "Choose who may open a restricted resource.");
  return f.done();
}

async function rowFrom(data) {
  const { category_ids, _file, allowed_member_types, ...row } = data;
  if (allowed_member_types !== undefined) row.allowed_member_types = toJson(allowed_member_types);
  if (_file) {
    row.file_path = await saveFile("digital", _file.file.buffer, _file.ext);
    row.original_filename = _file.file.originalname.slice(0, 255);
    row.file_size = _file.file.size;
    row.file_type = _file.ext;
  }
  return row;
}

async function setCategories(id, ids, q = db) {
  await q("digital_resource_categories").where({ digital_resource_id: id }).del();
  if (ids.length) await q("digital_resource_categories").insert([...new Set(ids)].map((c) => ({ digital_resource_id: id, category_id: c })));
}

router.post("/digital", MANAGE, multipart, async (req, res) => {
  const data = await validateResource(req);
  const now = new Date();
  const row = await rowFrom(data);
  const id = await insert(db, "digital_resources", {
    allowed_member_types: toJson([]), description: "", ...row, uploaded_by_id: req.user.id, uploaded_at: now, updated_at: now,
  });
  await setCategories(id, data.category_ids || []);
  const r = await getResource(id);
  await logAction(req.user, "digital.created", entity(r), { req, access: r.access_level });
  res.status(201).json(await serializeOne(r, req.user));
});

const update = async (req, res) => {
  const existing = await getResource(req.params.id);
  const data = await validateResource(req, existing);
  const row = await rowFrom(data);
  await db("digital_resources").where({ id: existing.id }).update({ ...row, updated_at: new Date() });
  if (row.file_path && existing.file_path) deleteFile(existing.file_path);
  if (data.category_ids) await setCategories(existing.id, data.category_ids);
  const r = await getResource(existing.id);
  await logAction(req.user, "digital.updated", entity(r), { req, fields: Object.keys(data).filter((k) => k !== "_file").concat(data._file ? ["file"] : []).sort() });
  res.json(await serializeOne(r, req.user));
};
router.patch("/digital/:id", MANAGE, multipart, update);
router.put("/digital/:id", MANAGE, multipart, update);

// FR-DL-07: remove access but keep the metadata and history.
router.post("/digital/:id/disable", MANAGE, async (req, res) => {
  const r = await getResource(req.params.id);
  const reason = String(req.body?.reason || "").trim().slice(0, 300);
  await db("digital_resources").where({ id: r.id }).update({ is_active: false, disabled_reason: reason, updated_at: new Date() });
  await logAction(req.user, "digital.disabled", entity(r), { req, reason });
  res.json(await serializeOne(await getResource(r.id), req.user));
});

router.post("/digital/:id/enable", MANAGE, async (req, res) => {
  const r = await getResource(req.params.id);
  await db("digital_resources").where({ id: r.id }).update({ is_active: true, disabled_reason: "", updated_at: new Date() });
  await logAction(req.user, "digital.enabled", entity(r), { req });
  res.json(await serializeOne(await getResource(r.id), req.user));
});

// FR-DL-06: the only way to get a stored file.
router.get("/digital/:id/file", async (req, res) => {
  const r = await getResource(req.params.id);
  if (!canAccess(r, req.user)) {
    if (!req.user) throw notAuthenticated("Please log in to open this resource.");
    throw forbidden("You do not have access to this resource.");
  }
  if (!r.file_path) throw notFound("This resource is an external link, not a stored file.");
  const download = ["1", "true"].includes(req.query.download);
  if (download && !r.allow_download && !isManager(req)) throw forbidden("This resource can be viewed but not downloaded.");
  await db("digital_resources").where({ id: r.id }).increment("view_count", 1);
  await streamFile(res, r.file_path, r.original_filename || `resource-${r.id}.${r.file_type}`, download);
});

module.exports = router;
