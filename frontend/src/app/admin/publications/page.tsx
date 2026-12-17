"use client";

import Link from "next/link";
import { useState } from "react";
import { Card, Field, Loading, PageHeader, Pagination, Select, StatusBadge, Table, Td } from "@/components/ui";
import { qs, type Paged } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Publication } from "@/lib/types";

export default function AdminPublications() {
  const [status, setStatus] = useState("SUBMITTED");
  const [page, setPage] = useState(1);
  const list = useApi<Paged<Publication>>(`/publications${qs({ review: 1, status, page })}`);
  return (
    <div>
      <PageHeader title="Publication review" subtitle="Nothing appears in the public collection until it is approved and published." />
      <Card className="mb-4 max-w-xs">
        <Field label="Status">{(id) => (
          <Select id={id} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="SUBMITTED">Submitted (new)</option><option value="UNDER_REVIEW">Under review</option><option value="REVISION_REQUESTED">Revision requested</option>
            <option value="APPROVED">Approved (not yet published)</option><option value="PUBLISHED">Published</option><option value="REJECTED">Rejected</option><option value="">All</option>
          </Select>
        )}</Field>
      </Card>
      {list.loading && !list.data ? <Loading /> : (
        <>
          <Table head={["Title", "Submitter", "Type", "Submitted", "Status", "Reviewer"]} empty={!list.data?.results.length}>
            {list.data?.results.map((p) => (
              <tr key={p.id}>
                <Td><Link className="font-medium text-brand-700 hover:underline" href={`/admin/publications/${p.id}`}>{p.title}</Link></Td>
                <Td>{p.submitter_name}</Td><Td>{p.kind_display}</Td><Td>{fmtDate(p.submitted_at)}</Td>
                <Td><StatusBadge status={p.status} label={p.status_display} /></Td><Td>{p.reviewer_name ?? "—"}</Td>
              </tr>
            ))}
          </Table>
          {list.data && <Pagination page={page} count={list.data.count} onPage={setPage} />}
        </>
      )}
    </div>
  );
}
