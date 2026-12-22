"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import Avatar from "@/components/Avatar";
import ScanInput from "@/components/ScanInput";
import { Alert, Badge, Button, Card, Input, PageHeader, Select, StatusBadge } from "@/components/ui";
import { api, ApiError, qs, type Paged } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import type { Book, Loan, Reservation } from "@/lib/types";

type MemberInfo = {
  member: { id: number; full_name: string; library_id: string; institutional_id: string; department: string; member_type: string; status: string; status_display: string; photo_url: string | null };
  eligibility: { eligible: boolean; reasons: string[]; active_loans: number; max_loans: number; loan_days: number; overdue_loans: number; outstanding_fines: string | null; currency: string };
  active_loans: Loan[];
  ready_reservations: Reservation[];
};
type CopyInfo = { copy_id: string; book_id: string; book_pk: number; title: string; authors: string; edition: string; location: string; status: string; status_display: string; can_checkout: boolean; on_hold_for: { id: number; name: string; library_id: string } | null; current_loan: Loan | null };

function errText(e: unknown) { return e instanceof ApiError ? e.message : "Could not reach the server."; }

function FindCopy({ onPick }: { onPick: (code: string) => void }) {
  const [q, setQ] = useState("");
  const [books, setBooks] = useState<Book[]>([]);
  const [open, setOpen] = useState<Book | null>(null);
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-brand-700">No barcode? Find the copy by title</summary>
      <form className="mt-2 flex gap-2" onSubmit={async (e) => { e.preventDefault(); setOpen(null); setBooks((await api.get<Paged<Book>>(`/books${qs({ q, availability: "available" })}`)).results); }}>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Title or author" aria-label="Find book by title" />
        <Button size="sm" type="submit" variant="secondary">Search</Button>
      </form>
      <ul className="mt-2 space-y-1">
        {books.map((b) => (
          <li key={b.id}>
            <button className="text-left text-brand-700 hover:underline" onClick={async () => setOpen(await api.get<Book>(`/books/${b.id}`))}>{b.title} ({b.available_copies} available)</button>
            {open?.id === b.id && (
              <ul className="ml-4 mt-1 space-y-1">
                {open.copies?.filter((c) => c.status === "AVAILABLE").map((c) => (
                  <li key={c.copy_id}><button className="font-mono text-brand-700 hover:underline" onClick={() => onPick(c.copy_id)}>{c.copy_id}</button> · {c.location}</li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

function Checkout() {
  const [member, setMember] = useState<MemberInfo | null>(null);
  const [copy, setCopy] = useState<CopyInfo | null>(null);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<Loan | null>(null);
  const [busy, setBusy] = useState(false);

  const scanMember = useCallback(async (code: string) => {
    setErr(""); setDone(null); setCopy(null); setMember(null);
    try { setMember(await api.post<MemberInfo>("/circulation/scan-member", { code })); } catch (e) { setErr(errText(e)); }
  }, []);
  const scanCopy = useCallback(async (code: string) => {
    setErr(""); setDone(null);
    try { setCopy(await api.get<CopyInfo>(`/circulation/copy-lookup${qs({ code })}`)); } catch (e) { setErr(errText(e)); setCopy(null); }
  }, []);
  const refreshMember = async () => member && setMember(await api.post<MemberInfo>("/circulation/scan-member", { code: member.member.library_id }));

  const confirm = async () => {
    if (!member || !copy) return;
    setBusy(true); setErr("");
    try {
      const loan = await api.post<Loan>("/circulation/checkout", { member_id: member.member.id, copy_id: copy.copy_id, confirm: true });
      setDone(loan); setCopy(null); await refreshMember();
    } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };

  const el = member?.eligibility;
  const holdBlocks = copy?.on_hold_for && copy.on_hold_for.id !== member?.member.id;
  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <div className="space-y-4">
        <Card title="1. Scan member card">
          <ScanInput label="Member QR or library ID" placeholder="Scan QR, or type library ID / student ID" onScan={scanMember} autoFocus={!member} />
          {member && (
            <div className="mt-4 rounded-md border border-slate-200 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-start gap-4">
                  <Avatar name={member.member.full_name} photoUrl={member.member.photo_url} size={80} />
                  <div>
                    <p className="text-lg font-semibold">{member.member.full_name}</p>
                    <p className="text-sm text-slate-600"><span className="font-mono">{member.member.library_id}</span> · {member.member.institutional_id} · {member.member.member_type} · {member.member.department}</p>
                    {!member.member.photo_url && <p className="mt-1 text-xs text-slate-500">No photo on file. Check their student or staff ID card if unsure.</p>}
                  </div>
                </div>
                <StatusBadge status={member.member.status} label={member.member.status_display} />
              </div>
              <p className="mt-2 text-sm">Loans: <strong>{el!.active_loans} / {el!.max_loans}</strong> · Loan period {el!.loan_days} days{el!.outstanding_fines !== null && <> · Fines: <strong>{el!.outstanding_fines} {el!.currency}</strong></>}</p>
              {el!.eligible ? <div className="mt-2"><Badge tone="green">Can borrow</Badge></div> : <div className="mt-2"><Alert tone="error">{el!.reasons.join(" ")}</Alert></div>}
              {member.ready_reservations.map((r) => <p key={r.id} className="mt-2 text-sm text-emerald-800">📦 Hold ready: {r.book_title} — copy {r.copy_code} ({r.location})</p>)}
              {member.active_loans.length > 0 && (
                <ul className="mt-3 space-y-1 text-sm">
                  {member.active_loans.map((l) => <li key={l.id}>• {l.book_title} <span className="font-mono text-xs">({l.copy_id})</span> — due {fmtDate(l.due_date)} {l.is_overdue && <Badge tone="red">overdue</Badge>}</li>)}
                </ul>
              )}
              <Link className="mt-2 inline-block text-sm text-brand-700 hover:underline" href={`/admin/users/${member.member.id}`}>Open member record →</Link>
            </div>
          )}
        </Card>
      </div>
      <div className="space-y-4">
        <Card title="2. Scan or select book copy">
          <ScanInput label="Copy ID" placeholder="e.g. CP-00001-01" onScan={scanCopy} disabled={!member || !el?.eligible} autoFocus={!!member} />
          {member && el?.eligible && <div className="mt-2"><FindCopy onPick={scanCopy} /></div>}
          {copy && (
            <div className="mt-4 rounded-md border border-slate-200 p-4">
              <p className="font-semibold">{copy.title}</p>
              <p className="text-sm text-slate-600">{copy.authors} · <span className="font-mono">{copy.copy_id}</span> · {copy.location}</p>
              <div className="mt-2"><StatusBadge status={copy.status} label={copy.status_display} /></div>
              {copy.current_loan && <Alert tone="warning">On loan to {copy.current_loan.member_name} until {fmtDate(copy.current_loan.due_date)}.</Alert>}
              {holdBlocks && <div className="mt-2"><Alert tone="warning">Held for {copy.on_hold_for!.name} ({copy.on_hold_for!.library_id}).</Alert></div>}
            </div>
          )}
        </Card>
        <Card title="3. Confirm">
          {err && <div className="mb-3"><Alert tone="error">{err}</Alert></div>}
          {done && <div className="mb-3"><Alert tone="success">✅ Loan created: <strong>{done.book_title}</strong> ({done.copy_id}) to {done.member_name}. Due <strong>{fmtDate(done.due_date)}</strong>.</Alert></div>}
          {member && copy && copy.can_checkout && !holdBlocks && el?.eligible ? (
            <div className="space-y-3">
              <p>Lend <strong>{copy.title}</strong> (<span className="font-mono">{copy.copy_id}</span>) to <strong>{member.member.full_name}</strong> for {el.loan_days} days?</p>
              <div className="flex gap-2">
                <Button onClick={confirm} loading={busy}>Confirm checkout</Button>
                <Button variant="secondary" onClick={() => setCopy(null)}>Cancel</Button>
              </div>
            </div>
          ) : <p className="text-sm text-slate-500">Scan a member, then a book copy. Scanning the card alone never creates a loan.</p>}
          {(member || done) && <Button variant="ghost" size="sm" className="mt-3" onClick={() => { setMember(null); setCopy(null); setDone(null); setErr(""); }}>Start with next member</Button>}
        </Card>
      </div>
    </div>
  );
}

function Return() {
  const [copy, setCopy] = useState<CopyInfo | null>(null);
  const [condition, setCondition] = useState("GOOD");
  const [err, setErr] = useState("");
  const [result, setResult] = useState<(Loan & { copy_new_status: string; held_for: string | null }) | null>(null);
  const [busy, setBusy] = useState(false);
  const scan = useCallback(async (code: string) => {
    setErr(""); setResult(null); setCondition("GOOD");
    try { setCopy(await api.get<CopyInfo>(`/circulation/copy-lookup${qs({ code })}`)); } catch (e) { setErr(errText(e)); setCopy(null); }
  }, []);
  const loan = copy?.current_loan;
  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <Card title="Scan returned book">
        <ScanInput label="Returned copy ID" placeholder="Scan copy barcode" onScan={scan} autoFocus />
        {err && <div className="mt-3"><Alert tone="error">{err}</Alert></div>}
        {copy && !loan && <div className="mt-3"><Alert tone="warning">{copy.copy_id} ({copy.title}) is not on loan. Status: {copy.status_display}.</Alert></div>}
      </Card>
      {loan && (
        <Card title="Confirm return">
          <p className="font-semibold">{loan.book_title} <span className="font-mono text-sm">({loan.copy_id})</span></p>
          <p className="text-sm text-slate-600">Borrowed by {loan.member_name} ({loan.member_library_id}) on {fmtDate(loan.checkout_date)}; due {fmtDate(loan.due_date)}.</p>
          {loan.is_overdue && <div className="mt-2"><Alert tone="warning">Overdue by {loan.days_overdue} day(s). Fine: {loan.current_fine} {loan.currency}.</Alert></div>}
          <label className="mt-4 block text-sm font-medium" htmlFor="cond">Condition</label>
          <Select id="cond" value={condition} onChange={(e) => setCondition(e.target.value)} className="mt-1 max-w-xs">
            <option value="GOOD">Good – back on shelf</option>
            <option value="DAMAGED">Damaged</option>
            <option value="LOST">Lost (reported by member)</option>
          </Select>
          <Button className="mt-4" loading={busy} onClick={async () => {
            setBusy(true); setErr("");
            try { setResult(await api.post("/circulation/return", { copy_id: loan.copy_id, condition })); setCopy(null); } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
          }}>Confirm return</Button>
        </Card>
      )}
      {result && (
        <Card title="Return recorded">
          <Alert tone="success">✅ {result.book_title} returned by {result.member_name}. Copy is now <strong>{result.copy_new_status}</strong>.</Alert>
          {parseFloat(result.fine_amount) > 0 && <p className="mt-2">Fine due: <strong>{result.fine_amount} {result.currency}</strong> (record payment in Loans).</p>}
          {result.held_for && <p className="mt-2 rounded bg-violet-50 p-2 text-violet-900">📦 Put this copy on the holds shelf for <strong>{result.held_for}</strong>.</p>}
          <p className="mt-2 text-sm text-slate-600">Return it to: {result.location}</p>
        </Card>
      )}
    </div>
  );
}

export default function CirculationDesk() {
  const [tab, setTab] = useState<"out" | "in">("out");
  return (
    <div>
      <PageHeader title="Circulation desk" subtitle="Works with a USB QR/barcode scanner or the camera." />
      <div className="mb-6 flex gap-2" role="tablist">
        <Button role="tab" aria-selected={tab === "out"} variant={tab === "out" ? "primary" : "secondary"} onClick={() => setTab("out")}>Checkout</Button>
        <Button role="tab" aria-selected={tab === "in"} variant={tab === "in" ? "primary" : "secondary"} onClick={() => setTab("in")}>Return</Button>
      </div>
      {tab === "out" ? <Checkout /> : <Return />}
    </div>
  );
}
