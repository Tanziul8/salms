"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAuth } from "@/lib/auth";
import { Alert, Loading } from "./ui";

/**
 * Client-side guard for nicer UX only. The real protection is on the backend
 * (every API endpoint checks the role), as required by SRS 2.2 / NFR-04.
 */
export default function RequireAuth({ children, capability, approved, staff }: { children: React.ReactNode; capability?: string; approved?: boolean; staff?: boolean }) {
  const { user, loading, can, isStaff } = useAuth();
  const router = useRouter();
  const path = usePathname();

  useEffect(() => {
    if (!loading && !user) router.replace(`/login?next=${encodeURIComponent(path)}`);
  }, [loading, user, router, path]);

  if (loading || !user) return <Loading />;
  if (staff && !isStaff) return <Alert tone="error">This page is for library staff only.</Alert>;
  if (capability && !can(capability)) return <Alert tone="error">You do not have permission to view this page.</Alert>;
  if (approved && user.status !== "ACTIVE")
    return <Alert tone="warning">This feature is available after the library approves your registration. Current status: {user.status_display}.</Alert>;
  return <>{children}</>;
}
