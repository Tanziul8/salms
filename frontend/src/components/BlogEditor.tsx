"use client";

import { useState } from "react";
import { Alert, Button, Field, Input, Select, Textarea } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { BLOG_CATEGORIES } from "@/lib/constants";
import type { BlogPost } from "@/lib/types";

export default function BlogEditor({ initial, onSaved, moderator }: { initial?: BlogPost; onSaved: (p: BlogPost) => void; moderator?: boolean }) {
  const [f, setF] = useState({ title: initial?.title ?? "", summary: initial?.summary ?? "", body: initial?.body ?? "", category: initial?.category ?? "EDUCATIONAL", tags: initial?.tags ?? "", comments_enabled: initial?.comments_enabled ?? true });
  const [cover, setCover] = useState<File | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: "title" | "summary" | "body" | "category" | "tags") => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="space-y-4" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      setErr(null);
      const fd = new FormData();
      Object.entries(f).forEach(([k, v]) => fd.append(k, String(v)));
      if (cover) fd.append("cover_image", cover);
      try { onSaved(await api.form<BlogPost>(initial ? `/blog/${initial.id}` : "/blog", fd, initial ? "PATCH" : "POST")); }
      catch (x) { setErr(x as ApiError); } finally { setBusy(false); }
    }}>
      {err && <Alert tone="error">{err.message}</Alert>}
      <Field label="Title" required>{(id) => <Input id={id} required maxLength={200} value={f.title} onChange={set("title")} />}</Field>
      <Field label="Short summary (optional)">{(id) => <Input id={id} maxLength={300} value={f.summary} onChange={set("summary")} />}</Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Category">{(id) => <Select id={id} value={f.category} onChange={set("category")}>{BLOG_CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</Field>
        <Field label="Tags" hint="Comma-separated">{(id) => <Input id={id} value={f.tags} onChange={set("tags")} />}</Field>
      </div>
      <Field label="Body" required hint="Plain text. Leave an empty line between paragraphs.">{(id) => <Textarea id={id} required rows={14} value={f.body} onChange={set("body")} />}</Field>
      <Field label="Cover image (optional)" hint="JPG, PNG or WebP, max 5 MB" error={err?.field("cover_image")}>{(id) => <Input id={id} type="file" accept=".jpg,.jpeg,.png,.webp" onChange={(e) => setCover(e.target.files?.[0] ?? null)} />}</Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={f.comments_enabled} onChange={(e) => setF({ ...f, comments_enabled: e.target.checked })} /> Allow comments</label>
      <Button type="submit" loading={busy}>{moderator ? "Save changes" : "Save draft"}</Button>
    </form>
  );
}
