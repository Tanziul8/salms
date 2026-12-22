"use client";

import { useState } from "react";
import { Alert, Button, Field, Input, Select, Textarea } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { PUBLICATION_KINDS } from "@/lib/constants";
import type { Publication } from "@/lib/types";
import DepartmentSelect from "@/components/DepartmentSelect";

export default function PublicationForm({ initial, onSaved }: { initial?: Publication; onSaved: (p: Publication) => void }) {
  const [f, setF] = useState({
    title: initial?.title ?? "", authors: initial?.authors ?? "", abstract: initial?.abstract ?? "", keywords: initial?.keywords ?? "",
    kind: initial?.kind ?? "PAPER", department: initial?.department ?? "", external_link: initial?.external_link ?? "", doi: initial?.doi ?? "",
    visibility: initial?.visibility ?? "PUBLIC",
  });
  const [file, setFile] = useState<File | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      setErr(null);
      const fd = new FormData();
      Object.entries(f).forEach(([k, v]) => fd.append(k, v));
      if (file) fd.append("file", file);
      try {
        const p = await api.form<Publication>(initial ? `/publications/${initial.id}` : "/publications", fd, initial ? "PATCH" : "POST");
        onSaved(p);
      } catch (x) { setErr(x as ApiError); } finally { setBusy(false); }
    }}>
      {err && <div className="sm:col-span-2"><Alert tone="error">{err.message}</Alert></div>}
      <div className="sm:col-span-2"><Field label="Title" required error={err?.field("title")}>{(id) => <Input id={id} required value={f.title} onChange={set("title")} />}</Field></div>
      <Field label="Author(s)" required hint="Comma-separated" error={err?.field("authors")}>{(id) => <Input id={id} required value={f.authors} onChange={set("authors")} />}</Field>
      <Field label="Type">{(id) => <Select id={id} value={f.kind} onChange={set("kind")}>{PUBLICATION_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</Field>
      <div className="sm:col-span-2"><Field label="Abstract" required error={err?.field("abstract")}>{(id) => <Textarea id={id} rows={6} required value={f.abstract} onChange={set("abstract")} />}</Field></div>
      <Field label="Keywords" required hint="Comma-separated" error={err?.field("keywords")}>{(id) => <Input id={id} required value={f.keywords} onChange={set("keywords")} />}</Field>
      <Field label="Department (optional)">{(id) => <DepartmentSelect id={id} value={f.department} onChange={(v) => setF({ ...f, department: v })} blankLabel="Not specified" />}</Field>
      <Field label="Document (PDF or DOCX)" hint={initial?.original_filename ? `Current: ${initial.original_filename}` : "Max 25 MB"} error={err?.field("file")}>{(id) => <Input id={id} type="file" accept=".pdf,.docx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />}</Field>
      <Field label="…or external link" error={err?.field("external_link")}>{(id) => <Input id={id} type="url" value={f.external_link} onChange={set("external_link")} placeholder="https://" />}</Field>
      <Field label="DOI (optional)">{(id) => <Input id={id} value={f.doi} onChange={set("doi")} placeholder="10.xxxx/xxxxx" />}</Field>
      <Field label="Visibility after publication">{(id) => (
        <Select id={id} value={f.visibility} onChange={set("visibility")}><option value="PUBLIC">Public</option><option value="INSTITUTION">Institution members only</option></Select>
      )}</Field>
      <div className="sm:col-span-2"><Button type="submit" loading={busy}>Save draft</Button></div>
    </form>
  );
}
