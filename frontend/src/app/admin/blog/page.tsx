"use client";

import Link from "next/link";
import { useState } from "react";
import BlogEditor from "@/components/BlogEditor";
import { Alert, Button, Card, Field, Loading, Modal, PageHeader, Pagination, ReasonDialog, Select, StatusBadge } from "@/components/ui";
import { api, ApiError, qs, type Paged } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { BlogPost } from "@/lib/types";

export default function BlogModeration() {
  const [status, setStatus] = useState("SUBMITTED");
  const [page, setPage] = useState(1);
  const list = useApi<Paged<BlogPost>>(`/blog${qs({ moderation: 1, status, page })}`);
  const [rejecting, setRejecting] = useState<BlogPost | null>(null);
  const [editing, setEditing] = useState<BlogPost | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [msg, setMsg] = useState("");
  const act = (p: BlogPost, action: string) => api.post(`/blog/${p.id}/${action}`).then(list.reload).catch((e) => setMsg(e instanceof ApiError ? e.message : "Failed"));
  return (
    <div>
      <PageHeader title="Blog moderation" />
      <Card className="mb-4 max-w-xs">
        <Field label="Status">{(id) => (
          <Select id={id} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="SUBMITTED">Waiting for moderation</option><option value="PUBLISHED">Published</option><option value="REJECTED">Rejected</option><option value="ARCHIVED">Archived</option><option value="">All</option>
          </Select>
        )}</Field>
      </Card>
      {msg && <div className="mb-4"><Alert tone="error">{msg}</Alert></div>}
      {list.loading && !list.data ? <Loading /> : (
        <>
          <ul className="space-y-3">
            {list.data?.results.map((p) => (
              <li key={p.id} className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">{p.title} <StatusBadge status={p.status} label={p.status_display} /></p>
                    <p className="text-sm text-slate-600">{p.author_name} · {p.category_display} · {fmtDate(p.published_at ?? p.updated_at)}</p>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <Button size="sm" variant="ghost" onClick={() => setOpen(open === p.id ? null : p.id)}>{open === p.id ? "Hide" : "Read"}</Button>
                    <Button size="sm" variant="secondary" onClick={() => setEditing(p)}>Edit</Button>
                    {(p.status === "SUBMITTED" || p.status === "ARCHIVED") && <Button size="sm" onClick={() => act(p, "publish")}>Publish</Button>}
                    {p.status === "SUBMITTED" && <Button size="sm" variant="danger" onClick={() => setRejecting(p)}>Reject</Button>}
                    {(p.status === "PUBLISHED" || p.status === "SUBMITTED") && <Button size="sm" variant="secondary" onClick={() => act(p, "archive")}>Archive</Button>}
                    {p.status === "PUBLISHED" && <Link className="self-center text-sm text-brand-700 hover:underline" href={`/blog/${p.slug}`}>View</Link>}
                  </div>
                </div>
                {open === p.id && <div className="mt-3 whitespace-pre-line border-t pt-3 text-sm text-slate-800">{p.body}</div>}
              </li>
            ))}
          </ul>
          {!list.data?.results.length && <p className="text-slate-500">Nothing here.</p>}
          {list.data && <Pagination page={page} count={list.data.count} onPage={setPage} />}
        </>
      )}
      <ReasonDialog open={!!rejecting} title={`Reject "${rejecting?.title}"`} label="Reason (sent to the author)" confirmText="Reject" danger
        onClose={() => setRejecting(null)} onConfirm={async (note) => { await api.post(`/blog/${rejecting!.id}/reject`, { note }); list.reload(); }} />
      {editing && (
        <Modal open onClose={() => setEditing(null)} title="Edit post (moderator)">
          <div className="max-h-[70vh] overflow-y-auto pr-1"><BlogEditor moderator initial={editing} onSaved={() => { setEditing(null); list.reload(); }} /></div>
        </Modal>
      )}
    </div>
  );
}
