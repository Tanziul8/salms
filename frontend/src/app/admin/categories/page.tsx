"use client";

import { useState } from "react";
import { Alert, Badge, Button, Card, Field, Input, Loading, PageHeader, Table, Td } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import type { Category } from "@/lib/types";

export default function Categories() {
  const list = useApi<Category[]>("/categories?all=1");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [err, setErr] = useState("");
  const [edit, setEdit] = useState<Category | null>(null);
  return (
    <div className="space-y-6">
      <PageHeader title="Categories" subtitle="Deactivated categories are hidden from members but kept on existing books." />
      <Card title="Add category">
        <form className="flex flex-wrap items-end gap-3" onSubmit={async (e) => {
          e.preventDefault();
          try { await api.post("/categories", { name, description }); setName(""); setDescription(""); setErr(""); list.reload(); } catch (x) { setErr(x instanceof ApiError ? x.message : "Failed"); }
        }}>
          <div className="w-56"><Field label="Name" required>{(id) => <Input id={id} required value={name} onChange={(e) => setName(e.target.value)} />}</Field></div>
          <div className="min-w-64 flex-1"><Field label="Description">{(id) => <Input id={id} value={description} onChange={(e) => setDescription(e.target.value)} />}</Field></div>
          <Button type="submit">Add</Button>
        </form>
        {err && <div className="mt-3"><Alert tone="error">{err}</Alert></div>}
      </Card>
      {list.loading ? <Loading /> : (
        <Table head={["Name", "Description", "Books", "Status", ""]}>
          {list.data?.map((c) => edit?.id === c.id ? (
            <tr key={c.id}>
              <Td><Input aria-label="Name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Td>
              <Td><Input aria-label="Description" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Td>
              <Td>{c.book_count}</Td><Td />
              <Td><div className="flex gap-1"><Button size="sm" onClick={async () => { await api.patch(`/categories/${c.id}`, { name: edit.name, description: edit.description }); setEdit(null); list.reload(); }}>Save</Button><Button size="sm" variant="secondary" onClick={() => setEdit(null)}>Cancel</Button></div></Td>
            </tr>
          ) : (
            <tr key={c.id}>
              <Td className="font-medium">{c.name}</Td><Td>{c.description}</Td><Td>{c.book_count}</Td>
              <Td>{c.is_active ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>}</Td>
              <Td><div className="flex gap-1">
                <Button size="sm" variant="secondary" onClick={() => setEdit(c)}>Edit</Button>
                <Button size="sm" variant="secondary" onClick={() => api.patch(`/categories/${c.id}`, { is_active: !c.is_active }).then(list.reload)}>{c.is_active ? "Deactivate" : "Activate"}</Button>
              </div></Td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}
