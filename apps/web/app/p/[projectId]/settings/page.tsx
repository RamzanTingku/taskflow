"use client";
import { projectAccess, type MemberDTO, type ProjectDTO, type ProjectRole } from "@taskflow/shared";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Shell, Topbar, useApp } from "@/components/Shell";
import { Avatar, Chev, Dropdown, ErrorPanel, Loading, MenuHead, MenuItem, Modal, useToast } from "@/components/ui";
import { api, errorMessage, json, session } from "@/lib/api";

export default function ProjectSettingsPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const router = useRouter();
  const [project, setProject] = useState<ProjectDTO | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(async () => setProject(await api<ProjectDTO>(`/projects/${projectId}`)), [projectId]);
  const first = useCallback(async () => {
    try {
      await load();
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, [load]);
  useEffect(() => {
    if (!session.get()) router.replace("/login");
    else void first();
  }, [first, router]);
  if (error) return <ErrorPanel error={error} onRetry={first} />;
  if (!project) return <Loading page label="Loading project settings" />;
  return (
    <Shell orgId={project.orgId} projectId={project.id}>
      <Settings project={project} reload={load} />
    </Shell>
  );
}

const SWATCHES = ["#e2431c", "#16140f", "#2f6b3a", "#1d4ed8", "#a16207", "#7c3aed"];
const ACCESS_LABEL = (a: ReturnType<typeof projectAccess>) => (a.canManage ? "Manage" : a.canEdit ? "Edit" : a.canView ? "Read" : "No access");

function Settings({ project, reload }: { project: ProjectDTO; reload: () => Promise<void> }) {
  const { members: orgMembers, refresh } = useApp();
  const toast = useToast();
  const router = useRouter();
  const [name, setName] = useState(project.name);
  const [confirm, setConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [removing, setRemoving] = useState(false);

  if (!project.access.canManage)
    return (
      <div className="center">
        <div className="wake__box">Only admins can change this project's settings.</div>
      </div>
    );

  async function update(patch: Record<string, unknown>, msg: string) {
    try {
      await api(`/projects/${project.id}`, { method: "PATCH", ...json(patch) });
      toast(msg);
      await Promise.all([reload(), refresh()]);
    } catch (e) {
      toast(errorMessage(e), { err: true });
    }
  }

  async function setRole(m: MemberDTO, role: ProjectRole | null) {
    try {
      await api(`/projects/${project.id}/members`, { method: "POST", ...json({ userId: m.user.id, role }) });
      toast(role ? `${m.user.name}: project ${role.toLowerCase()}` : `${m.user.name}: back to their org role`);
      await reload();
    } catch (e) {
      toast(errorMessage(e), { err: true });
    }
  }

  const explicit = new Map(project.members.filter((m) => m.projectRole).map((m) => [m.user.id, m.projectRole!]));

  return (
    <>
      <Topbar
        crumb={
          <>
            <Link href={`/p/${project.id}`}>{project.name}</Link>
            <span>/</span>
            <span>Settings</span>
          </>
        }
        title="Project settings"
      >
        <Link className="btn" href={`/p/${project.id}`}>
          ← Back to board
        </Link>
      </Topbar>
      <div className="page">
        <section style={{ display: "grid", gap: 14, maxWidth: 620 }}>
          <h2 className="h2">Basics</h2>
          <form
            className="inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim() && name !== project.name) void update({ name: name.trim() }, "Renamed");
            }}
          >
            <div className="field">
              <label htmlFor="pname">Name</label>
              <input id="pname" className="input" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <button className="btn btn--ink" disabled={!name.trim() || name === project.name}>
              Save
            </button>
          </form>
          <div className="field">
            <span className="label">Colour</span>
            <div style={{ display: "flex", gap: 8 }}>
              {SWATCHES.map((c) => (
                <button
                  key={c}
                  aria-label={`Colour ${c}`}
                  aria-pressed={project.color === c}
                  onClick={() => void update({ color: c }, "Colour updated")}
                  style={{ width: 28, height: 28, background: c, border: "1.5px solid var(--ink)", boxShadow: project.color === c ? "3px 3px 0 var(--ink)" : "none", padding: 0 }}
                />
              ))}
            </div>
          </div>
          <div className="field">
            <span className="label">Visibility</span>
            <div className="seg">
              <button aria-pressed={project.visibility === "ORG"} onClick={() => project.visibility !== "ORG" && void update({ visibility: "ORG" }, "Now visible to the organisation")}>
                Whole organisation
              </button>
              <button aria-pressed={project.visibility === "PRIVATE"} onClick={() => project.visibility !== "PRIVATE" && void update({ visibility: "PRIVATE" }, "Project is now private")}>
                Private
              </button>
            </div>
            <span className="dim" style={{ fontSize: 10.5 }}>
              Making a project private takes it away from everyone below admin who isn't listed as a project member, live, including open boards.
            </span>
          </div>
        </section>

        <section style={{ display: "grid", gap: 12 }}>
          <h2 className="h2">Access</h2>
          <p className="dim" style={{ margin: 0 }}>
            Everyone's access comes from their organisation role. Give someone a project role to add them to a private project, or to limit them to
            reading this one.
          </p>
          <table className="ledger-table">
            <thead>
              <tr>
                <th>Person</th>
                <th>Org role</th>
                <th style={{ width: 210 }}>Project role</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {orgMembers.map((m) => {
                const pr = explicit.get(m.user.id) ?? null;
                const access = projectAccess(m.role, project.visibility, pr);
                const fixed = m.role === "OWNER" || m.role === "ADMIN";
                return (
                  <tr key={m.user.id}>
                    <td>
                      <span style={{ display: "flex", gap: 10, alignItems: "center" }}>
                        <Avatar user={m.user} />
                        {m.user.name}
                      </span>
                    </td>
                    <td>
                      <span className="pill">{m.role}</span>
                    </td>
                    <td>
                      {fixed ? (
                        <span className="dim">Admins manage every project</span>
                      ) : (
                        <Dropdown
                          label={`Project role for ${m.user.name}`}
                          buttonClass="pick"
                          button={
                            <>
                              <span className="caps">{pr ?? "From org role"}</span>
                              <Chev />
                            </>
                          }
                        >
                          <MenuHead>Project role</MenuHead>
                          <MenuItem checked={!pr} onSelect={() => pr && void setRole(m, null)}>
                            From org role
                          </MenuItem>
                          <MenuItem checked={pr === "EDITOR"} onSelect={() => pr !== "EDITOR" && void setRole(m, "EDITOR")}>
                            Editor: move & edit tickets
                          </MenuItem>
                          <MenuItem checked={pr === "VIEWER"} onSelect={() => pr !== "VIEWER" && void setRole(m, "VIEWER")}>
                            Viewer: read only
                          </MenuItem>
                        </Dropdown>
                      )}
                    </td>
                    <td>
                      <span className={`pill${access.canEdit ? " pill--ink" : ""}`} style={!access.canView ? { opacity: 0.5 } : undefined}>
                        {ACCESS_LABEL(access)}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        <section style={{ display: "grid", gap: 12, maxWidth: 620 }}>
          <h2 className="h2">Columns</h2>
          <table className="ledger-table">
            <tbody>
              {project.columns.map((c, i) => (
                <tr key={c.id}>
                  <td className="serif dim" style={{ width: 40, fontSize: 18 }}>
                    {i + 1}.
                  </td>
                  <td>{c.name}</td>
                  <td className="dim">{c.wipLimit ? `WIP limit ${c.wipLimit}` : "No limit"}</td>
                  <td className="dim tabnum" style={{ textAlign: "right" }}>
                    {project.tasks.filter((t) => t.columnId === c.id).length} tickets
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <span className="dim" style={{ fontSize: 10.5 }}>
            Add columns from the end of the board. The last column counts as “done” for progress.
          </span>
        </section>

        <section className="slip" data-tag="DANGER" style={{ maxWidth: 620 }}>
          <b>Delete this project</b>
          <span className="dim">All {project.tasks.length} tickets, comments and attachments go with it.</span>
          <button className="btn btn--signal" style={{ justifySelf: "start" }} onClick={() => setDeleting(true)}>
            Delete project
          </button>
        </section>
      </div>
      {deleting && (
        <Modal
          title={`Delete ${project.name}?`}
          onClose={() => setDeleting(false)}
          footer={
            <>
              <button className="btn btn--ghost" onClick={() => setDeleting(false)}>
                Cancel
              </button>
              <button
                className="btn btn--signal"
                disabled={confirm !== project.key || removing}
                aria-busy={removing}
                onClick={async () => {
                  setRemoving(true);
                  try {
                    await api(`/projects/${project.id}`, { method: "DELETE" });
                    await refresh();
                    router.replace(`/o/${project.orgId}`);
                  } catch (e) {
                    toast(errorMessage(e), { err: true });
                    setRemoving(false);
                  }
                }}
              >
                {removing ? "Deleting…" : "Delete for everyone"}
              </button>
            </>
          }
        >
          <p style={{ margin: 0 }}>This can't be undone. Type the ticket prefix to confirm.</p>
          <div className="field">
            <label htmlFor="confirm">Type {project.key}</label>
            <input id="confirm" className="input" value={confirm} onChange={(e) => setConfirm(e.target.value.toUpperCase())} autoFocus />
          </div>
        </Modal>
      )}
    </>
  );
}
