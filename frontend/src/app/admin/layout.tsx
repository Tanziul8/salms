"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import RequireAuth from "@/components/RequireAuth";
import { useAuth } from "@/lib/auth";

const SECTIONS: [string, [string, string, string][]][] = [
  ["Overview", [["/admin", "Dashboard", "reports.view"], ["/admin/reports", "Reports", "reports.view"]]],
  ["Circulation", [["/admin/circulation", "Checkout & return", "circulation.manage"], ["/admin/loans", "Loans & borrowers", "circulation.manage"], ["/admin/reservations", "Reservations", "circulation.manage"]]],
  ["Members", [["/admin/registrations", "Registrations", "registrations.approve"], ["/admin/users", "Users", "users.view"]]],
  ["Catalogue", [["/admin/books", "Books & copies", "catalogue.manage"], ["/admin/categories", "Categories", "catalogue.manage"]]],
  ["Content", [["/admin/digital", "Digital library", "digital.manage"], ["/admin/publications", "Publications", "content.moderate"], ["/admin/blog", "Blog moderation", "content.moderate"]]],
  ["System", [["/admin/settings", "Settings & loan rules", "settings.manage"], ["/admin/audit", "Audit log", "audit.view"]]],
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { can } = useAuth();
  return (
    <RequireAuth staff>
      <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
        <nav aria-label="Admin" className="no-print space-y-4 text-sm">
          {SECTIONS.map(([title, links]) => {
            const visible = links.filter(([, , cap]) => can(cap));
            if (!visible.length) return null;
            return (
              <div key={title}>
                <p className="px-3 text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</p>
                <ul className="mt-1 space-y-0.5">
                  {visible.map(([href, label]) => {
                    const active = href === "/admin" ? path === "/admin" : path.startsWith(href);
                    return (
                      <li key={href}>
                        <Link href={href} aria-current={active ? "page" : undefined}
                          className={`block rounded-md px-3 py-1.5 font-medium ${active ? "bg-brand-600 text-white" : "text-slate-700 hover:bg-slate-200"}`}>{label}</Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </nav>
        <div className="min-w-0">{children}</div>
      </div>
    </RequireAuth>
  );
}
