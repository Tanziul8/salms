"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import RequireAuth from "@/components/RequireAuth";

const LINKS = [
  ["/me", "Overview"],
  ["/me/card", "Library card"],
  ["/me/loans", "Loans & reservations"],
  ["/me/publications", "My publications"],
  ["/me/posts", "My blog posts"],
  ["/me/profile", "Profile & settings"],
];

export default function MeLayout({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  return (
    <RequireAuth>
      <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
        <nav aria-label="My library" className="no-print flex gap-1 overflow-x-auto lg:flex-col">
          {LINKS.map(([href, label]) => {
            const active = href === "/me" ? path === "/me" : path.startsWith(href);
            return (
              <Link key={href} href={href} aria-current={active ? "page" : undefined}
                className={`whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium ${active ? "bg-brand-600 text-white" : "text-slate-700 hover:bg-slate-200"}`}>
                {label}
              </Link>
            );
          })}
        </nav>
        <div>{children}</div>
      </div>
    </RequireAuth>
  );
}
