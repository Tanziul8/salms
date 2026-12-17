"use client";

import Link from "next/link";
import { Card, Loading, PageHeader } from "@/components/ui";
import { useApi } from "@/lib/hooks";

type Dash = {
  members: number; pending_registrations: number; titles: number; copies: number; copies_available: number; active_loans: number; overdue_loans: number;
  due_today: number; open_reservations: number; digital_resources: number; publications_pending: number; publications_published: number; blog_pending: number;
  loans_last_14_days: { day: string; count: number }[]; top_books_30_days: { id: number; title: string; loans: number }[]; unpaid_fines: string;
  copies_by_status: Record<string, number>;
};

function Stat({ label, value, href, tone }: { label: string; value: number | string; href?: string; tone?: "red" | "amber" }) {
  const body = (
    <div className={`h-full rounded-lg border bg-white p-4 shadow-sm ${tone === "red" ? "border-red-200" : tone === "amber" ? "border-amber-200" : "border-slate-200"} ${href ? "hover:border-brand-600" : ""}`}>
      <p className="text-sm text-slate-600">{label}</p>
      <p className={`mt-1 text-3xl font-bold ${tone === "red" ? "text-red-700" : tone === "amber" ? "text-amber-700" : "text-slate-900"}`}>{value}</p>
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

export default function Dashboard() {
  const { data: d, loading } = useApi<Dash>("/dashboard");
  if (loading || !d) return <Loading />;
  const max = Math.max(1, ...d.loans_last_14_days.map((x) => x.count));
  return (
    <div className="space-y-6">
      <PageHeader title="Dashboard" />
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat label="Active members" value={d.members} href="/admin/users" />
        <Stat label="Pending registrations" value={d.pending_registrations} href="/admin/registrations" tone={d.pending_registrations ? "amber" : undefined} />
        <Stat label="Titles / copies" value={`${d.titles} / ${d.copies}`} href="/admin/books" />
        <Stat label="Copies on shelf" value={d.copies_available} />
        <Stat label="Active loans" value={d.active_loans} href="/admin/loans?status=ACTIVE" />
        <Stat label="Overdue loans" value={d.overdue_loans} href="/admin/loans?status=overdue" tone={d.overdue_loans ? "red" : undefined} />
        <Stat label="Due today" value={d.due_today} />
        <Stat label="Open reservations" value={d.open_reservations} href="/admin/reservations" />
        <Stat label="Digital resources" value={d.digital_resources} href="/admin/digital" />
        <Stat label="Publications to review" value={d.publications_pending} href="/admin/publications" tone={d.publications_pending ? "amber" : undefined} />
        <Stat label="Blog posts to moderate" value={d.blog_pending} href="/admin/blog" tone={d.blog_pending ? "amber" : undefined} />
        <Stat label="Unpaid fines" value={d.unpaid_fines} href="/admin/loans?status=fines" />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Checkouts, last 14 days">
          {d.loans_last_14_days.length ? (
            <div className="flex h-40 items-end gap-1" role="img" aria-label={`Checkouts per day: ${d.loans_last_14_days.map((x) => `${x.day} ${x.count}`).join(", ")}`}>
              {d.loans_last_14_days.map((x) => (
                <div key={x.day} className="flex h-full flex-1 flex-col items-center justify-end gap-1" title={`${x.day}: ${x.count}`}>
                  <span className="text-xs text-slate-600">{x.count}</span>
                  <div className="w-full rounded-t bg-brand-600" style={{ height: `${(x.count / max) * 100}%` }} />
                  <span className="text-[10px] text-slate-500">{x.day.slice(5)}</span>
                </div>
              ))}
            </div>
          ) : <p className="text-slate-500">No checkouts in this period.</p>}
        </Card>
        <Card title="Most borrowed, last 30 days">
          <ol className="list-decimal space-y-1 pl-5">
            {d.top_books_30_days.map((b) => <li key={b.id}><Link href={`/admin/books/${b.id}`} className="text-brand-700 hover:underline">{b.title}</Link> <span className="text-slate-500">({b.loans})</span></li>)}
          </ol>
          {!d.top_books_30_days.length && <p className="text-slate-500">No data yet.</p>}
        </Card>
      </div>
    </div>
  );
}
