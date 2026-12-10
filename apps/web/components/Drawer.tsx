"use client";
import { PRIORITIES, ticketRef, type MemberDTO, type Priority, type TaskDTO, type UpdateTaskInput } from "@taskflow/shared";
import { useEffect, useState } from "react";

export function TicketDrawer({
  task,
  wsKey,
  members,
  canEdit,
  onClose,
  onSave,
  onDelete,
}: {
  task: TaskDTO;
  wsKey: string;
  members: MemberDTO[];
  canEdit: boolean;
  onClose: () => void;
  onSave: (patch: UpdateTaskInput) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const [draft, setDraft] = useState(task);
  // Keep in sync when someone else edits this ticket live.
  useEffect(() => setDraft(task), [task]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const commit = (patch: UpdateTaskInput) => canEdit && onSave(patch);

  return (
    <>
      <div className="drawer-scrim" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label={`Ticket ${ticketRef(wsKey, task.number)}`}>
        <div className="drawer__head">
          <span className="caps tabnum">{ticketRef(wsKey, task.number)}</span>
          <button className="btn btn--ghost" onClick={onClose} aria-label="Close">
            Close ✕
          </button>
        </div>
        <div className="drawer__body">
          <textarea
            className="drawer__title"
            rows={2}
            value={draft.title}
            readOnly={!canEdit}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            onBlur={() => draft.title.trim() && draft.title !== task.title && commit({ title: draft.title.trim() })}
          />
          <div className="field">
            <label>Priority</label>
            <div className="prio-pick">
              {PRIORITIES.map((p) => (
                <button
                  key={p}
                  data-p={p}
                  aria-pressed={draft.priority === p}
                  disabled={!canEdit}
                  onClick={() => {
                    setDraft({ ...draft, priority: p as Priority });
                    commit({ priority: p as Priority });
                  }}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
          <div className="grid2">
            <div className="field">
              <label htmlFor="assignee">Assignee</label>
              <select
                id="assignee"
                className="select"
                disabled={!canEdit}
                value={draft.assignee?.id ?? ""}
                onChange={(e) => commit({ assigneeId: e.target.value || null })}
              >
                <option value="">Unassigned</option>
                {members.map((m) => (
                  <option key={m.user.id} value={m.user.id}>
                    {m.user.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="due">Due</label>
              <input
                id="due"
                type="date"
                className="input"
                disabled={!canEdit}
                value={draft.dueDate ? draft.dueDate.slice(0, 10) : ""}
                onChange={(e) =>
                  commit({ dueDate: e.target.value ? new Date(`${e.target.value}T12:00:00Z`).toISOString() : null })
                }
              />
            </div>
          </div>
          <div className="field">
            <label htmlFor="labels">Labels (comma separated)</label>
            <input
              id="labels"
              className="input"
              disabled={!canEdit}
              defaultValue={task.labels.join(", ")}
              key={task.labels.join()}
              onBlur={(e) => {
                const labels = e.target.value.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
                if (labels.join() !== task.labels.join()) commit({ labels });
              }}
            />
          </div>
          <div className="field">
            <label htmlFor="desc">Notes</label>
            <textarea
              id="desc"
              className="textarea"
              readOnly={!canEdit}
              value={draft.description}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              onBlur={() => draft.description !== task.description && commit({ description: draft.description })}
            />
          </div>
          <div className="caps dim tabnum">Last edit {new Date(task.updatedAt).toLocaleString()}</div>
        </div>
        {canEdit && (
          <div className="drawer__foot">
            <button
              className="btn"
              onClick={async () => {
                if (confirm("Delete this ticket? This can't be undone.")) await onDelete();
              }}
            >
              Delete ticket
            </button>
            <button className="btn btn--ink" onClick={onClose}>
              Done
            </button>
          </div>
        )}
      </aside>
    </>
  );
}
