"use client";
import type { WorkspaceDTO } from "@taskflow/shared";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { WakeGate } from "@/components/WakeGate";
import { api, session } from "@/lib/api";

function Redirect() {
  const router = useRouter();
  useEffect(() => {
    if (!session.get()) return router.replace("/login");
    api<WorkspaceDTO[]>("/workspaces").then((ws) => router.replace(ws[0] ? `/w/${ws[0].id}` : "/login"));
  }, [router]);
  return null;
}

export default function Home() {
  return (
    <WakeGate>
      <Redirect />
    </WakeGate>
  );
}
