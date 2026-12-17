"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import RequireAuth from "@/components/RequireAuth";
import { Alert, Badge, Button, PageHeader, Spinner } from "@/components/ui";
import { api, ApiError } from "@/lib/api";

type Card = { id: number; book_id: string; title: string; authors: string; edition: string; categories: string[]; available_copies: number; total_copies: number; availability: string; location: string | null; url: string; reason: string };
type Reply = { answer: string; recommendations: Card[]; other_matches: Card[]; general_suggestions: string[]; search_terms: string[]; ai_used: boolean; notice: string };
type Msg = { role: "user"; text: string } | { role: "assistant"; text: string; reply?: Reply; error?: boolean };

const EXAMPLES = [
  "I have an electronics exam tomorrow; suggest introductory books available in the library.",
  "Books to learn Python programming as a beginner",
  "How many books can a student borrow?",
  "Something on databases and SQL",
];

function BookResult({ c }: { c: Card }) {
  return (
    <li className="rounded-md border border-slate-200 bg-white p-3">
      <Link href={c.url} className="font-semibold text-brand-700 hover:underline">{c.title}</Link>
      <p className="text-sm text-slate-700">{c.authors}{c.edition && ` · ${c.edition} ed.`}</p>
      <div className="mt-1 flex flex-wrap items-center gap-1 text-xs">
        <Badge>{c.book_id}</Badge>
        {c.categories.map((x) => <Badge key={x} tone="blue">{x}</Badge>)}
        <Badge tone={c.available_copies ? "green" : "red"}>{c.availability}</Badge>
        {c.location && c.available_copies > 0 && <span className="text-slate-600">📍 {c.location}</span>}
      </div>
      {c.reason && <p className="mt-1 text-sm text-slate-600">{c.reason}</p>}
    </li>
  );
}

function Chat() {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { api.get<{ ai_configured: boolean }>("/assistant/status").then((d) => setAiConfigured(d.ai_configured)).catch(() => {}); }, []);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs]);

  const send = async (text: string) => {
    if (!text.trim() || busy) return;
    const history = msgs.slice(-6).map((m) => ({ role: m.role, text: m.text }));
    setMsgs((m) => [...m, { role: "user", text }]);
    setInput("");
    setBusy(true);
    try {
      const reply = await api.post<Reply>("/assistant/chat", { message: text, history });
      setMsgs((m) => [...m, { role: "assistant", text: reply.answer, reply }]);
    } catch (e) {
      const msg = e instanceof ApiError && e.status === 429 ? "You're sending messages too quickly. Please wait a minute." : e instanceof ApiError ? e.message : "Could not reach the server.";
      setMsgs((m) => [...m, { role: "assistant", text: msg, error: true }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="AI book discovery assistant" subtitle="Ask in plain language. Suggestions come only from books in our catalogue, with live availability." />
      {aiConfigured === false && <div className="mb-4"><Alert tone="warning">The AI service is not configured, so the assistant works in search-only mode.</Alert></div>}
      <div className="min-h-[300px] space-y-4 rounded-lg border border-slate-200 bg-slate-50 p-4" aria-live="polite">
        {msgs.length === 0 && (
          <div>
            <p className="mb-3 text-sm text-slate-600">Try one of these:</p>
            <div className="flex flex-wrap gap-2">
              {EXAMPLES.map((e) => <button key={e} onClick={() => send(e)} className="rounded-full border border-brand-600 bg-white px-3 py-1.5 text-left text-sm text-brand-700 hover:bg-brand-50">{e}</button>)}
            </div>
          </div>
        )}
        {msgs.map((m, i) => m.role === "user" ? (
          <div key={i} className="ml-auto w-fit max-w-[85%] rounded-lg bg-brand-600 px-4 py-2 text-white">{m.text}</div>
        ) : (
          <div key={i} className={`max-w-[95%] space-y-3 rounded-lg border bg-white px-4 py-3 ${m.error ? "border-red-200" : "border-slate-200"}`}>
            <p className="whitespace-pre-line">{m.text}</p>
            {m.reply && m.reply.recommendations.length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-semibold text-slate-700">📚 From our catalogue</h3>
                <ul className="space-y-2">{m.reply.recommendations.map((c) => <BookResult key={c.id} c={c} />)}</ul>
              </div>
            )}
            {m.reply && m.reply.other_matches.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer text-slate-600">Other catalogue matches ({m.reply.other_matches.length})</summary>
                <ul className="mt-2 space-y-2">{m.reply.other_matches.map((c) => <BookResult key={c.id} c={c} />)}</ul>
              </details>
            )}
            {m.reply && m.reply.general_suggestions.length > 0 && (
              <div className="rounded-md bg-amber-50 p-3 text-sm">
                <h3 className="font-semibold text-amber-900">💡 General study suggestions (not from the catalogue)</h3>
                <ul className="mt-1 list-disc pl-5 text-amber-900">{m.reply.general_suggestions.map((s, j) => <li key={j}>{s}</li>)}</ul>
              </div>
            )}
            {m.reply && (
              <p className="text-xs text-slate-500">
                {m.reply.notice}
                {m.reply.search_terms.length > 0 && <> · Searched for: {m.reply.search_terms.join(", ")} · <Link className="text-brand-700 hover:underline" href={`/catalogue?q=${encodeURIComponent(m.reply.search_terms[0])}`}>open in catalogue</Link></>}
              </p>
            )}
          </div>
        ))}
        {busy && <div className="flex items-center gap-2 text-slate-500"><Spinner small /> Searching the catalogue…</div>}
        <div ref={end} />
      </div>
      <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); send(input); }}>
        <label htmlFor="ask" className="sr-only">Your question</label>
        <input id="ask" value={input} onChange={(e) => setInput(e.target.value)} maxLength={1000} placeholder="e.g. beginner books on circuit analysis"
          className="flex-1 rounded-md border border-slate-300 px-3 py-2 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100" />
        <Button type="submit" loading={busy}>Ask</Button>
      </form>
      <p className="mt-2 text-xs text-slate-500">Don&apos;t type personal information. Your chat text is not stored by the library.</p>
    </div>
  );
}

export default function AssistantPage() {
  return <RequireAuth approved><Chat /></RequireAuth>;
}
