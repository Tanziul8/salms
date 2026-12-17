// Catalogue: categories, book titles, physical copies. FR-BK-01..10.
// Guests may browse; changes need the "catalogue.manage" capability.
const express = require("express");
const { db, iexact, icontains, insert } = require("../../db");
const { form } = require("../../lib/validate");
const { badRequest, notFound, conflict } = require("../../lib/errors");
const { requireCap } = require("../../lib/auth");
const { hasCapability } = require("../../lib/permissions");
const { logAction, label } = require("../../lib/audit");
const { paginate } = require("../../lib/pagination");
const { multipart, fileField } = require("../../lib/files");
const { CopyStatus } = require("../../lib/choices");
const S = require("./service");

const router = express.Router();
const isManager = (req) => hasCapability(req.user, "catalogue.manage");
const MANAGE = requireCap("catalogue.manage");

// ================================================================= categories (FR-BK-06)
router.get("/categories", async (req, res) => {
  const q = S.categoriesQuery().orderBy("name");
  if (!(isManager(req) && req.query.all)) q.where("is_active", true);
  if (req.query.search) icontains(q, "name", req.query.search);
  res.json((await q).map(S.serializeCategory));
});

async function getCategory(id) {
  const c = /^\d+$/.test(String(id)) ? await S.categoriesQuery().where("categories.id", Number(id)).first() : null;
  if (!c) throw notFound();
  return c;
}

router.get("/categories/:id", async (req, res) => {
  const c = await getCategory(req.params.id);
  if (!c.is_active && !isManager(req)) throw notFound();
  res.json(S.serializeCategory(c));
});

async function validateCategory(body, existing = null) {
  const f = form(body, { partial: Boolean(existing) }).str("name", { required: true, max: 100 }).str("description").bool("is_active", { def: true });
  if (f.out.name) {
    const dup = iexact(db("categories"), "name", f.out.name);
    if (existing) dup.whereNot("id", existing.id);
    if (await dup.first()) f.error("name", "A category with this name already exists.");
  }
  return f.done();
}

router.post("/categories", MANAGE, async (req, res) => {
  const data = await validateCategory(req.body);
  const id = await insert(db, "categories", { description: "", ...data, created_at: new Date() });
  const c = await getCategory(id);
  await logAction(req.user, "category.created", label.category(c), { req });
  res.status(201).json(S.serializeCategory(c));
});

const updateCategory = async (req, res) => {
  const existing = await getCategory(req.params.id);
  const data = await validateCategory(req.body, existing);
  if (Object.keys(data).length) await db("categories").where({ id: existing.id }).update(data);
  const c = await getCategory(existing.id);
  await logAction(req.user, "category.updated", label.category(c), { req, data: req.body });
  res.json(S.serializeCategory(c));
};
router.patch("/categories/:id", MANAGE, updateCategory);
router.put("/categories/:id", MANAGE, updateCategory);

// ================================================================= books
router.get("/books", async (req, res) => {
  const p = req.query;
  const q = S.booksQuery();
  const showArchived = isManager(req) && ["1", "true", "all"].includes(p.archived);
  if (!showArchived) q.where("book_titles.is_archived", false);
  else if (p.archived !== "all") q.where("book_titles.is_archived", true);
  S.searchBooks(q, p);
  const sorts = { title: ["title", "asc"], "-title": ["title", "desc"], "-created_at": ["created_at", "desc"], publication_year: ["publication_year", "asc"], "-publication_year": ["publication_year", "desc"], "-available_copies": ["available_copies", "desc"] };
  const [col, dir] = sorts[p.sort] || sorts.title;
  q.orderBy(col, dir).orderBy("book_titles.id", "asc");
  res.json(await paginate(req, q, S.serializeBookRows));
});

router.get("/books/check-duplicates", MANAGE, async (req, res) => {
  const p = req.query;
  const dups = await S.findDuplicates({ isbn: p.isbn, title: p.title, authors: p.authors, edition: p.edition, excludeId: p.exclude ? Number(p.exclude) : null });
  res.json(dups.map(([b, reason]) => ({ id: b.id, book_id: b.book_id, title: b.title, authors: b.authors, edition: b.edition, reason })));
});

router.get("/books/csv-template", MANAGE, (req, res) => {
  res.set({ "Content-Type": "text/csv", "Content-Disposition": 'attachment; filename="catalogue_import_template.csv"' });
  res.send(S.toCsv(S.CSV_COLUMNS, [[
    "Electronic Devices and Circuit Theory", "Robert Boylestad, Louis Nashelsky", "11th", "Pearson", "2013", "9780132622264",
    "Engineering;Electronics", "Introductory electronics textbook", "diodes, transistors, amplifiers", "2", "2", "A5", "3",
  ]]));
});

router.post("/books/import-csv", MANAGE, multipart, async (req, res) => {
  const f = fileField(req, "file");
  if (!f) throw badRequest({ file: ["Choose a CSV file."] });
  if (!f.originalname.toLowerCase().endsWith(".csv") || f.size > 5 * 1024 * 1024) throw badRequest({ file: ["Upload a .csv file under 5 MB."] });
  const dryRun = ["1", "true", "True"].includes(req.body?.dry_run);
  const report = await S.importBooksCsv(f.buffer, { dryRun });
  if (report.ok && !dryRun) await logAction(req.user, "book.csv_imported", { type: "BookTitle" }, { req, created: report.created, skipped: report.skipped });
  res.status(report.ok ? 200 : 400).json(report);
});

/** Look up by number (pk) or by Book ID like "BK-00045". */
async function findBook(key, { includeArchived = true } = {}) {
  const q = S.booksQuery();
  if (/^\d+$/.test(String(key))) q.where("book_titles.id", Number(key));
  else iexact(q, "book_titles.book_id", key);
  if (!includeArchived) q.where("book_titles.is_archived", false);
  return q.first();
}

router.get("/books/:id", async (req, res) => {
  const b = await findBook(req.params.id, { includeArchived: isManager(req) });
  if (!b) throw notFound("Book not found.");
  res.json(await S.serializeBookDetail(b, { manager: isManager(req) }));
});

/** Validate catalogue-record fields. */
async function validateBook(body, { partial = false } = {}) {
  const f = form(body, { partial })
    .str("title", { required: true, max: 300 })
    .str("authors", { required: true, max: 300 })
    .str("edition", { max: 50 })
    .str("publisher", { max: 200 })
    .int("publication_year", { min: 1000, max: 2100 })
    .str("isbn", { max: 20, transform: S.normalizeIsbn })
    .str("description")
    .str("keywords", { max: 500 });
  if (f.errors.publication_year) f.errors.publication_year = ["Enter a valid year."];
  if (f.has("category_ids")) {
    const ids = [].concat(body.category_ids || []).map(Number);
    if (ids.some((x) => !Number.isInteger(x))) f.error("category_ids", "Incorrect type. Expected pk value.");
    else {
      const found = await db("categories").whereIn("id", ids).pluck("id");
      const bad = ids.find((x) => !found.includes(x));
      if (bad !== undefined) f.error("category_ids", `Invalid pk "${bad}" - object does not exist.`);
      else f.out.category_ids = ids;
    }
  }
  return f;
}

/** Validate a copy (shelf location, status, acquisition). */
function validateCopy(body, { partial = false, existing = null } = {}) {
  const f = form(body, { partial })
    .str("floor", { required: true, max: 10 })
    .str("almirah_no", { required: true, max: 10 })
    .str("row_no", { required: true, max: 10 })
    .str("status", { choices: CopyStatus.values })
    .date("acquisition_date")
    .str("acquisition_source", { max: 200 })
    .str("notes", { max: 300 });
  if (f.has("price")) {
    if (body.price === null || body.price === "") f.out.price = null;
    else f.decimal("price");
  }
  const st = f.out.status;
  // Borrowed/Reserved are set only by circulation, never by hand.
  if (st && ["BORROWED", "RESERVED"].includes(st) && (!existing || existing.status !== st)) f.error("status", "Borrowed/Reserved status is set automatically by circulation.");
  if (st && existing && existing.status === "BORROWED" && st !== "BORROWED") f.error("status", "This copy is on loan. Record a return first.");
  return f;
}

router.post("/books", MANAGE, async (req, res) => {
  const data = (await validateBook(req.body)).bool("confirm_duplicate", { def: false }).done();
  const copies = Array.isArray(req.body.initial_copies) ? req.body.initial_copies : [];
  const copyData = copies.map((c) => validateCopy(c).done());
  const { category_ids = [], confirm_duplicate } = data;
  if (!confirm_duplicate) {
    const dups = await S.findDuplicates(data);
    if (dups.length) {
      throw conflict({
        detail: "This looks like an existing catalogue record. Add copies to it instead, or confirm to create anyway.",
        duplicates: dups.map(([b, reason]) => ({ id: b.id, book_id: b.book_id, title: b.title, authors: b.authors, edition: b.edition, isbn: b.isbn, reason })),
      });
    }
  }
  const book = await db.transaction(async (trx) => {
    const b = await S.createBook(data, trx);
    await S.setCategories(b.id, category_ids, trx);
    for (const c of copyData) await S.createCopy(b, c, trx);
    await logAction(req.user, "book.created", label.book(b), { req, q: trx, copies: copyData.length, duplicate_confirmed: confirm_duplicate });
    return b;
  });
  res.status(201).json(await S.serializeBookDetail(await findBook(book.id), { manager: true }));
});

const updateBook = async (req, res) => {
  const book = await findBook(req.params.id);
  if (!book) throw notFound();
  const { category_ids, ...data } = (await validateBook(req.body, { partial: true })).done();
  const changes = {};
  for (const [k, v] of Object.entries(data)) if (String(book[k] ?? "") !== String(v ?? "")) changes[k] = [String(book[k] ?? ""), String(v ?? "")];
  await db.transaction(async (trx) => {
    if (Object.keys(data).length) await trx("book_titles").where({ id: book.id }).update({ ...data, updated_at: new Date() });
    if (category_ids) {
      await S.setCategories(book.id, category_ids, trx);
      changes.categories = (await trx("categories").whereIn("id", category_ids).orderBy("name")).map((c) => c.name);
    }
    await logAction(req.user, "book.updated", label.book(book), { req, q: trx, changes });
  });
  res.json(await S.serializeBookDetail(await findBook(book.id), { manager: true }));
};
router.patch("/books/:id", MANAGE, updateBook);
router.put("/books/:id", MANAGE, updateBook);

router.post("/books/:id/archive", MANAGE, async (req, res) => {
  const book = await findBook(req.params.id);
  if (!book) throw notFound();
  if (await db("book_copies").where({ book_title_id: book.id, status: "BORROWED" }).first()) {
    throw badRequest({ detail: "Some copies are on loan. Record their return before archiving." });
  }
  await db.transaction(async (trx) => {
    await trx("book_titles").where({ id: book.id }).update({ is_archived: true, updated_at: new Date() });
    await trx("book_copies").where({ book_title_id: book.id }).whereNot("status", "LOST").update({ status: "ARCHIVED", updated_at: new Date() });
    await logAction(req.user, "book.archived", label.book(book), { req, q: trx });
  });
  res.json({ detail: "Book archived." });
});

router.post("/books/:id/unarchive", MANAGE, async (req, res) => {
  const book = await findBook(req.params.id);
  if (!book) throw notFound();
  await db("book_titles").where({ id: book.id }).update({ is_archived: false, updated_at: new Date() });
  await logAction(req.user, "book.unarchived", label.book(book), { req });
  res.json({ detail: "Book restored. Copies stay Archived until you set them Available." });
});

// ================================================================= copies (staff only)
const copiesQuery = () => db("book_copies").join("book_titles", "book_titles.id", "book_copies.book_title_id")
  .select("book_copies.*", "book_titles.title as book_title", "book_titles.book_id as book_code");

router.get("/copies", MANAGE, async (req, res) => {
  const p = req.query;
  const q = copiesQuery();
  if (p.book) q.where("book_copies.book_title_id", Number(p.book) || 0);
  if (p.status) q.where("book_copies.status", p.status);
  if (p.floor) q.where("book_copies.floor", p.floor);
  for (const term of String(p.search || "").split(/\s+/).filter(Boolean)) {
    q.where((w) => { icontains(w, "book_copies.copy_id", term); icontains(w, "book_titles.title", term, true); icontains(w, "book_titles.book_id", term, true); });
  }
  q.orderBy("book_copies.book_title_id").orderBy("book_copies.copy_number");
  res.json(await paginate(req, q, async (rows) => rows.map((c) => S.serializeCopy(c))));
});

async function getCopy(id) {
  const c = /^\d+$/.test(String(id)) ? await copiesQuery().where("book_copies.id", Number(id)).first() : null;
  if (!c) throw notFound();
  return c;
}

router.get("/copies/:id", MANAGE, async (req, res) => res.json(S.serializeCopy(await getCopy(req.params.id))));

router.post("/copies", MANAGE, async (req, res) => {
  const f = validateCopy(req.body);
  const book = /^\d+$/.test(String(req.body?.book ?? "")) ? await db("book_titles").where({ id: Number(req.body.book) }).first() : null;
  if (!book) f.error("book", req.body?.book === undefined ? "This field is required." : "Invalid book.");
  const data = f.done();
  const copy = await S.createCopy(book, data);
  await logAction(req.user, "copy.created", label.copy(copy), { req, location: S.location(copy) });
  res.status(201).json(S.serializeCopy(await getCopy(copy.id)));
});

const updateCopy = async (req, res) => {
  const copy = await getCopy(req.params.id);
  const body = { ...req.body };
  delete body.book; // a copy never moves to another title (its ID contains the title number)
  const data = validateCopy(body, { partial: true, existing: copy }).done();
  const changes = {};
  for (const [k, v] of Object.entries(data)) if (String(copy[k] ?? "") !== String(v ?? "")) changes[k] = [String(copy[k] ?? ""), String(v ?? "")];
  if (Object.keys(data).length) await db("book_copies").where({ id: copy.id }).update({ ...data, updated_at: new Date() });
  await logAction(req.user, "copy.updated", label.copy(copy), { req, changes });
  res.json(S.serializeCopy(await getCopy(copy.id)));
};
router.patch("/copies/:id", MANAGE, updateCopy);
router.put("/copies/:id", MANAGE, updateCopy);

module.exports = router;
