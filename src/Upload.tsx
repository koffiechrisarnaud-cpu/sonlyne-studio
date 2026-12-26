import { useEffect, useRef, useState } from "react";
import { supabase } from "./supabase";
import { fr, t } from "./lang";
import UploadAlbum from "./UploadAlbum";
import {
  AUDIO_TYPES,
  MAX_AUDIO,
  audioDuration,
  field,
  licenses,
  mb,
  putFile,
  squareCover,
  techDetail,
} from "./uploadTools";
import PremiereOption, {
  cancelLive,
  checkPremiere,
  createLyne,
  initialPremiere,
  premiereError,
} from "./PremiereOption";
import type { PremiereState } from "./PremiereOption";

type Genre = { id: string; name_fr: string; name_en: string };

function UploadSingle({ verified }: { verified: boolean }) {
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
  const [prem, setPrem] = useState<PremiereState>({ ...initialPremiere });
  const [reloadKey, setReloadKey] = useState(0);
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
    setPrem({ ...initialPremiere });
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

    const isPremiere = verified && prem.on;
    if (isPremiere) {
      const bad = checkPremiere(prem);
      if (bad) return setError(bad);
    }

    setBusy(true);
    setProgress(0);
    let coverPath: string | null = null;
    let insertedId: string | null = null;
    let createdEvent: string | null = null;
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

      let targetEvent: string | null = prem.eventId || null;
      if (isPremiere && prem.newLyne) {
        setMsg(t("Programmation de la Lyne…", "Scheduling the Lyne…"));
        targetEvent = await createLyne(prem);
        createdEvent = targetEvent;
      }

      setMsg(t("Enregistrement…", "Saving…"));
      const duration = await audioDuration(audio);
      const { data: inserted, error: ie } = await supabase
        .from("tracks")
        .insert({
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
          status: isPremiere ? "hidden" : "published",
          premiere: isPremiere,
          series_title: null,
          episode_no: null,
          description: desc.trim() || null,
        })
        .select("id")
        .single();
      if (ie || !inserted) throw ie ?? new Error("insert");
      insertedId = inserted.id as string;

      if (isPremiere && targetEvent) {
        const { error: ea } = await supabase.rpc("premiere_attach", {
          p_track: insertedId,
          p_event: targetEvent,
        });
        if (ea) throw ea;
      }

      setMsg(
        isPremiere
          ? targetEvent
            ? t(
                "Première réservée pour ta Lyne ✓ Le titre reste caché jusque-là.",
                "Premiere reserved for your Lyne ✓ The track stays hidden until then."
              )
            : t(
                "Première enregistrée ✓ Utilisable dans n'importe lequel de tes lives. Réserve une Lyne dans Contenus, Premières.",
                "Premiere saved ✓ Usable in any of your lives. Reserve a Lyne in Content, Premieres."
              )
          : t("Titre publié ✓", "Track published ✓")
      );
      reset();
      setReloadKey((k) => k + 1);
    } catch (err) {
      if (insertedId) await supabase.from("tracks").delete().eq("id", insertedId);
      if (coverPath) await supabase.storage.from("covers").remove([coverPath]);
      if (createdEvent) {
        await cancelLive(createdEvent);
        setReloadKey((k) => k + 1);
      }
      setMsg("");
      setProgress(0);
      const known = premiereError(err);
      const detail = techDetail(err);
      setError(
        known ||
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
    <div className="space-y-5">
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

      <PremiereOption
        verified={verified}
        value={prem}
        onChange={setPrem}
        disabled={busy}
        reloadKey={reloadKey}
      />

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
        {busy
          ? "…"
          : verified && prem.on
            ? t("Enregistrer la première", "Save premiere")
            : t("Publier", "Publish")}
      </button>
    </div>
  );
}

export default function Upload({ verified = false }: { verified?: boolean }) {
  const [mode, setMode] = useState<"single" | "album">("single");

  const tabClass = (active: boolean) =>
    "flex-1 rounded-lg py-2 text-sm font-semibold " +
    (active ? "bg-white text-black" : "text-neutral-300");

  return (
    <div className="mx-auto max-w-md space-y-5 p-6 pb-28">
      <h1 className="text-2xl font-bold">{t("Envoyer", "Upload")}</h1>
      <div className="flex gap-1 rounded-xl bg-[#121212] p-1">
        <button className={tabClass(mode === "single")} onClick={() => setMode("single")}>
          {t("Un titre", "Single track")}
        </button>
        <button className={tabClass(mode === "album")} onClick={() => setMode("album")}>
          {t("Un album", "Album")}
        </button>
      </div>
      {mode === "single" ? (
        <UploadSingle verified={verified} />
      ) : (
        <UploadAlbum verified={verified} />
      )}
    </div>
  );
}
