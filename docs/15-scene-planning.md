# CINEFLOW Scene Planning Platform

Phase 7 delivers the visual storytelling layer: the Scene Planner designs
HOW the story is seen, never WHAT is seen. It transforms a ScriptReport and
a CreativeBlueprint into a complete ScenePlan. The ScenePlan becomes the
only source of truth for every downstream visual system.

## Pipeline

```
ScriptReport + CreativeBlueprint
  -> Scene Generator   (packages/scenes)
  -> Camera Language   (packages/camera)
  -> Transition Plan   (packages/transitions)
  -> Composition       (packages/composition)
  -> Timing Engine     (packages/timing)
  -> Continuity Check  (packages/continuity)
  -> Storyboard        (packages/storyboard)
  -> Scene Review      (packages/scene-review)
  -> Revision Loop     (packages/scenes)
  -> ScenePlan
```

## Packages

| Package | Responsibility |
|---|---|
| `packages/camera` | Chooses cinematic intent per scene: wide shots for scale, close-ups for emotion, push-ins for reveals, handheld for tension. Intent only, never editing. Avoids repeating the previous camera language. |
| `packages/transitions` | Picks the transition from the story: holds on reveals, fades into the resolution, cross dissolves for time and location shifts, invisible cuts for continuity, whip cuts for tension. Never random. |
| `packages/composition` | Defines subject placement, negative space, focus direction, depth, foreground, background, and visual hierarchy per scene. Follows the camera choice: close-ups favor rule of thirds, wide shots center the subject with deep negative space. |
| `packages/timing` | Derives scene duration from narration rhythm, emotion, complexity, viewer attention, and reveal timing. Never fixed durations: reveals earn extra room, complex visuals breathe, high energy moves faster. |
| `packages/continuity` | Detects violations across 7 axes: timeline, character, historical, geographical, lighting, emotional, and visual. Flags time-of-day jumps, period flips, location teleports, density swings, and repeated cameras. |
| `packages/scenes` | Converts narration into visual beats. Scene boundaries follow storytelling: each narration paragraph becomes one scene unless the reveal arc demands a split. Runs the full pipeline and the revision loop. |
| `packages/storyboard` | Turns the scene list into a structured storyboard: purpose, visual description, camera direction, motion intent, transition, timing, expected assets, graphic placeholders, audio notes. Everything derives from the scene fields. |
| `packages/scene-review` | Scores the ScenePlan across 9 metrics: narration alignment, visual logic, continuity, pacing, scene variety, emotional progression, transition quality, camera diversity, viewer engagement. Any high-severity issue fails the plan regardless of the aggregate score. |

## Scene contract

Every scene carries: scene id, narration reference, start and end time,
estimated duration, narrative purpose, viewer objective, emotion, energy,
reveal stage, visual goal, primary and secondary subject, action, location,
historical period, time of day, required visual type, visual complexity,
expected motion, camera language, transition style, sound priority, music
intensity, silence opportunity, graphic opportunity, expected visual
density, scene confidence, and composition. It validates against
`sceneShotSchema` in shared.

## Scene generation

The generator converts narration into visual beats. Scene boundaries follow
storytelling, never sentence boundaries. Each paragraph becomes one scene,
mapped to the reveal arc: the first chapter opens on setup, the last closes
on resolution, and the reveal beats (climax and payoff) get push-in cameras,
extra duration, and the reveal as secondary subject.

## Timing engine

Scene duration emerges from five signals:

- narration rhythm: words at the channel reading speed
- attention curve: rise, hold, peak, settle, rest
- visual complexity: dense scenes breathe longer
- energy: high energy moves faster
- reveal timing: climax and payoff land with extra room

Durations are never fixed and never equal: the same script shape produces
different timing for different channels.

## Continuity

The continuity engine checks every adjacent scene pair across 7 axes and
reports violations with severity, the scene pair, detail, and a
recommendation. The plan passes only when no high-severity violation
exists. A time-of-day jump of three or more steps is high severity, a
location teleport without a spatial transition is medium, a repeated camera
and subject is low.

## Quality review

The scene review scores 9 metrics and collects issues with severity and
scene id. The overall score is a weighted blend, with narration alignment,
continuity, and pacing weighted highest. A single high-severity issue fails
the plan even when the aggregate score is above threshold.

## Revision loop

Below threshold, `applySceneRevision` revises ONLY the affected scenes
flagged by the review: change a repeated camera, replace a weak transition,
shorten a dragging scene, lift flat energy. Unaffected scenes stay byte for
byte identical, and the storyboard is never regenerated wholesale. The loop
is bounded by maxRevisions (default 3), matching the channel quality gate
philosophy from Phase 5.

## Stage contract

The Phase 1 scene planning stage contract now aliases its output to the
rich ScenePlan: `scenePlanningOutputSchema = scenePlanSchema`. Every
downstream contract that consumed the old thin scene shape (visual
direction, asset selection, timeline planning, seo) automatically consumes
the ScenePlan. The creative direction stage contract aliases the Phase 6
CreativeBlueprint the same way. Downstream systems consume the ScenePlan
and never redesign scene structure.

## Conventions

- All contracts live in `packages/shared/src/contracts/scene-platform.ts`.
- The Scene Planner NEVER searches assets, generates images, edits video, or
  renders. Its only responsibility is scene design.
- Scene ids are unique and stable across revision passes, so downstream
  systems can reference them.
- The scene-planning stage contract aliases `scenePlanSchema`; the stage
  name, queue name, and contract name stay in lockstep with the pipeline.
