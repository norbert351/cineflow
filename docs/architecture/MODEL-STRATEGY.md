# CINEFLOW Model Strategy

Status: provider adapters implemented; live account smoke tests and final benchmark remain pending.

## 1. Approved initial provider stack

| Capability | Provider | Model | Configuration |
|---|---|---|---|
| Research and scripts | DeepSeek direct | Configurable DeepSeek chat model | `DEEPSEEK_API_KEY`, `DEEPSEEK_MODEL` |
| Image generation and reference editing | BytePlus ModelArk direct | Seedream 5.0 Pro deployment | `BYTEPLUS_API_KEY`, `BYTEPLUS_SEEDREAM_MODEL` |
| Text-to-video and image-to-video | fal.ai | MiniMax H3 Max Turbo | `FAL_KEY`, `FAL_VIDEO_MODEL`, `FAL_TEXT_VIDEO_MODEL` |

All credentials remain server-side. The browser, MCP clients and external agents receive provider-neutral job and asset contracts only.

## 2. BytePlus Seedream 5.0 Pro

CINEFLOW calls the ModelArk image-generation API directly:

- Endpoint: `POST /api/v3/images/generations`
- Default regional base URL: `https://ark.ap-southeast.bytepluses.com/api/v3`
- Authentication: Bearer API key.
- Model: the endpoint ID created in the user's ModelArk account, supplied as `BYTEPLUS_SEEDREAM_MODEL`.
- Supported reference input: up to 10 image URLs.
- Resolution values: 1K, 1.5K and 2K.
- Output: provider image URL. The current development worker retains the URL. Downloading and ingesting it into CINEFLOW-owned asset storage is a VPS integration gate because the artifact metadata repository is PostgreSQL-backed.

Do not hardcode a model name as the deployed endpoint ID. BytePlus ModelArk requires the endpoint identifier associated with the user's deployed model.

Official references:
- https://docs.byteplus.com/en/docs/modelark/image-generation-api
- https://docs.byteplus.com/en/docs/ModelArk/seedream-5-0-pro

The configured estimate defaults to USD 0.045 per image and can be changed with `BYTEPLUS_SEEDREAM_ESTIMATED_COST_USD`. Reconcile it against the actual ModelArk billing and usage data before using it for customer billing.

## 3. fal.ai MiniMax H3 Max Turbo

CINEFLOW uses fal's queue API, not a blocking request:

- Image-to-video: `minimax/h3-max-turbo/image-to-video`
- Text-to-video: `minimax/h3-max-turbo/text-to-video`
- Authentication: `Authorization: Key <FAL_KEY>`
- Required prompt expansion field: `prompt_expansion_mode`, defaulted to `disabled`.
- Resolution values are uppercase: `480P`, `768P`, `1080P`.
- Image-to-video supplies `image_url`.
- Jobs retain provider request, status, response and cancellation URLs.

The published fal pricing table lists H3 Max Turbo at USD 0.015 per generated second. CINEFLOW records this as an estimate, not a guaranteed invoice amount. Provider pricing and model schema must be rechecked before production rollout.

Official references:
- https://fal.ai/models/minimax/h3-max-turbo/image-to-video/api
- https://fal.ai/models/minimax/h3-max-turbo/text-to-video/api
- https://fal.ai/pricing

## 4. DeepSeek

DeepSeek is called directly through its OpenAI-compatible chat-completions endpoint:

- Base URL: `https://api.deepseek.com`
- Authentication: Bearer API key.
- Default model: `deepseek-chat`, overridable through `DEEPSEEK_MODEL`.
- Structured creative outputs use JSON-object mode and are validated by the application layer.

Set `DEEPSEEK_INPUT_COST_PER_MILLION_USD` and `DEEPSEEK_OUTPUT_COST_PER_MILLION_USD` from the current account pricing before enabling cost-based routing. Zero means no token cost estimate has been configured, not that inference is free.

## 5. Provider architecture rules

- ScenePlan, VisualPlan, TimelinePlan and RenderPlan never contain vendor-specific behavior.
- Provider adapters implement capability contracts and normalize outputs.
- The model router and application services select providers. MCP and REST never call providers directly.
- Every paid generation request must validate a cost ceiling before submission.
- Every async request returns a CINEFLOW job ID and can be polled or cancelled where supported.
- Save provider model ID, settings, references, job IDs, output metadata and estimated/actual cost.
- Mock provider calls in automated tests. Live smoke tests require explicit operator approval and a strict spend ceiling.
- No Higgsfield provider, environment variable, SDK, API route or model configuration is part of the approved stack.

## 6. Benchmark gate

Before setting permanent defaults, compare:
- Seedream image quality at 1K, 1.5K and 2K.
- Reference-image consistency across multiple scenes.
- H3 Max Turbo image-to-video motion, prompt adherence and output quality.
- H3 Max Turbo text-to-video versus image-to-video for the same creative brief.
- Actual spend, latency, failure rate and retry cost.

The final default must be selected from benchmark evidence, not from the lowest advertised price alone.
