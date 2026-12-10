import type { OrgRole, Priority, PrismaClient, ProjectRole, User, Visibility } from "@prisma/client";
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

type Seed = [title: string, priority: Priority, assignee: number | null, labels: string[], dueInDays?: number];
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
      { name: "Backlog", tasks: [["Export board as CSV", "LOW", 3, ["feature"]], ["Audit log for role changes", "MEDIUM", 1, ["security"]], ["Keyboard shortcuts cheat sheet", "LOW", null, ["ux"]]] },
      { name: "In progress", wip: 3, tasks: [["Google sign-in on web and mobile", "URGENT", 0, ["auth"], 1], ["Offline queue for mobile edits", "HIGH", 2, ["mobile"], 4], ["Camera upload on tickets", "HIGH", 2, ["mobile", "files"], 6]] },
      { name: "Review", tasks: [["Invite flow for organisations", "MEDIUM", 1, ["org", "auth"], 2], ["WIP limit warnings", "LOW", 3, ["ux"]]] },
      { name: "Done", tasks: [["Socket.IO Redis adapter", "HIGH", 1, ["infra"]], ["Web push for assignments", "MEDIUM", 3, ["notify"]], ["Refresh-token rotation", "HIGH", 0, ["security"]]] },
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
    for (const [ci, col] of ps.columns.entries()) {
      const column = await prisma.column.create({ data: { projectId: project.id, name: col.name, position: (ci + 1) * 1024, wipLimit: col.wip ?? null } });
      for (const [ti, [title, priority, who, labels, due]] of col.tasks.entries()) {
        const task = await prisma.task.create({
          data: {
            number: ++n,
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
    await prisma.project.update({ where: { id: project.id }, data: { taskCounter: n } });
  }

  // A few inbox items so the bell isn't empty on first visit.
  const atl = await prisma.project.findFirstOrThrow({ where: { orgId: org.id, key: "ATL" }, include: { tasks: true } });
  const t = (title: string) => atl.tasks.find((x) => x.title === title)!;
  await prisma.notification.createMany({
    data: [
      { userId: demo.id, actorId: users[1]!.id, type: "MENTIONED", title: "Nadia mentioned you on ATL-004", body: "@Demo the Google client IDs are in the README now…", projectId: atl.id, taskId: t("Google sign-in on web and mobile").id },
      { userId: demo.id, actorId: users[1]!.id, type: "ASSIGNED", title: "Nadia assigned ATL-004 to you", body: "Google sign-in on web and mobile", projectId: atl.id, taskId: t("Google sign-in on web and mobile").id },
      { userId: demo.id, actorId: users[2]!.id, type: "MOVED", title: "Tomás moved ATL-012 to Done", body: "Refresh-token rotation", projectId: atl.id, taskId: t("Refresh-token rotation").id, readAt: new Date() },
    ],
  });
}
