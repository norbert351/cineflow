# YouTube Channel Intelligence Implementation

## Runtime contract
Channel-level research is an explicit operation. Use `new_channel` when a channel has no approved strategy and `niche_review` only when a deliberate reassessment is requested. Routine video topic research must read the active strategy and remain inside its niche.

## Public data collection
`YouTubeDataApi` uses the official YouTube Data API v3. Search requests are budgeted at 100 quota units and cached. Video and channel detail requests are batched in groups of 50 and budgeted at one unit per request. The collector never scrapes YouTube pages. Competitor private retention, impressions, revenue and traffic sources are unavailable. Counts are stored only when returned by the API.

Set `YOUTUBE_DATA_API_KEY` on the API/worker environment. A quota guard rejects a request before sending it if the configured daily budget would be exceeded. The in-process cache is a performance aid, not a cross-replica cache.

## Persistence
`PostgresChannelIntelligenceRepository` stores tenant-scoped research runs, candidates and strategy history. Approval locks the research run and current strategy, validates the candidate against the domain rules, supersedes the previous strategy, creates the next version, and updates the channel's niche in one transaction. PostgreSQL RLS remains the second tenant boundary.

## Remaining live integration requirements
The API composition root must inject the repository and collector and expose authenticated start, collect, report, approve and strategy-history routes. MCP must expose equivalent read and write tools with separate read and approval scopes. n8n must call those authenticated routes, not connect to Postgres. A dashboard must show source evidence and require a human approval action. These require route and frontend wiring plus live n8n import and credentials. Do not treat the collector or repository package alone as a deployed feature.
