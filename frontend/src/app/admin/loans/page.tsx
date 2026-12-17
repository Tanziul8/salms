"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Alert, Badge, Button, Card, Field, Input, Loading, PageHeader, Pagination, Select, StatusBadge, Table, Td } from "@/components/ui";
import { api, ApiError, downloadCsv, qs, type Paged } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useApi, useDebounced } from "@/lib/hooks";
import type { Loan } from "@/lib/types";

function Loans() {
  const sp = useSearchParams();
  const [q, setQ] = useState(sp.get("q") ?? "");
  const [status, setStatus] = useState(sp.get("status") ?? "");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [msg, setMsg] = useState("");
  const dq = useDebounced(q);
  useEffect(() => { setPage(1); }, [dq, status, from, to]);
  const loans = useApi<Paged<Loan>>(`/loans${qs({ q: dq, status, from, to, page, member: sp.get("member"), book: sp.get("book") })}`);

  return (
    <div>
      <PageHeader title="Loans & borrowers" subtitle="Search by member name, library ID, student ID, book title, Book ID or copy ID to see current and past borrowers."
        actions={<Button variant="secondary" onClick={() => downloadCsv(`/reports/circulation${qs({ export: "csv", from, to })}`, "circulation.csv")}>Export CSV</Button>} />
      <Card className="mb-4">
        <div className="grid gap-4 md:grid-cols-4">
          <Field label="Search">{(id) => <Input id={id} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, ID, title…" />}</Field>
          <Field label="Status">{(id) => (
            <Select id={id} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All</option><option value="ACTIVE">Active</option><option value="overdue">Overdue</option>
              <option value="RETURNED">Returned</option><option value="LOST">Lost</option><option value="fines">Unpaid fines</option>
            </Select>
          )}</Field>
          <Field label="Borrowed from">{(id) => <Input id={id} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
          <Field label="Borrowed to">{(id) => <Input id={id} type="date" value={to} onChange={(e) => setTo(e.target.value)} />}</Field>
        </div>
      </Card>
      {msg && <div className="mb-4"><Alert tone="error">{msg}</Alert></div>}
      {loans.loading && !loans.data ? <Loading /> : (
        <>
          <Table head={["Book / copy", "Member", "Borrowed", "Due", "Returned", "Status", "Fine", ""]} empty={!loans.data?.results.length}>
            {loans.data?.results.map((l) => (
              <tr key={l.id}>
                <Td><Link href={`/admin/books/${l.book_pk}`} className="text-brand-700 hover:underline">{l.book_title}</Link><div className="font-mono text-xs text-slate-500">{l.copy_id}</div></Td>
                <Td><Link href={`/admin/users/${l.member_id}`} className="text-brand-700 hover:underline">{l.member_name}</Link><div className="text-xs text-slate-500">{l.member_library_id}</div></Td>
                <Td>{fmtDate(l.checkout_date)}<div className="text-xs text-slate-500">by {l.processed_by_name}</div></Td>
                <Td>{fmtDate(l.due_date)}{l.renew_count > 0 && <div className="text-xs text-slate-500">renewed {l.renew_count}×</div>}</Td>
                <Td>{fmtDate(l.return_date)}{l.return_condition && l.return_condition !== "GOOD" && <div><Badge tone="red">{l.return_condition}</Badge></div>}</Td>
                <Td><StatusBadge status={l.is_overdue ? "OVERDUE" : l.status} label={l.is_overdue ? `Overdue ${l.days_overdue}d` : l.status_display} /></Td>
                <Td>{parseFloat(l.current_fine) > 0 ? <>{l.current_fine} {l.currency}{l.fine_paid && <div className="text-xs text-emerald-700">paid</div>}{l.fine_waived && <div className="text-xs text-slate-500">waived</div>}</> : "—"}</Td>
                <Td>
                  {l.status !== "ACTIVE" && parseFloat(l.fine_amount) > 0 && !l.fine_paid && !l.fine_waived && (
                    <div className="flex flex-col gap-1">
                      <Button size="sm" onClick={() => api.post(`/loans/${l.id}/settle-fine`, { mode: "paid" }).then(loans.reload).catch((e) => setMsg(e instanceof ApiError ? e.message : "Failed"))}>Mark paid</Button>
                      <Button size="sm" variant="secondary" onClick={() => confirm("Waive this fine?") && api.post(`/loans/${l.id}/settle-fine`, { mode: "waived" }).then(loans.reload)}>Waive</Button>
                    </div>
                  )}
                  {l.status === "ACTIVE" && <Button size="sm" variant="secondary" onClick={() => api.post(`/loans/${l.id}/renew`).then(loans.reload).catch((e) => setMsg(e instanceof ApiError ? e.message : "Failed"))}>Renew</Button>}
                </Td>
              </tr>
            ))}
          </Table>
          {loans.data && <Pagination page={page} count={loans.data.count} onPage={setPage} />}
        </>
      )}
    </div>
  );
}

export default function Page() { return <Suspense><Loans /></Suspense>; }
