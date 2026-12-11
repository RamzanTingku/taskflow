"use client";
import { PasswordInput } from "@/components/ui";
import type { AuthResponse } from "@taskflow/shared";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { AuthCard } from "@/components/AuthCard";
import { WakeGate } from "@/components/WakeGate";
import { api, errorMessage, json, session } from "@/lib/api";

export default function ResetPage() {
  return (
    <WakeGate>
      <Suspense>
        <Reset />
      </Suspense>
    </WakeGate>
  );
}

function Reset() {
  const token = useSearchParams().get("token") ?? "";
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const password = String(f.get("password"));
    if (password !== f.get("confirm")) return setErr("The two passwords don't match");
    setBusy(true);
    setErr("");
    try {
      const res = await api<AuthResponse>("/auth/reset-password", { method: "POST", ...json({ token, password }) }, false);
      session.set(res);
      router.replace("/account?reset=1");
    } catch (e) {
      setErr(errorMessage(e));
      setBusy(false);
    }
  }

  if (!token)
    return (
      <AuthCard tag="Password" title="Link incomplete">
        <p style={{ margin: 0 }}>Open the link from the email again, or ask for a new one.</p>
        <Link className="btn" href="/forgot">Send a new link</Link>
      </AuthCard>
    );

  return (
    <AuthCard tag="Password" title="Set a new password">
      <form onSubmit={submit} style={{ display: "grid", gap: 14 }}>
        <div className="field">
          <label htmlFor="password">New password</label>
          <PasswordInput id="password" name="password" required minLength={8} autoComplete="new-password" autoFocus />
        </div>
        <div className="field">
          <label htmlFor="confirm">Again</label>
          <PasswordInput id="confirm" name="confirm" required minLength={8} autoComplete="new-password" />
        </div>
        <p className="dim" style={{ margin: 0, fontSize: 11 }}>
          Every device signed in to this account will be signed out.
        </p>
        {err && (
          <div className="err" role="alert">
            {err} {/expired|used/.test(err) && <Link href="/forgot">Send a new link →</Link>}
          </div>
        )}
        <button className="btn btn--signal" disabled={busy} aria-busy={busy}>
          {busy ? "Saving…" : "Save and sign in"}
        </button>
      </form>
    </AuthCard>
  );
}
