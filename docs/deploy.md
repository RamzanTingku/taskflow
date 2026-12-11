# Deploying TaskFlow

This guide takes TaskFlow from your laptop to a live website, assuming you've never used
Neon, Render or Vercel before. Follow the steps in order: each one needs a URL from the
step before it. Plan on 20–30 minutes, most of it waiting for builds.

- [The big picture](#the-big-picture)
- [A few ideas you'll need](#a-few-ideas-youll-need)
- [Before you start](#before-you-start)
- [Step 1: Neon (database)](#step-1-neon-database)
- [Step 2: Render (API + Redis)](#step-2-render-api--redis)
- [Step 3: Vercel (website)](#step-3-vercel-website)
- [Step 4: Connect the website and the API](#step-4-connect-the-website-and-the-api)
- [Step 5: Check that it works](#step-5-check-that-it-works)
- [Day to day: shipping changes](#day-to-day-shipping-changes)
- [Undoing a bad deploy](#undoing-a-bad-deploy)
- [Troubleshooting](#troubleshooting)
- [Optional extras](#optional-extras)
- [Cheat sheet: every production setting](#cheat-sheet-every-production-setting)

---

## The big picture

```
  Browser / phone
        │
        ▼
  ┌──────────────┐   HTTPS + WebSocket   ┌──────────────────────┐
  │   Vercel     │ ────────────────────▶ │       Render         │
  │  Next.js web │   (NEXT_PUBLIC_API_URL)│  API (Docker image)  │
  └──────────────┘                       │  + Key Value (Redis) │
                                         └──────────┬───────────┘
                                                    │ DATABASE_URL
                                                    ▼
                                         ┌──────────────────────┐
                                         │        Neon          │
                                         │      Postgres        │
                                         └──────────────────────┘
```

| Service | What it is | What it runs for TaskFlow |
| --- | --- | --- |
| **Neon** | Hosted Postgres. You never run a database server yourself. | All app data, plus file attachments |
| **Render** | Runs your own server code, here as a Docker container built from `apps/api/Dockerfile`. Also offers a hosted Redis ("Key Value"). | The NestJS API, and Redis for realtime |
| **Vercel** | Hosting made for Next.js: builds the site and serves it from a global CDN. | The website in `apps/web` |

Compared with local development (see the README): Docker Compose isn't used in production.
The API is still a Docker container, but Postgres, Redis, file storage and email are
replaced by hosted services:

| Local (Docker Compose) | Production |
| --- | --- |
| `api` container | Render, same Dockerfile |
| `db` (Postgres :5433) | Neon |
| `redis` | Render Key Value |
| `storage` (SeaweedFS S3) | Files are saved in Postgres (table `StoredFile`) |
| `mailpit` | A real email provider, optional (see [extras](#optional-extras)) |
| `adminer` | Neon's console: Tables and SQL Editor |

### What the free plans mean in practice

All three have free plans that are enough for a portfolio demo. Limits change, so check
each pricing page; the ones that affect TaskFlow:

- **Render's free API sleeps after about 15 minutes without traffic.** The next visitor
  waits 30–60 seconds while it starts again. TaskFlow's website shows a "cold start"
  screen during that wait, so it looks intentional rather than broken. A paid Render plan
  (or any request every few minutes) keeps it awake.
- **Render's free Redis keeps no data across restarts.** That's fine: TaskFlow only uses
  Redis to pass realtime events between API instances, never to store anything.
- **Neon's free database "scales to zero"** when idle and wakes in well under a second on
  the next query. Storage is limited (a fraction of a GB), which is plenty for the demo, but
  large attachments add up: switch to S3 storage if you expect real files.
- **Vercel's free (Hobby) plan** is for personal, non-commercial projects, which a
  portfolio is.

---

## A few ideas you'll need

**Environment variables.** Settings the app reads when it starts: database address, secret
keys, URLs. Locally they come from `.env` files. **In production no `.env` file is used**:
you type the values into each service's dashboard, and the service hands them to the app.
`.env` files are git-ignored and `.dockerignore` keeps them out of the Docker image, so a
secret on your laptop can never leak into production by accident.

**Build time vs run time.**
- The API reads its variables every time it starts. Change one in Render, and the next
  start uses it.
- The website's `NEXT_PUBLIC_API_URL` is baked into the JavaScript when Vercel **builds**
  the site. Changing it does nothing until you redeploy.

**Deploys come from GitHub.** Render and Vercel watch the `main` branch of
`RamzanTingku/taskflow`. Every push to `main` rebuilds and releases automatically; there's
no separate upload step. The repo can stay private: you give each service access when you
connect it.

**Migrations run themselves.** When the API container starts it runs
`prisma migrate deploy`, which applies any new files in `apps/api/prisma/migrations` to
Neon before the server starts. You never run migrations by hand in production.

**Pooled vs direct connection (Neon).** Neon gives two connection strings:
- *Pooled* (`-pooler` in the hostname) goes through a connection pooler, useful for
  serverless functions that open thousands of short connections.
- *Direct* talks to Postgres itself. TaskFlow's API is one long-running server and Prisma's
  migrations need a direct connection, so **production uses the direct string**.

---

## Before you start

- [ ] All work is pushed to `main` on GitHub (`git status` is clean, `git push` done).
- [ ] You can sign in to GitHub. The easiest way to create all three accounts is
      **Sign up with GitHub**, which also lets them see your repos.
- [ ] You have these local files (both git-ignored; they hold values you'll paste):
  - `.env.local` at the repo root: the Neon connection strings, from `neon init`.
  - `deploy/production.local.env`: the Web Push keys.

  If `deploy/production.local.env` is missing, generate new keys with
  `npx web-push generate-vapid-keys`.

> **Handling secrets.** Copy values straight from those files into the dashboards. Don't
> paste them into chats, issues or commits. If one ever leaks, regenerate it (Neon: *Reset
> password* on the role; Render: edit the variable) and redeploy.

---

## Step 1: Neon (database)

**Already done for this repo.** The repo is linked to Neon project
`proud-dream-81456644` (region AWS US West 2, Oregon) with `neon init`, and TaskFlow's
tables are already created in its `production` branch. Here's what that means and where
to find things.

### What you have

- **Project**: one Neon "account" for this app. Region Oregon, chosen to sit next to
  Render's `oregon` region: every API query crosses this link, so same-region keeps it fast.
- **Branch `production`**: Neon databases have git-like branches. `production` is the main
  one and the one the live site uses. (You can make throwaway copies later; see
  [extras](#optional-extras).)
- **Database `neondb`**, owned by a role (user) Neon created for you.

### Find the connection string

You need one value for Render: the **direct** connection string.

- **From your laptop:** open `.env.local` at the repo root and copy the value of
  `DATABASE_URL_UNPOOLED`. (Run `neon env pull` to refresh the file if it's ever missing.)
- **From the dashboard:** [console.neon.tech](https://console.neon.tech) → your project →
  **Connect** → make sure the branch is `production`, turn **Connection pooling off**, and
  copy the string. It looks like
  `postgresql://neondb_owner:…@ep-something-123456.us-west-2.aws.neon.tech/neondb?sslmode=require`.
  If the hostname contains `-pooler`, pooling is still on.

### Looking at the data

In the Neon console, **Tables** lets you browse rows (like Adminer locally) and
**SQL Editor** runs queries. Be careful: this is the live database.

### Starting from a new Neon project instead

Only if you're not using `proud-dream-81456644`: sign up at
[neon.tech](https://neon.tech), create a project in **AWS US West 2 (Oregon)**, copy the
direct connection string as above, and use it in Step 2. The tables are created
automatically the first time the API starts.

---

## Step 2: Render (API + Redis)

Render reads [`render.yaml`](../render.yaml) at the repo root, a **Blueprint** that
describes two things to create:

- `taskflow-api`: a web service built from `apps/api/Dockerfile`, free plan, Oregon,
  health-checked at `/health`.
- `taskflow-redis`: a Key Value (Redis) instance, free plan, reachable only from your other
  Render services.

### 2.1 Create the account and connect GitHub

1. Go to [render.com](https://render.com) → **Get Started** → sign up with GitHub.
2. When asked which repositories Render may access, choose **Only select repositories** →
   `taskflow`. (You can change this later in GitHub → Settings → Applications.)

### 2.2 Create the Blueprint

1. In the Render dashboard: **New → Blueprint**.
2. Pick the `taskflow` repo. Render finds `render.yaml` and lists the two resources it will
   create. Give the Blueprint a name (e.g. `taskflow`).
3. Render asks for every variable marked `sync: false` in `render.yaml`. Fill them in:

| Variable | What to enter |
| --- | --- |
| `DATABASE_URL` | Neon's **direct** string (`DATABASE_URL_UNPOOLED` from `.env.local`) |
| `WEB_URL` | `https://example.com` for now. You don't have the Vercel URL yet; Step 4 fixes it. |
| `CORS_ORIGINS` | `https://example.com` for now (Step 4) |
| `VAPID_PUBLIC_KEY` | From `deploy/production.local.env` |
| `VAPID_PRIVATE_KEY` | From `deploy/production.local.env` |
| `BREVO_API_KEY`, `RESEND_API_KEY`, `MAIL_FROM` | Leave empty (email is optional; see [extras](#optional-extras)) |
| `GOOGLE_CLIENT_IDS`, `GOOGLE_WEB_CLIENT_ID` | Leave empty (Google sign-in is optional) |

   You don't enter the JWT and file-link secrets: `generateValue: true` makes Render create
   strong random ones. Fixed settings like `NODE_ENV`, `TRUST_PROXY` and the demo flags are
   already in `render.yaml`.

4. Click **Apply** (or **Deploy Blueprint**).

### 2.3 Watch the first deploy

Open `taskflow-api` in the dashboard and go to **Logs**. The first build takes roughly 5–10
minutes (installing dependencies and building the Docker image). Lines you want to see, in
order:

```
All migrations have been successfully applied.       ← tables are ready in Neon
Seeded the demo workspace on first boot              ← demo org created
S3_ENDPOINT not set: storing attachments in Postgres ← expected
API on http://localhost:4000 · Swagger at /docs      ← server is up
```

(Seeding only happens once, on an empty database. Later starts skip that line.)

Once the status at the top says **Live**, copy the service URL shown under the name, e.g.
`https://taskflow-api.onrender.com` (yours may have extra characters). Check it by opening
`https://<your-api>.onrender.com/health` in a browser. You should see something like:

```json
{"status":"ok","db":"ok","dbLatencyMs":5,"uptimeS":42}
```

`https://<your-api>.onrender.com/docs` shows the interactive API documentation.

### Where things are in Render

| Tab on `taskflow-api` | Use it to |
| --- | --- |
| **Events** | See every deploy and roll back to an earlier one |
| **Logs** | Watch live output; first place to look when something breaks |
| **Environment** | Change settings. Saving offers to redeploy so the change takes effect |
| **Manual Deploy** (button) | Redeploy the latest commit, e.g. after changing a setting |
| **Settings** | Custom domain, auto-deploy, delete the service |

---

## Step 3: Vercel (website)

### 3.1 Create the account and import the repo

1. Go to [vercel.com](https://vercel.com) → **Sign Up** → choose **Hobby** → continue with
   GitHub.
2. **Add New… → Project**. If `taskflow` isn't listed, use **Adjust GitHub App
   Permissions** to give Vercel access to that repo only. Then **Import** it.

### 3.2 Configure the project

On the "Configure Project" screen:

1. **Root Directory** → **Edit** → choose `apps/web`. This is the important one: the repo
   holds several apps, and this tells Vercel which one is the website.
2. **Framework Preset**: Vercel should detect **Next.js** by itself.
3. **Build and install commands**: leave the defaults. `apps/web/vercel.json` already tells
   Vercel to install with pnpm and to build the shared package before the site.
4. **Environment Variables**: add one:
   - Name: `NEXT_PUBLIC_API_URL`
   - Value: your Render URL from Step 2.3, e.g. `https://taskflow-api.onrender.com`
     (no trailing slash)
5. Click **Deploy**. The build takes 1–3 minutes.

When it finishes you get a production URL such as `https://taskflow-xyz.vercel.app`. Copy
it. (Under Settings → Domains you can rename the `*.vercel.app` part, e.g.
`taskflow-ramzan.vercel.app`; do that **before** Step 4 so you only enter it once.)

### Preview deployments

Vercel also deploys every branch and pull request to its own temporary URL. Those previews
call the **production** API, which only accepts requests from addresses listed in
`CORS_ORIGINS`, so a preview will show connection errors unless you add its URL there.
That's expected; production is what matters.

---

## Step 4: Connect the website and the API

The API needs to know the website's address for two reasons: browsers block requests from
sites the API doesn't list (**CORS**), and links in emails point at `WEB_URL`.

1. Render → `taskflow-api` → **Environment**.
2. Edit:
   - `WEB_URL` = your Vercel URL, e.g. `https://taskflow-xyz.vercel.app`
   - `CORS_ORIGINS` = the same URL. For more than one, separate with commas and no spaces:
     `https://taskflow-xyz.vercel.app,https://taskflow.example.com`
3. Save and redeploy (Render offers this when you save). Wait for **Live** again.

No trailing slashes, and include `https://`: `https://x.vercel.app/` or `x.vercel.app`
won't match.

---

## Step 5: Check that it works

Open your Vercel URL. If the API was asleep you'll see the wake-up screen for up to a
minute first.

- [ ] **Enter the demo** works and shows the demo organisation's projects.
- [ ] Dragging a ticket to another column sticks after a page reload.
- [ ] Open the same project in two browser windows: a change in one appears in the other
      without refreshing (realtime through Redis).
- [ ] Attach an image to a ticket; it shows up (file stored in Neon).
- [ ] Register a new account with your own email and sign in. With email turned off,
      there's no "confirm your email" banner; that's expected.
- [ ] Account & security lists your session.
- [ ] In the Neon console → Tables, the `User` table now includes your account.

Then update the README's **Live demo** line with the Vercel URL.

---

## Day to day: shipping changes

```
edit locally → test with Docker Compose → git push origin main
                                              │
                    ┌─────────────────────────┴──────────────────────┐
                    ▼                                                ▼
     Render rebuilds the API (only if apps/api,          Vercel rebuilds the website
     packages/shared, pnpm-lock.yaml or render.yaml      (every push)
     changed), runs new migrations, then swaps
     to the new container
```

- **Changing the database schema:** edit `apps/api/prisma/schema.prisma`, run
  `pnpm --filter @taskflow/api exec prisma migrate dev --name what_changed` locally, test,
  and commit the new folder under `prisma/migrations`. The next Render deploy applies it to
  Neon. Prefer changes that don't break the running version (add a column first, remove the
  old one in a later release).
- **Changing a setting:** edit it in Render's or Vercel's dashboard and redeploy. Editing a
  local `.env` file changes nothing in production.
- **Watching a deploy:** Render → Events/Logs; Vercel → Deployments. Both can email you
  when a deploy fails.
- **The demo resets itself** every night at 03:00 UTC (`DEMO_NIGHTLY_RESET=true`), so
  visitors always see clean data.

---

## Undoing a bad deploy

| What broke | How to undo |
| --- | --- |
| The API | Render → `taskflow-api` → **Events** → pick the last good deploy → **Rollback**. |
| The website | Vercel → **Deployments** → the last good one → **⋯** → **Promote** (Instant Rollback). |
| Data | Neon keeps a short history of the database. Console → your branch → **Restore**, choose a time before the problem. Try it on a new branch first if unsure. |
| A migration | Rolling back the code doesn't undo a migration that already ran. Write a new migration that reverses it and push. |

The proper long-term fix is still a new commit on `main`; otherwise the next push
redeploys the broken code.

---

## Troubleshooting

| Symptom | Likely cause and fix |
| --- | --- |
| Website stays on the "cold start" screen for minutes | The API failed to start. Render → Logs. Often `DATABASE_URL` is wrong. |
| Browser console: *blocked by CORS policy* | `CORS_ORIGINS` doesn't exactly match the site's address. Check `https://`, no trailing slash, then redeploy. |
| Logs: `P1001: Can't reach database server` | Wrong or pooled `DATABASE_URL`, or a missing `?sslmode=require`. Use the direct string from Neon. |
| Logs: migration failed | Read the error above it. Fix the migration locally, push a new commit. The previous version keeps running meanwhile. |
| Health check fails / service keeps restarting | Logs will show why. Render checks `/health`, which needs the database. |
| Website loads but every request fails (`localhost:4000` in the Network tab) | `NEXT_PUBLIC_API_URL` wasn't set when Vercel built. Set it, then **Redeploy** in Vercel. |
| Signed in, but live updates don't arrive | WebSocket blocked: same CORS check as above. Also confirm `REDIS_URL` exists in Render's Environment (the Blueprint links it automatically). |
| Images or files don't open | File links expire after an hour; reload the ticket. If they never work, check the API URL Render reports (links use Render's own address). |
| Vercel build: `ERR_PNPM_OUTDATED_LOCKFILE` | `pnpm-lock.yaml` doesn't match `package.json`. Run `pnpm install` locally, commit the lockfile, push. |
| Vercel build can't find `@taskflow/shared` | Root Directory isn't `apps/web`, or the build command was overridden. Clear the override so `vercel.json` is used. |
| "Too many requests" for everyone | `TRUST_PROXY` must be `1` on Render so each visitor is rate-limited separately. |
| First request after a while is slow | Normal on the free plans (Render sleep, Neon scale-to-zero). |

---

## Optional extras

### Email (verification, password reset, invite emails)

Without email, invites are shared by copying a link, and email verification and
reset-by-email are hidden. With it, TaskFlow sends: a "confirm your email" link after
sign-up, password-reset links, a notice after a password reset, and invitations.

**Why not plain SMTP?** Render's free plan blocks the usual email ports (25, 465 and 587)
to stop spam, so an `SMTP_URL` would fail there. TaskFlow can instead send through a
provider's **HTTPS API**, which uses normal web traffic. `SMTP_URL` is still used locally
(Mailpit) and works on paid Render plans.

| Provider | Setting | Needs your own domain? | Free plan |
| --- | --- | --- | --- |
| **Brevo** (recommended without a domain) | `BREVO_API_KEY` | No: verify one sender address | 300 emails/day |
| **Resend** | `RESEND_API_KEY` | Yes, to email anyone but yourself | 3,000 emails/month |

If several are set, the API uses Brevo, then Resend, then SMTP.

#### Brevo, step by step

1. **Sign up** at [brevo.com](https://www.brevo.com) on the free plan. Brevo asks a few
   questions about your company and may review a new account before it can send; that
   can take a little while.
2. **Add a sender**: Settings (top-right menu) → **Senders, Domains & Dedicated IPs** →
   **Senders** → **Add a sender**. Enter a name (`TaskFlow`) and an email address you can
   read. Brevo emails a code or link to that address: confirm it.
3. **Create an API key**: Settings → **SMTP & API** → **API Keys** tab → **Generate a new
   API key**, name it `taskflow-render`. Copy it straight away (it starts with
   `xkeysib-`); Brevo shows it only once. This is the *API key*, not the SMTP key.
4. **Allow Render to use the key**: Settings → **Security** → **Authorized IPs**. If
   blocking unknown IPs is on, turn it off (Render's free plan has no fixed IP address to
   allow). Otherwise Brevo refuses every email from Render.
5. **In Render** → `taskflow-api` → **Environment** → **Add Environment Variable**:
   - `BREVO_API_KEY` = the key from step 3
   - `MAIL_FROM` = `TaskFlow <the-address-you-verified@example.com>`, exactly the
     address from step 2

   Save, and redeploy.

#### Resend, if you own a domain

1. Sign up at [resend.com](https://resend.com) → **Domains** → **Add Domain**, and add the
   DNS records it shows at your domain registrar. Wait until the domain shows *Verified*.
2. **API Keys** → **Create API Key** (permission *Sending access* is enough). Copy it
   (starts with `re_`).
3. In Render: `RESEND_API_KEY` = the key, `MAIL_FROM` = `TaskFlow <no-reply@yourdomain.com>`.
   Save and redeploy.

#### Check that it works

1. Render → **Logs** right after the deploy. Look for one of:
   - `Email on via brevo, sending as TaskFlow <…>`: ready.
   - `Email is configured (brevo) but not working: …`: the reason follows (wrong key,
     unauthorized IP, account not activated yet).
2. Open the site. **Sign out** of the demo first (the demo account never sends email),
   then **Create account** with an address you can read. A "confirm your email" banner
   appears and the email arrives within a minute. Check spam the first time.
3. Try **Forgot password?** on the sign-in page with the same address.

If an email doesn't arrive, Render's logs say `Email to … failed (brevo): …` with the
provider's reason, and Brevo → **Transactional** → **Logs** shows what happened on their
side.

> **Deliverability.** Sending "from" a Gmail or Outlook address through another service
> can land in spam, because those providers can't vouch for mail they didn't send. Fine for
> a demo; for anything real, use your own domain and add the DNS records your provider
> suggests (SPF, DKIM, DMARC).

### Google sign-in

Follow the quick start in [google-sign-in.md](google-sign-in.md#quick-start-the-live-website):
create a Web application OAuth client in Google Cloud with your Vercel URL as an
authorized JavaScript origin, then set `GOOGLE_WEB_CLIENT_ID` in Render and redeploy.
Nothing changes in Vercel.

### Custom domain

1. Vercel → Settings → **Domains** → add e.g. `taskflow.yourdomain.com` and create the DNS
   record it shows at your domain registrar.
2. Render: append the new address to `CORS_ORIGINS`, set `WEB_URL` to it, redeploy.
3. Optional: give the API its own domain in Render → Settings → Custom Domains, then update
   `NEXT_PUBLIC_API_URL` in Vercel and redeploy the website.

### S3 file storage

For real use, store files in Cloudflare R2, AWS S3 or Neon Object Storage instead of
Postgres: set `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` and `S3_REGION`
in Render. Files uploaded before the switch stay in Postgres and won't be visible.

### A staging copy of the database

Neon branches are instant copies of the database. `neon checkout staging --create` makes
one and puts its connection strings in `.env.local`. Point a second Render service at it to
test risky migrations against real-looking data. (Branches created this way expire after 7
days by default; see `neon.ts`.)

### Mobile app

Build with `EXPO_PUBLIC_API_URL` set to your Render URL (in EAS build profiles or the
build environment), so the app talks to production instead of `localhost`.

---

## Cheat sheet: every production setting

**Render → `taskflow-api` → Environment**

| Variable | Value | Set by |
| --- | --- | --- |
| `DATABASE_URL` | Neon direct connection string | You |
| `REDIS_URL` | Key Value connection string | Blueprint, automatic |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `FILE_URL_SECRET` | Random | Render generates |
| `WEB_URL` | Vercel URL | You (Step 4) |
| `CORS_ORIGINS` | Vercel URL(s), comma-separated | You (Step 4) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | From `deploy/production.local.env` | You |
| `VAPID_SUBJECT` | `mailto:` address | `render.yaml` |
| `NODE_ENV` | `production` | `render.yaml` |
| `TRUST_PROXY` | `1` | `render.yaml` |
| `DEMO_SEED_ON_BOOT`, `DEMO_NIGHTLY_RESET` | `true` | `render.yaml` |
| `BREVO_API_KEY` or `RESEND_API_KEY`, `MAIL_FROM` | Optional, see [Email](#email-verification-password-reset-invite-emails) | You |
| `GOOGLE_WEB_CLIENT_ID` (plus `GOOGLE_CLIENT_IDS` for the mobile apps) | Optional, see [Google sign-in](#google-sign-in) | You |

Render also sets `PORT` and `RENDER_EXTERNAL_URL` itself; the API uses the latter for file
links.

**Vercel → Project → Settings → Environment Variables**

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | Render API URL. Redeploy after changing. |

**Local files that are never committed**

| File | Holds |
| --- | --- |
| `.env.local` (repo root) | Neon connection strings, from `neon init` / `neon env pull` |
| `deploy/production.local.env` | Web Push (VAPID) keys |
| `apps/api/.env`, `apps/web/.env.local` | Local development only |
