# Data model

```mermaid
erDiagram
  User ||--o{ OrgMember : "belongs to"
  Organization ||--o{ OrgMember : has
  Organization ||--o{ Invite : issues
  Organization ||--o{ Project : owns
  Project ||--o{ ProjectMember : "explicit access"
  User ||--o{ ProjectMember : has
  Project ||--o{ Column : has
  Project ||--o{ Task : has
  Column ||--o{ Task : holds
  User ||--o{ Task : assigned
  Task ||--o{ Comment : has
  Task ||--o{ Attachment : has
  User ||--o{ Notification : receives
  User ||--o{ RefreshToken : owns
  User ||--o{ PushToken : "Expo devices"
  User ||--o{ WebPushSubscription : "browsers"

  User { string email string googleId "nullable" string passwordHash "nullable" }
  OrgMember { OrgRole role "OWNER | ADMIN | MEMBER | VIEWER" }
  Invite { string tokenHash "SHA-256" OrgRole role datetime expiresAt datetime acceptedAt }
  Project { string key "ATL" Visibility visibility "ORG | PRIVATE" }
  ProjectMember { ProjectRole role "EDITOR | VIEWER" }
  Task { int number "ATL-007" float position "fractional order" Priority priority }
  Attachment { string storageKey "S3 object" string mime int size }
  Notification { NotificationType type datetime readAt }
  RefreshToken { string family string tokenHash datetime revokedAt }
```

Access is computed by one pure function, `projectAccess(orgRole, visibility, projectRole)` in
`packages/shared`, used by the API guards and by both clients to hide controls. See
[ADR 0004](adr/0004-org-project-access-model.md).
