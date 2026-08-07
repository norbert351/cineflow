# CINEFLOW Deterministic Rendering Engine

Phase 11 builds the production renderer. The approved EditPlan is compiled
into a RenderPlan, and the RenderPlan is executed by a provider (FFmpeg or
Remotion) with no LLM and no creative decisions in the render path.

```
Approved EditPlan
      ↓  compileRenderPlan (packages/render-plan)
RenderPlan
      ↓  resolve assets → prepare media (cached) → audio mix
      ↓  composition → encode (ffmpeg) OR bundle+render (remotion)
Video artifact
      ↓  validateRender (ffmpeg probe, duration/resolution/fps, checksum)
RenderManifest (render-output.v1) + validated video
```

## Core principle

AI decides. EditPlan records the decisions. RenderPlan translates them into
executable instructions. The renderer executes them. The renderer never
substitutes assets, never adds transitions, never rewrites captions, never
chooses a font. Missing assets fail the render with a structured error.

## Packages

| Package | Responsibility |
|---|---|
| `packages/render-plan` | deterministic EditPlan → RenderPlan compiler, canonical hashing |
| `packages/ffmpeg` | safe argv-based FFmpeg adapter, progress, structured errors |
| `packages/media-processing` | trim, scale, crop, frames, audio extract, convert, disk cache |
| `packages/audio-renderer` | mix, volume automation, ducking, fades, silence, normalization |
| `packages/caption-renderer` | ASS generation from the approved caption plan |
| `packages/graphics-renderer` | drawtext overlays + deterministic SVG for data graphics |
| `packages/render-validation` | ffprobe checks, black frames, corruption, SHA-256 |
| `packages/remotion` | composition generation from the RenderPlan, bundling, rendering |
| `packages/renderer` | pipeline, render job state machine, progress, stage handler |

## The RenderPlan

`edit-planning-output.v1` (EditPlan) + `timeline-planning-output.v1`
(TimelinePlan) + channel config compile into the RenderPlan: project
metadata, resolution/fps/aspect, video tracks (source windows, transforms,
motion), transitions (hard-cut, fade, cross-dissolve, dip-to-black,
dip-to-white, match), audio tracks (voiceover, music, sfx, ambient with
ducking and fades), captions, graphics, fonts, output format/codec/quality,
and hashes (editPlanHash, configHash, renderPlanHash). The renderer needs
nothing else.

## Providers

Both providers implement the existing `RenderProvider` interface unchanged. `manifestPath` now carries the RenderPlan JSON. `RenderProvider` → `FfmpegProvider` and `RemotionProvider` in `packages/providers`.

The Remotion provider generates a React composition from the RenderPlan
(trusted codegen, nothing from the plan is executed as code), bundles it with
`@remotion/bundler`, renders with `@remotion/renderer` (Remotion's own
compositor, no Chrome, no network), and validates the output.

## Render jobs and progress

`RenderJob` exposes the state machine queued → preparing → rendering →
finalizing → validating → completed | failed | cancelled, with deterministic
stage labels and a 0..1 ratio. `renderStageHandler` wires the pipeline into
the orchestration engine's render stage. The stage output is the validated
RenderManifest (render-output.v1).

## Determinism and reproducibility

Every render records: render version, provider version, FFmpeg version,
configuration hash, EditPlan hash, RenderPlan hash, per-asset hashes, and a
timestamp. Identical inputs produce identical hashes. The integration test
renders the same EditPlan twice and asserts hash equality.

## Failure handling

All failures are structured: code, stage, provider, asset, command,
recoverable, retryable, message. Missing assets raise ASSET_MISSING (not
recoverable, not retryable) before any media work begins. The FFmpeg adapter
builds argv arrays directly (no shell), rejects control characters, and
never concatenates untrusted strings into commands.

## Security

The renderer accepts structured instructions only. No LLM can generate raw
FFmpeg commands. Every argument is produced by trusted renderer code.

## Verification

The integration test (`packages/renderer/src/renderer.spec.ts`) renders a
real 1080p MP4 with audio during CI: fixture assets are generated locally
with FFmpeg, the full pipeline runs, and the artifact passes validation with
the expected duration, resolution, frame rate, and checksum. The Remotion
suite renders a real composition with the Remotion compositor. Both are
reproducible: two runs of the same EditPlan produce identical hashes.
