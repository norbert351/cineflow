# CINEFLOW: Rendering Architecture

> Version 1.0 · Status: Architecture Baseline · Stack: Remotion + FFmpeg + R2

## 1. Core Rule

The render engine is a pure executor. It reads one validated
`edit-planning-output.v1` (the approved EditPlan, whose decisions and maps
carry the render instructions) and produces media. It cannot change a scene,
a duration, a transition, or a color. All creative decisions happen in the
planning stages upstream. This is what makes output reproducible and quality
improvable without touching the renderer.

## 2. Render Pipeline

```
render-manifest.v1
        │
        ▼
┌─────────────────┐   ┌─────────────────┐   ┌─────────────────┐
│ 1. Asset Prep   │──►│ 2. Composition  │──►│ 3. Encode       │
│ download        │   │ Remotion frames │   │ FFmpeg final    │
│ transcode       │   │ (per template)  │   │ audio mix       │
│ cache to R2     │   │                 │   │ compression     │
└─────────────────┘   └─────────────────┘   └─────────────────┘
                                                  │
                                                  ▼
                                        ┌─────────────────┐
                                        │ 4. Export       │
                                        │ thumbnail frame │
                                        │ deliver to R2   │
                                        │ signed URL      │
                                        └─────────────────┘
```

### Stage 1: Asset Prep (q.asset-prep)

- Download every asset referenced by the manifest from its provider URL
- Transcode to an intermediate format (h264 proxy, 30 fps, uniform resolution)
- Store under `prod:<productionId>/assets/<assetId>.<ext>` in R2
- Register content hash in media_cache, reuse cached copies across productions
- Verify duration and integrity, fail the render fast on corruption

### Stage 2: Composition (Remotion)

- Remotion renders a template composition, one per config in `configs/templates`
- Templates are React components driven purely by manifest data: no logic branches on content, only on manifest fields
- Example templates: `documentary-16x9.v1`, `short-9x16.v1`, `podcast-clip-16x9.v1`
- Rendering options: `renderMedia` for full video, `renderStill` for the thumbnail frame
- Frame rendering is deterministic for a given manifest and Remotion version

### Stage 3: Encode (FFmpeg)

- Remotion emits frames or intermediate segments, FFmpeg encodes the final file
- Presets control codec, CRF, audio bitrate, and container

| Preset | Resolution | fps | Codec | CRF | Use |
|---|---|---|---|---|---|
| youtube-1080p | 1920x1080 | 30 | h264 | 20 | standard long-form |
| youtube-4k | 3840x2160 | 30 | h264 | 19 | premium long-form |
| short-1080x1920 | 1080x1920 | 30 | h264 | 22 | Shorts, Reels, TikTok |
| podcast-clip | 1920x1080 | 30 | h264 | 21 | podcast episodes |
| draft-preview | 1280x720 | 24 | h264 | 28 | review before final |

- Audio: voice, music, and SFX tracks mixed with ducking applied per the manifest
- Loudness normalized to platform target (YouTube -14 LUFS)
- GPU encoding (`h264_nvenc`) when available, software fallback otherwise

### Stage 4: Export

- Generate thumbnail frames from the manifest (or use the thumbnail agent's render)
- Finalize metadata, write to R2 under `prod:<productionId>/final/<renderId>.mp4`
- Emit `render.completed` with object key, size, duration, and signed URL
- Clean up intermediate files, keep the final artifact

## 3. Template Contract

A template is a directory with a config and a composition:

```
configs/templates/documentary-16x9.v1/
├── template.json          # schema, inputs, capabilities
├── Composition.tsx        # root composition, manifest-driven
└── components/
    ├── SceneVideo.tsx     # video layer, motion directives
    ├── CaptionBox.tsx     # caption rendering
    ├── LowerThird.tsx     # graphics layer
    ├── MusicDuck.tsx      # audio ducking behavior
    └── Watermark.tsx      # brand layer from channel config
```

template.json:

```json
{
  "schemaVersion": "1.0.0",
  "name": "documentary-16x9.v1",
  "input": "edit-planning-output.v1",
  "output": { "width": 1920, "height": 1080, "fps": 30 },
  "supports": ["captions", "lower-thirds", "watermark", "ken-burns", "audio-ducking"]
}
```

## 4. Motion and Camera Language

Motion directives from the timeline (tilt, push, pan, Ken Burns, parallax) map to deterministic transforms in the composition. The mapping lives in `configs/editing/motion-library.json`:

```json
{
  "kenBurns": { "zoomStart": 1.0, "zoomEnd": 1.06, "durationSec": 4.5, "ease": "easeInOut" },
  "slowPush": { "zoomEnd": 1.08, "ease": "easeOut" },
  "tiltDown": { "translateY": "10%", "ease": "linear" }
}
```

Transitions (fade, cross-dissolve, cut, wipe) map to Remotion transition components with duration from the manifest.

## 5. Determinism and Reproducibility

| Guarantee | Mechanism |
|---|---|
| Same manifest, same output | Pinned Remotion and FFmpeg versions, no timestamps in frames |
| Resume after crash | Frame checkpointing, render resumes from last committed frame |
| Audit | render record stores manifest hash, template version, tool versions |
| Re-render | any manifest can be re-rendered at any time, e.g. preset change |

## 6. Performance and Cost

| Concern | Approach |
|---|---|
| Long videos | Frame-parallel rendering across worker cores, then sequential encode |
| Memory | Per-render workspace, memory cap per worker, stream frames to disk |
| Disk | R2 intermediates, local ephemeral only |
| Cost | render minutes metered in usage_events, free-tier presets default |
| GPU | optional nvenc, feature-flagged per deployment |

## 7. Quality Integration

The quality reviewer works against a draft-preview render before the final render is requested. The revision loop runs on the draft. The final render is only scheduled after a pass verdict, which keeps render cost out of the revision cycle.

After the final render, Phase 12 runs the Video Quality Assurance and Film Critic pipeline against the actual artifact. It measures the rendered pixels with local deterministic analysis (ffprobe and ffmpeg filters) and produces a VideoQualityReport with a PASS, REVISION_REQUIRED or REJECTED decision. Any critical issue rejects the production. A revision stays targeted: the report names the affected regions and the upstream plan that must change. See `docs/20-video-qa.md`.

## 8. Failure Handling

| Failure | Reaction |
|---|---|
| Asset download fails | retry via asset-prep, then fail render with ASSET_UNAVAILABLE |
| Corrupt intermediate | re-transcode once, then fail |
| FFmpeg encode error | retry once, then fail with ENCODE_ERROR |
| Disk full | fail fast, alert, pause render queue |
| GPU unavailable | fall back to software encode automatically |

## 9. Local Development

- `renderStill` for fast visual iteration on a single frame
- Draft preset renders in seconds for pipeline testing
- docker-compose MinIO stands in for R2
