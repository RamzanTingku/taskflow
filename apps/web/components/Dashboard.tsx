"use client";
/**
 * Project dashboard: headline figures, progress by Epic (or Feature), burn-up, tickets by type,
 * open work per person and due dates. Everything is computed from the tickets already on the
 * page, so it updates live as tickets move. Charts are plain SVG.
 *
 * Colour: one ordinal grey ramp for the three states (not started → in progress → done) and
 * the vermillion accent for the one series that is the point (done on the burn-up, overdue).
 * The ramp was checked against the card surface with the dataviz palette validator.
 */
import { childrenOf, TASK_TYPES, ticketRef, TYPE_LABEL, type ProjectDTO, type TaskDTO, type TaskType } from "@taskflow/shared";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { TypeTag } from "./Hierarchy";
import { Chev, Dropdown, MenuHead, MenuItem } from "./ui";

type State = "todo" | "doing" | "done";
const STATES: State[] = ["todo", "doing", "done"];
const STATE_LABEL: Record<State, string> = { todo: "Not started", doing: "In progress", done: "Done" };
const STATE_COLOR: Record<State, string> = { todo: "#a8a08a", doing: "#6a6457", done: "#16140f" };
const ACCENT = "#e2431c";
const CONTEXT = "#6a6457";
const DAY = 86_400_000;
type Range = 30 | 90 | 0;

export function Dashboard({
  project,
  tasks,
  doneColumn,
  progress,
  onOpen,
}: {
  project: ProjectDTO;
  tasks: TaskDTO[];
  doneColumn: string | null;
  progress: Map<string, { done: number; total: number }>;
  onOpen: (id: string) => void;
}) {
  const [range, setRange] = useState<Range>(30);
  const [epicId, setEpicId] = useState<string>("all");
  const firstColumn = useMemo(() => [...project.columns].sort((a, b) => a.position - b.position)[0]?.id ?? null, [project.columns]);
  const stateOf = (t: TaskDTO): State => (t.columnId === doneColumn ? "done" : t.columnId === firstColumn ? "todo" : "doing");
  const kids = useMemo(() => childrenOf(tasks), [tasks]);
  const epics = useMemo(() => tasks.filter((t) => t.type === "EPIC").sort((a, b) => a.number - b.number), [tasks]);
  const epic = epics.find((e) => e.id === epicId) ?? null;

  // Scope: the whole project, or one epic and everything under it.
  const scoped = useMemo(() => {
    if (!epic) return tasks;
    const keep = new Set([epic.id]);
    const stack = [epic.id];
    while (stack.length) for (const c of kids.get(stack.pop()!) ?? []) if (!keep.has(c.id)) (keep.add(c.id), stack.push(c.id));
    return tasks.filter((t) => keep.has(t.id));
  }, [tasks, kids, epic]);
  // Work items: tickets with nothing under them. Epics and features are counted through these.
  const work = useMemo(() => scoped.filter((t) => !kids.has(t.id)), [scoped, kids]);

  const now = Date.now();
  const today = startOfDay(now);
  const open = work.filter((t) => t.columnId !== doneColumn);
  const done = work.length - open.length;
  const overdue = open.filter((t) => t.dueDate && Date.parse(t.dueDate) < today);
  const dueSoon = open.filter((t) => t.dueDate && Date.parse(t.dueDate) >= today && Date.parse(t.dueDate) < today + 7 * DAY);
  const bugs = open.filter((t) => t.type === "BUG");
  const rangeStart = range ? today - (range - 1) * DAY : startOfDay(Math.min(now, ...scoped.map((t) => Date.parse(t.createdAt))));
  const doneInRange = work.filter((t) => t.columnId === doneColumn && t.completedAt && Date.parse(t.completedAt) >= rangeStart).length;
  const pct = work.length ? Math.round((done / work.length) * 100) : 0;

  // Rows for "progress by": epics, or the features of the chosen epic.
  const groups = (epic ? (kids.get(epic.id) ?? []) : epics).slice().sort((a, b) => a.number - b.number);
  const groupRows = groups.map((g) => {
    const leaves = leavesUnder(g, kids);
    const counts = countStates(leaves, stateOf);
    return { task: g, counts, total: leaves.length, done: progress.get(g.id)?.done ?? counts.done };
  });

  if (!tasks.length) return <div className="empty" style={{ margin: "0 28px" }}>No tickets yet. The dashboard fills in as you add them.</div>;

  return (
    <div className="dash">
      <div className="dash__filters" role="group" aria-label="Dashboard filters">
        <div className="seg seg--inline" role="group" aria-label="Date range">
          {(
            [
              [30, "Last 30 days"],
              [90, "Last 90 days"],
              [0, "All time"],
            ] as const
          ).map(([r, label]) => (
            <button key={r} aria-pressed={range === r} onClick={() => setRange(r)}>
              {label}
            </button>
          ))}
        </div>
        <Dropdown
          label={`Scope: ${epic ? epic.title : "whole project"}`}
          buttonClass={`tool${epic ? " tool--on" : ""}`}
          menuClass="menu--wide"
          button={
            <>
              <span className="tool__k">Scope</span> <span className="tool__v">{epic ? epic.title : "Whole project"}</span> <Chev />
            </>
          }
        >
          <MenuHead>Show the whole project or one epic</MenuHead>
          <MenuItem checked={!epic} onSelect={() => setEpicId("all")}>
            Whole project
          </MenuItem>
          {epics.map((e) => (
            <MenuItem key={e.id} checked={epicId === e.id} onSelect={() => setEpicId(e.id)}>
              <TypeTag type="EPIC" /> <span style={{ flex: 1 }}>{e.title}</span>
            </MenuItem>
          ))}
        </Dropdown>
      </div>

      <section className="kpis" aria-label="Headline figures">
        <div className="kpi kpi--hero">
          <span className="kpi__label">Complete</span>
          <span className="kpi__value">{pct}%</span>
          <span className="kpi__sub">
            {done} of {work.length} work items done
          </span>
        </div>
        <Kpi label="Open work items" value={open.length} sub={`${scoped.length} tickets in scope`} />
        <Kpi label={range ? `Done in the last ${range} days` : "Done, all time"} value={doneInRange} />
        <Kpi label="Overdue" value={overdue.length} sub={overdue.length ? "past their due date" : "nothing late"} alert={overdue.length > 0} />
        <Kpi label="Due in the next 7 days" value={dueSoon.length} />
        <Kpi label="Open bugs" value={bugs.length} />
      </section>

      <div className="dash__grid">
        <ChartCard
          wide
          title={epic ? `Progress by feature in “${epic.title}”` : "Progress by epic"}
          subtitle="Work items under each, by state"
          legend={<StateLegend />}
          table={{
            head: [epic ? "Feature" : "Epic", ...STATES.map((s) => STATE_LABEL[s]), "Total", "Done %"],
            rows: groupRows.map((r) => [r.task.title, r.counts.todo, r.counts.doing, r.counts.done, r.total, `${r.total ? Math.round((r.counts.done / r.total) * 100) : 0}%`]),
          }}
        >
          {groupRows.length ? (
            <MeterList rows={groupRows} projectKey={project.key} onOpen={onOpen} />
          ) : (
            <p className="dim">{epic ? "This epic has no features yet." : "No epics yet. Make a ticket an Epic to see progress here."}</p>
          )}
        </ChartCard>

        <ChartCard
          title="Burn-up"
          subtitle={`Work items in scope and done, ${range ? `last ${range} days` : "since the first ticket"}`}
          legend={
            <span className="legend">
              <LineKey color={CONTEXT} /> Scope <LineKey color={ACCENT} /> Done
            </span>
          }
          table={burnTable(work, doneColumn, rangeStart, today)}
        >
          <BurnUp work={work} doneColumn={doneColumn} from={rangeStart} to={today} />
        </ChartCard>

        <ChartCard
          title="Tickets by type"
          subtitle="Every ticket in scope, by state"
          legend={<StateLegend />}
          table={{
            head: ["Type", ...STATES.map((s) => STATE_LABEL[s]), "Total"],
            rows: TASK_TYPES.map((ty) => {
              const c = countStates(scoped.filter((t) => t.type === ty), stateOf);
              return [TYPE_LABEL[ty], c.todo, c.doing, c.done, c.todo + c.doing + c.done];
            }),
          }}
        >
          <TypeBars rows={TASK_TYPES.map((ty) => ({ type: ty, counts: countStates(scoped.filter((t) => t.type === ty), stateOf) }))} />
        </ChartCard>

        <ChartCard
          title="Open work by person"
          subtitle="Work items not done yet"
          table={{ head: ["Person", "Open work items"], rows: workload(open).map((r) => [r.name, r.count]) }}
        >
          <RankedBars rows={workload(open).map((r) => ({ label: r.name, value: r.count }))} empty="No open work." />
        </ChartCard>

        <ChartCard
          title="Due dates of open work"
          subtitle="Work items due each week from today (+1 = next week)"
          table={{ head: ["When", "Work items"], rows: dueBuckets(open, today).map((b) => [b.label, b.value]) }}
          note={`${open.filter((t) => !t.dueDate).length} open work items have no due date.`}
        >
          <DueColumns buckets={dueBuckets(open, today)} />
        </ChartCard>
      </div>
    </div>
  );
}

// ---------- data ----------

function startOfDay(ms: number) {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function leavesUnder(t: TaskDTO, kids: Map<string, TaskDTO[]>): TaskDTO[] {
  const out: TaskDTO[] = [];
  const stack = [...(kids.get(t.id) ?? [])];
  const seen = new Set<string>();
  while (stack.length) {
    const x = stack.pop()!;
    if (seen.has(x.id)) continue;
    seen.add(x.id);
    const own = kids.get(x.id);
    if (own?.length) stack.push(...own);
    else out.push(x);
  }
  return out.length || kids.has(t.id) ? out : [t];
}

function countStates(list: TaskDTO[], stateOf: (t: TaskDTO) => State): Record<State, number> {
  const c = { todo: 0, doing: 0, done: 0 };
  for (const t of list) c[stateOf(t)]++;
  return c;
}

function workload(open: TaskDTO[]) {
  const m = new Map<string, { name: string; count: number }>();
  for (const t of open) {
    const key = t.assignee?.id ?? "";
    const row = m.get(key) ?? { name: t.assignee?.name ?? "Unassigned", count: 0 };
    row.count++;
    m.set(key, row);
  }
  return [...m.values()].sort((a, b) => b.count - a.count).slice(0, 12);
}

function dueBuckets(open: TaskDTO[], today: number) {
  const buckets = [{ label: "Overdue", value: 0, late: true }, ...Array.from({ length: 8 }, (_, i) => ({ label: i === 0 ? "This week" : `+${i} wk`, value: 0, late: false })), { label: "Later", value: 0, late: false }];
  for (const t of open) {
    if (!t.dueDate) continue;
    const d = Date.parse(t.dueDate);
    if (d < today) buckets[0]!.value++;
    else {
      const w = Math.floor((d - today) / (7 * DAY));
      buckets[w < 8 ? w + 1 : 9]!.value++;
    }
  }
  return buckets;
}

function burnSeries(work: TaskDTO[], doneColumn: string | null, from: number, to: number) {
  const created = work.map((t) => Date.parse(t.createdAt)).sort((a, b) => a - b);
  const completed = work
    .filter((t) => t.columnId === doneColumn && t.completedAt)
    .map((t) => Date.parse(t.completedAt!))
    .sort((a, b) => a - b);
  const days = Math.max(1, Math.round((to - from) / DAY) + 1);
  const step = days > 120 ? 7 : 1;
  const points: { day: number; scope: number; done: number }[] = [];
  let ci = 0;
  let di = 0;
  for (let d = from; d <= to; d += step * DAY) {
    const end = d + DAY;
    while (ci < created.length && created[ci]! < end) ci++;
    while (di < completed.length && completed[di]! < end) di++;
    points.push({ day: d, scope: ci, done: di });
  }
  if (points.at(-1)?.day !== to) points.push({ day: to, scope: created.filter((c) => c < to + DAY).length, done: completed.filter((c) => c < to + DAY).length });
  return points;
}

function burnTable(work: TaskDTO[], doneColumn: string | null, from: number, to: number) {
  const pts = burnSeries(work, doneColumn, from, to);
  const every = Math.max(1, Math.ceil(pts.length / 12));
  return { head: ["Date", "Scope", "Done"], rows: pts.filter((_, i) => i % every === 0 || i === pts.length - 1).map((p) => [fmtDate(p.day), p.scope, p.done]) };
}

const fmtDate = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short" });

/** Round axis ticks: 0 and three or four clean steps up to at least `max`. */
function ticks(max: number): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = 0; v < max + step; v += step) out.push(Math.round(v));
  return out;
}

const fmtTick = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)}K` : n.toLocaleString());

// ---------- pieces ----------

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e!.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

function Kpi({ label, value, sub, alert }: { label: string; value: number; sub?: string; alert?: boolean }) {
  return (
    <div className={`kpi${alert ? " kpi--alert" : ""}`}>
      <span className="kpi__label">{label}</span>
      <span className="kpi__value">
        {alert && <span aria-hidden>⚠ </span>}
        {value.toLocaleString()}
      </span>
      {sub && <span className="kpi__sub">{sub}</span>}
    </div>
  );
}

function ChartCard({
  title,
  subtitle,
  legend,
  table,
  note,
  wide,
  children,
}: {
  title: string;
  subtitle: string;
  legend?: ReactNode;
  table: { head: string[]; rows: (string | number)[][] };
  note?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className={`chart${wide ? " chart--wide" : ""}`} aria-label={title}>
      <header className="chart__head">
        <div>
          <h3 className="chart__title">{title}</h3>
          <p className="chart__sub">{subtitle}</p>
        </div>
        <button className="btn btn--ghost btn--sm" aria-pressed={asTable} onClick={() => setAsTable((v) => !v)}>
          {asTable ? "Chart" : "Table"}
        </button>
      </header>
      {legend && !asTable && <div className="chart__legend">{legend}</div>}
      {asTable ? (
        <table className="ledger-table chart__table">
          <thead>
            <tr>
              {table.head.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td key={j} className={typeof c === "number" ? "tabnum" : undefined}>
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        children
      )}
      {note && <p className="chart__note">{note}</p>}
    </section>
  );
}

function StateLegend() {
  return (
    <span className="legend">
      {STATES.map((s) => (
        <span key={s} className="legend__item">
          <i className="legend__swatch" style={{ background: STATE_COLOR[s] }} /> {STATE_LABEL[s]}
        </span>
      ))}
    </span>
  );
}

const LineKey = ({ color }: { color: string }) => <i className="legend__line" style={{ background: color }} />;

/** A floating readout inside a chart card. Values lead, labels follow. */
function Tip({ at, children }: { at: { x: number; y: number } | null; children: ReactNode }) {
  if (!at) return null;
  return (
    <div className="tip" style={{ left: at.x, top: at.y }} role="status">
      {children}
    </div>
  );
}

/** Progress per epic or feature: name, a thin segmented bar, and the figure. */
function MeterList({
  rows,
  projectKey,
  onOpen,
}: {
  rows: { task: TaskDTO; counts: Record<State, number>; total: number }[];
  projectKey: string;
  onOpen: (id: string) => void;
}) {
  const [tip, setTip] = useState<{ at: { x: number; y: number }; row: (typeof rows)[number]; state: State } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  return (
    <div className="meters" ref={box} onPointerLeave={() => setTip(null)}>
      {rows.map((r) => {
        const pctDone = r.total ? Math.round((r.counts.done / r.total) * 100) : 0;
        return (
          <div key={r.task.id} className="meter">
            <button className="meter__name" onClick={() => onOpen(r.task.id)} title={`Open ${ticketRef(projectKey, r.task.number)}`}>
              <span className="tabnum dim">{ticketRef(projectKey, r.task.number)}</span> {r.task.title}
            </button>
            <span className="meter__bar" role="img" aria-label={`${r.task.title}: ${STATES.map((s) => `${r.counts[s]} ${STATE_LABEL[s].toLowerCase()}`).join(", ")}`}>
              {r.total === 0 && <span className="meter__empty" />}
              {STATES.map((s) =>
                r.counts[s] ? (
                  <span
                    key={s}
                    className="meter__seg"
                    style={{ flexGrow: r.counts[s], background: STATE_COLOR[s] }}
                    tabIndex={0}
                    onPointerMove={(e) => {
                      const b = box.current!.getBoundingClientRect();
                      setTip({ at: { x: e.clientX - b.left + 12, y: e.clientY - b.top + 12 }, row: r, state: s });
                    }}
                    onFocus={(e) => {
                      const b = box.current!.getBoundingClientRect();
                      const m = e.currentTarget.getBoundingClientRect();
                      setTip({ at: { x: m.left - b.left, y: m.bottom - b.top + 6 }, row: r, state: s });
                    }}
                    onBlur={() => setTip(null)}
                  />
                ) : null,
              )}
            </span>
            <span className="meter__fig tabnum">
              {r.counts.done}/{r.total} · {pctDone}%
            </span>
          </div>
        );
      })}
      <Tip at={tip?.at ?? null}>
        {tip && (
          <>
            <b>{tip.row.counts[tip.state]}</b> {STATE_LABEL[tip.state].toLowerCase()}
            <span className="tip__sub">{tip.row.task.title}</span>
          </>
        )}
      </Tip>
    </div>
  );
}

function BurnUp({ work, doneColumn, from, to }: { work: TaskDTO[]; doneColumn: string | null; from: number; to: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pts = useMemo(() => burnSeries(work, doneColumn, from, to), [work, doneColumn, from, to]);
  const H = 220;
  const pad = { l: 40, r: 64, t: 12, b: 26 };
  const W = Math.max(width, 280);
  const yt = ticks(Math.max(1, ...pts.map((p) => p.scope)));
  const yMax = yt.at(-1)!;
  const x = (i: number) => pad.l + (pts.length < 2 ? 0 : (i / (pts.length - 1)) * (W - pad.l - pad.r));
  const y = (v: number) => pad.t + (1 - v / yMax) * (H - pad.t - pad.b);
  const path = (k: "scope" | "done") => pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p[k]).toFixed(1)}`).join("");
  const last = pts.at(-1)!;
  const xLabels = [0, Math.floor((pts.length - 1) / 2), pts.length - 1].filter((v, i, a) => a.indexOf(v) === i);
  const h = hover !== null ? pts[hover] : null;

  return (
    <div ref={ref} className="plot" onPointerLeave={() => setHover(null)}>
      {width > 0 && (
        <svg
          width={W}
          height={H}
          role="img"
          aria-label={`Burn-up: ${last.scope} work items in scope, ${last.done} done by ${fmtDate(last.day)}`}
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const px = e.clientX - r.left;
            const i = Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (pts.length - 1));
            setHover(Math.max(0, Math.min(pts.length - 1, i)));
          }}
        >
          {yt.map((v) => (
            <g key={v}>
              <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} className={v === 0 ? "ax-base" : "ax-grid"} />
              <text x={pad.l - 6} y={y(v)} className="ax-tick" textAnchor="end" dominantBaseline="middle">
                {fmtTick(v)}
              </text>
            </g>
          ))}
          {xLabels.map((i) => (
            <text key={i} x={x(i)} y={H - 6} className="ax-tick" textAnchor={i === 0 ? "start" : i === pts.length - 1 ? "end" : "middle"}>
              {fmtDate(pts[i]!.day)}
            </text>
          ))}
          <path d={`${path("done")}L${x(pts.length - 1)},${y(0)}L${x(0)},${y(0)}Z`} fill={ACCENT} opacity={0.1} />
          <path d={path("scope")} fill="none" stroke={CONTEXT} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          <path d={path("done")} fill="none" stroke={ACCENT} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          <circle cx={x(pts.length - 1)} cy={y(last.scope)} r={4} fill={CONTEXT} stroke="var(--card)" strokeWidth={2} />
          <circle cx={x(pts.length - 1)} cy={y(last.done)} r={4} fill={ACCENT} stroke="var(--card)" strokeWidth={2} />
          <EndLabels a={{ y: y(last.scope), text: `${last.scope} scope` }} b={{ y: y(last.done), text: `${last.done} done` }} x={x(pts.length - 1) + 8} />
          {h && hover !== null && (
            <g pointerEvents="none">
              <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={H - pad.b} className="ax-cross" />
              <circle cx={x(hover)} cy={y(h.scope)} r={4} fill={CONTEXT} stroke="var(--card)" strokeWidth={2} />
              <circle cx={x(hover)} cy={y(h.done)} r={4} fill={ACCENT} stroke="var(--card)" strokeWidth={2} />
            </g>
          )}
        </svg>
      )}
      <Tip at={h && hover !== null ? { x: Math.min(x(hover) + 12, W - 150), y: 8 } : null}>
        {h && (
          <>
            <span className="tip__sub">{fmtDate(h.day)}</span>
            <span className="tip__row">
              <LineKey color={CONTEXT} /> <b>{h.scope}</b> in scope
            </span>
            <span className="tip__row">
              <LineKey color={ACCENT} /> <b>{h.done}</b> done
            </span>
          </>
        )}
      </Tip>
    </div>
  );
}

/** Two end labels that move apart with a leader line instead of overlapping. */
function EndLabels({ a, b, x }: { a: { y: number; text: string }; b: { y: number; text: string }; x: number }) {
  const gap = 14;
  let ya = a.y;
  let yb = b.y;
  if (Math.abs(ya - yb) < gap) {
    const mid = (ya + yb) / 2;
    ya = mid - gap / 2;
    yb = mid + gap / 2;
  }
  return (
    <g className="ax-label">
      {ya !== a.y && <line x1={x - 6} x2={x - 2} y1={a.y} y2={ya} className="ax-leader" />}
      {yb !== b.y && <line x1={x - 6} x2={x - 2} y1={b.y} y2={yb} className="ax-leader" />}
      <text x={x} y={ya} dominantBaseline="middle">
        {a.text}
      </text>
      <text x={x} y={yb} dominantBaseline="middle">
        {b.text}
      </text>
    </g>
  );
}

/** One horizontal stacked bar per ticket type on a shared axis, total at the tip. */
function TypeBars({ rows }: { rows: { type: TaskType; counts: Record<State, number> }[] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<{ at: { x: number; y: number }; text: ReactNode } | null>(null);
  const label = 88;
  const tipW = 44;
  const W = Math.max(width, 260);
  const max = Math.max(1, ...rows.map((r) => r.counts.todo + r.counts.doing + r.counts.done));
  const scale = (v: number) => (v / max) * (W - label - tipW);
  const band = 34;
  const bar = 20;
  return (
    <div ref={ref} className="plot" onPointerLeave={() => setTip(null)}>
      {width > 0 && (
        <svg width={W} height={rows.length * band + 4} role="img" aria-label="Tickets by type and state">
          {rows.map((r, i) => {
            const total = r.counts.todo + r.counts.doing + r.counts.done;
            let x0 = label;
            const y = i * band + (band - bar) / 2;
            const segs = STATES.filter((s) => r.counts[s] > 0);
            return (
              <g key={r.type}>
                <text x={0} y={y + bar / 2} dominantBaseline="middle" className="ax-cat">
                  {TYPE_LABEL[r.type]}
                </text>
                {total === 0 && <line x1={label} x2={label} y1={y} y2={y + bar} className="ax-base" />}
                {segs.map((s, j) => {
                  const w = Math.max(scale(r.counts[s]) - (j < segs.length - 1 ? 2 : 0), 1);
                  const isLast = j === segs.length - 1;
                  const d = barPath(x0, y, w, bar, isLast ? 4 : 0);
                  const sx = x0;
                  x0 += scale(r.counts[s]);
                  return (
                    <path
                      key={s}
                      d={d}
                      fill={STATE_COLOR[s]}
                      className="mark"
                      tabIndex={0}
                      aria-label={`${TYPE_LABEL[r.type]}: ${r.counts[s]} ${STATE_LABEL[s].toLowerCase()}`}
                      onPointerMove={(e) => {
                        const b = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
                        setTip({ at: { x: Math.min(e.clientX - b.left + 12, W - 150), y: e.clientY - b.top + 12 }, text: <><b>{r.counts[s]}</b> {STATE_LABEL[s].toLowerCase()}<span className="tip__sub">{TYPE_LABEL[r.type]}</span></> });
                      }}
                      onFocus={() => setTip({ at: { x: Math.min(sx, W - 150), y: y + bar + 6 }, text: <><b>{r.counts[s]}</b> {STATE_LABEL[s].toLowerCase()}<span className="tip__sub">{TYPE_LABEL[r.type]}</span></> })}
                      onBlur={() => setTip(null)}
                    />
                  );
                })}
                <text x={label + scale(total) + 6} y={y + bar / 2} dominantBaseline="middle" className="ax-value">
                  {total}
                </text>
              </g>
            );
          })}
        </svg>
      )}
      <Tip at={tip?.at ?? null}>{tip?.text}</Tip>
    </div>
  );
}

/** Ranked horizontal bars in one hue, value at the tip. */
function RankedBars({ rows, empty }: { rows: { label: string; value: number }[]; empty: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<{ at: { x: number; y: number }; row: { label: string; value: number } } | null>(null);
  if (!rows.length) return <p className="dim">{empty}</p>;
  const label = 116;
  const W = Math.max(width, 260);
  const max = Math.max(1, ...rows.map((r) => r.value));
  const scale = (v: number) => (v / max) * (W - label - 40);
  const band = 30;
  const bar = 18;
  return (
    <div ref={ref} className="plot" onPointerLeave={() => setTip(null)}>
      {width > 0 && (
        <svg width={W} height={rows.length * band + 4} role="img" aria-label="Open work by person">
          {rows.map((r, i) => {
            const y = i * band + (band - bar) / 2;
            return (
              <g key={r.label}>
                <text x={0} y={y + bar / 2} dominantBaseline="middle" className="ax-cat">
                  {r.label.length > 15 ? `${r.label.slice(0, 14)}…` : r.label}
                </text>
                <path
                  d={barPath(label, y, Math.max(scale(r.value), 2), bar, 4)}
                  fill={STATE_COLOR.done}
                  className="mark"
                  tabIndex={0}
                  aria-label={`${r.label}: ${r.value}`}
                  onPointerMove={(e) => {
                    const b = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
                    setTip({ at: { x: Math.min(e.clientX - b.left + 12, W - 150), y: e.clientY - b.top + 12 }, row: r });
                  }}
                  onFocus={() => setTip({ at: { x: label, y: y + bar + 6 }, row: r })}
                  onBlur={() => setTip(null)}
                />
                <text x={label + scale(r.value) + 6} y={y + bar / 2} dominantBaseline="middle" className="ax-value">
                  {r.value}
                </text>
              </g>
            );
          })}
        </svg>
      )}
      <Tip at={tip?.at ?? null}>
        {tip && (
          <>
            <b>{tip.row.value}</b> open
            <span className="tip__sub">{tip.row.label}</span>
          </>
        )}
      </Tip>
    </div>
  );
}

/** Columns per week from today; the overdue column wears the accent and says so. */
function DueColumns({ buckets }: { buckets: { label: string; value: number; late: boolean }[] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<{ at: { x: number; y: number }; b: (typeof buckets)[number] } | null>(null);
  const H = 200;
  const pad = { l: 34, r: 8, t: 18, b: 28 };
  const W = Math.max(width, 280);
  const yt = ticks(Math.max(1, ...buckets.map((b) => b.value)));
  const yMax = yt.at(-1)!;
  const slot = (W - pad.l - pad.r) / buckets.length;
  const bw = Math.min(24, slot - 6);
  const y = (v: number) => pad.t + (1 - v / yMax) * (H - pad.t - pad.b);
  return (
    <div ref={ref} className="plot" onPointerLeave={() => setTip(null)}>
      {width > 0 && (
        <svg width={W} height={H} role="img" aria-label="Open work items by due week">
          {yt.map((v) => (
            <g key={v}>
              <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} className={v === 0 ? "ax-base" : "ax-grid"} />
              <text x={pad.l - 6} y={y(v)} className="ax-tick" textAnchor="end" dominantBaseline="middle">
                {fmtTick(v)}
              </text>
            </g>
          ))}
          {buckets.map((b, i) => {
            const cx = pad.l + slot * i + slot / 2;
            const h = y(0) - y(b.value);
            return (
              <g key={b.label}>
                {b.value > 0 && (
                  <path
                    d={colPath(cx - bw / 2, y(b.value), bw, h, 4)}
                    fill={b.late ? ACCENT : STATE_COLOR.doing}
                    className="mark"
                    tabIndex={0}
                    aria-label={`${b.label}: ${b.value}`}
                    onPointerMove={(e) => {
                      const r = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
                      setTip({ at: { x: Math.min(e.clientX - r.left + 12, W - 150), y: e.clientY - r.top - 40 }, b });
                    }}
                    onFocus={() => setTip({ at: { x: Math.min(cx, W - 150), y: y(b.value) - 44 }, b })}
                    onBlur={() => setTip(null)}
                  />
                )}
                {b.value > 0 && (
                  <text x={cx} y={y(b.value) - 5} textAnchor="middle" className="ax-value">
                    {b.value}
                  </text>
                )}
                <text x={cx} y={H - 10} textAnchor="middle" className={`ax-tick${b.late ? " ax-tick--late" : ""}`}>
                  {b.late ? (slot < 52 ? "⚠" : "⚠ Late") : slot < 52 ? b.label.replace("This week", "Now").replace(" wk", "") : b.label}
                </text>
              </g>
            );
          })}
        </svg>
      )}
      <Tip at={tip?.at ?? null}>
        {tip && (
          <>
            <b>{tip.b.value}</b> due
            <span className="tip__sub">{tip.b.late ? "Overdue" : tip.b.label}</span>
          </>
        )}
      </Tip>
    </div>
  );
}

/** Horizontal bar: square at the baseline (left), `r` rounding on the data end (right). */
function barPath(x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  return `M${x},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h - rr}Q${x + w},${y + h} ${x + w - rr},${y + h}H${x}Z`;
}

/** Vertical column: rounded top, square at the baseline. */
function colPath(x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}
