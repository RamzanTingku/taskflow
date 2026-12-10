"use client";
import { hasOrgRole, ORG_ROLES } from "@taskflow/shared";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Shell, Topbar, useApp } from "@/components/Shell";
import { ROLE_COPY } from "@/components/ui";

export default function OrgPage() {
  const { orgId } = useParams<{ orgId: string }>();
  return (
    <Shell orgId={orgId}>
      <Overview />
    </Shell>
  );
}

const CAN: [string, Record<string, boolean>][] = [
  ["See shared projects", { OWNER: true, ADMIN: true, MEMBER: true, VIEWER: true }],
  ["Move & edit tickets, comment, attach", { OWNER: true, ADMIN: true, MEMBER: true, VIEWER: false }],
  ["See private projects", { OWNER: true, ADMIN: true, MEMBER: false, VIEWER: false }],
  ["Create projects, manage columns", { OWNER: true, ADMIN: true, MEMBER: false, VIEWER: false }],
  ["Invite people, change roles", { OWNER: true, ADMIN: true, MEMBER: false, VIEWER: false }],
  ["Promote or remove owners", { OWNER: true, ADMIN: false, MEMBER: false, VIEWER: false }],
];

function Overview() {
  const { org, projects, members, newProject } = useApp();
  if (!org) return null;
  const isAdmin = hasOrgRole(org.role, "ADMIN");
  const total = projects.reduce((n, p) => n + p.taskCount, 0);
  const done = projects.reduce((n, p) => n + p.doneCount, 0);

  return (
    <>
      <Topbar
        crumb={
          <>
            <span>Organisation</span>
            <span>/</span>
            <span>{org.slug}</span>
          </>
        }
        title={org.name}
      >
        {isAdmin && (
          <button className="btn btn--signal" onClick={newProject}>
            + New project
          </button>
        )}
      </Topbar>
      <div className="page">
        <div className="stat-row tabnum">
          <span>
            <b>{projects.length}</b>
            <span className="caps dim">projects you can see</span>
          </span>
          <span>
            <b>{total}</b>
            <span className="caps dim">tickets</span>
          </span>
          <span>
            <b>{total ? Math.round((done / total) * 100) : 0}%</b>
            <span className="caps dim">shipped</span>
          </span>
          <span>
            <b>{members.length}</b>
            <span className="caps dim">people</span>
          </span>
        </div>

        <div className="proj-grid">
          {projects.map((p) => {
            const pct = p.taskCount ? Math.round((p.doneCount / p.taskCount) * 100) : 0;
            return (
              <Link key={p.id} href={`/p/${p.id}`} className="proj-card" style={{ ["--proj-c" as string]: p.color }}>
                <span className="caps dim" style={{ display: "flex", gap: 8 }}>
                  {p.key}
                  {p.visibility === "PRIVATE" && <span className="lock">Private</span>}
                  {!p.access.canEdit && <span className="pill">Read-only</span>}
                </span>
                <h3>{p.name}</h3>
                <span className="bar">
                  <i style={{ width: `${pct}%`, background: p.color }} />
                </span>
                <span className="dim tabnum">
                  {p.taskCount} tickets · {p.doneCount} done · {pct}%
                </span>
              </Link>
            );
          })}
          {isAdmin && (
            <button className="proj-card proj-card--new" onClick={newProject}>
              <span className="serif" style={{ fontSize: 28 }}>
                + New project
              </span>
              <span className="dim">Shared with everyone, or private.</span>
            </button>
          )}
        </div>

        <section style={{ display: "grid", gap: 12 }}>
          <h2 className="h2">Who can do what</h2>
          <p className="dim" style={{ margin: 0 }}>
            You are <span className="pill pill--ink">{org.role}</span>. {ROLE_COPY[org.role]} Private projects can also add people as project editors or
            viewers.
          </p>
          <table className="ledger-table">
            <thead>
              <tr>
                <th>Permission</th>
                {ORG_ROLES.map((r) => (
                  <th key={r} style={{ textAlign: "center", background: r === org.role ? "var(--mark)" : undefined }}>
                    {r}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {CAN.map(([what, by]) => (
                <tr key={what}>
                  <td>{what}</td>
                  {ORG_ROLES.map((r) => (
                    <td key={r} style={{ textAlign: "center", fontWeight: 700 }}>
                      {by[r] ? "●" : <span className="dim">–</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </>
  );
}
