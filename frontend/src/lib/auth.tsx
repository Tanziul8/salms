"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, tokens } from "./api";
import type { User } from "./types";

type AuthState = {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<User>;
  logout: () => Promise<void>;
  reload: () => Promise<void>;
  can: (capability: string) => boolean;
  isStaff: boolean;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    if (!tokens.access && !tokens.refresh) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      setUser(await api.get<User>("/me"));
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
    const onLogout = () => setUser(null);
    window.addEventListener("salms:logout", onLogout);
    return () => window.removeEventListener("salms:logout", onLogout);
  }, [reload]);

  const login = async (email: string, password: string) => {
    const d = await api.post<{ access: string; refresh: string; user: User }>("/auth/login", { email, password });
    tokens.set(d.access, d.refresh);
    setUser(d.user);
    return d.user;
  };

  const logout = async () => {
    try {
      if (tokens.refresh) await api.post("/auth/logout", { refresh: tokens.refresh });
    } catch {
      /* ignore */
    }
    tokens.clear();
    // Full reload to the home page: clears all in-memory state and avoids
    // protected pages redirecting to /login while we leave.
    window.location.assign("/");
  };

  const can = (c: string) => !!user?.capabilities.includes(c);
  const isStaff = !!user && (user.role === "SUPER_ADMIN" || user.role === "LIBRARIAN") && user.status === "ACTIVE";

  return <AuthContext.Provider value={{ user, loading, login, logout, reload, can, isStaff }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
