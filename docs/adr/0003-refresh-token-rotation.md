# ADR 0003: Rotating refresh tokens with reuse detection

**Status:** accepted · 2026-12-10

## Decision
Access tokens are short-lived JWTs (15 min). Refresh tokens are opaque (`<family>.<random>`), stored only as SHA-256 hashes, and rotated on every use. Presenting an already-rotated token revokes its whole family, so a stolen token logs out both the thief and the user.

## Consequences
- The web client wraps refresh in a single in-flight promise, so parallel 401s trigger one refresh.
- Logout revokes the family on the server; it doesn't only clear local storage.
