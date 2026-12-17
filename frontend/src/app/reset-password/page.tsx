"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Alert, Button, Card, Field, Input } from "@/components/ui";
import { api, ApiError } from "@/lib/api";

function Form() {
  const p = useSearchParams();
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="mx-auto max-w-md">
      <Card>
        <h1 className="mb-4 text-2xl font-bold">Choose a new password</h1>
        {msg ? <><Alert tone="success">{msg}</Alert><Link href="/login" className="mt-4 inline-block text-brand-700 hover:underline">Log in →</Link></> : (
          <form className="space-y-4" onSubmit={async (e) => {
            e.preventDefault();
            if (pw !== pw2) { setErr("Passwords do not match."); return; }
            setBusy(true);
            try { setMsg((await api.post<{ detail: string }>("/auth/password-reset/confirm", { uid: p.get("uid"), token: p.get("token"), new_password: pw })).detail); }
            catch (x) { setErr(x instanceof ApiError ? x.message : "Failed"); }
            finally { setBusy(false); }
          }}>
            {err && <Alert tone="error">{err}</Alert>}
            <Field label="New password" required>{(id) => <Input id={id} type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />}</Field>
            <Field label="Confirm new password" required>{(id) => <Input id={id} type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />}</Field>
            <Button type="submit" loading={busy}>Save password</Button>
          </form>
        )}
      </Card>
    </div>
  );
}

export default function ResetPassword() {
  return <Suspense><Form /></Suspense>;
}
