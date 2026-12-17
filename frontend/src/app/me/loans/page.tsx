"use client";

import Link from "next/link";
import { useState } from "react";
import { Alert, Badge, Button, Card, Loading, PageHeader, Pagination, StatusBadge, Table, Td } from "@/components/ui";
import RequireAuth from "@/components/RequireAuth";
import { api, ApiError, qs, type Paged } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Loan, Reservation } from "@/lib/types";

function MyLoans() {
  const active = useApi<Paged<Loan>>("/loans?status=ACTIVE&mine=1");
  const res = useApi<Paged<Reservation>>("/reservations?mine=1&status=open");
  const [page, setPage] = useState(1);
  const history = useApi<Paged<Loan>>(`/loans${qs({ mine: 1, page })}`);
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); setMsg({ tone: "success", text: ok }); active.reload(); res.reload(); history.reload(); }
    catch (e) { setMsg({ tone: "error", text: e instanceof ApiError ? e.message : "Failed" }); }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Loans & reservations" />
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <Card title="Current loans">
        {active.loading ? <Loading /> : (
          <Table head={["Book", "Copy", "Borrowed", "Due", "Status", "Fine", ""]} empty={!active.data?.results.length}>
            {active.data?.results.map((l) => (
              <tr key={l.id}>
                <Td><Link href={`/catalogue/${l.book_pk}`} className="text-brand-700 hover:underline">{l.book_title}</Link></Td>
                <Td className="font-mono text-xs">{l.copy_id}</Td>
                <Td>{fmtDate(l.checkout_date)}</Td>
                <Td>{fmtDate(l.due_date)}</Td>
                <Td>{l.is_overdue ? <Badge tone="red">Overdue {l.days_overdue}d</Badge> : <Badge tone="green">On time</Badge>}{l.renew_count > 0 && <span className="ml-1 text-xs text-slate-500">renewed {l.renew_count}×</span>}</Td>
                <Td>{parseFloat(l.current_fine) > 0 ? `${l.current_fine} ${l.currency}` : "—"}</Td>
                <Td>{!l.is_overdue && <Button size="sm" variant="secondary" onClick={() => act(() => api.post(`/loans/${l.id}/renew`), `Renewed '${l.book_title}'.`)}>Renew</Button>}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      <Card title="Reservations">
        <Table head={["Book", "Requested", "Status", "Queue / pickup", ""]} empty={!res.data?.results.length}>
          {res.data?.results.map((r) => (
            <tr key={r.id}>
              <Td><Link href={`/catalogue/${r.book}`} className="text-brand-700 hover:underline">{r.book_title}</Link></Td>
              <Td>{fmtDate(r.request_date)}</Td>
              <Td><StatusBadge status={r.status} label={r.status_display} /></Td>
              <Td>{r.status === "READY" ? `Collect by ${fmtDate(r.ready_until)} · ${r.location}` : `#${r.queue_position} in queue`}</Td>
              <Td><Button size="sm" variant="secondary" onClick={() => act(() => api.post(`/reservations/${r.id}/cancel`), "Reservation cancelled.")}>Cancel</Button></Td>
            </tr>
          ))}
        </Table>
      </Card>
      <Card title="Borrowing history">
        <Table head={["Book", "Borrowed", "Due", "Returned", "Status", "Fine"]} empty={!history.data?.results.length}>
          {history.data?.results.map((l) => (
            <tr key={l.id}>
              <Td>{l.book_title}</Td><Td>{fmtDate(l.checkout_date)}</Td><Td>{fmtDate(l.due_date)}</Td><Td>{fmtDate(l.return_date)}</Td>
              <Td><StatusBadge status={l.is_overdue ? "OVERDUE" : l.status} label={l.is_overdue ? "Overdue" : l.status_display} /></Td>
              <Td>{parseFloat(l.status === "ACTIVE" ? l.current_fine : l.fine_amount) > 0 ? `${l.status === "ACTIVE" ? l.current_fine : l.fine_amount} ${l.currency}${l.fine_paid ? " (paid)" : l.fine_waived ? " (waived)" : ""}` : "—"}</Td>
            </tr>
          ))}
        </Table>
        {history.data && <Pagination page={page} count={history.data.count} onPage={setPage} />}
      </Card>
    </div>
  );
}

export default function LoansPage() {
  return <RequireAuth approved><MyLoans /></RequireAuth>;
}
