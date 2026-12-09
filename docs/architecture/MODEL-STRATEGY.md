# CINEFLOW Model Strategy

Status: Initial integration baseline, benchmark and account access still pending  
Provider: Higgsfield unified generative media API  
Documentation reviewed: 2026-12-09

## 1. API architecture

Higgsfield exposes multiple image and video models through one authenticated server-side REST API. CINEFLOW sends requests to `https://api.higgsfield.ai/<model-id>`, stores the returned request/job identifiers, polls status URLs and retrieves the completed media. The API key is a server secret and must never be sent to browser code, MCP clients or external agents.

The provider adapter is implemented at `packages/providers/src/providers/higgsfield.ts`. It is registered when `HIGGSFIELD_API_KEY` is configured. The environment template is in `.env.example`.

Official quick start: https://open.higgsfield.ai/quick-start

## 2. Initial integrated models

### Images

| Model | Operation | Model ID | Published starting price |
|---|---|---|---:|
| Seedream 5.0 Pro | Text-to-image | `bytedance/seedream/v5.0/pro/text-to-image` | $0.054/image at 1K |
| Seedream 5.0 Pro | Image edit | `bytedance/seedream/v5.0/pro/edit` | $0.054/image at 1K |
| Seedream 5.0 Pro | 2K image | Same endpoints, resolution 2k | $0.108/image |

Official references:
- https://open.higgsfield.ai/models/bytedance/seedream/v5.0/pro/text-to-image/api-reference
- https://open.higgsfield.ai/models/bytedance/seedream/v5.0/pro/edit/api-reference

Soul 2 is listed in the Higgsfield catalogue at a low starting price and has image-to-image reference conditioning. It is a candidate for a later adapter configuration. Do not assume it has the same request schema as Seedream.

### Video

| Model | Operation | Model ID | Published starting price |
|---|---|---|---:|
| MiniMax H3 Lite | Text-to-video | `minimax/h3-lite/text-to-video` | $0.025/sec at 480P |
| MiniMax H3 Lite | Image-to-video | `minimax/h3-lite/image-to-video` | $0.025/sec at 480P |
| MiniMax H3 Lite | Reference-to-video | `minimax/h3-lite/reference-to-video` | $0.025/sec at 480P |
| Wan 3.0 | Text-to-video | `alibaba/wan-3.0/text-to-video` | from $0.038/sec |
| Wan 3.0 | Image-to-video | `alibaba/wan-3.0/image-to-video` | from $0.038/sec |
| Wan 3.0 | Reference-to-video | `alibaba/wan-3.0/reference-to-video` | from $0.038/sec |

MiniMax H3 Lite supports 4-15 second output. Its documented reference-to-video endpoint supports image, video and audio references. Wan 3.0 supports 2-30 seconds and 480p, 720p or 1080p depending on the operation.

Official references:
- https://open.higgsfield.ai/models/minimax/h3-lite/text-to-video/api-reference
- https://open.higgsfield.ai/models/minimax/h3-lite/image-to-video/api-reference
- https://open.higgsfield.ai/models/minimax/h3-lite/reference-to-video/api-reference
- https://open.higgsfield.ai/models/alibaba/wan-3.0/text-to-video/api-reference
- https://open.higgsfield.ai/models/alibaba/wan-3.0/reference-to-video/api-reference

### Higher-quality escalation

Seedance 2.5 reference-to-video is a later benchmark candidate. It supports image, video and audio inputs and draft-to-final workflows. Draft and finalization are separately billed, so use it only when review quality justifies the added spend.

Official reference: https://open.higgsfield.ai/models/bytedance/seedance-2.5/reference-to-video/api-reference

## 3. Initial defaults

- Image draft: Seedream 5.0 Pro at 1K.
- Image edit/reference: Seedream 5.0 Pro edit endpoint.
- Video draft: MiniMax H3 Lite at 480P.
- Video image/reference workflow: MiniMax H3 Lite endpoints, with Wan 3.0 available as an explicit model choice.
- Higher-quality escalation: not automatic in the first release. User/project policy must authorize it.

The default is a starting policy, not proof that the model is the best quality-per-dollar for our stories. Benchmark results may change it.

## 4. Cost examples

- One Seedream 1K image: approximately $0.054.
- One Seedream 2K image: approximately $0.108.
- One 5-second MiniMax H3 Lite 480P clip: approximately $0.125.
- One 5-second MiniMax H3 Lite 768P clip: approximately $0.20.
- One 5-second Wan 3.0 clip at the published starting rate: approximately $0.19.

These are published starting-price estimates, not account-specific quotes. Actual pricing depends on model, resolution, duration, operation and current provider terms. Store the price snapshot date and reconcile the provider's actual usage. Do not assume a failed request is always free unless the provider terms for that model say so.

## 5. Provider contract and job lifecycle

CINEFLOW now has:
- `ImageGenProvider` with optional reference URLs and resolution.
- `VideoGenProvider` with submit, status retrieval and cancellation.
- `VideoGenerationJob` as the normalized asynchronous job record.
- A Higgsfield provider adapter for image generation and initial MiniMax/Wan video operations.
- Provider registration through `HIGGSFIELD_API_KEY`.

The provider adapter is the integration boundary. The next application layer must persist job state, enforce idempotency and budgets, download and validate results, store artifacts and publish job events. Do not keep a long-running generation inside an HTTP request.

## 6. Benchmark before production defaults

Use matched prompts, references, duration and output targets. Test:
- Photorealism and skin/fabric texture.
- Character identity and wardrobe consistency.
- Motion naturalness and temporal stability.
- Camera and prompt adherence.
- Scene coherence, artifacts and facial/hand quality.
- Output resolution and actual duration.
- Generation latency, timeout rate and retry rate.
- Cost per accepted clip, including rejected outputs.
- Commercial use, storage and retention terms.

Benchmark one portrait, one two-person scene, one establishing shot, one motion-heavy shot and one recurring-character reference scene. A successful HTTP response is not an accepted creative result.

## 7. Security and cost guardrails

- Keep API keys server-side.
- No paid API calls in unit tests.
- Use mocked HTTP fixtures and deterministic tests.
- Apply project and tenant spend caps before submitting a job.
- Persist estimated and actual costs separately.
- Require explicit permission for premium escalation.
- Cache by normalized prompt, model, settings and reference hashes.
- Keep model IDs and price tables configurable.
- Do not expose provider job credentials or arbitrary provider URLs to clients.
