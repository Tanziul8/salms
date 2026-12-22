"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Avatar from "@/components/Avatar";
import { Alert, Button, Card, Field, Input, Loading, Modal, PageHeader, Pagination, Select, StatusBadge, Table, Td, PasswordInput } from "@/components/ui";
import { api, ApiError, qs, type Paged } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { MEMBER_TYPES } from "@/lib/constants";
import { fmtDate } from "@/lib/format";
import { useApi, useDebounced } from "@/lib/hooks";
import type { User } from "@/lib/types";
import DepartmentSelect from "@/components/DepartmentSelect";

function CreateUser({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { can } = useAuth();
  const router = useRouter();
  const [f, setF] = useState({ full_name: "", institutional_id: "", department: "", email: "", phone: "", member_type: "STUDENT", role: "MEMBER", password: "" });
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open={open} onClose={onClose} title="Create account">
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr(null);
        const body: Record<string, string> = { ...f };
        if (!body.password) delete body.password;
        try { const u = await api.post<User>("/users", body); onClose(); router.push(`/admin/users/${u.id}`); } catch (x) { setErr(x as ApiError); } finally { setBusy(false); }
      }}>
        {err && <div className="sm:col-span-2"><Alert tone="error">{err.message}</Alert></div>}
        <Field label="Full name" required>{(id) => <Input id={id} required value={f.full_name} onChange={set("full_name")} />}</Field>
        <Field label="Student / staff ID" required>{(id) => <Input id={id} required value={f.institutional_id} onChange={set("institutional_id")} />}</Field>
        <Field label="Email" required>{(id) => <Input id={id} type="email" required value={f.email} onChange={set("email")} />}</Field>
        <Field label="Department">{(id) => <DepartmentSelect id={id} value={f.department} onChange={(v) => setF({ ...f, department: v })} />}</Field>
        <Field label="Member type">{(id) => <Select id={id} value={f.member_type} onChange={set("member_type")}>{MEMBER_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</Field>
        <Field label="Role">{(id) => (
          <Select id={id} value={f.role} onChange={set("role")} disabled={!can("roles.assign")}>
            <option value="MEMBER">Member</option><option value="LIBRARIAN">Librarian</option><option value="SUPER_ADMIN">Super administrator</option>
          </Select>
        )}</Field>
        <div className="sm:col-span-2"><Field label="Initial password (optional)" hint="Leave empty: the user sets a password via 'Forgot password'.">{(id) => <PasswordInput id={id} value={f.password} onChange={set("password")} autoComplete="new-password" />}</Field></div>
        <p className="text-sm text-slate-600 sm:col-span-2">Accounts created here are active immediately and get a library ID.</p>
        <div className="sm:col-span-2 flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy}>Create</Button></div>
      </form>
    </Modal>
  );
}

export default function Users() {
  const { can } = useAuth();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [role, setRole] = useState("");
  const [memberType, setMemberType] = useState("");
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const dq = useDebounced(q);
  useEffect(() => { setPage(1); }, [dq, status, role, memberType]);
  const users = useApi<Paged<User>>(`/users${qs({ search: dq, status, role, member_type: memberType, page })}`);
  return (
    <div>
      <PageHeader title="Users" actions={can("users.manage") && <Button onClick={() => setCreating(true)}>Create account</Button>} />
      <Card className="mb-4">
        <div className="grid gap-4 md:grid-cols-4">
          <Field label="Search">{(id) => <Input id={id} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, email, ID, library ID" />}</Field>
          <Field label="Status">{(id) => (
            <Select id={id} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All</option><option value="ACTIVE">Active</option><option value="PENDING">Pending</option><option value="CORRECTION_REQUESTED">Correction requested</option><option value="REJECTED">Rejected</option><option value="DEACTIVATED">Deactivated</option>
            </Select>
          )}</Field>
          <Field label="Role">{(id) => (
            <Select id={id} value={role} onChange={(e) => setRole(e.target.value)}><option value="">All</option><option value="MEMBER">Member</option><option value="LIBRARIAN">Librarian</option><option value="SUPER_ADMIN">Super admin</option></Select>
          )}</Field>
          <Field label="Member type">{(id) => <Select id={id} value={memberType} onChange={(e) => setMemberType(e.target.value)}><option value="">All</option>{MEMBER_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</Field>
        </div>
      </Card>
      {users.loading && !users.data ? <Loading /> : (
        <>
          <Table head={["Name", "Library ID", "Student/staff ID", "Type / dept", "Role", "Status", "Joined"]} empty={!users.data?.results.length}>
            {users.data?.results.map((u) => (
              <tr key={u.id}>
                <Td>
                  <div className="flex items-center gap-3">
                    <Avatar name={u.full_name} photoUrl={u.photo_url} size={36} />
                    <div><Link className="font-medium text-brand-700 hover:underline" href={`/admin/users/${u.id}`}>{u.full_name}</Link><div className="text-xs text-slate-500">{u.email}</div></div>
                  </div>
                </Td>
                <Td className="font-mono">{u.library_id ?? "—"}</Td>
                <Td className="font-mono">{u.institutional_id}</Td>
                <Td>{u.member_type_display}<div className="text-xs text-slate-500">{u.department}</div></Td>
                <Td>{u.role_display}</Td>
                <Td><StatusBadge status={u.status} label={u.status_display} /></Td>
                <Td>{fmtDate(u.date_joined)}</Td>
              </tr>
            ))}
          </Table>
          {users.data && <Pagination page={page} count={users.data.count} onPage={setPage} />}
        </>
      )}
      <CreateUser open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}
