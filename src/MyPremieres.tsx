import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "./supabase";
import { fr, t } from "./lang";
import { field, techDetail } from "./uploadTools";

type Row = {
  id: string;
  title: string;
  series_title: string | null;
  episode_no: number | null;
  cover_path: string | null;
  created_at: string;
  premiere_event_id: string | null;
};

type Ev = {
  id: string;
  title: string;
  kind: "lyne" | "set";
  starts_at: string;
  status: "scheduled" | "live" | "ended" | "cancelled";
};

type Release = {
  key: string;
  isGroup: boolean;
  name: string;
  tracks: Row[];
  cover: string | null;
  date: string;
  eventId: string | null;
};

const fmt = (iso: string) =>
  new Date(iso).toLocaleString(fr ? "fr-FR" : "en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

const kindName = (k: Ev["kind"]) => (k === "lyne" ? "Lyne" : "Set");

function statusName(s: Ev["status"]): string {
  if (s === "scheduled") return t("programmée", "scheduled");
  if (s === "live") return t("en cours", "live now");
  if (s === "ended") return t("terminée", "ended");
  return t("annulée", "cancelled");
}

function coverUrl(path: string | null): string | null {
  if (!path) return null;
  return supabase.storage.from("covers").getPublicUrl(path).data.publicUrl;
}

function build(rows: Row[]): Release[] {
  const map = new Map<string, Release>();
  for (const r of rows) {
    const group = r.series_title && r.series_title.trim() !== "";
    const key = group ? `g:${r.series_title!.trim().toLowerCase()}` : `s:${r.id}`;
    let rel = map.get(key);
    if (!rel) {
      rel = {
        key,
        isGroup: !!group,
        name: group ? r.series_title!.trim() : r.title,
        tracks: [],
        cover: coverUrl(r.cover_path),
        date: r.created_at,
        eventId: r.premiere_event_id,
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

export default function MyPremieres() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [events, setEvents] = useState<Ev[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [picking, setPicking] = useState<string | null>(null);
  const [pick, setPick] = useState("");
  const [confirmPublish, setConfirmPublish] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const load = useCallback(async () => {
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) return;
    const { data, error: e } = await supabase
      .from("tracks")
      .select(
        "id, title, series_title, episode_no, cover_path, created_at, premiere_event_id"
      )
      .eq("artist_id", u.user.id)
      .eq("premiere", true)
      .eq("status", "hidden")
      .order("created_at", { ascending: false })
      .limit(100);
    if (e) {
      setError(techDetail(e));
      setRows([]);
      return;
    }
    setRows((data ?? []) as Row[]);

    const { data: ev } = await supabase
      .from("live_events")
      .select("id, title, kind, starts_at, status")
      .eq("host_id", u.user.id)
      .order("starts_at", { ascending: false })
      .limit(60);
    setEvents((ev ?? []) as Ev[]);
  }, []);

  useEffect(() => {
    load();
    return () => {
      audioRef.current?.pause();
    };
  }, [load]);

  async function preview(trackId: string) {
    setError("");
    if (playing === trackId) {
      audioRef.current?.pause();
      setPlaying(null);
      return;
    }
    const { data, error: e } = await supabase.functions.invoke("r2-sign", {
      body: { action: "read", trackId },
    });
    if (e || !data?.url) {
      setError(
        t("Pré-écoute impossible.", "Could not preview.") +
          (e ? `\n[${techDetail(e)}]` : "")
      );
      return;
    }
    if (!audioRef.current) audioRef.current = new Audio();
    const a = audioRef.current;
    a.pause();
    a.src = data.url as string;
    a.onended = () => setPlaying(null);
    try {
      await a.play();
      setPlaying(trackId);
    } catch {
      setPlaying(null);
      setError(t("Lecture impossible.", "Playback failed."));
    }
  }

  async function attach(rel: Release, eventId: string | null) {
    setBusy(true);
    setError("");
    setMsg("");
    try {
      for (const tr of rel.tracks) {
        const { error: e } = await supabase.rpc("premiere_attach", {
          p_track: tr.id,
          p_event: eventId,
        });
        if (e) throw e;
      }
      setMsg(
        eventId
          ? t("Lyne réservée ✓", "Lyne reserved ✓")
          : t("Réservation retirée ✓", "Reservation removed ✓")
      );
      setPicking(null);
      setPick("");
    } catch (err) {
      const text = String((err as { message?: string })?.message ?? "");
      setError(
        text.includes("not_a_lyne")
          ? t(
              "Les premières se réservent sur une Lyne. Un Set est fait pour les rencontres et les shows.",
              "Premieres are reserved on a Lyne. A Set is for shows and meetups."
            )
          : text.includes("event_not_found")
            ? t(
                "Cette Lyne n'est plus disponible (lancée ou annulée).",
                "This Lyne is no longer available (started or cancelled)."
              )
            : t("Action impossible.", "Action failed.") + `\n[${techDetail(err)}]`
      );
    }
    await load();
    setBusy(false);
  }

  async function publish(rel: Release) {
    setBusy(true);
    setError("");
    setMsg("");
    setConfirmPublish(null);
    const { error: e } = await supabase.rpc("publish_premieres", {
      p_ids: rel.tracks.map((x) => x.id),
    });
    if (e) {
      setError(t("Publication impossible.", "Could not publish.") + `\n[${techDetail(e)}]`);
    } else {
      setMsg(
        t(
          "Publié ✓ Tes abonnés sont prévenus.",
          "Published ✓ Your followers are notified."
        )
      );
    }
    await load();
    setBusy(false);
  }

  async function remove(ids: string[]) {
    setBusy(true);
    setError("");
    setMsg("");
    setConfirmDelete(null);
    try {
      const { data, error: e } = await supabase.functions.invoke("r2-sign", {
        body: { action: "delete", trackIds: ids },
      });
      if (e) throw e;
      if (Number(data?.failed ?? 0) > 0) {
        setError(
          t(
            "Certains fichiers n'ont pas pu être effacés : réessaie.",
            "Some files could not be deleted: try again."
          )
        );
      }
      if (Number(data?.deleted ?? 0) > 0) setMsg(t("Supprimé ✓", "Deleted ✓"));
    } catch (err) {
      setError(t("Suppression impossible.", "Could not delete.") + `\n[${techDetail(err)}]`);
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
  const evById = new Map(events.map((x) => [x.id, x]));
  const choices = events
    .filter((x) => x.status === "scheduled" && x.kind === "lyne")
    .sort((a, b) => (a.starts_at < b.starts_at ? -1 : 1));

  return (
    <div className="space-y-4">
      {msg && <p className="text-sm text-green-400">{msg}</p>}
      {error && <p className="whitespace-pre-line text-sm text-red-400">{error}</p>}

      {releases.length === 0 && (
        <p className="text-neutral-400">
          {t(
            "Aucune première en attente. Envoie un titre ou un album avec l'option « première » pour en créer une.",
            "No pending premiere. Upload a track or album with the “premiere” option to create one."
          )}
        </p>
      )}

      {releases.map((rel) => {
        const ev = rel.eventId ? evById.get(rel.eventId) : undefined;
        const isOpen = open === rel.key;
        const ids = rel.tracks.map((x) => x.id);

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
                  {rel.isGroup
                    ? `${t("Album", "Album")} · ${rel.tracks.length} ${t("pistes", "tracks")}`
                    : t("Single", "Single")}
                </div>
              </div>
            </div>

            <div className="mt-2 text-xs">
              {ev ? (
                <span className={ev.status === "cancelled" ? "text-amber-400" : "text-neutral-300"}>
                  🎉 {kindName(ev.kind)} « {ev.title} » · {fmt(ev.starts_at)} ·{" "}
                  {statusName(ev.status)}
                  {ev.status === "cancelled"
                    ? ` — ${t("choisis une autre Lyne", "pick another Lyne")}`
                    : ev.status === "ended"
                      ? ` — ${t("pas encore publiée", "not published yet")}`
                      : ev.kind === "set"
                        ? ` — ${t("un Set ne reçoit pas de première : choisis une Lyne", "a Set can't hold a premiere: pick a Lyne")}`
                        : ""}
                </span>
              ) : (
                <span className="text-neutral-400">
                  {t(
                    "Aucune Lyne réservée : utilisable dans n'importe lequel de tes lives.",
                    "No Lyne reserved: usable in any of your lives."
                  )}
                </span>
              )}
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                className="rounded-lg border border-neutral-700 px-3 py-2 text-sm"
                onClick={() => setOpen(isOpen ? null : rel.key)}
              >
                {isOpen ? t("Replier", "Collapse") : t("Écouter", "Preview")}
              </button>
              <button
                disabled={busy}
                className="rounded-lg border border-neutral-700 px-3 py-2 text-sm disabled:opacity-50"
                onClick={() => {
                  setPicking(picking === rel.key ? null : rel.key);
                  setPick(ev && ev.kind === "lyne" ? ev.id : "");
                }}
              >
                {rel.eventId ? t("Changer la Lyne", "Change Lyne") : t("Réserver une Lyne", "Reserve a Lyne")}
              </button>
              {confirmPublish === rel.key ? (
                <>
                  <button
                    disabled={busy}
                    className="rounded-lg bg-white px-3 py-2 text-sm font-semibold text-black disabled:opacity-50"
                    onClick={() => publish(rel)}
                  >
                    {t("Oui, publier", "Yes, publish")}
                  </button>
                  <button
                    className="rounded-lg border border-neutral-700 px-3 py-2 text-sm"
                    onClick={() => setConfirmPublish(null)}
                  >
                    {t("Non", "No")}
                  </button>
                </>
              ) : (
                <button
                  disabled={busy}
                  className="rounded-lg bg-white px-3 py-2 text-sm font-semibold text-black disabled:opacity-50"
                  onClick={() => setConfirmPublish(rel.key)}
                >
                  {t("Publier maintenant", "Publish now")}
                </button>
              )}
              {confirmDelete === rel.key ? (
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
                    onClick={() => setConfirmDelete(null)}
                  >
                    {t("Non", "No")}
                  </button>
                </>
              ) : (
                <button
                  disabled={busy}
                  className="rounded-lg border border-red-500/60 px-3 py-2 text-sm text-red-400 disabled:opacity-50"
                  onClick={() => setConfirmDelete(rel.key)}
                >
                  {t("Supprimer", "Delete")}
                </button>
              )}
            </div>

            {confirmPublish === rel.key && (
              <p className="mt-2 text-xs text-neutral-400">
                {t(
                  "Le contenu devient public et tes abonnés sont prévenus.",
                  "The content becomes public and your followers are notified."
                )}
              </p>
            )}
            {confirmDelete === rel.key && (
              <p className="mt-2 text-xs text-neutral-400">
                {t(
                  "Suppression définitive : fichiers audio et pochette effacés.",
                  "Permanent: audio files and cover are erased."
                )}
              </p>
            )}

            {picking === rel.key && (
              <div className="mt-3 space-y-2 border-t border-neutral-800 pt-3">
                <select
                  className={field}
                  value={pick}
                  disabled={busy}
                  onChange={(e) => setPick(e.target.value)}
                >
                  <option value="">{t("Aucune Lyne", "No Lyne")}</option>
                  {choices.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title} · {fmt(c.starts_at)}
                    </option>
                  ))}
                </select>
                {choices.length === 0 && (
                  <p className="text-xs text-neutral-400">
                    {t(
                      "Aucune Lyne programmée. Programme-en une dans l'onglet Lives (choisis le type Lyne).",
                      "No scheduled Lyne. Schedule one in the Lives tab (pick the Lyne type)."
                    )}
                  </p>
                )}
                <button
                  disabled={busy}
                  className="w-full rounded-xl bg-white py-2 text-sm font-semibold text-black disabled:opacity-50"
                  onClick={() => attach(rel, pick || null)}
                >
                  {pick
                    ? t("Réserver cette Lyne", "Reserve this Lyne")
                    : t("Retirer la réservation", "Remove reservation")}
                </button>
              </div>
            )}

            {isOpen && (
              <div className="mt-3 space-y-1 border-t border-neutral-800 pt-3">
                {rel.tracks.map((tr, i) => (
                  <div key={tr.id} className="flex items-center gap-2 text-sm">
                    <span className="w-6 text-center text-neutral-500">
                      {tr.episode_no ?? i + 1}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{tr.title}</span>
                    <button
                      className="rounded-lg border border-neutral-700 px-2 py-1 text-xs"
                      onClick={() => preview(tr.id)}
                    >
                      {playing === tr.id ? "⏸" : "▶"}
                    </button>
                    {rel.isGroup &&
                      (confirmDelete === tr.id ? (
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
                            onClick={() => setConfirmDelete(null)}
                          >
                            {t("Non", "No")}
                          </button>
                        </>
                      ) : (
                        <button
                          disabled={busy}
                          className="px-2 text-red-400 disabled:opacity-50"
                          aria-label={t("Supprimer la piste", "Delete track")}
                          onClick={() => setConfirmDelete(tr.id)}
                        >
                          ✕
                        </button>
                      ))}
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
