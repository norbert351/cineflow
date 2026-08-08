# CINEFLOW Publishing and Distribution Platform

Phase 13 takes an APPROVED video and prepares, schedules, publishes, verifies,
monitors and records its distribution. Everything upstream (research, script,
direction, scenes, visuals, timeline, edit, render, QA, film critic, approval)
feeds one validated `PublishingPackage`, and nothing leaves the system until
the publishing gate re-checks the quality report, the metadata, the video file,
the credentials and the approval policy.

```
Approved video + VideoQualityReport + RenderManifest + Timeline + Script + Research
      ↓  PublishingPackageBuilder (title, description, tags, chapters, captions, thumbnail)
PublishingPackage (validated against publishing-package.v1)
      ↓  Publishing QA gate (canPublish: NEVER bypassed)
      ↓  approval policy (AUTO_PUBLISH / REQUIRES_APPROVAL)
      ↓  timezone-aware scheduling
      ↓  idempotent upload with verify-before-retry
      ↓  provider metadata + publish/schedule
      ↓  publication verification (provider is the source of truth)
PublishedArtifact + AnalyticsIdentity + publish-output.v1 stage output
```

## Core principles

1. **The gate cannot be bypassed.** `publishing-qa` re-checks the quality
   report decision (PASS only), the approval state, the video file (probe),
   metadata validity, captions, chapters, thumbnail, and credential
   configuration before anything is sent to a provider. An unapproved video
   never reaches the provider.
2. **Verification is the only way to PUBLISHED.** A successful upload request
   is not a publication. The provider is re-fetched and every check
   (video id, title, description, visibility) must pass before the artifact
   state is set. Ambiguous upload states trigger verify-before-retry, never
   blind re-upload: no duplicate publications.
3. **Credentials are env var references only.** Platform configs hold a
   credential name (e.g. `YOUTUBE_ACCESS_TOKEN`), never the secret. The
   provider resolves it from the environment at call time; tokens are never
   stored, logged, or returned in status objects.
4. **Timezone-aware scheduling.** Timestamps without an explicit offset are
   rejected. The scheduler never assumes a local timezone.
5. **Human approval is a first-class state.** Channels either auto-publish or
   require approval (`REQUIRES_APPROVAL`). An unapproved package is held as
   DRAFT, never failed and never bypassed.
6. **Metadata is grounded.** Titles, descriptions and chapters are derived
   only from approved artifacts (research key facts and their source refs,
   script hook, timeline narration). Clickbait patterns are rejected and no
   source that is not in the research report is ever cited.

## Packages

| Package | Responsibility |
|---|---|
| `@cineflow/platforms` | Provider interface: upload, status, verify, publish, cancel, credentials |
| `@cineflow/youtube` | YouTube adapter (real HTTP against an injected client, mock in tests) |
| `@cineflow/metadata` | Metadata validation (platform constraints) + grounded generation |
| `@cineflow/upload` | Upload lifecycle, retry policy, idempotency, verify-before-retry |
| `@cineflow/scheduling` | Timezone-aware schedule resolution |
| `@cineflow/publication` | Publication state machine + provider verification |
| `@cineflow/publishing-qa` | Pre-publication gate (quality, approval, files, credentials) |
| `@cineflow/analytics` | Analytics foundation: publication identity records |
| `@cineflow/publishing` | Package builder, orchestrator, queue job payloads, stage output |

## Contracts

New in Phase 13 (registered in the shared contract registry):

- `publishing-package.v1` — the validated package: platform, channel, video
  ref, title, description, tags, category, language, visibility, playlists,
  chapters, captions, hashtags, thumbnail artifact ref + score, publish time,
  made-for-kids, license, approval state, publication state.
- `published-artifact.v1` — the recorded result: video id, url, state,
  visibility, verification checks, provider response, analytics identity.

The `publish-output.v1` stage contract (Phase 1) is unchanged; the
orchestrator maps a published artifact onto it so the pipeline stage contract
stays stable.

## Approval states

| State | Meaning |
|---|---|
| `AUTO_PUBLISH` | Channel policy allows automatic publishing |
| `REQUIRES_APPROVAL` | Channel policy requires human approval |
| `APPROVED` | Human approved the package |
| `REJECTED` | Human rejected the package (blocks publishing everywhere) |
| `SCHEDULED` | Publication is scheduled for a future time |

Channel policy lives in `channelConfigSchema.publishing`: `approval`,
`defaultVisibility`, `madeForKids`, `license`, `allowScheduling`, `maxRetries`.
The section defaults so all existing channel configs stay valid.

## Publication states

```
DRAFT → READY → QUEUED → UPLOADING → PROCESSING → SCHEDULED/PUBLISHED
   ↘      ↘        ↘          ↘            ↘            ↘
 CANCELLED          FAILED    FAILED       FAILED        FAILED/UNKNOWN
```

`UNKNOWN` is reachable when the provider reports an ambiguous state and
recovery requires human inspection. Terminal states never transition back.

## Upload safety

- Uploads are keyed by a deterministic idempotency key derived from the
  package id, platform and video path: the same video is never uploaded
  twice.
- Retries are bounded by `maxRetries` and only for retryable failures.
- When the failure is ambiguous (timeout, connection reset, unknown status)
  the manager asks the provider for the truth BEFORE retrying. If the
  provider already has the video, the session is marked VERIFIED and no
  second upload starts.

## Verification

`verifyPublication` re-fetches the video from the provider and checks:

- video id matches what we uploaded
- title, description, visibility match the package
- provider response is recorded verbatim (no secrets: tokens are resolved at
  call time and never echoed)

The artifact is only PUBLISHED when every check passes; a scheduled package
becomes SCHEDULED with its publish time.

## Credentials

No secret ever lives in the repo. For YouTube:

```
export YOUTUBE_ACCESS_TOKEN=<token>
```

`YouTubeProvider.status()` reports `configured: false` with a reason when the
env var is missing, and the publishing gate turns that into a blocking issue.
Tests run against a fake in-memory YouTube API and assert the bearer header is
sent without ever logging the token.

## Queue integration

The platform rides the existing queue/orchestration infrastructure: the
pipeline publish stage (`publish.v1` input, `publish-output.v1` output) is
implemented by the orchestrator, and internal jobs (metadata-prep, upload,
processing-monitor, verify, schedule, retry, cancel) are typed payloads
(`publishJobPayloadSchema`) with deterministic job ids (`pub:<production>:<job>:<package>`)
that validate with the queue package's envelope conventions. No new queues or
credentials were added to the queue package.

## Tests

57 tests across the 9 packages: metadata validation and generation (grounded
titles, no clickbait, research-only sources), chapter/caption validation,
YouTube adapter against the fake API (upload, verify, mutation detection,
structured errors, no-token guarantee), upload retry + idempotency +
verify-before-retry, timezone-aware scheduling, publication state machine and
verification, the publishing gate (unapproved video blocked, approval hold,
missing credentials), and the end-to-end mocked workflow from approved video
to a verified published artifact with analytics recorded.
