"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ErrorPanel, Loading } from "@/components/ui";
import { WakeGate } from "@/components/WakeGate";
import { api, ApiError, errorMessage, session, signOut } from "@/lib/api";

type Preview = { orgName: string; email: string; role: string; invitedBy: string };

export default function InvitePage() {
  return (
    <WakeGate>
      <Invite />
    </WakeGate>
  );
}

function Invite() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const [inv, setInv] = useState<Preview | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);
  const me = typeof window !== "undefined" ? session.get()?.user : undefined;

  const load = useCallback(async () => {
    try {
      setInv(await api<Preview>(`/invites/${token}`));
      setLoadError(null);
    } catch (e) {
      // Only a 404 means the link itself is bad; anything else is worth retrying.
      if (e instanceof ApiError && e.status === 404) setErr(errorMessage(e));
      else setLoadError(e);
    }
  }, [token]);
  useEffect(() => {
    void load();
  }, [load]);

  if (loadError) return <ErrorPanel error={loadError} onRetry={load} back={null} />;
  if (!inv && !err) return <Loading page label="Opening your invitation" />;

  async function accept() {
    setBusy(true);
    try {
      const { orgId } = await api<{ orgId: string }>(`/invites/${token}/accept`, { method: "POST" });
      router.replace(`/o/${orgId}`);
    } catch (e) {
      setErr(errorMessage(e));
      setBusy(false);
    }
  }

  const q = inv ? `invite=${token}&email=${encodeURIComponent(inv.email)}` : "";
  return (
    <div className="center">
      <div className="wake__box" style={{ display: "grid", gap: 14, maxWidth: 520 }}>
        <div className="caps dim">Invitation</div>
        {err && !inv && (
          <>
            <h1 className="title" style={{ fontSize: 44 }}>
              Link no longer valid
            </h1>
            <p style={{ margin: 0 }}>{err}. Ask the person who invited you for a new one.</p>
            <Link className="btn" href="/">
              Go to TaskFlow
            </Link>
          </>
        )}
        {inv && (
          <>
            <h1 className="title" style={{ fontSize: 48 }}>
              Join {inv.orgName}
            </h1>
            <p style={{ margin: 0 }}>
              {inv.invitedBy} invited <b>{inv.email}</b> as <span className="pill pill--ink">{inv.role}</span>.
            </p>
            {err && <div className="err">{err}</div>}
            {me && me.email === inv.email && (
              <button className="btn btn--signal" onClick={() => void accept()} disabled={busy} aria-busy={busy}>
                Accept and open {inv.orgName}
              </button>
            )}
            {me && me.email !== inv.email && (
              <>
                <p className="dim" style={{ margin: 0 }}>
                  You're signed in as {me.email}. This invite is for {inv.email}.
                </p>
                <button
                  className="btn"
                  onClick={() => {
                    session.clear();
                    location.href = `/login?${q}&tab=register`;
                  }}
                >
                  Switch account
                </button>
                <button className="btn btn--ghost" onClick={signOut}>
                  Sign out
                </button>
              </>
            )}
            {!me && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Link className="btn btn--signal" href={`/login?${q}&tab=register`}>
                  Create account
                </Link>
                <Link className="btn" href={`/login?${q}`}>
                  I have an account
                </Link>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
