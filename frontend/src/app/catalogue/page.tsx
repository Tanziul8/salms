"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Badge, Card, Empty, Field, Input, Loading, PageHeader, Pagination, Select } from "@/components/ui";
import { qs, type Paged } from "@/lib/api";
import { useApi, useDebounced } from "@/lib/hooks";
import type { Book, Category } from "@/lib/types";

function Catalogue() {
  const sp = useSearchParams();
  const router = useRouter();
  const [q, setQ] = useState(sp.get("q") ?? "");
  const [category, setCategory] = useState(sp.get("category") ?? "");
  const [availability, setAvailability] = useState(sp.get("availability") ?? "");
  const [author, setAuthor] = useState(sp.get("author") ?? "");
  const [edition, setEdition] = useState("");
  const [page, setPage] = useState(1);
  const dq = useDebounced(q);
  const da = useDebounced(author);
  const de = useDebounced(edition);
  const cats = useApi<Category[]>("/categories");
  const params = { q: dq, category, availability, author: da, edition: de, page };
  const books = useApi<Paged<Book>>(`/books${qs(params)}`);

  useEffect(() => { setPage(1); }, [dq, category, availability, da, de]);
  useEffect(() => {
    router.replace(`/catalogue${qs({ q: dq, category, availability, author: da })}`, { scroll: false });
  }, [dq, category, availability, da, router]);

  return (
    <div>
      <PageHeader title="Book catalogue" subtitle="Search by title, author, Book ID, ISBN or subject. Filters narrow the list." />
      <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
        <Card className="h-fit">
          <div className="space-y-4" role="search">
            <Field label="Search">{(id) => <Input id={id} value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. circuits, BK-00001" />}</Field>
            <Field label="Author">{(id) => <Input id={id} value={author} onChange={(e) => setAuthor(e.target.value)} />}</Field>
            <Field label="Category">{(id) => (
              <Select id={id} value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">All categories</option>
                {cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.book_count})</option>)}
              </Select>
            )}</Field>
            <Field label="Edition">{(id) => <Input id={id} value={edition} onChange={(e) => setEdition(e.target.value)} placeholder="e.g. 5th" />}</Field>
            <Field label="Availability">{(id) => (
              <Select id={id} value={availability} onChange={(e) => setAvailability(e.target.value)}>
                <option value="">Any</option>
                <option value="available">Available now</option>
                <option value="unavailable">All copies out</option>
              </Select>
            )}</Field>
          </div>
        </Card>
        <div>
          {books.loading && !books.data ? <Loading /> : books.data?.results.length ? (
            <>
              <ul className="space-y-3" aria-live="polite">
                {books.data.results.map((b) => (
                  <li key={b.id}>
                    <Link href={`/catalogue/${b.id}`} className="block rounded-lg border border-slate-200 bg-white p-4 shadow-sm hover:border-brand-600">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h2 className="font-semibold text-brand-700">{b.title}</h2>
                          <p className="text-sm text-slate-700">{b.authors}{b.edition && ` · ${b.edition} ed.`}{b.publication_year && ` · ${b.publication_year}`}</p>
                          <div className="mt-2 flex flex-wrap gap-1">
                            <Badge>{b.book_id}</Badge>
                            {b.categories.map((c) => <Badge key={c.id} tone="blue">{c.name}</Badge>)}
                          </div>
                        </div>
                        {b.available_copies > 0
                          ? <Badge tone="green">{b.available_copies} of {b.total_copies} available</Badge>
                          : <Badge tone="red">{b.total_copies ? "All copies out" : "No copies"}</Badge>}
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
              <Pagination page={page} count={books.data.count} onPage={setPage} />
            </>
          ) : <Empty>No books match your search. Try fewer words or another category.</Empty>}
        </div>
      </div>
    </div>
  );
}

export default function CataloguePage() {
  return <Suspense><Catalogue /></Suspense>;
}
