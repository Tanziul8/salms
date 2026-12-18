"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, type Paged } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fmtDateTime } from "@/lib/format";
import type { Notification } from "@/lib/types";

function NavLink({ href, children, onClick }: { href: string; children: React.ReactNode; onClick?: () => void }) {
  const path = usePathname();
  const active = href === "/" ? path === "/" : path.startsWith(href);
  return (
    <Link href={href} onClick={onClick} aria-current={active ? "page" : undefined}
      className={`rounded-md px-3 py-2 text-sm font-medium ${active ? "bg-brand-700 text-white" : "text-brand-50 hover:bg-brand-700/60"}`}>
      {children}
    </Link>
  );
}

function Notifications() {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<(Paged<Notification> & { unread_count: number }) | null>(null);
  const router = useRouter();
  const load = () => api.get<Paged<Notification> & { unread_count: number }>("/notifications").then(setData).catch(() => {});
  useEffect(() => {
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, []);
  const unread = data?.unread_count ?? 0;
  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`Notifications, ${unread} unread`}
        className="relative rounded-md p-2 text-brand-50 hover:bg-brand-700/60">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 01-3.4 0" /></svg>
        {unread > 0 && <span className="absolute -right-0.5 -top-0.5 rounded-full bg-amber-400 px-1.5 text-xs font-bold text-slate-900">{unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-2 w-80 rounded-lg border border-slate-200 bg-white text-slate-800 shadow-lg">
          <div className="flex items-center justify-between border-b px-3 py-2">
            <span className="font-semibold">Notifications</span>
            {unread > 0 && <button className="text-sm text-brand-700 hover:underline" onClick={() => api.post("/notifications/read-all").then(load)}>Mark all read</button>}
          </div>
          <ul className="max-h-96 overflow-y-auto">
            {data?.results.length ? data.results.map((n) => (
              <li key={n.id}>
                <button className={`block w-full px-3 py-2 text-left text-sm hover:bg-slate-50 ${n.is_read ? "text-slate-500" : "font-medium"}`}
                  onClick={async () => { await api.post(`/notifications/${n.id}/read`); setOpen(false); load(); if (n.link) router.push(n.link); }}>
                  {n.message}
                  <span className="mt-0.5 block text-xs font-normal text-slate-400">{fmtDateTime(n.created_at)}</span>
                </button>
              </li>
            )) : <li className="px-3 py-6 text-center text-sm text-slate-500">No notifications</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

export default function Header() {
  const { user, logout, isStaff } = useAuth();
  const [menu, setMenu] = useState(false);
  const path = usePathname();
  // Login/register pages get a logo-only header: they have their own buttons, and the logo links home.
  const onAuthPage = ["/login", "/register"].includes(path);
  const close = () => setMenu(false);
  const links = (
    <>
      <NavLink href="/catalogue" onClick={close}>Catalogue</NavLink>
      <NavLink href="/digital" onClick={close}>Digital Library</NavLink>
      <NavLink href="/publications" onClick={close}>Publications</NavLink>
      <NavLink href="/blog" onClick={close}>Blog</NavLink>
      {user && <NavLink href="/assistant" onClick={close}>AI Assistant</NavLink>}
      {user && <NavLink href="/me" onClick={close}>My Library</NavLink>}
      {isStaff && <NavLink href="/admin" onClick={close}>Admin Panel</NavLink>}
    </>
  );
  return (
    <header className="no-print bg-brand-800 text-white">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:rounded focus:bg-white focus:px-3 focus:py-2 focus:text-slate-900">Skip to content</a>
      <div className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-3">
        <Link href="/" className="flex items-center gap-2 text-lg font-bold">
          <span aria-hidden className="grid h-8 w-8 place-items-center rounded bg-white text-brand-800">📚</span>
          <span>SALMS</span>
        </Link>
        {!onAuthPage && <nav className="hidden flex-1 items-center gap-1 lg:flex" aria-label="Main">{links}</nav>}
        <div className="ml-auto flex items-center gap-2">
          {user ? (
            <>
              <Notifications />
              <span className="hidden text-sm text-brand-100 md:inline">{user.full_name}</span>
              <button onClick={logout} className="rounded-md border border-brand-100/40 px-3 py-1.5 text-sm hover:bg-brand-700">Log out</button>
            </>
          ) : onAuthPage ? null : (
            <>
              <Link href="/login" className="rounded-md px-3 py-1.5 text-sm hover:bg-brand-700">Log in</Link>
              <Link href="/register" className="rounded-md bg-white px-3 py-1.5 text-sm font-medium text-brand-800 hover:bg-brand-50">Register</Link>
            </>
          )}
          {!onAuthPage && <button className="rounded-md p-2 hover:bg-brand-700 lg:hidden" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>☰</button>}
        </div>
      </div>
      {menu && !onAuthPage && <nav className="flex flex-col gap-1 border-t border-brand-700 px-4 py-2 lg:hidden" aria-label="Main mobile">{links}</nav>}
    </header>
  );
}
