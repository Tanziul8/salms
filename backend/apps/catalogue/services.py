import csv
import io
import re

from django.db import transaction
from django.db.models import Count, Q

from .models import BookCopy, BookTitle, Category, normalize_isbn


def _norm(text: str) -> str:
    return re.sub(r"[^a-z0-9 ]", "", (text or "").lower()).strip()


def find_duplicates(isbn: str = "", title: str = "", authors: str = "", edition: str = "", exclude_id=None):
    """FR-BK-10: likely duplicates by ISBN, or by same title + overlapping author."""
    qs = BookTitle.objects.all()
    if exclude_id:
        qs = qs.exclude(pk=exclude_id)
    found = {}
    isbn = normalize_isbn(isbn)
    if isbn:
        for b in qs.filter(isbn=isbn):
            found[b.pk] = (b, "Same ISBN")
    if title:
        author_tokens = {t for t in re.split(r"[,;&]| and ", _norm(authors)) if t.strip()}
        last_names = {a.split()[-1] for a in author_tokens if a.split()}
        for b in qs.filter(title__iexact=title.strip()):
            other = {a.split()[-1] for a in re.split(r"[,;&]| and ", _norm(b.authors)) if a.split()}
            if not last_names or last_names & other:
                same_edition = _norm(b.edition) == _norm(edition)
                found.setdefault(b.pk, (b, "Same title and author" + (" and edition" if same_edition else ", different edition")))
    return list(found.values())


def annotate_availability(qs):
    return qs.annotate(
        total_copies=Count("copies", filter=~Q(copies__status=BookCopy.Status.ARCHIVED), distinct=True),
        available_copies=Count("copies", filter=Q(copies__status=BookCopy.Status.AVAILABLE), distinct=True),
    )


def search_books(qs, params):
    """FR-BK-08: title, author, Book ID/ISBN, category, edition, availability."""
    q = (params.get("q") or "").strip()
    if q:
        for token in q.split():
            qs = qs.filter(
                Q(title__icontains=token) | Q(authors__icontains=token) | Q(book_id__iexact=token)
                | Q(isbn__icontains=normalize_isbn(token) or token) | Q(keywords__icontains=token)
                | Q(categories__name__icontains=token)
            )
    if params.get("title"):
        qs = qs.filter(title__icontains=params["title"])
    if params.get("author"):
        qs = qs.filter(authors__icontains=params["author"])
    if params.get("isbn"):
        qs = qs.filter(isbn__icontains=normalize_isbn(params["isbn"]))
    if params.get("book_id"):
        qs = qs.filter(book_id__iexact=params["book_id"].strip())
    if params.get("edition"):
        qs = qs.filter(edition__icontains=params["edition"])
    if params.get("category"):
        qs = qs.filter(categories__id=params["category"])
    qs = annotate_availability(qs.distinct())
    availability = params.get("availability")
    if availability == "available":
        qs = qs.filter(available_copies__gt=0)
    elif availability == "unavailable":
        qs = qs.filter(available_copies=0)
    return qs


CSV_COLUMNS = [
    "title", "authors", "edition", "publisher", "publication_year", "isbn", "categories",
    "description", "keywords", "copies", "floor", "almirah_no", "row_no",
]
REQUIRED_CSV = ["title", "authors"]


def import_books_csv(file_obj, *, dry_run: bool = False, skip_duplicates: bool = True):
    """FR-BK-09: validated CSV import. Returns a report; writes nothing if any row is invalid."""
    text = file_obj.read().decode("utf-8-sig")
    reader = csv.DictReader(io.StringIO(text))
    missing = [c for c in REQUIRED_CSV if c not in (reader.fieldnames or [])]
    if missing:
        return {"ok": False, "errors": [{"row": 1, "error": f"Missing column(s): {', '.join(missing)}"}], "created": 0, "skipped": 0}

    rows, errors = [], []
    for i, row in enumerate(reader, start=2):
        row = {k: (v or "").strip() for k, v in row.items() if k}
        err = []
        for c in REQUIRED_CSV:
            if not row.get(c):
                err.append(f"'{c}' is required")
        year = row.get("publication_year")
        if year and (not year.isdigit() or not 1000 <= int(year) <= 2100):
            err.append("publication_year must be a 4-digit year")
        copies = row.get("copies") or "0"
        if not copies.isdigit() or int(copies) > 200:
            err.append("copies must be a number 0-200")
        elif int(copies) > 0 and not all(row.get(c) for c in ("floor", "almirah_no", "row_no")):
            err.append("floor, almirah_no and row_no are required when copies > 0")
        if err:
            errors.append({"row": i, "error": "; ".join(err)})
        rows.append((i, row))

    if errors:
        return {"ok": False, "errors": errors, "created": 0, "skipped": 0}

    created, skipped, warnings = 0, 0, []
    with transaction.atomic():
        for i, row in rows:
            dups = find_duplicates(row.get("isbn", ""), row["title"], row["authors"], row.get("edition", ""))
            if dups and skip_duplicates:
                skipped += 1
                warnings.append({"row": i, "warning": f"Skipped: likely duplicate of {dups[0][0].book_id} ({dups[0][1]})"})
                continue
            book = BookTitle.objects.create(
                title=row["title"], authors=row["authors"], edition=row.get("edition", ""),
                publisher=row.get("publisher", ""),
                publication_year=int(row["publication_year"]) if row.get("publication_year") else None,
                isbn=row.get("isbn", ""), description=row.get("description", ""), keywords=row.get("keywords", ""),
            )
            for name in [c.strip() for c in row.get("categories", "").split(";") if c.strip()]:
                cat = Category.objects.filter(name__iexact=name).first() or Category.objects.create(name=name)
                book.categories.add(cat)
            for _ in range(int(row.get("copies") or 0)):
                BookCopy.objects.create(book=book, floor=row["floor"], almirah_no=row["almirah_no"], row_no=row["row_no"])
            created += 1
        if dry_run:
            transaction.set_rollback(True)
    return {"ok": True, "errors": [], "warnings": warnings, "created": created, "skipped": skipped, "dry_run": dry_run}
