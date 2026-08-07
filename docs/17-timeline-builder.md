# CINEFLOW Timeline Builder Platform

Phase 9 transforms a validated VisualPlan into a frame-accurate TimelinePlan.
The Timeline Builder assembles the complete production timeline before any
creative editing occurs: it determines WHEN every visual, transition, sound,
subtitle, animation, and effect happens. It never trims clips creatively,
color grades, applies cinematic effects, mixes audio, renders video,
publishes content, rewrites narration, or searches for assets.

The TimelinePlan becomes the only source of truth for the Editing Director.
Every downstream editor consumes it; no later phase constructs its own
timeline; and the TimelinePlan is immutable after approval.

## Pipeline

```
ResearchReport + ScriptReport + CreativeBlueprint + ScenePlan + VisualPlan + ChannelConfig
  -> Sequencing      (packages/sequencing)      clip order, transitions, gaps, holds, pre/post-roll, anchors
  -> Synchronization (packages/synchronization) every narration sentence -> exact range; music, sfx, silence, transitions
  -> Layers          (packages/layers)          standard layer stack, priority, blend modes, dependencies
  -> Cues            (packages/cues)            cue points + graphics plan (maps, charts, lower thirds, ...)
  -> Captions        (packages/captions)        timing, grouping, line breaks, highlights, animation hints, safe zones
  -> Effects         (packages/effects-plan)    zoom, pan, blur, glow, vignette, shake, speed ramp, Ken Burns, ...
  -> Timeline        (packages/timeline)        frame accuracy, model, serialization, structural validation, builder
  -> Review          (packages/timeline-review) conflict detection, 9-metric quality review
  -> Revision Loop   (packages/timeline-review) revise ONLY affected timeline regions
  -> Approved TimelinePlan
```

## Packages

| Package | Responsibility |
|---|---|
| `packages/timeline` | Frame accuracy (frame/ms timing, drop-frame and non-drop-frame SMPTE timecode, VFR awareness, aspect ratios, resolutions), the TimelinePlan model, lossless validated serialization, structural validation, and the `buildTimelinePlan` builder that composes every engine, runs the bounded revision loop, and emits the contract-validated plan. Extends the Phase 6 chapter-level planner (`planTimeline`) without changing it. |
| `packages/sequencing` | Sequencing engine. Clip order and scene order from the ScenePlan; transition boundaries with overlap for dissolves, fades, whips, and graphic matches; silence gaps; hold frames for static images; freeze frames when a motion asset runs short; pre-roll and post-roll; timeline anchors for scenes, chapters, and retention events. |
| `packages/synchronization` | Synchronization engine. Splits narration into sentences, maps every sentence to an exact timeline range inside its scene, and synchronizes music, sound effects, silence opportunities, and transition boundaries to the same grid. |
| `packages/layers` | Layer engine. Reusable layer definitions with start, end, priority, visibility, opacity, blend mode, track, and dependencies. Standard 11-kind track set and a 19-layer stack; topological dependency resolution with cycle detection. |
| `packages/cues` | Cue engine. Schedules map, chart, lower-third, callout, label, diagram, infographic, progress-indicator, and timeline-marker cue points and produces the graphics plan with brand fonts, colors, positions, and animation hints. |
| `packages/captions` | Caption planner. Caption instructions only: timing from the sync map, grouping of contiguous sentences, greedy line wrapping to the channel budget, highlight words, energy-based animation hints, and the channel safe zone. |
| `packages/effects-plan` | Effects planner. Schedules zoom, pan, blur, glow, vignette, camera shake, speed ramp, Ken Burns, parallax, mask, and motion blur from camera language, motion notes, style, and energy. Schedules only — never executes. |
| `packages/timeline-review` | Conflict detection (overlaps, missing assets, dead air, timing conflicts, track conflicts, caption conflicts, layer conflicts, duration mismatches, transition gaps), the nine-metric quality review (synchronization, continuity, timeline efficiency, caption timing, graphic timing, visual rhythm, audio rhythm, scene pacing, completeness), and a revision loop that touches only affected regions: re-times, shifts captions, fills gaps, normalizes durations, reorders layers, reassigns tracks, and requests assets or re-syncs when no structural fix exists. |

## Timeline model

The TimelinePlan carries timeline metadata (fps, timecode mode, VFR flag,
timebase, resolution, aspect ratio, duration), unbounded tracks across eleven
kinds (video, audio, voiceover, music, sfx, caption, graphics, overlay, mask,
camera motion, metadata), layer definitions, timeline regions (scene,
pre-roll, post-roll, hold, freeze, gap, silence), cue points, the transition
schedule, the effects schedule, the caption plan, the graphics plan, the
synchronization map, the validation report, and timeline confidence with the
revision count.

## Frame accuracy

- Frame timing and millisecond timing are both supported; `timebase` selects
  the canonical unit and every range is stored in milliseconds.
- SMPTE drop-frame and non-drop-frame timecode are implemented with the
  guarded drop-frame formula so minutes and ten-minute boundaries round-trip
  exactly (29.97 and 59.94 skip two and four frame numbers per minute,
  respectively).
- Variable frame rate awareness is carried on the metadata so downstream
  tools never assume a constant cadence.
- Aspect ratios and resolutions are inferred from the output dimensions and
  can be overridden per production.

## Revision loop

Quality is scored after assembly. If the overall confidence falls below the
channel quality gate, only the affected timeline regions are revised:
overlapping cues are re-timed, captions shifted, transition gaps closed by
extending the previous scene, duration mismatches normalized, layer priority
conflicts reordered, unknown tracks reassigned, and scenes without assets
flagged for re-collection. The plan is never rebuilt from scratch, and the
loop stops at the channel's `maxRevisions`.

## Exit criteria

- The TimelinePlan validates against the shared contract before it is
  returned (`timeline-planning-output.v1` is the rich plan).
- Every narration sentence maps to an exact timeline range inside its scene.
- The orchestration engine's timeline-planning stage emits and validates the
  rich TimelinePlan end to end.
- All packages are provider-independent, niche-independent, fully typed,
  deterministic, and tested offline.
- Phase 10 must not begin until this phase is complete and committed.
