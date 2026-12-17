"use client";

import { useState } from "react";
import { Alert, Button, Field, Input, Textarea } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import type { Book, Category } from "@/lib/types";

type Dup = { id: number; book_id: string; title: string; authors: string; edition: string; reason: string };

export default function BookForm({ initial, onSaved }: { initial?: Book; onSaved: (b: Book) => void }) {
  const cats = useApi<Category[]>("/categories?all=1");
  const [f, setF] = useState({
    title: initial?.title ?? "", authors: initial?.authors ?? "", edition: initial?.edition ?? "", publisher: initial?.publisher ?? "",
    publication_year: initial?.publication_year?.toString() ?? "", isbn: initial?.isbn ?? "", description: initial?.description ?? "", keywords: initial?.keywords ?? "",
  });
  const [catIds, setCatIds] = useState<number[]>(initial?.categories.map((c) => c.id) ?? []);
  const [copies, setCopies] = useState({ count: "1", floor: "", almirah_no: "", row_no: "" });
  const [dups, setDups] = useState<Dup[] | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  const save = async (confirmDuplicate = false) => {
    setBusy(true); setErr(null);
    const body: Record<string, unknown> = { ...f, publication_year: f.publication_year ? Number(f.publication_year) : null, category_ids: catIds };
    try {
      if (initial) {
        onSaved(await api.patch<Book>(`/books/${initial.id}`, body));
      } else {
        const n = Number(copies.count) || 0;
        if (n > 0 && (!copies.floor || !copies.almirah_no || !copies.row_no)) { setErr(new ApiError(400, { detail: "Enter floor, almirah and row for the copies." })); setBusy(false); return; }
        body.initial_copies = Array.from({ length: n }, () => ({ floor: copies.floor, almirah_no: copies.almirah_no, row_no: copies.row_no }));
        body.confirm_duplicate = confirmDuplicate;
        onSaved(await api.post<Book>("/books", body));
      }
    } catch (x) {
      if (x instanceof ApiError && x.status === 409) setDups(x.data.duplicates as Dup[]);
      else setErr(x as ApiError);
    } finally { setBusy(false); }
  };

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
      {err && <Alert tone="error">{err.message}</Alert>}
      {dups && (
        <Alert tone="warning">
          <p className="font-semibold">This may already be in the catalogue:</p>
          <ul className="my-2 list-disc pl-5">
            {dups.map((d) => <li key={d.id}><a className="underline" href={`/admin/books/${d.id}`}>{d.book_id} – {d.title}</a> ({d.authors}{d.edition && `, ${d.edition}`}) — {d.reason}</li>)}
          </ul>
          <p>If it is the same book, open it and add copies instead.</p>
          <Button type="button" size="sm" variant="secondary" className="mt-2" onClick={() => { setDups(null); save(true); }}>It&apos;s different – create anyway</Button>
        </Alert>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label="Title" required error={err?.field("title")}>{(id) => <Input id={id} required value={f.title} onChange={set("title")} />}</Field></div>
        <Field label="Author(s)" required hint="Comma-separated" error={err?.field("authors")}>{(id) => <Input id={id} required value={f.authors} onChange={set("authors")} />}</Field>
        <Field label="Edition">{(id) => <Input id={id} value={f.edition} onChange={set("edition")} placeholder="e.g. 3rd" />}</Field>
        <Field label="Publisher">{(id) => <Input id={id} value={f.publisher} onChange={set("publisher")} />}</Field>
        <Field label="Publication year" error={err?.field("publication_year")}>{(id) => <Input id={id} type="number" min={1000} max={2100} value={f.publication_year} onChange={set("publication_year")} />}</Field>
        <Field label="ISBN">{(id) => <Input id={id} value={f.isbn} onChange={set("isbn")} />}</Field>
        <Field label="Keywords" hint="Used by search and the AI assistant">{(id) => <Input id={id} value={f.keywords} onChange={set("keywords")} />}</Field>
        <div className="sm:col-span-2"><Field label="Description">{(id) => <Textarea id={id} rows={3} value={f.description} onChange={set("description")} />}</Field></div>
      </div>
      <fieldset>
        <legend className="text-sm font-medium text-slate-700">Categories</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {cats.data?.map((c) => (
            <label key={c.id} className={`cursor-pointer rounded-full border px-3 py-1 text-sm ${catIds.includes(c.id) ? "border-brand-600 bg-brand-50 text-brand-800" : "border-slate-300"} ${!c.is_active ? "opacity-50" : ""}`}>
              <input type="checkbox" className="sr-only" checked={catIds.includes(c.id)} onChange={(e) => setCatIds(e.target.checked ? [...catIds, c.id] : catIds.filter((x) => x !== c.id))} />
              {c.name}
            </label>
          ))}
        </div>
      </fieldset>
      {!initial && (
        <fieldset className="rounded-md border border-slate-200 p-4">
          <legend className="px-1 text-sm font-medium text-slate-700">Physical copies</legend>
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Number of copies">{(id) => <Input id={id} type="number" min={0} max={50} value={copies.count} onChange={(e) => setCopies({ ...copies, count: e.target.value })} />}</Field>
            <Field label="Floor">{(id) => <Input id={id} value={copies.floor} onChange={(e) => setCopies({ ...copies, floor: e.target.value })} />}</Field>
            <Field label="Almirah / shelf">{(id) => <Input id={id} value={copies.almirah_no} onChange={(e) => setCopies({ ...copies, almirah_no: e.target.value })} />}</Field>
            <Field label="Row">{(id) => <Input id={id} value={copies.row_no} onChange={(e) => setCopies({ ...copies, row_no: e.target.value })} />}</Field>
          </div>
          <p className="mt-2 text-xs text-slate-500">Each copy gets its own Copy ID. You can move individual copies later.</p>
        </fieldset>
      )}
      <Button type="submit" loading={busy}>{initial ? "Save changes" : "Add to catalogue"}</Button>
    </form>
  );
}
