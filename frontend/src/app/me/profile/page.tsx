"use client";

import { useEffect, useState } from "react";
import { Alert, Button, Card, Field, Input, PageHeader, PasswordInput } from "@/components/ui";
import PhotoEditor from "@/components/PhotoEditor";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import DepartmentSelect from "@/components/DepartmentSelect";

type Pref = { preferred_subjects: string; interests: string; language: string; use_for_ai: boolean };

export default function Profile() {
  const { user, reload } = useAuth();
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [department, setDepartment] = useState(user?.department ?? "");
  const [pw, setPw] = useState({ current_password: "", new_password: "" });
  const pref = useApi<Pref>("/me/preferences");
  const [p, setP] = useState<Pref | null>(null);
  const [msg, setMsg] = useState<Record<string, { tone: "success" | "error"; text: string }>>({});
  useEffect(() => { if (pref.data) setP(pref.data); }, [pref.data]);
  if (!user) return null;
  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); setMsg({ ...msg, [key]: { tone: "success", text: ok } }); } catch (e) { setMsg({ ...msg, [key]: { tone: "error", text: e instanceof ApiError ? e.message : "Failed" } }); }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Profile & settings" />
      <PhotoEditor user={user} onChange={reload} />
      <Card title="My details">
        <dl className="mb-6 grid gap-2 text-sm sm:grid-cols-2">
          {[["Name", user.full_name], ["Email", user.email], ["Student/staff ID", user.institutional_id], ["Library ID", user.library_id ?? "Assigned after approval"], ["Member type", user.member_type_display], ["Status", user.status_display], ["Member since", fmtDate(user.approved_at ?? user.date_joined)]].map(([k, v]) => (
            <div key={k}><dt className="text-slate-500">{k}</dt><dd className="font-medium">{v}</dd></div>
          ))}
        </dl>
        <p className="mb-4 text-sm text-slate-600">To change your name, email or ID, please contact the library.</p>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); run("profile", async () => { await api.patch("/me", { phone, department }); await reload(); }, "Saved."); }}>
          <Field label="Phone">{(id) => <Input id={id} value={phone} onChange={(e) => setPhone(e.target.value)} />}</Field>
          <Field label="Department">{(id) => <DepartmentSelect id={id} value={department} onChange={setDepartment} />}</Field>
          <div className="sm:col-span-2 space-y-2">{msg.profile && <Alert tone={msg.profile.tone}>{msg.profile.text}</Alert>}<Button type="submit">Save</Button></div>
        </form>
      </Card>
      {p && (
        <Card title="AI assistant preferences">
          <p className="mb-4 text-sm text-slate-600">These help the assistant suggest books for your subjects. Only these subject words are shared with the AI service, never your name, ID or borrowing history.</p>
          <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); run("pref", () => api.put("/me/preferences", p), "Preferences saved."); }}>
            <Field label="Subjects / courses" hint="e.g. Electronics, Circuits">{(id) => <Input id={id} value={p.preferred_subjects} onChange={(e) => setP({ ...p, preferred_subjects: e.target.value })} />}</Field>
            <Field label="Interests">{(id) => <Input id={id} value={p.interests} onChange={(e) => setP({ ...p, interests: e.target.value })} />}</Field>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" checked={p.use_for_ai} onChange={(e) => setP({ ...p, use_for_ai: e.target.checked })} className="h-4 w-4" />
              Use my subjects to personalise AI suggestions
            </label>
            <div className="sm:col-span-2 space-y-2">{msg.pref && <Alert tone={msg.pref.tone}>{msg.pref.text}</Alert>}<Button type="submit">Save preferences</Button></div>
          </form>
        </Card>
      )}
      <Card title="Change password">
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); run("pw", async () => { await api.post("/auth/change-password", pw); setPw({ current_password: "", new_password: "" }); }, "Password changed."); }}>
          <Field label="Current password">{(id) => <PasswordInput id={id} autoComplete="current-password" value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} />}</Field>
          <Field label="New password">{(id) => <PasswordInput id={id} autoComplete="new-password" value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} />}</Field>
          <div className="sm:col-span-2 space-y-2">{msg.pw && <Alert tone={msg.pw.tone}>{msg.pw.text}</Alert>}<Button type="submit">Change password</Button></div>
        </form>
      </Card>
    </div>
  );
}
