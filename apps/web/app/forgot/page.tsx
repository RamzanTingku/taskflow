"use client";
import { useState } from "react";
import { AuthCard } from "@/components/AuthCard";
import { WakeGate } from "@/components/WakeGate";
import { api, json } from "@/lib/api";

export default function ForgotPage() {
  const [sent, setSent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email"));
    setBusy(true);
    setErr("");
    try {
      await api("/auth/forgot-password", { method: "POST", ...json({ email }) }, false);
      setSent(email);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <WakeGate>
      <AuthCard tag="Password" title={sent ? "Check your inbox" : "Forgot it?"}>
        {sent ? (
          <p style={{ margin: 0 }}>
            If <b>{sent}</b> has a TaskFlow account, a reset link is on its way. It works for an hour, once. Nothing arrives for addresses we don&apos;t know.
          </p>
        ) : (
          <form onSubmit={submit} style={{ display: "grid", gap: 14 }}>
            <p style={{ margin: 0 }} className="dim">
              We&apos;ll email a link to set a new password. Google-only accounts can use it to add one.
            </p>
            <div className="field">
              <label htmlFor="email">Email</label>
              <input id="email" name="email" type="email" className="input" required autoComplete="email" autoFocus />
            </div>
            {err && <div className="err" role="alert">{err}</div>}
            <button className="btn btn--signal" disabled={busy}>
              {busy ? "Sending…" : "Send reset link"}
            </button>
          </form>
        )}
      </AuthCard>
    </WakeGate>
  );
}
