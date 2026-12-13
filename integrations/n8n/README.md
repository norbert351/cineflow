# n8n channel intelligence workflow

Import `cineflow-channel-intelligence.json` into the self-hosted n8n instance.

Configure environment variables in the n8n container:
- `CINEFLOW_MCP_URL`, for example `http://cineflow-api:8080/mcp` when both services share a Docker network.
- `CINEFLOW_MCP_TOKEN`, the CINEFLOW master MCP token. Treat this as a secret. Do not put it in workflow JSON or execution logs.

Configure CINEFLOW API environment:
- `DEEPSEEK_API_KEY` and optional `DEEPSEEK_MODEL` for candidate synthesis.
- `YOUTUBE_DATA_API_KEY` for public YouTube search, video and channel metadata.
- `FIRECRAWL_API_KEY` or `FIRECRAWL_BASE_URL`, or `SEARXNG_BASE_URL`, for independent web evidence.
- `CINEFLOW_N8N_CHANNEL_INTELLIGENCE_URL`, set to the n8n webhook URL to launch the workflow from the Studio dashboard.

The workflow accepts a POST webhook body:
```json
{
  "channelId": "existing-cineflow-channel-id",
  "mode": "new_channel",
  "queries": ["niche keyword", "audience problem", "competitor content gap"],
  "researchRunId": "optional-existing-cineflow-research-run-id"
}
```

If `researchRunId` is supplied, the workflow reuses that run. Otherwise it creates a new run. It collects public YouTube metadata and independent web sources, asks DeepSeek to synthesize up to five distinct niche candidates, validates candidate records against CINEFLOW's domain schema, calculates scores and evidence readiness, then saves the report for review.

Candidates are not approved automatically. The dashboard shows the report, source readiness and strategy history. A human must explicitly approve an evidence-ready candidate. The active niche remains unchanged until approval. Routine topic research and production creation are blocked unless the channel has an active approved strategy.

The exported workflow is inactive by default. Import it, configure the environment variables, test it with a non-production channel, and activate it only after the MCP endpoint is reachable from the n8n container.
