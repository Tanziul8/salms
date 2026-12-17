"use client";

import { useRouter } from "next/navigation";
import BookForm from "@/components/BookForm";
import { Card, PageHeader } from "@/components/ui";

export default function NewBook() {
  const router = useRouter();
  return (
    <div>
      <PageHeader title="Add a book" subtitle="Creates the catalogue record and its physical copies." />
      <Card><BookForm onSaved={(b) => router.push(`/admin/books/${b.id}`)} /></Card>
    </div>
  );
}
