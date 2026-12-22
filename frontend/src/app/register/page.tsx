"use client";

import Link from "next/link";
import { useState } from "react";
import { Alert, Button, Card, Field, Input, Select, PasswordInput } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import DepartmentSelect from "@/components/DepartmentSelect";

const EMPTY = { full_name: "", institutional_id: "", department: "", email: "", phone: "", member_type: "STUDENT", password: "", confirm: "" };

export default function RegisterPage() {
  const [f, setF] = useState(EMPTY);
  const [err, setErr] = useState<ApiError | null>(null);
  const [local, setLocal] = useState<Record<string, string>>({});
  const [done, setDone] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const fe = (k: string) => local[k] || err?.field(k);

  if (done)
    return (
      <div className="mx-auto max-w-lg">
        <Card>
          <h1 className="text-2xl font-bold">Registration submitted</h1>
          <Alert tone="success">{done}</Alert>
          <p className="mt-4 text-sm text-slate-600">A librarian will review your details. You will get a notification and an email when your account is approved. After approval you will get your library ID and digital card.</p>
          <Link href="/login" className="mt-4 inline-block text-brand-700 hover:underline">Go to login →</Link>
        </Card>
      </div>
    );

  return (
    <div className="mx-auto max-w-2xl">
      <Card>
        <h1 className="text-2xl font-bold">Register for a library account</h1>
        <p className="mb-6 mt-1 text-sm text-slate-600">Your registration will stay <strong>pending</strong> until the library approves it.</p>
        <form noValidate className="grid gap-4 sm:grid-cols-2" onSubmit={async (e) => {
          e.preventDefault();
          const l: Record<string, string> = {};
          if (!f.full_name.trim()) l.full_name = "Name is required.";
          if (!f.institutional_id.trim()) l.institutional_id = "Student/staff ID is required.";
          if (!f.department.trim()) l.department = "Department is required.";
          if (!/^\S+@\S+\.\S+$/.test(f.email)) l.email = "Enter a valid email.";
          if (f.password.length < 8) l.password = "At least 8 characters.";
          if (f.password !== f.confirm) l.confirm = "Passwords do not match.";
          setLocal(l);
          if (Object.keys(l).length) return;
          setBusy(true);
          setErr(null);
          try {
            const { confirm: _c, ...body } = f;
            void _c;
            const r = await api.post<{ detail: string }>("/auth/register", body);
            setDone(r.detail);
          } catch (x) {
            setErr(x instanceof ApiError ? x : null);
          } finally {
            setBusy(false);
          }
        }}>
          {err && !err.field("email") && !err.field("institutional_id") && !err.field("password") && <div className="sm:col-span-2"><Alert tone="error">{err.message}</Alert></div>}
          <Field label="Full name" required error={fe("full_name")}>{(id) => <Input id={id} value={f.full_name} onChange={set("full_name")} autoComplete="name" />}</Field>
          <Field label="Student / staff ID" required error={fe("institutional_id")}>{(id) => <Input id={id} value={f.institutional_id} onChange={set("institutional_id")} />}</Field>
          <Field label="Department" required error={fe("department")}>{(id) => <DepartmentSelect id={id} value={f.department} onChange={(v) => setF({ ...f, department: v })} />}</Field>
          <Field label="I am a" required>{(id) => (
            <Select id={id} value={f.member_type} onChange={set("member_type")}>
              <option value="STUDENT">Student</option>
              <option value="FACULTY">Faculty member</option>
              <option value="RESEARCHER">Researcher</option>
              <option value="STAFF">Staff</option>
            </Select>
          )}</Field>
          <Field label="Email" required error={fe("email")}>{(id) => <Input id={id} type="email" value={f.email} onChange={set("email")} autoComplete="email" />}</Field>
          <Field label="Phone (optional)" error={fe("phone")}>{(id) => <Input id={id} type="tel" value={f.phone} onChange={set("phone")} autoComplete="tel" />}</Field>
          <Field label="Password" required error={fe("password")} hint="At least 8 characters; not only numbers.">{(id) => <PasswordInput id={id} value={f.password} onChange={set("password")} autoComplete="new-password" />}</Field>
          <Field label="Confirm password" required error={fe("confirm")}>{(id) => <PasswordInput id={id} value={f.confirm} onChange={set("confirm")} autoComplete="new-password" />}</Field>
          <div className="sm:col-span-2">
            <Button type="submit" loading={busy}>Submit registration</Button>
            <span className="ml-4 text-sm text-slate-600">Already registered? <Link href="/login" className="text-brand-700 hover:underline">Log in</Link></span>
          </div>
        </form>
      </Card>
    </div>
  );
}
