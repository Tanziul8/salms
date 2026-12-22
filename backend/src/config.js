// All settings come from environment variables (NFR-08). See ../.env.example.
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env"), quiet: true });

const bool = (name, def = false) => ["1", "true", "yes", "on"].includes(String(process.env[name] ?? def).toLowerCase());
const int = (name, def) => parseInt(process.env[name] ?? def, 10);
const list = (name, def) => String(process.env[name] ?? def).split(",").map((s) => s.trim()).filter(Boolean);

const DEBUG = bool("DEBUG", false);
// Running on Vercel (serverless): no writable disk, 4.5 MB request limit.
const ON_VERCEL = Boolean(process.env.VERCEL);
let SECRET_KEY = process.env.SECRET_KEY || "";
if (!SECRET_KEY) {
  if (DEBUG || process.env.NODE_ENV === "test") SECRET_KEY = "dev-only-insecure-key-change-me-0123456789abcdef";
  else throw new Error("SECRET_KEY must be set when DEBUG is off");
}

module.exports = {
  DEBUG,
  ON_VERCEL,
  SECRET_KEY,
  PORT: int("PORT", 8000),
  // DATABASE_URL, or POSTGRES_URL as set by some hosted Postgres integrations.
  DATABASE_URL: process.env.DATABASE_URL || process.env.POSTGRES_URL || "postgres://salms:salms@localhost:5432/salms",
  // Connections per server instance. Serverless instances are many and short-lived, so keep them few there.
  DB_POOL_MAX: int("DB_POOL_MAX", ON_VERCEL ? 3 : 10),
  // On start: create/upgrade tables, then optionally create the first admin and demo data (see lib/setup.js).
  AUTO_MIGRATE: bool("AUTO_MIGRATE", ON_VERCEL),
  ADMIN_EMAIL: process.env.ADMIN_EMAIL || "",
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || "",
  SEED_DEMO: bool("SEED_DEMO", false),
  // Vercel Cron sends "Authorization: Bearer <CRON_SECRET>" to /api/cron/daily.
  CRON_SECRET: process.env.CRON_SECRET || "",
  TIME_ZONE: process.env.TIME_ZONE || "Asia/Dhaka",
  FRONTEND_URL: process.env.FRONTEND_URL || "http://localhost:3000",
  TRUST_PROXY: bool("TRUST_PROXY", true),

  // FR-REG-06: session expiry
  JWT_ACCESS_MINUTES: int("JWT_ACCESS_MINUTES", 30),
  JWT_REFRESH_HOURS: int("JWT_REFRESH_HOURS", 24),

  // Rate limits (requests per minute). RATE_LIMITS=off disables them (used by the tests).
  RATE_LIMITS: process.env.RATE_LIMITS !== "off",
  RATE_ANON: int("RATE_ANON_PER_MIN", 60),
  RATE_USER: int("RATE_USER_PER_MIN", 300),
  RATE_AUTH: int("RATE_AUTH_PER_MIN", 10),
  RATE_AI: int("AI_RATE_PER_MIN", 10),

  // Email: "console" prints messages to the log; "smtp" sends them.
  EMAIL_MODE: process.env.EMAIL_MODE || "console",
  EMAIL_HOST: process.env.EMAIL_HOST || "",
  EMAIL_PORT: int("EMAIL_PORT", 587),
  EMAIL_USER: process.env.EMAIL_USER || "",
  EMAIL_PASSWORD: process.env.EMAIL_PASSWORD || "",
  EMAIL_SECURE: bool("EMAIL_SECURE", false),
  DEFAULT_FROM_EMAIL: process.env.DEFAULT_FROM_EMAIL || "library@example.edu",

  // Uploads (FR-DL-06/08, NFR-12). Files live outside any public folder.
  PRIVATE_MEDIA_ROOT: process.env.PRIVATE_MEDIA_ROOT || path.join(__dirname, "..", "private_media"),
  // Vercel rejects request bodies over 4.5 MB before they reach the app, so 4 MB is the most there.
  MAX_UPLOAD_MB: ON_VERCEL ? Math.min(int("MAX_UPLOAD_MB", 4), 4) : int("MAX_UPLOAD_MB", 25),
  // Uploaded files go to a private Vercel Blob store when one is connected to the project.
  USE_BLOB: Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID),
  ALLOWED_DOCUMENT_EXTENSIONS: list("ALLOWED_DOCUMENT_EXTENSIONS", "pdf,epub,docx,pptx,txt"),
  ALLOWED_IMAGE_EXTENSIONS: ["jpg", "jpeg", "png", "webp"],
  CLAMAV_HOST: process.env.CLAMAV_HOST || "",
  CLAMAV_PORT: int("CLAMAV_PORT", 3310),

  // AI assistant (SRS 7.1)
  AI_PROVIDER: process.env.AI_PROVIDER || "gemini",
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || "",
  GEMINI_MODEL: process.env.GEMINI_MODEL || "gemini-2.5-flash",
  AI_TIMEOUT_SECONDS: parseFloat(process.env.AI_TIMEOUT_SECONDS || "20"),
};
