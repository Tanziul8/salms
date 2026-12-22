"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import Avatar from "@/components/Avatar";
import { Alert, Button, Card, Field, Input, Loading, PageHeader, ReasonDialog, Select, StatusBadge, Table, Td } from "@/components/ui";
import { api, ApiError, type Paged } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { MEMBER_TYPES } from "@/lib/constants";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Loan, User } from "@/lib/types";
import DepartmentSelect from "@/components/DepartmentSelect";

export default function UserDetail() {
  const { id } = useParams<{ id: string }>();
  const { can, user: me } = useAuth();
  const { data: u, setData, loading } = useApi<User>(`/users/${id}`);
  const loans = useApi<Paged<Loan>>(can("circulation.manage") ? `/loans?member=${id}` : null);
  const [f, setF] = useState<Partial<User>>({});
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [dialog, setDialog] = useState<"deactivate" | "reject" | "request-correction" | "reissue-card" | "remove-photo" | null>(null);
  useEffect(() => { if (u) setF({ full_name: u.full_name, institutional_id: u.institutional_id, email: u.email, department: u.department, phone: u.phone, member_type: u.member_type }); }, [u]);
  if (loading || !u) return <Loading />;

  const run = async (fn: () => Promise<User | unknown>, ok: string) => {
    try { const r = await fn(); if (r && typeof r === "object" && "id" in r) setData(r as User); setMsg({ tone: "success", text: ok }); }
    catch (e) { setMsg({ tone: "error", text: e instanceof ApiError ? e.message : "Failed" }); }
  };
  const isSelf = me?.id === u.id;
  const staffTarget = u.role !== "MEMBER";
  const mayEdit = can("users.manage") && (!staffTarget || can("roles.assign"));

  return (
    <div className="space-y-6">
      <Link href="/admin/users" className="text-sm text-brand-700 hover:underline">← Users</Link>
      <PageHeader title={u.full_name} subtitle={<><StatusBadge status={u.status} label={u.status_display} /> · {u.role_display} · Library ID <span className="font-mono">{u.library_id ?? "—"}</span></>}
        actions={!isSelf && mayEdit && (
          <>
            {(u.status === "PENDING" || u.status === "CORRECTION_REQUESTED" || u.status === "REJECTED") && can("registrations.approve") && <Button onClick={() => run(() => api.post(`/users/${u.id}/approve`), "Approved.")}>Approve</Button>}
            {u.status === "PENDING" && <Button variant="secondary" onClick={() => setDialog("request-correction")}>Request correction</Button>}
            {(u.status === "PENDING" || u.status === "CORRECTION_REQUESTED") && <Button variant="danger" onClick={() => setDialog("reject")}>Reject</Button>}
            {u.status === "ACTIVE" && <Button variant="secondary" onClick={() => setDialog("reissue-card")}>Reissue card</Button>}
            {u.status === "ACTIVE" && <Button variant="danger" onClick={() => setDialog("deactivate")}>Deactivate</Button>}
            {u.status === "DEACTIVATED" && <Button onClick={() => run(() => api.post(`/users/${u.id}/reactivate`), "Reactivated.")}>Reactivate</Button>}
          </>
        )} />
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      {u.status_note && <Alert tone="warning">Status note: {u.status_note}</Alert>}
      <Card title="Profile photo">
        <div className="flex flex-wrap items-center gap-4">
          <Avatar name={u.full_name} photoUrl={u.photo_url} size={96} />
          <div className="space-y-2 text-sm text-slate-600">
            <p>{u.photo_url ? "Uploaded by the member. Only the member and library staff can see it." : "No photo uploaded. Members add their own photo under Profile & settings."}</p>
            {u.photo_url && can("users.manage") && !isSelf && (
              <Button variant="secondary" size="sm" onClick={() => setDialog("remove-photo")}>Remove photo</Button>
            )}
          </div>
        </div>
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Details">
          <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); run(() => api.patch(`/users/${u.id}`, f), "Saved."); }}>
            <Field label="Full name">{(i) => <Input id={i} disabled={!mayEdit} value={f.full_name ?? ""} onChange={(e) => setF({ ...f, full_name: e.target.value })} />}</Field>
            <Field label="Student / staff ID">{(i) => <Input id={i} disabled={!mayEdit} value={f.institutional_id ?? ""} onChange={(e) => setF({ ...f, institutional_id: e.target.value })} />}</Field>
            <Field label="Email">{(i) => <Input id={i} type="email" disabled={!mayEdit} value={f.email ?? ""} onChange={(e) => setF({ ...f, email: e.target.value })} />}</Field>
            <Field label="Department">{(i) => <DepartmentSelect id={i} disabled={!mayEdit} value={f.department ?? ""} onChange={(v) => setF({ ...f, department: v })} />}</Field>
            <Field label="Phone">{(i) => <Input id={i} disabled={!mayEdit} value={f.phone ?? ""} onChange={(e) => setF({ ...f, phone: e.target.value })} />}</Field>
            <Field label="Member type">{(i) => <Select id={i} disabled={!mayEdit} value={f.member_type} onChange={(e) => setF({ ...f, member_type: e.target.value })}>{MEMBER_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</Field>
            {mayEdit && <div className="sm:col-span-2"><Button type="submit">Save changes</Button></div>}
          </form>
          <dl className="mt-4 grid gap-1 text-sm text-slate-600">
            <div>Registered: {fmtDateTime(u.date_joined)}</div>
            <div>Approved: {fmtDateTime(u.approved_at)}</div>
            <div>Last login: {fmtDateTime(u.last_login)}</div>
          </dl>
        </Card>
        {can("roles.assign") && !isSelf && (
          <Card title="Role">
            <p className="mb-3 text-sm text-slate-600">Roles control what the account can do. Changes are recorded in the audit log.</p>
            <div className="flex gap-2">
              <Select aria-label="Role" defaultValue={u.role} id="role-select" className="max-w-xs">
                <option value="MEMBER">Member</option><option value="LIBRARIAN">Librarian</option><option value="SUPER_ADMIN">Super administrator</option>
              </Select>
              <Button onClick={() => { const role = (document.getElementById("role-select") as HTMLSelectElement).value; if (confirm(`Change role to ${role}?`)) run(() => api.post(`/users/${u.id}/set-role`, { role }), "Role changed."); }}>Apply</Button>
            </div>
          </Card>
        )}
      </div>
      {loans.data && (
        <Card title="Borrowing history" actions={<Link href={`/admin/loans?member=${u.id}`} className="text-sm text-brand-700 hover:underline">All loans →</Link>}>
          <Table head={["Book", "Copy", "Borrowed", "Due", "Returned", "Status"]} empty={!loans.data.results.length}>
            {loans.data.results.map((l) => (
              <tr key={l.id}>
                <Td>{l.book_title}</Td><Td className="font-mono text-xs">{l.copy_id}</Td><Td>{fmtDate(l.checkout_date)}</Td><Td>{fmtDate(l.due_date)}</Td><Td>{fmtDate(l.return_date)}</Td>
                <Td><StatusBadge status={l.is_overdue ? "OVERDUE" : l.status} label={l.is_overdue ? "Overdue" : l.status_display} /></Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
      <ReasonDialog open={!!dialog} onClose={() => setDialog(null)} danger={dialog === "deactivate" || dialog === "reject"}
        title={{ deactivate: "Deactivate account", reject: "Reject registration", "request-correction": "Request correction", "reissue-card": "Reissue library card", "remove-photo": "Remove profile photo" }[dialog ?? "deactivate"]}
        label={dialog === "reissue-card" ? "Reason (e.g. lost card)" : dialog === "remove-photo" ? "Reason (sent to the member, e.g. not a photo of you)" : "Reason (sent to the user)"}
        required={dialog !== "reissue-card" && dialog !== "remove-photo"}
        confirmText="Confirm"
        onConfirm={async (note) => {
          const body = dialog === "reissue-card" || dialog === "remove-photo" ? { reason: note } : { note };
          const r = await api.post<User | { detail: string }>(`/users/${u.id}/${dialog}`, body);
          if ("id" in r) setData(r);
          setMsg({ tone: "success", text: dialog === "reissue-card" ? "New card issued. The old QR code no longer works." : dialog === "remove-photo" ? "Photo removed. The member has been told." : "Done." });
        }} />
    </div>
  );
}
