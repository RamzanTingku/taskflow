# TaskFlow

**A real-time Kanban for small teams, built as a ledger rather than a dashboard.**
NestJS + PostgreSQL/Prisma + Socket.IO on the back end, with Next.js and Expo clients, in one Turborepo.

> **Live demo:** _coming soon_ · click **Enter the demo**, no sign-up needed. The API runs on a free tier that sleeps when idle, so the first load can take 30–60 s.

<!-- screenshot / GIF goes here -->

## What it shows

| Area | Implementation |
| --- | --- |
| Real-time | Socket.IO rooms per board, live presence, **Redis adapter** for horizontal scaling |
| Auth | 15-minute JWT access tokens, **rotating refresh tokens with reuse detection** ([ADR 0003](docs/adr/0003-refresh-token-rotation.md)) |
| Authorization | Workspace-scoped **RBAC**: Owner → Admin → Member → Viewer |
| Ordering | **Fractional positions**: every drag is a one-row write ([ADR 0002](docs/adr/0002-fractional-ordering.md)) |
| Type safety | Shared zod schemas and DTOs across API, web and mobile ([ADR 0001](docs/adr/0001-monorepo-with-shared-types.md)) |
| Mobile | Expo app with push notifications on assignment |
| Ops | `/health` endpoint, rate limiting, Swagger at `/docs`, nightly demo reset, Docker, CI |

## Architecture

```mermaid
flowchart LR
  subgraph clients
    W[Next.js web<br/>dnd-kit]
    M[Expo mobile]
  end
  W -- REST + JWT --> A
  M -- REST + JWT --> A
  W <-- Socket.IO --> A
  M <-- Socket.IO --> A
  A[NestJS API] --> P[(PostgreSQL<br/>Prisma)]
  A <--> R[(Redis<br/>pub/sub adapter)]
  A -- push --> E[Expo Push]
  S[packages/shared<br/>zod + DTOs] -.-> W & M & A
```

## Design

The web UI uses its own design language, **Dispatch Ledger**: warm paper, ink rules and one vermillion signal colour, with no rounded corners, blur or gradients. Tickets are index cards: the width of the left edge encodes priority, assignees are square initial stamps, and a WIP-limit breach turns the column counter vermillion. Type is Instrument Serif for headlines over JetBrains Mono.

## Quick start

```bash
pnpm install
docker compose up -d db redis          # Postgres on :5433, Redis on :6379
cp apps/api/.env.example apps/api/.env
pnpm --filter @taskflow/api exec prisma migrate deploy
pnpm --filter @taskflow/api db:seed     # demo@taskflow.dev / demo-password
pnpm dev                                # API :4000 · web :3000
```

Open http://localhost:3000, choose **Enter the demo**, then open the same board in a second tab and drag a ticket.

## Mobile app (Expo SDK 58)

Same API, same design language, with a mobile interaction model:

- Columns are swipeable pages with a roman-numeral tab strip; the tab counter turns vermillion past the WIP limit.
- **Long-press a ticket to "dispatch" it** to another column (iOS action sheet, with haptics), the touch stand-in for drag-and-drop.
- Live updates and presence over the same Socket.IO rooms as the web app.
- Tokens are kept in the iOS Keychain / Android Keystore (`expo-secure-store`).
- Push notification when a ticket is assigned to you; tapping it opens the ticket.

```bash
cp apps/mobile/.env.example apps/mobile/.env   # set EXPO_PUBLIC_API_URL for devices
pnpm --filter @taskflow/mobile start            # press i / a, or scan the QR in Expo Go
pnpm --filter @taskflow/mobile web              # the same app in a browser
```

Push needs a development build and an EAS project (`npx eas-cli@latest init`); Expo Go and simulators skip it gracefully.

## Repository layout

```
apps/api      NestJS · Prisma · Socket.IO · Swagger
apps/web      Next.js App Router · dnd-kit
apps/mobile   Expo (React Native)
packages/shared  zod schemas, DTOs, event names
docs/         ADRs, ER diagram
```

## API

Swagger UI is served at `http://localhost:4000/docs`. Main routes:

`POST /auth/{register,login,demo,refresh,logout}` · `GET /workspaces` · `GET|POST /workspaces/:id/boards` · `GET /boards/:id` · `POST /boards/:id/tasks` · `PATCH /tasks/:id` · `POST /tasks/:id/move` · `GET /health`

## License

MIT
