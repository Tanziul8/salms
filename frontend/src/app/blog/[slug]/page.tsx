"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Alert, Badge, Button, Card, Loading, Textarea } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { BlogPost } from "@/lib/types";

type Comment = { id: number; author_name: string; body: string; is_hidden: boolean; created_at: string };

export default function BlogPostPage() {
  const { slug } = useParams<{ slug: string }>();
  const { user, can } = useAuth();
  const { data: p, error, loading } = useApi<BlogPost>(`/blog/${slug}`);
  const comments = useApi<Comment[]>(p?.status === "PUBLISHED" ? `/blog/${slug}/comments` : null);
  const settings = useApi<{ blog_comments_enabled: boolean }>("/settings");
  const [body, setBody] = useState("");
  const [err, setErr] = useState("");
  if (loading) return <Loading />;
  if (error || !p) return <Alert tone="error">{error ?? "Not found"}</Alert>;
  const commentsOn = p.comments_enabled && settings.data?.blog_comments_enabled !== false && p.status === "PUBLISHED";
  return (
    <article className="mx-auto max-w-3xl space-y-6">
      <Link href="/blog" className="text-sm text-brand-700 hover:underline">← All posts</Link>
      {p.status !== "PUBLISHED" && <Alert tone="warning">Preview: this post is {p.status_display.toLowerCase()} and not public.</Alert>}
      <Card>
        {p.has_cover && <img src={`/api/blog/${p.id}/cover/`} alt="" className="mb-4 max-h-80 w-full rounded object-cover" />}
        <Badge tone="blue">{p.category_display}</Badge>
        <h1 className="mt-2 text-3xl font-bold">{p.title}</h1>
        <p className="mt-2 text-sm text-slate-600">By <strong>{p.author_name}</strong>{p.author_department && ` (${p.author_department})`} · {fmtDate(p.published_at)}</p>
        <div className="mt-6 whitespace-pre-line leading-7 text-slate-800">{p.body}</div>
        {p.tag_list.length > 0 && <div className="mt-6 flex flex-wrap gap-1">{p.tag_list.map((t) => <Badge key={t}>#{t}</Badge>)}</div>}
      </Card>
      {p.status === "PUBLISHED" && (
        <Card title={`Comments (${comments.data?.filter((c) => !c.is_hidden).length ?? 0})`}>
          <ul className="space-y-3">
            {comments.data?.map((c) => (
              <li key={c.id} className={`rounded border p-3 ${c.is_hidden ? "border-dashed opacity-60" : ""}`}>
                <p className="text-sm"><strong>{c.author_name}</strong> <span className="text-slate-500">· {fmtDateTime(c.created_at)}</span> {c.is_hidden && <Badge tone="red">Hidden</Badge>}</p>
                <p className="mt-1 whitespace-pre-line text-sm">{c.body}</p>
                {can("content.moderate") && <button className="mt-1 text-xs text-brand-700 hover:underline" onClick={() => api.post(`/blog/${slug}/comments/${c.id}/hide`).then(comments.reload)}>{c.is_hidden ? "Unhide" : "Hide"}</button>}
              </li>
            ))}
          </ul>
          {!commentsOn ? <p className="mt-4 text-sm text-slate-500">Comments are disabled.</p> : user?.status === "ACTIVE" ? (
            <form className="mt-4 space-y-2" onSubmit={async (e) => {
              e.preventDefault();
              if (!body.trim()) return;
              try { await api.post(`/blog/${slug}/comments`, { body }); setBody(""); comments.reload(); }
              catch (x) { setErr(x instanceof ApiError ? x.message : "Failed"); }
            }}>
              {err && <Alert tone="error">{err}</Alert>}
              <label htmlFor="comment" className="sr-only">Your comment</label>
              <Textarea id="comment" rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write a comment…" maxLength={2000} />
              <Button type="submit" size="sm">Post comment</Button>
            </form>
          ) : <p className="mt-4 text-sm text-slate-500"><Link href="/login" className="text-brand-700 hover:underline">Log in</Link> to comment.</p>}
        </Card>
      )}
    </article>
  );
}
