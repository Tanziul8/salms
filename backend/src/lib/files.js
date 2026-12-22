// Upload checks (FR-DL-08, NFR-12) and safe file streaming (FR-DL-06).
// Files are saved outside any public folder under random names and are only
// sent to the browser by routes that check permissions first.
// Storage: a private Vercel Blob store when one is connected (Vercel has no
// writable disk), otherwise the PRIVATE_MEDIA_ROOT folder on disk.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const net = require("net");
const { Readable } = require("stream");
const multer = require("multer");
const config = require("../config");
const { badRequest } = require("./errors");

/** Multipart parser: keeps the upload in memory until it passes the checks. */
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.MAX_UPLOAD_MB * 1024 * 1024 + 1, files: 2 },
});
/** Accept multipart forms (with files) as well as JSON on the same route. */
const multipart = (req, res, next) => (req.is("multipart/form-data") ? upload.any()(req, res, next) : next());
const fileField = (req, name) => (req.files || []).find((f) => f.fieldname === name) || null;

// Leading bytes ("magic numbers") each type must start with.
const MAGIC = {
  pdf: [Buffer.from("%PDF")],
  epub: [Buffer.from("PK\x03\x04", "binary")],
  docx: [Buffer.from("PK\x03\x04", "binary")],
  pptx: [Buffer.from("PK\x03\x04", "binary")],
  jpg: [Buffer.from([0xff, 0xd8, 0xff])],
  jpeg: [Buffer.from([0xff, 0xd8, 0xff])],
  png: [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
  webp: [Buffer.from("RIFF")],
};

const extOf = (name) => path.extname(name || "").toLowerCase().replace(".", "");

/** A ZIP-based file (docx/pptx/epub) must contain the ZIP end-of-directory record. */
function looksLikeZip(buf) {
  const tail = buf.subarray(Math.max(0, buf.length - 66000));
  return tail.includes(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
}

/** Check type, size and content. Returns the extension. Throws 400 with a clear message. */
async function validateUpload(file, allowedExts, maxMb = config.MAX_UPLOAD_MB) {
  maxMb = Math.min(maxMb, config.MAX_UPLOAD_MB);
  const ext = extOf(file.originalname);
  const fail = (msg) => { throw badRequest({ [file.fieldname || "file"]: [msg] }); };
  if (!allowedExts.includes(ext)) fail(`File type .${ext || "?"} is not allowed. Allowed: ${allowedExts.join(", ")}.`);
  if (file.size > maxMb * 1024 * 1024) fail(`File is too large (${Math.floor(file.size / 1048576)} MB). Maximum is ${maxMb} MB.`);
  if (file.size === 0) fail("File is empty.");
  const buf = file.buffer;
  if (MAGIC[ext] && !MAGIC[ext].some((m) => buf.subarray(0, m.length).equals(m))) fail(`The file content does not look like a real .${ext} file.`);
  if (["docx", "pptx", "epub"].includes(ext) && !looksLikeZip(buf)) fail(`The .${ext} file is corrupted.`);
  if (ext === "txt") {
    try { new TextDecoder("utf-8", { fatal: true }).decode(buf.subarray(0, 65536)); } catch { fail("Text files must be UTF-8."); }
  }
  await scanForMalware(buf, fail);
  return ext;
}

/** Optional ClamAV scan (set CLAMAV_HOST). Skipped when no scanner is configured. */
function scanForMalware(buf, fail) {
  if (!config.CLAMAV_HOST) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host: config.CLAMAV_HOST, port: config.CLAMAV_PORT });
    let reply = "";
    sock.setTimeout(30000);
    sock.on("connect", () => {
      sock.write("zINSTREAM\0");
      for (let i = 0; i < buf.length; i += 65536) {
        const chunk = buf.subarray(i, i + 65536);
        const len = Buffer.alloc(4);
        len.writeUInt32BE(chunk.length);
        sock.write(Buffer.concat([len, chunk]));
      }
      sock.write(Buffer.alloc(4));
    });
    sock.on("data", (d) => { reply += d.toString(); });
    sock.on("end", () => {
      if (reply.includes("FOUND")) {
        try { fail("The file was flagged by the virus scanner and was rejected."); } catch (e) { return reject(e); }
      }
      resolve();
    });
    const unavailable = () => { try { fail("Virus scanner is unavailable; upload refused. Try again later."); } catch (e) { reject(e); } sock.destroy(); };
    sock.on("timeout", unavailable);
    sock.on("error", unavailable);
  });
}

const blob = () => require("@vercel/blob");
const PRIVATE = { access: "private" };

/** Save under a random name. Returns the stored path ("prefix/name.ext"), the same form for disk and Blob. */
async function saveFile(prefix, buffer, ext) {
  const rel = `${prefix}/${crypto.randomUUID().replace(/-/g, "")}.${ext || "bin"}`;
  if (config.USE_BLOB) {
    await blob().put(rel, buffer, { ...PRIVATE, contentType: MIME[ext] || "application/octet-stream", addRandomSuffix: false });
    return rel;
  }
  const full = path.join(config.PRIVATE_MEDIA_ROOT, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, buffer);
  return rel;
}

/** Remove a stored file in the background; a failure is logged, never thrown. */
function deleteFile(rel) {
  if (!rel) return;
  if (config.USE_BLOB) {
    blob().del(rel).catch((e) => console.error("Could not delete stored file:", e.message));
    return;
  }
  fs.rm(path.join(config.PRIVATE_MEDIA_ROOT, rel), { force: true }, () => {});
}

const MIME = {
  pdf: "application/pdf", epub: "application/epub+zip", txt: "text/plain; charset=utf-8",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
};

/** Send a stored file to the browser after the caller has checked permissions. */
async function streamFile(res, rel, downloadName, asAttachment, cacheControl = "private, no-store") {
  let body;
  if (config.USE_BLOB) {
    const found = await blob().get(rel, { ...PRIVATE, useCache: false });
    if (!found?.stream) return res.status(404).json({ detail: "File not found." });
    body = Readable.fromWeb(found.stream);
  } else {
    const full = path.resolve(config.PRIVATE_MEDIA_ROOT, rel);
    if (!full.startsWith(path.resolve(config.PRIVATE_MEDIA_ROOT)) || !fs.existsSync(full)) {
      return res.status(404).json({ detail: "File not found." });
    }
    body = fs.createReadStream(full);
  }
  const safeName = String(downloadName).replace(/["\r\n]/g, "");
  res.set({
    "Content-Type": MIME[extOf(safeName)] || MIME[extOf(rel)] || "application/octet-stream",
    "Content-Disposition": `${asAttachment ? "attachment" : "inline"}; filename="${safeName.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(safeName)}`,
    "Cache-Control": cacheControl,
    "X-Content-Type-Options": "nosniff",
  });
  body.pipe(res);
}

module.exports = { multipart, fileField, validateUpload, saveFile, deleteFile, streamFile, extOf };
