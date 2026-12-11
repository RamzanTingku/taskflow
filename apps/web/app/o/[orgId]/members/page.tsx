"use client";
import { hasOrgRole, ORG_ROLES, type InviteDTO, type MemberDTO, type OrgRole } from "@taskflow/shared";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Shell, Topbar, useApp } from "@/components/Shell";
import { Avatar, Chev, Dropdown, ErrorPanel, MenuHead, MenuItem, Modal, ROLE_COPY, timeAgo, useAction, useToast } from "@/components/ui";
import { api, errorMessage, json } from "@/lib/api";

export default function MembersPage() {
  const { orgId } = useParams<{ orgId: string }>();
  return (
    <Shell orgId={orgId}>
      <Members orgId={orgId} />
    </Shell>
  );
}

function RoleMenu({ value, options, onChange, disabled }: { value: OrgRole; options: readonly OrgRole[]; onChange: (r: OrgRole) => void; disabled?: boolean }) {
  return (
    <Dropdown
      label={`Role: ${value}`}
      buttonClass="pick"
      disabled={disabled}
      button={
        <>
          <span className="caps">{value}</span>
          {!disabled && <Chev />}
        </>
      }
    >
      <MenuHead>Role</MenuHead>
      {options.map((r) => (
        <MenuItem key={r} checked={r === value} onSelect={() => r !== value && onChange(r)}>
          <span style={{ display: "grid", gap: 2 }}>
            <b className="caps">{r}</b>
            <span style={{ fontSize: 10, opacity: 0.75, whiteSpace: "normal", maxWidth: 260 }}>{ROLE_COPY[r]}</span>
          </span>
        </MenuItem>
      ))}
    </Dropdown>
  );
}

function Members({ orgId }: { orgId: string }) {
  const { org, me, members, refresh } = useApp();
  const toast = useToast();
  const router = useRouter();
  const [invites, setInvites] = useState<InviteDTO[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<OrgRole>("MEMBER");
  const [lastLink, setLastLink] = useState<string | null>(null);
  const [removing, setRemoving] = useState<MemberDTO | null>(null);
  const [removingBusy, setRemovingBusy] = useState(false);
  const isAdmin = !!org && hasOrgRole(org.role, "ADMIN");
  const isOwner = org?.role === "OWNER";

  const [invitesError, setInvitesError] = useState<unknown>(null);
  const { run, busy } = useAction();
  const loadInvites = useCallback(async () => {
    if (!isAdmin) return;
    try {
      setInvites(await api<InviteDTO[]>(`/orgs/${orgId}/invites`));
      setInvitesError(null);
    } catch (e) {
      setInvitesError(e);
    }
  }, [isAdmin, orgId]);
  useEffect(() => {
    void loadInvites();
  }, [loadInvites]);

  if (!org) return null;

  async function setMemberRole(m: MemberDTO, r: OrgRole) {
    try {
      await api(`/orgs/${orgId}/members/${m.user.id}`, { method: "PATCH", ...json({ role: r }) });
      toast(`${m.user.name} is now ${r.toLowerCase()}`);
      await refresh();
    } catch (e) {
      toast(errorMessage(e), { err: true });
    }
  }

  async function remove(m: MemberDTO) {
    setRemovingBusy(true);
    try {
      await api(`/orgs/${orgId}/members/${m.user.id}`, { method: "DELETE" });
      setRemoving(null);
      if (m.user.id === me.id) {
        localStorage.removeItem("taskflow.org");
        router.replace("/");
      } else {
        toast(`${m.user.name} removed`);
        await refresh();
      }
    } catch (e) {
      toast(errorMessage(e), { err: true });
    } finally {
      setRemovingBusy(false);
    }
  }

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    if (busy === "invite") return;
    await run("invite", async () => {
      const i = await api<InviteDTO>(`/orgs/${orgId}/invites`, { method: "POST", ...json({ email, role }) });
      setEmail("");
      setLastLink(i.link ?? null);
      toast(i.link ? `Invite created for ${i.email}: share the link below` : `Invite sent to ${i.email}`);
      await loadInvites();
    });
  }

  const roleOptions = (isOwner ? ORG_ROLES : ORG_ROLES.filter((r) => r !== "OWNER")) as readonly OrgRole[];

  return (
    <>
      <Topbar
        crumb={
          <>
            <span>{org.name}</span>
            <span>/</span>
            <span>People</span>
          </>
        }
        title="People & roles"
      />
      <div className="page">
        {isAdmin && (
          <section style={{ display: "grid", gap: 12 }}>
            <h2 className="h2">Invite someone</h2>
            <form className="inline-form" onSubmit={invite}>
              <div className="field">
                <label htmlFor="inv-email">Email</label>
                <input id="inv-email" type="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" />
              </div>
              <div className="field" style={{ flex: "0 0 180px", minWidth: 0 }}>
                <span className="label">As</span>
                <RoleMenu value={role} options={(isOwner ? ["ADMIN", "MEMBER", "VIEWER"] : ["MEMBER", "VIEWER"]) as OrgRole[]} onChange={setRole} />
              </div>
              <button className="btn btn--ink" disabled={busy === "invite"} aria-busy={busy === "invite"}>
                {busy === "invite" ? "Sending…" : "Send invite"}
              </button>
            </form>
            <span className="dim" style={{ fontSize: 10.5 }}>
              They get an email with a link that's valid for 7 days. If they already have an account, they also get a notification. Signing up with
              the invited address joins automatically.
            </span>
            {lastLink && (
              <div className="slip" data-tag="INVITE LINK">
                <span className="copy">{lastLink}</span>
                <button
                  className="btn btn--sm"
                  style={{ justifySelf: "start" }}
                  onClick={() => {
                    void navigator.clipboard.writeText(lastLink);
                    toast("Link copied");
                  }}
                >
                  Copy link
                </button>
              </div>
            )}
          </section>
        )}

        <section style={{ display: "grid", gap: 12 }}>
          <h2 className="h2">Members · {members.length}</h2>
          <table className="ledger-table">
            <thead>
              <tr>
                <th>Person</th>
                <th>Email</th>
                <th style={{ width: 200 }}>Role</th>
                <th style={{ width: 110 }} />
              </tr>
            </thead>
            <tbody>
              {members.map((m) => {
                const self = m.user.id === me.id;
                const editable = isAdmin && !self && (isOwner || m.role !== "OWNER");
                return (
                  <tr key={m.user.id}>
                    <td>
                      <span style={{ display: "flex", gap: 10, alignItems: "center" }}>
                        <Avatar user={m.user} />
                        <b>{m.user.name}</b>
                        {self && <span className="pill">You</span>}
                      </span>
                    </td>
                    <td className="dim">{m.user.email}</td>
                    <td>
                      {editable ? (
                        <RoleMenu value={m.role} options={roleOptions} onChange={(r) => void setMemberRole(m, r)} />
                      ) : (
                        <span className={`pill${m.role === "OWNER" ? " pill--ink" : ""}`}>{m.role}</span>
                      )}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      {(editable || self) && (
                        <button className="btn btn--ghost btn--sm" onClick={() => setRemoving(m)}>
                          {self ? "Leave" : "Remove"}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        {isAdmin && (
          <section style={{ display: "grid", gap: 12 }}>
            <h2 className="h2">Pending invites · {invites.length}</h2>
            {invitesError != null ? (
              <ErrorPanel inline error={invitesError} title="Couldn't load pending invites" onRetry={loadInvites} />
            ) : invites.length === 0 ? (
              <div className="empty">No open invites.</div>
            ) : (
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Invited by</th>
                    <th>Expires</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {invites.map((i) => (
                    <tr key={i.id}>
                      <td>{i.email}</td>
                      <td>
                        <span className="pill">{i.role}</span>
                      </td>
                      <td className="dim">
                        {i.invitedBy}, {timeAgo(i.createdAt)} ago
                      </td>
                      <td className="dim tabnum">{new Date(i.expiresAt).toLocaleDateString()}</td>
                      <td style={{ textAlign: "right" }}>
                        <button
                          className="btn btn--ghost btn--sm"
                          disabled={busy === `revoke:${i.id}`}
                          aria-busy={busy === `revoke:${i.id}`}
                          onClick={() =>
                            void run(`revoke:${i.id}`, async () => {
                              await api(`/orgs/${orgId}/invites/${i.id}`, { method: "DELETE" });
                              await loadInvites();
                            }, { ok: "Invite revoked" })
                          }
                        >
                          {busy === `revoke:${i.id}` ? "Revoking…" : "Revoke"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        )}
      </div>
      {removing && (
        <Modal
          title={removing.user.id === me.id ? `Leave ${org.name}?` : `Remove ${removing.user.name}?`}
          onClose={() => setRemoving(null)}
          footer={
            <>
              <button className="btn btn--ghost" onClick={() => setRemoving(null)}>
                Cancel
              </button>
              <button className="btn btn--signal" onClick={() => void remove(removing)} disabled={removingBusy} aria-busy={removingBusy}>
                {removingBusy ? "One moment…" : removing.user.id === me.id ? "Leave organisation" : "Remove"}
              </button>
            </>
          }
        >
          <p style={{ margin: 0 }}>
            {removing.user.id === me.id
              ? "You'll lose access to its projects straight away. An admin can invite you back."
              : "They lose access immediately, including any board they have open. Their tickets and comments stay."}
          </p>
        </Modal>
      )}
    </>
  );
}
