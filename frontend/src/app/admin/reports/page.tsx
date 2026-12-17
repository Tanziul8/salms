"use client";

import { useState } from "react";
import { Button, Card, Field, Input, Loading, PageHeader, Select, Table, Td } from "@/components/ui";
import { downloadCsv, qs } from "@/lib/api";
import { COPY_STATUSES } from "@/lib/constants";
import { useApi } from "@/lib/hooks";
import type { Category } from "@/lib/types";

type Report = { header: string[]; rows: string[][]; total: number };
type AiMetrics = { total: number; ai_used: number; avg_latency: number | null; avg_results: number | null; no_results: number; outcomes: { outcome: string; n: number }[]; ungrounded_dropped: number };

const KINDS = [["circulation", "Circulation (all loans)"], ["overdue", "Overdue loans"], ["inventory", "Inventory (copies & locations)"], ["categories", "Usage by category"]];

export default function Reports() {
  const [kind, setKind] = useState("circulation");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState("");
  const [category, setCategory] = useState("");
  const cats = useApi<Category[]>("/categories");
  const params = kind === "inventory" ? { status, category } : kind === "categories" ? {} : { from, to };
  const report = useApi<Report>(`/reports/${kind}${qs(params)}`);
  const ai = useApi<AiMetrics>("/assistant/metrics?days=30");
  return (
    <div className="space-y-6">
      <PageHeader title="Reports" actions={<>
        <Button variant="secondary" onClick={() => window.print()}>Print / PDF</Button>
        <Button onClick={() => downloadCsv(`/reports/${kind}${qs({ ...params, export: "csv" })}`, `${kind}-report.csv`)}>Export CSV</Button>
      </>} />
      <Card className="no-print">
        <div className="grid gap-4 md:grid-cols-4">
          <Field label="Report">{(id) => <Select id={id} value={kind} onChange={(e) => setKind(e.target.value)}>{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</Field>
          {(kind === "circulation" || kind === "overdue") && <>
            <Field label="Borrowed from">{(id) => <Input id={id} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
            <Field label="Borrowed to">{(id) => <Input id={id} type="date" value={to} onChange={(e) => setTo(e.target.value)} />}</Field>
          </>}
          {kind === "inventory" && <>
            <Field label="Copy status">{(id) => <Select id={id} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All</option>{COPY_STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</Field>
            <Field label="Category">{(id) => <Select id={id} value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All</option>{cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}</Field>
          </>}
        </div>
      </Card>
      <Card title={`${KINDS.find(([v]) => v === kind)?.[1]} — ${report.data?.total ?? 0} rows${report.data && report.data.total > 500 ? " (first 500 shown; export for all)" : ""}`}>
        {report.loading ? <Loading /> : report.data && (
          <Table head={report.data.header} empty={!report.data.rows.length}>
            {report.data.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <Td key={j}>{c}</Td>)}</tr>)}
          </Table>
        )}
      </Card>
      {ai.data && (
        <Card title="AI assistant usage (last 30 days)" className="no-print">
          <p className="mb-3 text-sm text-slate-600">Only counts and timings are stored; the text of conversations is not saved.</p>
          <dl className="grid grid-cols-2 gap-4 md:grid-cols-5">
            {[["Questions", ai.data.total], ["Answered by AI", ai.data.ai_used], ["Fallback to search", ai.data.total - ai.data.ai_used], ["Avg. response (ms)", Math.round(ai.data.avg_latency ?? 0)], ["Invented books blocked", ai.data.ungrounded_dropped]].map(([k, v]) => (
              <div key={k as string}><dt className="text-sm text-slate-500">{k}</dt><dd className="text-2xl font-bold">{v}</dd></div>
            ))}
          </dl>
        </Card>
      )}
    </div>
  );
}
