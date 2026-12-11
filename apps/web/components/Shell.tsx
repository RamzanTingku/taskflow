"use client";
import {
  hasOrgRole,
  WS,
  type MemberDTO,
  type NotificationDTO,
  type OrgDTO,
  type ProjectSummaryDTO,
  type MeDTO,
} from "@taskflow/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Socket } from "socket.io-client";
import { api, ApiError, errorMessage, getProviders, json, session, signOut } from "@/lib/api";
import { disablePush, enablePush, pushState, registerWorker, type PushState } from "@/lib/push";
import { useSocket } from "@/lib/useSocket";
import { Avatar, Chev, Dropdown, ErrorPanel, Loading, MenuHead, MenuItem, MenuSep, Modal, ROLE_COPY, timeAgo, Toasts, useToast } from "./ui";
import { WakeGate } from "./WakeGate";

interface AppCtx {
  me: MeDTO;
  socket: Socket | null;
  orgs: OrgDTO[];
  org: OrgDTO | null;
  projects: ProjectSummaryDTO[];
  members: MemberDTO[];
  refresh: () => Promise<void>;
  newProject: () => void;
}
const Ctx = createContext<AppCtx | null>(null);
export const useApp = () => useContext(Ctx)!;
export const LAST_ORG = "taskflow.org";

/** Authenticated app frame: one socket, the org's projects and people, and the side panel. */
export function Shell({ orgId, projectId, children }: { orgId: string; projectId?: string; children: ReactNode }) {
  return (
    <WakeGate>
      <Toasts>
        <ShellInner orgId={orgId} projectId={projectId}>
          {children}
        </ShellInner>
      </Toasts>
    </WakeGate>
  );
}

function ShellInner({ orgId, projectId, children }: { orgId: string; projectId?: string; children: ReactNode }) {
  const router = useRouter();
  const toast = useToast();
  const [me, setMe] = useState<MeDTO | null>(null);
  const [orgs, setOrgs] = useState<OrgDTO[]>([]);
  const [projects, setProjects] = useState<ProjectSummaryDTO[]>([]);
  const [members, setMembers] = useState<MemberDTO[]>([]);
  const [modal, setModal] = useState<"org" | "project" | null>(null);
  const [mailOn, setMailOn] = useState(false);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);
  const readyRef = useRef(false);
  useEffect(() => {
    void getProviders().then((p) => setMailOn(p.email));
  }, []);
  const socket = useSocket();

  /**
   * Loads the organisations, this org's projects and people. Never throws: the first load shows
   * an error page with a retry; later refreshes keep what's on screen and show a toast.
   */
  const refresh = useCallback(async () => {
    try {
      const [os, ps, ms] = await Promise.all([
        api<OrgDTO[]>("/orgs"),
        api<ProjectSummaryDTO[]>(`/orgs/${orgId}/projects`),
        api<MemberDTO[]>(`/orgs/${orgId}/members`),
      ]);
      setOrgs(os);
      setProjects(ps);
      setMembers(ms);
      setLoadError(null);
      readyRef.current = true;
      setReady(true);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 403 || e.status === 404)) {
        // Removed from this organisation (or never in it): go to one we're still in.
        localStorage.removeItem(LAST_ORG);
        router.replace("/");
      } else if (readyRef.current) {
        toast(errorMessage(e), { err: true });
      } else {
        setLoadError(e);
      }
    }
  }, [orgId, router, toast]);

  useEffect(() => {
    const s = session.get();
    if (!s) {
      router.replace(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
      return;
    }
    setMe(s.user);
    // The cached profile can be stale (verified elsewhere, renamed): refresh it.
    api<MeDTO>("/auth/me").then((m) => {
      session.setUser(m);
      setMe(m);
    }, () => {});
    localStorage.setItem(LAST_ORG, orgId);
    void refresh();
    void registerWorker();
  }, [orgId, refresh, router]);

  // Roles, membership or project visibility changed somewhere: refetch what we can see.
  useEffect(() => {
    if (!socket) return;
    const onAccess = () => void refresh();
    socket.on(WS.ACCESS_CHANGED, onAccess);
    return () => {
      socket.off(WS.ACCESS_CHANGED, onAccess);
    };
  }, [socket, refresh]);

  if (loadError && !ready) return <ErrorPanel error={loadError} onRetry={refresh} back={null} />;
  if (!me || !ready) return <Loading page label="Loading workspace" />;
  const org = orgs.find((o) => o.id === orgId) ?? null;
  const ctx: AppCtx = { me, socket, orgs, org, projects, members, refresh, newProject: () => setModal("project") };

  return (
    <Ctx.Provider value={ctx}>
      <div className="shell">
        <aside className="side" aria-label="Navigation">
          <Link href="/" className="wordmark">
            Task<b>flow.</b>
          </Link>

          <Dropdown
            label="Switch organisation"
            block
            buttonClass="org-btn"
            button={
              <>
                <span className="org-logo">{org?.name.slice(0, 2).toUpperCase() ?? "··"}</span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{org?.name ?? "…"}</span>
                  <span className="caps dim" style={{ fontSize: 9, fontWeight: 400 }}>
                    {org ? `${org.memberCount} people · ${org.role.toLowerCase()}` : ""}
                  </span>
                </span>
                <Chev />
              </>
            }
          >
            <MenuHead>Organisations</MenuHead>
            {orgs.map((o) => (
              <MenuItem key={o.id} checked={o.id === orgId} onSelect={() => router.push(`/o/${o.id}`)}>
                <span className="org-logo" style={{ width: 22, height: 22, fontSize: 9 }}>
                  {o.name.slice(0, 2).toUpperCase()}
                </span>
                <span style={{ flex: 1 }}>{o.name}</span>
                <span className="caps" style={{ fontSize: 9 }}>
                  {o.role}
                </span>
              </MenuItem>
            ))}
            <MenuSep />
            <MenuItem onSelect={() => router.push(`/o/${orgId}/members`)}>People &amp; invites</MenuItem>
            <MenuItem onSelect={() => setModal("org")}>+ New organisation</MenuItem>
            <MenuSep />
            <MenuItem onSelect={() => router.push("/account")}>Account &amp; security</MenuItem>
            <MenuItem onSelect={signOut}>Sign out · {me.email}</MenuItem>
          </Dropdown>

          <div className="side__label">
            <span>Projects · {projects.length}</span>
            {org && hasOrgRole(org.role, "ADMIN") && (
              <button onClick={() => setModal("project")} aria-label="New project" title="New project">
                +
              </button>
            )}
          </div>
          <nav className="side__projects">
            {projects.map((p) => {
              const pct = p.taskCount ? Math.round((p.doneCount / p.taskCount) * 100) : 0;
              return (
                <Link
                  key={p.id}
                  href={`/p/${p.id}`}
                  className="proj"
                  aria-current={p.id === projectId ? "page" : undefined}
                  style={{ ["--proj-c" as string]: p.color }}
                >
                  <span className="proj__name">
                    {p.name}
                    {p.visibility === "PRIVATE" && <span className="lock">Private</span>}
                  </span>
                  <span className="proj__meta tabnum">
                    {p.key} · {p.taskCount} tickets · {pct}% done{!p.access.canEdit ? " · read-only" : ""}
                  </span>
                  <span className="bar" aria-hidden>
                    <i style={{ width: `${pct}%`, background: p.color }} />
                  </span>
                </Link>
              );
            })}
            {!projects.length && <div className="empty">No projects you can see yet.</div>}
          </nav>

          <div className="side__label side__wide">
            <span>People · {members.length}</span>
            <Link href={`/o/${orgId}/members`} className="caps" style={{ fontSize: 9, textDecoration: "none" }}>
              {org && hasOrgRole(org.role, "ADMIN") ? "Invite →" : "All →"}
            </Link>
          </div>
          <div className="side__wide" style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
            {members.slice(0, 12).map((m) => (
              <Avatar key={m.user.id} user={m.user} title={`${m.user.name} · ${m.role.toLowerCase()}`} />
            ))}
          </div>

          <div className="role-card side__wide">
            <div className="me-row">
              <Avatar user={me} size="lg" />
              <div style={{ minWidth: 0 }}>
                <Link href="/account" style={{ display: "block", fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", color: "inherit" }}>
                  {me.name}
                </Link>
                <div className="caps" style={{ fontSize: 9 }}>
                  {org ? <span className="pill pill--ink">{org.role}</span> : null}
                </div>
              </div>
            </div>
            {org && <div className="dim" style={{ fontSize: 10.5 }}>{ROLE_COPY[org.role]}</div>}
            <button className="btn btn--ghost btn--sm" style={{ justifySelf: "start", paddingLeft: 0 }} onClick={signOut}>
              Sign out
            </button>
          </div>
        </aside>
        <main className="main">
          {mailOn && !me.emailVerified && !me.isDemo && <VerifyBar email={me.email} />}
          {children}
        </main>
      </div>
      {modal === "org" && <NewOrgModal onClose={() => setModal(null)} />}
      {modal === "project" && (
        <NewProjectModal
          orgId={orgId}
          onClose={() => setModal(null)}
          onCreated={(p) => {
            setModal(null);
            toast(`Project ${p.name} created`);
            void refresh();
            router.push(`/p/${p.id}`);
          }}
        />
      )}
    </Ctx.Provider>
  );
}

// ---------- Email verification reminder ----------
function VerifyBar({ email }: { email: string }) {
  const [state, setState] = useState<"idle" | "sent" | string>("idle");
  return (
    <div className="verify-bar" role="status">
      <span>
        <b>Confirm {email}.</b> Until then you can&apos;t invite people, and invitations sent to this address wait.
      </span>
      {state === "sent" ? (
        <span className="caps" style={{ fontSize: 10 }}>Link sent · check your inbox</span>
      ) : (
        <button
          className="btn btn--sm"
          onClick={() =>
            api("/auth/verify-email/send", { method: "POST" }).then(
              () => setState("sent"),
              (e: Error) => setState(e.message),
            )
          }
        >
          Send link
        </button>
      )}
      {state !== "idle" && state !== "sent" && <span className="err">{state}</span>}
    </div>
  );
}

// ---------- Top bar ----------
export function Topbar({ crumb, title, children }: { crumb: ReactNode; title: ReactNode; children?: ReactNode }) {
  return (
    <header className="topbar">
      <div style={{ minWidth: 0 }}>
        <div className="crumb">{crumb}</div>
        <h1 className="title">{title}</h1>
      </div>
      <div className="tools">
        {children}
        <Bell />
      </div>
    </header>
  );
}

// ---------- Notifications ----------
function Bell() {
  const { socket } = useApp();
  const router = useRouter();
  const toast = useToast();
  const [items, setItems] = useState<NotificationDTO[]>([]);
  const [unread, setUnread] = useState(0);
  const [push, setPush] = useState<PushState | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api<{ unread: number; items: NotificationDTO[] }>("/notifications");
      setItems(r.items);
      setUnread(r.unread);
    } catch {
      // The inbox isn't essential: leave it as it was and try again on the next refresh.
    }
  }, []);

  useEffect(() => {
    void load();
    pushState().then(setPush).catch(() => setPush("unsupported"));
  }, [load]);

  const go = useCallback(
    (n: NotificationDTO) => {
      if (!n.readAt) {
        void api(`/notifications/${n.id}/read`, { method: "POST" }).catch(() => {});
        setItems((l) => l.map((x) => (x.id === n.id ? { ...x, readAt: new Date().toISOString() } : x)));
        setUnread((u) => Math.max(0, u - 1));
      }
      if (n.projectId) router.push(`/p/${n.projectId}${n.taskId ? `?ticket=${n.taskId}` : ""}`);
    },
    [router],
  );

  useEffect(() => {
    if (!socket) return;
    const onNote = (n: NotificationDTO) => {
      setItems((l) => [n, ...l.filter((x) => x.id !== n.id)].slice(0, 50));
      setUnread((u) => u + 1);
      toast(n.title, { action: n.projectId ? { label: "Open", run: () => go(n) } : undefined });
    };
    socket.on(WS.NOTIFICATION, onNote);
    return () => {
      socket.off(WS.NOTIFICATION, onNote);
    };
  }, [socket, toast, go]);

  async function togglePush() {
    try {
      setPush(push === "on" ? await disablePush() : await enablePush());
    } catch (e) {
      toast(errorMessage(e), { err: true });
    }
  }

  const pushLabel: Record<PushState, string> = {
    on: "Browser push: on",
    off: "Turn on browser push",
    denied: "Push blocked in browser settings",
    unsupported: "Push not supported here",
    unavailable: "Push not configured on server",
  };

  return (
    <Dropdown
      label={`Notifications, ${unread} unread`}
      buttonClass="icon-btn"
      menuClass="menu--right menu--wide"
      button={
        <>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
            <path d="M3 12h10l-1.5-2V6.5a3.5 3.5 0 0 0-7 0V10L3 12Zm3.5 1.5h3" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </svg>
          {unread > 0 && <span className="badge tabnum">{unread > 99 ? "99+" : unread}</span>}
        </>
      }
    >
      <MenuHead>
        <span>Inbox · {unread} unread</span>
        {unread > 0 && (
          <button
            className="btn btn--ghost btn--sm"
            onClick={async () => {
              try {
                await api("/notifications/read", { method: "POST" });
                setUnread(0);
                setItems((l) => l.map((x) => ({ ...x, readAt: x.readAt ?? new Date().toISOString() })));
              } catch (e) {
                toast(errorMessage(e), { err: true });
              }
            }}
          >
            Mark all read
          </button>
        )}
      </MenuHead>
      <div style={{ maxHeight: 300, overflowY: "auto" }}>
        {items.length === 0 && <div className="empty" style={{ margin: 6 }}>Nothing yet. Assignments, mentions and moves land here.</div>}
        {items.map((n) => (
          <MenuItem key={n.id} onSelect={() => go(n)}>
            <span className={`note${n.readAt ? "" : " note--unread"}`} style={{ border: 0, padding: 0, background: "transparent" }}>
              <Avatar user={n.actor} size="sm" />
              <span style={{ minWidth: 0 }}>
                <span className="note__title" style={{ display: "block" }}>
                  {n.title}
                </span>
                <span className="note__body" style={{ display: "block" }}>
                  {n.body}
                </span>
              </span>
              <span className="note__when">{timeAgo(n.createdAt)}</span>
            </span>
          </MenuItem>
        ))}
      </div>
      <MenuSep />
      {push && (
        <MenuItem keepOpen onSelect={() => (push === "on" || push === "off") && void togglePush()}>
          <span className="live-dot" style={{ animation: push === "on" ? undefined : "none", background: push === "on" ? "var(--ok)" : "var(--hair)" }} />
          <span style={{ flex: 1 }}>{pushLabel[push]}</span>
          {push === "on" && <span className="caps dim">Turn off</span>}
        </MenuItem>
      )}
      <MenuItem
        onSelect={async () => {
          try {
            await api("/push/test", { method: "POST" });
            toast("Test notification sent");
          } catch (e) {
            toast(errorMessage(e), { err: true });
          }
        }}
      >
        Send me a test notification
      </MenuItem>
    </Dropdown>
  );
}

// ---------- Creation modals ----------
function NewOrgModal({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const o = await api<OrgDTO>("/orgs", { method: "POST", ...json({ name }) });
      router.push(`/o/${o.id}`);
      onClose();
    } catch (x) {
      setErr(errorMessage(x));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="New organisation" onClose={onClose}>
      <form onSubmit={submit} style={{ display: "grid", gap: 16 }}>
        <p className="dim" style={{ margin: 0 }}>
          You'll be its owner. Invite people and create projects next.
        </p>
        <div className="field">
          <label htmlFor="org-name">Name</label>
          <input id="org-name" className="input" autoFocus required value={name} onChange={(e) => setName(e.target.value)} placeholder="Northwind Studio" />
        </div>
        {err && (
          <div className="err" role="alert">
            {err}
          </div>
        )}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn--ink" disabled={busy} aria-busy={busy}>
            {busy ? "Creating…" : "Create organisation"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

const SWATCHES = ["#e2431c", "#16140f", "#2f6b3a", "#1d4ed8", "#a16207", "#7c3aed"];

export function NewProjectModal({ orgId, onClose, onCreated }: { orgId: string; onClose: () => void; onCreated: (p: ProjectSummaryDTO) => void }) {
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [keyTouched, setKeyTouched] = useState(false);
  const [visibility, setVisibility] = useState<"ORG" | "PRIVATE">("ORG");
  const [color, setColor] = useState(SWATCHES[0]!);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const autoKey = name.replace(/[^A-Za-z ]/g, "").split(/\s+/).filter(Boolean).map((w) => w[0]).join("").toUpperCase().slice(0, 4) || name.slice(0, 3).toUpperCase();
  const k = keyTouched ? key : autoKey.length >= 2 ? autoKey : (autoKey + "XX").slice(0, 2);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      onCreated(await api<ProjectSummaryDTO>(`/orgs/${orgId}/projects`, { method: "POST", ...json({ name, key: k, visibility, color }) }));
    } catch (x) {
      setErr(errorMessage(x));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="New project" onClose={onClose}>
      <form onSubmit={submit} style={{ display: "grid", gap: 16 }}>
        <div className="grid2">
          <div className="field">
            <label htmlFor="p-name">Name</label>
            <input id="p-name" className="input" autoFocus required value={name} onChange={(e) => setName(e.target.value)} placeholder="Website redesign" />
          </div>
          <div className="field">
            <label htmlFor="p-key">Ticket prefix</label>
            <input
              id="p-key"
              className="input"
              value={k}
              maxLength={5}
              onChange={(e) => {
                setKeyTouched(true);
                setKey(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""));
              }}
            />
          </div>
        </div>
        <div className="field">
          <span className="label">Who can see it</span>
          <div className="seg">
            <button type="button" aria-pressed={visibility === "ORG"} onClick={() => setVisibility("ORG")}>
              Whole organisation
            </button>
            <button type="button" aria-pressed={visibility === "PRIVATE"} onClick={() => setVisibility("PRIVATE")}>
              Private
            </button>
          </div>
          <span className="dim" style={{ fontSize: 10.5 }}>
            {visibility === "ORG"
              ? "Members can edit, viewers can read. Admins manage it."
              : "Only admins and people you add in project settings can see it."}
          </span>
        </div>
        <div className="field">
          <span className="label">Colour</span>
          <div style={{ display: "flex", gap: 8 }}>
            {SWATCHES.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Colour ${c}`}
                aria-pressed={color === c}
                onClick={() => setColor(c)}
                style={{ width: 28, height: 28, background: c, border: "1.5px solid var(--ink)", boxShadow: color === c ? "3px 3px 0 var(--ink)" : "none", padding: 0 }}
              />
            ))}
          </div>
        </div>
        {err && (
          <div className="err" role="alert">
            {err}
          </div>
        )}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn--ink" disabled={busy} aria-busy={busy}>
            {busy ? "Creating…" : "Create project"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
