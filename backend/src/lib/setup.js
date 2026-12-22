// Start-up tasks for hosted installs such as Vercel, where nobody can run
// `npm run migrate` or `npm run create-admin` on the server. Each runs once per
// server instance, before the first API request is handled:
//   AUTO_MIGRATE=1                      create or upgrade the tables (on by default on Vercel)
//   ADMIN_EMAIL + ADMIN_PASSWORD        create a Super Administrator if there is none yet
//   SEED_DEMO=1 (+ DEMO_PASSWORD)       load the demo data if the catalogue is empty
const config = require("../config");
const { db, isPg } = require("../db");

const needed = () => config.AUTO_MIGRATE || (config.ADMIN_EMAIL && config.ADMIN_PASSWORD) || config.SEED_DEMO;

/** Runs `fn` while holding a database-wide lock, so two new instances never seed at the same time. */
async function withLock(fn) {
  if (!isPg()) return fn();
  return db.transaction(async (trx) => {
    await trx.raw("SELECT pg_advisory_xact_lock(57152)");
    return fn();
  });
}

async function ensureAdmin() {
  const U = require("../modules/accounts/users");
  const { passwordProblems } = require("./passwords");
  if (await db("users").where({ role: "SUPER_ADMIN" }).first()) return;
  const email = config.ADMIN_EMAIL.toLowerCase();
  if (await U.emailTaken(email)) return console.error(`Setup: ${email} already exists but is not a Super Administrator; no admin created.`);
  const fullName = "Super Administrator";
  const problems = passwordProblems(config.ADMIN_PASSWORD, { email, fullName });
  if (problems.length) return console.error(`Setup: ADMIN_PASSWORD rejected: ${problems.join(" ")}`);
  const user = await U.createUser({
    email, password: config.ADMIN_PASSWORD, full_name: fullName, institutional_id: `ADMIN-${Date.now().toString(36).toUpperCase()}`,
    role: "SUPER_ADMIN", status: "ACTIVE", member_type: "STAFF", department: "Central Library", approved_at: new Date(),
  });
  await U.assignLibraryId(user);
  console.log(`Setup: Super Administrator created: ${email}`);
}

async function runSetup() {
  if (config.AUTO_MIGRATE) await db.migrate.latest();
  await withLock(async () => {
    if (config.SEED_DEMO) await require("../../scripts/seed-demo").seed({ log: (m) => console.log(`Setup: ${m}`) });
    if (config.ADMIN_EMAIL && config.ADMIN_PASSWORD) await ensureAdmin();
  });
}

let ready = null;
/** Express middleware: waits for the start-up tasks; retries them on the next request if they failed. */
function setupMiddleware(req, res, next) {
  if (!needed()) return next();
  ready ??= runSetup().catch((e) => { ready = null; throw e; });
  ready.then(() => next(), next);
}

module.exports = { setupMiddleware, runSetup };
