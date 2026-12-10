"use client";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { arrayMove, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import {
  hasRole,
  positionBetween,
  WS,
  type BoardDTO,
  type ColumnDTO,
  type PresenceDTO,
  type TaskDTO,
  type UpdateTaskInput,
  type UserDTO,
} from "@taskflow/shared";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Column } from "@/components/Column";
import { TicketDrawer } from "@/components/Drawer";
import { Masthead } from "@/components/Masthead";
import { TicketCard } from "@/components/Ticket";
import { WakeGate } from "@/components/WakeGate";
import { api, json, session } from "@/lib/api";
import { useSocket } from "@/lib/useSocket";

const byPos = (a: TaskDTO, b: TaskDTO) => a.position - b.position;

function Board() {
  const { bid } = useParams<{ bid: string }>();
  const [board, setBoard] = useState<BoardDTO | null>(null);
  const [tasks, setTasks] = useState<TaskDTO[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [online, setOnline] = useState<UserDTO[]>([]);
  const [live, setLive] = useState(false);
  const dragOrigin = useRef<string | null>(null);
  const socket = useSocket();
  const me = session.get()?.user.id;

  const load = useCallback(async () => {
    const b = await api<BoardDTO>(`/boards/${bid}`);
    setBoard(b);
    setTasks(b.tasks);
  }, [bid]);
  useEffect(() => {
    load();
  }, [load]);

  // ---- Real-time ----
  useEffect(() => {
    if (!socket) return;
    const upsert = (t: TaskDTO) => {
      setTasks((ts) => [...ts.filter((x) => x.id !== t.id), t]);
      setFlashId(t.id);
      setTimeout(() => setFlashId((f) => (f === t.id ? null : f)), 900);
    };
    const onConnect = () => {
      setLive(true);
      socket.emit(WS.JOIN_BOARD, bid);
      load(); // catch up on anything missed while disconnected
    };
    socket.on("connect", onConnect);
    socket.on("disconnect", () => setLive(false));
    socket.on(WS.TASK_CREATED, upsert);
    socket.on(WS.TASK_UPDATED, upsert);
    socket.on(WS.TASK_MOVED, upsert);
    socket.on(WS.TASK_DELETED, ({ id }: { id: string }) => setTasks((ts) => ts.filter((t) => t.id !== id)));
    socket.on(WS.COLUMN_CREATED, (c: ColumnDTO) =>
      setBoard((b) => (b && !b.columns.some((x) => x.id === c.id) ? { ...b, columns: [...b.columns, c] } : b)),
    );
    socket.on(WS.PRESENCE, (p: PresenceDTO) => p.boardId === bid && setOnline(p.users));
    // The socket may have connected before these listeners were attached.
    if (socket.connected) onConnect();
    return () => {
      socket.emit(WS.LEAVE_BOARD, bid);
      socket.removeAllListeners();
    };
  }, [socket, bid, load]);

  const columns = useMemo(() => {
    const map = new Map<string, TaskDTO[]>();
    board?.columns.forEach((c) => map.set(c.id, []));
    tasks.forEach((t) => map.get(t.columnId)?.push(t));
    map.forEach((list) => list.sort(byPos));
    return map;
  }, [board, tasks]);

  const canEdit = board ? hasRole(board.workspace.role, "MEMBER") : false;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const columnOf = (id: string) =>
    board?.columns.some((c) => c.id === id) ? id : tasks.find((t) => t.id === id)?.columnId ?? null;

  function onDragStart(e: DragStartEvent) {
    setActiveId(String(e.active.id));
    dragOrigin.current = tasks.find((t) => t.id === e.active.id)?.columnId ?? null;
  }

  /** Crossing into another column: move the card there provisionally, before the hovered card. */
  function onDragOver({ active, over }: DragOverEvent) {
    if (!over) return;
    const from = columnOf(String(active.id));
    const to = columnOf(String(over.id));
    if (!from || !to || from === to) return;
    setTasks((ts) => {
      const target = ts.filter((t) => t.columnId === to && t.id !== active.id).sort(byPos);
      const overIdx = target.findIndex((t) => t.id === over.id);
      const idx = overIdx === -1 ? target.length : overIdx;
      const pos = positionBetween(target[idx - 1]?.position ?? null, target[idx]?.position ?? null);
      return ts.map((t) => (t.id === active.id ? { ...t, columnId: to, position: pos } : t));
    });
  }

  async function onDragEnd({ active, over }: DragEndEvent) {
    setActiveId(null);
    const id = String(active.id);
    const task = tasks.find((t) => t.id === id);
    if (!over || !task) return;
    const col = task.columnId;
    let list = (columns.get(col) ?? []).slice();
    const oldIdx = list.findIndex((t) => t.id === id);
    const overIdx = list.findIndex((t) => t.id === over.id);
    if (overIdx !== -1 && overIdx !== oldIdx) list = arrayMove(list, oldIdx, overIdx);
    const newIdx = list.findIndex((t) => t.id === id);
    const unchanged = newIdx === oldIdx && col === dragOrigin.current;
    if (unchanged) return;

    const position = positionBetween(list[newIdx - 1]?.position ?? null, list[newIdx + 1]?.position ?? null);
    setTasks((ts) => ts.map((t) => (t.id === id ? { ...t, position } : t)));
    try {
      const saved = await api<TaskDTO>(`/tasks/${id}/move`, {
        method: "POST",
        ...json({ columnId: col, afterTaskId: list[newIdx - 1]?.id ?? null }),
      });
      setTasks((ts) => ts.map((t) => (t.id === id ? saved : t)));
    } catch {
      load(); // server rejected the move: resync
    }
  }

  async function addTask(columnId: string, title: string) {
    const t = await api<TaskDTO>(`/boards/${bid}/tasks`, { method: "POST", ...json({ columnId, title }) });
    setTasks((ts) => [...ts.filter((x) => x.id !== t.id), t]);
  }

  async function save(id: string, patch: UpdateTaskInput) {
    const t = await api<TaskDTO>(`/tasks/${id}`, { method: "PATCH", ...json(patch) });
    setTasks((ts) => ts.map((x) => (x.id === id ? t : x)));
  }

  async function remove(id: string) {
    await api(`/tasks/${id}`, { method: "DELETE" });
    setTasks((ts) => ts.filter((t) => t.id !== id));
    setOpenId(null);
  }

  if (!board) return <Masthead meta={["Loading board…"]} />;

  const active = tasks.find((t) => t.id === activeId);
  const open = tasks.find((t) => t.id === openId);
  const done = board.columns.length ? columns.get(board.columns[board.columns.length - 1]!.id)?.length ?? 0 : 0;

  return (
    <>
      <Masthead
        meta={[
          <a key="ws" href={`/w/${board.workspace.id}`}>
            {board.workspace.name}
          </a>,
          `${tasks.length} tickets`,
          `${done} shipped`,
          board.workspace.role,
        ]}
        right={
          <div className="presence" aria-label="People on this board">
            <span className="caps dim" title={live ? "Connected" : "Reconnecting"}>
              {live ? "● Live" : "○ Offline"}
            </span>
            {online.map((u) => (
              <span key={u.id} className={`stamp${u.id !== me ? " stamp--live" : ""}`} title={u.name}>
                {u.initials}
              </span>
            ))}
          </div>
        }
      />
      <div className="board-head">
        <h1>{board.name}</h1>
        <span className="tally caps">
          {canEdit ? "Drag tickets between columns · click to open" : "Read-only: you are a viewer"}
        </span>
      </div>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={() => {
          setActiveId(null);
          load();
        }}
      >
        <div className="board">
          {board.columns.map((c, i) => (
            <Column
              key={c.id}
              column={c}
              index={i}
              tasks={columns.get(c.id) ?? []}
              wsKey={board.workspace.key}
              flashId={flashId}
              canEdit={canEdit}
              onOpen={setOpenId}
              onAdd={addTask}
            />
          ))}
        </div>
        <DragOverlay dropAnimation={{ duration: 160, easing: "cubic-bezier(.2,.8,.2,1)" }}>
          {active ? <TicketCard task={active} wsKey={board.workspace.key} lifted /> : null}
        </DragOverlay>
      </DndContext>
      {open && (
        <TicketDrawer
          task={open}
          wsKey={board.workspace.key}
          members={board.members}
          canEdit={canEdit}
          onClose={() => setOpenId(null)}
          onSave={(p) => save(open.id, p)}
          onDelete={() => remove(open.id)}
        />
      )}
    </>
  );
}

export default function Page() {
  return (
    <WakeGate>
      <Board />
    </WakeGate>
  );
}
