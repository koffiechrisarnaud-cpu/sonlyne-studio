import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";
import { t } from "./lang";
import { techDetail } from "./uploadTools";

type Row = {
  id: string;
  title: string;
  kind: "music" | "podcast" | "audiobook";
  series_title: string | null;
  episode_no: number | null;
  status: "published" | "hidden";
  premiere: boolean;
  cover_path: string | null;
  created_at: string;
};

type Release = {
  key: string;
  isGroup: boolean;
  kind: Row["kind"];
  name: string;
  tracks: Row[];
  cover: string | null;
  date: string;
};

function coverUrl(path: string | null): string | null {
  if (!path) return null;
  return supabase.storage.from("covers").getPublicUrl(path).data.publicUrl;
}

function build(rows: Row[]): Release[] {
  const map = new Map<string, Release>();
  for (const r of rows) {
    const group = r.series_title && r.series_title.trim() !== "";
    const key = group
      ? `g:${r.kind}:${r.series_title!.trim().toLowerCase()}`
      : `s:${r.id}`;
    let rel = map.get(key);
    if (!rel) {
      rel = {
        key,
        isGroup: !!group,
        kind: r.kind,
        name: group ? r.series_title!.trim() : r.title,
        tracks: [],
        cover: coverUrl(r.cover_path),
        date: r.created_at,
      };
      map.set(key, rel);
    }
    rel.tracks.push(r);
    if (r.created_at > rel.date) rel.date = r.created_at;
  }
  const list = Array.from(map.values());
  for (const rel of list) {
    rel.tracks.sort((a, b) => (a.episode_no ?? 0) - (b.episode_no ?? 0));
  }
  list.sort((a, b) => (a.date < b.date ? 1 : -1));
  return list;
}

function label(rel: Release): string {
  if (!rel.isGroup) return t("Single", "Single");
  if (rel.kind === "music") return t("Album", "Album");
  if (rel.kind === "podcast") return t("Podcast", "Podcast");
  return t("Livre audio", "Audiobook");
}

export default function MyContent() {
  const [uid, setUid] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) return;
    setUid(u.user.id);
    const { data, error: e } = await supabase
      .from("tracks")
      .select(
        "id, title, kind, series_title, episode_no, status, premiere, cover_path, created_at"
      )
      .eq("artist_id", u.user.id)
      .order("created_at", { ascending: false })
      .limit(500);
    if (e) {
      setError(techDetail(e));
      setRows([]);
      return;
    }
    setRows((data ?? []) as Row[]);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function setStatus(ids: string[], status: "published" | "hidden") {
    if (!uid || ids.length === 0) return;
    setBusy(true);
    setError("");
    setMsg("");
    const { data, error: e } = await supabase
      .from("tracks")
      .update({ status })
      .in("id", ids)
      .eq("artist_id", uid)
      .select("id");
    if (e || !data || data.length !== ids.length) {
      setError(
        t(
          "Modification impossible.",
          "Could not update."
        ) + (e ? `\n[${techDetail(e)}]` : "")
      );
    } else {
      setMsg(
        status === "published"
          ? t("Publié ✓", "Published ✓")
          : t("Masqué ✓", "Hidden ✓")
      );
    }
    await load();
    setBusy(false);
  }

  async function remove(ids: string[]) {
    if (ids.length === 0) return;
    setBusy(true);
    setError("");
    setMsg("");
    setConfirm(null);
    let deleted = 0;
    let failed = 0;
    try {
      for (let i = 0; i < ids.length; i += 50) {
        const part = ids.slice(i, i + 50);
        const { data, error: e } = await supabase.functions.invoke("r2-sign", {
          body: { action: "delete", trackIds: part },
        });
        if (e) throw e;
        deleted += Number(data?.deleted ?? 0);
        failed += Number(data?.failed ?? 0);
      }
      if (failed > 0) {
        setError(
          t(
            `${failed} fichier(s) n'ont pas pu être effacés : ils restent dans la liste, réessaie.`,
            `${failed} file(s) could not be deleted: they stay in the list, try again.`
          )
        );
      }
      if (deleted > 0) setMsg(t("Supprimé ✓", "Deleted ✓"));
    } catch (err) {
      setError(
        t("Suppression impossible.", "Could not delete.") +
          `\n[${techDetail(err)}]`
      );
    }
    await load();
    setBusy(false);
  }

  if (rows === null) {
    return (
      <div className="flex min-h-full items-center justify-center text-neutral-500">
        …
      </div>
    );
  }

  const releases = build(rows);

  return (
    <div className="mx-auto max-w-md space-y-4 p-6 pb-28">
      <h1 className="text-2xl font-bold">{t("Mes contenus", "My content")}</h1>

      {msg && <p className="text-sm text-green-400">{msg}</p>}
      {error && <p className="whitespace-pre-line text-sm text-red-400">{error}</p>}

      {releases.length === 0 && (
        <p className="text-neutral-400">
          {t(
            "Rien pour l'instant. Envoie ton premier titre depuis l'onglet Envoyer.",
            "Nothing yet. Upload your first track from the Upload tab."
          )}
        </p>
      )}

      {releases.map((rel) => {
        const free = rel.tracks.filter((x) => !x.premiere);
        const premieres = rel.tracks.length - free.length;
        const anyHidden = free.some((x) => x.status === "hidden");
        const allHidden = free.length > 0 && free.every((x) => x.status === "hidden");
        const ids = rel.tracks.map((x) => x.id);
        const isOpen = open === rel.key;

        return (
          <div key={rel.key} className="rounded-2xl bg-[#121212] p-3">
            <div className="flex items-center gap-3">
              <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-neutral-800">
                {rel.cover && (
                  <img src={rel.cover} alt="" className="h-full w-full object-cover" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold">{rel.name}</div>
                <div className="text-xs text-neutral-400">
                  {label(rel)}
                  {rel.isGroup ? ` · ${rel.tracks.length} ${t("pistes", "tracks")}` : ""}
                  {" · "}
                  {premieres > 0 && free.length === 0
                    ? t("Première en attente", "Premiere pending")
                    : allHidden
                      ? t("Masqué", "Hidden")
                      : anyHidden
                        ? t("Partiellement masqué", "Partly hidden")
                        : t("Publié", "Published")}
                </div>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              {rel.isGroup && (
                <button
                  className="rounded-lg border border-neutral-700 px-3 py-2 text-sm"
                  onClick={() => setOpen(isOpen ? null : rel.key)}
                >
                  {isOpen ? t("Replier", "Collapse") : t("Pistes", "Tracks")}
                </button>
              )}
              {free.length > 0 && (
                <button
                  disabled={busy}
                  className="rounded-lg border border-neutral-700 px-3 py-2 text-sm disabled:opacity-50"
                  onClick={() =>
                    setStatus(
                      free.map((x) => x.id),
                      anyHidden ? "published" : "hidden"
                    )
                  }
                >
                  {anyHidden ? t("Publier", "Publish") : t("Masquer", "Hide")}
                </button>
              )}
              {confirm === rel.key ? (
                <>
                  <button
                    disabled={busy}
                    className="rounded-lg bg-red-500 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                    onClick={() => remove(ids)}
                  >
                    {t("Oui, supprimer", "Yes, delete")}
                  </button>
                  <button
                    className="rounded-lg border border-neutral-700 px-3 py-2 text-sm"
                    onClick={() => setConfirm(null)}
                  >
                    {t("Non", "No")}
                  </button>
                </>
              ) : (
                <button
                  disabled={busy}
                  className="rounded-lg border border-red-500/60 px-3 py-2 text-sm text-red-400 disabled:opacity-50"
                  onClick={() => setConfirm(rel.key)}
                >
                  {t("Supprimer", "Delete")}
                </button>
              )}
            </div>
            {confirm === rel.key && (
              <p className="mt-2 text-xs text-neutral-400">
                {t(
                  "Suppression définitive : les fichiers audio et la pochette sont effacés.",
                  "Permanent: audio files and cover are erased."
                )}
              </p>
            )}

            {isOpen && (
              <div className="mt-3 space-y-1 border-t border-neutral-800 pt-3">
                {rel.tracks.map((tr, i) => (
                  <div key={tr.id} className="flex items-center gap-2 text-sm">
                    <span className="w-6 text-center text-neutral-500">
                      {tr.episode_no ?? i + 1}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{tr.title}</span>
                    <span className="text-xs text-neutral-500">
                      {tr.premiere
                        ? t("Première", "Premiere")
                        : tr.status === "hidden"
                          ? t("Masqué", "Hidden")
                          : ""}
                    </span>
                    {confirm === tr.id ? (
                      <>
                        <button
                          disabled={busy}
                          className="rounded-lg bg-red-500 px-2 py-1 text-xs font-semibold text-white disabled:opacity-50"
                          onClick={() => remove([tr.id])}
                        >
                          {t("Oui", "Yes")}
                        </button>
                        <button
                          className="rounded-lg border border-neutral-700 px-2 py-1 text-xs"
                          onClick={() => setConfirm(null)}
                        >
                          {t("Non", "No")}
                        </button>
                      </>
                    ) : (
                      <button
                        disabled={busy}
                        className="px-2 text-red-400 disabled:opacity-50"
                        aria-label={t("Supprimer la piste", "Delete track")}
                        onClick={() => setConfirm(tr.id)}
                      >
                        ✕
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
