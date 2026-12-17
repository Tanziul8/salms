"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import PublicationForm from "@/components/PublicationForm";
import RequireAuth from "@/components/RequireAuth";
import { Alert, Button, Card, Loading, PageHeader, StatusBadge, Textarea } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Publication } from "@/lib/types";

function Detail() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data: p, loading, setData } = useApi<Publication>(`/publications/${id}`);
  const [rights, setRights] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [comment, setComment] = useState("");
  if (loading || !p) return <Loading />;
  const editable = p.status === "DRAFT" || p.status === "REVISION_REQUESTED";
  const run = async (fn: () => Promise<Publication | void>, ok: string) => {
    try { const r = await fn(); if (r) setData(r); setMsg({ tone: "success", text: ok }); } catch (e) { setMsg({ tone: "error", text: e instanceof ApiError ? e.message : "Failed" }); }
  };
  return (
    <div className="space-y-6">
      <Link href="/me/publications" className="text-sm text-brand-700 hover:underline">← My publications</Link>
      <PageHeader title={p.title} subtitle={<>Status: <StatusBadge status={p.status} label={p.status_display} /></>}
        actions={p.status === "PUBLISHED" && <Link className="text-brand-700 hover:underline" href={`/publications/${p.record_id}`}>View public page →</Link>} />
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      {editable ? (
        <>
          <Card title="Edit"><PublicationForm initial={p} onSaved={(np) => { setData(np); setMsg({ tone: "success", text: "Draft saved." }); }} /></Card>
          <Card title="Submit for review">
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1 h-4 w-4" checked={rights} onChange={(e) => setRights(e.target.checked)} />
              <span>I confirm that I have the right to submit this work, that all co-authors agree, and that it complies with the institution&apos;s policies on copyright, plagiarism and research ethics.</span>
            </label>
            <div className="mt-4 flex gap-2">
              <Button disabled={!rights} onClick={() => run(() => api.post<Publication>(`/publications/${p.id}/submit`, { rights_confirmed: true }), "Submitted. A reviewer will look at it soon.")}>Submit</Button>
              {p.status === "DRAFT" && <Button variant="danger" onClick={async () => { if (confirm("Delete this draft?")) { await api.del(`/publications/${p.id}`); router.push("/me/publications"); } }}>Delete draft</Button>}
            </div>
          </Card>
        </>
      ) : (
        <Card><p className="text-slate-700">This submission is <strong>{p.status_display.toLowerCase()}</strong>; it can&apos;t be edited now.</p></Card>
      )}
      <Card title="Reviewer feedback">
        {p.comments.length ? (
          <ul className="space-y-3">
            {p.comments.map((c) => (
              <li key={c.id} className="rounded border p-3 text-sm">
                <p><strong>{c.author_name}</strong> <span className="text-slate-500">· {fmtDateTime(c.created_at)}</span> {c.decision && <StatusBadge status={c.decision} />}</p>
                <p className="mt-1 whitespace-pre-line">{c.message}</p>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-slate-500">No feedback yet.</p>}
        {p.status !== "DRAFT" && (
          <form className="mt-4 space-y-2" onSubmit={(e) => { e.preventDefault(); if (comment.trim()) run(async () => { const r = await api.post<Publication>(`/publications/${p.id}/comment`, { message: comment }); setComment(""); return r; }, "Comment sent."); }}>
            <label htmlFor="c" className="text-sm font-medium">Reply to reviewer</label>
            <Textarea id="c" rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
            <Button size="sm" type="submit">Send</Button>
          </form>
        )}
      </Card>
    </div>
  );
}

export default function Page() {
  return <RequireAuth approved><Detail /></RequireAuth>;
}
