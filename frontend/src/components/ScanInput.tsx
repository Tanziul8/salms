"use client";

import jsQR from "jsqr";
import { useEffect, useRef, useState } from "react";
import { Button } from "./ui";

/**
 * FR-QR-07: works with a USB barcode/QR scanner (it types the code and presses Enter
 * into the focused box) and with the device camera.
 */
export default function ScanInput({ label, placeholder, onScan, autoFocus, disabled }: { label: string; placeholder?: string; onScan: (code: string) => void; autoFocus?: boolean; disabled?: boolean }) {
  const [value, setValue] = useState("");
  const [camera, setCamera] = useState(false);
  const [camError, setCamError] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { if (autoFocus && !disabled) input.current?.focus(); }, [autoFocus, disabled]);

  useEffect(() => {
    if (!camera) return;
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const tick = () => {
      const v = video.current;
      if (stopped || !v || !ctx) return;
      if (v.readyState === v.HAVE_ENOUGH_DATA) {
        canvas.width = v.videoWidth;
        canvas.height = v.videoHeight;
        ctx.drawImage(v, 0, 0);
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
        if (code?.data) {
          setCamera(false);
          onScan(code.data);
          return;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: "environment" } })
      .then((s) => {
        stream = s;
        if (video.current) { video.current.srcObject = s; video.current.play(); }
        raf = requestAnimationFrame(tick);
      })
      .catch(() => { setCamError("Camera not available. Allow camera access or use a USB scanner / type the code."); setCamera(false); });
    return () => { stopped = true; cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); };
  }, [camera, onScan]);

  return (
    <div className="space-y-2">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (value.trim()) { onScan(value.trim()); setValue(""); } }}>
        <label className="sr-only" htmlFor={label}>{label}</label>
        <input id={label} ref={input} value={value} onChange={(e) => setValue(e.target.value)} disabled={disabled} placeholder={placeholder} autoComplete="off"
          className="flex-1 rounded-md border-2 border-brand-600 px-3 py-2 font-mono focus:outline-none focus:ring-4 focus:ring-brand-100 disabled:border-slate-300 disabled:bg-slate-100" />
        <Button type="submit" disabled={disabled}>Go</Button>
        <Button type="button" variant="secondary" disabled={disabled} onClick={() => { setCamError(""); setCamera(!camera); }}>{camera ? "Stop camera" : "📷 Camera"}</Button>
      </form>
      {camError && <p className="text-sm text-red-700">{camError}</p>}
      {camera && <video ref={video} className="w-full max-w-sm rounded-md bg-black" muted playsInline aria-label="Camera preview for QR scanning" />}
    </div>
  );
}
