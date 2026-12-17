"use client";

import { useEffect, useState } from "react";
import { Alert, Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Pagination, ReasonDialog, Select, Table, Td, Textarea } from "@/components/ui";
import { api, ApiError, openProtectedFile, qs, type Paged } from "@/lib/api";
import { ACCESS_LEVELS, MEMBER_TYPES, RESOURCE_TYPES } from "@/lib/constants";
import { fmtDate, fmtSize } from "@/lib/format";
import { useApi, useDebounced } from "@/lib/hooks";
import type { Category, DigitalResource } from "@/lib/types";

function ResourceForm({ initial, onClose, onSaved }: { initial: DigitalResource | null; onClose: () => void; onSaved: () => void }) {
  const cats = useApi<Category[]>("/categories");
  const [f, setF] = useState({
    title: initial?.title ?? "", authors: initial?.authors ?? "", resource_type: initial?.resource_type ?? "EBOOK", publisher: initial?.publisher ?? "",
    publication_year: initial?.publication_year?.toString() ?? "", description: initial?.description ?? "", keywords: initial?.keywords ?? "",
    external_url: initial?.external_url ?? "", access_level: initial?.access_level ?? "INSTITUTION", allow_download: initial?.allow_download ?? true,
  });
  const [allowed, setAllowed] = useState<string[]>(initial?.allowed_member_types ?? ["FACULTY", "RESEARCHER"]);
  const [catIds, setCatIds] = useState<number[]>(initial?.categories.map((c) => c.id) ?? []);
  const [file, setFile] = useState<File | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open onClose={onClose} title={initial ? "Edit resource" : "Upload digital resource"}>
      <form className="grid max-h-[70vh] gap-3 overflow-y-auto pr-1 sm:grid-cols-2" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr(null);
        const fd = new FormData();
        Object.entries(f).forEach(([k, v]) => fd.append(k, String(v)));
        fd.append("allowed_member_types", JSON.stringify(f.access_level === "RESTRICTED" ? allowed : []));
        catIds.forEach((c) => fd.append("category_ids", String(c)));
        if (file) fd.append("file", file);
        try { await api.form(initial ? `/digital/${initial.id}` : "/digital", fd, initial ? "PATCH" : "POST"); onSaved(); onClose(); }
        catch (x) { setErr(x as ApiError); } finally { setBusy(false); }
      }}>
        {err && <div className="sm:col-span-2"><Alert tone="error">{err.message}</Alert></div>}
        <div className="sm:col-span-2"><Field label="Title" required>{(id) => <Input id={id} required value={f.title} onChange={set("title")} />}</Field></div>
        <Field label="Author / contributor" required>{(id) => <Input id={id} required value={f.authors} onChange={set("authors")} />}</Field>
        <Field label="Type">{(id) => <Select id={id} value={f.resource_type} onChange={set("resource_type")}>{RESOURCE_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</Field>
        <Field label="Publisher (optional)">{(id) => <Input id={id} value={f.publisher} onChange={set("publisher")} />}</Field>
        <Field label="Year (optional)">{(id) => <Input id={id} type="number" value={f.publication_year} onChange={set("publication_year")} />}</Field>
        <div className="sm:col-span-2"><Field label="Description">{(id) => <Textarea id={id} rows={2} value={f.description} onChange={set("description")} />}</Field></div>
        <Field label="Keywords">{(id) => <Input id={id} value={f.keywords} onChange={set("keywords")} />}</Field>
        <Field label="Category">{(id) => (
          <Select id={id} multiple value={catIds.map(String)} onChange={(e) => setCatIds(Array.from(e.target.selectedOptions).map((o) => Number(o.value)))} className="h-24">
            {cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        )}</Field>
        <Field label="File" hint={initial?.original_filename ? `Current: ${initial.original_filename}` : "PDF, EPUB, DOCX, PPTX or TXT"} error={err?.field("file")}>{(id) => <Input id={id} type="file" accept=".pdf,.epub,.docx,.pptx,.txt" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />}</Field>
        <Field label="…or external link">{(id) => <Input id={id} type="url" value={f.external_url} onChange={set("external_url")} placeholder="https://" />}</Field>
        <Field label="Access" required>{(id) => <Select id={id} value={f.access_level} onChange={set("access_level")}>{ACCESS_LEVELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</Field>
        {f.access_level === "RESTRICTED" ? (
          <fieldset>
            <legend className="text-sm font-medium text-slate-700">Who may open it</legend>
            {MEMBER_TYPES.map(([v, l]) => (
              <label key={v} className="mr-3 inline-flex items-center gap-1 text-sm"><input type="checkbox" checked={allowed.includes(v)} onChange={(e) => setAllowed(e.target.checked ? [...allowed, v] : allowed.filter((x) => x !== v))} />{l}</label>
            ))}
          </fieldset>
        ) : <div />}
        <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={f.allow_download} onChange={(e) => setF({ ...f, allow_download: e.target.checked })} /> Allow download (otherwise view only)</label>
        <p className="text-xs text-slate-500 sm:col-span-2">Only upload material the library has the right to share.</p>
        <div className="sm:col-span-2 flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy}>Save</Button></div>
      </form>
    </Modal>
  );
}

export default function AdminDigital() {
  const [q, setQ] = useState("");
  const [active, setActive] = useState("");
  const [page, setPage] = useState(1);
  const [form, setForm] = useState<DigitalResource | "new" | null>(null);
  const [disabling, setDisabling] = useState<DigitalResource | null>(null);
  const [err, setErr] = useState("");
  const dq = useDebounced(q);
  useEffect(() => { setPage(1); }, [dq, active]);
  const list = useApi<Paged<DigitalResource>>(`/digital${qs({ q: dq, active, page })}`);
  return (
    <div>
      <PageHeader title="Digital library" actions={<Button onClick={() => setForm("new")}>Upload resource</Button>} />
      <Card className="mb-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Search">{(id) => <Input id={id} value={q} onChange={(e) => setQ(e.target.value)} />}</Field>
          <Field label="Show">{(id) => <Select id={id} value={active} onChange={(e) => setActive(e.target.value)}><option value="">All</option><option value="0">Disabled only</option></Select>}</Field>
        </div>
      </Card>
      {err && <div className="mb-4"><Alert tone="error">{err}</Alert></div>}
      {list.loading && !list.data ? <Loading /> : (
        <>
          <Table head={["Title", "Type", "Access", "File", "Views", "Added", ""]} empty={!list.data?.results.length}>
            {list.data?.results.map((r) => (
              <tr key={r.id} className={r.is_active ? "" : "bg-slate-50 text-slate-500"}>
                <Td><span className="font-medium">{r.title}</span><div className="text-xs">{r.authors}</div>{!r.is_active && <Badge tone="red">Disabled{r.disabled_reason && `: ${r.disabled_reason}`}</Badge>}</Td>
                <Td>{r.resource_type_display}</Td>
                <Td>{r.access_level_display}{r.access_level === "RESTRICTED" && <div className="text-xs">{r.allowed_member_types.join(", ")}</div>}</Td>
                <Td>{r.has_file ? <button className="text-brand-700 hover:underline" onClick={() => openProtectedFile(`/digital/${r.id}/file`).catch((e) => setErr(e.message))}>{r.file_type.toUpperCase()} {fmtSize(r.file_size)}</button> : r.external_url ? "Link" : "—"}</Td>
                <Td>{r.view_count}</Td><Td>{fmtDate(r.uploaded_at)}</Td>
                <Td><div className="flex gap-1">
                  <Button size="sm" variant="secondary" onClick={() => setForm(r)}>Edit</Button>
                  {r.is_active ? <Button size="sm" variant="danger" onClick={() => setDisabling(r)}>Disable</Button> : <Button size="sm" onClick={() => api.post(`/digital/${r.id}/enable`).then(list.reload)}>Enable</Button>}
                </div></Td>
              </tr>
            ))}
          </Table>
          {list.data && <Pagination page={page} count={list.data.count} onPage={setPage} />}
        </>
      )}
      {form && <ResourceForm initial={form === "new" ? null : form} onClose={() => setForm(null)} onSaved={list.reload} />}
      <ReasonDialog open={!!disabling} title={`Disable "${disabling?.title}"?`} label="Reason (kept in the record)" confirmText="Disable" danger
        onClose={() => setDisabling(null)} onConfirm={async (reason) => { await api.post(`/digital/${disabling!.id}/disable`, { reason }); list.reload(); }} />
    </div>
  );
}
