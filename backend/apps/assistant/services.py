"""Catalogue-grounded book discovery (FR-AI-01..10, use case 4.3).

Flow: clean the message -> (optional) AI extracts search terms -> search OUR catalogue
-> (optional) AI writes an answer choosing ONLY from the retrieved records
-> backend re-checks every recommended ID and fills title/availability/location from the DB.
"""
import re
import time

from django.db.models import Q

from apps.catalogue.models import BookCopy, BookTitle
from apps.catalogue.services import annotate_availability
from apps.circulation.models import LoanPolicy
from apps.core.models import LibrarySettings

from .models import AIUsageLog
from .providers import AIUnavailable, DisabledProvider, get_provider

STOPWORDS = set(
    """a about above after again all am an and any are as at be because been before being below between both but by can
    could did do does doing down during each few for from further had has have having he her here hers him his how i if in
    into is it its itself just me more most my myself no nor not now of off on once only or other our ours out over own
    please same she should so some such than that the their them then there these they this those through to too under
    until up very was we were what when where which while who whom why will with would you your yours book books
    suggest recommend recommendation need want find looking look give tell show help get some any good best tomorrow
    today exam exams test next week library available read reading study studying learn learning prepare preparing
    introductory beginner beginners basic basics intro advanced""".split()
)

# Level words are not search terms on their own, but they boost matching books.
LEVEL_WORDS = {"introductory": "introduct", "intro": "introduct", "beginner": "beginner", "beginners": "beginner",
               "basic": "basic", "basics": "basic", "fundamentals": "fundamental", "advanced": "advanced"}


def level_terms(message: str) -> list[str]:
    words = set(re.findall(r"[a-z]+", message.lower()))
    return sorted({v for k, v in LEVEL_WORDS.items() if k in words})

AI_DISCLAIMER = "AI-generated suggestions can be wrong. Book details and availability come from the library catalogue; please verify study advice with your teacher."


def sanitize(message: str) -> str:
    """FR-AI-08: strip things that must never reach the AI provider."""
    text = (message or "")[:1000]
    text = re.sub(r"SALMS:\S+", "[card]", text)
    text = re.sub(r"[\w.+-]+@[\w-]+\.[\w.]+", "[email]", text)
    text = re.sub(r"\+?\d[\d\s-]{7,}\d", "[number]", text)
    text = re.sub(r"\b[A-Za-z0-9_-]{32,}\b", "[token]", text)
    return text.strip()


def stem(word: str) -> str:
    for suffix, repl in (("ies", "y"), ("ing", ""), ("ics", "ic"), ("es", "e"), ("s", "")):
        if word.endswith(suffix) and len(word) - len(suffix) >= 4:
            return word[: -len(suffix)] + repl
    return word


def local_terms(message: str) -> list[str]:
    words = re.findall(r"[a-zA-Z][a-zA-Z+#.-]{1,}", message.lower())
    seen, out = set(), []
    for w in words:
        w = w.strip(".-")
        if len(w) < 3 or w in STOPWORDS:
            continue
        s = stem(w)
        if s not in seen:
            seen.add(s)
            out.append(s)
    return out[:10]


FIELD_WEIGHTS = (("title", 5), ("keywords", 3), ("category", 3), ("authors", 2), ("description", 1))


def retrieve(terms: list[str], *, boost_terms: list[str] | None = None, limit: int = 8):
    """Keyword retrieval with field-weighted scoring over the catalogue."""
    terms = [t for t in terms if t]
    if not terms:
        return []
    cond = Q()
    for t in terms:
        cond |= Q(title__icontains=t) | Q(keywords__icontains=t) | Q(description__icontains=t) | Q(authors__icontains=t) | Q(categories__name__icontains=t)
    qs = annotate_availability(BookTitle.objects.filter(is_archived=False).filter(cond).distinct()).prefetch_related("categories")[:300]
    scored = []
    for b in qs:
        cats = " ".join(c.name for c in b.categories.all()).lower()
        fields = {"title": b.title.lower(), "keywords": b.keywords.lower(), "category": cats, "authors": b.authors.lower(), "description": b.description.lower()}
        score, matched = 0.0, 0
        for t in terms:
            hit = False
            for f, w in FIELD_WEIGHTS:
                if t in fields[f]:
                    score += w
                    hit = True
            matched += hit
        for t in boost_terms or []:
            if any(t in fields[f] for f in ("category", "keywords", "title", "description")):
                score += 2
        score *= 1 + matched / len(terms)  # reward matching more of the query
        if b.available_copies:
            score += 1.5
        scored.append((score, b))
    scored.sort(key=lambda x: (-x[0], x[1].title))
    return [b for _, b in scored[:limit]]


def book_card(b: BookTitle, reason: str = "") -> dict:
    """Everything here comes from the database, never from the AI (FR-AI-04/05)."""
    copy = b.copies.filter(status=BookCopy.Status.AVAILABLE).first() or b.copies.exclude(status=BookCopy.Status.ARCHIVED).first()
    available = getattr(b, "available_copies", None)
    if available is None:
        available = b.copies.filter(status=BookCopy.Status.AVAILABLE).count()
    total = getattr(b, "total_copies", None) or b.copies.exclude(status=BookCopy.Status.ARCHIVED).count()
    return {
        "id": b.pk,
        "book_id": b.book_id,
        "title": b.title,
        "authors": b.authors,
        "edition": b.edition,
        "categories": [c.name for c in b.categories.all()],
        "available_copies": available,
        "total_copies": total,
        "availability": f"{available} of {total} available" if available else ("All copies on loan" if total else "No physical copies"),
        "location": copy.location if copy else None,
        "url": f"/catalogue/{b.pk}",
        "reason": reason,
    }


def library_facts() -> str:
    lib = LibrarySettings.load()
    rules = "; ".join(f"{p.member_type.title()}: up to {p.max_loans} books for {p.loan_days} days, {p.max_renewals} renewals" for p in LoanPolicy.objects.all())
    fine = f"Overdue fine {lib.fine_per_day} {lib.currency}/day (max {lib.max_fine_per_loan})" if lib.fines_enabled else "No overdue fines"
    return f"Library: {lib.library_name}. Loan rules: {rules or 'set by the library'}. {fine}. Reservations {'on' if lib.reservations_enabled else 'off'}."


SYSTEM_EXPAND = """You turn a library user's request into catalogue search terms.
Return JSON: {"intent": "book_search" | "library_question" | "other", "keywords": [up to 8 short lowercase search terms: the subject, synonyms and closely related topics]}.
Do not include names of people or any personal data."""

SYSTEM_ANSWER = """You are the book discovery assistant of a university library.
Rules:
1. Recommend ONLY books from CATALOGUE_RESULTS, referring to them by their "book_id". Never invent books, authors, availability or locations.
2. If none of the results fit, say clearly that the catalogue has no matching book; you may suggest better search terms.
3. General study advice is allowed but must go in "general_suggestions", never mixed with catalogue facts.
4. Answer library-rule questions only from LIBRARY_FACTS.
5. Be concise and friendly (max ~120 words in "answer").
Return JSON: {"answer": string, "recommended": [{"book_id": string, "reason": string}], "general_suggestions": [string], "search_terms": [string]}"""


def chat(user, message: str, history: list | None = None, *, use_ai: bool = True) -> dict:
    started = time.monotonic()
    provider = get_provider() if use_ai else DisabledProvider()
    clean = sanitize(message)
    if not clean:
        return {"answer": "Please type a question.", "recommendations": [], "ai_used": False}

    prefs_text, boost = "", []
    pref = getattr(user, "preference", None)
    if pref and pref.use_for_ai:  # FR-AI-09 (user can switch this off)
        prefs_text = f"{pref.preferred_subjects}; {pref.interests}".strip("; ")
        boost = local_terms(prefs_text)

    terms = local_terms(clean)
    boost = boost + level_terms(clean)
    ai_ok, outcome, intent = True, "ok", "book_search"
    try:
        expanded = provider.generate_json(SYSTEM_EXPAND, f"Request: {clean}")
        intent = expanded.get("intent", "book_search")
        extra = [stem(str(k).lower().strip()) for k in expanded.get("keywords", []) if isinstance(k, str)]
        terms = list(dict.fromkeys(terms + [k for k in extra if k and k not in STOPWORDS]))[:12]
    except AIUnavailable as e:
        ai_ok, outcome = False, e.reason

    books = retrieve(terms, boost_terms=boost)
    by_code = {b.book_id: b for b in books}

    answer, recommendations, suggestions, dropped = "", [], [], 0
    if ai_ok:
        records = [
            {"book_id": b.book_id, "title": b.title, "authors": b.authors, "edition": b.edition,
             "categories": [c.name for c in b.categories.all()], "description": b.description[:300],
             "available_copies": b.available_copies}
            for b in books
        ]
        convo = "\n".join(f"{h.get('role', 'user')}: {sanitize(str(h.get('text', '')))[:400]}" for h in (history or [])[-6:])
        prompt = (
            f"LIBRARY_FACTS: {library_facts()}\n"
            + (f"USER_DECLARED_SUBJECTS: {sanitize(prefs_text)}\n" if prefs_text else "")
            + (f"EARLIER_CONVERSATION:\n{convo}\n" if convo else "")
            + f"CATALOGUE_RESULTS: {records}\n\nUSER_REQUEST: {clean}"
        )
        try:
            out = provider.generate_json(SYSTEM_ANSWER, prompt)
            answer = str(out.get("answer", "")).strip()
            for rec in out.get("recommended", [])[:6]:
                code = str(rec.get("book_id", "")).strip().upper()
                if code in by_code:  # grounding check: anything not retrieved is dropped
                    recommendations.append(book_card(by_code.pop(code), str(rec.get("reason", ""))[:200]))
                else:
                    dropped += 1
            suggestions = [str(s)[:200] for s in out.get("general_suggestions", [])[:4]]
        except AIUnavailable as e:
            ai_ok, outcome = False, e.reason

    if not ai_ok:
        # FR-AI-07: graceful fallback to plain catalogue search.
        recommendations = [book_card(b) for b in books[:6]]
        by_code = {}
        if recommendations:
            answer = f"The AI assistant is unavailable right now, so here are catalogue matches for: {', '.join(terms[:6])}."
        else:
            answer = "The AI assistant is unavailable right now, and a plain catalogue search found no matching books."
    elif not recommendations and not books:
        outcome = "no_results"
        if not answer:
            answer = "I couldn't find matching books in our catalogue."

    other_matches = [book_card(b) for b in list(by_code.values())[:4]] if ai_ok else []

    AIUsageLog.objects.create(
        user=user if getattr(user, "is_authenticated", False) else None,
        provider=provider.name, ai_used=ai_ok, outcome=outcome,
        latency_ms=int((time.monotonic() - started) * 1000), results_found=len(books),
        recommendations_shown=len(recommendations), ungrounded_ids_dropped=dropped, prompt_chars=len(clean),
    )
    return {
        "answer": answer,
        "intent": intent,
        "recommendations": recommendations,
        "other_matches": other_matches,
        "general_suggestions": suggestions,
        "search_terms": terms,
        "ai_used": ai_ok,
        "notice": AI_DISCLAIMER if ai_ok else "AI is offline: showing plain catalogue search results.",
    }
