// Test setup: a separate test database that is emptied before every test.
// Set TEST_DATABASE_URL, or the tests use postgres://salms:salms@localhost:5432/salms_test
const os = require("os");
const path = require("path");

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || "postgres://salms:salms@localhost:5432/salms_test";
process.env.RATE_LIMITS = process.env.RATE_LIMITS || "off";
process.env.EMAIL_MODE = "off";
process.env.BCRYPT_ROUNDS = "4";
process.env.GEMINI_API_KEY = "";
process.env.PRIVATE_MEDIA_ROOT = path.join(os.tmpdir(), "salms-test-media");

const { before, beforeEach, after } = require("node:test");
const request = require("supertest");
const { db, truncateAll } = require("../src/db");
const { createApp } = require("../src/app");
const U = require("../src/modules/accounts/users");
const S = require("../src/modules/catalogue/service");
const { ALL_TABLES } = require("../scripts/seed-demo");

const PW = "Str0ng!Passw0rd";
const PDF = Buffer.from("%PDF-1.4\n%%EOF\n");
const app = createApp();

before(async () => {
  await db.migrate.rollback(undefined, true);
  await db.migrate.latest();
});

beforeEach(() => truncateAll(ALL_TABLES));

after(() => db.destroy());

/** A browser-like client that remembers its login token. */
class Client {
  constructor() { this.token = null; }
  auth(r) { return this.token ? r.set("Authorization", `Bearer ${this.token}`) : r; }
  get(url, query) { return this.auth(request(app).get(url).query(query || {})); }
  post(url, body) { return this.auth(request(app).post(url).send(body || {})); }
  patch(url, body) { return this.auth(request(app).patch(url).send(body || {})); }
  /** multipart/form-data: fields + files {name: [buffer, filename]} */
  form(url, fields, files = {}) {
    let r = this.auth(request(app).post(url));
    for (const [k, v] of Object.entries(fields)) r = r.field(k, String(v));
    for (const [k, [buf, name]] of Object.entries(files)) r = r.attach(k, buf, name);
    return r;
  }
  async login(user) {
    const r = await request(app).post("/api/auth/login/").send({ email: user.email, password: PW });
    if (r.status !== 200) throw new Error(`login failed: ${r.status} ${JSON.stringify(r.body)}`);
    this.token = r.body.access;
    return r;
  }
  logout() { this.token = null; }
}

async function make(email, iid, { role = "MEMBER", status = "ACTIVE", memberType = "STUDENT" } = {}) {
  const u = await U.createUser({
    email, password: PW, full_name: email.split("@")[0].replace(/^./, (c) => c.toUpperCase()), institutional_id: iid,
    role, status, member_type: memberType, department: "EEE",
  });
  if (status === "ACTIVE") await U.assignLibraryId(u);
  return U.getUser(u.id);
}

/** Common starting point: an admin, a librarian, a member and one category. */
async function base() {
  const admin = await make("admin@t.edu", "A-1", { role: "SUPER_ADMIN", memberType: "STAFF" });
  const lib = await make("lib@t.edu", "L-1", { role: "LIBRARIAN", memberType: "STAFF" });
  const member = await make("m@t.edu", "S-1");
  const [catId] = await db("categories").insert({ name: "Electronics", description: "", is_active: true, created_at: new Date() }).returning("id").then((r) => r.map((x) => x.id ?? x));
  return { admin, lib, member, cat: { id: catId }, c: new Client() };
}

async function book(catId, { title = "Electronic Devices", copies = 2, authors = "Boylestad", keywords = "diodes transistors electronics", isbn = "" } = {}) {
  const b = await S.createBook({ title, authors, keywords, isbn });
  await S.setCategories(b.id, [catId]);
  for (let i = 0; i < copies; i++) await S.createCopy(b, { floor: "1", almirah_no: "A3", row_no: "2" });
  return b;
}

const copiesOf = (b) => db("book_copies").where({ book_title_id: b.id }).orderBy("copy_number");

module.exports = { db, app, Client, make, base, book, copiesOf, PW, PDF };
