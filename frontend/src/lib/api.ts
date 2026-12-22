// Small fetch wrapper: adds the JWT, refreshes it once on 401, and turns
// the backend's JSON error bodies into readable messages.

const ACCESS = "salms_access";
const REFRESH = "salms_refresh";

export type Paged<T> = { count: number; next: string | null; previous: string | null; results: T[] };

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;
  constructor(status: number, data: Record<string, unknown>) {
    super(errorMessage(data) || `Request failed (${status})`);
    this.status = status;
    this.data = data;
  }
  field(name: string): string | undefined {
    const v = this.data?.[name];
    return Array.isArray(v) ? String(v[0]) : typeof v === "string" ? v : undefined;
  }
}

function errorMessage(data: unknown): string {
  if (!data || typeof data !== "object") return "";
  const d = data as Record<string, unknown>;
  if (typeof d.detail === "string") return d.detail;
  const parts: string[] = [];
  for (const [k, v] of Object.entries(d)) {
    const msg = Array.isArray(v) ? v.join(" ") : typeof v === "string" ? v : "";
    if (msg) parts.push(k === "non_field_errors" ? msg : `${k.replace(/_/g, " ")}: ${msg}`);
  }
  return parts.join(" ");
}

export const tokens = {
  get access() { return typeof window === "undefined" ? null : localStorage.getItem(ACCESS); },
  get refresh() { return typeof window === "undefined" ? null : localStorage.getItem(REFRESH); },
  set(access: string, refresh?: string) {
    localStorage.setItem(ACCESS, access);
    if (refresh) localStorage.setItem(REFRESH, refresh);
  },
  clear() { localStorage.removeItem(ACCESS); localStorage.removeItem(REFRESH); },
};

let refreshing: Promise<boolean> | null = null;

async function refreshAccess(): Promise<boolean> {
  const refresh = tokens.refresh;
  if (!refresh) return false;
  refreshing ??= fetch("/api/auth/refresh/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refresh }),
  })
    .then(async (r) => {
      if (!r.ok) { tokens.clear(); return false; }
      const d = await r.json();
      tokens.set(d.access, d.refresh);
      return true;
    })
    .finally(() => { refreshing = null; });
  return refreshing;
}

function withSlash(path: string) {
  const [p, q] = path.split("?");
  return (p.endsWith("/") ? p : p + "/") + (q ? `?${q}` : "");
}

export async function raw(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
  const headers = new Headers(init.headers);
  const access = tokens.access;
  if (access) headers.set("Authorization", `Bearer ${access}`);
  const res = await fetch(`/api${withSlash(path)}`, { ...init, headers });
  if (res.status === 401 && retry && tokens.refresh && (await refreshAccess())) {
    return raw(path, init, false);
  }
  if (res.status === 401 && access) {
    tokens.clear();
    if (typeof window !== "undefined") window.dispatchEvent(new Event("salms:logout"));
  }
  return res;
}

async function handle<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const ct = res.headers.get("content-type") || "";
  const data = ct.includes("json") ? await res.json() : {};
  // 413: the hosting platform refused the upload before it reached the app (Vercel allows about 4 MB).
  if (res.status === 413) throw new ApiError(413, { detail: "The file is too large to upload. Use a file under 4 MB, or add a link to it instead." });
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}

export function qs(params: Record<string, string | number | boolean | undefined | null>) {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") u.set(k, String(v));
  const s = u.toString();
  return s ? `?${s}` : "";
}

export const api = {
  get: <T>(path: string) => raw(path).then((r) => handle<T>(r)),
  post: <T>(path: string, body?: unknown) =>
    raw(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) }).then((r) => handle<T>(r)),
  patch: <T>(path: string, body: unknown) =>
    raw(path, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => handle<T>(r)),
  put: <T>(path: string, body: unknown) =>
    raw(path, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => handle<T>(r)),
  del: (path: string) => raw(path, { method: "DELETE" }).then((r) => handle<void>(r)),
  form: <T>(path: string, form: FormData, method = "POST") => raw(path, { method, body: form }).then((r) => handle<T>(r)),
};

/** Open a protected file: fetched with the token, shown from a local blob URL (no direct storage URL). */
export async function openProtectedFile(path: string, download = false, filename = "file") {
  const res = await raw(path + (download ? "?download=1" : ""));
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new ApiError(res.status, d);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  if (download) {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
  } else {
    window.open(url, "_blank", "noopener");
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function downloadCsv(path: string, filename: string) {
  const res = await raw(path);
  if (!res.ok) throw new ApiError(res.status, {});
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
