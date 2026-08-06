# CINEFLOW Creative Director Platform

Phase 6 delivers the creative layer: the Creative Director makes creative
decisions only. It determines HOW the story is told, never WHAT the story
says. The Creative Blueprint it produces becomes the creative source of
truth for every later phase.

## Pipeline

```
ScriptReport
  -> Creative Director   (packages/director)
  -> Emotion Planner     (packages/emotion)
  -> Pacing Planner      (packages/pacing)
  -> Retention Planner   (packages/retention)
  -> Timeline Planner    (packages/timeline)
  -> Creative Review     (packages/creative-review)
  -> Revision Loop       (packages/revision)
  -> Creative Blueprint
```

## Packages

| Package | Responsibility |
|---|---|
| `packages/emotion` | Primary and secondary emotion, energy, intensity, viewer expectation, and transition emotion per chapter. Opens on curiosity, closes on satisfaction, hands emotions forward. |
| `packages/pacing` | Pacing mode (slow, steady, brisk, fast), energy, sentence length, and density per chapter. The reveal is fastest, endings breathe. Never contradicts the emotion plan. |
| `packages/retention` | Predicts where viewers leave: slow sections, information overload, weak transitions, low curiosity, long explanations. Flags risk and recommends fixes before production. |
| `packages/timeline` | The pre-scene timeline: target duration, energy, pacing, visual density, music intensity, transition style, silence opportunities per chapter. Durations normalize to the script total. |
| `packages/creative-review` | Scores curiosity, emotional consistency, retention, pacing, narrative progression, reveal timing, ending satisfaction. Predicts weak chapters from retention risks and energy dips. |
| `packages/revision` | The bounded revision loop. Targets the weakest dimension: hook, emotion, reveal timing, ending. Never touches factual content. |
| `packages/director` | The orchestrator. Runs every planner, reviews, revises until the blueprint passes, and emits the schema-valid CreativeBlueprint. |

## Strict responsibility

The Creative Director NEVER writes narration, edits video, searches assets,
or plans visuals. It only makes creative decisions. The emotion, pacing,
retention, and timeline planners encode those decisions as structured data;
the review and revision loop enforce quality before any scene exists.

## Creative blueprint

The CreativeBlueprint carries: narrative arc, emotion timeline, retention
timeline, chapter energy, reveal plan, transition plan, music direction,
silence plan, visual density targets, audience journey, and creative
confidence. It validates against `creativeBlueprintSchema` in shared, so no
Scene Planner can run until a valid blueprint exists.

## Revision loop

The director evaluates the draft blueprint against a threshold (default
0.7). Below threshold, `applyCreativeRevision` fixes the weakest dimension:
strengthen the hook, retime the reveal toward the back half, strengthen the
ending, or smooth emotion energy swings. Bounded by maxRevisions (default
3), matching the channel quality gate philosophy from Phase 5.

## Conventions

- All contracts live in `packages/shared/src/contracts/creative-platform.ts`.
- The Phase 1 creative direction stage contract (`creative-direction.ts`)
  remains the stage boundary; the blueprint is the rich output the
  workflow engine will consume.
- All packages are provider-independent, niche-independent, and fully typed.
- Tests are deterministic and offline.
