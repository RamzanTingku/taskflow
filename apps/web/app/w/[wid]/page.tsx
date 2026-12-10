"use client";
import type { BoardSummaryDTO, WorkspaceDTO } from "@taskflow/shared";
import { hasRole } from "@taskflow/shared";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Masthead } from "@/components/Masthead";
import { WakeGate } from "@/components/WakeGate";
import { api, json } from "@/lib/api";

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

function Boards() {
  const { wid } = useParams<{ wid: string }>();
  const [workspaces, setWorkspaces] = useState<WorkspaceDTO[]>([]);
  const [boards, setBoards] = useState<BoardSummaryDTO[] | null>(null);
  const ws = workspaces.find((w) => w.id === wid);

  useEffect(() => {
    api<WorkspaceDTO[]>("/workspaces").then(setWorkspaces);
    api<BoardSummaryDTO[]>(`/workspaces/${wid}/boards`).then(setBoards);
  }, [wid]);

  async function create() {
    const name = prompt("Board name");
    if (!name) return;
    const b = await api<BoardSummaryDTO>(`/workspaces/${wid}/boards`, { method: "POST", ...json({ name }) });
    setBoards((bs) => [...(bs ?? []), b]);
  }

  return (
    <>
      <Masthead
        meta={[ws?.name ?? "…", ws ? `Key ${ws.key}` : "", ws ? `Your role: ${ws.role}` : ""]}
        right={
          workspaces.length > 1 && (
            <select className="select" value={wid} onChange={(e) => (location.href = `/w/${e.target.value}`)}>
              {workspaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          )
        }
      />
      <div className="board-head">
        <h1>Boards</h1>
        <span className="tally caps tabnum">{boards ? `${boards.length} on file` : "loading"}</span>
        {ws && hasRole(ws.role, "ADMIN") && (
          <button className="btn" onClick={create} style={{ marginLeft: "auto" }}>
            + New board
          </button>
        )}
      </div>
      <div className="ledger">
        {boards?.map((b, i) => {
          const pct = b.taskCount ? Math.round((b.doneCount / b.taskCount) * 100) : 0;
          return (
            <a key={b.id} href={`/b/${b.id}`} className="ledger__row">
              <span className="serif dim" style={{ fontSize: 28, fontStyle: "italic" }}>
                {ROMAN[i] ?? i + 1}.
              </span>
              <h2>{b.name}</h2>
              <span className="caps tabnum hide-sm">
                {b.doneCount}/{b.taskCount} shipped
              </span>
              <span className="progress hide-sm" aria-label={`${pct}% done`}>
                <i style={{ width: `${pct}%` }} />
              </span>
              <span className="serif" style={{ fontSize: 28 }}>→</span>
            </a>
          );
        })}
      </div>
    </>
  );
}

export default function Page() {
  return (
    <WakeGate>
      <Boards />
    </WakeGate>
  );
}
