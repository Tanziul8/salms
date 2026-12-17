// Dates in the library's own time zone (TIME_ZONE, default Asia/Dhaka).
// Due dates are calendar dates ("YYYY-MM-DD"); events are stored as UTC timestamps.
const { TIME_ZONE } = require("../config");

const pad = (n) => String(n).padStart(2, "0");

/** "YYYY-MM-DD" of an instant, in the library's time zone. */
function localDate(when = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(when));
  const get = (t) => parts.find((p) => p.type === t).value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Add days to a "YYYY-MM-DD" date. */
function addDays(dateStr, days) {
  const d = new Date(dateStr + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Whole days from date a to date b (b - a). */
function daysBetween(a, b) {
  return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
}

/** Minutes the library's time zone is ahead of UTC at a given instant. */
function tzOffsetMinutes(at) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at);
  const get = (t) => Number(parts.find((p) => p.type === t).value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - at.getTime()) / 60000);
}

/** The UTC instant at which a local calendar day starts. */
function startOfLocalDay(dateStr) {
  const guess = new Date(dateStr + "T00:00:00Z");
  return new Date(guess.getTime() - tzOffsetMinutes(guess) * 60000);
}

/** First instant AFTER a local calendar day (for "to" filters). */
function endOfLocalDay(dateStr) {
  return startOfLocalDay(addDays(dateStr, 1));
}

const isDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

/** "17 Dec 2026" */
function prettyDate(dateStr) {
  const d = new Date(dateStr + "T00:00:00Z");
  return `${pad(d.getUTCDate())} ${d.toLocaleString("en-GB", { month: "short", timeZone: "UTC" })} ${d.getUTCFullYear()}`;
}

/** Timestamps as ISO strings in API responses. */
const iso = (v) => (v ? new Date(v).toISOString() : null);

module.exports = { localDate, addDays, daysBetween, startOfLocalDay, endOfLocalDay, isDate, prettyDate, iso };
