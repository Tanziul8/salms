"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import BookForm from "@/components/BookForm";
import { Alert, Button, Card, Field, Input, Loading, Modal, PageHeader, Select, StatusBadge, Table, Td } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { COPY_STATUSES } from "@/lib/constants";
import { useApi } from "@/lib/hooks";
import type { Book, Copy } from "@/lib/types";

function CopyEditor({ copy, bookId, onClose, onSaved }: { copy: Copy | "new"; bookId: number; onClose: () => void; onSaved: () => void }) {
  const isNew = copy === "new";
  const c = isNew ? null : copy;
  const [f, setF] = useState({ floor: c?.floor ?? "", almirah_no: c?.almirah_no ?? "", row_no: c?.row_no ?? "", status: c?.status ?? "AVAILABLE", acquisition_date: c?.acquisition_date ?? "", acquisition_source: c?.acquisition_source ?? "", notes: c?.notes ?? "" });
  const [err, setErr] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open onClose={onClose} title={isNew ? "Add a copy" : `Edit ${c!.copy_id}`}>
      <form className="grid gap-3 sm:grid-cols-3" onSubmit={async (e) => {
        e.preventDefault();
        const body = { ...f, acquisition_date: f.acquisition_date || null, book: bookId };
        try { if (isNew) await api.post("/copies", body); else await api.patch(`/copies/${c!.id}`, body); onSaved(); onClose(); }
        catch (x) { setErr(x instanceof ApiError ? x.message : "Failed"); }
      }}>
        {err && <div className="sm:col-span-3"><Alert tone="error">{err}</Alert></div>}
        <Field label="Floor" required>{(id) => <Input id={id} required value={f.floor} onChange={set("floor")} />}</Field>
        <Field label="Almirah / shelf" required>{(id) => <Input id={id} required value={f.almirah_no} onChange={set("almirah_no")} />}</Field>
        <Field label="Row" required>{(id) => <Input id={id} required value={f.row_no} onChange={set("row_no")} />}</Field>
        <Field label="Status">{(id) => (
          <Select id={id} value={f.status} onChange={set("status")} disabled={f.status === "BORROWED" || f.status === "RESERVED"}>
            {COPY_STATUSES.filter(([v]) => (v !== "BORROWED" && v !== "RESERVED") || v === f.status).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
        )}</Field>
        <Field label="Acquired on">{(id) => <Input id={id} type="date" value={f.acquisition_date} onChange={set("acquisition_date")} />}</Field>
        <Field label="Source">{(id) => <Input id={id} value={f.acquisition_source} onChange={set("acquisition_source")} placeholder="Purchase / donation" />}</Field>
        <div className="sm:col-span-3"><Field label="Notes">{(id) => <Input id={id} value={f.notes} onChange={set("notes")} />}</Field></div>
        <div className="sm:col-span-3 flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit">Save</Button></div>
      </form>
    </Modal>
  );
}

export default function AdminBook() {
  const { id } = useParams<{ id: string }>();
  const { data: b, loading, reload, setData } = useApi<Book>(`/books/${id}`);
  const [editing, setEditing] = useState<Copy | "new" | null>(null);
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  if (loading || !b) return <Loading />;
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); setMsg({ tone: "success", text: ok }); reload(); } catch (e) { setMsg({ tone: "error", text: e instanceof ApiError ? e.message : "Failed" }); }
  };
  return (
    <div className="space-y-6">
      <Link href="/admin/books" className="text-sm text-brand-700 hover:underline">← Books</Link>
      <PageHeader title={b.title} subtitle={<><span className="font-mono">{b.book_id}</span> · {b.available_copies} of {b.total_copies} available{b.is_archived && " · ARCHIVED"}</>}
        actions={<>
          <Link href={`/admin/loans?book=${b.id}`} className="rounded-md border border-slate-300 bg-white px-4 py-2 hover:bg-slate-50">Borrower history</Link>
          {b.is_archived
            ? <Button variant="secondary" onClick={() => run(() => api.post(`/books/${b.id}/unarchive`), "Restored.")}>Unarchive</Button>
            : <Button variant="danger" onClick={() => confirm("Archive this title? Its copies will be marked Archived and hidden from members.") && run(() => api.post(`/books/${b.id}/archive`), "Archived.")}>Archive</Button>}
        </>} />
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <Card title="Copies & shelf locations" actions={<Button size="sm" onClick={() => setEditing("new")}>Add copy</Button>}>
        <Table head={["Copy ID", "Location", "Status", "Acquired", "Notes", ""]} empty={!b.copies?.length}>
          {b.copies?.map((c) => (
            <tr key={c.copy_id}>
              <Td className="font-mono">{c.copy_id}</Td><Td>{c.location}</Td><Td><StatusBadge status={c.status} label={c.status_display} /></Td>
              <Td>{c.acquisition_date ?? "—"}</Td><Td>{c.notes}</Td>
              <Td><Button size="sm" variant="secondary" onClick={() => setEditing(c)}>Edit</Button></Td>
            </tr>
          ))}
        </Table>
      </Card>
      <Card title="Catalogue record"><BookForm initial={b} onSaved={(nb) => { setData({ ...b, ...nb }); setMsg({ tone: "success", text: "Saved." }); reload(); }} /></Card>
      {editing && <CopyEditor copy={editing} bookId={b.id} onClose={() => setEditing(null)} onSaved={reload} />}
    </div>
  );
}
