import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";
import { fr, t } from "./lang";
import { field, techDetail } from "./uploadTools";
import SetlistEditor from "./SetlistEditor";

type Kind = "lyne" | "set";
type Status = "scheduled" | "live" | "ended" | "cancelled";
type Ev = {
  id: string;
  title: string;
  kind: Kind;
  starts_at: string;
  status: Status;
};

const pad = (n: number) => String(n).padStart(2, "0");
const toLocal = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;

const fmt = (iso: string) =>
  new Date(iso).toLocaleString(fr ? "fr-FR" : "en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

const kindName = (k: Kind) => (k === "lyne" ? "Lyne" : "Set");

function errorText(err: unknown): string {
  const text = String((err as { message?: string })?.message ?? "");
  if (text.includes("too_many_events")) {
    return t(
      "Maximum 5 lives à venir. Annule-en un d'abord.",
      "Maximum 5 upcoming lives. Cancel one first."
    );
  }
  if (text.includes("event_not_found")) {
    return t(
      "Ce live n'est plus disponible (déjà lancé ou annulé).",
      "This live is no longer available (already started or cancelled)."
    );
  }
  if (text.includes("forbidden")) {
    return t(
      "Action réservée aux artistes vérifiés.",
      "Action reserved for verified artists."
    );
  }
  const detail = techDetail(err);
  return (
    t("Action impossible.", "Action failed.") + (detail ? `\n[${detail}]` : "")
  );
}

export default function MyLives({ verified }: { verified: boolean }) {
  const [events, setEvents] = useState<Ev[] | null>(null);
  const [premieres, setPremieres] = useState<Record<string, number>>({});
  const [setlists, setSetlists] = useState<Record<string, number>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<Kind>("lyne");
  const [when, setWhen] = useState("");
  const [minDate] = useState(() => toLocal(new Date(Date.now() + 6 * 60000)));
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) return;
    const { data, error: e } = await supabase
      .from("live_events")
      .select("id, title, kind, starts_at, status")
      .eq("host_id", u.user.id)
      .order("starts_at", { ascending: false })
      .limit(60);
    if (e) {
      setError(errorText(e));
      setEvents([]);
      return;
    }
    setEvents((data ?? []) as Ev[]);

    const { data: pr } = await supabase
      .from("tracks")
      .select("premiere_event_id")
      .eq("artist_id", u.user.id)
      .not("premiere_event_id", "is", null);
    const counts: Record<string, number> = {};
    for (const r of pr ?? []) {
      const id = (r as { premiere_event_id: string }).premiere_event_id;
      counts[id] = (counts[id] ?? 0) + 1;
    }
    setPremieres(counts);

    const { data: sl } = await supabase
      .from("live_event_tracks")
      .select("event_id");
    const sc: Record<string, number> = {};
    for (const r of sl ?? []) {
      const id = (r as { event_id: string }).event_id;
      sc[id] = (sc[id] ?? 0) + 1;
    }
    setSetlists(sc);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function create() {
    setError("");
    setMsg("");
    if (!title.trim()) return setError(t("Donne un titre au live.", "Give the live a title."));
    const start = new Date(when);
    if (!when || isNaN(start.getTime()) || start.getTime() <= Date.now() + 5 * 60000) {
      return setError(
        t(
          "Choisis une date au moins 5 minutes dans le futur.",
          "Pick a date at least 5 minutes in the future."
        )
      );
    }
    setBusy(true);
    const { error: e } = await supabase.from("live_events").insert({
      title: title.trim(),
      kind,
      starts_at: start.toISOString(),
    });
    if (e) {
      setError(errorText(e));
    } else {
      setMsg(
        t(
          `${kindName(kind)} programmé ✓ Tes abonnés sont prévenus.`,
          `${kindName(kind)} scheduled ✓ Your followers are notified.`
        )
      );
      setTitle("");
      setWhen("");
    }
    await load();
    setBusy(false);
  }

  async function cancel(id: string) {
    setError("");
    setMsg("");
    setConfirm(null);
    setBusy(true);
    const { data, error: e } = await supabase
      .from("live_events")
      .update({ status: "cancelled" })
      .eq("id", id)
      .eq("status", "scheduled")
      .select("id");
    if (e || !data || data.length === 0) {
      setError(errorText(e ?? new Error("event_not_found")));
    } else {
      setMsg(t("Live annulé ✓", "Live cancelled ✓"));
    }
    await load();
    setBusy(false);
  }

  async function start(id: string) {
    setError("");
    setMsg("");
    setBusy(true);
    const { error: e } = await supabase.rpc("live_event_start", { p_event: id });
    if (e) {
      setError(errorText(e));
    } else {
      setMsg(
        t(
          "Salle créée ✓ Tes abonnés sont prévenus. Ouvre l'app Sonlyne, onglet Live, pour rejoindre ta salle.",
          "Room created ✓ Your followers are notified. Open the Sonlyne app, Live tab, to join your room."
        )
      );
    }
    await load();
    setBusy(false);
  }

  if (events === null) {
    return (
      <div className="flex min-h-full items-center justify-center text-neutral-500">
        …
      </div>
    );
  }

  const live = events.filter((x) => x.status === "live");
  const upcoming = events
    .filter((x) => x.status === "scheduled")
    .sort((a, b) => (a.starts_at < b.starts_at ? -1 : 1));
  const history = events
    .filter((x) => x.status === "ended" || x.status === "cancelled")
    .slice(0, 20);

  const badge = (k: Kind) => (
    <span
      className={
        "rounded-full border px-2 py-0.5 text-xs " +
        (k === "lyne" ? "border-white text-white" : "border-neutral-600 text-neutral-300")
      }
    >
      {kindName(k)}
    </span>
  );

  const premiereLine = (id: string) =>
    premieres[id] ? (
      <div className="text-xs text-neutral-400">
        {t(
          `${premieres[id]} titre(s) réservé(s) en première`,
          `${premieres[id]} track(s) reserved as premiere`
        )}
      </div>
    ) : null;

  const setlistLine = (id: string) =>
    setlists[id] ? (
      <div className="text-xs text-neutral-400">
        {t(
          `Programme musical : ${setlists[id]} titre(s)`,
          `Music program: ${setlists[id]} track(s)`
        )}
      </div>
    ) : null;

  const tabClass = (active: boolean) =>
    "flex-1 rounded-lg py-2 text-sm font-semibold " +
    (active ? "bg-white text-black" : "text-neutral-300");

  return (
    <div className="mx-auto max-w-md space-y-5 p-6 pb-28">
      <h1 className="text-2xl font-bold">{t("Mes lives", "My lives")}</h1>

      {!verified && (
        <p className="rounded-xl border border-amber-500/50 p-3 text-sm text-amber-300">
          {t(
            "Programmer et lancer des lives est réservé aux artistes vérifiés ✓. Demande la vérification dans l'app Sonlyne.",
            "Scheduling and starting lives is reserved for verified artists ✓. Request verification in the Sonlyne app."
          )}
        </p>
      )}

      {msg && <p className="text-sm text-green-400">{msg}</p>}
      {error && <p className="whitespace-pre-line text-sm text-red-400">{error}</p>}

      {live.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-400">
            {t("En cours", "Live now")}
          </h2>
          {live.map((ev) => (
            <div key={ev.id} className="rounded-2xl bg-[#121212] p-4">
              <div className="flex items-center gap-2">
                {badge(ev.kind)}
                <span className="font-semibold">{ev.title}</span>
              </div>
              {premiereLine(ev.id)}
              {setlistLine(ev.id)}
              <a
                href="https://sonlyne.vercel.app"
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-block rounded-lg bg-white px-4 py-2 text-sm font-semibold text-black"
              >
                {t("Ouvrir Sonlyne pour rejoindre", "Open Sonlyne to join")}
              </a>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-3 rounded-2xl bg-[#121212] p-4">
        <h2 className="font-semibold">{t("Programmer un live", "Schedule a live")}</h2>
        <div className="flex gap-1 rounded-xl bg-black p-1">
          <button className={tabClass(kind === "lyne")} onClick={() => setKind("lyne")}>
            Lyne
          </button>
          <button className={tabClass(kind === "set")} onClick={() => setKind("set")}>
            Set
          </button>
        </div>
        <p className="text-xs text-neutral-400">
          {kind === "lyne"
            ? t(
                "Lyne : live de sortie, première écoute d'un nouveau titre ou album.",
                "Lyne: release live, first listen of a new track or album."
              )
            : t(
                "Set : show, mini-concert ou rencontre avec ta communauté (showcase, freestyle, Q&A, démos).",
                "Set: show, mini-concert or meetup with your community (showcase, freestyle, Q&A, demos)."
              )}
        </p>
        <input
          className={field}
          maxLength={80}
          placeholder={t("Titre du live", "Live title")}
          value={title}
          disabled={busy || !verified}
          onChange={(e) => setTitle(e.target.value)}
        />
        <input
          type="datetime-local"
          className={field}
          min={minDate}
          value={when}
          disabled={busy || !verified}
          onChange={(e) => setWhen(e.target.value)}
        />
        <button
          disabled={busy || !verified}
          onClick={create}
          className="w-full rounded-xl bg-white py-3 font-semibold text-black disabled:opacity-50"
        >
          {busy ? "…" : t("Programmer", "Schedule")}
        </button>
      </div>

      <div className="space-y-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-400">
          {t("À venir", "Upcoming")}
        </h2>
        {upcoming.length === 0 && (
          <p className="text-sm text-neutral-500">
            {t("Aucun live programmé.", "No scheduled live.")}
          </p>
        )}
        {upcoming.map((ev) => {
          const late = new Date(ev.starts_at).getTime() <= Date.now();
          return (
            <div key={ev.id} className="rounded-2xl bg-[#121212] p-4">
              <div className="flex items-center gap-2">
                {badge(ev.kind)}
                <span className="min-w-0 flex-1 truncate font-semibold">{ev.title}</span>
              </div>
              <div className="mt-1 text-xs text-neutral-400">
                {fmt(ev.starts_at)}
                {late ? ` · ${t("À lancer", "Ready to start")}` : ""}
              </div>
              {premiereLine(ev.id)}
              {setlistLine(ev.id)}
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  disabled={busy || !verified}
                  onClick={() => start(ev.id)}
                  className="rounded-lg bg-white px-3 py-2 text-sm font-semibold text-black disabled:opacity-50"
                >
                  {t("Lancer maintenant", "Start now")}
                </button>
                <button
                  disabled={busy || !verified}
                  onClick={() => setEditing(editing === ev.id ? null : ev.id)}
                  className="rounded-lg border border-neutral-700 px-3 py-2 text-sm disabled:opacity-50"
                >
                  {t("Programme musical", "Music program")}
                </button>
                {confirm === ev.id ? (
                  <>
                    <button
                      disabled={busy}
                      onClick={() => cancel(ev.id)}
                      className="rounded-lg bg-red-500 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                    >
                      {t("Oui, annuler", "Yes, cancel")}
                    </button>
                    <button
                      onClick={() => setConfirm(null)}
                      className="rounded-lg border border-neutral-700 px-3 py-2 text-sm"
                    >
                      {t("Non", "No")}
                    </button>
                  </>
                ) : (
                  <button
                    disabled={busy}
                    onClick={() => setConfirm(ev.id)}
                    className="rounded-lg border border-red-500/60 px-3 py-2 text-sm text-red-400 disabled:opacity-50"
                  >
                    {t("Annuler", "Cancel")}
                  </button>
                )}
              </div>
              {editing === ev.id && (
                <SetlistEditor
                  eventId={ev.id}
                  onClose={() => {
                    setEditing(null);
                    load();
                  }}
                />
              )}
            </div>
          );
        })}
      </div>

      {history.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-400">
            {t("Historique", "History")}
          </h2>
          {history.map((ev) => (
            <div key={ev.id} className="flex items-center gap-2 rounded-xl bg-[#121212] p-3">
              {badge(ev.kind)}
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm">{ev.title}</div>
                <div className="text-xs text-neutral-500">{fmt(ev.starts_at)}</div>
              </div>
              <span className="text-xs text-neutral-400">
                {ev.status === "ended" ? t("Terminé", "Ended") : t("Annulé", "Cancelled")}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
