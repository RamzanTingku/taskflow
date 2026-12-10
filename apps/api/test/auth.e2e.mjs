// End-to-end checks for authentication and authorization against a running API + Mailpit.
//   docker compose up -d db redis storage mailpit && pnpm --filter @taskflow/api dev
//   pnpm --filter @taskflow/api test:e2e:auth
// Auth routes are rate limited per IP, so wait a minute between runs.
const API = process.env.API_URL ?? "http://localhost:4000";
const MAIL = process.env.MAILPIT_URL ?? "http://localhost:8026/api/v1";
const run = Date.now().toString(36);
const pw = () => "pw-" + Math.random().toString(36).slice(2) + "-X9";
let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { cond ? pass++ : fail++; console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra && !cond ? "  → " + extra : ""}`); };

async function req(method, path, { token, body, ua } = {}) {
  const r = await fetch(API + path, {
    method,
    headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }), ...(ua && { "user-agent": ua }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, body: json };
}
async function mailLink(to, kind) {
  for (let i = 0; i < 20; i++) {
    const s = await (await fetch(`${MAIL}/search?query=${encodeURIComponent(`to:"${to}"`)}`)).json();
    for (const m of s.messages ?? []) {
      const full = await (await fetch(`${MAIL}/message/${m.ID}`)).json();
      const hit = full.Text.match(new RegExp(`https?://\\S+/${kind}\\?token=([\\w-]+)`));
      if (hit) return hit[1];
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return null;
}
const register = (email, password, extra = {}) => req("POST", "/auth/register", { body: { email, password, name: extra.name ?? "Test " + email.split("@")[0], ...extra }, ua: extra.ua });

// ---------- 1. Verification gates inviting; invites by email need a verified address ----------
const aEmail = `owner-${run}@example.com`, aPw = pw();
const a = (await register(aEmail, aPw, { orgName: "Acme " + run })).body;
ok("register returns MeDTO, unverified", a.user?.emailVerified === false && a.user.hasPassword === true);
const aOrg = (await req("GET", "/orgs", { token: a.accessToken })).body[0];
const victim = `invitee-${run}@example.com`;
let r = await req("POST", `/orgs/${aOrg.id}/invites`, { token: a.accessToken, body: { email: victim, role: "MEMBER" } });
ok("unverified owner can't send invites (403)", r.status === 403, r.status);

const vTok = await mailLink(aEmail, "verify");
ok("verification email delivered", !!vTok);
r = await req("POST", "/auth/verify-email", { body: { token: vTok } });
ok("verify-email marks verified", r.status === 200 && r.body.emailVerified === true, JSON.stringify(r.body));
r = await req("POST", "/auth/verify-email", { body: { token: vTok } });
ok("verification link is single-use (400)", r.status === 400, r.status);

r = await req("POST", `/orgs/${aOrg.id}/invites`, { token: a.accessToken, body: { email: victim, role: "MEMBER" } });
ok("verified owner can invite", r.status === 201, r.status);
const inviteToken = r.body.link.split("/invite/")[1];

// Squatter signs up with the invited address but without the link: must NOT join.
const sq = (await register(victim, pw())).body;
const sqOrgs = (await req("GET", "/orgs", { token: sq.accessToken })).body;
ok("sign-up with invited email but no link doesn't join the org", !sqOrgs.some((o) => o.id === aOrg.id), JSON.stringify(sqOrgs.map((o) => o.name)));
// Their login (still unverified) must not auto-accept either.
await req("POST", "/auth/login", { body: { email: victim, password: "wrong" } });

// The real invitee uses the link (different email from the squatter) → joins and is verified.
const b2 = `linkuser-${run}@example.com`;
r = await req("POST", `/orgs/${aOrg.id}/invites`, { token: a.accessToken, body: { email: b2, role: "VIEWER" } });
const b2Tok = r.body.link.split("/invite/")[1];
const b = (await register(b2, pw(), { inviteToken: b2Tok })).body;
const bOrgs = (await req("GET", "/orgs", { token: b.accessToken })).body;
ok("sign-up through invite link joins and verifies", bOrgs.some((o) => o.id === aOrg.id && o.role === "VIEWER") && b.user.emailVerified === true);
r = await req("POST", `/invites/${inviteToken}/accept`, { token: b.accessToken });
ok("someone else's invite link is refused (403)", r.status === 403, r.status);

// ---------- 2. Sessions, change password ----------
const a2 = (await req("POST", "/auth/login", { body: { email: aEmail, password: aPw }, ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1" })).body;
r = await req("GET", "/auth/sessions", { token: a.accessToken });
ok("sessions lists both sign-ins, marks current", r.body.length >= 2 && r.body.filter((s) => s.current).length === 1, JSON.stringify(r.body));
ok("session device label from user agent", r.body.some((s) => s.device === "Safari · iOS"), JSON.stringify(r.body.map((s) => s.device)));

r = await req("POST", "/auth/password", { token: a.accessToken, body: { currentPassword: "nope-nope-nope", newPassword: pw() } });
ok("change password needs the current one (403)", r.status === 403, r.status);
const aPw2 = pw();
r = await req("POST", "/auth/password", { token: a.accessToken, body: { currentPassword: aPw, newPassword: aPw2 } });
ok("change password", r.status === 204, r.status);
r = await req("POST", "/auth/refresh", { body: { refreshToken: a2.refreshToken } });
ok("other device signed out after password change", r.status === 401, r.status);
r = await req("POST", "/auth/refresh", { body: { refreshToken: a.refreshToken } });
ok("current device stays signed in", r.status === 200, r.status);
const aTokens = r.body;

// ---------- 3. Forgot / reset ----------
r = await req("POST", "/auth/forgot-password", { body: { email: `nobody-${run}@example.com` } });
ok("forgot-password for unknown email still 204 (no enumeration)", r.status === 204, r.status);
r = await req("POST", "/auth/forgot-password", { body: { email: aEmail } });
const rTok = await mailLink(aEmail, "reset");
ok("reset email delivered", r.status === 204 && !!rTok);
const aPw3 = pw();
r = await req("POST", "/auth/reset-password", { body: { token: rTok, password: aPw3 } });
ok("reset password signs in", r.status === 200 && !!r.body.accessToken, r.status);
r = await req("POST", "/auth/refresh", { body: { refreshToken: aTokens.refreshToken } });
ok("reset signs out every earlier session", r.status === 401, r.status);
r = await req("POST", "/auth/reset-password", { body: { token: rTok, password: pw() } });
ok("reset link is single-use", r.status === 400, r.status);
r = await req("POST", "/auth/login", { body: { email: aEmail, password: aPw3 } });
ok("login with the new password", r.status === 200, r.status);
const aNow = r.body;

// ---------- 4. Demo restrictions ----------
const demo = (await req("POST", "/auth/demo")).body;
ok("demo MeDTO flags isDemo", demo.user.isDemo === true);
r = await req("POST", "/auth/password", { token: demo.accessToken, body: { currentPassword: "x", newPassword: pw() } });
ok("demo can't change password (403)", r.status === 403, r.status);
r = await req("DELETE", "/auth/me", { token: demo.accessToken, body: { confirmEmail: "demo@taskflow.dev" } });
ok("demo can't delete itself (403)", r.status === 403, r.status);
r = await req("POST", "/auth/sessions/revoke-others", { token: demo.accessToken });
ok("demo can't sign out other visitors (403)", r.status === 403, r.status);
r = await req("GET", "/auth/sessions", { token: demo.accessToken });
ok("demo sees only its own session", r.body.length === 1 && r.body[0].current, r.body.length);
const demoOrg = (await req("GET", "/orgs", { token: demo.accessToken })).body[0];
const spamTo = `spam-target-${run}@example.com`;
r = await req("POST", `/orgs/${demoOrg.id}/invites`, { token: demo.accessToken, body: { email: spamTo, role: "VIEWER" } });
await new Promise((res) => setTimeout(res, 800));
const spam = await (await fetch(`${MAIL}/search?query=${encodeURIComponent(`to:"${spamTo}"`)}`)).json();
ok("demo invite returns a link but sends no email", r.status === 201 && !!r.body.link && (spam.messages ?? []).length === 0, `${r.status} mails=${(spam.messages ?? []).length}`);
await req("DELETE", `/orgs/${demoOrg.id}/invites/${r.body.id}`, { token: demo.accessToken });
const members = (await req("GET", `/orgs/${demoOrg.id}/members`, { token: demo.accessToken })).body;
const omar = members.find((m) => m.role === "VIEWER");
r = await req("DELETE", `/orgs/${demoOrg.id}/members/${omar.user.id}`, { token: demo.accessToken });
ok("demo can't remove people (403)", r.status === 403, r.status);

// ---------- 5. Logout ends refresh; profile; delete account ----------
r = await req("PATCH", "/auth/me", { token: aNow.accessToken, body: { name: "Renamed Owner" } });
ok("update profile name", r.status === 200 && r.body.name === "Renamed Owner", r.status);
r = await req("DELETE", "/auth/me", { token: aNow.accessToken, body: { confirmEmail: aEmail, password: aPw3 } });
ok("last owner with other members can't delete account (409)", r.status === 409, `${r.status} ${JSON.stringify(r.body)}`);

const cEmail = `solo-${run}@example.com`, cPw = pw();
const c = (await register(cEmail, cPw)).body;
r = await req("DELETE", "/auth/me", { token: c.accessToken, body: { confirmEmail: cEmail, password: "wrong-wrong" } });
ok("delete account needs the password (403)", r.status === 403, r.status);
r = await req("DELETE", "/auth/me", { token: c.accessToken, body: { confirmEmail: cEmail, password: cPw } });
ok("delete account", r.status === 204, `${r.status} ${JSON.stringify(r.body)}`);
r = await req("POST", "/auth/login", { body: { email: cEmail, password: cPw } });
ok("deleted account can't sign in", r.status === 401, r.status);

r = await req("POST", "/auth/logout", { body: { refreshToken: aNow.refreshToken } });
r = await req("POST", "/auth/refresh", { body: { refreshToken: aNow.refreshToken } });
ok("refresh after logout is refused", r.status === 401, r.status);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
