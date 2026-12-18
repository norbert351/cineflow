# YouTube Market Intelligence

CINEFLOW extends its existing research package and official YouTube Data API client. It does not add a second research service, provider abstraction, queue or analytics database.

## MCP entry point

Use `cineflow_youtube_market_intelligence` with a niche/topic query. An optional `channelId` adds a channel-scoped recent-video sample. `commentLimit` controls how many ranked videos are queried for public comments, from zero to ten. The default is five. Search results combine view-count and recent-date ordering over a rolling 365-day window.

The report includes seven workstreams:

1. Outlier discovery compares each video's views with its channel's sampled median. At least three sampled videos are required before a video can be labelled an outlier.
2. Small-channel discovery ranks channels below 10,000 subscribers by median views per subscriber and reports sample adequacy.
3. Competitor analysis groups observed titles into repeatable formats and reports which formats contain sampled outliers.
4. Audience research filters obvious spam, duplicate comments and creator replies, then groups questions, objections and requests. Repeated wording on different videos is retained so recurring needs can be detected.
5. Trend monitoring compares the current aggregate snapshot with the previous snapshot for the same organization, query and channel scope. It reports notable changes in median views, outlier counts and title-format sample counts.
6. Title research derives reusable, evidence-backed structures from sampled outlier videos. Recommendations are templates, not fabricated performance promises.
7. Thumbnail research returns source images and performance context. Structured visual observations can be supplied by an image-capable MCP client after it inspects the thumbnails. CINEFLOW does not invent composition claims from URLs.

## Persistence and tenancy

Migration `0007_youtube_market_intelligence.sql` creates `saas.youtube_market_snapshots`. Snapshots are organization-scoped and protected by forced row-level security. Trend comparisons use the same query key and channel scope.

## Data quality and limits

- Only public YouTube Data API fields are used. Competitor impressions, CTR, watch time, retention and audience demographics are private analytics.
- The 365-day sample is a discovery sample, not a complete export of a niche.
- YouTube search requests cost 100 quota units each. Video/channel detail requests cost one unit per batch. Each commentThreads request costs one unit. The existing quota guard blocks requests before exceeding the configured budget.
- Comments may be disabled or unavailable. Those failures are returned as collection warnings rather than failing the entire report.
- Thumbnail images are exposed as URLs. Automatic server-side image understanding is not claimed by this implementation. An image-capable MCP client can inspect them and submit structured observations through the existing intelligence tool.
- Historical trend direction is only available after at least two comparable runs.
- No competitor revenue, RPM, sponsor discovery or sponsorship scoring is collected or returned.

## Architecture boundaries

All analysis lives in `@cineflow/research`, using the existing `YouTubeDataApi`. The existing API/MCP composition calls the analysis module and stores snapshots through the existing PostgreSQL database connection. No TubeLab account, paid TubeLab MCP provider or external publishing integration is required.
