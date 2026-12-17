// LibrarySettings: one row (id = 1) with institution policy.
const { db } = require("../db");

const MONEY = ["fine_per_day", "max_fine_per_loan"];
const BOOLS = ["fines_enabled", "renewals_enabled", "reservations_enabled", "block_checkout_when_overdue", "blog_comments_enabled"];

function clean(row) {
  const s = { ...row };
  for (const k of BOOLS) s[k] = Boolean(s[k]);
  for (const k of MONEY) s[k] = Number(s[k]).toFixed(2);
  return s;
}

async function loadSettings(q = db) {
  let row = await q("library_settings").where({ id: 1 }).first();
  if (!row) {
    try {
      await q("library_settings").insert({ id: 1, updated_at: new Date() });
    } catch {
      /* created at the same moment by another request */
    }
    row = await q("library_settings").where({ id: 1 }).first();
  }
  return clean(row);
}

async function saveSettings(changes, q = db) {
  await loadSettings(q);
  await q("library_settings").where({ id: 1 }).update({ ...changes, updated_at: new Date() });
  return loadSettings(q);
}

/** Everything except the id (what staff with circulation rights see). */
function settingsFull(s) {
  const { id, ...rest } = s;
  return { ...rest, updated_at: new Date(rest.updated_at).toISOString() };
}

/** What anyone may see. */
function settingsPublic(s) {
  const pick = ["library_name", "institution_name", "fines_enabled", "currency", "renewals_enabled", "reservations_enabled", "blog_comments_enabled"];
  return Object.fromEntries(pick.map((k) => [k, s[k]]));
}

module.exports = { loadSettings, saveSettings, settingsFull, settingsPublic };
