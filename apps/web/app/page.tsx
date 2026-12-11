"use client";
import type { OrgDTO } from "@taskflow/shared";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { LAST_ORG } from "@/components/Shell";
import { ErrorPanel, Loading } from "@/components/ui";
import { WakeGate } from "@/components/WakeGate";
import { api, errorMessage, json, session, signOut } from "@/lib/api";

/** Sends people to their last organisation, or offers to create one. */
export default function Home() {
  return (
    <WakeGate>
      <Router />
    </WakeGate>
  );
}

function Router() {
  const router = useRouter();
  const [none, setNone] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [createErr, setCreateErr] = useState("");

  const pick = useCallback(async () => {
    try {
      const orgs = await api<OrgDTO[]>("/orgs");
      setError(null);
      const last = localStorage.getItem(LAST_ORG);
      const pick = orgs.find((o) => o.id === last) ?? orgs[0];
      if (pick) router.replace(`/o/${pick.id}`);
      else setNone(true);
    } catch (e) {
      setError(e);
    }
  }, [router]);

  useEffect(() => {
    if (!session.get()) return router.replace("/login");
    void pick();
  }, [pick, router]);

  if (error) return <ErrorPanel error={error} onRetry={pick} back={null} />;
  if (!none) return <Loading page label="Opening your workspace" />;
  return (
    <div className="center">
      <form
        className="wake__box"
        style={{ display: "grid", gap: 16 }}
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setCreateErr("");
          try {
            const o = await api<OrgDTO>("/orgs", { method: "POST", ...json({ name }) });
            router.replace(`/o/${o.id}`);
          } catch (x) {
            setCreateErr(errorMessage(x));
            setBusy(false);
          }
        }}
      >
        <div className="caps dim">No organisation on file</div>
        <h1 className="title" style={{ fontSize: 44 }}>
          Start an organisation
        </h1>
        <p style={{ margin: 0 }}>You aren't in any organisation right now. Create one, or ask an admin to invite your email.</p>
        <div className="field">
          <label htmlFor="o">Name</label>
          <input id="o" className="input" required value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        {createErr && (
          <div className="err" role="alert">
            {createErr}
          </div>
        )}
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn btn--ink" disabled={busy} aria-busy={busy}>
            {busy ? "Creating…" : "Create"}
          </button>
          <button type="button" className="btn btn--ghost" onClick={signOut}>
            Sign out
          </button>
        </div>
      </form>
    </div>
  );
}
