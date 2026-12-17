"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Alert, Badge, Button, Card, Empty, Field, Input, Loading, PageHeader, Pagination, Select } from "@/components/ui";
import { ApiError, openProtectedFile, qs, type Paged } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fmtDate, fmtSize } from "@/lib/format";
import { useApi, useDebounced } from "@/lib/hooks";
import type { Category, DigitalResource } from "@/lib/types";
import { RESOURCE_TYPES as TYPES } from "@/lib/constants";


export default function DigitalLibrary() {
  const { user } = useAuth();
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [category, setCategory] = useState("");
  const [page, setPage] = useState(1);
  const [err, setErr] = useState("");
  const dq = useDebounced(q);
  useEffect(() => { setPage(1); }, [dq, type, category]);
  const cats = useApi<Category[]>("/categories");
  const res = useApi<Paged<DigitalResource>>(`/digital${qs({ q: dq, type, category, page })}`);

  const open = async (r: DigitalResource, download: boolean) => {
    setErr("");
    try { await openProtectedFile(`/digital/${r.id}/file`, download, r.original_filename || `${r.title}.${r.file_type}`); }
    catch (e) { setErr(e instanceof ApiError ? e.message : "Could not open the file."); }
  };

  return (
    <div>
      <PageHeader title="Digital library" subtitle="E-books, articles, theses, reports and learning materials." />
      <Card className="mb-6">
        <div className="grid gap-4 sm:grid-cols-3" role="search">
          <Field label="Search title, author or keyword">{(id) => <Input id={id} value={q} onChange={(e) => setQ(e.target.value)} />}</Field>
          <Field label="Type">{(id) => (
            <Select id={id} value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">All types</option>
              {TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </Select>
          )}</Field>
          <Field label="Category">{(id) => (
            <Select id={id} value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">All categories</option>
              {cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          )}</Field>
        </div>
      </Card>
      {err && <div className="mb-4"><Alert tone="error">{err}</Alert></div>}
      {res.loading && !res.data ? <Loading /> : res.data?.results.length ? (
        <>
          <ul className="grid gap-4 md:grid-cols-2">
            {res.data.results.map((r) => (
              <li key={r.id} className="flex flex-col rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap gap-1">
                  <Badge tone="blue">{r.resource_type_display}</Badge>
                  <Badge tone={r.access_level === "PUBLIC" ? "green" : r.access_level === "INSTITUTION" ? "amber" : "red"}>{r.access_level_display}</Badge>
                  {r.categories.map((c) => <Badge key={c.id}>{c.name}</Badge>)}
                </div>
                <h2 className="mt-2 font-semibold">{r.title}</h2>
                <p className="text-sm text-slate-700">{r.authors}{r.publication_year && ` · ${r.publication_year}`}</p>
                {r.description && <p className="mt-2 line-clamp-3 text-sm text-slate-600">{r.description}</p>}
                <p className="mt-2 text-xs text-slate-500">Added {fmtDate(r.uploaded_at)}{r.has_file && ` · ${r.file_type.toUpperCase()} ${fmtSize(r.file_size)}`}</p>
                <div className="mt-auto flex flex-wrap gap-2 pt-3">
                  {r.can_access ? (
                    <>
                      {r.has_file && <Button size="sm" onClick={() => open(r, false)}>View</Button>}
                      {r.has_file && r.allow_download && <Button size="sm" variant="secondary" onClick={() => open(r, true)}>Download</Button>}
                      {r.external_url && <a href={r.external_url} target="_blank" rel="noopener noreferrer" className="rounded-md border border-slate-300 px-2.5 py-1 text-sm hover:bg-slate-50">Open link ↗</a>}
                    </>
                  ) : (
                    <p className="text-sm text-slate-600">
                      🔒 {user ? "Your account type does not have access to this resource." : <><Link className="text-brand-700 hover:underline" href="/login?next=/digital">Log in</Link> to access.</>}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <Pagination page={page} count={res.data.count} onPage={setPage} />
        </>
      ) : <Empty>No resources found.</Empty>}
    </div>
  );
}
