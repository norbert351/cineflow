# Phase 15: SaaS Control Plane and Multi-Channel Platform

## Role in the pipeline

Phase 15 separates **platform infrastructure** from **production
intelligence**. The control plane manages users, organizations, channels,
projects, productions, workflow runs, approvals, credentials, usage,
billing-ready limits, notifications and audit history through a secure,
typed API. The existing production engine keeps doing production: the
control plane sends commands to it through a narrow port.

## Tenant model

```
User
  -> Organization (owner + members)
    -> Channels (one org owns many; fully isolated)
      -> Projects (series, campaigns, batches, one-offs)
        -> Production Runs (first-class resources)
          -> Existing workflow engine -> artifacts -> QA -> publishing -> analytics -> learning
```

Every user-owned resource carries explicit ownership: `organizationId` on
channels, projects, runs, approvals, credentials, usage events, audit
events and notifications. Tenant boundaries are enforced in the store layer
(the key is `organizationId:resourceId`) and re-checked in every API
handler. A user from organization A can never reach organization B
resources, even with a valid-looking id.

## RBAC model

Centralized permission matrix in `packages/organizations`: one table maps
roles to actions. No scattered authorization checks.

| Role | Capabilities |
|---|---|
| OWNER | everything: org settings, billing, members, credentials, all production |
| ADMIN | channel management, production management, approvals, analytics |
| EDITOR | create productions, edit configurations, review outputs, submit for approval |
| VIEWER | read-only |

## Packages

| Package | Scope |
|---|---|
| `packages/identity` | users, account status, sessions (token hashed, returned once) |
| `packages/organizations` | organizations, memberships, centralized permission model |
| `packages/channels` | tenant-scoped channel CRUD and multi-channel isolation |
| `packages/projects` | projects per channel |
| `packages/production-runs` | 14-status state machine, workflow command port, CAS concurrency |
| `packages/approvals` | approval center, decision trail, concurrency-safe decisions |
| `packages/credentials` | credential refs only; environment provider; never values |
| `packages/usage` | immutable usage events, cost model, quota BLOCK/WARN/ALLOW_OVERAGE |
| `packages/audit` | immutable audit events, secret sanitization |
| `packages/notifications` | provider interface + in-memory provider |
| `packages/control-plane` | the API: auth, authz, tenant enforcement, idempotency, errors, dashboard, detail, status stream |

## Production lifecycle

`DRAFT -> QUEUED -> RUNNING -> PAUSED -> AWAITING_APPROVAL -> APPROVED ->
RENDERING -> QUALITY_CHECK -> READY_TO_PUBLISH -> PUBLISHING -> PUBLISHED`
with `REVISION_REQUIRED`, `FAILED` and `CANCELLED` as recovery and terminal
states. Transitions are validated against the contract table; concurrent
writers are resolved by compare-and-set (the state machine decides, not the
frontend).

## Security model

- Sessions: opaque tokens, SHA-256 hashed at rest, single return
- Tenant isolation: store keys and handler checks
- RBAC: single permission table
- Credentials: refs everywhere; values resolved only through
  `CredentialProvider`; never in responses, logs, audit events or artifacts
- Errors: envelope `{code, message, requestId, retryable, fieldErrors}`;
  unknown errors return a generic message (no stacks, paths or secrets)
- Idempotency: command keys per organization; repeats return the cached
  result without re-executing
- Audit: immutable, sanitized (`sanitizeState` strips secret-shaped keys)
- Rate limiting: `RateLimiter` interface with token-bucket implementation
- Real-time status: `StatusStream` abstraction (future WS/SSE/polling)

## Credential model

`credentialRef` (e.g. `cred:org1:youtube`) is the only identifier the
production system sees. The store keeps descriptors (ref, provider, label,
source, status). Values live in the provider: environment variables by
default (`CINEFLOW_CRED_<ORG>_<LABEL>`), with `encrypted`, `secret-manager`
and `byok` kinds reserved for future implementations. No cloud secret
manager is required in this phase.

## Usage model

Immutable `UsageEvent` records (duplicate event ids rejected) track
provider, operation, units, timestamp and cost. Costs carry an explicit
kind: `ESTIMATED`, `ACTUAL` or `UNKNOWN` — an estimate is never presented
as exact. Quotas are configurable limits (monthly productions, rendered
minutes, AI calls, storage, channels, members, analytics requests) with
`BLOCK`, `WARN` or `ALLOW_OVERAGE` behavior.

## API surface

Authentication (login/logout), organizations and members, channels,
projects, productions (create/list/get/start/pause/resume/cancel/retry/
requestRevision/detail), approvals (request/decide), credentials
(create/list/remove), usage (record/summary/quotas), audit, notifications,
dashboard. Every handler authenticates, authorizes, validates, enforces the
tenant boundary and returns typed responses.

## Database

The repository's storage layer is a key-value blob abstraction; the control
plane keeps records in tenant-scoped in-memory stores behind narrow
interfaces. `packages/control-plane/src/migrations.ts` is the migration
contract for a future persistent backend: every record kind with its
unique keys and the required indexes (organizationId, channelId, projectId,
productionId, status, createdAt). No SQL database is introduced; a
persistent implementation must honor `SAAS_INDEXES` before Phase 16.
