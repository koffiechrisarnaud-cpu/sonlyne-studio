export const MAX_AUDIO = 50 * 1024 * 1024;
export const AUDIO_TYPES = ["audio/mpeg", "audio/mp4", "audio/x-m4a", "audio/aac"];

export const licenses = [
  { id: "all_rights", fr: "Tous droits réservés", en: "All rights reserved" },
  { id: "cc_by", fr: "Creative Commons BY", en: "Creative Commons BY" },
  { id: "cc_by_sa", fr: "Creative Commons BY-SA", en: "Creative Commons BY-SA" },
  { id: "cc_by_nc", fr: "Creative Commons BY-NC", en: "Creative Commons BY-NC" },
  { id: "public_domain", fr: "Domaine public", en: "Public domain" },
  { id: "other", fr: "Autre", en: "Other" },
];

export const field =
  "w-full rounded-xl bg-[#121212] border border-neutral-800 px-4 py-3 text-white outline-none focus:border-white";

export function audioDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const a = new Audio();
    a.preload = "metadata";
    a.onloadedmetadata = () => {
      const d = Number.isFinite(a.duration) ? Math.round(a.duration) : null;
      URL.revokeObjectURL(url);
      resolve(d);
    };
    a.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    a.src = url;
  });
}

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("image"));
    };
    img.src = url;
  });
}

export async function squareCover(file: File): Promise<Blob> {
  const img = await loadImage(file);
  const s = Math.min(img.naturalWidth, img.naturalHeight);
  const out = Math.min(s, 1000);
  const c = document.createElement("canvas");
  c.width = out;
  c.height = out;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("canvas");
  ctx.drawImage(
    img,
    (img.naturalWidth - s) / 2,
    (img.naturalHeight - s) / 2,
    s,
    s,
    0,
    0,
    out,
    out
  );
  return new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error("blob"))), "image/webp", 0.88)
  );
}

export function putFile(
  url: string,
  file: File,
  onProgress: (pct: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error("r2_put_" + xhr.status));
    };
    xhr.onerror = () => reject(new Error("r2_network"));
    xhr.ontimeout = () => reject(new Error("r2_timeout"));
    xhr.send(file);
  });
}

export function techDetail(err: unknown): string {
  const e = err as {
    message?: string;
    code?: string;
    details?: string;
    hint?: string;
    statusCode?: string | number;
  };
  return [e?.code, e?.statusCode, e?.message, e?.details, e?.hint]
    .filter((v) => v !== undefined && v !== null && String(v).trim() !== "")
    .map((v) => String(v))
    .join(" | ")
    .slice(0, 300);
}

export function mb(n: number): string {
  return (n / (1024 * 1024)).toFixed(1);
}
