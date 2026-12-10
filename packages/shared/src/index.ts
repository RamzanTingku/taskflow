/**
 * @taskflow/shared — the single source of truth for domain types, validation
 * schemas and real-time event names. Imported by the API, web and mobile apps.
 */
import { z } from "zod";

/** Workspace roles, ordered from most to least privileged. */
export const ROLES = ["OWNER", "ADMIN", "MEMBER", "VIEWER"] as const;
export type Role = (typeof ROLES)[number];

/** Returns true when `role` is at least as privileged as `required`. */
export function hasRole(role: Role, required: Role): boolean {
  return ROLES.indexOf(role) <= ROLES.indexOf(required);
}

export const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
export type Priority = (typeof PRIORITIES)[number];

// ---------- Auth ----------
export const registerSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1).max(80),
  password: z.string().min(8).max(128),
});
export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});
export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}
export interface UserDTO {
  id: string;
  email: string;
  name: string;
  initials: string;
}

// ---------- Workspaces & boards ----------
export interface WorkspaceDTO {
  id: string;
  name: string;
  key: string; // short code used as ticket prefix, e.g. "TF"
  role: Role;
}
export interface MemberDTO {
  user: UserDTO;
  role: Role;
}
export const createWorkspaceSchema = z.object({
  name: z.string().min(1).max(60),
  key: z.string().regex(/^[A-Z]{2,5}$/, "2–5 uppercase letters"),
});
export const inviteSchema = z.object({
  email: z.string().email(),
  role: z.enum(ROLES).exclude(["OWNER"]),
});

export interface BoardSummaryDTO {
  id: string;
  name: string;
  workspaceId: string;
  taskCount: number;
  doneCount: number;
}
export const createBoardSchema = z.object({ name: z.string().min(1).max(60) });

export interface ColumnDTO {
  id: string;
  name: string;
  position: number;
  wipLimit: number | null;
}
export interface TaskDTO {
  id: string;
  number: number; // per-workspace sequence → "TF-42"
  title: string;
  description: string;
  priority: Priority;
  position: number; // fractional ordering within a column
  columnId: string;
  assignee: UserDTO | null;
  dueDate: string | null;
  labels: string[];
  updatedAt: string;
}
export interface BoardDTO {
  id: string;
  name: string;
  workspace: WorkspaceDTO;
  columns: ColumnDTO[];
  tasks: TaskDTO[];
  members: MemberDTO[];
}

export const createTaskSchema = z.object({
  columnId: z.string(),
  title: z.string().min(1).max(200),
  description: z.string().max(5000).optional().default(""),
  priority: z.enum(PRIORITIES).optional().default("MEDIUM"),
  assigneeId: z.string().nullable().optional(),
  dueDate: z.string().datetime().nullable().optional(),
  labels: z.array(z.string().max(24)).max(8).optional().default([]),
});
export const updateTaskSchema = createTaskSchema.partial().omit({ columnId: true });
export const moveTaskSchema = z.object({
  columnId: z.string(),
  /** Id of the task the moved task should sit directly after, or null for top of column. */
  afterTaskId: z.string().nullable(),
});
export type CreateTaskInput = z.infer<typeof createTaskSchema>;
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;
export type MoveTaskInput = z.infer<typeof moveTaskSchema>;

export const createColumnSchema = z.object({
  name: z.string().min(1).max(40),
  wipLimit: z.number().int().positive().nullable().optional(),
});

// ---------- Real-time ----------
/** Socket.IO event names. Clients join `board:<id>` rooms. */
export const WS = {
  JOIN_BOARD: "board:join",
  LEAVE_BOARD: "board:leave",
  TASK_CREATED: "task:created",
  TASK_UPDATED: "task:updated",
  TASK_MOVED: "task:moved",
  TASK_DELETED: "task:deleted",
  COLUMN_CREATED: "column:created",
  PRESENCE: "board:presence",
} as const;

export interface PresenceDTO {
  boardId: string;
  users: UserDTO[];
}

/** Formats a ticket reference such as "TF-042". */
export function ticketRef(key: string, n: number): string {
  return `${key}-${String(n).padStart(3, "0")}`;
}

/** Position between two neighbours for fractional ordering. */
export function positionBetween(before: number | null, after: number | null): number {
  if (before === null && after === null) return 1024;
  if (before === null) return after! / 2;
  if (after === null) return before + 1024;
  return (before + after) / 2;
}
