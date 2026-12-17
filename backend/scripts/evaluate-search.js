// Compare the normal catalogue search with the assistant's retrieval (SRS section 10 deliverable).
//
//   npm run evaluate-search -- ../docs/evaluation/queries.json [--with-ai] [--k 5] [--out report.md]
//
// Each query lists the titles a librarian judged relevant. Metrics: Precision@k, Recall@k,
// MRR (how high the first relevant book appears) and the share of queries with no results.
const fs = require("fs");
const { db } = require("../src/db");
const { booksQuery, searchBooks } = require("../src/modules/catalogue/service");
const { getProvider, AIUnavailable } = require("../src/modules/assistant/providers");
const { SYSTEM_EXPAND, STOPWORDS, localTerms, levelTerms, retrieve, stem } = require("../src/modules/assistant/service");

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };
const dataset = args.find((a, i) => !a.startsWith("--") && !["--k", "--out"].includes(args[i - 1]));
const k = parseInt(opt("--k", "5"), 10);
const out = opt("--out");
const withAi = args.includes("--with-ai");

/** What a user gets by typing the sentence into the normal catalogue search box. */
const baseline = async (query) => searchBooks(booksQuery().where("book_titles.is_archived", false), { q: query }).orderBy("title").limit(k);

async function proposed(query, useAi = false) {
  let terms = localTerms(query);
  if (useAi) {
    try {
      const o = await getProvider().generateJson(SYSTEM_EXPAND, `Request: ${query}`);
      const extra = (o.keywords || []).filter((x) => typeof x === "string").map((x) => stem(x.toLowerCase()));
      terms = [...new Set(terms.concat(extra.filter((x) => x && !STOPWORDS.has(x))))].slice(0, 12);
    } catch (e) {
      if (!(e instanceof AIUnavailable)) throw e;
    }
  }
  return retrieve(terms, { boostTerms: levelTerms(query), limit: k });
}

function metrics(results, relevant) {
  const rel = new Set(relevant.map((r) => r.toLowerCase()));
  const hits = results.slice(0, k).map((b) => rel.has(b.title.toLowerCase()));
  const found = hits.filter(Boolean).length;
  const first = hits.indexOf(true);
  return { p: found / k, r: rel.size ? found / rel.size : 0, rr: first >= 0 ? 1 / (first + 1) : 0, zero: results.length === 0 };
}

async function main() {
  if (!dataset) throw new Error("Give the dataset file, e.g. ../docs/evaluation/queries.json");
  const data = JSON.parse(fs.readFileSync(dataset, "utf8"));
  const methods = { "Baseline keyword search": baseline, "Assistant retrieval (no AI)": (q) => proposed(q) };
  if (withAi) {
    if (getProvider().name === "none") console.error("AI provider not configured; skipping --with-ai.");
    else methods["Assistant retrieval + AI query expansion"] = (q) => proposed(q, true);
  }

  const rows = [], perQuery = [];
  for (const [name, fn] of Object.entries(methods)) {
    let P = 0, R = 0, MRR = 0, zero = 0;
    const t0 = Date.now();
    for (const item of data) {
      const res = await fn(item.query);
      const m = metrics(res, item.relevant);
      P += m.p; R += m.r; MRR += m.rr; zero += m.zero ? 1 : 0;
      perQuery.push([name, item.query, Math.round(m.rr * 100) / 100, res.slice(0, 3).map((b) => b.title)]);
    }
    const n = data.length;
    rows.push([name, P / n, R / n, MRR / n, zero / n, (Date.now() - t0) / n]);
  }

  const lines = [
    `# Search evaluation (${data.length} queries, k=${k})`, "",
    `| Method | Precision@${k} | Recall@${k} | MRR | Zero-result rate | Avg ms/query |`, "|---|---|---|---|---|---|",
    ...rows.map(([n, p, r, m, z, ms]) => `| ${n} | ${p.toFixed(2)} | ${r.toFixed(2)} | ${m.toFixed(2)} | ${Math.round(z * 100)}% | ${Math.round(ms)} |`),
    "", "## Per query (reciprocal rank, top 3 results)", "", "| Method | Query | RR | Top results |", "|---|---|---|---|",
    ...perQuery.map(([m, q, rr, t]) => `| ${m} | ${q} | ${rr} | ${t.join("; ") || "—"} |`),
  ];
  const report = lines.join("\n");
  console.log(report);
  if (out) {
    fs.writeFileSync(out, report + "\n");
    console.log(`\nReport written to ${out}`);
  }
}

main()
  .catch((e) => { console.error("Error:", e.message); process.exitCode = 1; })
  .finally(() => db.destroy());
