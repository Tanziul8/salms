// Request rate limits: protects login and the paid AI service from abuse.
const { rateLimit, ipKeyGenerator } = require("express-rate-limit");
const config = require("../config");

function limiter(perMinute, keyByUser = false) {
  if (!config.RATE_LIMITS) return (_req, _res, next) => next();
  return rateLimit({
    windowMs: 60 * 1000,
    limit: perMinute,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    keyGenerator: (req) => (keyByUser && req.user ? `user:${req.user.id}` : ipKeyGenerator(req.ip)),
    handler: (req, res, _next, options) => {
      const wait = Math.ceil((req.rateLimit.resetTime - Date.now()) / 1000) || 60;
      res.status(options.statusCode).json({ detail: `Request was throttled. Expected available in ${wait} seconds.` });
    },
  });
}

module.exports = {
  authLimit: () => limiter(config.RATE_AUTH),
  aiLimit: () => limiter(config.RATE_AI, true),
  // General limit: per user when logged in, per IP otherwise.
  generalLimit: () => {
    if (!config.RATE_LIMITS) return (_req, _res, next) => next();
    const anon = limiter(config.RATE_ANON);
    const user = limiter(config.RATE_USER, true);
    return (req, res, next) => (req.user ? user : anon)(req, res, next);
  },
};
