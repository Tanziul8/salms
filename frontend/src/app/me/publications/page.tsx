"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import PublicationForm from "@/components/PublicationForm";
import RequireAuth from "@/components/RequireAuth";
import { Button, Card, Loading, PageHeader, StatusBadge, Table, Td } from "@/components/ui";
import type { Paged } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Publication } from "@/lib/types";

function MyPublications() {
  const list = useApi<Paged<Publication>>("/publications?mine=1");
  const [creating, setCreating] = useState(false);
  const router = useRouter();
  return (
    <div className="space-y-6">
      <PageHeader title="My publications" subtitle="Submit research or student work. The library reviews every submission before it is published."
        actions={!creating && <Button onClick={() => setCreating(true)}>New submission</Button>} />
      {creating && <Card title="New submission"><PublicationForm onSaved={(p) => router.push(`/me/publications/${p.id}`)} /></Card>}
      {list.loading ? <Loading /> : (
        <Table head={["Title", "Status", "Last updated", ""]} empty={!list.data?.results.length}>
          {list.data?.results.map((p) => (
            <tr key={p.id}>
              <Td>{p.title}{p.record_id && <span className="ml-2 text-xs text-slate-500">{p.record_id}</span>}</Td>
              <Td><StatusBadge status={p.status} label={p.status_display} /></Td>
              <Td>{fmtDate(p.updated_at)}</Td>
              <Td><Link href={`/me/publications/${p.id}`} className="text-brand-700 hover:underline">Open</Link></Td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}

export default function Page() {
  return <RequireAuth approved><MyPublications /></RequireAuth>;
}
