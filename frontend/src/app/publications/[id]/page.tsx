"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Alert, Badge, Button, Card, Loading } from "@/components/ui";
import { ApiError, openProtectedFile } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Publication } from "@/lib/types";

export default function PublicationDetail() {
  const { id } = useParams<{ id: string }>();
  const { data: p, error, loading } = useApi<Publication>(`/publications/${id}`);
  const cite = useApi<{ apa: string; bibtex: string; url: string }>(p?.status === "PUBLISHED" ? `/publications/${id}/citation` : null);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState("");
  if (loading) return <Loading />;
  if (error || !p) return <Alert tone="error">{error ?? "Not found"}</Alert>;
  const copy = (t: string, which: string) => navigator.clipboard.writeText(t).then(() => { setCopied(which); setTimeout(() => setCopied(""), 2000); });
  return (
    <div className="space-y-6">
      <Link href="/publications" className="text-sm text-brand-700 hover:underline">← All publications</Link>
      <Card>
        <div className="flex flex-wrap gap-1">{p.record_id && <Badge>{p.record_id}</Badge>}<Badge tone="blue">{p.kind_display}</Badge></div>
        <h1 className="mt-2 text-2xl font-bold">{p.title}</h1>
        <p className="mt-1 text-slate-700">{p.authors}</p>
        <p className="mt-1 text-sm text-slate-500">{p.department && `${p.department} · `}Published {fmtDate(p.published_at)}</p>
        <h2 className="mt-6 font-semibold">Abstract</h2>
        <p className="mt-1 whitespace-pre-line text-slate-700">{p.abstract}</p>
        <p className="mt-4 text-sm"><span className="font-medium">Keywords:</span> {p.keywords}</p>
        {err && <div className="mt-4"><Alert tone="error">{err}</Alert></div>}
        <div className="mt-6 flex flex-wrap gap-2">
          {p.has_file && <Button onClick={() => openProtectedFile(`/publications/${p.id}/file`).catch((e) => setErr(e instanceof ApiError ? e.message : "Failed"))}>Read full text</Button>}
          {p.doi && <a className="rounded-md border border-slate-300 px-4 py-2 hover:bg-slate-50" href={`https://doi.org/${p.doi}`} target="_blank" rel="noopener noreferrer">DOI: {p.doi} ↗</a>}
          {p.external_link && <a className="rounded-md border border-slate-300 px-4 py-2 hover:bg-slate-50" href={p.external_link} target="_blank" rel="noopener noreferrer">External link ↗</a>}
        </div>
      </Card>
      {cite.data && (
        <Card title="Cite this work">
          <p className="text-sm text-slate-600">Permanent link: <a className="text-brand-700 hover:underline" href={cite.data.url}>{cite.data.url}</a></p>
          <h3 className="mt-4 text-sm font-semibold">APA</h3>
          <p className="mt-1 rounded bg-slate-50 p-3 text-sm">{cite.data.apa}</p>
          <Button size="sm" variant="secondary" className="mt-2" onClick={() => copy(cite.data!.apa, "apa")}>{copied === "apa" ? "Copied" : "Copy"}</Button>
          <h3 className="mt-4 text-sm font-semibold">BibTeX</h3>
          <pre className="mt-1 overflow-x-auto rounded bg-slate-50 p-3 text-xs">{cite.data.bibtex}</pre>
          <Button size="sm" variant="secondary" className="mt-2" onClick={() => copy(cite.data!.bibtex, "bib")}>{copied === "bib" ? "Copied" : "Copy"}</Button>
        </Card>
      )}
    </div>
  );
}
