"use client";

import { useState } from "react";
import { Button, Card, Field, Loading, PageHeader, Pagination, Select, StatusBadge, Table, Td } from "@/components/ui";
import { api, qs, type Paged } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Reservation } from "@/lib/types";

export default function Reservations() {
  const [status, setStatus] = useState("open");
  const [page, setPage] = useState(1);
  const list = useApi<Paged<Reservation>>(`/reservations${qs({ status, page })}`);
  return (
    <div>
      <PageHeader title="Reservations" subtitle="When a reserved title is returned, the copy is automatically held for the first member in the queue." />
      <Card className="mb-4 max-w-xs">
        <Field label="Status">{(id) => (
          <Select id={id} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="open">Open (waiting + ready)</option><option value="READY">Ready for pickup</option><option value="WAITING">Waiting</option>
            <option value="FULFILLED">Fulfilled</option><option value="EXPIRED">Expired</option><option value="CANCELLED">Cancelled</option><option value="">All</option>
          </Select>
        )}</Field>
      </Card>
      {list.loading && !list.data ? <Loading /> : (
        <>
          <Table head={["Book", "Member", "Requested", "Status", "Held copy / pickup by", ""]} empty={!list.data?.results.length}>
            {list.data?.results.map((r) => (
              <tr key={r.id}>
                <Td>{r.book_title}<div className="text-xs text-slate-500">{r.book_code}</div></Td>
                <Td>{r.member_name}<div className="text-xs text-slate-500">{r.member_library_id}</div></Td>
                <Td>{fmtDate(r.request_date)}</Td>
                <Td><StatusBadge status={r.status} label={r.status_display} />{r.queue_position && <div className="text-xs text-slate-500">#{r.queue_position} in queue</div>}</Td>
                <Td>{r.copy_code ? <><span className="font-mono">{r.copy_code}</span><div className="text-xs">until {fmtDate(r.ready_until)}</div></> : "—"}</Td>
                <Td>{(r.status === "WAITING" || r.status === "READY") && <Button size="sm" variant="secondary" onClick={() => confirm("Cancel this reservation?") && api.post(`/reservations/${r.id}/cancel`).then(list.reload)}>Cancel</Button>}</Td>
              </tr>
            ))}
          </Table>
          {list.data && <Pagination page={page} count={list.data.count} onPage={setPage} />}
        </>
      )}
    </div>
  );
}
