"use client";

import { useState } from "react";
import { Alert, Button, Card, Empty, Loading, PageHeader, ReasonDialog, StatusBadge } from "@/components/ui";
import { api, ApiError, type Paged } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { User } from "@/lib/types";

export default function Registrations() {
  const pending = useApi<Paged<User>>("/users?status=PENDING&ordering=date_joined");
  const correction = useApi<Paged<User>>("/users?status=CORRECTION_REQUESTED");
  const [dialog, setDialog] = useState<{ user: User; action: "reject" | "request-correction" } | null>(null);
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const reload = () => { pending.reload(); correction.reload(); };
  const approve = async (u: User) => {
    try { const r = await api.post<User>(`/users/${u.id}/approve`); setMsg({ tone: "success", text: `${u.full_name} approved. Library ID ${r.library_id}.` }); reload(); }
    catch (e) { setMsg({ tone: "error", text: e instanceof ApiError ? e.message : "Failed" }); }
  };
  const Row = ({ u }: { u: User }) => (
    <li className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-semibold">{u.full_name} <StatusBadge status={u.status} label={u.status_display} /></p>
          <dl className="mt-1 grid gap-x-6 text-sm text-slate-700 sm:grid-cols-2">
            <div><dt className="inline text-slate-500">ID: </dt><dd className="inline font-mono">{u.institutional_id}</dd></div>
            <div><dt className="inline text-slate-500">Type: </dt><dd className="inline">{u.member_type_display}</dd></div>
            <div><dt className="inline text-slate-500">Dept: </dt><dd className="inline">{u.department}</dd></div>
            <div><dt className="inline text-slate-500">Email: </dt><dd className="inline">{u.email}</dd></div>
            {u.phone && <div><dt className="inline text-slate-500">Phone: </dt><dd className="inline">{u.phone}</dd></div>}
            <div><dt className="inline text-slate-500">Registered: </dt><dd className="inline">{fmtDateTime(u.date_joined)}</dd></div>
          </dl>
          {u.status_note && <p className="mt-1 text-sm text-amber-800">Note sent: {u.status_note}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => approve(u)}>Approve</Button>
          {u.status === "PENDING" && <Button size="sm" variant="secondary" onClick={() => setDialog({ user: u, action: "request-correction" })}>Request correction</Button>}
          <Button size="sm" variant="danger" onClick={() => setDialog({ user: u, action: "reject" })}>Reject</Button>
        </div>
      </div>
    </li>
  );
  return (
    <div className="space-y-6">
      <PageHeader title="Registration requests" subtitle="Check the student/staff ID against institutional records before approving." />
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <Card title={`Pending (${pending.data?.count ?? 0})`}>
        {pending.loading ? <Loading /> : pending.data?.results.length ? <ul className="space-y-3">{pending.data.results.map((u) => <Row key={u.id} u={u} />)}</ul> : <Empty>No pending registrations. 🎉</Empty>}
      </Card>
      {!!correction.data?.results.length && (
        <Card title={`Waiting for applicant to correct (${correction.data.count})`}>
          <ul className="space-y-3">{correction.data.results.map((u) => <Row key={u.id} u={u} />)}</ul>
        </Card>
      )}
      <ReasonDialog open={!!dialog} danger={dialog?.action === "reject"}
        title={dialog?.action === "reject" ? `Reject ${dialog.user.full_name}?` : `Ask ${dialog?.user.full_name} to correct details`}
        label={dialog?.action === "reject" ? "Reason (sent to applicant)" : "What needs correcting?"}
        confirmText={dialog?.action === "reject" ? "Reject" : "Send request"}
        onClose={() => setDialog(null)}
        onConfirm={async (note) => { await api.post(`/users/${dialog!.user.id}/${dialog!.action}`, { note }); setMsg({ tone: "success", text: "Done. The applicant has been notified." }); reload(); }} />
    </div>
  );
}
