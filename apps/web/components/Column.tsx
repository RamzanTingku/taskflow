"use client";
import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import type { ColumnDTO, TaskDTO } from "@taskflow/shared";
import { useState } from "react";
import { SortableTicket } from "./Ticket";

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

export function Column({
  column,
  index,
  tasks,
  wsKey,
  flashId,
  canEdit,
  onOpen,
  onAdd,
}: {
  column: ColumnDTO;
  index: number;
  tasks: TaskDTO[];
  wsKey: string;
  flashId: string | null;
  canEdit: boolean;
  onOpen: (id: string) => void;
  onAdd: (columnId: string, title: string) => Promise<void>;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: column.id, data: { type: "column" } });
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const over = column.wipLimit !== null && tasks.length > column.wipLimit;

  return (
    <section className={`col${isOver ? " col--over" : ""}`} aria-label={column.name}>
      <header className="col__head">
        <span className="col__num">{ROMAN[index] ?? index + 1}.</span>
        <span className="col__name">{column.name}</span>
        <span
          className={`col__count tabnum${over ? " col__count--over" : ""}`}
          title={column.wipLimit ? `Work-in-progress limit ${column.wipLimit}` : undefined}
        >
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
              wsKey={wsKey}
              flash={flashId === t.id}
              disabled={!canEdit}
              onOpen={() => onOpen(t.id)}
            />
          ))}
        </SortableContext>
        {canEdit && (
          <div className="add">
            {adding ? (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!title.trim()) return setAdding(false);
                  await onAdd(column.id, title.trim());
                  setTitle("");
                }}
              >
                <input
                  className="input"
                  autoFocus
                  placeholder="Ticket title, then Enter"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  onBlur={() => !title && setAdding(false)}
                  onKeyDown={(e) => e.key === "Escape" && setAdding(false)}
                />
              </form>
            ) : (
              <button className="btn add__btn" onClick={() => setAdding(true)}>
                + Add ticket
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
