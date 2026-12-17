// The Express application: middleware + all /api routes.
const express = require("express");
const helmet = require("helmet");
const config = require("./config");
const { authenticate } = require("./lib/auth");
const { errorHandler } = require("./lib/errors");
const { generalLimit } = require("./lib/ratelimit");

function createApp() {
  const app = express();
  app.set("trust proxy", config.TRUST_PROXY ? 1 : false);
  app.disable("x-powered-by");
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: false }));
  app.use(express.json({ limit: "1mb" }));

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

module.exports = { createApp };
