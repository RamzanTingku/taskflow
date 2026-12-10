# 0004. Organisation → project → user access model

Status: accepted

## Context

TaskFlow started with flat workspaces where one role applied to every board. Real teams need
to keep some projects (pricing, hiring) away from most of the organisation, and to let a
contractor read a project without editing it, without a role per project for every person.

## Decision

Two layers, with one pure function in `packages/shared` resolving them:

| Org role | Org-visible project | Private project |
| --- | --- | --- |
| Owner / Admin | manage | manage |
| Member | edit, or read if project role is VIEWER | only if added: EDITOR edits, VIEWER reads |
| Viewer | read | only if added, read |

- **Org roles** (`OWNER > ADMIN > MEMBER > VIEWER`) decide who can create projects, invite
  people and change roles. There is always at least one owner; only owners can create owners
  or admins.
- **Project visibility** is `ORG` (everyone in the org can see it) or `PRIVATE` (admins plus
  people added explicitly).
- **Project roles** (`EDITOR | VIEWER`) refine a member's access to one project. A project
  role can lower access but never raises an org viewer above read-only.
- A private project the caller can't see returns **404**, not 403, so its existence doesn't
  leak. Writes from a reader return 403.
- When access changes (role edit, removal, project made private), the API emits
  `access:changed` to the affected user and removes their sockets from the project room, so
  a removed person stops receiving live updates immediately.

## Consequences

- One function, unit-tested in `access.spec.ts`, is shared by the guards and the UIs, so a
  button is never shown for an action the API would reject.
- Invites carry the org role. Project roles are set afterwards in project settings.
