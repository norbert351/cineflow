# Phase 14: Analytics and Continuous Learning Platform

## Role in the pipeline

Phase 14 sits after Publishing and Publication Verification. It observes
published content, measures outcomes, explains patterns and produces
structured, experimental recommendations that later production stages may
consume. The full pipeline is now:

Research -> Script -> Creative Direction -> Scene Planning -> Visual
Intelligence -> Timeline -> Editing -> Rendering -> Video QA -> Publishing
-> Publication Verification -> Analytics and Continuous Learning

## Core principle

Analytics observes, measures, explains and recommends. Analytics never
directly rewrites Research, Scripts, CreativeBlueprint, ScenePlan,
VisualPlan, TimelinePlan or EditPlan. Raw performance data cannot silently
change production decisions: recommendations must pass through explicit
interfaces (LearningSignal and ChannelLearningProfile).

## Packages

| Package | Responsibility |
|---|---|
| `@cineflow/metrics` | Metric ids, derived metrics (CTR, engagement), time windows, window compatibility, descriptive statistics and robust outlier detection |
| `@cineflow/performance` | PerformanceSnapshot model (immutable), append-only snapshot store, rolling ChannelPerformanceBaseline, experiment tracking |
| `@cineflow/analytics` | Phase 13 foundation (publication analytics identity) plus Phase 14 data quality assessment and collection jobs (retry, backoff, incremental sync, manual refresh) |
| `@cineflow/analytics-providers` | Provider-independent AnalyticsProvider interface, YouTubeAnalyticsProvider (injected HTTP), Mock and Unconfigured providers |
| `@cineflow/retention-analysis` | Audience retention curve events: opening drop, early drop-off, stable sections, spikes, rewatches, abrupt exits, strong sections, ending behavior; mapped to chapters, scenes, narration beats, visual regions and edit regions when plans are provided |
| `@cineflow/ctr-analysis` | CTR quadrant patterns (always alongside impressions and retention), hypothesis wording |
| `@cineflow/topic-analysis` | Topic and subtopic outcomes with configurable sample-size discipline |
| `@cineflow/content-analysis` | Feature-to-performance correlations (Pearson for numeric, group-mean spread for string features), never causation |
| `@cineflow/learning` | LearningSignals, ChannelLearningProfile, channel isolation |
| `@cineflow/recommendations` | Recommendation engine: evidence, confidence, expected impact, risk, applicability, expiry |

## Evidence discipline

Recommendations and signals distinguish three evidence levels:

- `observed`: the event is a fact of the curve or the metrics (for example
  "audience retention dropped 18% between 0:32 and 0:41").
- `inferred`: a hypothesis consistent with the observation (for example
  "possible expectation mismatch" from high CTR plus low retention).
- `speculative`: a guess that requires further evidence. The platform
  never emits speculative claims as findings.

Analytics never claims why viewers left. A drop is mapped to the chapters,
scenes or beats it overlaps; the cause is never asserted.

## Statistical discipline

- No recommendation is produced from a tiny sample: the engine defaults to
  a minimum sample of 8 videos and a minimum confidence of medium.
- Confidence scales with sample size: 1 video = none, 5+ = low, 10+ =
  medium, 30+ = high.
- One video never declares a topic successful: topic outcomes require a
  configurable minimum sample size (default 5).
- CTR is never evaluated in isolation: impressions and average percentage
  viewed always accompany it.
- Correlation is never presented as causation: content patterns carry
  `causalClaim: false` and the wording says "association only".
- Incompatible time windows are never compared without an explicit label.

## Channel baselines

ChannelPerformanceBaseline is a rolling, configurable baseline computed
from the channel's own history only (window and lookback configurable).
New videos are compared against their channel baseline, not against global
averages. Baselines from other channels never leak in.

## Learning profile as the only interface

Downstream systems (research planner, script planner, creative director,
visual director, editing director, publishing system) consume
ChannelLearningProfile and LearningSignals. They cannot query raw snapshot
tables. Learning is channel-specific by default: a pattern from channel A
is never automatically valid for channel B, and mixing signals across
channels is refused.

## Data quality and retention

- Missing metrics are warnings, never silently treated as zero.
- Delayed metrics (24h window captured days later), inconsistent
  timestamps, partial datasets, duplicate snapshots and API gaps are
  detected.
- Naive timestamps without an explicit timezone are rejected at parse time
  and guarded at runtime.
- Snapshots are immutable: the store rejects overwrites and deep-clones on
  read, so historical measurements are never mutated.

## Credentials

No credentials are stored, logged or embedded. Analytics providers read
tokens from environment variables through `resolveSecret`, and the
YouTube adapter is implemented against an injected HTTP client. Until real
credentials exist, providers report unconfigured with a reason and refuse
to fetch; tests use MockAnalyticsProvider fixtures.

## Cost control

Collection jobs support initial synchronization, daily and periodic
synchronization, manual refresh, retries with exponential backoff and
incremental mode that skips windows already stored. Batch requests are
the provider's responsibility (the YouTube adapter uses a single
reports.query call per fetch).

## Configuration example

```json
{
  "analytics": {
    "collection": {
      "schedule": "daily",
      "windows": ["7d", "28d", "lifetime"],
      "incremental": true,
      "maxAttempts": 3,
      "backoffMs": 30000
    },
    "recommendations": {
      "minSampleSize": 8,
      "minConfidence": "medium",
      "expiryDays": 90
    },
    "credentials": {
      "youtube": { "envVar": "YOUTUBE_ACCESS_TOKEN" }
    }
  }
}
```

## Testing model

Fixtures cover strong and weak videos, all four CTR quadrants, small and
large samples, missing and delayed metrics, duplicate snapshots, outliers,
multiple channels and niches, and experiments. The integration test runs
the complete mocked flow:

PublishedArtifact -> Analytics Provider -> PerformanceSnapshot ->
Retention Analysis -> CTR Analysis -> Topic Analysis -> Learning Signals ->
Channel Learning Profile -> Recommendations

The final recommendations must carry evidence and confidence, and every
assertion in the integration test verifies one of the success criteria.
