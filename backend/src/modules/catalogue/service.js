// Catalogue data access: books, copies, categories, search, duplicates, CSV import.
const { db, insert, icontains, iexact } = require("../../db");
const { CopyStatus } = require("../../lib/choices");
const { iso } = require("../../lib/time");

const normalizeIsbn = (v) => String(v || "").replace(/[^0-9Xx]/g, "").toUpperCase();
const pad = (n, w) => String(n).padStart(w, "0");
const location = (c) => `Floor ${c.floor}, Almirah ${c.almirah_no}, Row ${c.row_no}`;

// ---------------------------------------------------------------- categories
/** Categories with the number of (non-archived) books in each. */
function categoriesQuery(q = db) {
  return q("categories").select(
    "categories.*",
    q.raw(
      "(SELECT COUNT(*) FROM book_title_categories btc JOIN book_titles bt ON bt.id = btc.book_title_id WHERE btc.category_id = categories.id AND bt.is_archived = ?) AS book_count",
      [false],
    ),
  );
}
const serializeCategory = (c) => ({ id: c.id, name: c.name, description: c.description || "", is_active: Boolean(c.is_active), book_count: Number(c.book_count || 0) });

/** Categories for many books at once: {bookId: [category, ...]} */
async function categoriesFor(bookIds, linkTable = "book_title_categories", key = "book_title_id", q = db) {
  const map = Object.fromEntries(bookIds.map((id) => [id, []]));
  if (!bookIds.length) return map;
  const rows = await q(linkTable).join("categories", "categories.id", `${linkTable}.category_id`)
    .whereIn(`${linkTable}.${key}`, bookIds).select(`${linkTable}.${key} as owner_id`, "categories.*").orderBy("categories.name");
  for (const r of rows) map[r.owner_id].push(serializeCategory({ ...r, book_count: 0 }));
  return map;
}

async function setCategories(bookId, categoryIds, q = db) {
  await q("book_title_categories").where({ book_title_id: bookId }).del();
  if (categoryIds.length) await q("book_title_categories").insert([...new Set(categoryIds)].map((id) => ({ book_title_id: bookId, category_id: id })));
}

// ---------------------------------------------------------------- books
/** Book titles with copy counts (total = not archived; available = on the shelf). */
function booksQuery(q = db) {
  return q("book_titles").select(
    "book_titles.*",
    q.raw("(SELECT COUNT(*) FROM book_copies c WHERE c.book_title_id = book_titles.id AND c.status <> 'ARCHIVED') AS total_copies"),
    q.raw("(SELECT COUNT(*) FROM book_copies c WHERE c.book_title_id = book_titles.id AND c.status = 'AVAILABLE') AS available_copies"),
  );
}

const hasCategory = (q, idOrName, byName = false) => (w) =>
  w.whereExists(function () {
    this.select(1).from("book_title_categories as btc").join("categories as cat", "cat.id", "btc.category_id")
      .whereRaw("btc.book_title_id = book_titles.id");
    if (byName) icontains(this, "cat.name", idOrName);
    else this.where("cat.id", idOrName);
  });

/** FR-BK-08: search by words, title, author, Book ID/ISBN, category, edition, availability. */
function searchBooks(query, p = {}) {
  for (const token of String(p.q || "").trim().split(/\s+/).filter(Boolean)) {
    const isbn = normalizeIsbn(token);
    query.where((w) => {
      icontains(w, "book_titles.title", token);
      icontains(w, "book_titles.authors", token, true);
      iexact(w, "book_titles.book_id", token, true);
      icontains(w, "book_titles.isbn", isbn.length >= 3 ? isbn : token, true);
      icontains(w, "book_titles.keywords", token, true);
      w.orWhere(hasCategory(null, token, true));
    });
  }
  if (p.title) icontains(query, "book_titles.title", p.title);
  if (p.author) icontains(query, "book_titles.authors", p.author);
  if (p.isbn) icontains(query, "book_titles.isbn", normalizeIsbn(p.isbn));
  if (p.book_id) iexact(query, "book_titles.book_id", String(p.book_id).trim());
  if (p.edition) icontains(query, "book_titles.edition", p.edition);
  if (p.category && /^\d+$/.test(String(p.category))) query.where(hasCategory(null, Number(p.category)));
  const onShelf = function () { this.select(1).from("book_copies as av").whereRaw("av.book_title_id = book_titles.id").where("av.status", "AVAILABLE"); };
  if (p.availability === "available") query.whereExists(onShelf);
  else if (p.availability === "unavailable") query.whereNotExists(onShelf);
  return query;
}

function serializeBookList(b, categories = []) {
  return {
    id: b.id, book_id: b.book_id, title: b.title, authors: b.authors, edition: b.edition, publisher: b.publisher,
    publication_year: b.publication_year, isbn: b.isbn, categories,
    total_copies: Number(b.total_copies || 0), available_copies: Number(b.available_copies || 0), is_archived: Boolean(b.is_archived),
  };
}

async function serializeBookRows(rows) {
  const cats = await categoriesFor(rows.map((r) => r.id));
  return rows.map((r) => serializeBookList(r, cats[r.id]));
}

// ---------------------------------------------------------------- copies
function serializeCopy(c, book) {
  return {
    id: c.id, copy_id: c.copy_id, copy_number: c.copy_number, book: c.book_title_id,
    book_title: book?.title ?? c.book_title, book_code: book?.book_id ?? c.book_code,
    floor: c.floor, almirah_no: c.almirah_no, row_no: c.row_no, location: location(c),
    status: c.status, status_display: CopyStatus.label(c.status), acquisition_date: c.acquisition_date || null,
    acquisition_source: c.acquisition_source, price: c.price === null || c.price === undefined ? null : Number(c.price).toFixed(2),
    notes: c.notes, created_at: iso(c.created_at),
  };
}
const serializePublicCopy = (c) => ({
  copy_id: c.copy_id, floor: c.floor, almirah_no: c.almirah_no, row_no: c.row_no, location: location(c), status: c.status, status_display: CopyStatus.label(c.status),
});

/** Full catalogue record. Staff see every copy with acquisition data; others see shelf + status only. */
async function serializeBookDetail(b, { manager = false } = {}, q = db) {
  const cats = await categoriesFor([b.id], undefined, undefined, q);
  const copies = await q("book_copies").where({ book_title_id: b.id }).orderBy("copy_number");
  return {
    ...serializeBookList(b, cats[b.id]),
    description: b.description || "",
    keywords: b.keywords,
    copies: manager ? copies.map((c) => serializeCopy(c, b)) : copies.filter((c) => c.status !== "ARCHIVED").map(serializePublicCopy),
    created_at: iso(b.created_at),
    updated_at: iso(b.updated_at),
  };
}

async function createBook(data, q = db) {
  const now = new Date();
  const id = await insert(q, "book_titles", {
    title: data.title, authors: data.authors, edition: data.edition || "", publisher: data.publisher || "",
    publication_year: data.publication_year ?? null, isbn: normalizeIsbn(data.isbn), description: data.description || "",
    keywords: data.keywords || "", is_archived: false, created_at: now, updated_at: now,
  });
  const bookId = `BK-${pad(id, 5)}`;
  await q("book_titles").where({ id }).update({ book_id: bookId });
  return q("book_titles").where({ id }).first();
}

/** New copy with the next copy number; its ID (also the barcode) is CP-<book>-<nn>. */
async function createCopy(book, data, q = db) {
  const row = await q("book_copies").where({ book_title_id: book.id }).max({ m: "copy_number" }).first();
  const n = Number(row?.m || 0) + 1;
  const now = new Date();
  const id = await insert(q, "book_copies", {
    book_title_id: book.id, copy_number: n, copy_id: `CP-${pad(book.id, 5)}-${pad(n, 2)}`,
    floor: data.floor, almirah_no: data.almirah_no, row_no: data.row_no, status: data.status || "AVAILABLE",
    acquisition_date: data.acquisition_date || null, acquisition_source: data.acquisition_source || "",
    price: data.price ?? null, notes: data.notes || "", created_at: now, updated_at: now,
  });
  return q("book_copies").where({ id }).first();
}

// ---------------------------------------------------------------- duplicates (FR-BK-10)
const norm = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9 ]/g, "").trim();
const lastNames = (authors) => new Set(norm(authors).split(/[,;&]| and /).map((a) => a.trim().split(/\s+/).pop()).filter(Boolean));

/** Likely duplicates: same ISBN, or same title with an overlapping author surname. */
async function findDuplicates({ isbn = "", title = "", authors = "", edition = "", excludeId = null } = {}, q = db) {
  const found = new Map();
  const base = () => { const x = q("book_titles"); if (excludeId) x.whereNot("id", excludeId); return x; };
  const n = normalizeIsbn(isbn);
  if (n) for (const b of await base().where({ isbn: n })) found.set(b.id, [b, "Same ISBN"]);
  if (title) {
    const mine = lastNames(authors);
    for (const b of await iexact(base(), "title", String(title).trim())) {
      const other = lastNames(b.authors);
      if (!mine.size || [...mine].some((x) => other.has(x))) {
        const sameEdition = norm(b.edition) === norm(edition);
        if (!found.has(b.id)) found.set(b.id, [b, "Same title and author" + (sameEdition ? " and edition" : ", different edition")]);
      }
    }
  }
  return [...found.values()];
}

// ---------------------------------------------------------------- CSV import (FR-BK-09)
const CSV_COLUMNS = ["title", "authors", "edition", "publisher", "publication_year", "isbn", "categories", "description", "keywords", "copies", "floor", "almirah_no", "row_no"];
const REQUIRED_CSV = ["title", "authors"];

/** Minimal CSV reader (quoted fields, commas and newlines inside quotes). */
function parseCsv(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

const csvCell = (v) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const toCsv = (header, rows) => [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";

/** Validated import. Writes nothing if any row is invalid; dry run checks without saving. */
async function importBooksCsv(buffer, { dryRun = false, skipDuplicates = true } = {}) {
  const text = buffer.toString("utf8").replace(/^\uFEFF/, "");
  const [header = [], ...lines] = parseCsv(text);
  const cols = header.map((h) => h.trim());
  const missing = REQUIRED_CSV.filter((c) => !cols.includes(c));
  if (missing.length) return { ok: false, errors: [{ row: 1, error: `Missing column(s): ${missing.join(", ")}` }], created: 0, skipped: 0 };

  const rows = [], errors = [];
  lines.forEach((cells, idx) => {
    const i = idx + 2;
    const row = Object.fromEntries(cols.map((c, j) => [c, String(cells[j] ?? "").trim()]));
    const err = [];
    for (const c of REQUIRED_CSV) if (!row[c]) err.push(`'${c}' is required`);
    const year = row.publication_year;
    if (year && (!/^\d+$/.test(year) || +year < 1000 || +year > 2100)) err.push("publication_year must be a 4-digit year");
    const copies = row.copies || "0";
    if (!/^\d+$/.test(copies) || +copies > 200) err.push("copies must be a number 0-200");
    else if (+copies > 0 && !["floor", "almirah_no", "row_no"].every((c) => row[c])) err.push("floor, almirah_no and row_no are required when copies > 0");
    if (err.length) errors.push({ row: i, error: err.join("; ") });
    rows.push([i, row]);
  });
  if (errors.length) return { ok: false, errors, created: 0, skipped: 0 };

  let created = 0, skipped = 0;
  const warnings = [];
  const trx = await db.transaction();
  try {
    for (const [i, row] of rows) {
      const dups = await findDuplicates({ isbn: row.isbn, title: row.title, authors: row.authors, edition: row.edition }, trx);
      if (dups.length && skipDuplicates) {
        skipped++;
        warnings.push({ row: i, warning: `Skipped: likely duplicate of ${dups[0][0].book_id} (${dups[0][1]})` });
        continue;
      }
      const book = await createBook({ ...row, publication_year: row.publication_year ? +row.publication_year : null }, trx);
      const catIds = [];
      for (const name of String(row.categories || "").split(";").map((s) => s.trim()).filter(Boolean)) {
        let cat = await iexact(trx("categories"), "name", name).first();
        if (!cat) cat = { id: await insert(trx, "categories", { name, description: "", is_active: true, created_at: new Date() }) };
        catIds.push(cat.id);
      }
      await setCategories(book.id, catIds, trx);
      for (let k = 0; k < +(row.copies || 0); k++) await createCopy(book, row, trx);
      created++;
    }
    if (dryRun) await trx.rollback();
    else await trx.commit();
  } catch (e) {
    if (!trx.isCompleted()) await trx.rollback();
    throw e;
  }
  return { ok: true, errors: [], warnings, created, skipped, dry_run: dryRun };
}

module.exports = {
  normalizeIsbn, location, categoriesQuery, serializeCategory, categoriesFor, setCategories, booksQuery, searchBooks,
  serializeBookList, serializeBookRows, serializeBookDetail, serializeCopy, createBook, createCopy, findDuplicates,
  CSV_COLUMNS, toCsv, importBooksCsv,
};
