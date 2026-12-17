"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Alert, Badge, Button, Card, Field, Input, LinkButton, Loading, Modal, PageHeader, Pagination, Select, Table, Td } from "@/components/ui";
import { api, ApiError, downloadCsv, qs, type Paged } from "@/lib/api";
import { useApi, useDebounced } from "@/lib/hooks";
import type { Book, Category } from "@/lib/types";

type Report = { ok: boolean; errors: { row: number; error: string }[]; warnings?: { row: number; warning: string }[]; created: number; skipped: number; dry_run?: boolean };

function ImportCsv({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (dry: boolean) => {
    if (!file) return;
    setBusy(true);
    const fd = new FormData();
    fd.append("file", file);
    fd.append("dry_run", dry ? "1" : "0");
    try { setReport(await api.form<Report>("/books/import-csv", fd)); if (!dry) onDone(); }
    catch (e) { setReport(e instanceof ApiError ? (e.data as unknown as Report) : null); }
    finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={() => { onClose(); setReport(null); }} title="Import books from CSV">
      <p className="text-sm text-slate-600">Use the template. Rows are checked first; nothing is saved if any row has an error. Likely duplicates are skipped.</p>
      <button className="mt-2 text-sm text-brand-700 underline" onClick={() => downloadCsv("/books/csv-template", "catalogue_import_template.csv")}>Download template</button>
      <input type="file" accept=".csv" className="mt-4 block" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setReport(null); }} aria-label="CSV file" />
      <div className="mt-4 flex gap-2">
        <Button variant="secondary" disabled={!file} loading={busy} onClick={() => run(true)}>Check file</Button>
        <Button disabled={!file || !report?.ok || !report.dry_run} loading={busy} onClick={() => run(false)}>Import</Button>
      </div>
      {report && (
        <div className="mt-4 space-y-2 text-sm">
          {report.ok ? <Alert tone="success">{report.dry_run ? "Check passed:" : "Imported:"} {report.created} new title(s), {report.skipped} skipped.</Alert> : <Alert tone="error">Fix these rows and try again.</Alert>}
          <ul className="max-h-48 overflow-y-auto">
            {report.errors?.map((e, i) => <li key={i} className="text-red-700">Row {e.row}: {e.error}</li>)}
            {report.warnings?.map((w, i) => <li key={i} className="text-amber-700">Row {w.row}: {w.warning}</li>)}
          </ul>
        </div>
      )}
    </Modal>
  );
}

export default function AdminBooks() {
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [archived, setArchived] = useState("");
  const [page, setPage] = useState(1);
  const [importing, setImporting] = useState(false);
  const dq = useDebounced(q);
  useEffect(() => { setPage(1); }, [dq, category, archived]);
  const cats = useApi<Category[]>("/categories?all=1");
  const books = useApi<Paged<Book>>(`/books${qs({ q: dq, category, archived, page, sort: "-created_at" })}`);
  return (
    <div>
      <PageHeader title="Books & copies" actions={<><Button variant="secondary" onClick={() => setImporting(true)}>Import CSV</Button><LinkButton href="/admin/books/new">Add book</LinkButton></>} />
      <Card className="mb-4">
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="Search">{(id) => <Input id={id} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Title, author, Book ID, ISBN" />}</Field>
          <Field label="Category">{(id) => <Select id={id} value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All</option>{cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}</Field>
          <Field label="Show">{(id) => <Select id={id} value={archived} onChange={(e) => setArchived(e.target.value)}><option value="">Active titles</option><option value="1">Archived titles</option><option value="all">All</option></Select>}</Field>
        </div>
      </Card>
      {books.loading && !books.data ? <Loading /> : (
        <>
          <Table head={["Book ID", "Title", "Authors", "Edition", "Categories", "Copies"]} empty={!books.data?.results.length}>
            {books.data?.results.map((b) => (
              <tr key={b.id}>
                <Td className="font-mono">{b.book_id}</Td>
                <Td><Link href={`/admin/books/${b.id}`} className="font-medium text-brand-700 hover:underline">{b.title}</Link>{b.is_archived && <> <Badge tone="red">Archived</Badge></>}</Td>
                <Td>{b.authors}</Td><Td>{b.edition}</Td>
                <Td>{b.categories.map((c) => c.name).join(", ")}</Td>
                <Td>{b.available_copies} / {b.total_copies}</Td>
              </tr>
            ))}
          </Table>
          {books.data && <Pagination page={page} count={books.data.count} onPage={setPage} />}
        </>
      )}
      <ImportCsv open={importing} onClose={() => setImporting(false)} onDone={books.reload} />
    </div>
  );
}
