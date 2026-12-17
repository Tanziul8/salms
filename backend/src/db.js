// Knex query builder: plain SQL underneath, works with PostgreSQL and MySQL.
const knex = require("knex");
const pgTypes = require("pg").types;
const knexConfig = require("../knexfile");

// Return DATE columns as "YYYY-MM-DD" text (no time zone surprises).
pgTypes.setTypeParser(1082, (v) => v);
// COUNT(*) is a bigint in PostgreSQL; numbers in this app are small.
pgTypes.setTypeParser(20, (v) => parseInt(v, 10));

const db = knex(knexConfig);
const isPg = () => db.client.config.client === "pg";

/** Insert one row and return its new id (PostgreSQL and MySQL return it differently). */
async function insert(q, table, row) {
  const query = q(table).insert(row);
  const result = isPg() ? await query.returning("id") : await query;
  const first = result[0];
  return typeof first === "object" ? first.id : first;
}

/** Case-insensitive "contains" that behaves the same on both databases. */
function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, (m) => "\\" + m);
}
function icontains(builder, column, value, or = false) {
  const fn = or ? "orWhereRaw" : "whereRaw";
  return builder[fn](`LOWER(${column}) LIKE ?`, [`%${escapeLike(String(value).toLowerCase())}%`]);
}
function iexact(builder, column, value, or = false) {
  const fn = or ? "orWhereRaw" : "whereRaw";
  return builder[fn](`LOWER(${column}) = ?`, [String(value).toLowerCase()]);
}

/** JSON columns: stored as text-encoded JSON, read back as objects. */
const toJson = (v) => JSON.stringify(v ?? null);
const fromJson = (v, def) => {
  if (v === null || v === undefined) return def;
  if (typeof v === "string") {
    try { return JSON.parse(v); } catch { return def; }
  }
  return v;
};

/** Number of rows a query returns (works for queries with joins/DISTINCT too). */
const count = async (query) => {
  const row = await db.count({ n: "*" }).from(query.clone().clearOrder().as("counted")).first();
  return Number(row?.n || 0);
};

/** Empty the given tables and restart their id counters (used by demo reset and tests). */
async function truncateAll(tables) {
  if (isPg()) return db.raw(`TRUNCATE ${tables.join(", ")} RESTART IDENTITY CASCADE`);
  await db.raw("SET FOREIGN_KEY_CHECKS = 0");
  try {
    for (const t of tables) await db.raw(`TRUNCATE TABLE ${t}`);
  } finally {
    await db.raw("SET FOREIGN_KEY_CHECKS = 1");
  }
}

module.exports = { db, insert, icontains, iexact, toJson, fromJson, count, isPg, truncateAll };
