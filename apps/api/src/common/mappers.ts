import type { MeDTO, TaskDTO, UserDTO } from "@taskflow/shared";
import { isDemo } from "./auth.guard";
import type { Task, User } from "@prisma/client";

export function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]!.toUpperCase())
      .join("") || "?"
  );
}

type UserLike = Pick<User, "id" | "email" | "name"> & { avatarUrl?: string | null };
export const userSelect = { id: true, email: true, name: true, avatarUrl: true } as const;

export function toUser(u: UserLike): UserDTO {
  return { id: u.id, email: u.email, name: u.name, initials: initials(u.name), avatarUrl: u.avatarUrl ?? null };
}

/** Only for the signed-in person themself. */
export function toMe(u: User): MeDTO {
  return { ...toUser(u), emailVerified: !!u.emailVerifiedAt, hasPassword: !!u.passwordHash, hasGoogle: !!u.googleId, isDemo: isDemo(u) };
}

export const taskInclude = {
  assignee: { select: userSelect },
  _count: { select: { attachments: true, comments: true } },
} as const;

type TaskWith = Task & { assignee: UserLike | null; _count: { attachments: number; comments: number } };

export function toTask(t: TaskWith): TaskDTO {
  return {
    id: t.id,
    number: t.number,
    type: t.type,
    parentId: t.parentId,
    title: t.title,
    description: t.description,
    priority: t.priority,
    position: t.position,
    columnId: t.columnId,
    assignee: t.assignee ? toUser(t.assignee) : null,
    dueDate: t.dueDate?.toISOString() ?? null,
    labels: t.labels,
    attachmentCount: t._count.attachments,
    commentCount: t._count.comments,
    createdAt: t.createdAt.toISOString(),
    completedAt: t.completedAt?.toISOString() ?? null,
    updatedAt: t.updatedAt.toISOString(),
  };
}

export function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/[\s_-]+/g, "-")
      .slice(0, 40) || "org"
  );
}
