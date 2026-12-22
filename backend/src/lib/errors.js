// HTTP errors. Bodies use the same shape the frontend expects:
//   {"detail": "message"}               for general errors
//   {"field": ["message", ...], ...}    for form validation errors

class ApiError extends Error {
  constructor(status, body) {
    super(typeof body === "string" ? body : body?.detail || "Error");
    this.status = status;
    this.body = typeof body === "string" ? { detail: body } : body;
  }
}

const badRequest = (body) => new ApiError(400, body);
const notAuthenticated = (msg = "Authentication credentials were not provided.") => new ApiError(401, { detail: msg });
const forbidden = (msg = "You do not have permission to perform this action.") => new ApiError(403, { detail: msg });
const notFound = (msg = "Not found.") => new ApiError(404, { detail: msg });
const conflict = (body) => new ApiError(409, body);

/** Business-rule failure at the circulation desk: {"detail": ..., "code": ...} with HTTP 400. */
const circulationError = (message, code = "circulation_error") => new ApiError(400, { detail: message, code });

function errorHandler(err, req, res, _next) {
  if (err instanceof ApiError) {
    if (err.status === 401) res.set("WWW-Authenticate", 'Bearer realm="api"');
    return res.status(err.status).json(err.body);
  }
  if (err.type === "entity.parse.failed") return res.status(400).json({ detail: "JSON parse error." });
  if (err.code === "LIMIT_FILE_SIZE") return res.status(400).json({ file: [`File is too large. Maximum is ${require("../config").MAX_UPLOAD_MB} MB.`] });
  if (err.name === "MulterError") return res.status(400).json({ file: [err.message] });
  console.error(err);
  return res.status(500).json({ detail: "Server error. Please try again." });
}

module.exports = { ApiError, badRequest, notAuthenticated, forbidden, notFound, conflict, circulationError, errorHandler };
