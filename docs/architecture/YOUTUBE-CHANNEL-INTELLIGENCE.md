# YouTube Channel Intelligence

## Purpose

Channel-level research decides what a channel should focus on. It is separate
from the existing per-video research pipeline, which researches a topic after
the channel strategy has been approved.

## Two explicit research triggers

- `new_channel`: research the market before the channel has an active niche.
- `niche_review`: deliberately reassess an existing channel's niche or sub-niche.

A routine topic-research run must never start niche selection or modify the
active channel strategy.

## Lifecycle

```
New channel / deliberate niche review
  -> collect market and competitor evidence
  -> generate and score niche candidates
  -> present ranked candidates with evidence and risks
  -> human approval
  -> persist a versioned active channel strategy
  -> ongoing topic research constrained to that strategy
  -> existing CINEFLOW production pipeline
```

A completed research run remains in `awaiting_approval` until a user approves
one candidate. A niche review creates a new strategy version and supersedes
the previous version only after approval. Approval checks the strategy version
captured when research started to prevent a stale review from replacing a
newer decision.

## Candidate scoring

| Signal | Weight |
|---|---:|
| Audience demand | 25 |
| Competitor gap | 20 |
| Momentum | 15 |
| Engagement | 15 |
| Monetization fit | 15 |
| Production feasibility | 10 |

Scores are 0-100 inputs and must be backed by evidence. A candidate needs at
least three evidence records across two source classes before approval. The
score is a prioritization aid, not a prediction of views or revenue.

## Automation boundary

n8n should orchestrate collection and scheduled refreshes. CINEFLOW owns the
research contracts, evidence records, scoring, approval state, and durable
channel strategy. The n8n workflow must call authenticated CINEFLOW endpoints
and must not write directly to PostgreSQL.

The first automation should support an explicit new-channel or niche-review
trigger. After a strategy is approved, recurring collection should monitor
topics and competitor videos inside the active niche. It must not silently
change the niche.

## Data and API constraints

Use the YouTube Data API for public channel and video metadata, with quota-aware
search, caching, and batched video detail lookups. Public data cannot reveal a
competitor's private retention, impressions, revenue, or traffic sources.
Those metrics are available only for channels that authorize their own
YouTube Analytics access.

Trend and community signals must retain their source URL and observation time.
Do not present estimated search volume, revenue, or growth as measured facts
when the source does not provide those values.

## Implementation status

- Channel niche scoring and approval lifecycle: implemented in the research
  package as a deterministic domain layer.
- PostgreSQL tables and tenant row-level security: migration added.
- Public YouTube data collection, persistence adapters, authenticated API
  routes, n8n workflow, and end-to-end verification: pending.
