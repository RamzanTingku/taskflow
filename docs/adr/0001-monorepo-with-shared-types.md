# ADR 0001: Turborepo monorepo with a shared types package

**Status:** accepted · 2026-12-10

## Context
TaskFlow has three clients of one API: the NestJS server, the Next.js web app and the Expo mobile app. Request and response shapes drift quickly when each app declares its own types.

## Decision
One pnpm + Turborepo monorepo. `packages/shared` holds zod schemas, DTO interfaces, role helpers and Socket.IO event names. The API validates request bodies with the same zod schemas the clients use to build them.

## Consequences
- A breaking API change fails `pnpm typecheck` in every client at once.
- `shared` must stay free of Node- or browser-only code so all three runtimes can import it.
