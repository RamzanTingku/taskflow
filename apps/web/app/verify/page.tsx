"use client";
import type { MeDTO } from "@taskflow/shared";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { AuthCard } from "@/components/AuthCard";
import { WakeGate } from "@/components/WakeGate";
import { api, json, session } from "@/lib/api";

export default function VerifyPage() {
  return (
    <WakeGate>
      <Suspense>
        <Verify />
      </Suspense>
    </WakeGate>
  );
}

function Verify() {
  const token = useSearchParams().get("token") ?? "";
  const [state, setState] = useState<"busy" | "ok" | "err">("busy");
  const [msg, setMsg] = useState("");
  const once = useRef(false);

  useEffect(() => {
    if (once.current) return; // the link is single-use: don't spend it twice in dev double-render
    once.current = true;
    if (!token) {
      setState("err");
      setMsg("This link is incomplete.");
      return;
    }
    api<MeDTO>("/auth/verify-email", { method: "POST", ...json({ token }) }, false).then(
      (me) => {
        if (session.get()?.user.id === me.id) session.setUser(me);
        setState("ok");
      },
      (e: Error) => {
        setState("err");
        setMsg(e.message);
      },
    );
  }, [token]);

  const signedIn = typeof window !== "undefined" && !!session.get();
  return (
    <AuthCard tag="Email" title={state === "ok" ? "Email confirmed" : state === "err" ? "Couldn't confirm" : "Confirming…"}>
      {state === "ok" && (
        <>
          <p style={{ margin: 0 }}>Thanks. You can now invite people, and any pending invitations for this address have been accepted.</p>
          <Link className="btn btn--signal" href={signedIn ? "/" : "/login"}>
            {signedIn ? "Open TaskFlow" : "Sign in"}
          </Link>
        </>
      )}
      {state === "err" && (
        <>
          <p style={{ margin: 0 }}>{msg}</p>
          <p className="dim" style={{ margin: 0 }}>
            {signedIn ? "Send a fresh link from your account page." : "Sign in to send a fresh link."}
          </p>
          <Link className="btn" href={signedIn ? "/account" : "/login?next=/account"}>
            {signedIn ? "Account" : "Sign in"}
          </Link>
        </>
      )}
    </AuthCard>
  );
}
