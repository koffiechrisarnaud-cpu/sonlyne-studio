import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";
import { t } from "./lang";
import { field, techDetail } from "./uploadTools";

type Tr = {
  id: string;
  title: string;
  series_title: string | null;
  episode_no: number | null;
  premiere: boolean;
};
type Order = "order" | "shuffle";
type Repeat = "off" | "one" | "all";

const MAX = 100;
const SHOWN = 30;

function errText(err: unknown): string {
  const text = String((err as { message?: string })?.message ?? "");
  if (text.includes("event_not_found")) {
    return t(
      "Ce live n'est plus disponible (terminé ou annulé).",
      "This live is no longer available (ended or cancelled)."
    );
  }
  if (text.includes("too_many_tracks")) {
    return t("Maximum 100 titres dans la file.", "Maximum 100 tracks in the queue.");
  }
  if (text.includes("track_not_found")) {
    return t(
      "Un titre n'est plus disponible. Recharge et réessaie.",
      "A track is no longer available. Reload and try again."
    );
  }
  if (text.includes("forbidden")) {
    return t(
      "Action réservée aux artistes vérifiés.",
      "Action reserved for verified artists."
    );
  }
  const detail = techDetail(err);
  return t("Action impossible.", "Action failed.") + (detail ? `\n[${detail}]` : "");
}

export default function SetlistEditor(props: {
  eventId: string;
  onClose: () => void;
}) {
  const { eventId, onClose } = props;
  const [ready, setReady] = useState(false);
  const [all, setAll] = useState<Tr[]>([]);
  const [list, setList] = useState<Tr[]>([]);
  const [order, setOrder] = useState<Order>("order");
  const [repeat, setRepeat] = useState<Repeat>("off");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) return;
    const { data: tr, error: e1 } = await supabase
      .from("tracks")
      .select("id, title, series_title, episode_no, premiere")
      .eq("artist_id", u.user.id)
      .eq("kind", "music")
      .or("status.eq.published,premiere.eq.true")
      .order("created_at", { ascending: false })
      .limit(500);
    if (e1) {
      setError(errText(e1));
      setReady(true);
      return;
    }
    const tracks = (tr ?? []) as Tr[];
    setAll(tracks);

    const { data: sl } = await supabase
      .from("live_event_tracks")
      .select("track_id, position")
      .eq("event_id", eventId)
      .order("position", { ascending: true });
    const byId = new Map(tracks.map((x) => [x.id, x]));
    const ordered: Tr[] = [];
    for (const r of sl ?? []) {
      const x = byId.get((r as { track_id: string }).track_id);
      if (x) ordered.push(x);
    }
    setList(ordered);

    const { data: pl } = await supabase
      .from("live_event_play")
      .select("play_order, play_repeat")
      .eq("event_id", eventId)
      .maybeSingle();
    if (pl) {
      setOrder(pl.play_order === "shuffle" ? "shuffle" : "order");
      setRepeat(
        pl.play_repeat === "one" ? "one" : pl.play_repeat === "all" ? "all" : "off"
      );
    }
    setReady(true);
  }, [eventId]);

  useEffect(() => {
    load();
  }, [load]);

  const inList = new Set(list.map((x) => x.id));
  const needle = q.trim().toLowerCase();
  const candidates = all.filter(
    (x) =>
      !inList.has(x.id) &&
      (needle === "" ||
        x.title.toLowerCase().includes(needle) ||
        (x.series_title ?? "").toLowerCase().includes(needle))
  );

  function add(items: Tr[]) {
    setMsg("");
    setList((prev) => {
      const room = MAX - prev.length;
      return [...prev, ...items.slice(0, Math.max(room, 0))];
    });
  }

  function addAll() {
    const sorted = candidates.slice().sort((a, b) => {
      const sa = a.series_title ?? "";
      const sb = b.series_title ?? "";
      if (sa !== sb) return sa.localeCompare(sb);
      return (a.episode_no ?? 9999) - (b.episode_no ?? 9999);
    });
    add(sorted);
  }

  function move(i: number, dir: -1 | 1) {
    setMsg("");
    setList((prev) => {
      const j = i + dir;
      if (j < 0 || j >= prev.length) return prev;
      const copy = prev.slice();
      [copy[i], copy[j]] = [copy[j], copy[i]];
      return copy;
    });
  }

  function removeAt(i: number) {
    setMsg("");
    setList((prev) => prev.filter((_, k) => k !== i));
  }

  async function save() {
    setBusy(true);
    setError("");
    setMsg("");
    const { error: e1 } = await supabase.rpc("live_event_set_setlist", {
      p_event: eventId,
      p_ids: list.map((x) => x.id),
    });
    if (e1) {
      setError(errText(e1));
      setBusy(false);
      return;
    }
    const { error: e2 } = await supabase.rpc("live_event_set_mode", {
      p_event: eventId,
      p_order: order,
      p_repeat: repeat,
    });
    if (e2) {
      setError(errText(e2));
      setBusy(false);
      return;
    }
    setMsg(t("Programme enregistré ✓", "Program saved ✓"));
    setBusy(false);
  }

  const seg = (active: boolean) =>
    "flex-1 rounded-lg py-2 text-xs font-semibold " +
    (active ? "bg-white text-black" : "text-neutral-300");

  if (!ready) {
    return <div className="mt-3 text-center text-neutral-500">…</div>;
  }

  const hint =
    order === "shuffle"
      ? repeat === "all"
        ? t(
            "Les titres passent dans un ordre aléatoire, en boucle.",
            "Tracks play in random order, in a loop."
          )
        : repeat === "one"
          ? t(
              "Chaque titre se répète jusqu'à ce que tu passes au suivant.",
              "Each track repeats until you skip to the next."
            )
          : t(
              "Chaque titre passe une fois, dans un ordre aléatoire, puis la lecture s'arrête.",
              "Each track plays once in random order, then playback stops."
            )
      : repeat === "all"
        ? t(
            "Les titres passent dans l'ordre de la liste, en boucle.",
            "Tracks play in list order, in a loop."
          )
        : repeat === "one"
          ? t(
              "Chaque titre se répète jusqu'à ce que tu passes au suivant.",
              "Each track repeats until you skip to the next."
            )
          : t(
              "Les titres passent une fois dans l'ordre de la liste, puis la lecture s'arrête.",
              "Tracks play once in list order, then playback stops."
            );

  return (
    <div className="mt-3 space-y-4 rounded-2xl border border-neutral-800 p-3">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">{t("Programme musical", "Music program")}</h3>
        <button
          className="rounded-lg border border-neutral-700 px-3 py-1 text-sm"
          onClick={onClose}
        >
          {t("Fermer", "Close")}
        </button>
      </div>

      <div className="space-y-2">
        <div className="text-xs text-neutral-400">{t("Ordre", "Order")}</div>
        <div className="flex gap-1 rounded-xl bg-black p-1">
          <button className={seg(order === "order")} onClick={() => setOrder("order")}>
            {t("Dans l'ordre", "In order")}
          </button>
          <button className={seg(order === "shuffle")} onClick={() => setOrder("shuffle")}>
            {t("Aléatoire", "Shuffle")}
          </button>
        </div>
        <div className="text-xs text-neutral-400">{t("Répétition", "Repeat")}</div>
        <div className="flex gap-1 rounded-xl bg-black p-1">
          <button className={seg(repeat === "off")} onClick={() => setRepeat("off")}>
            {t("Non", "Off")}
          </button>
          <button className={seg(repeat === "one")} onClick={() => setRepeat("one")}>
            {t("Un titre", "One track")}
          </button>
          <button className={seg(repeat === "all")} onClick={() => setRepeat("all")}>
            {t("Toute la file", "Whole queue")}
          </button>
        </div>
        <p className="text-xs text-neutral-500">{hint}</p>
      </div>

      <div className="space-y-2">
        <div className="text-xs text-neutral-400">
          {t("Ma file", "My queue")} ({list.length}/{MAX})
        </div>
        {list.length === 0 && (
          <p className="text-sm text-neutral-500">
            {t(
              "Aucun titre. Ajoute-en ci-dessous.",
              "No tracks yet. Add some below."
            )}
          </p>
        )}
        {list.map((x, i) => (
          <div
            key={x.id}
            className="flex items-center gap-2 rounded-xl bg-black p-2 text-sm"
          >
            <span className="w-6 text-center text-neutral-500">{i + 1}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate">{x.title}</span>
              <span className="block truncate text-xs text-neutral-500">
                {x.series_title ?? t("Single", "Single")}
                {x.premiere ? ` · ${t("Première", "Premiere")}` : ""}
              </span>
            </span>
            <button
              disabled={busy || i === 0}
              className="px-2 text-neutral-300 disabled:opacity-30"
              aria-label={t("Monter", "Move up")}
              onClick={() => move(i, -1)}
            >
              ↑
            </button>
            <button
              disabled={busy || i === list.length - 1}
              className="px-2 text-neutral-300 disabled:opacity-30"
              aria-label={t("Descendre", "Move down")}
              onClick={() => move(i, 1)}
            >
              ↓
            </button>
            <button
              disabled={busy}
              className="px-2 text-red-400 disabled:opacity-30"
              aria-label={t("Retirer", "Remove")}
              onClick={() => removeAt(i)}
            >
              ✕
            </button>
          </div>
        ))}
      </div>

      <div className="space-y-2">
        <div className="text-xs text-neutral-400">{t("Ajouter des titres", "Add tracks")}</div>
        <input
          className={field}
          placeholder={t("Rechercher un titre ou un album", "Search a track or album")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {candidates.length > 0 && (
          <button
            disabled={busy || list.length >= MAX}
            className="rounded-lg border border-neutral-700 px-3 py-2 text-sm disabled:opacity-50"
            onClick={addAll}
          >
            {t(`Tout ajouter (${candidates.length})`, `Add all (${candidates.length})`)}
          </button>
        )}
        {candidates.slice(0, SHOWN).map((x) => (
          <div
            key={x.id}
            className="flex items-center gap-2 rounded-xl bg-black p-2 text-sm"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate">{x.title}</span>
              <span className="block truncate text-xs text-neutral-500">
                {x.series_title ?? t("Single", "Single")}
                {x.premiere ? ` · ${t("Première", "Premiere")}` : ""}
              </span>
            </span>
            <button
              disabled={busy || list.length >= MAX}
              className="rounded-lg border border-neutral-700 px-3 py-1 text-sm disabled:opacity-50"
              onClick={() => add([x])}
            >
              +
            </button>
          </div>
        ))}
        {candidates.length > SHOWN && (
          <p className="text-xs text-neutral-500">
            {t(
              `${candidates.length - SHOWN} autres titres : affine la recherche.`,
              `${candidates.length - SHOWN} more tracks: refine the search.`
            )}
          </p>
        )}
        {candidates.length === 0 && all.length > 0 && (
          <p className="text-xs text-neutral-500">
            {t("Aucun autre titre à ajouter.", "No more tracks to add.")}
          </p>
        )}
        {all.length === 0 && (
          <p className="text-xs text-neutral-500">
            {t(
              "Tu n'as encore aucun titre publié ni première.",
              "You have no published track or premiere yet."
            )}
          </p>
        )}
      </div>

      {msg && <p className="text-sm text-green-400">{msg}</p>}
      {error && <p className="whitespace-pre-line text-sm text-red-400">{error}</p>}

      <button
        disabled={busy}
        className="w-full rounded-xl bg-white py-3 font-semibold text-black disabled:opacity-50"
        onClick={save}
      >
        {busy ? "…" : t("Enregistrer le programme", "Save program")}
      </button>
    </div>
  );
}
