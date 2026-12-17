"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge, Card, Empty, Field, Input, Loading, PageHeader, Pagination, Select } from "@/components/ui";
import { qs, type Paged } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { useApi, useDebounced } from "@/lib/hooks";
import type { BlogPost } from "@/lib/types";
import { BLOG_CATEGORIES } from "@/lib/constants";


export default function Blog() {
  const { user } = useAuth();
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [page, setPage] = useState(1);
  const dq = useDebounced(q);
  useEffect(() => { setPage(1); }, [dq, category]);
  const res = useApi<Paged<BlogPost>>(`/blog${qs({ q: dq, category, page })}`);
  return (
    <div>
      <PageHeader title="Library blog" subtitle="Articles, stories, book reviews and library news."
        actions={user?.status === "ACTIVE" && <Link href="/me/posts" className="rounded-md bg-brand-600 px-4 py-2 font-medium text-white hover:bg-brand-700">Write a post</Link>} />
      <Card className="mb-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Search">{(id) => <Input id={id} value={q} onChange={(e) => setQ(e.target.value)} />}</Field>
          <Field label="Category">{(id) => (
            <Select id={id} value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">All</option>
              {BLOG_CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </Select>
          )}</Field>
        </div>
      </Card>
      {res.loading && !res.data ? <Loading /> : res.data?.results.length ? (
        <>
          <ul className="grid gap-4 md:grid-cols-2">
            {res.data.results.map((p) => (
              <li key={p.id} className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
                {p.has_cover && <img src={`/api/blog/${p.id}/cover/`} alt="" className="h-40 w-full object-cover" />}
                <div className="p-4">
                  <Badge tone="blue">{p.category_display}</Badge>
                  <Link href={`/blog/${p.slug}`} className="mt-2 block text-lg font-semibold text-brand-700 hover:underline">{p.title}</Link>
                  {p.summary && <p className="mt-1 text-sm text-slate-600">{p.summary}</p>}
                  <p className="mt-2 text-xs text-slate-500">By {p.author_name} · {fmtDate(p.published_at)}</p>
                </div>
              </li>
            ))}
          </ul>
          <Pagination page={page} count={res.data.count} onPage={setPage} />
        </>
      ) : <Empty>No posts found.</Empty>}
    </div>
  );
}
