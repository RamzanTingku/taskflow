# Data model

```mermaid
erDiagram
  User ||--o{ Membership : has
  Workspace ||--o{ Membership : has
  Workspace ||--o{ Board : contains
  Board ||--o{ Column : has
  Board ||--o{ Task : has
  Column ||--o{ Task : holds
  User ||--o{ Task : "assigned"
  User ||--o{ RefreshToken : owns
  User ||--o{ PushToken : owns
  Membership { Role role "OWNER | ADMIN | MEMBER | VIEWER" }
  Task { int number "per-workspace, ATL-007" float position "fractional order" }
  RefreshToken { string family string tokenHash datetime revokedAt }
```
