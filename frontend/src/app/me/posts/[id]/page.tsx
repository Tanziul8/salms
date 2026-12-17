"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import BlogEditor from "@/components/BlogEditor";
import RequireAuth from "@/components/RequireAuth";
import { Alert, Button, Card, Loading, PageHeader, StatusBadge } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import type { BlogPost } from "@/lib/types";

function EditPost() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data: p, setData, loading } = useApi<BlogPost>(`/blog/${id}`);
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  if (loading || !p) return <Loading />;
  const editable = p.status === "DRAFT" || p.status === "REJECTED";
  return (
    <div className="space-y-6">
      <Link href="/me/posts" className="text-sm text-brand-700 hover:underline">← My posts</Link>
      <PageHeader title={p.title} subtitle={<>Status: <StatusBadge status={p.status} label={p.status_display} /></>}
        actions={<Link href={`/blog/${p.slug}`} className="text-brand-700 hover:underline">{p.status === "PUBLISHED" ? "View post" : "Preview"} →</Link>} />
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      {p.moderation_note && <Alert tone="warning">Moderator note: {p.moderation_note}</Alert>}
      {editable ? (
        <>
          <Card><BlogEditor initial={p} onSaved={(np) => { setData(np); setMsg({ tone: "success", text: "Saved." }); }} /></Card>
          <div className="flex gap-2">
            <Button onClick={async () => { try { setData(await api.post<BlogPost>(`/blog/${p.id}/submit`)); setMsg({ tone: "success", text: "Submitted for moderation." }); } catch (e) { setMsg({ tone: "error", text: e instanceof ApiError ? e.message : "Failed" }); } }}>Submit for moderation</Button>
            {p.status === "DRAFT" && <Button variant="danger" onClick={async () => { if (confirm("Delete this draft?")) { await api.del(`/blog/${p.id}`); router.push("/me/posts"); } }}>Delete draft</Button>}
          </div>
        </>
      ) : <Card><p>This post is {p.status_display.toLowerCase()} and can&apos;t be edited now.</p></Card>}
    </div>
  );
}

export default function Page() {
  return <RequireAuth approved><EditPost /></RequireAuth>;
}
