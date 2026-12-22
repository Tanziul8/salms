"use client";

import { useEffect, useState } from "react";
import { raw } from "@/lib/api";

// Photos are private, so they are fetched with the login token and shown from
// a local blob URL. Each photo address is loaded once per visit and shared.
const cache = new Map<string, Promise<string | null>>();

function loadPhoto(path: string): Promise<string | null> {
  let p = cache.get(path);
  if (!p) {
    p = raw(path)
      .then(async (res) => (res.ok ? URL.createObjectURL(await res.blob()) : null))
      .catch(() => null);
    cache.set(path, p);
    p.then((url) => { if (!url) cache.delete(path); }); // try again next time
  }
  return p;
}

/** "Nusrat Jahan" -> "NJ"; "Rafi" -> "R". */
export function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  const first = words[0][0];
  const last = words.length > 1 ? words[words.length - 1][0] : "";
  return (first + last).toUpperCase();
}

/**
 * A round profile photo. Shows the person's initials when there is no photo
 * (or it cannot be loaded). `photoUrl` is the API path from the server.
 */
export default function Avatar({ name, photoUrl, size = 40, className = "" }: { name: string; photoUrl?: string | null; size?: number; className?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setSrc(null);
    if (photoUrl) loadPhoto(photoUrl).then((url) => { if (live) setSrc(url); });
    return () => { live = false; };
  }, [photoUrl]);

  const box = { width: size, height: size };
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element -- a local blob URL, not an optimisable remote image
    return <img src={src} alt={`Photo of ${name}`} style={box} className={`shrink-0 rounded-full object-cover ${className}`} />;
  }
  return (
    <span role="img" aria-label={name} style={{ ...box, fontSize: Math.max(11, Math.round(size * 0.38)) }}
      className={`inline-flex shrink-0 select-none items-center justify-center rounded-full bg-brand-100 font-semibold text-brand-800 ${className}`}>
      {initials(name)}
    </span>
  );
}
