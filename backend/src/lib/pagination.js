// Page-number pagination: ?page=2&page_size=20
// Response: {"count": 57, "next": url|null, "previous": url|null, "results": [...]}
const { count } = require("../db");
const { notFound } = require("./errors");

const PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

function pageUrl(req, page) {
  const url = new URL(req.originalUrl, `${req.protocol}://${req.get("host")}`);
  if (page === 1) url.searchParams.delete("page");
  else url.searchParams.set("page", String(page));
  return url.toString();
}

/**
 * Run `query` one page at a time. `serialize` turns the page's rows into API objects
 * (it may be async and may load related data for all rows at once).
 */
async function paginate(req, query, serialize) {
  const size = Math.min(Math.max(parseInt(req.query.page_size, 10) || PAGE_SIZE, 1), MAX_PAGE_SIZE);
  const page = req.query.page === undefined ? 1 : parseInt(req.query.page, 10);
  const total = await count(query);
  const pages = Math.max(1, Math.ceil(total / size));
  if (!Number.isInteger(page) || page < 1 || page > pages) throw notFound("Invalid page.");
  const rows = await query.clone().limit(size).offset((page - 1) * size);
  return {
    count: total,
    next: page < pages ? pageUrl(req, page + 1) : null,
    previous: page > 1 ? pageUrl(req, page - 1) : null,
    results: await serialize(rows),
  };
}

module.exports = { paginate };
