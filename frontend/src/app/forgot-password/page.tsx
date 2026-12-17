"use client";

import { useState } from "react";
import { Alert, Button, Card, Field, Input } from "@/components/ui";
import { api, ApiError } from "@/lib/api";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="mx-auto max-w-md">
      <Card>
        <h1 className="mb-4 text-2xl font-bold">Reset your password</h1>
        {msg ? <Alert tone="success">{msg}</Alert> : (
          <form className="space-y-4" onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try { setMsg((await api.post<{ detail: string }>("/auth/password-reset", { email })).detail); }
            catch (x) { setErr(x instanceof ApiError ? x.message : "Failed"); }
            finally { setBusy(false); }
          }}>
            {err && <Alert tone="error">{err}</Alert>}
            <Field label="Email" required>{(id) => <Input id={id} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
            <Button type="submit" loading={busy}>Send reset link</Button>
          </form>
        )}
      </Card>
    </div>
  );
}
