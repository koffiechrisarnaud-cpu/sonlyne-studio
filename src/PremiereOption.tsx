import { useEffect, useState } from "react";
import { supabase } from "./supabase";
import { fr, t } from "./lang";
import { field } from "./uploadTools";

export type PremiereState = {
  on: boolean;
  newLyne: boolean;
  eventId: string;
  liveTitle: string;
  liveWhen: string;
};

export const initialPremiere: PremiereState = {
  on: false,
  newLyne: false,
  eventId: "",
  liveTitle: "",
  liveWhen: "",
};

type Ev = { id: string; title: string; starts_at: string };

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

export function checkPremiere(p: PremiereState): string {
  if (!p.on || !p.newLyne) return "";
  if (!p.liveTitle.trim()) {
    return t("Donne un titre à la Lyne.", "Give the Lyne a title.");
  }
  const d = new Date(p.liveWhen);
  if (!p.liveWhen || isNaN(d.getTime()) || d.getTime() <= Date.now() + 10 * 60000) {
    return t(
      "Choisis une date de Lyne au moins 10 minutes dans le futur (l'envoi des fichiers prend du temps).",
      "Pick a Lyne date at least 10 minutes in the future (uploading files takes time)."
    );
  }
  return "";
}

export async function createLyne(p: PremiereState): Promise<string> {
  const d = new Date(p.liveWhen);
  if (isNaN(d.getTime()) || d.getTime() <= Date.now() + 30000) {
    throw new Error("live_time_passed");
  }
  const { data, error } = await supabase
    .from("live_events")
    .insert({
      title: p.liveTitle.trim(),
      kind: "lyne",
      starts_at: d.toISOString(),
    })
    .select("id")
    .single();
  if (error || !data) throw error ?? new Error("live");
  return data.id as string;
}

export async function cancelLive(id: string): Promise<void> {
  await supabase.from("live_events").update({ status: "cancelled" }).eq("id", id);
}

export function premiereError(err: unknown): string {
  const text = String((err as { message?: string })?.message ?? "");
  if (text.includes("too_many_premieres")) {
    return t(
      "Maximum 30 premières en attente. Publie ou supprime-en.",
      "Maximum 30 pending premieres. Publish or delete some."
    );
  }
  if (text.includes("too_many_events")) {
    return t(
      "Maximum 5 lives à venir. Annule-en un d'abord.",
      "Maximum 5 upcoming lives. Cancel one first."
    );
  }
  if (text.includes("live_time_passed")) {
    return t(
      "L'heure de la Lyne est déjà passée ou trop proche. Choisis une heure plus lointaine.",
      "The Lyne time has passed or is too close. Pick a later time."
    );
  }
  if (text.includes("not_a_lyne") || text.includes("event_not_found")) {
    return t(
      "Cette Lyne n'est plus disponible. Choisis-en une autre.",
      "This Lyne is no longer available. Pick another one."
    );
  }
  return "";
}

type Props = {
  verified: boolean;
  value: PremiereState;
  onChange: (v: PremiereState) => void;
  disabled?: boolean;
  reloadKey?: number;
};

export default function PremiereOption(props: Props) {
  const { verified, value, onChange, disabled, reloadKey } = props;
  const [events, setEvents] = useState<Ev[]>([]);
  const [minDate] = useState(() => toLocal(new Date(Date.now() + 11 * 60000)));

  useEffect(() => {
    if (!verified) return;
    let cancelled = false;
    (async () => {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) return;
      const { data } = await supabase
        .from("live_events")
        .select("id, title, starts_at")
        .eq("host_id", u.user.id)
        .eq("status", "scheduled")
        .eq("kind", "lyne")
        .gt("starts_at", new Date().toISOString())
        .order("starts_at", { ascending: true });
      if (!cancelled && data) setEvents(data as Ev[]);
    })();
    return () => {
      cancelled = true;
    };
  }, [verified, reloadKey]);

  if (!verified) {
    return (
      <p className="rounded-xl border border-neutral-800 p-3 text-xs text-neutral-400">
        {t(
          "Les premières en Lyne sont réservées aux artistes vérifiés ✓.",
          "Premieres in a Lyne are reserved for verified artists ✓."
        )}
      </p>
    );
  }

  const set = (patch: Partial<PremiereState>) => onChange({ ...value, ...patch });

  const tabClass = (active: boolean) =>
    "flex-1 rounded-lg py-2 text-sm font-semibold " +
    (active ? "bg-white text-black" : "text-neutral-300");

  return (
    <div className="space-y-3 rounded-xl border border-neutral-800 p-3">
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={value.on}
          disabled={disabled}
          onChange={(e) => set({ on: e.target.checked })}
        />
        <span>
          <span className="font-semibold">
            {t("Dévoiler en première dans une Lyne", "Premiere it in a Lyne")}
          </span>
          <span className="block text-xs text-neutral-400">
            {t(
              "Le contenu reste caché et ne s'écoute que pendant ta Lyne. Tu le publies ensuite.",
              "The content stays hidden and can only be heard during your Lyne. You publish it afterwards."
            )}
          </span>
        </span>
      </label>

      {value.on && (
        <>
          <div className="flex gap-1 rounded-xl bg-black p-1">
            <button
              type="button"
              disabled={disabled}
              className={tabClass(!value.newLyne)}
              onClick={() => set({ newLyne: false })}
            >
              {t("Lyne existante", "Existing Lyne")}
            </button>
            <button
              type="button"
              disabled={disabled}
              className={tabClass(value.newLyne)}
              onClick={() => set({ newLyne: true, eventId: "" })}
            >
              {t("Nouvelle Lyne", "New Lyne")}
            </button>
          </div>

          {!value.newLyne ? (
            <>
              <select
                className={field}
                value={value.eventId}
                disabled={disabled}
                onChange={(e) => set({ eventId: e.target.value })}
              >
                <option value="">
                  {t("Aucune Lyne pour l'instant", "No Lyne for now")}
                </option>
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.title} · {fmt(ev.starts_at)}
                  </option>
                ))}
              </select>
              {events.length === 0 && (
                <p className="text-xs text-neutral-400">
                  {t(
                    "Aucune Lyne programmée. Choisis « Nouvelle Lyne », ou réserve-la plus tard dans Contenus, Premières.",
                    "No scheduled Lyne. Choose “New Lyne”, or reserve one later in Content, Premieres."
                  )}
                </p>
              )}
            </>
          ) : (
            <>
              <input
                className={field}
                maxLength={80}
                placeholder={t("Titre de la Lyne", "Lyne title")}
                value={value.liveTitle}
                disabled={disabled}
                onChange={(e) => set({ liveTitle: e.target.value })}
              />
              <input
                type="datetime-local"
                className={field}
                min={minDate}
                value={value.liveWhen}
                disabled={disabled}
                onChange={(e) => set({ liveWhen: e.target.value })}
              />
              <p className="text-xs text-neutral-400">
                {t(
                  "Ta Lyne est programmée à la fin de l'envoi, et tes abonnés sont prévenus.",
                  "Your Lyne is scheduled when the upload ends, and your followers are notified."
                )}
              </p>
            </>
          )}
        </>
      )}
    </div>
  );
}
