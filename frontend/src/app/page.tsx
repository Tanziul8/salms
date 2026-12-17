"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Card, LinkButton } from "@/components/ui";
import type { Paged } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { BlogPost, Book } from "@/lib/types";

export default function Home() {
  const router = useRouter();
  const { user } = useAuth();
  const [q, setQ] = useState("");
  const settings = useApi<{ library_name: string; institution_name: string }>("/settings");
  const posts = useApi<Paged<BlogPost>>("/blog?page_size=3");
  const newBooks = useApi<Paged<Book>>("/books?sort=-created_at&availability=available");

  return (
    <div className="space-y-10">
      <section className="rounded-2xl bg-gradient-to-br from-brand-700 to-brand-800 px-6 py-12 text-white md:px-12">
        <p className="text-brand-100">{settings.data?.institution_name}</p>
        <h1 className="mt-1 text-3xl font-bold md:text-4xl">{settings.data?.library_name ?? "Library"}</h1>
        <p className="mt-3 max-w-2xl text-brand-50">Search books and their shelf locations, open digital resources, and borrow with your digital library card.</p>
        <form className="mt-6 flex max-w-2xl gap-2" onSubmit={(e) => { e.preventDefault(); router.push(`/catalogue?q=${encodeURIComponent(q)}`); }} role="search">
          <label htmlFor="home-search" className="sr-only">Search the catalogue</label>
          <input id="home-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Title, author, ISBN or subject…"
            className="flex-1 rounded-md px-4 py-3 text-slate-900 focus:outline-none focus:ring-4 focus:ring-brand-100" />
          <button className="rounded-md bg-amber-400 px-5 py-3 font-semibold text-slate-900 hover:bg-amber-300">Search</button>
        </form>
        <div className="mt-6 flex flex-wrap gap-3 text-sm">
          {user ? (
            <Link href="/assistant" className="rounded-full bg-white/10 px-4 py-2 hover:bg-white/20">✨ Ask the AI assistant for book suggestions</Link>
          ) : (
            <Link href="/register" className="rounded-full bg-white/10 px-4 py-2 hover:bg-white/20">New here? Register for a library account →</Link>
          )}
        </div>
      </section>

      <div className="grid gap-6 md:grid-cols-3">
        {[
          ["📖", "Catalogue", "Find books, check availability and see the exact floor, almirah and row.", "/catalogue"],
          ["💾", "Digital Library", "E-books, articles, theses and learning materials.", "/digital"],
          ["🎓", "Publications", "Research and student work approved by the library.", "/publications"],
        ].map(([icon, t, d, href]) => (
          <Link key={href} href={href} className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm transition hover:border-brand-600">
            <div className="text-2xl" aria-hidden>{icon}</div>
            <h2 className="mt-2 font-semibold">{t}</h2>
            <p className="mt-1 text-sm text-slate-600">{d}</p>
          </Link>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Recently added" actions={<Link href="/catalogue" className="text-sm text-brand-700 hover:underline">View all</Link>}>
          <ul className="divide-y">
            {newBooks.data?.results.slice(0, 5).map((b) => (
              <li key={b.id} className="py-2">
                <Link href={`/catalogue/${b.id}`} className="font-medium text-brand-700 hover:underline">{b.title}</Link>
                <p className="text-sm text-slate-600">{b.authors}</p>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="From the library blog" actions={<Link href="/blog" className="text-sm text-brand-700 hover:underline">All posts</Link>}>
          <ul className="divide-y">
            {posts.data?.results.slice(0, 3).map((p) => (
              <li key={p.id} className="py-2">
                <Link href={`/blog/${p.slug}`} className="font-medium text-brand-700 hover:underline">{p.title}</Link>
                <p className="text-sm text-slate-600">{p.author_name} · {fmtDate(p.published_at)}</p>
              </li>
            ))}
            {posts.data && !posts.data.results.length && <li className="py-2 text-slate-500">No posts yet.</li>}
          </ul>
        </Card>
      </div>
      {!user && (
        <div className="text-center">
          <LinkButton href="/login" variant="secondary">Log in to your account</LinkButton>
        </div>
      )}
    </div>
  );
}
