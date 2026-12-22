"use client";

import { useEffect, useRef, useState } from "react";
import Avatar from "@/components/Avatar";
import { Alert, Button, Card } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import type { User } from "@/lib/types";

const SIDE = 512; // stored photos are 512 x 512 pixels
const MAX_SOURCE_MB = 15; // larger pictures are refused before resizing

/**
 * Crop the middle of a picture to a square and re-save it as a small JPEG.
 * Re-saving also drops hidden data such as the camera's GPS location.
 */
async function squareJpeg(file: File): Promise<Blob> {
  const img = await createImageBitmap(file);
  const side = Math.min(img.width, img.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIDE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.fillStyle = "#fff"; // transparent PNGs get a white background
  ctx.fillRect(0, 0, SIDE, SIDE);
  ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, SIDE, SIDE);
  img.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode"))), "image/jpeg", 0.88));
}

/** Upload, replace or remove the signed-in user's own profile photo. */
export default function PhotoEditor({ user, onChange }: { user: User; onChange: () => Promise<unknown> }) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<{ blob: Blob; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);

  const pick = async (file: File | undefined) => {
    if (input.current) input.current.value = ""; // allow picking the same file again
    if (!file) return;
    setMsg(null);
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return setMsg({ tone: "error", text: "Choose a JPG, PNG or WebP picture." });
    if (file.size > MAX_SOURCE_MB * 1024 * 1024) return setMsg({ tone: "error", text: `That picture is too large. Choose one under ${MAX_SOURCE_MB} MB.` });
    try {
      const blob = await squareJpeg(file);
      setPreview({ blob, url: URL.createObjectURL(blob) });
    } catch {
      setMsg({ tone: "error", text: "This picture could not be read. Try a different JPG or PNG file." });
    }
  };

  const save = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("photo", preview.blob, "photo.jpg");
      await api.form("/me/photo", fd, "PUT");
      await onChange();
      setPreview(null);
      setMsg({ tone: "success", text: "Profile photo saved." });
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof ApiError ? e.message : "The photo could not be saved." });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm("Remove your profile photo?")) return;
    setBusy(true);
    try {
      await api.del("/me/photo");
      await onChange();
      setMsg({ tone: "success", text: "Profile photo removed." });
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof ApiError ? e.message : "The photo could not be removed." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Profile photo">
      <div className="flex flex-wrap items-center gap-5">
        {preview
          // eslint-disable-next-line @next/next/no-img-element -- local preview of the picked file
          ? <img src={preview.url} alt="Preview of your new photo" width={96} height={96} className="h-24 w-24 rounded-full object-cover ring-2 ring-brand-600" />
          : <Avatar name={user.full_name} photoUrl={user.photo_url} size={96} />}
        <div className="space-y-2">
          <p className="max-w-md text-sm text-slate-600">
            Optional. Library staff use it to recognise you at the desk. Only you and library staff can see it.
            Use a clear photo of your face; it is cropped to a square.
          </p>
          <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" id="photo-file"
            onChange={(e) => pick(e.target.files?.[0])} />
          <div className="flex flex-wrap gap-2">
            {preview ? (
              <>
                <Button onClick={save} loading={busy}>Save photo</Button>
                <Button variant="secondary" onClick={() => setPreview(null)} disabled={busy}>Cancel</Button>
              </>
            ) : (
              <>
                <Button variant="secondary" onClick={() => input.current?.click()} disabled={busy}>
                  {user.photo_url ? "Change photo" : "Upload photo"}
                </Button>
                {user.photo_url && <Button variant="ghost" onClick={remove} disabled={busy}>Remove photo</Button>}
              </>
            )}
          </div>
        </div>
      </div>
      {msg && <div className="mt-4"><Alert tone={msg.tone}>{msg.text}</Alert></div>}
    </Card>
  );
}
