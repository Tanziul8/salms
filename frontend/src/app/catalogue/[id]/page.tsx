"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Alert, Badge, Button, Card, Loading, StatusBadge, Table, Td } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useApi } from "@/lib/hooks";
import type { Book } from "@/lib/types";

export default function BookDetail() {
  const { id } = useParams<{ id: string }>();
  const { user, can } = useAuth();
  const { data: b, error, loading } = useApi<Book>(`/books/${id}`);
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  if (loading) return <Loading />;
  if (error || !b) return <Alert tone="error">{error ?? "Not found"}</Alert>;

  const reserve = async () => {
    try {
      await api.post("/reservations", { book: b.id });
      setMsg({ tone: "success", text: "Reserved. We will notify you when a copy is held for you." });
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof ApiError ? e.message : "Failed" });
    }
  };

  return (
    <div className="space-y-6">
      <Link href="/catalogue" className="text-sm text-brand-700 hover:underline">← Back to catalogue</Link>
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">{b.title}</h1>
            <p className="mt-1 text-slate-700">{b.authors}</p>
            <div className="mt-3 flex flex-wrap gap-1">
              <Badge>{b.book_id}</Badge>
              {b.categories.map((c) => <Badge key={c.id} tone="blue">{c.name}</Badge>)}
              {b.is_archived && <Badge tone="red">Archived</Badge>}
            </div>
          </div>
          <div className="text-right">
            {b.available_copies > 0 ? <Badge tone="green">{b.available_copies} of {b.total_copies} available</Badge> : <Badge tone="red">All copies out</Badge>}
            {can("catalogue.manage") && <div className="mt-2"><Link href={`/admin/books/${b.id}`} className="text-sm text-brand-700 hover:underline">Edit in admin →</Link></div>}
          </div>
        </div>
        <dl className="mt-6 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
          {[["Edition", b.edition], ["Publisher", b.publisher], ["Year", b.publication_year], ["ISBN", b.isbn], ["Keywords", b.keywords]].map(([k, v]) => v ? (
            <div key={k as string} className="flex gap-2"><dt className="w-24 shrink-0 font-medium text-slate-500">{k}</dt><dd>{v}</dd></div>
          ) : null)}
        </dl>
        {b.description && <p className="mt-4 whitespace-pre-line text-slate-700">{b.description}</p>}
      </Card>

      <Card title="Where to find it">
        <Table head={["Copy ID", "Floor", "Almirah / shelf", "Row", "Status"]} empty={!b.copies?.length}>
          {b.copies?.map((c) => (
            <tr key={c.copy_id}>
              <Td className="font-mono">{c.copy_id}</Td><Td>{c.floor}</Td><Td>{c.almirah_no}</Td><Td>{c.row_no}</Td>
              <Td><StatusBadge status={c.status} label={c.status_display} /></Td>
            </tr>
          ))}
        </Table>
        <div className="mt-4 space-y-3">
          {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
          {b.available_copies > 0 ? (
            <p className="text-sm text-slate-600">To borrow, take the book from the shelf to the circulation desk and show your digital library card.</p>
          ) : user?.status === "ACTIVE" ? (
            <Button onClick={reserve}>Reserve this title</Button>
          ) : !user ? (
            <p className="text-sm text-slate-600"><Link href="/login" className="text-brand-700 hover:underline">Log in</Link> to reserve this title.</p>
          ) : null}
        </div>
      </Card>
    </div>
  );
}
