"use client";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ticketRef, type TaskDTO } from "@taskflow/shared";

function dueLabel(iso: string | null) {
  if (!iso) return null;
  const d = new Date(iso);
  const days = Math.ceil((d.getTime() - Date.now()) / 86_400_000);
  const text = `Due ${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}`;
  return { text: days < 0 ? `${text} · late` : text, soon: days <= 2 };
}

export function TicketCard({
  task,
  wsKey,
  lifted,
  flash,
  onOpen,
}: {
  task: TaskDTO;
  wsKey: string;
  lifted?: boolean;
  flash?: boolean;
  onOpen?: () => void;
}) {
  const due = dueLabel(task.dueDate);
  return (
    <article
      className={`ticket${lifted ? " ticket--lifted" : ""}${flash ? " ticket--flash" : ""}`}
      data-p={task.priority}
      onClick={onOpen}
      onKeyDown={(e) => e.key === "Enter" && onOpen?.()}
      tabIndex={0}
      aria-label={`${ticketRef(wsKey, task.number)} ${task.title}`}
    >
      <div className="ticket__top">
        <span className="ticket__ref tabnum">{ticketRef(wsKey, task.number)}</span>
        {(task.priority === "URGENT" || task.priority === "HIGH") && (
          <span className={`prio-word prio-word--${task.priority}`}>{task.priority}</span>
        )}
      </div>
      <h3 className="ticket__title">{task.title}</h3>
      <div className="ticket__foot">
        <span className="labels">
          {task.labels.map((l) => (
            <span key={l}>#{l}</span>
          ))}
          {due && <span className={due.soon ? "due--soon" : ""}>{due.text}</span>}
        </span>
        {task.assignee ? (
          <span className="stamp" title={task.assignee.name}>
            {task.assignee.initials}
          </span>
        ) : (
          <span className="stamp dim" title="Unassigned" style={{ borderStyle: "dashed" }}>
            ·
          </span>
        )}
      </div>
    </article>
  );
}

export function SortableTicket(props: { task: TaskDTO; wsKey: string; flash?: boolean; onOpen: () => void; disabled?: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: props.task.id,
    data: { type: "task", columnId: props.task.columnId },
    disabled: props.disabled,
  });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={isDragging ? "ticket--ghost" : undefined}
      {...attributes}
      {...listeners}
    >
      <TicketCard {...props} />
    </div>
  );
}
