// The Express application: middleware + all /api routes.
const crypto = require("crypto");
const express = require("express");
const helmet = require("helmet");
const config = require("./config");
const { authenticate } = require("./lib/auth");
const { errorHandler } = require("./lib/errors");
const { generalLimit } = require("./lib/ratelimit");
const { setupMiddleware } = require("./lib/setup");

/** True when the request carries "Authorization: Bearer <CRON_SECRET>" (sent by Vercel Cron). */
function isCron(req) {
  if (!config.CRON_SECRET) return false;
  const given = Buffer.from(req.get("authorization") || "");
  const expected = Buffer.from(`Bearer ${config.CRON_SECRET}`);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

function createApp() {
  const app = express();
  app.set("trust proxy", config.TRUST_PROXY ? 1 : false);
  app.disable("x-powered-by");
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: false }));
  app.use(express.json({ limit: "1mb" }));
  app.use("/api", setupMiddleware);

  // Daily jobs (FR-CIR-08): reminders and expired holds. Vercel Cron calls this once a day;
  // a Docker install uses the "scheduler" service (scripts/run-daily-jobs.js) instead.
  app.get("/api/cron/daily", async (req, res) => {
    if (!isCron(req)) return res.status(401).json({ detail: "Not authorized." });
    const { expireReservations, sendDueReminders } = require("./modules/circulation/service");
    const expired = await expireReservations();
    const sent = await sendDueReminders();
    res.json({ reminders_sent: sent, holds_expired: expired });
  });

  const api = express.Router();
  api.use(authenticate);
  api.use(generalLimit());
  api.use(require("./modules/core/routes"));
  api.use(require("./modules/accounts/routes"));
  api.use(require("./modules/catalogue/routes"));
  api.use(require("./modules/circulation/routes"));
  api.use(require("./modules/digital/routes"));
  api.use(require("./modules/content/routes"));
  api.use(require("./modules/assistant/routes"));
  api.use((req, res) => res.status(404).json({ detail: "Not found." }));

  app.use("/api", api);
  app.use(errorHandler);
  return app;
}

// Vercel runs the exported Express app directly; `npm start` (src/server.js) uses createApp().
const app = createApp();
app.createApp = createApp;
module.exports = app;
