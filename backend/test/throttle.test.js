// Rate limiting runs in its own file (its own process) with limits switched on.
process.env.RATE_LIMITS = "on";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Client } = require("./helpers");

test("login is rate limited", async () => {
  const c = new Client();
  const codes = [];
  for (let i = 0; i < 12; i++) codes.push((await c.post("/api/auth/login/", { email: "x@t.edu", password: "wrong" })).status);
  assert.ok(codes.includes(429), String(codes));
});
