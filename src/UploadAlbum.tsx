import { useEffect, useRef, useState } from "react";
import { supabase } from "./supabase";
import { fr, t } from "./lang";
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
type Item = { uid: number; file: File; title: string };

const MAX_TRACKS = 30;

export default function UploadAlbum({ verified = false }: { verified?: boolean }) {
  const [genres, setGenres] = useState<Genre[]>([]);
  const [albumName, setAlbumName] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [cover, setCover] = useState<File | null>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [genre, setGenre] = useState("");
  const [desc, setDesc] = useState("");
  const [license, setLicense] = useState("all_rights");
  const [download, setDownload] = useState(false);
  const [rights, setRights] = useState(false);
  const [prem, setPrem] = useState<PremiereState>(initialPremiere);
  const [reloadKey, setReloadKey] = useState(0);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [dragAudio, setDragAudio] = useState(false);
  const [dragCover, setDragCover] = useState(false);
  const audioInput = useRef<HTMLInputElement>(null);
  const coverInput = useRef<HTMLInputElement>(null);
  const nextUid = useRef(1);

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

  function addFiles(list: FileList | File[]) {
    const files = Array.from(list);
    const good: File[] = [];
    let refused = 0;
    for (const f of files) {
      if (AUDIO_TYPES.includes(f.type) && f.size <= MAX_AUDIO) good.push(f);
      else refused++;
    }
    good.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })
    );
    const room = MAX_TRACKS - items.length;
    const taken = good.slice(0, Math.max(room, 0));
    const tooMany = good.length - taken.length;
    if (taken.length > 0) {
      setItems((prev) => [
        ...prev,
        ...taken.map((f) => ({
          uid: nextUid.current++,
          file: f,
          title: f.name.replace(/\.[^.]+$/, "").slice(0, 120),
        })),
      ]);
    }
    setMsg("");
    if (refused > 0) {
      setError(
        t(
          `${refused} fichier(s) refusé(s) : seuls MP3 et M4A de 50 Mo maximum sont acceptés.`,
          `${refused} file(s) refused: only MP3 and M4A up to 50 MB are accepted.`
        )
      );
    } else if (tooMany > 0) {
      setError(
        t(
          `Maximum ${MAX_TRACKS} pistes par album.`,
          `Maximum ${MAX_TRACKS} tracks per album.`
        )
      );
    } else {
      setError("");
    }
  }

  function pickAudio(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (files && files.length > 0) addFiles(files);
    e.target.value = "";
  }

  function dropAudio(e: React.DragEvent) {
    e.preventDefault();
    setDragAudio(false);
    if (busy) return;
    if (e.dataTransfer.files.length > 0) addFiles(e.dataTransfer.files);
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

  function pickCover(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f) takeCover(f);
  }

  function dropCover(e: React.DragEvent) {
    e.preventDefault();
    setDragCover(false);
    if (busy) return;
    const f = e.dataTransfer.files?.[0];
    if (f) takeCover(f);
  }

  function setTitleOf(uid: number, title: string) {
    setItems((prev) => prev.map((x) => (x.uid === uid ? { ...x, title } : x)));
  }

  function removeItem(uid: number) {
    setItems((prev) => prev.filter((x) => x.uid !== uid));
  }

  function moveItem(uid: number, dir: -1 | 1) {
    setItems((prev) => {
      const i = prev.findIndex((x) => x.uid === uid);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= prev.length) return prev;
      const copy = prev.slice();
      [copy[i], copy[j]] = [copy[j], copy[i]];
      return copy;
    });
  }

  function reset() {
    setAlbumName("");
    setItems([]);
    setCover(null);
    setCoverUrl(null);
    setGenre("");
    setDesc("");
    setLicense("all_rights");
    setDownload(false);
    setRights(false);
    setPrem(initialPremere());
    setProgress(0);
  }

  function initialPremere(): PremiereState {
    return { ...initialPremiere };
  }

  async function submit() {
    setError("");
    setMsg("");
    if (!albumName.trim()) {
      return setError(t("Donne un nom à l'album.", "Give the album a name."));
    }
    if (items.length < 2) {
      return setError(
        t("Un album a au moins 2 pistes.", "An album has at least 2 tracks.")
      );
    }
    for (let i = 0; i < items.length; i++) {
      if (!items[i].title.trim()) {
        return setError(
          t(`Titre manquant (piste ${i + 1}).`, `Missing title (track ${i + 1}).`)
        );
      }
    }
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
    let insertedIds: string[] = [];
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

      const n = items.length;
      const keys: string[] = [];
      for (let i = 0; i < n; i++) {
        setMsg(
          t(`Envoi de la piste ${i + 1} sur ${n}…`, `Uploading track ${i + 1} of ${n}…`)
        );
        const f = items[i].file;
        const ext = f.type === "audio/mpeg" ? "mp3" : "m4a";
        const { data: signed, error: se } = await supabase.functions.invoke(
          "r2-sign",
          { body: { action: "upload", ext } }
        );
        if (se || !signed?.url || !signed?.key) throw se ?? new Error("sign_failed");
        const { url, key } = signed as { url: string; key: string };
        await putFile(url, f, (p) => setProgress(Math.round((i * 100 + p) / n)));
        keys.push(key);
      }
      setProgress(100);

      let targetEvent: string | null = prem.eventId || null;
      if (isPremiere && prem.newLyne) {
        setMsg(t("Programmation de la Lyne…", "Scheduling the Lyne…"));
        targetEvent = await createLyne(prem);
        createdEvent = targetEvent;
      }

      setMsg(t("Enregistrement…", "Saving…"));
      const rows: Record<string, unknown>[] = [];
      for (let i = 0; i < n; i++) {
        const duration = await audioDuration(items[i].file);
        rows.push({
          kind: "music",
          title: items[i].title.trim(),
          genre_id: genre,
          audio_path: keys[i],
          storage: "r2",
          cover_path: coverPath,
          duration_seconds: duration,
          license,
          consent_rights: true,
          allow_download: download,
          status: isPremiere ? "hidden" : "published",
          premiere: isPremiere,
          series_title: albumName.trim(),
          episode_no: i + 1,
          description: desc.trim() || null,
        });
      }
      const { data: inserted, error: ie } = await supabase
        .from("tracks")
        .insert(rows)
        .select("id");
      if (ie) throw ie;
      insertedIds = (inserted ?? []).map((r) => r.id as string);

      if (isPremiere && targetEvent) {
        for (const id of insertedIds) {
          const { error: ea } = await supabase.rpc("premiere_attach", {
            p_track: id,
            p_event: targetEvent,
          });
          if (ea) throw ea;
        }
      }

      setMsg(
        isPremiere
          ? targetEvent
            ? t(
                "Première réservée pour ta Lyne ✓ L'album reste caché jusque-là.",
                "Premiere reserved for your Lyne ✓ The album stays hidden until then."
              )
            : t(
                "Première enregistrée ✓ Utilisable dans n'importe lequel de tes lives. Réserve une Lyne dans Contenus, Premières.",
                "Premiere saved ✓ Usable in any of your lives. Reserve a Lyne in Content, Premieres."
              )
          : t("Album publié ✓", "Album published ✓")
      );
      reset();
      setReloadKey((k) => k + 1);
    } catch (err) {
      if (insertedIds.length > 0) {
        await supabase.from("tracks").delete().in("id", insertedIds);
      }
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
            "Échec de l'envoi : rien n'a été publié. Vérifie les fichiers et ta connexion, puis réessaie.",
            "Upload failed: nothing was published. Check the files and your connection, then try again."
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

  const totalSize = items.reduce((s, x) => s + x.file.size, 0);

  return (
    <div className="space-y-5">
      <input
        ref={audioInput}
        type="file"
        multiple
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

      <input
        className={field}
        maxLength={120}
        placeholder={t("Nom de l'album", "Album name")}
        value={albumName}
        disabled={busy}
        onChange={(e) => setAlbumName(e.target.value)}
      />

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
            "Pochette de l'album, carrée conseillée (recadrée automatiquement). Facultatif.",
            "Album cover, square recommended (cropped automatically). Optional."
          )}
        </p>
      </div>

      <button
        type="button"
        disabled={busy || items.length >= MAX_TRACKS}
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
        <span className="text-neutral-300">
          {dragAudio
            ? t("Lâche les fichiers ici", "Drop the files here")
            : t(
                "Choisir ou glisser les pistes (MP3 ou M4A, plusieurs à la fois)",
                "Choose or drop the tracks (MP3 or M4A, several at once)"
              )}
        </span>
      </button>

      {items.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm text-neutral-400">
            {items.length} {t("pistes", "tracks")} · {mb(totalSize)} {t("Mo", "MB")}
          </p>
          {totalSize > 15 * 1024 * 1024 && (
            <p className="text-sm text-amber-400">
              {t(
                "Envoi lourd : garde l'écran allumé et une bonne connexion jusqu'à la fin.",
                "Large upload: keep the screen on and a good connection until the end."
              )}
            </p>
          )}
          {items.map((it, i) => (
            <div
              key={it.uid}
              className="flex items-center gap-2 rounded-xl bg-[#121212] p-2"
            >
              <span className="w-6 text-center text-sm text-neutral-500">{i + 1}</span>
              <input
                className="min-w-0 flex-1 bg-transparent px-2 py-2 text-white outline-none"
                maxLength={120}
                value={it.title}
                disabled={busy}
                onChange={(e) => setTitleOf(it.uid, e.target.value)}
              />
              <button
                type="button"
                disabled={busy || i === 0}
                onClick={() => moveItem(it.uid, -1)}
                className="px-2 text-neutral-300 disabled:opacity-30"
                aria-label={t("Monter", "Move up")}
              >
                ↑
              </button>
              <button
                type="button"
                disabled={busy || i === items.length - 1}
                onClick={() => moveItem(it.uid, 1)}
                className="px-2 text-neutral-300 disabled:opacity-30"
                aria-label={t("Descendre", "Move down")}
              >
                ↓
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => removeItem(it.uid)}
                className="px-2 text-red-400 disabled:opacity-30"
                aria-label={t("Retirer", "Remove")}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}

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
            "Je confirme détenir tous les droits sur ces titres (musique, paroles, enregistrement).",
            "I confirm I hold all the rights to these tracks (music, lyrics, recording)."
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
            : t("Publier l'album", "Publish album")}
      </button>
    </div>
  );
}
