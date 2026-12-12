import type { OrgRole, Priority, PrismaClient, ProjectRole, TaskType, User, Visibility } from "@prisma/client";
import { ticketRef } from "@taskflow/shared";
import bcrypt from "bcryptjs";

export const DEMO_PASSWORD = "demo-password";

/** The demo visitor is an ADMIN so every feature (members, roles, invites) is explorable. */
const PEOPLE: { email: string; name: string; role: OrgRole }[] = [
  { email: "demo@taskflow.dev", name: "Demo Visitor", role: "ADMIN" },
  { email: "nadia@taskflow.dev", name: "Nadia Rahman", role: "OWNER" },
  { email: "tomas@taskflow.dev", name: "Tomás Ibarra", role: "MEMBER" },
  { email: "yuki@taskflow.dev", name: "Yuki Sato", role: "MEMBER" },
  { email: "omar@taskflow.dev", name: "Omar Haddad", role: "VIEWER" },
];

/** `in` names the parent ticket by title (Epic → Feature → User story → Task / Bug). */
type Seed = [title: string, priority: Priority, assignee: number | null, labels: string[], dueInDays?: number | null, kind?: { type: TaskType; in?: string }];
const epic = { type: "EPIC" } as const;
const feature = (parent: string) => ({ type: "FEATURE", in: parent }) as const;
const story = (parent: string) => ({ type: "STORY", in: parent }) as const;
const task = (parent: string) => ({ type: "TASK", in: parent }) as const;
const bug = (parent: string) => ({ type: "BUG", in: parent }) as const;
interface ProjectSeed {
  name: string;
  key: string;
  color: string;
  visibility: Visibility;
  members?: [person: number, role: ProjectRole][];
  columns: { name: string; wip?: number; tasks: Seed[] }[];
}

const PROJECTS: ProjectSeed[] = [
  {
    name: "Release 2.4",
    key: "ATL",
    color: "#e2431c",
    visibility: "ORG",
    columns: [
      {
        name: "Backlog",
        tasks: [
          ["Export board as CSV", "LOW", 3, ["feature"], null, story("Board polish")],
          ["Audit log for role changes", "MEDIUM", 1, ["security"], null, story("Teams and roles")],
          ["Keyboard shortcuts cheat sheet", "LOW", null, ["ux"], null, story("Board polish")],
          ["Board polish", "LOW", 3, ["ux"], null, feature("Board and collaboration")],
          ["Queued edits replay twice after reconnect", "HIGH", 2, ["mobile"], 3, bug("Offline queue for mobile edits")],
        ],
      },
      {
        name: "In progress",
        wip: 10,
        tasks: [
          ["Google sign-in on web and mobile", "URGENT", 0, ["auth"], 1, story("Sign-in")],
          ["Offline queue for mobile edits", "HIGH", 2, ["mobile"], 4, story("Field work")],
          ["Camera upload on tickets", "HIGH", 2, ["mobile", "files"], 6, story("Field work")],
          ["Mobile: native Google sign-in in a development build", "HIGH", 2, ["auth", "mobile"], 2, task("Google sign-in on web and mobile")],
          ["Accounts and security", "HIGH", 1, ["auth"], 14, epic],
          ["Mobile app", "HIGH", 2, ["mobile"], 21, epic],
          ["Sign-in", "URGENT", 0, ["auth"], 7, feature("Accounts and security")],
          ["Field work", "HIGH", 2, ["mobile"], 10, feature("Mobile app")],
        ],
      },
      {
        name: "Review",
        tasks: [
          ["Invite flow for organisations", "MEDIUM", 1, ["org", "auth"], 2, story("Teams and roles")],
          ["WIP limit warnings", "LOW", 3, ["ux"], null, story("Board polish")],
          ["Teams and roles", "MEDIUM", 1, ["org"], 9, feature("Accounts and security")],
          ["Board and collaboration", "MEDIUM", 3, ["ux"], 18, epic],
        ],
      },
      {
        name: "Done",
        tasks: [
          ["Socket.IO Redis adapter", "HIGH", 1, ["infra"], null, task("Changes appear for everyone at once")],
          ["Web push for assignments", "MEDIUM", 3, ["notify"], null, task("Get told when work lands on you")],
          ["Refresh-token rotation", "HIGH", 0, ["security"], null, task("Stay signed in safely")],
          ["Web: Google button with Google Identity Services", "HIGH", 0, ["auth"], null, task("Google sign-in on web and mobile")],
          ["Stay signed in safely", "HIGH", 0, ["security"], null, story("Sign-in")],
          ["Changes appear for everyone at once", "HIGH", 1, ["infra"], null, story("Real-time board")],
          ["Get told when work lands on you", "MEDIUM", 3, ["notify"], null, story("Real-time board")],
          ["Real-time board", "HIGH", 1, ["infra"], null, feature("Board and collaboration")],
        ],
      },
    ],
  },
  {
    name: "Mobile launch",
    key: "MOB",
    color: "#1d4ed8",
    visibility: "ORG",
    columns: [
      { name: "Backlog", tasks: [["App Store screenshots", "MEDIUM", 3, ["launch"]], ["Dark mode", "LOW", null, ["ux"]]] },
      { name: "In progress", wip: 2, tasks: [["Hold-to-drag on the board", "HIGH", 2, ["mobile"], 3]] },
      { name: "Review", tasks: [["Push notification copy", "LOW", 0, ["notify"]]] },
      { name: "Done", tasks: [["TestFlight build", "HIGH", 2, ["release"]]] },
    ],
  },
  {
    name: "Pricing (private)",
    key: "PRC",
    color: "#2f6b3a",
    visibility: "PRIVATE",
    members: [[1, "EDITOR"], [3, "VIEWER"]],
    columns: [
      { name: "Ideas", tasks: [["Team plan at $8/seat", "MEDIUM", 1, ["pricing"]]] },
      { name: "Doing", tasks: [["Competitor table", "HIGH", 1, ["research"], 5]] },
      { name: "Decided", tasks: [] },
    ],
  },
];

/** Creates (or with reset, recreates) the demo people and the "Atlas Labs" organisation. */
export async function seedDemo(prisma: PrismaClient, { reset = false } = {}) {
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const users: User[] = [];
  for (const p of PEOPLE) {
    users.push(await prisma.user.upsert({ where: { email: p.email }, create: { email: p.email, name: p.name, passwordHash: hash, emailVerifiedAt: new Date() }, update: {} }));
  }
  const demo = users[0]!;
  const existing = await prisma.organization.findUnique({ where: { slug: "atlas-labs" } });
  if (existing && !reset) return;
  if (reset) {
    // Remove what visitors created: the demo org, orgs they own, their notifications and pending invites.
    await prisma.organization.deleteMany({ where: { OR: [{ slug: "atlas-labs" }, { members: { some: { userId: demo.id, role: "OWNER" } } }] } });
    await prisma.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
    await prisma.user.updateMany({ where: { id: { in: users.map((u) => u.id) } }, data: { passwordHash: hash, emailVerifiedAt: new Date() } });
  }

  const org = await prisma.organization.create({
    data: { name: "Atlas Labs", slug: "atlas-labs", members: { create: PEOPLE.map((p, i) => ({ userId: users[i]!.id, role: p.role })) } },
  });

  for (const ps of PROJECTS) {
    const project = await prisma.project.create({
      data: {
        orgId: org.id,
        name: ps.name,
        key: ps.key,
        color: ps.color,
        visibility: ps.visibility,
        members: { create: (ps.members ?? []).map(([i, role]) => ({ userId: users[i]!.id, role })) },
      },
    });
    let n = 0;
    const parents: [taskId: string, parentTitle: string][] = [];
    const ids = new Map<string, string>();
    for (const [ci, col] of ps.columns.entries()) {
      const column = await prisma.column.create({ data: { projectId: project.id, name: col.name, position: (ci + 1) * 1024, wipLimit: col.wip ?? null } });
      const isDone = ci === ps.columns.length - 1;
      for (const [ti, [title, priority, who, labels, due, kind]] of col.tasks.entries()) {
        // Spread creation over the last five weeks and finish done tickets along the way, so the dashboard has a history.
        const age = 6 + ((n * 7) % 30);
        const createdAt = new Date(Date.now() - age * 86_400_000);
        const task = await prisma.task.create({
          data: {
            number: ++n,
            type: kind?.type ?? "TASK",
            createdAt,
            completedAt: isDone ? new Date(createdAt.getTime() + Math.max(1, age - 2 - (ti % 4)) * 86_400_000) : null,
            title,
            priority,
            labels,
            position: (ti + 1) * 1024,
            projectId: project.id,
            columnId: column.id,
            creatorId: users[1]!.id,
            assigneeId: who === null ? null : users[who]!.id,
            dueDate: due ? new Date(Date.now() + due * 86_400_000) : null,
            description: "Seeded demo ticket. Drag it, open it in a second tab, attach a photo, or @mention someone in a comment.",
          },
        });
        ids.set(title, task.id);
        if (kind?.in) parents.push([task.id, kind.in]);
        if (ps.key === "ATL" && ti === 0 && ci === 1) {
          await prisma.comment.createMany({
            data: [
              { taskId: task.id, authorId: users[1]!.id, body: "@Demo the Google client IDs are in the README now. Can you wire the web button?" },
              { taskId: task.id, authorId: users[2]!.id, body: "Mobile needs a development build for this, Expo Go can't do native Google sign-in." },
            ],
          });
        }
      }
    }
    for (const [taskId, parentTitle] of parents) {
      const parentId = ids.get(parentTitle);
      if (!parentId) throw new Error(`Demo seed: no ticket called "${parentTitle}" in ${ps.key}`);
      await prisma.task.update({ where: { id: taskId }, data: { parentId } });
    }
    await prisma.project.update({ where: { id: project.id }, data: { taskCounter: n } });
  }

  // A few inbox items so the bell isn't empty on first visit.
  const atl = await prisma.project.findFirstOrThrow({ where: { orgId: org.id, key: "ATL" }, include: { tasks: true } });
  const t = (title: string) => atl.tasks.find((x) => x.title === title)!;
  const google = t("Google sign-in on web and mobile");
  const rotation = t("Refresh-token rotation");
  await prisma.notification.createMany({
    data: [
      { userId: demo.id, actorId: users[1]!.id, type: "MENTIONED", title: `Nadia mentioned you on ${ticketRef("ATL", google.number)}`, body: "@Demo the Google client IDs are in the README now…", projectId: atl.id, taskId: google.id },
      { userId: demo.id, actorId: users[1]!.id, type: "ASSIGNED", title: `Nadia assigned ${ticketRef("ATL", google.number)} to you`, body: "Google sign-in on web and mobile", projectId: atl.id, taskId: google.id },
      { userId: demo.id, actorId: users[2]!.id, type: "MOVED", title: `Tomás moved ${ticketRef("ATL", rotation.number)} to Done`, body: "Refresh-token rotation", projectId: atl.id, taskId: rotation.id, readAt: new Date() },
    ],
  });
}
