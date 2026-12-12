"use client";
import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { arrayMove, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import {
  canParent,
  childrenOf,
  doneColumnId,
  positionBetween,
  PRIORITIES,
  rollup,
  TASK_TYPES,
  TYPE_LABEL,
  WS,
  type ColumnDTO,
  type Priority,
  type TaskType,
  type PresenceDTO,
  type ProjectDTO,
  type TaskDTO,
  type UpdateTaskInput,
  type UserDTO,
} from "@taskflow/shared";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AssigneeMenu, Column, PRIO_LABEL, TicketCard } from "@/components/Board";
import { Dashboard } from "@/components/Dashboard";
import { HierarchyView, ParentMenu, TypeTag } from "@/components/Hierarchy";
import { Shell, Topbar, useApp } from "@/components/Shell";
import { TicketDrawer } from "@/components/TicketDrawer";
import { Avatar, Chev, Dropdown, ErrorPanel, Loading, MenuHead, MenuItem, MenuSep, Modal, Toasts, useToast } from "@/components/ui";
import { ApiError, api, errorMessage, json, session } from "@/lib/api";

const byPos = (a: TaskDTO, b: TaskDTO) => a.position - b.position;
type View = "board" | "tree" | "dash";

export default function ProjectPage() {
  return (
    <Suspense>
      <Loader />
    </Suspense>
  );
}

/** Loads the project first: the shell needs to know which organisation it belongs to. */
function Loader() {
  const { projectId } = useParams<{ projectId: string }>();
  const router = useRouter();
  const [project, setProject] = useState<ProjectDTO | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    try {
      setProject(await api<ProjectDTO>(`/projects/${projectId}`));
      setError(null);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.status === 403)) setMissing(true);
      else setError(e);
    }
  }, [projectId]);

  useEffect(() => {
    if (!session.get()) router.replace(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
    else void load();
  }, [load, router]);

  if (missing)
    return (
      <Toasts>
        <div className="center">
          <div className="wake__box">
            <div className="caps dim">404 / not on file</div>
            <h1 className="title">No such project</h1>
            <p>It was deleted, made private, or you were removed from it.</p>
            <Link className="btn btn--ink" href="/">
              Back to your projects
            </Link>
          </div>
        </div>
      </Toasts>
    );
  if (error) return <ErrorPanel error={error} onRetry={load} />;
  if (!project) return <Loading page label="Loading board" />;
  return (
    <Shell orgId={project.orgId} projectId={project.id}>
      <BoardView initial={project} />
    </Shell>
  );
}

function BoardView({ initial }: { initial: ProjectDTO }) {
  const { socket, me } = useApp();
  const toast = useToast();
  const router = useRouter();
  const search = useSearchParams();
  const [project, setProject] = useState(initial);
  const [tasks, setTasks] = useState(initial.tasks);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [online, setOnline] = useState<UserDTO[]>([]);
  const [who, setWho] = useState<string>("all"); // all | me | none | <userId>
  const [prio, setPrio] = useState<Priority | "all">("all");
  const [typeF, setTypeF] = useState<TaskType | "all">("all");
  const [epicF, setEpicF] = useState<string>("all");
  const [creating, setCreating] = useState<null | { type?: TaskType; parentId?: string | null }>(null);
  const dragOrigin = useRef<string | null>(null);
  const openId = search.get("ticket");
  const view: View = search.get("view") === "tree" ? "tree" : search.get("view") === "dash" ? "dash" : "board";
  const id = project.id;

  useEffect(() => {
    setProject(initial);
    setTasks(initial.tasks);
  }, [initial]);

  const refetch = useCallback(async () => {
    try {
      const p = await api<ProjectDTO>(`/projects/${id}`);
      setProject(p);
      setTasks(p.tasks);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        toast("You no longer have access to this project", { err: true });
        router.replace("/");
      }
    }
  }, [id, router, toast]);

  // ---- Real-time ----
  useEffect(() => {
    if (!socket) return;
    const flash = (tid: string) => {
      setFlashId(tid);
      setTimeout(() => setFlashId((f) => (f === tid ? null : f)), 900);
    };
    const upsert = (t: TaskDTO) => {
      setTasks((ts) => (ts.some((x) => x.id === t.id) ? ts.map((x) => (x.id === t.id ? t : x)) : [...ts, t]));
      flash(t.id);
    };
    const onDeleted = ({ id: tid }: { id: string }) => setTasks((ts) => ts.filter((t) => t.id !== tid));
    const onColumn = (c: ColumnDTO) => setProject((p) => (p.columns.some((x) => x.id === c.id) ? p : { ...p, columns: [...p.columns, c] }));
    const onPresence = (p: PresenceDTO) => p.projectId === id && setOnline(p.users);
    const onAccess = (a: { projectId?: string; deleted?: boolean }) => (!a.projectId || a.projectId === id) && void refetch();
    const onConnect = () => {
      socket.emit(WS.JOIN_PROJECT, id);
      void refetch(); // catch up on anything missed while disconnected
    };
    socket.on("connect", onConnect);
    socket.on(WS.TASK_CREATED, upsert);
    socket.on(WS.TASK_UPDATED, upsert);
    socket.on(WS.TASK_MOVED, upsert);
    socket.on(WS.TASK_DELETED, onDeleted);
    socket.on(WS.COLUMN_CREATED, onColumn);
    socket.on(WS.PRESENCE, onPresence);
    socket.on(WS.ACCESS_CHANGED, onAccess);
    // The socket may have connected before these listeners were attached.
    if (socket.connected) onConnect();
    return () => {
      socket.emit(WS.LEAVE_PROJECT, id);
      socket.off("connect", onConnect);
      socket.off(WS.TASK_CREATED, upsert);
      socket.off(WS.TASK_UPDATED, upsert);
      socket.off(WS.TASK_MOVED, upsert);
      socket.off(WS.TASK_DELETED, onDeleted);
      socket.off(WS.COLUMN_CREATED, onColumn);
      socket.off(WS.PRESENCE, onPresence);
      socket.off(WS.ACCESS_CHANGED, onAccess);
    };
  }, [socket, id, refetch]);

  // ---- Hierarchy ----
  const doneCol = useMemo(() => doneColumnId(project.columns), [project.columns]);
  const progress = useMemo(() => rollup(tasks, doneCol), [tasks, doneCol]);
  const byId = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  const parentOf = useCallback((t: TaskDTO) => (t.parentId ? byId.get(t.parentId) ?? null : null), [byId]);
  const epics = useMemo(() => tasks.filter((t) => t.type === "EPIC").sort((a, b) => a.number - b.number), [tasks]);
  const inEpic = useMemo(() => {
    if (epicF === "all") return null;
    const kids = childrenOf(tasks);
    const keep = new Set<string>([epicF]);
    const stack = [epicF];
    while (stack.length) for (const c of kids.get(stack.pop()!) ?? []) if (!keep.has(c.id)) (keep.add(c.id), stack.push(c.id));
    return keep;
  }, [tasks, epicF]);

  const visible = useMemo(
    () =>
      tasks.filter(
        (t) =>
          (who === "all" || (who === "me" ? t.assignee?.id === me.id : who === "none" ? !t.assignee : t.assignee?.id === who)) &&
          (prio === "all" || t.priority === prio) &&
          (typeF === "all" || t.type === typeF) &&
          (!inEpic || inEpic.has(t.id)),
      ),
    [tasks, who, prio, typeF, inEpic, me.id],
  );
  const columns = useMemo(() => {
    const map = new Map<string, TaskDTO[]>();
    project.columns.forEach((c) => map.set(c.id, []));
    visible.forEach((t) => map.get(t.columnId)?.push(t));
    map.forEach((list) => list.sort(byPos));
    return map;
  }, [project.columns, visible]);

  const canEdit = project.access.canEdit;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    // Touch: press and hold, so the page can still scroll.
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const columnOf = (x: string) => (project.columns.some((c) => c.id === x) ? x : tasks.find((t) => t.id === x)?.columnId ?? null);

  function onDragStart(e: DragStartEvent) {
    setActiveId(String(e.active.id));
    dragOrigin.current = tasks.find((t) => t.id === e.active.id)?.columnId ?? null;
    navigator.vibrate?.(8);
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
    const tid = String(active.id);
    const task = tasks.find((t) => t.id === tid);
    if (!over || !task) return;
    const col = task.columnId;
    // Order against every ticket in the column (filters hide some, the server sees them all).
    let list = tasks.filter((t) => t.columnId === col).sort(byPos);
    const oldIdx = list.findIndex((t) => t.id === tid);
    const overIdx = list.findIndex((t) => t.id === over.id);
    if (overIdx !== -1 && overIdx !== oldIdx) list = arrayMove(list, oldIdx, overIdx);
    const newIdx = list.findIndex((t) => t.id === tid);
    if (newIdx === oldIdx && col === dragOrigin.current) return;
    await move(tid, col, list[newIdx - 1]?.id ?? null, list[newIdx + 1]?.position ?? null);
  }

  async function move(tid: string, columnId: string, afterTaskId: string | null, nextPos?: number | null) {
    const prev = afterTaskId ? tasks.find((t) => t.id === afterTaskId)?.position ?? null : null;
    let next = nextPos;
    if (next === undefined) next = afterTaskId ? null : tasks.filter((t) => t.columnId === columnId && t.id !== tid).sort(byPos)[0]?.position ?? null;
    const position = positionBetween(prev, next ?? null);
    setTasks((ts) => ts.map((t) => (t.id === tid ? { ...t, columnId, position } : t)));
    try {
      const saved = await api<TaskDTO>(`/tasks/${tid}/move`, { method: "POST", ...json({ columnId, afterTaskId }) });
      setTasks((ts) => ts.map((t) => (t.id === tid ? saved : t)));
    } catch (e) {
      toast(errorMessage(e), { err: true });
      void refetch(); // server rejected the move: resync
    }
  }

  /** Drawer "Column" dropdown: drop at the bottom of the chosen column. */
  async function moveToColumn(tid: string, columnId: string) {
    const last = tasks.filter((t) => t.columnId === columnId && t.id !== tid).sort(byPos).at(-1);
    await move(tid, columnId, last?.id ?? null, null);
  }

  /** Returns whether it was created, so forms keep what was typed when it wasn't. */
  async function addTask(columnId: string, title: string, extra: UpdateTaskInput = {}): Promise<boolean> {
    try {
      const t = await api<TaskDTO>(`/projects/${id}/tasks`, { method: "POST", ...json({ columnId, title, ...extra }) });
      setTasks((ts) => (ts.some((x) => x.id === t.id) ? ts : [...ts, t]));
      return true;
    } catch (e) {
      toast(errorMessage(e), { err: true });
      return false;
    }
  }

  async function patch(tid: string, p: UpdateTaskInput) {
    const before = tasks.find((t) => t.id === tid);
    // Optimistic for the simple fields; assignee needs the user object, which the server returns.
    setTasks((ts) => ts.map((t) => (t.id === tid ? { ...t, ...(p.priority && { priority: p.priority }) } : t)));
    try {
      const t = await api<TaskDTO>(`/tasks/${tid}`, { method: "PATCH", ...json(p) });
      setTasks((ts) => ts.map((x) => (x.id === tid ? t : x)));
    } catch (e) {
      if (before) setTasks((ts) => ts.map((x) => (x.id === tid ? before : x)));
      toast(errorMessage(e), { err: true });
    }
  }

  async function remove(tid: string) {
    await api(`/tasks/${tid}`, { method: "DELETE" });
    setTasks((ts) => ts.filter((t) => t.id !== tid));
    closeTicket();
    toast("Ticket deleted");
  }

  const viewQs = view === "board" ? "" : `view=${view}`;
  const openTicket = (tid: string) => router.push(`/p/${id}?${viewQs ? `${viewQs}&` : ""}ticket=${tid}`, { scroll: false });
  const closeTicket = () => router.push(`/p/${id}${viewQs ? `?${viewQs}` : ""}`, { scroll: false });
  const setView = (v: View) => router.push(`/p/${id}${v === "board" ? "" : `?view=${v}`}`, { scroll: false });

  const active = tasks.find((t) => t.id === activeId);
  const open = tasks.find((t) => t.id === openId);
  const whoLabel = who === "all" ? "Everyone" : who === "me" ? "Mine" : who === "none" ? "Unassigned" : project.members.find((m) => m.user.id === who)?.user.name ?? "Someone";
  const filtered = who !== "all" || prio !== "all" || typeF !== "all" || epicF !== "all";
  const epicLabel = epicF === "all" ? "All" : byId.get(epicF)?.title ?? "All";

  return (
    <>
      <Topbar
        crumb={
          <>
            <Link href={`/o/${project.orgId}`}>{project.org.name}</Link>
            <span>/</span>
            <span>{project.key}</span>
            {project.visibility === "PRIVATE" && <span className="lock">Private</span>}
            {!canEdit && <span className="pill">Read-only</span>}
          </>
        }
        title={project.name}
      >
        <div className="presence" aria-label="People here now">
          <span className="av-stack">
            {online.map((u) => (
              <Avatar key={u.id} user={u} size="sm" title={`${u.name}${u.id === me.id ? " (you)" : ""} is here`} />
            ))}
          </span>
        </div>
        {view === "board" && (
        <>
        <Dropdown
          label={`Epic filter: ${epicLabel}`}
          buttonClass={`tool${epicF !== "all" ? " tool--on" : ""}`}
          menuClass="menu--wide"
          button={
            <>
              <span className="tool__k">Epic</span> <span className="tool__v">{epicLabel}</span> <Chev />
            </>
          }
        >
          <MenuHead>Show one epic and everything under it</MenuHead>
          <MenuItem checked={epicF === "all"} onSelect={() => setEpicF("all")}>
            All tickets
          </MenuItem>
          {epics.map((e) => (
            <MenuItem key={e.id} checked={epicF === e.id} onSelect={() => setEpicF(e.id)}>
              <TypeTag type="EPIC" /> <span style={{ flex: 1 }}>{e.title}</span>
            </MenuItem>
          ))}
          {epics.length === 0 && <div className="dim" style={{ padding: "6px 10px" }}>No epics yet.</div>}
        </Dropdown>
        <Dropdown
          label={`Type filter: ${typeF === "all" ? "any" : TYPE_LABEL[typeF]}`}
          buttonClass={`tool${typeF !== "all" ? " tool--on" : ""}`}
          button={
            <>
              <span className="tool__k">Type</span> {typeF === "all" ? "Any" : TYPE_LABEL[typeF]} <Chev />
            </>
          }
        >
          <MenuItem checked={typeF === "all"} onSelect={() => setTypeF("all")}>
            Any type
          </MenuItem>
          {TASK_TYPES.map((t) => (
            <MenuItem key={t} checked={typeF === t} onSelect={() => setTypeF(t)}>
              <TypeTag type={t} long />
            </MenuItem>
          ))}
        </Dropdown>
        <Dropdown
          label={`Assignee filter: ${whoLabel}`}
          button={
            <>
              <span className="tool__k">Who</span> {whoLabel} <Chev />
            </>
          }
          buttonClass={`tool${who !== "all" ? " tool--on" : ""}`}
        >
          <MenuHead>Show tickets for</MenuHead>
          <MenuItem checked={who === "all"} onSelect={() => setWho("all")}>
            Everyone
          </MenuItem>
          <MenuItem checked={who === "me"} onSelect={() => setWho("me")}>
            <Avatar user={me} size="sm" /> Assigned to me
          </MenuItem>
          <MenuItem checked={who === "none"} onSelect={() => setWho("none")}>
            <Avatar user={null} size="sm" /> Unassigned
          </MenuItem>
          <MenuSep />
          {project.members
            .filter((m) => m.user.id !== me.id)
            .map((m) => (
              <MenuItem key={m.user.id} checked={who === m.user.id} onSelect={() => setWho(m.user.id)}>
                <Avatar user={m.user} size="sm" /> {m.user.name}
              </MenuItem>
            ))}
        </Dropdown>
        <Dropdown
          label={`Priority filter: ${prio}`}
          buttonClass={`tool${prio !== "all" ? " tool--on" : ""}`}
          button={
            <>
              <span className="tool__k">Priority</span> {prio === "all" ? "Any" : PRIO_LABEL[prio]} <Chev />
            </>
          }
        >
          <MenuItem checked={prio === "all"} onSelect={() => setPrio("all")}>
            Any priority
          </MenuItem>
          {[...PRIORITIES].reverse().map((p) => (
            <MenuItem key={p} checked={prio === p} onSelect={() => setPrio(p)}>
              {PRIO_LABEL[p]}
            </MenuItem>
          ))}
        </Dropdown>
        {filtered && (
          <button
            className="btn btn--ghost btn--sm"
            onClick={() => {
              setWho("all");
              setPrio("all");
              setTypeF("all");
              setEpicF("all");
            }}
          >
            Clear
          </button>
        )}
        </>
        )}
        {project.access.canManage && (
          <Link className="icon-btn" href={`/p/${id}/settings`} aria-label="Project settings" title="Project settings">
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
              <path d="M2 4h12M2 8h12M2 12h12" stroke="currentColor" strokeWidth="1.5" />
              <rect x="9" y="2.5" width="3" height="3" fill="var(--card)" stroke="currentColor" />
              <rect x="4" y="6.5" width="3" height="3" fill="var(--card)" stroke="currentColor" />
              <rect x="10" y="10.5" width="3" height="3" fill="var(--card)" stroke="currentColor" />
            </svg>
          </Link>
        )}
        {canEdit && (
          <button className="btn btn--signal" onClick={() => setCreating({})}>
            + New ticket
          </button>
        )}
      </Topbar>

      <div className="viewbar">
        <nav className="viewtabs" role="tablist" aria-label="Project views">
          {(
            [
              ["board", "Board"],
              ["tree", "Hierarchy"],
              ["dash", "Dashboard"],
            ] as const
          ).map(([v, label]) => (
            <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}>
              {label}
            </button>
          ))}
        </nav>
        <span className="caps dim viewbar__hint">
          {view === "board"
            ? canEdit
              ? "Drag tickets between columns · hold to drag on touch · click to open"
              : "Read-only: your role can view this project"
            : view === "tree"
              ? "Epic → Feature → User story → Task / Bug"
              : "Charts update as tickets move"}
        </span>
        <span className="caps dim tabnum">
          {view === "board" && filtered ? `${visible.length} of ${tasks.length}` : tasks.length} tickets
        </span>
      </div>

      {view === "tree" && (
        <HierarchyView tasks={tasks} columns={project.columns} projectKey={project.key} doneColumn={doneCol} progress={progress} onOpen={openTicket} />
      )}
      {view === "dash" && <Dashboard project={project} tasks={tasks} doneColumn={doneCol} progress={progress} onOpen={openTicket} />}

      {view === "board" && (
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={() => {
          setActiveId(null);
          void refetch();
        }}
      >
        <div className="board">
          {project.columns.map((c, i) => (
            <Column
              key={c.id}
              column={c}
              index={i}
              tasks={columns.get(c.id) ?? []}
              projectKey={project.key}
              members={project.members}
              flashId={flashId}
              canEdit={canEdit}
              onOpen={openTicket}
              onAdd={(cid, title) => addTask(cid, title)}
              onPatch={(tid, p) => void patch(tid, p)}
              parentOf={parentOf}
              progress={progress}
            />
          ))}
          {project.access.canManage && <AddColumn projectId={id} />}
        </div>
        <DragOverlay dropAnimation={{ duration: 160, easing: "cubic-bezier(.2,.8,.2,1)" }}>
          {active ? <TicketCard task={active} projectKey={project.key} members={project.members} canEdit={false} lifted parent={parentOf(active)} progress={progress.get(active.id)} /> : null}
        </DragOverlay>
      </DndContext>
      )}

      {open && (
        <TicketDrawer
          key={open.id}
          task={open}
          project={project}
          tasks={tasks}
          progress={progress.get(open.id)}
          socket={socket}
          onClose={closeTicket}
          onOpen={openTicket}
          onPatch={(p) => patch(open.id, p)}
          onMove={(cid) => moveToColumn(open.id, cid)}
          onDelete={() => remove(open.id)}
          onAddChild={(type, title) => addTask(project.columns[0]!.id, title, { type, parentId: open.id })}
        />
      )}
      {creating && (
        <NewTicketModal
          project={project}
          tasks={tasks}
          initial={creating}
          onClose={() => setCreating(null)}
          onCreate={async (columnId, title, extra) => {
            if (await addTask(columnId, title, extra)) setCreating(null);
          }}
        />
      )}
    </>
  );
}

function AddColumn({ projectId }: { projectId: string }) {
  const [name, setName] = useState("");
  const [wip, setWip] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  return (
    <section className="col" style={{ background: "transparent" }}>
      <form
        className="col__body"
        style={{ gap: 8 }}
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim() || busy) return;
          setBusy(true);
          try {
            await api(`/projects/${projectId}/columns`, { method: "POST", ...json({ name: name.trim(), wipLimit: wip ? Number(wip) : null }) });
            setName("");
            setWip("");
          } catch (x) {
            toast(errorMessage(x), { err: true });
          } finally {
            setBusy(false);
          }
        }}
      >
        <span className="caps dim">New column</span>
        <input className="input" placeholder="Name, e.g. QA" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="input" placeholder="WIP limit (optional)" inputMode="numeric" value={wip} onChange={(e) => setWip(e.target.value.replace(/\D/g, ""))} />
        <button className="btn btn--dashed btn--sm" disabled={!name.trim() || busy} aria-busy={busy}>
          {busy ? "Adding…" : "+ Add column"}
        </button>
      </form>
    </section>
  );
}

function NewTicketModal({
  project,
  tasks,
  initial,
  onClose,
  onCreate,
}: {
  project: ProjectDTO;
  tasks: TaskDTO[];
  initial: { type?: TaskType; parentId?: string | null };
  onClose: () => void;
  onCreate: (columnId: string, title: string, extra: UpdateTaskInput) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState("");
  const [type, setType] = useState<TaskType>(initial.type ?? "TASK");
  const [parentId, setParentId] = useState<string | null>(initial.parentId ?? null);
  const [columnId, setColumnId] = useState(project.columns[0]?.id ?? "");
  const [priority, setPriority] = useState<Priority>("MEDIUM");
  const [assigneeId, setAssigneeId] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const column = project.columns.find((c) => c.id === columnId);
  const assignee = project.members.find((m) => m.user.id === assigneeId)?.user ?? null;

  return (
    <Modal title="New ticket" onClose={onClose}>
      <form
        style={{ display: "grid", gap: 16 }}
        onSubmit={async (e) => {
          e.preventDefault();
          if (!title.trim() || busy) return;
          setBusy(true);
          try {
            await onCreate(columnId, title.trim(), { priority, assigneeId, description, type, parentId });
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="field">
          <label htmlFor="t-title">Title</label>
          <input id="t-title" className="input" autoFocus required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What needs doing?" />
        </div>
        <div className="field">
          <span className="label">Type</span>
          <div className="seg seg--types" role="group" aria-label="Ticket type">
            {TASK_TYPES.map((t) => (
              <button
                type="button"
                key={t}
                aria-pressed={type === t}
                onClick={() => {
                  setType(t);
                  // Keep the parent only if it can still hold this type.
                  const p = tasks.find((x) => x.id === parentId);
                  if (p && !canParent(p.type, t)) setParentId(null);
                }}
              >
                {TYPE_LABEL[t]}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <span className="label">Belongs to</span>
          <ParentMenu type={type} value={parentId} tasks={tasks} projectKey={project.key} onChange={setParentId} />
        </div>
        <div className="grid2">
          <div className="field">
            <span className="label">Column</span>
            <Dropdown label="Column" block buttonClass="pick" button={<>{column?.name}<Chev /></>}>
              {project.columns.map((c) => (
                <MenuItem key={c.id} checked={c.id === columnId} onSelect={() => setColumnId(c.id)}>
                  {c.name}
                </MenuItem>
              ))}
            </Dropdown>
          </div>
          <div className="field">
            <span className="label">Assignee</span>
            <AssigneeMenu wide value={assignee} members={project.members} onChange={setAssigneeId} />
          </div>
        </div>
        <div className="field">
          <span className="label">Priority</span>
          <div className="seg">
            {PRIORITIES.map((p) => (
              <button type="button" key={p} data-p={p} aria-pressed={priority === p} onClick={() => setPriority(p)}>
                {PRIO_LABEL[p]}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <label htmlFor="t-desc">Notes</label>
          <textarea id="t-desc" className="textarea" value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn--signal" disabled={busy} aria-busy={busy}>
            {busy ? "Creating…" : "Create ticket"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
