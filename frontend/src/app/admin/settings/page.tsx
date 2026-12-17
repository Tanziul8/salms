"use client";

import { useEffect, useState } from "react";
import RequireAuth from "@/components/RequireAuth";
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Table, Td } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useApi } from "@/lib/hooks";

type Settings = {
  library_name: string; institution_name: string; fines_enabled: boolean; fine_per_day: string; max_fine_per_loan: string; currency: string; grace_days: number;
  renewals_enabled: boolean; reservations_enabled: boolean; reservation_hold_days: number; block_checkout_when_overdue: boolean; reminder_days_before_due: number; blog_comments_enabled: boolean;
};
type Policy = { id: number; member_type: string; max_loans: number; loan_days: number; max_renewals: number; renewal_days: number; max_reservations: number };

function SettingsPage() {
  const s = useApi<Settings>("/settings");
  const policies = useApi<Policy[]>("/loan-policies");
  const [f, setF] = useState<Settings | null>(null);
  const [pol, setPol] = useState<Policy[]>([]);
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  useEffect(() => { if (s.data) setF(s.data); }, [s.data]);
  useEffect(() => { if (policies.data) setPol(policies.data); }, [policies.data]);
  if (!f) return <Loading />;
  const save = async () => {
    try {
      await api.patch("/settings", f);
      await Promise.all(pol.map((p) => api.patch(`/loan-policies/${p.id}`, p)));
      setMsg({ tone: "success", text: "Settings saved." });
    } catch (e) { setMsg({ tone: "error", text: e instanceof ApiError ? e.message : "Failed" }); }
  };
  const num = (k: keyof Settings) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const check = (k: keyof Settings, label: string) => (
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={!!f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} />{label}</label>
  );
  const setP = (i: number, k: keyof Policy, v: string) => setPol(pol.map((p, j) => (j === i ? { ...p, [k]: Number(v) } : p)));
  return (
    <div className="space-y-6">
      <PageHeader title="Settings & loan rules" subtitle="Institution policy lives here, not in code. All changes are audited." actions={<Button onClick={save}>Save all</Button>} />
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <Card title="Library">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Library name">{(id) => <Input id={id} value={f.library_name} onChange={(e) => setF({ ...f, library_name: e.target.value })} />}</Field>
          <Field label="Institution name">{(id) => <Input id={id} value={f.institution_name} onChange={(e) => setF({ ...f, institution_name: e.target.value })} />}</Field>
        </div>
      </Card>
      <Card title="Loan rules by member type">
        <Table head={["Member type", "Max books", "Loan days", "Max renewals", "Days per renewal", "Max reservations"]}>
          {pol.map((p, i) => (
            <tr key={p.id}>
              <Td className="font-medium">{p.member_type}</Td>
              {(["max_loans", "loan_days", "max_renewals", "renewal_days", "max_reservations"] as const).map((k) => (
                <Td key={k}><Input type="number" min={0} aria-label={`${p.member_type} ${k}`} value={p[k]} onChange={(e) => setP(i, k, e.target.value)} className="w-24" /></Td>
              ))}
            </tr>
          ))}
        </Table>
        <div className="mt-4 space-y-2">
          {check("block_checkout_when_overdue", "Block new checkouts while a member has overdue books")}
          {check("renewals_enabled", "Members can renew loans online")}
          {check("reservations_enabled", "Members can reserve titles")}
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Days a returned copy is held for the reserver">{(id) => <Input id={id} type="number" min={1} value={f.reservation_hold_days} onChange={num("reservation_hold_days")} />}</Field>
          <Field label="Send due-date reminder this many days before">{(id) => <Input id={id} type="number" min={0} value={f.reminder_days_before_due} onChange={num("reminder_days_before_due")} />}</Field>
        </div>
      </Card>
      <Card title="Fines">
        {check("fines_enabled", "Charge overdue fines")}
        <div className="mt-4 grid gap-4 sm:grid-cols-4">
          <Field label="Fine per day">{(id) => <Input id={id} type="number" min={0} step="0.01" disabled={!f.fines_enabled} value={f.fine_per_day} onChange={num("fine_per_day")} />}</Field>
          <Field label="Maximum per loan">{(id) => <Input id={id} type="number" min={0} step="0.01" disabled={!f.fines_enabled} value={f.max_fine_per_loan} onChange={num("max_fine_per_loan")} />}</Field>
          <Field label="Currency">{(id) => <Input id={id} value={f.currency} disabled={!f.fines_enabled} onChange={(e) => setF({ ...f, currency: e.target.value })} />}</Field>
          <Field label="Grace days">{(id) => <Input id={id} type="number" min={0} disabled={!f.fines_enabled} value={f.grace_days} onChange={num("grace_days")} />}</Field>
        </div>
      </Card>
      <Card title="Blog">{check("blog_comments_enabled", "Allow comments on blog posts")}</Card>
    </div>
  );
}

export default function Page() { return <RequireAuth capability="settings.manage"><SettingsPage /></RequireAuth>; }
