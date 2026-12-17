"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import BlogEditor from "@/components/BlogEditor";
import RequireAuth from "@/components/RequireAuth";
import { Button, Card, Loading, PageHeader, StatusBadge, Table, Td } from "@/components/ui";
import type { Paged } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { BlogPost } from "@/lib/types";

function MyPosts() {
  const list = useApi<Paged<BlogPost>>("/blog?mine=1");
  const [creating, setCreating] = useState(false);
  const router = useRouter();
  return (
    <div className="space-y-6">
      <PageHeader title="My blog posts" subtitle="Posts are published after a moderator approves them." actions={!creating && <Button onClick={() => setCreating(true)}>Write a post</Button>} />
      {creating && <Card title="New post"><BlogEditor onSaved={(p) => router.push(`/me/posts/${p.id}`)} /></Card>}
      {list.loading ? <Loading /> : (
        <Table head={["Title", "Status", "Updated", ""]} empty={!list.data?.results.length}>
          {list.data?.results.map((p) => (
            <tr key={p.id}>
              <Td>{p.title}</Td>
              <Td><StatusBadge status={p.status} label={p.status_display} /></Td>
              <Td>{fmtDate(p.updated_at)}</Td>
              <Td><Link href={`/me/posts/${p.id}`} className="text-brand-700 hover:underline">Open</Link></Td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}

export default function Page() {
  return <RequireAuth approved><MyPosts /></RequireAuth>;
}
