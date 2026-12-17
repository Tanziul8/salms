// Catalogue-grounded book discovery (FR-AI-01..10, use case 4.3).
//
// Flow: clean the message -> (optional) AI suggests search terms -> search OUR catalogue
// -> (optional) AI writes an answer choosing ONLY from the books found
// -> the server re-checks every recommended ID and fills title/availability/location from the database.
const { db, icontains } = require("../../db");
const { loadSettings } = require("../../lib/settings");
const { location, booksQuery, categoriesFor } = require("../catalogue/service");
const { AIUnavailable, DisabledProvider, getProvider } = require("./providers");

const STOPWORDS = new Set(`a about above after again all am an and any are as at be because been before being below between both but by can
could did do does doing down during each few for from further had has have having he her here hers him his how i if in
into is it its itself just me more most my myself no nor not now of off on once only or other our ours out over own
please same she should so some such than that the their them then there these they this those through to too under
until up very was we were what when where which while who whom why will with would you your yours book books
suggest recommend recommendation need want find looking look give tell show help get some any good best tomorrow
today exam exams test next week library available read reading study studying learn learning prepare preparing
introductory beginner beginners basic basics intro advanced`.split(/\s+/));

// Level words are not search terms on their own, but they boost matching books.
const LEVEL_WORDS = { introductory: "introduct", intro: "introduct", beginner: "beginner", beginners: "beginner", basic: "basic", basics: "basic", fundamentals: "fundamental", advanced: "advanced" };

function levelTerms(message) {
  const words = new Set(String(message).toLowerCase().match(/[a-z]+/g) || []);
  return [...new Set(Object.entries(LEVEL_WORDS).filter(([k]) => words.has(k)).map(([, v]) => v))].sort();
}

const AI_DISCLAIMER = "AI-generated suggestions can be wrong. Book details and availability come from the library catalogue; please verify study advice with your teacher.";

/** FR-AI-08: remove things that must never reach the AI provider. */
function sanitize(message) {
  return String(message || "").slice(0, 1000)
    .replace(/SALMS:\S+/g, "[card]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]")
    .replace(/\+?\d[\d\s-]{7,}\d/g, "[number]")
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, "[token]")
    .trim();
}

function stem(word) {
  for (const [suffix, repl] of [["ies", "y"], ["ing", ""], ["ics", "ic"], ["es", "e"], ["s", ""]]) {
    if (word.endsWith(suffix) && word.length - suffix.length >= 4) return word.slice(0, -suffix.length) + repl;
  }
  return word;
}

/** Search words from a sentence, without filler words. */
function localTerms(message) {
  const words = String(message).toLowerCase().match(/[a-z][a-z+#.-]{1,}/g) || [];
  const seen = new Set(), out = [];
  for (let w of words) {
    w = w.replace(/^[.-]+|[.-]+$/g, "");
    if (w.length < 3 || STOPWORDS.has(w)) continue;
    const s = stem(w);
    if (!seen.has(s)) { seen.add(s); out.push(s); }
  }
  return out.slice(0, 10);
}

const FIELD_WEIGHTS = [["title", 5], ["keywords", 3], ["category", 3], ["authors", 2], ["description", 1]];

/** Keyword retrieval with field-weighted scoring over the catalogue. */
async function retrieve(terms, { boostTerms = [], limit = 8 } = {}) {
  terms = terms.filter(Boolean);
  if (!terms.length) return [];
  const q = booksQuery().where("book_titles.is_archived", false).where((w) => {
    for (const t of terms) {
      icontains(w, "book_titles.title", t, true);
      icontains(w, "book_titles.keywords", t, true);
      icontains(w, "book_titles.description", t, true);
      icontains(w, "book_titles.authors", t, true);
      w.orWhereExists(function () {
        this.select(1).from("book_title_categories as btc").join("categories as cat", "cat.id", "btc.category_id").whereRaw("btc.book_title_id = book_titles.id");
        icontains(this, "cat.name", t);
      });
    }
  }).limit(300);
  const books = await q;
  const cats = await categoriesFor(books.map((b) => b.id));
  const scored = books.map((b) => {
    b.category_names = cats[b.id].map((c) => c.name);
    const fields = {
      title: b.title.toLowerCase(), keywords: (b.keywords || "").toLowerCase(), category: b.category_names.join(" ").toLowerCase(),
      authors: b.authors.toLowerCase(), description: (b.description || "").toLowerCase(),
    };
    let score = 0, matched = 0;
    for (const t of terms) {
      let hit = false;
      for (const [f, w] of FIELD_WEIGHTS) if (fields[f].includes(t)) { score += w; hit = true; }
      if (hit) matched++;
    }
    for (const t of boostTerms) if (["category", "keywords", "title", "description"].some((f) => fields[f].includes(t))) score += 2;
    score *= 1 + matched / terms.length; // reward matching more of the question
    if (Number(b.available_copies)) score += 1.5;
    return [score, b];
  });
  scored.sort((a, b) => b[0] - a[0] || a[1].title.localeCompare(b[1].title));
  return scored.slice(0, limit).map(([, b]) => b);
}

/** A result card. Everything here comes from the database, never from the AI (FR-AI-04/05). */
async function bookCard(b, reason = "") {
  const copy = (await db("book_copies").where({ book_title_id: b.id, status: "AVAILABLE" }).orderBy("copy_number").first())
    || (await db("book_copies").where({ book_title_id: b.id }).whereNot("status", "ARCHIVED").orderBy("copy_number").first());
  const available = Number(b.available_copies), total = Number(b.total_copies);
  return {
    id: b.id, book_id: b.book_id, title: b.title, authors: b.authors, edition: b.edition,
    categories: b.category_names || [], available_copies: available, total_copies: total,
    availability: available ? `${available} of ${total} available` : total ? "All copies on loan" : "No physical copies",
    location: copy ? location(copy) : null, url: `/catalogue/${b.id}`, reason,
  };
}

async function libraryFacts() {
  const s = await loadSettings();
  const policies = await db("loan_policies").orderBy("member_type");
  const title = (t) => t.charAt(0) + t.slice(1).toLowerCase();
  const rules = policies.map((p) => `${title(p.member_type)}: up to ${p.max_loans} books for ${p.loan_days} days, ${p.max_renewals} renewals`).join("; ");
  const fine = s.fines_enabled ? `Overdue fine ${s.fine_per_day} ${s.currency}/day (max ${s.max_fine_per_loan})` : "No overdue fines";
  return `Library: ${s.library_name}. Loan rules: ${rules || "set by the library"}. ${fine}. Reservations ${s.reservations_enabled ? "on" : "off"}.`;
}

const SYSTEM_EXPAND = `You turn a library user's request into catalogue search terms.
Return JSON: {"intent": "book_search" | "library_question" | "other", "keywords": [up to 8 short lowercase search terms: the subject, synonyms and closely related topics]}.
Do not include names of people or any personal data.`;

const SYSTEM_ANSWER = `You are the book discovery assistant of a university library.
Rules:
1. Recommend ONLY books from CATALOGUE_RESULTS, referring to them by their "book_id". Never invent books, authors, availability or locations.
2. If none of the results fit, say clearly that the catalogue has no matching book; you may suggest better search terms.
3. General study advice is allowed but must go in "general_suggestions", never mixed with catalogue facts.
4. Answer library-rule questions only from LIBRARY_FACTS.
5. Be concise and friendly (max ~120 words in "answer").
Return JSON: {"answer": string, "recommended": [{"book_id": string, "reason": string}], "general_suggestions": [string], "search_terms": [string]}`;

async function chat(user, message, history = [], { useAi = true } = {}) {
  const started = Date.now();
  const provider = useAi ? getProvider() : new DisabledProvider();
  const clean = sanitize(message);
  if (!clean) return { answer: "Please type a question.", recommendations: [], ai_used: false };

  // FR-AI-09: the user's declared subjects, only if they allow it.
  let prefsText = "", boost = [];
  const pref = user ? await db("user_preferences").where({ user_id: user.id }).first() : null;
  if (pref && pref.use_for_ai) {
    prefsText = `${pref.preferred_subjects}; ${pref.interests}`.replace(/^[;\s]+|[;\s]+$/g, "");
    boost = localTerms(prefsText);
  }

  let terms = localTerms(clean);
  boost = boost.concat(levelTerms(clean));
  let aiOk = true, outcome = "ok", intent = "book_search";
  try {
    const expanded = await provider.generateJson(SYSTEM_EXPAND, `Request: ${clean}`);
    intent = expanded.intent || "book_search";
    const extra = (Array.isArray(expanded.keywords) ? expanded.keywords : []).filter((k) => typeof k === "string").map((k) => stem(k.toLowerCase().trim()));
    terms = [...new Set(terms.concat(extra.filter((k) => k && !STOPWORDS.has(k))))].slice(0, 12);
  } catch (e) {
    if (!(e instanceof AIUnavailable)) throw e;
    aiOk = false;
    outcome = e.reason;
  }

  const books = await retrieve(terms, { boostTerms: boost });
  const byCode = new Map(books.map((b) => [b.book_id, b]));

  let answer = "", recommendations = [], suggestions = [], dropped = 0;
  if (aiOk) {
    const records = books.map((b) => ({
      book_id: b.book_id, title: b.title, authors: b.authors, edition: b.edition, categories: b.category_names,
      description: (b.description || "").slice(0, 300), available_copies: Number(b.available_copies),
    }));
    const convo = (Array.isArray(history) ? history : []).slice(-6).map((h) => `${h?.role || "user"}: ${sanitize(String(h?.text || "")).slice(0, 400)}`).join("\n");
    const prompt = `LIBRARY_FACTS: ${await libraryFacts()}\n`
      + (prefsText ? `USER_DECLARED_SUBJECTS: ${sanitize(prefsText)}\n` : "")
      + (convo ? `EARLIER_CONVERSATION:\n${convo}\n` : "")
      + `CATALOGUE_RESULTS: ${JSON.stringify(records)}\n\nUSER_REQUEST: ${clean}`;
    try {
      const out = await provider.generateJson(SYSTEM_ANSWER, prompt);
      answer = String(out.answer || "").trim();
      for (const rec of (Array.isArray(out.recommended) ? out.recommended : []).slice(0, 6)) {
        const code = String(rec?.book_id || "").trim().toUpperCase();
        if (byCode.has(code)) { // grounding check: anything we did not retrieve is dropped
          recommendations.push(await bookCard(byCode.get(code), String(rec.reason || "").slice(0, 200)));
          byCode.delete(code);
        } else dropped++;
      }
      suggestions = (Array.isArray(out.general_suggestions) ? out.general_suggestions : []).slice(0, 4).map((s) => String(s).slice(0, 200));
    } catch (e) {
      if (!(e instanceof AIUnavailable)) throw e;
      aiOk = false;
      outcome = e.reason;
    }
  }

  if (!aiOk) {
    // FR-AI-07: graceful fallback to plain catalogue search.
    recommendations = [];
    for (const b of books.slice(0, 6)) recommendations.push(await bookCard(b));
    byCode.clear();
    answer = recommendations.length
      ? `The AI assistant is unavailable right now, so here are catalogue matches for: ${terms.slice(0, 6).join(", ")}.`
      : "The AI assistant is unavailable right now, and a plain catalogue search found no matching books.";
  } else if (!recommendations.length && !books.length) {
    outcome = "no_results";
    if (!answer) answer = "I couldn't find matching books in our catalogue.";
  }

  const otherMatches = [];
  if (aiOk) for (const b of [...byCode.values()].slice(0, 4)) otherMatches.push(await bookCard(b));

  await db("ai_usage_logs").insert({
    user_id: user?.id ?? null, created_at: new Date(), provider: provider.name, ai_used: aiOk, outcome,
    latency_ms: Date.now() - started, results_found: books.length, recommendations_shown: recommendations.length,
    ungrounded_ids_dropped: dropped, prompt_chars: clean.length,
  });
  return {
    answer,
    intent,
    recommendations,
    other_matches: otherMatches,
    general_suggestions: suggestions,
    search_terms: terms,
    ai_used: aiOk,
    notice: aiOk ? AI_DISCLAIMER : "AI is offline: showing plain catalogue search results.",
  };
}

module.exports = { STOPWORDS, SYSTEM_EXPAND, SYSTEM_ANSWER, sanitize, stem, localTerms, levelTerms, retrieve, bookCard, chat };
