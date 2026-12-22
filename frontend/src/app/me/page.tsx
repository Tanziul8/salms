"use client";

import Link from "next/link";
import { useState } from "react";
import { Alert, Badge, Button, Card, Field, Input, Loading, PageHeader, Select, StatusBadge } from "@/components/ui";
import { api, ApiError, type Paged } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { MEMBER_TYPES } from "@/lib/constants";
import { fmtDate } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Loan, Reservation } from "@/lib/types";
import DepartmentSelect from "@/components/DepartmentSelect";

function CorrectionForm() {
  const { user, reload } = useAuth();
  const [f, setF] = useState({ full_name: user!.full_name, institutional_id: user!.institutional_id, department: user!.department, phone: user!.phone, member_type: user!.member_type });
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      try { await api.post("/me/resubmit", f); await reload(); } catch (x) { setErr(x as ApiError); } finally { setBusy(false); }
    }}>
      {err && <div className="sm:col-span-2"><Alert tone="error">{err.message}</Alert></div>}
      <Field label="Full name">{(id) => <Input id={id} value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} />}</Field>
      <Field label="Student / staff ID">{(id) => <Input id={id} value={f.institutional_id} onChange={(e) => setF({ ...f, institutional_id: e.target.value })} />}</Field>
      <Field label="Department">{(id) => <DepartmentSelect id={id} value={f.department} onChange={(v) => setF({ ...f, department: v })} />}</Field>
      <Field label="Member type">{(id) => (
        <Select id={id} value={f.member_type} onChange={(e) => setF({ ...f, member_type: e.target.value })}>{MEMBER_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
      )}</Field>
      <div className="sm:col-span-2"><Button type="submit" loading={busy}>Resubmit for approval</Button></div>
    </form>
  );
}

export default function MyOverview() {
  const { user } = useAuth();
  const active = user?.status === "ACTIVE";
  const loans = useApi<Paged<Loan>>(active ? "/loans?status=ACTIVE&mine=1" : null);
  const res = useApi<Paged<Reservation>>(active ? "/reservations?status=open&mine=1" : null);
  if (!user) return <Loading />;

  if (!active)
    return (
      <div>
        <PageHeader title={`Hello, ${user.full_name}`} />
        <Card>
          <p>Account status: <StatusBadge status={user.status} label={user.status_display} /></p>
          {user.status === "PENDING" && <p className="mt-3 text-slate-700">Your registration is waiting for approval by the library. You can browse the catalogue meanwhile, but borrowing, the digital card and the AI assistant are enabled after approval.</p>}
          {user.status === "CORRECTION_REQUESTED" && (
            <>
              <Alert tone="warning">The library asked you to correct your details: <strong>{user.status_note}</strong></Alert>
              <CorrectionForm />
            </>
          )}
        </Card>
      </div>
    );

  const due = loans.data?.results ?? [];
  const overdue = due.filter((l) => l.is_overdue);
  const ready = res.data?.results.filter((r) => r.status === "READY") ?? [];
  const fines = due.reduce((s, l) => s + parseFloat(l.current_fine || "0"), 0);

  return (
    <div className="space-y-6">
      <PageHeader title={`Hello, ${user.full_name}`} subtitle={<>Library ID <span className="font-mono font-semibold">{user.library_id}</span> · {user.member_type_display} · {user.department}</>} />
      {overdue.length > 0 && <Alert tone="error">You have {overdue.length} overdue book(s). Please return them to avoid further fines.</Alert>}
      {ready.map((r) => <Alert key={r.id} tone="success">📚 <strong>{r.book_title}</strong> is ready for pickup until {fmtDate(r.ready_until)} ({r.location}).</Alert>)}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card><p className="text-sm text-slate-500">Books on loan</p><p className="text-3xl font-bold">{due.length}</p></Card>
        <Card><p className="text-sm text-slate-500">Open reservations</p><p className="text-3xl font-bold">{res.data?.count ?? "–"}</p></Card>
        <Card><p className="text-sm text-slate-500">Fines accruing</p><p className="text-3xl font-bold">{fines.toFixed(2)} <span className="text-base font-normal">{due[0]?.currency ?? ""}</span></p></Card>
      </div>
      <Card title="Current loans" actions={<Link href="/me/loans" className="text-sm text-brand-700 hover:underline">Details & history →</Link>}>
        {loans.loading ? <Loading /> : due.length ? (
          <ul className="divide-y">
            {due.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div><Link href={`/catalogue/${l.book_pk}`} className="font-medium text-brand-700 hover:underline">{l.book_title}</Link><p className="text-xs text-slate-500">{l.copy_id}</p></div>
                {l.is_overdue ? <Badge tone="red">Overdue by {l.days_overdue} day(s)</Badge> : <Badge tone="green">Due {fmtDate(l.due_date)}</Badge>}
              </li>
            ))}
          </ul>
        ) : <p className="text-slate-600">No books on loan. <Link href="/catalogue" className="text-brand-700 hover:underline">Browse the catalogue</Link> or <Link href="/assistant" className="text-brand-700 hover:underline">ask the AI assistant</Link>.</p>}
      </Card>
    </div>
  );
}
