"use client";
/**
 * Ticket types and the Epic → Feature → User story → Task / Bug tree: type tags, the
 * type and parent pickers, roll-up progress bars and the Hierarchy view.
 */
import {
  ancestorsOf,
  childrenOf,
  PARENT_TYPES,
  TASK_TYPES,
  ticketRef,
  TYPE_LABEL,
  type ColumnDTO,
  type TaskDTO,
  type TaskType,
} from "@taskflow/shared";
import { Fragment, useMemo, useState } from "react";
import { PRIO_LABEL } from "./Board";
import { Avatar, Chev, Dropdown, MenuHead, MenuItem, MenuSep } from "./ui";

const GLYPH: Record<TaskType, string> = { EPIC: "◆", FEATURE: "▲", STORY: "■", TASK: "□", BUG: "✕" };
const SHORT: Record<TaskType, string> = { EPIC: "Epic", FEATURE: "Feature", STORY: "Story", TASK: "Task", BUG: "Bug" };

export function TypeTag({ type, long }: { type: TaskType; long?: boolean }) {
  if (!GLYPH[type]) return null; // a ticket from an API without types yet
  return (
    <span className="ttype" data-t={type} title={TYPE_LABEL[type]}>
      <span aria-hidden>{GLYPH[type]}</span>
      {long ? TYPE_LABEL[type] : SHORT[type]}
    </span>
  );
}

export function TypeMenu({ value, onChange, disabled }: { value: TaskType; onChange: (t: TaskType) => void; disabled?: boolean }) {
  return (
    <Dropdown
      label={`Type: ${TYPE_LABEL[value]}`}
      block
      buttonClass="pick"
      disabled={disabled}
      button={
        <>
          <TypeTag type={value} long />
          {!disabled && <Chev />}
        </>
      }
    >
      <MenuHead>Ticket type</MenuHead>
      {TASK_TYPES.map((t) => (
        <MenuItem key={t} checked={t === value} onSelect={() => t !== value && onChange(t)}>
          <TypeTag type={t} long />
        </MenuItem>
      ))}
    </Dropdown>
  );
}

/** Picks the Epic, Feature or Story a ticket of `type` belongs to. */
export function ParentMenu({
  type,
  value,
  tasks,
  projectKey,
  selfId,
  onChange,
  disabled,
}: {
  type: TaskType;
  value: string | null;
  tasks: TaskDTO[];
  projectKey: string;
  selfId?: string;
  onChange: (parentId: string | null) => void;
  disabled?: boolean;
}) {
  const [q, setQ] = useState("");
  const allowed = PARENT_TYPES[type] ?? [];
  const current = tasks.find((t) => t.id === value) ?? null;
  const options = tasks
    .filter((t) => t.id !== selfId && allowed.includes(t.type))
    .filter((t) => !q || `${ticketRef(projectKey, t.number)} ${t.title}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => a.number - b.number);
  const none = allowed.length === 0;
  return (
    <Dropdown
      label={current ? `Parent: ${current.title}` : "No parent"}
      block
      buttonClass="pick"
      menuClass="menu--wide"
      disabled={disabled || none}
      button={
        <>
          <span className="parent-pick">
            {current ? (
              <>
                <TypeTag type={current.type} />
                <span className="parent-pick__title">{current.title}</span>
              </>
            ) : (
              <span className="dim">{none ? "Top level" : "None"}</span>
            )}
          </span>
          {!disabled && !none && <Chev />}
        </>
      }
    >
      <MenuHead>
        Belongs to {allowed.map((t) => TYPE_LABEL[t].toLowerCase()).join(" or ")}
      </MenuHead>
      <input className="input" style={{ margin: "0 8px 6px", width: "auto" }} placeholder="Find by title or number" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      {options.slice(0, 60).map((t) => (
        <MenuItem key={t.id} checked={t.id === value} onSelect={() => onChange(t.id)}>
          <TypeTag type={t.type} />
          <span className="tabnum dim">{ticketRef(projectKey, t.number)}</span>
          <span style={{ flex: 1 }}>{t.title}</span>
        </MenuItem>
      ))}
      {options.length === 0 && <div className="dim" style={{ padding: "6px 10px" }}>No {allowed.map((t) => TYPE_LABEL[t].toLowerCase()).join(" or ")} yet.</div>}
      <MenuSep />
      <MenuItem checked={!value} onSelect={() => onChange(null)}>
        No parent
      </MenuItem>
    </Dropdown>
  );
}

export function Progress({ done, total, wide }: { done: number; total: number; wide?: boolean }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <span className={`prog${wide ? " prog--wide" : ""}`} title={`${done} of ${total} done`}>
      <span className="prog__bar" aria-hidden>
        <i style={{ width: `${pct}%` }} />
      </span>
      <span className="tabnum">
        {done}/{total}
      </span>
    </span>
  );
}

/** "◆ RLY-001 Epic title › ▲ RLY-004 Feature title": the chain above a ticket. */
export function Breadcrumb({ task, tasks, projectKey, onOpen }: { task: TaskDTO; tasks: TaskDTO[]; projectKey: string; onOpen: (id: string) => void }) {
  const chain = ancestorsOf(task, tasks);
  if (!chain.length) return null;
  return (
    <nav className="tcrumb" aria-label="Belongs to">
      {chain.map((p, i) => (
        <span key={p.id} className="tcrumb__item">
          {i > 0 && <span className="dim">›</span>}
          <button type="button" onClick={() => onOpen(p.id)} title={`${TYPE_LABEL[p.type]} ${ticketRef(projectKey, p.number)}`}>
            <TypeTag type={p.type} />
            <span className="tcrumb__title">{p.title}</span>
          </button>
        </span>
      ))}
    </nav>
  );
}

// ---------- Hierarchy view ----------

interface Row {
  task: TaskDTO;
  depth: number;
}

export function HierarchyView({
  tasks,
  columns,
  projectKey,
  doneColumn,
  progress,
  onOpen,
}: {
  tasks: TaskDTO[];
  columns: ColumnDTO[];
  projectKey: string;
  doneColumn: string | null;
  progress: Map<string, { done: number; total: number }>;
  onOpen: (id: string) => void;
}) {
  const kids = useMemo(() => {
    const m = childrenOf(tasks);
    const order = (a: TaskDTO, b: TaskDTO) => TASK_TYPES.indexOf(a.type) - TASK_TYPES.indexOf(b.type) || a.number - b.number;
    m.forEach((list) => list.sort(order));
    return m;
  }, [tasks]);
  const ids = useMemo(() => new Set(tasks.map((t) => t.id)), [tasks]);
  // Top level: epics first, then anything else that has no parent (or whose parent is gone).
  const roots = useMemo(() => {
    const top = tasks.filter((t) => !t.parentId || !ids.has(t.parentId));
    return { epics: top.filter((t) => t.type === "EPIC").sort((a, b) => a.number - b.number), loose: top.filter((t) => t.type !== "EPIC").sort((a, b) => TASK_TYPES.indexOf(a.type) - TASK_TYPES.indexOf(b.type) || a.number - b.number) };
  }, [tasks, ids]);
  const [open, setOpen] = useState<Set<string>>(() => new Set(tasks.filter((t) => t.type === "EPIC" || t.type === "FEATURE").map((t) => t.id)));
  const [q, setQ] = useState("");
  const colName = useMemo(() => new Map(columns.map((c) => [c.id, c.name])), [columns]);

  // When searching, show matches and everything above them.
  const matches = useMemo(() => {
    if (!q.trim()) return null;
    const needle = q.toLowerCase();
    const keep = new Set<string>();
    for (const t of tasks) {
      if (`${ticketRef(projectKey, t.number)} ${t.title}`.toLowerCase().includes(needle)) {
        keep.add(t.id);
        ancestorsOf(t, tasks).forEach((a) => keep.add(a.id));
      }
    }
    return keep;
  }, [q, tasks, projectKey]);

  const rows: Row[] = [];
  const walk = (t: TaskDTO, depth: number, seen: Set<string>) => {
    if (seen.has(t.id) || (matches && !matches.has(t.id))) return;
    seen.add(t.id);
    rows.push({ task: t, depth });
    if (matches || open.has(t.id)) for (const c of kids.get(t.id) ?? []) walk(c, depth + 1, seen);
  };
  const seen = new Set<string>();
  roots.epics.forEach((t) => walk(t, 0, seen));
  const looseStart = rows.length;
  roots.loose.forEach((t) => walk(t, 0, seen));

  const toggle = (id: string) => setOpen((s) => (s.has(id) ? (s.delete(id), new Set(s)) : new Set(s).add(id)));
  const expandAll = () => setOpen(new Set(tasks.filter((t) => kids.has(t.id)).map((t) => t.id)));
  const collapseAll = () => setOpen(new Set());

  if (!tasks.length) return <div className="empty" style={{ margin: "0 28px" }}>No tickets yet. Create an Epic, then add Features, User stories and Tasks under it.</div>;

  return (
    <div className="tree-wrap">
      <div className="tree-tools">
        <input className="input" style={{ maxWidth: 320 }} placeholder="Find a ticket by title or number" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a ticket" />
        <span style={{ display: "flex", gap: 6 }}>
          <button className="btn btn--sm" onClick={expandAll} disabled={!!matches}>
            Expand all
          </button>
          <button className="btn btn--sm" onClick={collapseAll} disabled={!!matches}>
            Collapse all
          </button>
        </span>
      </div>
      <table className="ledger-table tree" role="treegrid" aria-label="Tickets by Epic, Feature and User story">
        <thead>
          <tr>
            <th>Ticket</th>
            <th>Status</th>
            <th>Progress</th>
            <th>Priority</th>
            <th>Owner</th>
            <th>Due</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ task: t, depth }, i) => {
            const has = kids.has(t.id);
            const isOpen = !!matches || open.has(t.id);
            const p = progress.get(t.id);
            const done = t.columnId === doneColumn;
            return (
              <Fragment key={t.id}>
                {i === looseStart && looseStart > 0 && roots.loose.length > 0 && (
                  <tr className="tree__group">
                    <td colSpan={6}>Not in an epic</td>
                  </tr>
                )}
                <tr className={`tree__row tree__row--${t.type.toLowerCase()}${done ? " tree__row--done" : ""}`} aria-level={depth + 1} aria-expanded={has ? isOpen : undefined}>
                  <td>
                    <span className="tree__cell" style={{ paddingLeft: depth * 22 }}>
                      {has ? (
                        <button className="tree__toggle" onClick={() => toggle(t.id)} aria-label={isOpen ? `Collapse ${t.title}` : `Expand ${t.title}`} disabled={!!matches}>
                          {isOpen ? "▾" : "▸"}
                        </button>
                      ) : (
                        <span className="tree__toggle tree__toggle--leaf" aria-hidden />
                      )}
                      <TypeTag type={t.type} />
                      <span className="tabnum dim">{ticketRef(projectKey, t.number)}</span>
                      <button className="tree__title" onClick={() => onOpen(t.id)}>
                        {t.title}
                      </button>
                    </span>
                  </td>
                  <td>
                    <span className={done ? "pill pill--ink" : "pill"}>{colName.get(t.columnId) ?? "?"}</span>
                  </td>
                  <td>{p ? <Progress done={p.done} total={p.total} /> : <span className="dim">·</span>}</td>
                  <td>
                    <span className="prio-btn" data-p={t.priority}>
                      {PRIO_LABEL[t.priority]}
                    </span>
                  </td>
                  <td>{t.assignee ? <Avatar user={t.assignee} size="sm" title={t.assignee.name} /> : <span className="dim">·</span>}</td>
                  <td className="tabnum">{t.dueDate ? t.dueDate.slice(0, 10) : <span className="dim">·</span>}</td>
                </tr>
              </Fragment>
            );
          })}
          {rows.length === 0 && (
            <tr>
              <td colSpan={6} className="dim">
                Nothing matches “{q}”.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
