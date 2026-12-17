"use client";

import { useEffect, useState } from "react";
import RequireAuth from "@/components/RequireAuth";
import { Card, Field, Input, Loading, PageHeader, Pagination, Table, Td } from "@/components/ui";
import { qs, type Paged } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import { useApi, useDebounced } from "@/lib/hooks";

type Log = { id: number; actor_label: string; action: string; entity_type: string; entity_id: string; entity_label: string; timestamp: string; ip_address: string | null; metadata: Record<string, unknown> };

function Audit() {
  const [action, setAction] = useState("");
  const [actor, setActor] = useState("");
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const da = useDebounced(action), dac = useDebounced(actor), dq = useDebounced(q);
  useEffect(() => { setPage(1); }, [da, dac, dq, from, to]);
  const logs = useApi<Paged<Log>>(`/audit-logs${qs({ action: da, actor: dac, q: dq, from, to, page })}`);
  return (
    <div>
      <PageHeader title="Audit log" subtitle="Who did what, when, and to which record." />
      <Card className="mb-4">
        <div className="grid gap-4 md:grid-cols-5">
          <Field label="Action starts with">{(id) => <Input id={id} value={action} onChange={(e) => setAction(e.target.value)} placeholder="e.g. loan. or user.approved" />}</Field>
          <Field label="Actor">{(id) => <Input id={id} value={actor} onChange={(e) => setActor(e.target.value)} />}</Field>
          <Field label="Record">{(id) => <Input id={id} value={q} onChange={(e) => setQ(e.target.value)} />}</Field>
          <Field label="From">{(id) => <Input id={id} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
          <Field label="To">{(id) => <Input id={id} type="date" value={to} onChange={(e) => setTo(e.target.value)} />}</Field>
        </div>
      </Card>
      {logs.loading && !logs.data ? <Loading /> : (
        <>
          <Table head={["Time", "Actor", "Action", "Record", "Details"]} empty={!logs.data?.results.length}>
            {logs.data?.results.map((l) => (
              <tr key={l.id}>
                <Td className="whitespace-nowrap">{fmtDateTime(l.timestamp)}</Td>
                <Td>{l.actor_label}{l.ip_address && <div className="text-xs text-slate-500">{l.ip_address}</div>}</Td>
                <Td className="font-mono text-xs">{l.action}</Td>
                <Td>{l.entity_type} #{l.entity_id}<div className="text-xs text-slate-500">{l.entity_label}</div></Td>
                <Td>{Object.keys(l.metadata).length > 0 && <details><summary className="cursor-pointer text-xs text-brand-700">show</summary><pre className="mt-1 max-w-md overflow-x-auto text-xs">{JSON.stringify(l.metadata, null, 2)}</pre></details>}</Td>
              </tr>
            ))}
          </Table>
          {logs.data && <Pagination page={page} count={logs.data.count} onPage={setPage} />}
        </>
      )}
    </div>
  );
}

export default function Page() { return <RequireAuth capability="audit.view"><Audit /></RequireAuth>; }
