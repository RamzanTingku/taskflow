// End-to-end checks for ticket types and the Epic → Feature → User story → Task / Bug tree.
//   docker compose up -d db redis storage mailpit && pnpm --filter @taskflow/api dev
//   pnpm --filter @taskflow/api test:e2e:hierarchy
// Uses the demo sign-in, so it needs the seeded demo workspace (pnpm --filter @taskflow/api db:seed).
const API = process.env.API_URL ?? "http://localhost:4000";
let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { cond ? pass++ : fail++; console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra && !cond ? "  → " + extra : ""}`); };

let token;
async function req(method, path, body) {
  const r = await fetch(API + path, {
    method,
    headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, body: json };
}

const session = (await req("POST", "/auth/demo")).body;
token = session.accessToken;
const org = (await req("GET", "/orgs")).body.find((o) => o.slug === "atlas-labs");
const project = (await req("GET", `/orgs/${org.id}/projects`)).body.find((p) => p.key === "ATL");
const other = (await req("GET", `/orgs/${org.id}/projects`)).body.find((p) => p.key === "MOB");
const full = (await req("GET", `/projects/${project.id}`)).body;
const cols = [...full.columns].sort((a, b) => a.position - b.position);
const first = cols[0].id, last = cols.at(-1).id;
const run = Date.now().toString(36);
const make = (title, type, parentId, columnId = first, pid = project.id) => req("POST", `/projects/${pid}/tasks`, { columnId, title: `${title} ${run}`, type, parentId });

// ---------- 1. A valid chain ----------
const epic = (await make("E2E epic", "EPIC")).body;
ok("epic created with type EPIC and no parent", epic.type === "EPIC" && epic.parentId === null);
const feature = (await make("E2E feature", "FEATURE", epic.id)).body;
ok("feature under epic", feature.type === "FEATURE" && feature.parentId === epic.id);
const story = (await make("E2E story", "STORY", feature.id)).body;
ok("story under feature", story.parentId === feature.id);
const task = (await make("E2E task", "TASK", story.id)).body;
ok("task under story", task.parentId === story.id);
const bug = (await make("E2E bug", "BUG", story.id)).body;
ok("bug under story", bug.parentId === story.id);
const bug2 = (await make("E2E bug on feature", "BUG", feature.id)).body;
ok("bug under feature", bug2.parentId === feature.id);
ok("type defaults to TASK", (await req("POST", `/projects/${project.id}/tasks`, { columnId: first, title: `plain ${run}` })).body.type === "TASK");

// ---------- 2. Rules ----------
ok("task under epic is refused", (await make("bad", "TASK", epic.id)).status === 400);
ok("feature under story is refused", (await make("bad", "FEATURE", story.id)).status === 400);
ok("epic with a parent is refused", (await make("bad", "EPIC", feature.id)).status === 400);
const otherFirst = (await req("GET", `/projects/${other.id}`)).body.columns.sort((a, b) => a.position - b.position)[0].id;
const foreign = (await make("other epic", "EPIC", null, otherFirst, other.id)).body;
ok("parent from another project is refused", foreign.id && (await make("bad", "FEATURE", foreign.id)).status === 404);
ok("unknown parent is refused", (await make("bad", "STORY", "does-not-exist")).status === 404);
ok("own parent is refused", (await req("PATCH", `/tasks/${story.id}`, { parentId: story.id })).status === 400);
const stuck = await req("PATCH", `/tasks/${story.id}`, { type: "TASK", parentId: null });
ok("story with tasks under it can't become a Task", stuck.status === 400 && /under this one/.test(stuck.body.message), JSON.stringify(stuck.body));
ok("moving a task under a feature is refused", (await req("PATCH", `/tasks/${task.id}`, { parentId: feature.id })).status === 400);
const freed = await req("PATCH", `/tasks/${task.id}`, { parentId: null });
ok("a task can leave its story", freed.status === 200 && freed.body.parentId === null);
const promoted = await req("PATCH", `/tasks/${task.id}`, { type: "STORY", parentId: feature.id });
ok("type and parent change together", promoted.status === 200 && promoted.body.type === "STORY" && promoted.body.parentId === feature.id);

// ---------- 3. Done dates ----------
const moved = (await req("POST", `/tasks/${bug.id}/move`, { columnId: last, afterTaskId: null })).body;
ok("moving into the last column sets completedAt", !!moved.completedAt);
const back = (await req("POST", `/tasks/${bug.id}/move`, { columnId: first, afterTaskId: null })).body;
ok("moving out clears completedAt", back.completedAt === null);
const born = (await make("born done", "TASK", null, last)).body;
ok("created in the last column counts as done", !!born.completedAt);

// ---------- 4. Deleting a parent keeps the children ----------
await req("DELETE", `/tasks/${feature.id}`);
const after = (await req("GET", `/projects/${project.id}`)).body.tasks;
ok("children of a deleted feature stay, without a parent", after.find((t) => t.id === story.id)?.parentId === null && after.find((t) => t.id === bug2.id)?.parentId === null);

// Tidy up what this run made.
for (const t of after.filter((x) => x.title.endsWith(run))) await req("DELETE", `/tasks/${t.id}`);
const mob = (await req("GET", `/projects/${other.id}`)).body.tasks;
for (const t of mob.filter((x) => x.title.endsWith(run))) await req("DELETE", `/tasks/${t.id}`);
await req("POST", "/auth/logout", { refreshToken: session.refreshToken });

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
