// Departments are a fixed list; short names are turned into the official ones.   Run:  npm test
const { describe, test } = require("node:test");
const assert = require("node:assert/strict");
const { db, Client, base, PDF } = require("./helpers");
const migration = require("../db/migrations/20261222010000_department_names");

const register = (c, department, n = 1) => c.post("/api/auth/register/", {
  email: `d${n}@t.edu`, full_name: "Dept Test", institutional_id: `D-${n}`, department, password: "Str0ng!Passw0rd",
});

describe("Departments", () => {
  test("the list starts with CSE and anyone can read it", async () => {
    const r = await new Client().get("/api/departments/");
    assert.equal(r.status, 200);
    assert.equal(r.body.departments.length, 13);
    assert.equal(r.body.departments[0], "Computer Science & Engineering");
    assert.equal(r.body.departments[1], "Biochemistry and Biotechnology");
    assert.deepEqual(r.body.offices, ["Central Library", "Administration"]);
  });

  test("registration needs a listed department; short names become the full name", async () => {
    const c = new Client();
    let r = await register(c, "Physics", 1);
    assert.equal(r.status, 400);
    assert.match(JSON.stringify(r.body.department), /Choose a department/);
    r = await register(c, "eee", 2);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal((await db("users").where({ email: "d2@t.edu" }).first()).department, "Electrical & Electronics Engineering");
    r = await register(c, "Pharmacy", 3);
    assert.equal(r.status, 201, JSON.stringify(r.body));
  });

  test("an old name stays until changed, and can only be changed to a listed one", async () => {
    const { member, lib, admin, c } = await base(); // test users were saved with the old short name "EEE"
    await c.login(member);
    let r = await c.patch("/api/me/", { phone: "01700000000", department: "EEE" });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.department, "EEE");
    r = await c.patch("/api/me/", { department: "Rocket Science" });
    assert.equal(r.status, 400);
    r = await c.patch("/api/me/", { department: "Law" });
    assert.equal(r.status, 200);
    assert.equal(r.body.department, "Law");

    // An admin saving another field keeps the old name.
    const staff = new Client();
    await staff.login(admin);
    r = await staff.patch(`/api/users/${lib.id}/`, { full_name: "Lib", department: "EEE" });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    r = await staff.patch(`/api/users/${member.id}/`, { department: "Nowhere" });
    assert.equal(r.status, 400);
  });

  test("publications use the list too, and may leave it blank", async () => {
    const { member, c } = await base();
    await c.login(member);
    const pub = (department) => c.form("/api/publications/", { title: "T", authors: "A", abstract: "Abs", keywords: "k", kind: "PAPER", department }, { file: [PDF, "p.pdf"] });
    assert.equal((await pub("Unknown Dept")).status, 400);
    let r = await pub("cse");
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.department, "Computer Science & Engineering");
    r = await pub("");
    assert.equal(r.status, 201, JSON.stringify(r.body));
  });

  test("the migration turns old short names into official ones", async () => {
    const { member, lib } = await base();
    await db("users").where({ id: member.id }).update({ department: "cse" });
    await db("users").where({ id: lib.id }).update({ department: "Library" });
    await db("users").whereNotIn("id", [member.id, lib.id]).update({ department: "Physics" });
    await migration.up(db);
    assert.equal((await db("users").where({ id: member.id }).first()).department, "Computer Science & Engineering");
    assert.equal((await db("users").where({ id: lib.id }).first()).department, "Central Library");
    // Unknown names are left for staff to fix.
    assert.ok(await db("users").where({ department: "Physics" }).first());
  });
});
