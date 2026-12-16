# YouTube Market Intelligence

CINEFLOW extends the existing research package and official YouTube Data API client. It does not add a second research service, provider abstraction, queue, or analytics database.

## MCP entry point

Use `cineflow_youtube_market_intelligence` with a niche/topic query. An optional `channelId` adds a channel-scoped recent-video sample. `commentLimit` controls how many ranked videos are queried for public comments, from zero to ten. The default is five. Search results use both view-count and recent-date ordering over a rolling 365-day window.

The report combines nine workstreams:

1. Outliers compare a video's views with its channel's sampled average and median. A channel needs at least three sampled videos before an outlier flag is set.
2. Small-channel discovery ranks channels below 10,000 subscribers by median views per subscriber and reports sample adequacy.
3. Competitor reverse engineering groups observed titles into repeatable formats and reports which formats contain sampled outliers.
4. Comment mining removes obvious spam, duplicate comments and creator replies, then groups questions, objections and requests. A recurring theme needs comments across at least three videos.
5. Trend monitoring compares the current aggregate snapshot with the previous snapshot for the same organization, query and channel scope.
6. Title formulas derive reusable title patterns from sampled outlier videos.
7. Thumbnail research returns source thumbnails and performance context. Composition claims are only produced from explicit visual observations. The caller can pass observations on a later run after inspecting the returned images.
8. Sponsor intelligence separates external brands linked in descriptions from unverified web research leads. A description link alone is not proof of a paid sponsorship.
9. Revenue intelligence scores visible signals for sponsors, affiliate offers, audience capture, own products and long-form ad suitability, both across the sample and per channel. It does not estimate private revenue or RPM.

## Persistence and tenancy

Migration `0007_youtube_market_intelligence.sql` creates `saas.youtube_market_snapshots`. Snapshots are organization-scoped and protected by forced row-level security. Trend comparisons use the same query key and channel scope.

## Data quality and limits

- Only public YouTube Data API fields are used. Competitor impressions, CTR, watch time, retention, demographics, monetization status and revenue are private analytics.
- The 365-day sample is a discovery sample, not a complete export of the niche.
- YouTube search requests cost 100 quota units each. Video/channel detail requests cost one unit per batch. Each commentThreads request costs one unit. The existing quota guard blocks requests before exceeding the configured budget.
- Comments may be disabled or unavailable. Those failures are returned as collection warnings rather than failing the entire report.
- Thumbnail images are exposed as URLs for visual inspection. The system does not invent visual descriptions from image URLs.
- Sponsor leads are unverified until an explicit sponsor read, disclosure or affiliate relationship is checked.
- Historical trend direction is only available after at least two comparable runs.

## Architecture boundaries

All analysis lives in `@cineflow/research`, using the existing `YouTubeDataApi`. The existing API/MCP composition calls the analysis module and stores snapshots through the existing PostgreSQL database connection. No TubeLab account, paid MCP provider or external publishing integration is required.
