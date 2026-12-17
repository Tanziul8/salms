// Acceptance tests mapped to SRS section 9.   Run:  npm test
const { describe, test, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { db, Client, make, base, book, copiesOf, PDF } = require("./helpers");
const { localDate, addDays } = require("../src/lib/time");
const { setProviderForTests, AIUnavailable } = require("../src/modules/assistant/providers");

const checkout = (c, memberId, copyId, confirm = true) => c.post("/api/circulation/checkout/", { member_id: memberId, copy_id: copyId, ...(confirm ? { confirm: true } : {}) });
const audit = (where) => db("audit_logs").where(where).first();

describe("Registration", () => {
  test("register -> pending cannot borrow -> approved can borrow", async () => {
    const { lib, cat, c } = await base();
    let r = await c.post("/api/auth/register/", { email: "new@t.edu", full_name: "New", institutional_id: "s-99", department: "EEE", password: "Str0ng!Passw0rd" });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const fresh = await db("users").where({ email: "new@t.edu" }).first();
    assert.equal(fresh.status, "PENDING");
    assert.equal(fresh.library_id, null);
    const b = await book(cat.id);
    const [copy] = await copiesOf(b);
    await c.login(lib);
    r = await checkout(c, fresh.id, copy.copy_id);
    assert.equal(r.status, 400);
    assert.match(JSON.stringify(r.body), /Pending/);
    r = await c.post(`/api/users/${fresh.id}/approve/`);
    assert.equal(r.status, 200);
    const approved = await db("users").where({ id: fresh.id }).first();
    assert.ok(approved.library_id.startsWith("LIB-"));
    assert.ok(await audit({ action: "user.approved", entity_id: String(fresh.id), actor_id: lib.id }));
    r = await checkout(c, fresh.id, copy.copy_id);
    assert.equal(r.status, 201, JSON.stringify(r.body));
  });

  test("duplicate student ID and email are rejected", async () => {
    const { c } = await base();
    const r = await c.post("/api/auth/register/", { email: "M@t.edu", full_name: "X", institutional_id: "s-1", department: "EEE", password: "Str0ng!Passw0rd" });
    assert.equal(r.status, 400);
    assert.ok(r.body.email);
    assert.ok(r.body.institutional_id);
  });

  test("deactivated user cannot log in or keep using a token", async () => {
    const { member, c } = await base();
    await c.login(member);
    await db("users").where({ id: member.id }).update({ status: "DEACTIVATED" });
    assert.equal((await c.get("/api/me/")).status, 401);
    c.logout();
    const r = await c.post("/api/auth/login/", { email: member.email, password: "Str0ng!Passw0rd" });
    assert.equal(r.status, 400);
  });
});

describe("Role control", () => {
  test("member cannot reach admin endpoints directly", async () => {
    const { member, c } = await base();
    await c.login(member);
    for (const url of ["/api/users/", "/api/dashboard/", "/api/audit-logs/", "/api/reports/inventory/", "/api/copies/", "/api/loan-policies/"]) {
      assert.equal((await c.get(url)).status, 403, url);
    }
    assert.equal((await c.post("/api/books/", { title: "x", authors: "y" })).status, 403);
    assert.equal((await c.post(`/api/users/${member.id}/approve/`)).status, 403);
  });

  test("guest gets 401 on protected pages but can browse the catalogue", async () => {
    const c = new Client();
    assert.equal((await c.get("/api/users/")).status, 401);
    assert.equal((await c.get("/api/books/")).status, 200);
  });

  test("librarian cannot assign roles; super admin can", async () => {
    const { admin, lib, member, c } = await base();
    await c.login(lib);
    assert.equal((await c.post(`/api/users/${member.id}/set-role/`, { role: "SUPER_ADMIN" })).status, 403);
    await c.login(admin);
    assert.equal((await c.post(`/api/users/${member.id}/set-role/`, { role: "LIBRARIAN" })).status, 200);
    assert.ok(await audit({ action: "user.role_changed" }));
  });
});

describe("Catalogue", () => {
  test("create a title with copies, category and location, then search", async () => {
    const { lib, cat, c } = await base();
    await c.login(lib);
    let r = await c.post("/api/books/", {
      title: "Signals and Systems", authors: "Oppenheim", edition: "2nd", isbn: "978-0-13-814757-0", category_ids: [cat.id],
      initial_copies: [{ floor: "2", almirah_no: "B1", row_no: "4" }, { floor: "2", almirah_no: "B1", row_no: "5" }],
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.book_id.slice(0, 3), "BK-");
    assert.equal(r.body.copies.length, 2);
    assert.notEqual(r.body.copies[0].copy_id, r.body.copies[1].copy_id);
    c.logout();
    r = await c.get("/api/books/", { q: "signals", category: cat.id, availability: "available" });
    assert.equal(r.body.count, 1);
    assert.equal(r.body.results[0].available_copies, 2);
    assert.equal((await c.get("/api/books/", { isbn: "9780138147570" })).body.count, 1);
  });

  test("duplicate warning, then create after confirming", async () => {
    const { lib, cat, c } = await base();
    await book(cat.id, { isbn: "9780132622264" });
    await c.login(lib);
    assert.equal((await c.post("/api/books/", { title: "Other", authors: "Someone", isbn: "978-0132622264" })).status, 409);
    assert.equal((await c.post("/api/books/", { title: "Other", authors: "Someone", isbn: "978-0132622264", confirm_duplicate: true })).status, 201);
  });
});

describe("Circulation", () => {
  test("checkout needs confirmation; return; borrower search", async () => {
    const { lib, member, cat, c } = await base();
    const b = await book(cat.id, { copies: 1 });
    const [copy] = await copiesOf(b);
    await c.login(lib);
    assert.equal((await checkout(c, member.id, copy.copy_id, false)).status, 400); // confirmation step required
    let r = await checkout(c, member.id, copy.copy_id);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.due_date, addDays(localDate(), 14));
    assert.equal((await db("book_copies").where({ id: copy.id }).first()).status, "BORROWED");
    const other = await make("o@t.edu", "S-2");
    assert.equal((await checkout(c, other.id, copy.copy_id)).status, 400); // same copy twice
    assert.equal((await c.get("/api/loans/", { q: member.library_id })).body.count, 1);
    assert.equal((await c.get("/api/loans/", { q: "Electronic" })).body.count, 1);
    r = await c.post("/api/circulation/return/", { copy_id: copy.copy_id });
    assert.equal(r.status, 200);
    assert.equal(r.body.status, "RETURNED");
    assert.equal((await db("book_copies").where({ id: copy.id }).first()).status, "AVAILABLE");
    assert.ok(await audit({ action: "loan.checkout" }));
    assert.ok(await audit({ action: "loan.return" }));
    assert.equal((await c.get("/api/loans/", { status: "RETURNED" })).body.count, 1);
  });

  test("damaged copy cannot be borrowed and the loan limit is enforced", async () => {
    const { lib, member, cat, c } = await base();
    const b = await book(cat.id, { copies: 5 });
    const copies = await copiesOf(b);
    await db("book_copies").where({ id: copies[0].id }).update({ status: "DAMAGED" });
    await c.login(lib);
    assert.equal((await checkout(c, member.id, copies[0].copy_id)).status, 400);
    for (const cp of copies.slice(1, 4)) assert.equal((await checkout(c, member.id, cp.copy_id)).status, 201);
    const r = await checkout(c, member.id, copies[4].copy_id);
    assert.equal(r.status, 400);
    assert.match(JSON.stringify(r.body), /limit/);
  });

  test("overdue fine uses the library settings", async () => {
    const { lib, member, cat, c } = await base();
    const b = await book(cat.id, { copies: 1 });
    const [copy] = await copiesOf(b);
    await db("loans").insert({ book_copy_id: copy.id, user_id: member.id, processed_by_id: lib.id, checkout_date: new Date(), due_date: addDays(localDate(), -4), status: "ACTIVE", active_copy_key: copy.id });
    await db("book_copies").where({ id: copy.id }).update({ status: "BORROWED" });
    await db("library_settings").insert({ id: 1, fine_per_day: 7, updated_at: new Date() });
    await c.login(lib);
    const r = await c.post("/api/circulation/return/", { copy_id: copy.copy_id });
    assert.equal(r.body.fine_amount, "28.00");
  });

  test("a returned copy is held for the member who reserved it", async () => {
    const { lib, member, cat, c } = await base();
    const b = await book(cat.id, { copies: 1 });
    const [copy] = await copiesOf(b);
    const other = await make("o@t.edu", "S-2");
    await c.login(lib);
    await checkout(c, member.id, copy.copy_id);
    await c.login(other);
    assert.equal((await c.post("/api/reservations/", { book: b.id })).status, 201);
    await c.login(lib);
    const r = await c.post("/api/circulation/return/", { copy_id: copy.copy_id });
    assert.match(r.body.held_for, /O/);
    assert.equal((await checkout(c, member.id, copy.copy_id)).status, 400); // hold blocks others
    assert.equal((await checkout(c, other.id, copy.copy_id)).status, 201); // but not the reserver
  });

  test("members see only their own loans", async () => {
    const { lib, member, cat, c } = await base();
    const b = await book(cat.id, { copies: 2 });
    const copies = await copiesOf(b);
    const other = await make("o@t.edu", "S-2");
    await c.login(lib);
    await checkout(c, member.id, copies[0].copy_id);
    await checkout(c, other.id, copies[1].copy_id);
    await c.login(member);
    assert.equal((await c.get("/api/loans/")).body.count, 1);
    const otherLoan = await db("loans").where({ user_id: other.id }).first();
    assert.equal((await c.get(`/api/loans/${otherLoan.id}/`)).status, 404);
  });
});

describe("QR library card", () => {
  test("scan opens the member; a revoked card is rejected", async () => {
    const { lib, member, c } = await base();
    await c.login(member);
    const card = await c.get("/api/me/card/");
    assert.equal(card.status, 200);
    assert.ok(card.body.qr_image.startsWith("data:image/png;base64,"));
    const token = await db("qr_tokens").where({ user_id: member.id }).whereNull("revoked_at").first();
    assert.ok(!token.token.includes(member.library_id)); // random, not the ID
    await c.login(lib);
    let r = await c.post("/api/circulation/scan-member/", { code: `SALMS:${token.token}` });
    assert.equal(r.status, 200);
    assert.equal(r.body.member.library_id, member.library_id);
    assert.equal((await db("loans").count({ n: "*" }).first()).n, 0); // scanning alone creates no loan
    await c.post(`/api/users/${member.id}/reissue-card/`, { reason: "Lost" });
    r = await c.post("/api/circulation/scan-member/", { code: `SALMS:${token.token}` });
    assert.equal(r.status, 400);
    assert.equal(r.body.code, "qr_revoked");
    r = await c.post("/api/circulation/scan-member/", { code: "SALMS:garbage-token-value-that-is-long-enough" });
    assert.equal(r.body.code, "qr_invalid");
  });

  test("a pending member has no card", async () => {
    await base();
    const p = await make("p@t.edu", "S-9", { status: "PENDING" });
    const c = new Client();
    await c.login(p);
    assert.equal((await c.get("/api/me/card/")).status, 403);
  });
});

describe("Digital library", () => {
  async function makeResource(c, lib, access, allowed = false) {
    await c.login(lib);
    const r = await c.form("/api/digital/", {
      title: `${access} doc`, authors: "X", resource_type: "EBOOK", access_level: access, allowed_member_types: allowed ? '["FACULTY"]' : "[]",
    }, { file: [PDF, "a.pdf"] });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.ok(!JSON.stringify(r.body).includes("private_media"));
    return r.body.id;
  }

  test("access levels: public, institution, restricted", async () => {
    const { lib, member, c } = await base();
    const pub = await makeResource(c, lib, "PUBLIC");
    const inst = await makeResource(c, lib, "INSTITUTION");
    const restricted = await makeResource(c, lib, "RESTRICTED", true);
    c.logout();
    assert.equal((await c.get(`/api/digital/${pub}/file/`)).status, 200);
    assert.equal((await c.get(`/api/digital/${inst}/file/`)).status, 401);
    await c.login(member);
    assert.equal((await c.get(`/api/digital/${inst}/file/`)).status, 200);
    assert.equal((await c.get(`/api/digital/${restricted}/file/`)).status, 403);
    const fac = await make("f@t.edu", "F-1", { memberType: "FACULTY" });
    await c.login(fac);
    assert.equal((await c.get(`/api/digital/${restricted}/file/`)).status, 200);
  });

  test("bad uploads are rejected; disabling keeps the record", async () => {
    const { lib, c } = await base();
    await c.login(lib);
    assert.equal((await c.form("/api/digital/", { title: "x", authors: "y" }, { file: [Buffer.from("MZ\x90\x00", "binary"), "evil.pdf"] })).status, 400);
    assert.equal((await c.form("/api/digital/", { title: "x", authors: "y" }, { file: [Buffer.from("MZ"), "run.exe"] })).status, 400);
    const id = await makeResource(c, lib, "PUBLIC");
    await c.post(`/api/digital/${id}/disable/`, { reason: "copyright" });
    assert.ok(await db("digital_resources").where({ id }).first());
    c.logout();
    assert.equal((await c.get(`/api/digital/${id}/file/`)).status, 401);
  });
});

describe("Publications and blog moderation", () => {
  test("a publication is hidden until approved AND published", async () => {
    const { lib, member, c } = await base();
    await c.login(member);
    let r = await c.post("/api/publications/", { title: "My Paper", authors: "M", abstract: "abc", keywords: "k", external_link: "https://example.org/x" });
    const pid = r.body.id;
    assert.equal((await c.post(`/api/publications/${pid}/submit/`, {})).status, 400); // rights not confirmed
    assert.equal((await c.post(`/api/publications/${pid}/submit/`, { rights_confirmed: true })).body.status, "SUBMITTED");
    assert.equal((await c.post(`/api/publications/${pid}/approve/`)).status, 403); // members can't review
    c.logout();
    assert.equal((await c.get("/api/publications/")).body.count, 0);
    await c.login(lib);
    await c.post(`/api/publications/${pid}/approve/`, { message: "Good" });
    c.logout();
    assert.equal((await c.get("/api/publications/")).body.count, 0); // approved but not yet published
    await c.login(lib);
    r = await c.post(`/api/publications/${pid}/publish/`);
    assert.ok(r.body.record_id.startsWith("PUB-"));
    c.logout();
    assert.equal((await c.get("/api/publications/")).body.count, 1);
    assert.ok("bibtex" in (await c.get(`/api/publications/${r.body.record_id}/citation/`)).body);
  });

  test("blog posts need moderation; others cannot edit them", async () => {
    const { lib, member, c } = await base();
    await c.login(member);
    const pid = (await c.post("/api/blog/", { title: "Hello", body: "Text", category: "STORY" })).body.id;
    await c.post(`/api/blog/${pid}/submit/`);
    const other = await make("o@t.edu", "S-2");
    await c.login(other);
    assert.equal((await c.patch(`/api/blog/${pid}/`, { title: "Hacked" })).status, 404);
    c.logout();
    assert.equal((await c.get("/api/blog/")).body.count, 0);
    await c.login(lib);
    await c.post(`/api/blog/${pid}/publish/`);
    c.logout();
    const r = await c.get("/api/blog/");
    assert.equal(r.body.count, 1);
    assert.equal(r.body.results[0].author_name, "M");
    assert.ok(r.body.results[0].published_at);
  });
});

describe("AI assistant", () => {
  afterEach(() => setProviderForTests(null));

  async function setup() {
    const ctx = await base();
    ctx.e = await book(ctx.cat.id, { title: "Electronic Devices and Circuit Theory", keywords: "diodes transistors introductory electronics" });
    await book(ctx.cat.id, { title: "Pride and Prejudice", authors: "Jane Austen", keywords: "novel classic" });
    return ctx;
  }

  test("AI outage falls back to plain search; core features still work", async () => {
    const { member, e, c } = await setup();
    await c.login(member);
    const r = await c.post("/api/assistant/chat/", { message: "I have an electronics exam tomorrow, suggest introductory books" });
    assert.equal(r.status, 200);
    assert.equal(r.body.ai_used, false);
    assert.equal(r.body.recommendations[0].book_id, e.book_id);
    assert.match(r.body.recommendations[0].location, /Floor 1/);
    assert.equal((await c.get("/api/books/", { q: "diodes" })).body.count, 1);
  });

  test("the AI cannot invent books, and personal data is not sent", async () => {
    const { member, e, c } = await setup();
    const prompts = [];
    setProviderForTests({
      name: "gemini",
      async generateJson(system, prompt) {
        prompts.push(prompt);
        if (system.startsWith("You turn")) return { intent: "book_search", keywords: ["electronic", "circuit"] };
        return { answer: "Try these.", recommended: [{ book_id: e.book_id, reason: "intro" }, { book_id: "BK-99999", reason: "made up" }], general_suggestions: ["Practise problems"] };
      },
    });
    await c.login(member);
    const r = await c.post("/api/assistant/chat/", { message: "electronics exam, my email is me@x.com" });
    assert.equal(r.body.ai_used, true);
    assert.deepEqual(r.body.recommendations.map((x) => x.book_id), [e.book_id]);
    assert.equal(r.body.recommendations[0].available_copies, 2);
    assert.ok(prompts.every((p) => !p.includes("me@x.com")));
    assert.ok(prompts.every((p) => !p.includes(member.email) && !p.includes(member.full_name)));
  });

  test("an AI error is handled gracefully", async () => {
    const { member, c } = await setup();
    setProviderForTests({ name: "gemini", async generateJson() { throw new AIUnavailable("rate_limited"); } });
    await c.login(member);
    const r = await c.post("/api/assistant/chat/", { message: "electronic devices" });
    assert.equal(r.status, 200);
    assert.equal(r.body.ai_used, false);
    assert.ok(r.body.recommendations.length);
  });

  test("a pending user cannot use the assistant", async () => {
    await setup();
    const p = await make("p@t.edu", "S-9", { status: "PENDING" });
    const c = new Client();
    await c.login(p);
    assert.equal((await c.post("/api/assistant/chat/", { message: "hi" })).status, 403);
  });
});

describe("Audit log", () => {
  test("entries record actor, action, time and record; only super admins can read them", async () => {
    const { admin, lib, c } = await base();
    await c.login(lib);
    await c.post("/api/categories/", { name: "Law" });
    const log = await audit({ action: "category.created" });
    assert.equal(log.actor_id, lib.id);
    assert.equal(log.entity_type, "Category");
    assert.ok(log.entity_id);
    assert.ok(log.timestamp);
    assert.equal((await c.get("/api/audit-logs/")).status, 403);
    await c.login(admin);
    assert.ok((await c.get("/api/audit-logs/")).body.count >= 1);
  });
});
