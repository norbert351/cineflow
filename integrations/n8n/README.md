# n8n channel intelligence workflow

Import `cineflow-channel-intelligence.json` into the self-hosted n8n instance.

Configure environment variables in the n8n container:
- `CINEFLOW_MCP_URL`, for example `http://cineflow-api:8080/mcp` when both services share a Docker network.
- `CINEFLOW_MCP_TOKEN`, the CINEFLOW master MCP token. Treat this as a secret. Do not put it in workflow JSON or execution logs.

The workflow accepts a POST webhook body:
```json
{
  "channelId": "existing-cineflow-channel-id",
  "mode": "new_channel",
  "queries": ["niche keyword", "audience problem", "competitor content gap"]
}
```

It validates the trigger, creates a channel research run, collects public YouTube search/video/channel metadata, and returns the evidence payload. It deliberately stops before candidate approval. An operator or approved analysis step must turn the collected evidence into candidate records, submit them with `cineflow_submit_niche_candidates`, inspect the report, and explicitly approve with `cineflow_approve_niche_selection`. No workflow may silently change the active niche.

The exported workflow is inactive by default. Import it, set the environment variables, test it with a non-production channel, and activate it only after the MCP endpoint is reachable from the n8n container.
