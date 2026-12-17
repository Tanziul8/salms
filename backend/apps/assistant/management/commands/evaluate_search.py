"""Compare baseline catalogue search with the assistant's retrieval (SRS section 10 deliverable).

    python manage.py evaluate_search ../docs/evaluation/queries.json [--with-ai] [--k 5] [--out report.md]

Each query lists the titles a librarian judged relevant. Metrics: Precision@k, Recall@k,
MRR (how high the first relevant book appears) and the share of queries with zero results.
"""
import json
import time

from django.core.management.base import BaseCommand

from apps.assistant.providers import AIUnavailable, get_provider
from apps.assistant.services import SYSTEM_EXPAND, STOPWORDS, level_terms, local_terms, retrieve, stem
from apps.catalogue.models import BookTitle
from apps.catalogue.services import search_books


def baseline(query, k):
    """What a user gets by typing the sentence into the normal catalogue search box."""
    return list(search_books(BookTitle.objects.filter(is_archived=False), {"q": query}).order_by("title")[:k])


def proposed(query, k, use_ai=False):
    terms = local_terms(query)
    if use_ai:
        try:
            out = get_provider().generate_json(SYSTEM_EXPAND, f"Request: {query}")
            extra = [stem(str(x).lower()) for x in out.get("keywords", []) if isinstance(x, str)]
            terms = list(dict.fromkeys(terms + [x for x in extra if x and x not in STOPWORDS]))[:12]
        except AIUnavailable:
            pass
    return retrieve(terms, boost_terms=level_terms(query), limit=k)


def metrics(results, relevant, k):
    titles = [b.title for b in results[:k]]
    rel = {r.lower() for r in relevant}
    hits = [t.lower() in rel for t in titles]
    p = sum(hits) / k
    r = sum(hits) / len(rel) if rel else 0
    rr = next((1 / (i + 1) for i, h in enumerate(hits) if h), 0)
    return p, r, rr, len(titles) == 0


class Command(BaseCommand):
    help = "Evaluate baseline search vs. assistant retrieval on a labelled query set."

    def add_arguments(self, parser):
        parser.add_argument("dataset")
        parser.add_argument("--k", type=int, default=5)
        parser.add_argument("--with-ai", action="store_true", help="Also evaluate AI query expansion (needs GEMINI_API_KEY)")
        parser.add_argument("--out", help="Write a Markdown report to this file")

    def handle(self, dataset, k, with_ai, out, **_):
        data = json.load(open(dataset))
        methods = {"Baseline keyword search": lambda q: baseline(q, k), "Assistant retrieval (no AI)": lambda q: proposed(q, k)}
        if with_ai:
            if get_provider().name == "none":
                self.stderr.write("AI provider not configured; skipping --with-ai.")
            else:
                methods["Assistant retrieval + AI query expansion"] = lambda q: proposed(q, k, use_ai=True)

        rows, per_query = [], []
        for name, fn in methods.items():
            P = R = MRR = zero = 0.0
            t0 = time.monotonic()
            for item in data:
                res = fn(item["query"])
                p, r, rr, z = metrics(res, item["relevant"], k)
                P, R, MRR, zero = P + p, R + r, MRR + rr, zero + z
                per_query.append((name, item["query"], round(rr, 2), [b.title for b in res[:3]]))
            n = len(data)
            ms = (time.monotonic() - t0) * 1000 / n
            rows.append((name, P / n, R / n, MRR / n, zero / n, ms))

        lines = [
            f"# Search evaluation ({len(data)} queries, k={k})", "",
            f"| Method | Precision@{k} | Recall@{k} | MRR | Zero-result rate | Avg ms/query |",
            "|---|---|---|---|---|---|",
        ]
        lines += [f"| {n} | {p:.2f} | {r:.2f} | {m:.2f} | {z:.0%} | {ms:.0f} |" for n, p, r, m, z, ms in rows]
        lines += ["", "## Per query (reciprocal rank, top 3 results)", "", "| Method | Query | RR | Top results |", "|---|---|---|---|"]
        lines += [f"| {m} | {q} | {rr} | {'; '.join(t) or '—'} |" for m, q, rr, t in per_query]
        report = "\n".join(lines)
        self.stdout.write(report)
        if out:
            open(out, "w").write(report + "\n")
            self.stdout.write(self.style.SUCCESS(f"\nReport written to {out}"))
