# CINEFLOW Model Strategy

Status: Initial candidate policy, subject to benchmark  
Pricing source checked: Higgsfield API catalogue and pricing pages on 2026-12-09  
Product requirement: balanced quality and cost

## 1. Principle

CINEFLOW will start with a small, affordable model set. Do not integrate every model in a catalogue. Select models by capability and measured output quality, not brand popularity.

Model routing is a CINEFLOW service. Scene planning and external agents request capabilities and constraints, not vendor-specific model IDs.

## 2. Initial candidates

### Images
- Evaluate Seedream through a provider endpoint that supports the required image generation and reference/edit features.
- Evaluate Higgsfield Soul 2 as a low-cost image candidate if API access and commercial rights fit the product.
- Keep the existing Fal image adapter as an adapter foundation, not as a commitment to Flux as the default.
- Do not hardcode "Seedream 5.5". The official Higgsfield catalogue checked on 2026-12-09 listed Seedream 5.0 Pro, not Seedream 5.5. Verify exact model/version availability with the selected provider before implementation.

### Video
- MiniMax H3 Lite: low-cost draft/iteration candidate. Higgsfield's current API catalogue lists from $0.025/second.
- Wan 3.0: low-cost production candidate, including text/image-to-video modes. Higgsfield's current catalogue lists from $0.038/second; exact rates depend on endpoint and settings.
- Seedance 2.5: selective higher-quality escalation candidate. Higgsfield lists from $0.118/second.
- Happy Wan: alternative to benchmark, listed from $0.050/second.
- Do not integrate Grok by default. Keep provider abstraction capable of adding it later if benchmarks justify it.

### Audio and rendering
- Retain Voicebox as the low-cost voice default, subject to quality and availability tests.
- Use FFmpeg through the existing authoritative rendering path.
- Prefer still-image motion when it meets the scene requirement, rather than generating video for every scene.

## 3. Cost examples

At the listed starting prices, a five-second clip is approximately:
- MiniMax H3 Lite: $0.125.
- Wan 3.0: $0.19.
- Happy Wan: $0.25.
- Seedance 2.5: $0.59.

These are arithmetic examples based on published starting rates, not guaranteed quotes. Resolution, frame rate, duration, mode, reference inputs, discounts, taxes and provider plan may change the actual charge. Store a dated pricing snapshot and reconcile actual usage.

## 4. Initial routing policy

1. Reuse approved project/channel assets.
2. Use licensed stock when it satisfies the scene and authenticity requirement.
3. Generate a still image when motion is unnecessary.
4. Apply FFmpeg motion to suitable stills through the authoritative RenderPlan.
5. Use MiniMax H3 Lite for inexpensive drafts and simple motion when its supported inputs match.
6. Use Wan 3.0 for low-cost image-to-video production where reference support and quality pass.
7. Escalate to Seedance 2.5 only for scenes with a documented quality or capability reason.
8. If no provider satisfies required capabilities or budget, stop and request a choice rather than silently selecting an unsuitable model.

The route must consider capability, reference-image support, resolution, duration, aspect ratio, audio needs, latency, provider health, price, licensing and quality score.

## 5. Provider contracts required

Image generation should support, where the provider offers them:
- text prompt and negative prompt
- aspect ratio/dimensions
- reference images with role/weight
- edit/inpainting operation
- seed and reproducibility metadata
- provider job ID and asynchronous status

Video generation should support, where the provider offers them:
- text-to-video
- image-to-video
- reference-to-video
- start/end frame references
- duration, resolution, aspect ratio and frame rate
- camera/motion prompt
- generated audio option
- submit, poll/webhook, retrieve and cancel
- provider job ID, output URL and usage/cost metadata

Capabilities must be discoverable per model. Do not pretend every model supports every mode.

## 6. Benchmark before production default

Use the same prompt, references, duration and output target across candidates. Test:
- photorealism and texture
- character identity preservation
- wardrobe and prop continuity
- motion naturalness and temporal stability
- camera control and prompt adherence
- artifacts, hands/faces and scene coherence
- output resolution and duration
- generation latency and failure rate
- retries and actual cost per accepted clip
- commercial-use and retention terms

Benchmark at least:
- one character close-up
- one two-person dialogue/action scene
- one environmental establishing shot
- one movement-heavy scene
- one image-to-video reference continuity scene

Score accepted outputs, not only successful API responses. Track cost per accepted clip, including failed generations and retries.

## 7. Implementation guardrails

- No paid API calls in unit tests.
- Use mocked HTTP and deterministic fixtures.
- Add a manually triggered, budget-capped benchmark command.
- Store secrets only in server environment/secret storage.
- Never expose provider credentials through MCP or browser code.
- Keep model IDs and pricing configurable.
- Do not enable premium fallback automatically if it can exceed the project budget.
- Log estimated and actual cost separately.
