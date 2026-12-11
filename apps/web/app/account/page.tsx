"use client";
import type { MeDTO, SessionDTO } from "@taskflow/shared";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { Avatar, ErrorPanel, Loading, PasswordInput, timeAgo } from "@/components/ui";
import { WakeGate } from "@/components/WakeGate";
import { api, ApiError, errorMessage, getProviders, json, session, signOut } from "@/lib/api";

export default function AccountPage() {
  return (
    <WakeGate>
      <Suspense>
        <Account />
      </Suspense>
    </WakeGate>
  );
}

type Note = { ok?: string; err?: string };
const fail = (e: unknown): Note => ({ err: errorMessage(e) });

function Account() {
  const router = useRouter();
  const params = useSearchParams();
  const [me, setMe] = useState<MeDTO | null>(null);
  const [sessions, setSessions] = useState<SessionDTO[]>([]);
  const [loadError, setLoadError] = useState<unknown>(null);
  /** Which action is running, to show it on its button. */
  const [busy, setBusy] = useState<string | null>(null);
  const track = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } finally {
      setBusy((b) => (b === key ? null : b));
    }
  };
  const [notes, setNotes] = useState<Record<string, Note>>(params.get("reset") ? { password: { ok: "Password saved. Every other device was signed out." } } : {});
  const note = (k: string, n: Note) => setNotes((x) => ({ ...x, [k]: n }));
  const [back, setBack] = useState("/");
  const [mailOn, setMailOn] = useState(false);

  const load = useCallback(async () => {
    try {
      const [m, s] = await Promise.all([api<MeDTO>("/auth/me"), api<SessionDTO[]>("/auth/sessions")]);
      session.setUser(m);
      setMe(m);
      setSessions(s);
      setLoadError(null);
    } catch (e) {
      setLoadError(e);
    }
  }, []);

  useEffect(() => {
    if (!session.get()) {
      router.replace("/login?next=/account");
      return;
    }
    const org = localStorage.getItem("taskflow.org");
    if (org) setBack(`/o/${org}`);
    void load();
    void getProviders().then((p) => setMailOn(p.email));
  }, [load, router]);

  if (loadError && !me) return <ErrorPanel error={loadError} onRetry={load} back={{ href: back, label: "Back to TaskFlow" }} />;
  if (!me) return <Loading page label="Loading your account" />;
  const demo = me.isDemo;

  async function saveName(e: React.FormEvent<HTMLFormElement>) {
    await track("profile", async () => {
      e.preventDefault();
      const name = String(new FormData(e.currentTarget).get("name")).trim();
      try {
        const m = await api<MeDTO>("/auth/me", { method: "PATCH", ...json({ name }) });
        session.setUser(m);
        setMe(m);
        note("profile", { ok: "Name saved" });
      } catch (e) {
        note("profile", fail(e));
      }
    });
  }

  async function resend() {
    await track("email", async () => {
      try {
        await api("/auth/verify-email/send", { method: "POST" });
        note("email", { ok: `Link sent to ${me!.email}. It works for 48 hours.` });
      } catch (e) {
        note("email", fail(e));
      }
    });
  }

  async function changePassword(e: React.FormEvent<HTMLFormElement>) {
    await track("password", async () => {
      e.preventDefault();
      const form = e.currentTarget;
      const f = new FormData(form);
      const newPassword = String(f.get("new"));
      if (newPassword !== f.get("confirm")) return note("password", { err: "The new passwords don't match" });
      try {
        await api("/auth/password", { method: "POST", ...json({ currentPassword: f.get("current") || undefined, newPassword }) });
        form.reset();
        note("password", { ok: me!.hasPassword ? "Password changed. Your other devices were signed out." : "Password added. You can now sign in with email too." });
        await load();
      } catch (e) {
        note("password", fail(e));
      }
    });
  }

  async function revoke(id: string) {
    await track(`session:${id}`, async () => {
      try {
        await api(`/auth/sessions/${id}`, { method: "DELETE" });
        setSessions((l) => l.filter((s) => s.id !== id));
      } catch (e) {
        note("sessions", fail(e));
      }
    });
  }

  async function revokeOthers() {
    await track("others", async () => {
      try {
        await api("/auth/sessions/revoke-others", { method: "POST" });
        setSessions((l) => l.filter((s) => s.current));
        note("sessions", { ok: "Signed out everywhere else" });
      } catch (e) {
        note("sessions", fail(e));
      }
    });
  }

  async function deleteAccount(e: React.FormEvent<HTMLFormElement>) {
    await track("delete", async () => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      if (!confirm("Delete your account for good? This can't be undone.")) return;
      try {
        await api("/auth/me", { method: "DELETE", ...json({ confirmEmail: f.get("confirmEmail"), password: f.get("password") || undefined }) });
        session.clear();
        localStorage.removeItem("taskflow.org");
        location.href = "/login?deleted=1";
      } catch (e) {
        note("delete", e instanceof ApiError && e.status === 409 ? { err: `${e.message}. Change roles on the People page.` } : fail(e));
      }
    });
  }

  const Msg = ({ k }: { k: string }) =>
    notes[k]?.ok ? (
      <div className="ok" role="status">
        {notes[k]!.ok}
      </div>
    ) : notes[k]?.err ? (
      <div className="err" role="alert">
        {notes[k]!.err}
      </div>
    ) : null;

  return (
    <main className="account">
      <header style={{ display: "grid", gap: 6 }}>
        <Link href={back} className="caps dim" style={{ fontSize: 10, textDecoration: "none" }}>
          ← Back to TaskFlow
        </Link>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <Avatar user={me} size="lg" />
          <h1 className="title" style={{ fontSize: 56, margin: 0 }}>
            Account
          </h1>
        </div>
        {demo && (
          <div className="slip" data-tag="DEMO">
            <span>
              This is the shared demo account, so password, profile, session and delete controls are switched off.{" "}
              <a href="/login?tab=register" onClick={() => session.clear()}>
                Create your own account
              </a>{" "}
              to try them.
            </span>
          </div>
        )}
      </header>

      <section aria-labelledby="h-profile">
        <div className="section-h">
          <span className="caps" id="h-profile">Profile</span>
        </div>
        <form className="row" onSubmit={saveName}>
          <div className="field">
            <label htmlFor="name">Name</label>
            <input id="name" name="name" className="input" defaultValue={me.name} required maxLength={80} disabled={demo} />
          </div>
          <button className="btn" disabled={demo || busy === "profile"} aria-busy={busy === "profile"}>
            {busy === "profile" ? "Saving…" : "Save"}
          </button>
        </form>
        <Msg k="profile" />
        <div className="field">
          <span className="label">Email</span>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <b>{me.email}</b>
            {me.emailVerified ? (
              <span className="pill">Verified</span>
            ) : !mailOn ? null : (
              <>
                <span className="pill" style={{ background: "var(--mark)" }}>Not verified</span>
                <button className="btn btn--sm" onClick={() => void resend()} disabled={busy === "email"} aria-busy={busy === "email"}>
                  {busy === "email" ? "Sending…" : "Send link again"}
                </button>
              </>
            )}
          </div>
          {mailOn && !me.emailVerified && <span className="dim" style={{ fontSize: 11 }}>Confirm it to invite people and to join organisations that invited this address.</span>}
        </div>
        <Msg k="email" />
      </section>

      <section aria-labelledby="h-signin">
        <div className="section-h">
          <span className="caps" id="h-signin">Sign-in methods</span>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <span className="pill">{me.hasPassword ? "✓ Password" : "No password"}</span>
          <span className="pill">{me.hasGoogle ? "✓ Google" : "Google not linked"}</span>
        </div>
        {!me.hasGoogle && <span className="dim" style={{ fontSize: 11 }}>Sign in with Google using {me.email} once to link it.</span>}
        <form onSubmit={changePassword} style={{ display: "grid", gap: 12, maxWidth: 420 }}>
          {me.hasPassword && (
            <div className="field">
              <label htmlFor="current">Current password</label>
              <PasswordInput id="current" name="current" required autoComplete="current-password" disabled={demo} />
            </div>
          )}
          <div className="field">
            <label htmlFor="new">{me.hasPassword ? "New password" : "Add a password"}</label>
            <PasswordInput id="new" name="new" required minLength={8} autoComplete="new-password" disabled={demo} />
          </div>
          <div className="field">
            <label htmlFor="confirm">Again</label>
            <PasswordInput id="confirm" name="confirm" required minLength={8} autoComplete="new-password" disabled={demo} />
          </div>
          <button className="btn btn--ink" style={{ justifySelf: "start" }} disabled={demo || busy === "password"} aria-busy={busy === "password"}>
            {busy === "password" ? "Saving…" : me.hasPassword ? "Change password" : "Add password"}
          </button>
          {me.hasPassword && mailOn && (
            <Link href="/forgot" className="dim" style={{ fontSize: 11 }}>
              Forgot your current password?
            </Link>
          )}
        </form>
        <Msg k="password" />
      </section>

      <section aria-labelledby="h-sessions">
        <div className="section-h">
          <span className="caps" id="h-sessions">Where you&apos;re signed in · {sessions.length}</span>
          {sessions.length > 1 && (
            <button className="btn btn--sm btn--ghost" onClick={() => void revokeOthers()} disabled={demo || busy === "others"} aria-busy={busy === "others"}>
              {busy === "others" ? "Signing out…" : "Sign out everywhere else"}
            </button>
          )}
        </div>
        <div>
          {sessions.map((s) => (
            <div className="sess" key={s.id}>
              <div>
                <b>{s.device}</b> {s.current && <span className="pill pill--ink">This device</span>}
                <div className="sess__meta">
                  Signed in {timeAgo(s.startedAt)} ago · active {timeAgo(s.lastActiveAt)} ago
                </div>
              </div>
              {s.current ? (
                <button className="btn btn--sm" onClick={signOut}>Sign out</button>
              ) : (
                <button className="btn btn--sm btn--ghost" onClick={() => void revoke(s.id)} disabled={demo || busy === `session:${s.id}`} aria-busy={busy === `session:${s.id}`}>
                  {busy === `session:${s.id}` ? "Signing out…" : "Sign out"}
                </button>
              )}
            </div>
          ))}
        </div>
        <Msg k="sessions" />
      </section>

      <section className="danger" aria-labelledby="h-delete">
        <div className="section-h">
          <span className="caps" id="h-delete">Delete account</span>
        </div>
        <p style={{ margin: 0, fontSize: 12.5 }}>
          Removes you from every organisation, along with your comments, uploads and notifications. Tickets you created or were assigned stay with
          the team. Organisations where you&apos;re the only member are deleted. If you&apos;re the last owner of a team, make someone else an owner first.
        </p>
        <form onSubmit={deleteAccount} className="row">
          <div className="field">
            <label htmlFor="confirmEmail">Type {me.email}</label>
            <input id="confirmEmail" name="confirmEmail" type="email" className="input" required disabled={demo} autoComplete="off" />
          </div>
          {me.hasPassword && (
            <div className="field">
              <label htmlFor="delpw">Password</label>
              <PasswordInput id="delpw" name="password" required disabled={demo} autoComplete="current-password" />
            </div>
          )}
          <button className="btn btn--signal" disabled={demo || busy === "delete"} aria-busy={busy === "delete"}>
            {busy === "delete" ? "Deleting…" : "Delete account"}
          </button>
        </form>
        <Msg k="delete" />
      </section>
    </main>
  );
}
