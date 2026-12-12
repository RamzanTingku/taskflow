"use client";
import { useDroppable } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { PRIORITIES, ticketRef, type ColumnDTO, type Priority, type ProjectMemberDTO, type TaskDTO, type UpdateTaskInput } from "@taskflow/shared";
import { useState } from "react";
import { Progress, TypeTag } from "./Hierarchy";
import { Avatar, Chev, Dropdown, MenuHead, MenuItem, MenuSep } from "./ui";

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
export const PRIO_LABEL: Record<Priority, string> = { LOW: "Low", MEDIUM: "Medium", HIGH: "High", URGENT: "Urgent" };

function dueLabel(iso: string | null) {
  if (!iso) return null;
  const d = new Date(iso);
  const days = Math.ceil((d.getTime() - Date.now()) / 86_400_000);
  const text = `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}`;
  return { text: days < 0 ? `${text} late` : days === 0 ? "today" : text, soon: days <= 2 };
}

export interface CardProps {
  task: TaskDTO;
  projectKey: string;
  members: ProjectMemberDTO[];
  canEdit: boolean;
  onPatch?: (patch: UpdateTaskInput) => void;
  onOpen?: () => void;
  flash?: boolean;
  lifted?: boolean;
  /** The Epic, Feature or Story it belongs to. */
  parent?: TaskDTO | null;
  /** Roll-up of the tickets under it, when it has any. */
  progress?: { done: number; total: number };
}

export function PriorityMenu({ value, onChange, disabled }: { value: Priority; onChange: (p: Priority) => void; disabled?: boolean }) {
  return (
    <Dropdown
      label={`Priority: ${PRIO_LABEL[value]}`}
      buttonClass="prio-btn"
      buttonAttrs={{ "data-p": value }}
      disabled={disabled}
      button={
        <>
          {PRIO_LABEL[value]} {!disabled && <Chev />}
        </>
      }
    >
      <MenuHead>Priority</MenuHead>
      {[...PRIORITIES].reverse().map((p) => (
        <MenuItem key={p} checked={p === value} onSelect={() => onChange(p)}>
          <span style={{ width: 7, alignSelf: "stretch", background: p === "URGENT" ? "var(--signal)" : p === "HIGH" ? "var(--ink)" : p === "MEDIUM" ? "var(--ink-3)" : "transparent", border: p === "LOW" ? "1px dashed currentColor" : 0 }} />
          {PRIO_LABEL[p]}
        </MenuItem>
      ))}
    </Dropdown>
  );
}

export function AssigneeMenu({
  value,
  members,
  onChange,
  disabled,
  wide,
}: {
  value: TaskDTO["assignee"];
  members: ProjectMemberDTO[];
  onChange: (userId: string | null) => void;
  disabled?: boolean;
  wide?: boolean;
}) {
  const [q, setQ] = useState("");
  const list = members.filter((m) => m.user.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <Dropdown
      label={value ? `Assigned to ${value.name}` : "Unassigned"}
      buttonClass={wide ? "pick" : "av-btn"}
      menuClass="menu--right"
      disabled={disabled}
      block={wide}
      button={
        wide ? (
          <>
            <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <Avatar user={value} size="sm" />
              {value?.name ?? "Unassigned"}
            </span>
            <Chev />
          </>
        ) : (
          <Avatar user={value} size="sm" />
        )
      }
    >
      <MenuHead>Assign to</MenuHead>
      {members.length > 6 && (
        <input className="input" style={{ margin: "0 8px 6px", width: "auto" }} placeholder="Filter people" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      )}
      {list.map((m) => (
        <MenuItem key={m.user.id} checked={value?.id === m.user.id} onSelect={() => onChange(m.user.id)}>
          <Avatar user={m.user} size="sm" />
          <span style={{ flex: 1 }}>{m.user.name}</span>
          <span className="caps" style={{ fontSize: 9, opacity: 0.7 }}>
            {m.projectRole ?? m.orgRole}
          </span>
        </MenuItem>
      ))}
      <MenuSep />
      <MenuItem checked={!value} onSelect={() => onChange(null)}>
        <Avatar user={null} size="sm" /> Unassigned
      </MenuItem>
    </Dropdown>
  );
}

export function TicketCard({ task, projectKey, members, canEdit, onPatch, onOpen, flash, lifted, parent, progress }: CardProps) {
  const due = dueLabel(task.dueDate);
  return (
    <article
      className={`ticket${lifted ? " ticket--lifted" : ""}${flash ? " ticket--flash" : ""}`}
      data-p={task.priority}
      data-t={task.type}
      onClick={onOpen}
      onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && onOpen?.()}
      aria-label={`${ticketRef(projectKey, task.number)} ${task.title}`}
    >
      <div className="ticket__top">
        <span className="ticket__ref tabnum">
          <TypeTag type={task.type} /> {ticketRef(projectKey, task.number)}
        </span>
        <PriorityMenu value={task.priority} disabled={!canEdit || !onPatch} onChange={(priority) => onPatch?.({ priority })} />
      </div>
      <h3 className="ticket__title">{task.title}</h3>
      {(parent || progress) && (
        <div className="ticket__tree">
          {parent && (
            <span className="ticket__parent" title={`Part of ${ticketRef(projectKey, parent.number)} ${parent.title}`}>
              ↳ {parent.title}
            </span>
          )}
          {progress && <Progress done={progress.done} total={progress.total} />}
        </div>
      )}
      <div className="ticket__foot">
        <span className="ticket__tags">
          {task.labels.slice(0, 3).map((l) => (
            <span key={l}>#{l}</span>
          ))}
          {due && <span className={due.soon ? "due--soon" : ""}>⏱ {due.text}</span>}
        </span>
        {task.attachmentCount > 0 && (
          <span className="meta" title={`${task.attachmentCount} attachments`}>
            ⎘ {task.attachmentCount}
          </span>
        )}
        {task.commentCount > 0 && (
          <span className="meta" title={`${task.commentCount} comments`}>
            ¶ {task.commentCount}
          </span>
        )}
        <AssigneeMenu value={task.assignee} members={members} disabled={!canEdit || !onPatch} onChange={(assigneeId) => onPatch?.({ assigneeId })} />
      </div>
    </article>
  );
}

function SortableTicket(props: CardProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: props.task.id, disabled: !props.canEdit });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={isDragging ? "ticket--ghost" : undefined}
      {...attributes}
      {...listeners}
    >
      <TicketCard {...props} />
    </div>
  );
}

export function Column({
  column,
  index,
  tasks,
  projectKey,
  members,
  flashId,
  canEdit,
  onOpen,
  onAdd,
  onPatch,
  parentOf,
  progress,
}: {
  column: ColumnDTO;
  index: number;
  tasks: TaskDTO[];
  projectKey: string;
  members: ProjectMemberDTO[];
  flashId: string | null;
  canEdit: boolean;
  onOpen: (id: string) => void;
  /** Resolves true when the ticket was created. */
  onAdd: (columnId: string, title: string) => Promise<boolean>;
  onPatch: (id: string, patch: UpdateTaskInput) => void;
  parentOf: (t: TaskDTO) => TaskDTO | null;
  progress: Map<string, { done: number; total: number }>;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: column.id, data: { type: "column" } });
  const [title, setTitle] = useState("");
  const [adding, setAdding] = useState(false);
  const over = column.wipLimit !== null && tasks.length > column.wipLimit;

  return (
    <section className={`col${isOver ? " col--over" : ""}`} aria-label={column.name}>
      <header className="col__head">
        <span className="col__num">{ROMAN[index] ?? index + 1}.</span>
        <span className="col__name">{column.name}</span>
        <span className={`col__count tabnum${over ? " col__count--over" : ""}`} title={column.wipLimit ? `Work-in-progress limit ${column.wipLimit}` : undefined}>
          {String(tasks.length).padStart(2, "0")}
          {column.wipLimit ? ` / ${String(column.wipLimit).padStart(2, "0")}` : ""}
        </span>
      </header>
      <div ref={setNodeRef} className="col__body">
        <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
          {tasks.map((t) => (
            <SortableTicket
              key={t.id}
              task={t}
              projectKey={projectKey}
              members={members}
              canEdit={canEdit}
              flash={flashId === t.id}
              onOpen={() => onOpen(t.id)}
              onPatch={(p) => onPatch(t.id, p)}
              parent={parentOf(t)}
              progress={progress.get(t.id)}
            />
          ))}
        </SortableContext>
        {canEdit && (
          <form
            className="add-ticket"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!title.trim() || adding) return;
              setAdding(true);
              // Keep the text if it failed, so it can be retried.
              if (await onAdd(column.id, title.trim())) setTitle("");
              setAdding(false);
            }}
          >
            <input
              className="input"
              aria-label={`Add ticket to ${column.name}`}
              placeholder={adding ? "Adding…" : "+ Add ticket"}
              value={title}
              readOnly={adding}
              aria-busy={adding}
              onChange={(e) => setTitle(e.target.value)}
            />
          </form>
        )}
      </div>
    </section>
  );
}
