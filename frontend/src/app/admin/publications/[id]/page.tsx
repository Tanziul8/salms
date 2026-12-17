"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Alert, Badge, Button, Card, Loading, PageHeader, ReasonDialog, StatusBadge } from "@/components/ui";
import { api, ApiError, openProtectedFile } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Publication } from "@/lib/types";

export default function ReviewPublication() {
  const { id } = useParams<{ id: string }>();
  const { data: p, setData, loading } = useApi<Publication>(`/publications/${id}`);
  const [dialog, setDialog] = useState<"request-revision" | "reject" | "approve" | "unpublish" | "comment" | null>(null);
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  if (loading || !p) return <Loading />;
  const act = async (action: string, message = "") => {
    try { setData(await api.post<Publication>(`/publications/${p.id}/${action}`, { message })); setMsg({ tone: "success", text: "Updated. The submitter has been notified." }); }
    catch (e) { setMsg({ tone: "error", text: e instanceof ApiError ? e.message : "Failed" }); }
  };
  const own = p.is_owner;
  const s = p.status;
  return (
    <div className="space-y-6">
      <Link href="/admin/publications" className="text-sm text-brand-700 hover:underline">← Review queue</Link>
      <PageHeader title={p.title} subtitle={<><StatusBadge status={s} label={p.status_display} /> · submitted by {p.submitter_name} {fmtDateTime(p.submitted_at)}</>}
        actions={!own && <>
          {s === "SUBMITTED" && <Button variant="secondary" onClick={() => act("start-review")}>Start review</Button>}
          {(s === "SUBMITTED" || s === "UNDER_REVIEW") && <>
            <Button onClick={() => setDialog("approve")}>Approve</Button>
            <Button variant="secondary" onClick={() => setDialog("request-revision")}>Request revision</Button>
            <Button variant="danger" onClick={() => setDialog("reject")}>Reject</Button>
          </>}
          {s === "APPROVED" && <Button onClick={() => act("publish")}>Publish</Button>}
          {s === "PUBLISHED" && <Button variant="secondary" onClick={() => setDialog("unpublish")}>Unpublish</Button>}
        </>} />
      {own && <Alert tone="info">You submitted this work, so another moderator must review it.</Alert>}
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <Card>
        <div className="flex flex-wrap gap-1"><Badge tone="blue">{p.kind_display}</Badge>{p.record_id && <Badge>{p.record_id}</Badge>}<Badge>{p.visibility === "PUBLIC" ? "Public when published" : "Institution only"}</Badge>{p.rights_confirmed && <Badge tone="green">Rights confirmed</Badge>}</div>
        <p className="mt-3"><span className="font-medium">Authors:</span> {p.authors}</p>
        {p.department && <p><span className="font-medium">Department:</span> {p.department}</p>}
        <p><span className="font-medium">Keywords:</span> {p.keywords}</p>
        <h2 className="mt-4 font-semibold">Abstract</h2>
        <p className="whitespace-pre-line text-slate-700">{p.abstract}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {p.has_file && <Button variant="secondary" onClick={() => openProtectedFile(`/publications/${p.id}/file`)}>Open document</Button>}
          {p.external_link && <a href={p.external_link} target="_blank" rel="noopener noreferrer" className="rounded-md border border-slate-300 px-4 py-2 hover:bg-slate-50">External link ↗</a>}
          {p.doi && <span className="self-center text-sm">DOI: {p.doi}</span>}
        </div>
      </Card>
      <Card title="Review history" actions={<Button size="sm" variant="secondary" onClick={() => setDialog("comment")}>Add comment</Button>}>
        {p.comments.length ? (
          <ul className="space-y-3">{p.comments.map((c) => (
            <li key={c.id} className="rounded border p-3 text-sm"><p><strong>{c.author_name}</strong> · {fmtDateTime(c.created_at)} {c.decision && <StatusBadge status={c.decision} />}</p><p className="mt-1 whitespace-pre-line">{c.message}</p></li>
          ))}</ul>
        ) : <p className="text-sm text-slate-500">No comments yet.</p>}
      </Card>
      <ReasonDialog open={!!dialog} onClose={() => setDialog(null)} danger={dialog === "reject"} required={dialog !== "approve"}
        title={{ approve: "Approve submission", "request-revision": "Request revision", reject: "Reject submission", unpublish: "Unpublish", comment: "Comment to submitter" }[dialog ?? "comment"]}
        label={dialog === "approve" ? "Note to submitter (optional)" : "Feedback for the submitter"} confirmText="Send"
        onConfirm={async (note) => act(dialog!, note)} />
    </div>
  );
}
