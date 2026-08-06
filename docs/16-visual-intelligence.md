# CINEFLOW Visual Intelligence Platform

Phase 8 delivers the visual intelligence layer: the Visual Director decides
WHAT should be shown and the Asset Selector decides WHICH assets satisfy
each scene, WHEN AI generation is preferable, and WHETHER stock media is
sufficient. The VisualPlan becomes the only source of truth for the
Timeline Builder and the Editing Director. The platform never edits video,
renders timelines, generates subtitles, mixes audio, or publishes.

## Pipeline

```
ScenePlan + ResearchReport + ScriptReport + CreativeBlueprint + ChannelConfig
  -> Visual Director   (packages/visual)
  -> VisualDirection
  -> Asset Selector    (packages/assets)
       cache first     (packages/media-cache)
       stock search    (injectable providers)
       merge + dedupe  (packages/media-ranking)
       score           (packages/media-ranking)
       license         (packages/licensing)
       coverage        (packages/shot-selection)
       generation      (packages/media-generation)
       shot selection  (packages/shot-selection)
  -> VisualPlan
  -> Visual Review     (packages/visual-review)
  -> Revision Loop     (packages/assets)
  -> Approved VisualPlan
```

## Packages

| Package | Responsibility |
|---|---|
| `packages/visual` | Visual Director. Per scene: primary objective, supporting visuals, motion intent, historical authenticity demand, expected realism, animation, diagram, map, and infographic opportunities, macro versus wide coverage, required b-roll, expected emotional impact, camera intent, visual style, motion notes, duration, transition, asset queries, and graphic opportunities. Pure and synchronous. |
| `packages/media-cache` | Cache-first search over the media namespace. Keys are normalized query, kind, and orientation. Results are normalized MediaItems, never provider shapes. Failures are never cached. |
| `packages/media-ranking` | Ten-axis scoring for every candidate: overall, narration match, visual quality, authenticity, motion quality, emotional fit, technical quality, license confidence, provider confidence, generation cost. Exact dedupe by provider id and URL, near-duplicate detection by tag Jaccard similarity. |
| `packages/licensing` | License validation for every candidate. Deterministic mapping of free, standard, and enhanced licenses to commercial use, attribution, and AI-content flags. The commercial gate throws before an asset can be selected. |
| `packages/shot-selection` | Picks selected assets, alternatives, and fallbacks per scene. Memory-aware: assets used up to the channel limit are skipped, providers diversify within a scene, coverage is computed, and a last resort keeps the scene from ever being empty. |
| `packages/media-generation` | AI generation policy. Generation is a fallback: authentic footage wins whenever it satisfies the goal. Every scene gets a documented decision, including refusals, with category, prompt, aspect ratio, and cost estimate. |
| `packages/visual-review` | Ten-metric evaluation of the VisualPlan: narration alignment, creative consistency, visual diversity, historical accuracy, technical quality, licensing, continuity, viewer engagement, coverage, generation necessity. A single high-severity issue fails the plan. Targeted revision touches ONLY affected scenes. |
| `packages/assets` | Asset Selector. Runs the per-scene decision tree, assembles the VisualPlan, reviews it, and revises only the affected scenes until the gate passes or the revision budget is spent. Raises a clear error when a scene ends with no assets and no generator. |

## Visual reasoning

Every scene carries a full reasoning block: primary visual objective,
supporting visuals, motion intent, historical authenticity demand,
expected realism, animation, diagram, map, and infographic opportunities,
macro versus wide coverage, required b-roll, and expected emotional
impact. All of it derives deterministically from the ScenePlan, the
CreativeBlueprint, and the ResearchReport visual opportunities.

## Asset search strategy

Every scene follows the same decision tree:

1. Search the cache.
2. Search the stock providers through the injectable search functions.
3. Merge the results.
4. Remove duplicates, exact and near.
5. Rank on the ten axes.
6. Validate the license.
7. Determine coverage.

When coverage is insufficient, the generation policy evaluates AI
generation and documents the justification. Generation only runs where
stock cannot satisfy the creative intent: historical reconstruction,
impossible camera angles, microscopic subjects, ancient civilizations,
conceptual diagrams, scientific visualization, fantasy visualization, or
unavailable footage.

## Media scoring

Each candidate receives ten scores, each 0..10. The overall is the
weighted blend: narration match 0.2, visual quality 0.15, authenticity
0.1, motion quality 0.1, emotional fit 0.1, technical quality 0.1,
license confidence 0.1, provider confidence 0.05, generation cost 0.1.
Generation cost scores high when the asset is cheap: cache hits are 10,
stock is 9, AI generation is 4.

## Visual diversity and continuity

The reuse registry tracks every selected asset key. Shot selection skips
assets used up to the channel limit and diversifies providers within a
scene. The review flags adjacent scenes sharing an asset, repeated camera
intent, overused assets, and style drift, and the revision loop swaps in
alternatives or re-collects with refined queries.

## AI generation policy

Generation is always a fallback. The decision is documented per scene,
including the refusals, so every AI asset carries its justification and
every scene without one records why not. The review judges necessity on
stock coverage alone: generating while stock already covers the scene is
a high-severity misuse.

## Visual plan

The VisualPlan is the single output of the asset collection stage. Per
scene it carries the selected assets, alternatives, fallbacks, ten-axis
scores, license metadata, generation decisions, camera intent, visual
style, motion notes, expected duration, transition, and graphic
opportunities, plus the reuse registry and the overall confidence. The
Timeline Builder consumes the VisualPlan and nothing else.

## Quality review and revision

The review scores ten metrics and collects issues with severity and scene
id. The overall is a weighted blend and a single high-severity issue
fails the plan regardless of the aggregate. Below threshold, the revision
touches ONLY the affected scenes: swaps come from the existing
alternatives and fallbacks, and coverage, narration, and quality gaps
request a re-collection with refined queries. The loop is bounded by
maxRevisions, matching the channel quality gate.

## Stage contract

The visual planning stage contract now aliases the rich VisualDirection:
`visualPlanningInputSchema` consumes the channel, the research report, the
script report, the CreativeBlueprint, and the ScenePlan. The asset
collection stage contract aliases the VisualPlan:
`assetSelectionOutputSchema = visualPlanSchema`, and its input carries the
same reports plus the VisualDirection. The timeline planning stage input
consumes the VisualPlan only: channel plus visual plan. Downstream
packages never choose media independently.

## Credential policy

The platform implements interfaces and mocks providers. Stock search and
AI generation are injectable functions, so no provider name is hardcoded.
Live providers register through the Phase 3 provider platform; until
credentials exist the asset selector runs against injected mocks and the
tests prove the pipeline end to end.

## Conventions

- All contracts live in `packages/shared/src/contracts/visual-platform.ts`.
- The Visual Director NEVER searches assets, generates images, edits
  video, or renders. Its only responsibility is visual strategy.
- The Asset Selector NEVER downloads, edits, or renders. It plans.
- Every asset carries a quality score. Every AI generation carries a
  documented justification.
- The VisualPlan is immutable after approval.
- The visual-planning and asset-collection stage contracts, queue names,
  and contract names stay in lockstep with the pipeline.
