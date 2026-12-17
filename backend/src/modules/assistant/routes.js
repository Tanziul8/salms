// AI book assistant endpoints.
const express = require("express");
const { db } = require("../../db");
const { badRequest } = require("../../lib/errors");
const { requireApproved, requireCap } = require("../../lib/auth");
const { aiLimit } = require("../../lib/ratelimit");
const { getProvider } = require("./providers");
const { chat } = require("./service");

const router = express.Router();

router.post("/assistant/chat", requireApproved, aiLimit(), async (req, res) => {
  const message = req.body?.message;
  const history = req.body?.history;
  if (typeof message !== "string" || !message.trim()) throw badRequest({ message: ["This field may not be blank."] });
  if (message.length > 1000) throw badRequest({ message: ["Ensure this field has no more than 1000 characters."] });
  if (history !== undefined && (!Array.isArray(history) || history.length > 12)) throw badRequest({ history: ["Send at most 12 earlier messages."] });
  res.json(await chat(req.user, message, history || []));
});

router.get("/assistant/status", requireApproved, (req, res) => res.json({ ai_configured: getProvider().name !== "none" }));

// FR-AI-10: totals for staff. No chat text is stored, so none can be shown.
router.get("/assistant/metrics", requireCap("reports.view"), async (req, res) => {
  const days = parseInt(req.query.days, 10) || 30;
  const since = new Date(Date.now() - days * 86400000);
  const base = () => db("ai_usage_logs").where("created_at", ">=", since);
  const agg = await base().select(
    db.raw("COUNT(*) AS total"),
    db.raw("SUM(CASE WHEN ai_used = ? THEN 1 ELSE 0 END) AS ai_used", [true]),
    db.raw("AVG(latency_ms) AS avg_latency"),
    db.raw("AVG(results_found) AS avg_results"),
    db.raw("SUM(CASE WHEN outcome = 'no_results' THEN 1 ELSE 0 END) AS no_results"),
    db.raw("SUM(ungrounded_ids_dropped) AS ungrounded_dropped"),
  ).first();
  const outcomes = await base().select("outcome").count({ n: "*" }).groupBy("outcome").orderBy("n", "desc");
  const num = (v) => (v === null || v === undefined ? null : Number(v));
  res.json({
    total: num(agg.total) || 0,
    ai_used: num(agg.ai_used) || 0,
    avg_latency: num(agg.avg_latency),
    avg_results: num(agg.avg_results),
    no_results: num(agg.no_results) || 0,
    outcomes: outcomes.map((o) => ({ outcome: o.outcome, n: Number(o.n) })),
    ungrounded_dropped: num(agg.ungrounded_dropped) || 0,
  });
});

module.exports = router;
