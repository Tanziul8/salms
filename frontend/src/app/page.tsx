"use client";

import { useRouter } from "next/navigation";
import { Suspense, useEffect } from "react";
import LoginForm from "@/components/LoginForm";
import { Loading } from "@/components/ui";
import { useAuth } from "@/lib/auth";

// Home page = simple login screen. Logged-in users go straight to their area.
export default function Home() {
  const { user, loading, isStaff } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && user) router.replace(isStaff ? "/admin" : "/me");
  }, [loading, user, isStaff, router]);

  if (loading || user) return <Loading />;
  return (
    <div className="pt-8">
      <Suspense><LoginForm /></Suspense>
    </div>
  );
}
