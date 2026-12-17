"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge, Card, Empty, Field, Input, Loading, PageHeader, Pagination } from "@/components/ui";
import { qs, type Paged } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { useApi, useDebounced } from "@/lib/hooks";
import type { Publication } from "@/lib/types";

export default function Publications() {
  const { user } = useAuth();
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const dq = useDebounced(q);
  useEffect(() => { setPage(1); }, [dq]);
  const res = useApi<Paged<Publication>>(`/publications${qs({ q: dq, page })}`);
  return (
    <div>
      <PageHeader title="Publications" subtitle="Research and student work reviewed and approved by the library."
        actions={user?.status === "ACTIVE" && <Link href="/me/publications" className="rounded-md bg-brand-600 px-4 py-2 font-medium text-white hover:bg-brand-700">Submit your work</Link>} />
      <Card className="mb-6"><Field label="Search title, author, keyword or record ID">{(id) => <Input id={id} value={q} onChange={(e) => setQ(e.target.value)} />}</Field></Card>
      {res.loading && !res.data ? <Loading /> : res.data?.results.length ? (
        <>
          <ul className="space-y-3">
            {res.data.results.map((p) => (
              <li key={p.id} className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
                <Link href={`/publications/${p.record_id}`} className="font-semibold text-brand-700 hover:underline">{p.title}</Link>
                <p className="text-sm text-slate-700">{p.authors}</p>
                <p className="mt-2 line-clamp-2 text-sm text-slate-600">{p.abstract}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <Badge>{p.record_id}</Badge><Badge tone="blue">{p.kind_display}</Badge>
                  {p.department && <span>{p.department}</span>}<span>Published {fmtDate(p.published_at)}</span>
                </div>
              </li>
            ))}
          </ul>
          <Pagination page={page} count={res.data.count} onPage={setPage} />
        </>
      ) : <Empty>No publications yet.</Empty>}
    </div>
  );
}
