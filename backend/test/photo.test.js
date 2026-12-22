// Profile photos: upload, who may see them, checks, replace/remove, staff removal.   Run:  npm test
const fs = require("fs");
const path = require("path");
const { describe, test } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { db, Client, make, base } = require("./helpers");
const { createApp } = require("../src/app");
const config = require("../src/config");

const app = createApp();
// Enough for the content check: a JPEG starts with FF D8 FF.
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("fake jpeg body"), Buffer.from([0xff, 0xd9])]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("png body")]);

/** PUT /me/photo as multipart, the way the website sends it. */
const upload = (c, buf, name = "photo.jpg") =>
  c.auth(request(app).put("/api/me/photo/")).attach("photo", buf, name);
const del = (c, url) => c.auth(request(app).delete(url));
const stored = (rel) => path.join(config.PRIVATE_MEDIA_ROOT, rel);
const fileGone = async (rel) => {
  for (let i = 0; i < 20 && fs.existsSync(stored(rel)); i++) await new Promise((r) => setTimeout(r, 25));
  return !fs.existsSync(stored(rel));
};

describe("Profile photo", () => {
  test("a member uploads a photo; it shows on their account and card", async () => {
    const { member, c } = await base();
    await c.login(member);
    let r = await upload(c, JPG);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.match(r.body.photo_url, new RegExp(`^/users/${member.id}/photo\\?v=\\d+$`));

    r = await c.get("/api/me/");
    assert.ok(r.body.photo_url);
    r = await c.get("/api/me/card/");
    assert.equal(r.body.photo_url, (await c.get("/api/me/")).body.photo_url);

    r = await c.get(`/api/users/${member.id}/photo/`).buffer(true).parse((res, cb) => { const d = []; res.on("data", (x) => d.push(x)); res.on("end", () => cb(null, Buffer.concat(d))); });
    assert.equal(r.status, 200);
    assert.equal(r.headers["content-type"], "image/jpeg");
    assert.match(r.headers["cache-control"], /^private/);
    assert.ok(r.body.equals(JPG));
    assert.ok(await db("audit_logs").where({ action: "user.photo_changed", actor_id: member.id }).first());
  });

  test("only the member and library staff can see it", async () => {
    const { member, lib, c } = await base();
    const other = await make("other@t.edu", "S-2");
    await c.login(member);
    await upload(c, JPG);
    const url = `/api/users/${member.id}/photo/`;

    const guest = new Client();
    assert.equal((await guest.get(url)).status, 401);
    const peer = new Client();
    await peer.login(other);
    assert.equal((await peer.get(url)).status, 403);

    const staff = new Client();
    await staff.login(lib);
    assert.equal((await staff.get(url)).status, 200);
    // The lending desk sees it after scanning the member.
    const scan = await staff.post("/api/circulation/scan-member/", { code: member.library_id });
    assert.equal(scan.status, 200, JSON.stringify(scan.body));
    assert.ok(scan.body.member.photo_url);
    // A member without a photo: no address, and the photo route says not found.
    assert.equal((await staff.get(`/api/users/${other.id}/photo/`)).status, 404);
    assert.equal((await staff.get(`/api/users/${other.id}/`)).body.photo_url, null);
  });

  test("wrong type, fake content, too large or missing files are refused", async () => {
    const { member, c } = await base();
    await c.login(member);
    let r = await upload(c, Buffer.from("GIF89a...."), "me.gif");
    assert.equal(r.status, 400);
    assert.match(JSON.stringify(r.body), /not allowed/);
    r = await upload(c, Buffer.from("this is not an image"), "me.jpg");
    assert.equal(r.status, 400);
    assert.match(JSON.stringify(r.body), /does not look like/);
    r = await upload(c, Buffer.concat([JPG, Buffer.alloc(2 * 1024 * 1024 + 10)]), "big.jpg");
    assert.equal(r.status, 400);
    assert.match(JSON.stringify(r.body), /Maximum is 2 MB/);
    r = await c.auth(request(app).put("/api/me/photo/")).field("x", "1");
    assert.equal(r.status, 400);
    assert.match(JSON.stringify(r.body), /Choose a photo/);
    assert.equal((await db("users").where({ id: member.id }).first()).photo, null);
  });

  test("replacing deletes the old file; removing clears the photo", async () => {
    const { member, c } = await base();
    await c.login(member);
    await upload(c, JPG);
    const first = (await db("users").where({ id: member.id }).first()).photo;
    assert.ok(fs.existsSync(stored(first)));

    const r = await upload(c, PNG, "new.png");
    assert.equal(r.status, 200);
    const second = (await db("users").where({ id: member.id }).first()).photo;
    assert.notEqual(second, first);
    assert.ok(second.endsWith(".png"));
    assert.ok(await fileGone(first), "old photo file should be deleted");

    const d = await del(c, "/api/me/photo/");
    assert.equal(d.status, 200);
    assert.equal(d.body.photo_url, null);
    assert.ok(await fileGone(second));
    assert.equal((await c.get(`/api/users/${member.id}/photo/`)).status, 404);
  });

  test("staff can remove an unsuitable photo; the member is told why", async () => {
    const { member, lib, c } = await base();
    await c.login(member);
    await upload(c, JPG);
    // Members cannot remove other people's photos.
    assert.equal((await c.post(`/api/users/${member.id}/remove-photo/`, {})).status, 403);

    const staff = new Client();
    await staff.login(lib);
    const r = await staff.post(`/api/users/${member.id}/remove-photo/`, { reason: "Not a photo of you" });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.photo_url, null);
    const note = await db("notifications").where({ user_id: member.id }).orderBy("id", "desc").first();
    assert.match(note.message, /removed your profile photo: Not a photo of you/);
    const log = await db("audit_logs").where({ action: "user.photo_removed", actor_id: lib.id }).first();
    assert.ok(log);
    assert.match(JSON.stringify(log), /Not a photo of you/);
    // Nothing left to remove.
    assert.equal((await staff.post(`/api/users/${member.id}/remove-photo/`, {})).status, 400);
  });
});
