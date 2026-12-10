import type { TaskDTO, UserDTO } from "@taskflow/shared";
import type { Task, User } from "@prisma/client";

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

export function toUser(u: Pick<User, "id" | "email" | "name">): UserDTO {
  return { id: u.id, email: u.email, name: u.name, initials: initials(u.name) };
}

export const taskInclude = { assignee: { select: { id: true, email: true, name: true } } } as const;

export function toTask(t: Task & { assignee: Pick<User, "id" | "email" | "name"> | null }): TaskDTO {
  return {
    id: t.id,
    number: t.number,
    title: t.title,
    description: t.description,
    priority: t.priority,
    position: t.position,
    columnId: t.columnId,
    assignee: t.assignee ? toUser(t.assignee) : null,
    dueDate: t.dueDate?.toISOString() ?? null,
    labels: t.labels,
    updatedAt: t.updatedAt.toISOString(),
  };
}
