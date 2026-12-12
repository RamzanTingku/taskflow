# TaskFlow

**A real-time Kanban for small teams, built as a ledger rather than a dashboard.**
NestJS + PostgreSQL/Prisma + Socket.IO on the back end, with Next.js and Expo clients, in one Turborepo.

> **Live demo:** [taskflow-ramzan.vercel.app](https://taskflow-ramzan.vercel.app) · click **Enter the demo**, no sign-up needed. The API runs on a free tier that sleeps when idle, so the first load can take 30–60 s. ([How it's deployed](docs/deploy.md): Vercel + Render + Neon.)

<!-- screenshot / GIF goes here -->

## What it shows

| Area | Implementation |
| --- | --- |
| Organisations | Organisation → project → user, with invites by email (hashed, expiring tokens) and role management |
| Access control | Org roles (Owner/Admin/Member/Viewer), **private projects**, per-project Editor/Viewer roles, all from one shared policy function ([ADR 0004](docs/adr/0004-org-project-access-model.md)) |
| Real-time | Socket.IO rooms per project, authenticated at the handshake, presence, **Redis adapter**; access changes evict sockets immediately |
| Ticket hierarchy | **Epic → Feature → User story → Task / Bug** with rules enforced on the API (a Task only under a story, a Bug under a story or feature), a collapsible **Hierarchy** view with roll-up progress, breadcrumbs and child lists in the ticket drawer |
| Dashboard | Per-project **charts in plain SVG**: % complete, progress by epic, burn-up, tickets by type and state, open work per person and due dates by week, each with hover read-outs and a table view; updates live as tickets move |
| Drag and drop | dnd-kit on web (pointer, touch and keyboard); hold-to-drag on mobile with spring-loaded column tabs |
| Ordering | **Fractional positions**: every drag is a one-row write ([ADR 0002](docs/adr/0002-fractional-ordering.md)) |
| Auth | Email/password and **Google sign-in** (ID-token verification); 15-minute JWTs with **rotating refresh tokens and reuse detection** ([ADR 0003](docs/adr/0003-refresh-token-rotation.md)); email verification, password reset and change, a **sessions list** with remote sign-out, account deletion |
| Account security | Single-use hashed email links, no account enumeration, invites by email accepted only for verified addresses, Google sign-in can't be pre-hijacked through an unverified password account, a locked-down public demo account |
| Attachments | Files, photo library and **camera capture**, stored in S3-compatible storage behind signed URLs, with upload progress |
| Notifications | In-app inbox plus **Web Push** (VAPID, service worker) and **Expo push**, for assignments, @mentions, comments, moves and invites |
| Type safety | Shared zod schemas and DTOs across API, web and mobile ([ADR 0001](docs/adr/0001-monorepo-with-shared-types.md)) |
| Ops | `/health`, rate limiting, Swagger at `/docs`, nightly demo reset, Docker, CI |

## Architecture

```mermaid
flowchart LR
  subgraph clients
    W[Next.js web<br/>dnd-kit · service worker]
    M[Expo mobile<br/>gesture-handler · reanimated]
  end
  W & M -- REST + JWT --> A
  W & M <-- Socket.IO --> A
  A[NestJS API] --> P[(PostgreSQL<br/>Prisma)]
  A <--> R[(Redis<br/>pub/sub adapter)]
  A --> S3[(S3 storage<br/>SeaweedFS locally)]
  A -- SMTP --> MP[Mailpit locally]
  A -- push --> E[Expo Push · Web Push]
  G[Google] -. ID token .-> A
  SH[packages/shared<br/>zod · DTOs · access policy] -.-> W & M & A
```

Data model: [docs/er-diagram.md](docs/er-diagram.md).

## Design

The UI uses its own design language, **Dispatch Ledger**: warm paper, ink rules and one vermillion signal colour, with no rounded corners, blur or gradients. Tickets are index cards: the width of the left edge encodes priority, assignees are square initial stamps, and a WIP-limit breach turns the column counter vermillion. Type is Instrument Serif for headlines over JetBrains Mono. Dropdowns, sheets and toasts use the same hard-shadow style.

## Quick start

```bash
pnpm install
docker compose up -d db redis storage mailpit adminer
cp apps/api/.env.example apps/api/.env
pnpm --filter @taskflow/api exec prisma migrate deploy
pnpm --filter @taskflow/api db:seed     # demo@taskflow.dev / demo-password
pnpm dev                                # API :4000 · web :3000
```

Open http://localhost:3000, choose **Enter the demo**, then open the same project in a second tab and drag a ticket.

| Local service | URL |
| --- | --- |
| Web app | http://localhost:3000 |
| API + Swagger | http://localhost:4000/docs |
| Mailpit (invite emails) | http://localhost:8026 |
| Adminer (DB browser; server `db`, user/password/db `taskflow`) | http://localhost:8082 |
| SeaweedFS S3 | http://localhost:9000 |

Run the auth end-to-end checks (34 of them, against the API and Mailpit) with `pnpm --filter @taskflow/api test:e2e:auth`.

Web Push needs VAPID keys: `npx web-push generate-vapid-keys`, then set `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`. Google sign-in is optional; see [docs/google-sign-in.md](docs/google-sign-in.md).

### The demo organisation

The seed creates **Atlas Labs** with five people so each role can be tried:

| Person | Org role | Notes |
| --- | --- | --- |
| Demo Visitor (you) | Admin | Sees and manages everything |
| Nadia | Owner | Editor on the private Pricing project |
| Tomás, Yuki | Member | Yuki is a viewer on Pricing |
| Omar | Viewer | Read-only, can't see Pricing |

`pnpm --filter @taskflow/api db:reset-demo` restores it.

## Mobile app (Expo SDK 58)

Same API, same design language, with a touch interaction model:

- **Hold a ticket to lift it**, then drag to reorder or drop it on a column tab. Hovering a tab opens that column, so you can place the card exactly. Haptics mark each target.
- Columns are swipeable pages under a roman-numeral tab strip; the counter turns vermillion past the WIP limit.
- Dropdown sheets for organisation, project, column, assignee and roles.
- Attach from the **camera**, photo library or files, with upload progress and an image viewer.
- Comments with an @mention picker; mentions notify by push.
- People screen: change roles, send invites (shared through the system share sheet), revoke them.
- Tokens are kept in the iOS Keychain / Android Keystore (`expo-secure-store`); tapping a push opens the ticket.

```bash
cp apps/mobile/.env.example apps/mobile/.env   # set EXPO_PUBLIC_API_URL for devices
pnpm --filter @taskflow/mobile start            # press i / a
pnpm --filter @taskflow/mobile web              # the same app in a browser
```

Camera, push and native Google sign-in need a development build (`npx expo run:ios`, or `npx eas-cli@latest build --profile development`). Push also needs an EAS project (`npx eas-cli@latest init`); simulators skip it gracefully.

## Repository layout

```
apps/api         NestJS · Prisma · Socket.IO · S3 · web-push · Swagger
apps/web         Next.js App Router · dnd-kit · service worker
apps/mobile      Expo (React Native) · expo-router · gesture-handler · reanimated
packages/shared  zod schemas, DTOs, event names, access policy
docs/            ADRs, ER diagram, Google sign-in, deployment
infra/           local storage config
```

## API

Swagger UI is served at `http://localhost:4000/docs`. Main routes:

- **Auth:** `POST /auth/{register,login,google,demo,refresh,logout}`, `GET /auth/providers`, `POST /auth/{verify-email,verify-email/send,forgot-password,reset-password,password}`, `GET|PATCH|DELETE /auth/me`, `GET /auth/sessions`, `DELETE /auth/sessions/:id`, `POST /auth/sessions/revoke-others`
- **Organisations:** `GET|POST /orgs`, `GET|PATCH|DELETE /orgs/:orgId/members[/:userId]`, `GET|POST|DELETE /orgs/:orgId/invites`, `GET /invites/:token`, `POST /invites/:token/accept`
- **Projects:** `GET|POST /orgs/:orgId/projects`, `GET|PATCH|DELETE /projects/:id`, `POST /projects/:id/{members,columns}`
- **Tickets** (with `type` and `parentId`): `POST /projects/:projectId/tasks`, `GET|PATCH|DELETE /tasks/:id`, `POST /tasks/:id/{move,comments,attachments}`, `DELETE /attachments/:id`
- **Notifications:** `GET /notifications`, `POST /notifications[/:id]/read`, `GET /push/vapid-key`, `POST /push/{expo,web,web/unsubscribe,test}`
- `GET /health`

## License

MIT
