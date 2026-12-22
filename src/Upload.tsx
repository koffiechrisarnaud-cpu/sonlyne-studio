import { useEffect, useRef, useState } from "react";
import { supabase } from "./supabase";
import { fr, t } from "./lang";

type Genre = { id: string; name_fr: string; name_en: string };

const MAX_AUDIO = 50 * 1024 * 1024;
const AUDIO_TYPES = ["audio/mpeg", "audio/mp4", "audio/x-m4a", "audio/aac"];

const licenses = [
  { id: "all_rights", fr: "Tous droits réservés", en: "All rights reserved" },
  { id: "cc_by", fr: "Creative Commons BY", en: "Creative Commons BY" },
  { id: "cc_by_sa", fr: "Creative Commons BY-SA", en: "Creative Commons BY-SA" },
  { id: "cc_by_nc", fr: "Creative Commons BY-NC", en: "Creative Commons BY-NC" },
  { id: "public_domain", fr: "Domaine public", en: "Public domain" },
  { id: "other", fr: "Autre", en: "Other" },
];

function audioDuration(file: File): Promise<number | null> {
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

async function squareCover(file: File): Promise<Blob> {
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

function putFile(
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

function techDetail(err: unknown): string {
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

const field =
  "w-full rounded-xl bg-[#121212] border border-neutral-800 px-4 py-3 text-white outline-none focus:border-white";

export default function Upload() {
  const [genres, setGenres] = useState<Genre[]>([]);
  const [audio, setAudio] = useState<File | null>(null);
  const [cover, setCover] = useState<File | null>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [genre, setGenre] = useState("");
  const [desc, setDesc] = useState("");
  const [license, setLicense] = useState("all_rights");
  const [download, setDownload] = useState(false);
  const [rights, setRights] = useState(false);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [dragAudio, setDragAudio] = useState(false);
  const [dragCover, setDragCover] = useState(false);
  const audioInput = useRef<HTMLInputElement>(null);
  const coverInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    supabase
      .from("genres")
      .select("id, name_fr, name_en")
      .eq("kind", "music")
      .order("sort")
      .then(({ data }) => {
        if (data) setGenres(data as Genre[]);
      });
  }, []);

  useEffect(() => {
    return () => {
      if (coverUrl) URL.revokeObjectURL(coverUrl);
    };
  }, [coverUrl]);

  useEffect(() => {
    const stop = (e: DragEvent) => e.preventDefault();
    window.addEventListener("dragover", stop);
    window.addEventListener("drop", stop);
    return () => {
      window.removeEventListener("dragover", stop);
      window.removeEventListener("drop", stop);
    };
  }, []);

  const mb = (n: number) => (n / (1024 * 1024)).toFixed(1);

  function takeAudio(f: File) {
    if (!AUDIO_TYPES.includes(f.type)) {
      return setError(t("Format accepté : MP3 ou M4A.", "Accepted formats: MP3 or M4A."));
    }
    if (f.size > MAX_AUDIO) {
      return setError(
        t("Fichier trop lourd (50 Mo maximum).", "File too large (50 MB maximum).")
      );
    }
    setError("");
    setMsg("");
    setAudio(f);
    if (!title) setTitle(f.name.replace(/\.[^.]+$/, "").slice(0, 120));
  }

  function takeCover(f: File) {
    if (!f.type.startsWith("image/") || f.size > 10 * 1024 * 1024) {
      return setError(
        t("Choisis une image de 10 Mo maximum.", "Choose an image up to 10 MB.")
      );
    }
    setError("");
    setCover(f);
    setCoverUrl(URL.createObjectURL(f));
  }

  function pickAudio(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f) takeAudio(f);
  }

  function pickCover(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f) takeCover(f);
  }

  function dropAudio(e: React.DragEvent) {
    e.preventDefault();
    setDragAudio(false);
    if (busy) return;
    const f = e.dataTransfer.files?.[0];
    if (f) takeAudio(f);
  }

  function dropCover(e: React.DragEvent) {
    e.preventDefault();
    setDragCover(false);
    if (busy) return;
    const f = e.dataTransfer.files?.[0];
    if (f) takeCover(f);
  }

  function reset() {
    setAudio(null);
    setCover(null);
    setCoverUrl(null);
    setTitle("");
    setDesc("");
    setGenre("");
    setLicense("all_rights");
    setDownload(false);
    setRights(false);
    setProgress(0);
  }

  async function submit() {
    setError("");
    setMsg("");
    if (!audio) return setError(t("Choisis un fichier audio.", "Choose an audio file."));
    if (!title.trim()) return setError(t("Ajoute un titre.", "Add a title."));
    if (!genre) return setError(t("Choisis une catégorie.", "Choose a category."));
    if (!rights) {
      return setError(
        t("Confirme que tu as les droits.", "Confirm you hold the rights.")
      );
    }

    setBusy(true);
    setProgress(0);
    let coverPath: string | null = null;
    let wake: WakeLockSentinel | null = null;
    try {
      wake = (await navigator.wakeLock?.request("screen")) ?? null;
    } catch {
      wake = null;
    }

    try {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) throw new Error("auth");
      const uid = u.user.id;

      if (cover) {
        setMsg(t("Envoi de la pochette…", "Uploading cover…"));
        const blob = await squareCover(cover);
        coverPath = `${uid}/${Date.now()}.webp`;
        const uc = await supabase.storage
          .from("covers")
          .upload(coverPath, blob, { contentType: "image/webp", upsert: false });
        if (uc.error) throw uc.error;
      }

      setMsg(t("Préparation de l'envoi…", "Preparing upload…"));
      const ext = audio.type === "audio/mpeg" ? "mp3" : "m4a";
      const { data: signed, error: se } = await supabase.functions.invoke("r2-sign", {
        body: { action: "upload", ext },
      });
      if (se || !signed?.url || !signed?.key) throw se ?? new Error("sign_failed");
      const { url, key } = signed as { url: string; key: string };

      setMsg(t("Envoi du titre…", "Uploading track…"));
      await putFile(url, audio, setProgress);
      setProgress(100);

      setMsg(t("Enregistrement…", "Saving…"));
      const duration = await audioDuration(audio);
      const { error: ie } = await supabase.from("tracks").insert({
        kind: "music",
        title: title.trim(),
        genre_id: genre,
        audio_path: key,
        storage: "r2",
        cover_path: coverPath,
        duration_seconds: duration,
        license,
        consent_rights: true,
        allow_download: download,
        status: "published",
        premiere: false,
        series_title: null,
        episode_no: null,
        description: desc.trim() || null,
      });
      if (ie) throw ie;

      setMsg(t("Titre publié ✓", "Track published ✓"));
      reset();
    } catch (err) {
      if (coverPath) await supabase.storage.from("covers").remove([coverPath]);
      setMsg("");
      setProgress(0);
      const detail = techDetail(err);
      setError(
        t(
          "Échec de l'envoi : rien n'a été publié. Vérifie le fichier et ta connexion, puis réessaie.",
          "Upload failed: nothing was published. Check the file and your connection, then try again."
        ) + (detail ? `\n[${detail}]` : "")
      );
    } finally {
      try {
        await wake?.release();
      } catch {
        /* rien */
      }
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-md space-y-5 p-6 pb-28">
      <h1 className="text-2xl font-bold">{t("Envoyer un titre", "Upload a track")}</h1>

      <input
        ref={audioInput}
        type="file"
        accept="audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,.mp3,.m4a"
        className="hidden"
        onChange={pickAudio}
      />
      <input
        ref={coverInput}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={pickCover}
      />

      <button
        type="button"
        disabled={busy}
        onClick={() => audioInput.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragAudio(true);
        }}
        onDragLeave={() => setDragAudio(false)}
        onDrop={dropAudio}
        className={
          "w-full rounded-xl border border-dashed px-4 py-6 text-center " +
          (dragAudio ? "border-white bg-neutral-900" : "border-neutral-600")
        }
      >
        {audio ? (
          <span>
            <span className="block font-semibold">{audio.name}</span>
            <span className="text-sm text-neutral-400">
              {mb(audio.size)} {t("Mo", "MB")}
            </span>
          </span>
        ) : (
          <span className="text-neutral-300">
            {dragAudio
              ? t("Lâche le fichier ici", "Drop the file here")
              : t(
                  "Choisir ou glisser le fichier audio (MP3 ou M4A)",
                  "Choose or drop the audio file (MP3 or M4A)"
                )}
          </span>
        )}
      </button>
      {audio && audio.size > 15 * 1024 * 1024 && (
        <p className="text-sm text-amber-400">
          {t(
            "Fichier lourd : garde l'écran allumé et une bonne connexion pendant l'envoi.",
            "Large file: keep the screen on and a good connection during the upload."
          )}
        </p>
      )}

      <div className="flex items-center gap-4">
        <button
          type="button"
          disabled={busy}
          onClick={() => coverInput.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragCover(true);
          }}
          onDragLeave={() => setDragCover(false)}
          onDrop={dropCover}
          className={
            "flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-dashed text-center text-xs text-neutral-400 " +
            (dragCover ? "border-white bg-neutral-900" : "border-neutral-600")
          }
        >
          {coverUrl ? (
            <img src={coverUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            t("Pochette", "Cover")
          )}
        </button>
        <p className="text-sm text-neutral-400">
          {t(
            "Pochette carrée conseillée (recadrée automatiquement). Tu peux glisser l'image sur le carré. Facultatif.",
            "Square cover recommended (cropped automatically). You can drop the image on the square. Optional."
          )}
        </p>
      </div>

      <input
        className={field}
        maxLength={120}
        placeholder={t("Titre", "Title")}
        value={title}
        disabled={busy}
        onChange={(e) => setTitle(e.target.value)}
      />

      <select
        className={field}
        value={genre}
        disabled={busy}
        onChange={(e) => setGenre(e.target.value)}
      >
        <option value="">{t("Catégorie…", "Category…")}</option>
        {genres.map((g) => (
          <option key={g.id} value={g.id}>
            {fr ? g.name_fr : g.name_en}
          </option>
        ))}
      </select>

      <textarea
        className={field}
        rows={3}
        maxLength={500}
        placeholder={t("Description (facultatif)", "Description (optional)")}
        value={desc}
        disabled={busy}
        onChange={(e) => setDesc(e.target.value)}
      />

      <select
        className={field}
        value={license}
        disabled={busy}
        onChange={(e) => setLicense(e.target.value)}
      >
        {licenses.map((l) => (
          <option key={l.id} value={l.id}>
            {fr ? l.fr : l.en}
          </option>
        ))}
      </select>

      <label className="flex items-center gap-3 text-sm">
        <input
          type="checkbox"
          checked={download}
          disabled={busy}
          onChange={(e) => setDownload(e.target.checked)}
        />
        {t("Autoriser le téléchargement", "Allow download")}
      </label>

      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={rights}
          disabled={busy}
          onChange={(e) => setRights(e.target.checked)}
        />
        <span>
          {t(
            "Je confirme détenir tous les droits sur ce titre (musique, paroles, enregistrement).",
            "I confirm I hold all the rights to this track (music, lyrics, recording)."
          )}
        </span>
      </label>

      {busy && (
        <div className="space-y-2">
          <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-800">
            <div
              className="h-full bg-white transition-all"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="text-sm text-neutral-300">
            {msg} {progress > 0 && progress < 100 ? `${progress} %` : ""}
          </p>
        </div>
      )}
      {!busy && msg && <p className="text-sm text-green-400">{msg}</p>}
      {error && <p className="whitespace-pre-line text-sm text-red-400">{error}</p>}

      <button
        type="button"
        disabled={busy}
        onClick={submit}
        className="w-full rounded-xl bg-white py-3 font-semibold text-black disabled:opacity-50"
      >
        {busy ? "…" : t("Publier", "Publish")}
      </button>
    </div>
  );
}
