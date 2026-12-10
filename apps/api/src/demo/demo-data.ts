import type { Priority, PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

export const DEMO_PASSWORD = "demo-password";

const PEOPLE = [
  { email: "demo@taskflow.dev", name: "Demo Visitor" },
  { email: "nadia@taskflow.dev", name: "Nadia Rahman" },
  { email: "tomas@taskflow.dev", name: "Tomás Ibarra" },
  { email: "yuki@taskflow.dev", name: "Yuki Sato" },
];

type Seed = [title: string, priority: Priority, assignee: number | null, labels: string[], dueInDays?: number];

const COLUMNS: { name: string; wip?: number; tasks: Seed[] }[] = [
  {
    name: "Backlog",
    tasks: [
      ["Export board as CSV", "LOW", null, ["feature"]],
      ["Keyboard shortcuts cheat sheet", "LOW", 3, ["ux"]],
      ["Audit log for role changes", "MEDIUM", null, ["security"]],
      ["Dark mode for mobile", "MEDIUM", 2, ["mobile", "ux"]],
    ],
  },
  {
    name: "In progress",
    wip: 3,
    tasks: [
      ["Offline queue for mobile edits", "HIGH", 2, ["mobile"], 4],
      ["Rate-limit login per IP", "URGENT", 1, ["security", "api"], 1],
      ["Drag-and-drop between boards", "MEDIUM", 0, ["feature"], 9],
    ],
  },
  {
    name: "Review",
    tasks: [
      ["Refresh-token reuse detection", "HIGH", 1, ["security"], 2],
      ["WIP limit warnings on columns", "MEDIUM", 3, ["ux"]],
    ],
  },
  {
    name: "Done",
    tasks: [
      ["Socket.IO Redis adapter", "HIGH", 1, ["api", "infra"]],
      ["Push notification on assignment", "MEDIUM", 2, ["mobile"]],
      ["Seed demo workspace nightly", "LOW", 0, ["infra"]],
      ["Turborepo remote cache in CI", "LOW", 3, ["infra"]],
    ],
  },
];

/** Creates (or with reset, recreates) the demo users and the "Atlas" workspace. */
export async function seedDemo(prisma: PrismaClient, { reset = false } = {}) {
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const users = [];
  for (const p of PEOPLE) {
    users.push(
      await prisma.user.upsert({ where: { email: p.email }, create: { ...p, passwordHash: hash }, update: {} }),
    );
  }
  const demo = users[0]!;

  const existing = await prisma.workspace.findFirst({
    where: { name: "Atlas", members: { some: { userId: demo.id } } },
  });
  if (existing && !reset) return;
  if (existing) await prisma.workspace.delete({ where: { id: existing.id } });
  // Visitors may have created extra workspaces from the demo account; drop them too.
  if (reset) {
    await prisma.workspace.deleteMany({ where: { members: { some: { userId: demo.id, role: "OWNER" } } } });
  }

  const ws = await prisma.workspace.create({
    data: {
      name: "Atlas",
      key: "ATL",
      members: {
        create: [
          { userId: demo.id, role: "ADMIN" },
          { userId: users[1]!.id, role: "OWNER" },
          { userId: users[2]!.id, role: "MEMBER" },
          { userId: users[3]!.id, role: "MEMBER" },
        ],
      },
    },
  });

  let counter = 0;
  for (const boardName of ["Release 2.4", "Mobile launch"]) {
    const board = await prisma.board.create({ data: { name: boardName, workspaceId: ws.id } });
    for (const [ci, col] of COLUMNS.entries()) {
      const column = await prisma.column.create({
        data: { boardId: board.id, name: col.name, position: (ci + 1) * 1024, wipLimit: col.wip ?? null },
      });
      const tasks = boardName === "Release 2.4" ? col.tasks : col.tasks.slice(0, 2);
      for (const [ti, [title, priority, who, labels, due]] of tasks.entries()) {
        await prisma.task.create({
          data: {
            number: ++counter,
            title,
            priority,
            labels,
            position: (ti + 1) * 1024,
            boardId: board.id,
            columnId: column.id,
            assigneeId: who === null ? null : users[who]!.id,
            dueDate: due ? new Date(Date.now() + due * 86_400_000) : null,
            description: `Seeded demo task. Drag it between columns, open it in a second tab, and watch it move live.`,
          },
        });
      }
    }
  }
  await prisma.workspace.update({ where: { id: ws.id }, data: { taskCounter: counter } });
}
