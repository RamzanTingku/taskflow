/**
 * @taskflow/shared: domain types, validation schemas, access rules and real-time
 * event names. Imported by the API, the web app and the mobile app.
 *
 * Hierarchy: Organisation → Project → Ticket. People belong to organisations with an
 * org role; private projects add a per-project member list. Inside a project, tickets
 * nest Epic → Feature → User story → Task / Bug.
 */
import { z } from "zod";

// ---------- Roles & access ----------
/** Organisation roles, most to least privileged. */
export const ORG_ROLES = ["OWNER", "ADMIN", "MEMBER", "VIEWER"] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

/** Project roles: EDITOR changes tickets, VIEWER reads. */
export const PROJECT_ROLES = ["EDITOR", "VIEWER"] as const;
export type ProjectRole = (typeof PROJECT_ROLES)[number];

export const VISIBILITIES = ["ORG", "PRIVATE"] as const;
export type Visibility = (typeof VISIBILITIES)[number];

export function hasOrgRole(role: OrgRole, required: OrgRole): boolean {
  return ORG_ROLES.indexOf(role) <= ORG_ROLES.indexOf(required);
}

/** What a person may do inside one project. */
export interface ProjectAccess {
  canView: boolean;
  canEdit: boolean; // create/move/edit tickets, comment, attach
  canManage: boolean; // project settings, members, columns, delete
}

/**
 * The single access policy, used by the API (enforcement) and the clients (hiding controls).
 * - Org OWNER/ADMIN: manage every project.
 * - Org MEMBER: edit ORG-visible projects; private ones only as a project member.
 * - Org VIEWER: read ORG-visible projects; private ones only as a project member, read-only.
 * - A project VIEWER membership caps editing for anyone below ADMIN.
 */
export function projectAccess(
  orgRole: OrgRole | null,
  visibility: Visibility,
  projectRole: ProjectRole | null,
): ProjectAccess {
  const none = { canView: false, canEdit: false, canManage: false };
  if (!orgRole) return none;
  if (hasOrgRole(orgRole, "ADMIN")) return { canView: true, canEdit: true, canManage: true };
  if (visibility === "PRIVATE" && !projectRole) return none;
  const canEdit = orgRole === "MEMBER" && projectRole !== "VIEWER";
  return { canView: true, canEdit, canManage: false };
}

export const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
export type Priority = (typeof PRIORITIES)[number];

// ---------- Ticket types & hierarchy ----------
/** Largest to smallest: Epic → Feature → User story → Task or Bug. */
export const TASK_TYPES = ["EPIC", "FEATURE", "STORY", "TASK", "BUG"] as const;
export type TaskType = (typeof TASK_TYPES)[number];
export const TYPE_LABEL: Record<TaskType, string> = { EPIC: "Epic", FEATURE: "Feature", STORY: "User story", TASK: "Task", BUG: "Bug" };

/**
 * Which ticket types each type may sit under. Epics are always top level; a bug can be
 * found while building a story or against a whole feature. Any ticket may also have no parent.
 */
export const PARENT_TYPES: Record<TaskType, readonly TaskType[]> = {
  EPIC: [],
  FEATURE: ["EPIC"],
  STORY: ["FEATURE"],
  TASK: ["STORY"],
  BUG: ["STORY", "FEATURE"],
};
/** The reverse of PARENT_TYPES: what can be added under a ticket of each type. */
export const CHILD_TYPES: Record<TaskType, readonly TaskType[]> = {
  EPIC: ["FEATURE"],
  FEATURE: ["STORY", "BUG"],
  STORY: ["TASK", "BUG"],
  TASK: [],
  BUG: [],
};
export function canParent(parent: TaskType, child: TaskType): boolean {
  return PARENT_TYPES[child].includes(parent);
}

/** The last column on the board counts as done. */
export function doneColumnId(columns: Pick<ColumnDTO, "id" | "position">[]): string | null {
  return columns.reduce<Pick<ColumnDTO, "id" | "position"> | null>((last, c) => (!last || c.position > last.position ? c : last), null)?.id ?? null;
}

type TreeTask = Pick<TaskDTO, "id" | "parentId" | "columnId">;
/** Children of every ticket, keyed by parent id. */
export function childrenOf<T extends TreeTask>(tasks: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const t of tasks) {
    if (!t.parentId) continue;
    const list = map.get(t.parentId);
    if (list) list.push(t);
    else map.set(t.parentId, [t]);
  }
  return map;
}
/**
 * Roll-up progress for every ticket that has children: how many of the work items at the
 * bottom of its branch (tickets with no children of their own) sit in the done column.
 */
export function rollup(tasks: TreeTask[], doneColumn: string | null): Map<string, { done: number; total: number }> {
  const kids = childrenOf(tasks);
  const out = new Map<string, { done: number; total: number }>();
  const visit = (t: TreeTask, seen: Set<string>): { done: number; total: number } => {
    const own = kids.get(t.id);
    if (!own?.length || seen.has(t.id)) return { done: t.columnId === doneColumn ? 1 : 0, total: 1 };
    seen.add(t.id);
    const sum = own.reduce((acc, c) => {
      const r = visit(c, seen);
      return { done: acc.done + r.done, total: acc.total + r.total };
    }, { done: 0, total: 0 });
    out.set(t.id, sum);
    return sum;
  };
  for (const t of tasks) if (!out.has(t.id)) visit(t, new Set());
  return out;
}
/** The chain of parents above a ticket, top first (Epic, Feature, Story). */
export function ancestorsOf<T extends Pick<TaskDTO, "id" | "parentId">>(task: T, tasks: T[]): T[] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const chain: T[] = [];
  let p = task.parentId ? byId.get(task.parentId) : undefined;
  while (p && chain.length < TASK_TYPES.length && !chain.includes(p)) {
    chain.unshift(p);
    p = p.parentId ? byId.get(p.parentId) : undefined;
  }
  return chain;
}

// ---------- Auth ----------
const password = z.string().min(8, "Use at least 8 characters").max(128);
export const registerSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1).max(80),
  password,
  /** Optional: create an organisation on sign-up. Skipped when joining by invite. */
  orgName: z.string().min(1).max(60).optional(),
  inviteToken: z.string().optional(),
});
export const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1) });
export const googleLoginSchema = z.object({ idToken: z.string().min(20), inviteToken: z.string().optional() });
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
  avatarUrl: string | null;
}
/** The signed-in person: UserDTO plus what only they should see about their account. */
export interface MeDTO extends UserDTO {
  emailVerified: boolean;
  hasPassword: boolean;
  hasGoogle: boolean;
  /** The shared portfolio demo account: account changes and outbound email are disabled. */
  isDemo: boolean;
}
export type AuthResponse = AuthTokens & { user: MeDTO };

export interface SessionDTO {
  id: string;
  device: string;
  startedAt: string;
  lastActiveAt: string;
  current: boolean;
}

export const forgotPasswordSchema = z.object({ email: z.string().email() });
export const resetPasswordSchema = z.object({ token: z.string().min(20), password });
export const verifyEmailSchema = z.object({ token: z.string().min(20) });
export const changePasswordSchema = z.object({ currentPassword: z.string().optional(), newPassword: password });
export const updateProfileSchema = z.object({ name: z.string().trim().min(1).max(80) });
export const deleteAccountSchema = z.object({ confirmEmail: z.string().email(), password: z.string().optional() });

/** Readable device label from a User-Agent header, for the sessions list. */
export function deviceLabel(ua: string | null | undefined): string {
  if (!ua) return "Unknown device";
  if (/Expo|okhttp|CFNetwork|Darwin/i.test(ua) && !/Mozilla/.test(ua)) return /okhttp/i.test(ua) ? "TaskFlow app · Android" : "TaskFlow app · iOS";
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} · ${os}` : browser;
}

// ---------- Organisations ----------
export interface OrgDTO {
  id: string;
  name: string;
  slug: string;
  role: OrgRole;
  memberCount: number;
}
export interface MemberDTO {
  user: UserDTO;
  role: OrgRole;
}
export interface InviteDTO {
  id: string;
  email: string;
  role: OrgRole;
  createdAt: string;
  expiresAt: string;
  invitedBy: string;
  /** Returned only to admins, so the link can be shared by hand when email is off. */
  link?: string;
}
export const createOrgSchema = z.object({ name: z.string().min(1).max(60) });
export const inviteSchema = z.object({
  email: z.string().email(),
  role: z.enum(ORG_ROLES).exclude(["OWNER"]).default("MEMBER"),
});
export const updateMemberSchema = z.object({ role: z.enum(ORG_ROLES) });

// ---------- Projects ----------
export interface ProjectSummaryDTO {
  id: string;
  orgId: string;
  name: string;
  key: string; // ticket prefix, e.g. "ATL"
  color: string;
  visibility: Visibility;
  taskCount: number;
  doneCount: number;
  access: ProjectAccess;
}
export interface ColumnDTO {
  id: string;
  name: string;
  position: number;
  wipLimit: number | null;
}
export interface ProjectMemberDTO {
  user: UserDTO;
  orgRole: OrgRole;
  projectRole: ProjectRole | null;
}
export interface TaskDTO {
  id: string;
  number: number;
  type: TaskType;
  /** The Epic, Feature or Story this ticket belongs to. */
  parentId: string | null;
  title: string;
  description: string;
  priority: Priority;
  position: number;
  columnId: string;
  assignee: UserDTO | null;
  dueDate: string | null;
  labels: string[];
  attachmentCount: number;
  commentCount: number;
  createdAt: string;
  /** When it last reached the done column; null while it isn't there. */
  completedAt: string | null;
  updatedAt: string;
}
export interface ProjectDTO extends Omit<ProjectSummaryDTO, "taskCount" | "doneCount"> {
  org: { id: string; name: string; role: OrgRole };
  columns: ColumnDTO[];
  tasks: TaskDTO[];
  /** People who can see the project, i.e. who tickets can be assigned to. */
  members: ProjectMemberDTO[];
}
export const createProjectSchema = z.object({
  name: z.string().min(1).max(60),
  key: z.string().regex(/^[A-Z]{2,5}$/, "2–5 uppercase letters"),
  visibility: z.enum(VISIBILITIES).default("ORG"),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});
export const updateProjectSchema = createProjectSchema.partial();
export const setProjectMemberSchema = z.object({ userId: z.string(), role: z.enum(PROJECT_ROLES).nullable() });
export const createColumnSchema = z.object({
  name: z.string().min(1).max(40),
  wipLimit: z.number().int().positive().nullable().optional(),
});

// ---------- Tickets ----------
export const createTaskSchema = z.object({
  columnId: z.string(),
  title: z.string().min(1).max(200),
  description: z.string().max(5000).optional().default(""),
  priority: z.enum(PRIORITIES).optional().default("MEDIUM"),
  assigneeId: z.string().nullable().optional(),
  dueDate: z.string().datetime().nullable().optional(),
  labels: z.array(z.string().max(24)).max(8).optional().default([]),
  type: z.enum(TASK_TYPES).optional().default("TASK"),
  parentId: z.string().nullable().optional(),
});
export const updateTaskSchema = createTaskSchema.partial().omit({ columnId: true });
export const moveTaskSchema = z.object({
  columnId: z.string(),
  /** The task the moved task should sit directly after, or null for the top of the column. */
  afterTaskId: z.string().nullable(),
});
export type CreateTaskInput = z.infer<typeof createTaskSchema>;
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;
export type MoveTaskInput = z.infer<typeof moveTaskSchema>;

// ---------- Comments & attachments ----------
export interface CommentDTO {
  id: string;
  taskId: string;
  author: UserDTO;
  body: string;
  createdAt: string;
}
export const createCommentSchema = z.object({ body: z.string().min(1).max(4000) });

export interface AttachmentDTO {
  id: string;
  taskId: string;
  name: string;
  mimeType: string;
  size: number;
  isImage: boolean;
  /** Short-lived signed URL. */
  url: string;
  uploadedBy: UserDTO;
  createdAt: string;
}
export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

export interface TaskDetailDTO extends TaskDTO {
  comments: CommentDTO[];
  attachments: AttachmentDTO[];
}

// ---------- Notifications ----------
export const NOTIFICATION_TYPES = ["ASSIGNED", "MENTIONED", "COMMENTED", "MOVED", "INVITED", "ATTACHED"] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];
export interface NotificationDTO {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  actor: UserDTO | null;
  /** Where tapping it should go. */
  projectId: string | null;
  taskId: string | null;
  readAt: string | null;
  createdAt: string;
}

// ---------- Real-time ----------
/** Socket.IO events. Clients join `project:<id>` rooms; each user is also in `user:<id>`. */
export const WS = {
  JOIN_PROJECT: "project:join",
  LEAVE_PROJECT: "project:leave",
  PRESENCE: "project:presence",
  TASK_CREATED: "task:created",
  TASK_UPDATED: "task:updated",
  TASK_MOVED: "task:moved",
  TASK_DELETED: "task:deleted",
  COMMENT_CREATED: "comment:created",
  ATTACHMENT_CREATED: "attachment:created",
  ATTACHMENT_DELETED: "attachment:deleted",
  COLUMN_CREATED: "column:created",
  NOTIFICATION: "notification",
  ACCESS_CHANGED: "access:changed",
  /** This sign-in was ended elsewhere (sign out everywhere, password change): clients sign out. */
  SESSION_ENDED: "session:ended",
} as const;

export interface PresenceDTO {
  projectId: string;
  users: UserDTO[];
}

// ---------- Helpers ----------
export function ticketRef(key: string, n: number): string {
  return `${key}-${String(n).padStart(3, "0")}`;
}

export function positionBetween(before: number | null, after: number | null): number {
  if (before === null && after === null) return 1024;
  if (before === null) return after! / 2;
  if (after === null) return before + 1024;
  return (before + after) / 2;
}

/** Finds @mentions by first name or initials, e.g. "@nadia" or "@NR". */
export function extractMentions(body: string): string[] {
  return [...body.matchAll(/(^|\s)@([\p{L}\d._-]{2,40})/gu)].map((m) => m[2]!.toLowerCase());
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

// ---------- Attachment previews ----------
/** How the clients show an attachment in-app; null means download only. */
export type PreviewKind = "image" | "svg" | "markdown" | "html" | "text";

const EXT_MIME: Record<string, string> = {
  md: "text/markdown",
  markdown: "text/markdown",
  html: "text/html",
  htm: "text/html",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  txt: "text/plain",
  log: "text/plain",
  csv: "text/csv",
  json: "application/json",
  pdf: "application/pdf",
};
/** Types that say nothing about the file, so the extension decides (scripts send everything as text/markdown). */
const GENERIC_MIME = new Set(["", "application/octet-stream", "binary/octet-stream", "text/plain", "text/markdown"]);

/** Lower-case extension without the dot: "Screen.DC.HTML" → "html". */
export function fileExt(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name.trim());
  return m ? m[1]!.toLowerCase() : "";
}

/** The type to store: the given one, unless it's generic and the extension knows better. */
export function mimeFor(name: string, given: string | undefined): string {
  const g = (given ?? "").split(";")[0]!.trim().toLowerCase();
  const byExt = EXT_MIME[fileExt(name)];
  return byExt && GENERIC_MIME.has(g) ? byExt : g || "application/octet-stream";
}

/** Decides the in-app viewer, by extension first (more reliable than browser-reported types). */
export function previewKind(name: string, mime: string): PreviewKind | null {
  switch (fileExt(name)) {
    case "md":
    case "markdown":
      return "markdown";
    case "html":
    case "htm":
      return "html";
    case "svg":
      return "svg";
    case "png":
    case "jpg":
    case "jpeg":
    case "gif":
    case "webp":
      return "image";
    case "txt":
    case "log":
    case "csv":
    case "json":
      return "text";
  }
  const m = mime.split(";")[0]!.trim().toLowerCase();
  if (m === "image/svg+xml") return "svg";
  if (/^image\/(png|jpe?g|gif|webp)$/.test(m)) return "image";
  if (m === "text/markdown") return "markdown";
  if (m === "text/html") return "html";
  if (m === "text/plain" || m === "text/csv" || m === "application/json") return "text";
  return null;
}

/** A link to a Claude artifact or design canvas (claude.ai/artifact/…, claude.ai/public/artifacts/…, claude.site). */
export function isDesignUrl(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    if (u.hostname === "claude.site" || u.hostname.endsWith(".claude.site")) return true;
    return u.hostname === "claude.ai" && /^\/(public\/)?artifacts?\/[\w-]+/.test(u.pathname);
  } catch {
    return false;
  }
}
