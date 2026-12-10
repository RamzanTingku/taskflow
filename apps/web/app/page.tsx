"use client";
import type { OrgDTO } from "@taskflow/shared";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LAST_ORG } from "@/components/Shell";
import { WakeGate } from "@/components/WakeGate";
import { api, json, session, signOut } from "@/lib/api";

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
  const [name, setName] = useState("");

  useEffect(() => {
    if (!session.get()) return router.replace("/login");
    api<OrgDTO[]>("/orgs").then((orgs) => {
      const last = localStorage.getItem(LAST_ORG);
      const pick = orgs.find((o) => o.id === last) ?? orgs[0];
      if (pick) router.replace(`/o/${pick.id}`);
      else setNone(true);
    });
  }, [router]);

  if (!none) return null;
  return (
    <div className="center">
      <form
        className="wake__box"
        style={{ display: "grid", gap: 16 }}
        onSubmit={async (e) => {
          e.preventDefault();
          const o = await api<OrgDTO>("/orgs", { method: "POST", ...json({ name }) });
          router.replace(`/o/${o.id}`);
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
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn btn--ink">Create</button>
          <button type="button" className="btn btn--ghost" onClick={signOut}>
            Sign out
          </button>
        </div>
      </form>
    </div>
  );
}
