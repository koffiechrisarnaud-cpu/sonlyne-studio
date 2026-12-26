import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { t } from "./lang";
import Upload from "./Upload";
import MyContent from "./MyContent";
import MyPremieres from "./MyPremieres";
import MyLives from "./MyLives";

type Profile = {
  username: string;
  display_name: string | null;
  account_type: "listener" | "artist";
  verification: "none" | "pending" | "verified" | "rejected";
  suspended: boolean;
};

type Tab = "home" | "upload" | "content" | "lives";

function Logo() {
  return (
    <div className="text-center">
      <div className="text-3xl font-extrabold tracking-[0.25em]">SONLYNE</div>
      <div className="mt-1 text-sm tracking-widest text-neutral-400">STUDIO</div>
    </div>
  );
}

function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    const { error: err } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setBusy(false);
    if (err) {
      setError(
        err.message.toLowerCase().includes("invalid")
          ? t("E-mail ou mot de passe incorrect.", "Wrong e-mail or password.")
          : err.message
      );
    }
  }

  async function google() {
    setError("");
    const { error: err } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.origin },
    });
    if (err) setError(err.message);
  }

  const field =
    "w-full rounded-xl bg-[#121212] border border-neutral-800 px-4 py-3 text-white outline-none focus:border-white";

  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <div className="w-full max-w-sm space-y-8">
        <Logo />
        <form onSubmit={submit} className="space-y-3">
          <input
            type="email"
            required
            autoComplete="email"
            placeholder={t("E-mail", "E-mail")}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={field}
          />
          <div className="relative">
            <input
              type={show ? "text" : "password"}
              required
              autoComplete="current-password"
              placeholder={t("Mot de passe", "Password")}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={field}
            />
            <button
              type="button"
              onClick={() => setShow(!show)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-neutral-400"
            >
              {show ? t("Cacher", "Hide") : t("Voir", "Show")}
            </button>
          </div>
          {error && <p className="text-sm text-red-400">{error}</p>}
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl bg-white py-3 font-semibold text-black disabled:opacity-50"
          >
            {busy ? "…" : t("Se connecter", "Sign in")}
          </button>
        </form>
        <div className="flex items-center gap-3 text-xs text-neutral-500">
          <div className="h-px flex-1 bg-neutral-800" />
          {t("ou", "or")}
          <div className="h-px flex-1 bg-neutral-800" />
        </div>
        <button
          onClick={google}
          className="w-full rounded-xl border border-neutral-700 py-3 font-semibold text-white"
        >
          {t("Continuer avec Google", "Continue with Google")}
        </button>
        <p className="text-center text-xs text-neutral-500">
          {t(
            "Studio est réservé aux comptes Artiste. Crée ton compte Artiste dans l'app Sonlyne, puis connecte-toi ici.",
            "Studio is for Artist accounts only. Create your Artist account in the Sonlyne app, then sign in here."
          )}
        </p>
      </div>
    </div>
  );
}

function Message(props: { title: string; text: string }) {
  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <div className="w-full max-w-sm space-y-6 text-center">
        <Logo />
        <h1 className="text-xl font-bold">{props.title}</h1>
        <p className="text-neutral-400">{props.text}</p>
        <button
          onClick={() => supabase.auth.signOut()}
          className="w-full rounded-xl border border-neutral-700 py-3 font-semibold"
        >
          {t("Se déconnecter", "Sign out")}
        </button>
      </div>
    </div>
  );
}

function Home(props: {
  profile: Profile;
  onUpload: () => void;
  onContent: () => void;
  onLives: () => void;
}) {
  const p = props.profile;
  const name = p.display_name || p.username;
  const badge =
    p.verification === "verified"
      ? t("Artiste vérifié ✓", "Verified artist ✓")
      : p.verification === "pending"
        ? t("Vérification en cours", "Verification pending")
        : t("Artiste", "Artist");

  return (
    <div className="mx-auto flex min-h-full max-w-md flex-col justify-between p-6 pb-28">
      <div className="space-y-8 pt-8">
        <Logo />
        <div className="rounded-2xl bg-[#121212] p-6">
          <div className="text-sm text-neutral-400">{t("Bienvenue", "Welcome")}</div>
          <div className="mt-1 text-2xl font-bold">{name}</div>
          <div className="text-neutral-400">@{p.username}</div>
          <div className="mt-3 inline-block rounded-full border border-neutral-700 px-3 py-1 text-xs">
            {badge}
          </div>
        </div>
        <div className="space-y-3">
          <button
            onClick={props.onUpload}
            className="w-full rounded-xl bg-white py-3 font-semibold text-black"
          >
            {t("Envoyer un titre ou un album", "Upload a track or album")}
          </button>
          <button
            onClick={props.onContent}
            className="w-full rounded-xl border border-neutral-700 py-3 font-semibold"
          >
            {t("Mes contenus et premières", "My content and premieres")}
          </button>
          <button
            onClick={props.onLives}
            className="w-full rounded-xl border border-neutral-700 py-3 font-semibold"
          >
            {t("Mes lives (Lynes et Sets)", "My lives (Lynes and Sets)")}
          </button>
        </div>
        <p className="text-center text-neutral-400">
          {t("Bientôt : statistiques.", "Coming soon: stats.")}
        </p>
      </div>
      <button
        onClick={() => supabase.auth.signOut()}
        className="mt-8 w-full rounded-xl border border-neutral-700 py-3 font-semibold"
      >
        {t("Se déconnecter", "Sign out")}
      </button>
    </div>
  );
}

function ContentTabs() {
  const [sub, setSub] = useState<"releases" | "premieres">("releases");

  const tabClass = (active: boolean) =>
    "flex-1 rounded-lg py-2 text-sm font-semibold " +
    (active ? "bg-white text-black" : "text-neutral-300");

  return (
    <>
      <div className="mx-auto max-w-md px-6 pt-6">
        <div className="flex gap-1 rounded-xl bg-[#121212] p-1">
          <button
            className={tabClass(sub === "releases")}
            onClick={() => setSub("releases")}
          >
            {t("Sorties", "Releases")}
          </button>
          <button
            className={tabClass(sub === "premieres")}
            onClick={() => setSub("premieres")}
          >
            {t("Premières", "Premieres")}
          </button>
        </div>
      </div>
      {sub === "releases" ? (
        <MyContent />
      ) : (
        <div className="mx-auto max-w-md space-y-4 p-6 pb-28">
          <h1 className="text-2xl font-bold">{t("Mes premières", "My premieres")}</h1>
          <MyPremieres />
        </div>
      )}
    </>
  );
}

function NavBar(props: { tab: Tab; onTab: (t: Tab) => void }) {
  const items: { id: Tab; label: string }[] = [
    { id: "home", label: t("Accueil", "Home") },
    { id: "upload", label: t("Envoyer", "Upload") },
    { id: "content", label: t("Contenus", "Content") },
    { id: "lives", label: t("Lives", "Lives") },
  ];
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t border-neutral-800 bg-black"
      style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
    >
      <div className="mx-auto flex max-w-md">
        {items.map((it) => (
          <button
            key={it.id}
            onClick={() => props.onTab(it.id)}
            className={
              "flex-1 py-4 text-sm font-semibold " +
              (props.tab === it.id ? "text-white" : "text-neutral-500")
            }
          >
            {it.label}
          </button>
        ))}
      </div>
    </nav>
  );
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [tab, setTab] = useState<Tab>("home");

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      setSession(s);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const uid = session?.user.id ?? null;

  useEffect(() => {
    if (!uid) {
      setProfile(null);
      return;
    }
    let cancelled = false;
    setLoadingProfile(true);
    supabase
      .from("profiles")
      .select("username, display_name, account_type, verification, suspended")
      .eq("id", uid)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return;
        setProfile((data as Profile | null) ?? null);
        setLoadingProfile(false);
      });
    return () => {
      cancelled = true;
    };
  }, [uid]);

  if (!ready || (session && loadingProfile)) {
    return (
      <div className="flex min-h-full items-center justify-center text-neutral-500">
        …
      </div>
    );
  }

  if (!session) return <Login />;

  if (!profile) {
    return (
      <Message
        title={t("Profil introuvable", "Profile not found")}
        text={t(
          "Ouvre d'abord l'app Sonlyne pour finir la création de ton compte, puis reviens ici.",
          "Open the Sonlyne app first to finish creating your account, then come back."
        )}
      />
    );
  }

  if (profile.suspended) {
    return (
      <Message
        title={t("Compte suspendu", "Account suspended")}
        text={t(
          "Ton compte est suspendu. Tu ne peux pas utiliser Studio.",
          "Your account is suspended. You can't use Studio."
        )}
      />
    );
  }

  if (profile.account_type !== "artist") {
    return (
      <Message
        title={t("Réservé aux artistes", "Artists only")}
        text={t(
          "Ce compte est un compte Auditeur. Passe en compte Artiste dans l'app Sonlyne pour utiliser Studio.",
          "This is a Listener account. Switch to an Artist account in the Sonlyne app to use Studio."
        )}
      />
    );
  }

  const verified = profile.verification === "verified";

  return (
    <>
      {tab === "home" && (
        <Home
          profile={profile}
          onUpload={() => setTab("upload")}
          onContent={() => setTab("content")}
          onLives={() => setTab("lives")}
        />
      )}
      {tab === "upload" && <Upload verified={verified} />}
      {tab === "content" && <ContentTabs />}
      {tab === "lives" && <MyLives verified={verified} />}
      <NavBar tab={tab} onTab={setTab} />
    </>
  );
}
