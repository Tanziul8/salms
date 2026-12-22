"use client";

import { Alert, Button, Loading, PageHeader } from "@/components/ui";
import RequireAuth from "@/components/RequireAuth";
import Avatar from "@/components/Avatar";
import { fmtDate } from "@/lib/format";
import { useApi } from "@/lib/hooks";

type CardData = { library_name: string; institution_name: string; full_name: string; library_id: string; institutional_id: string; department: string; member_type: string; status: string; issued_at: string; qr_image: string; photo_url: string | null };

function LibraryCard() {
  const { data: c, error, loading } = useApi<CardData>("/me/card");
  if (loading) return <Loading />;
  if (error || !c) return <Alert tone="error">{error}</Alert>;
  return (
    <div>
      <div className="no-print"><PageHeader title="Digital library card" subtitle="Show this QR code at the circulation desk to borrow books." actions={
        <>
          <Button variant="secondary" onClick={() => window.print()}>Print / save as PDF</Button>
          <a href={c.qr_image} download={`library-card-${c.library_id}.png`} className="rounded-md bg-brand-600 px-4 py-2 font-medium text-white hover:bg-brand-700">Download QR image</a>
        </>
      } /></div>
      <div className="mx-auto w-full max-w-md overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-lg print:shadow-none" style={{ aspectRatio: "1.586 / 1" }}>
        <div className="flex h-full flex-col">
          <div className="flex items-center gap-3 bg-brand-800 px-5 py-3 text-white">
            <div className="min-w-0 flex-1">
              <p className="text-xs uppercase tracking-wider text-brand-100">{c.institution_name}</p>
              <p className="font-bold">{c.library_name} · Library Card</p>
            </div>
            <Avatar name={c.full_name} photoUrl={c.photo_url} size={52} className="ring-2 ring-white" />
          </div>
          <div className="flex flex-1 items-center gap-4 px-5 py-3">
            <img src={c.qr_image} alt={`QR code for library ID ${c.library_id}`} className="h-32 w-32 shrink-0" />
            <dl className="space-y-1 text-sm">
              <div><dt className="sr-only">Name</dt><dd className="text-lg font-bold leading-tight">{c.full_name}</dd></div>
              <div><dt className="inline text-slate-500">Library ID: </dt><dd className="inline font-mono font-semibold">{c.library_id}</dd></div>
              <div><dt className="inline text-slate-500">ID: </dt><dd className="inline">{c.institutional_id}</dd></div>
              <div><dt className="inline text-slate-500">Dept: </dt><dd className="inline">{c.department}</dd></div>
              <div><dt className="inline text-slate-500">Type: </dt><dd className="inline">{c.member_type}</dd></div>
            </dl>
          </div>
          <p className="px-5 pb-2 text-[10px] text-slate-500">Issued {fmtDate(c.issued_at)} · If lost, report to the library so this card can be revoked.</p>
        </div>
      </div>
      <p className="no-print mx-auto mt-4 max-w-md text-center text-sm text-slate-600">The QR code contains only a random code, not your personal details. If your card is lost, the library can cancel it and issue a new one.</p>
    </div>
  );
}

export default function CardPage() {
  return <RequireAuth approved><LibraryCard /></RequireAuth>;
}
