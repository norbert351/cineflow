# CINEFLOW Script Intelligence Platform

Phase 5 delivers the script layer: the only script generation engine in the
product. The Script Agent is an AI Story Architect, not a text generator. It
transforms a validated ResearchReport into professional scripts for any niche.

## Pipeline

```
ResearchReport
  -> Story Planner        (packages/story)
  -> Narrative Planner    (packages/narrative)
  -> Hook Generator       (packages/hooks)
  -> Chapter Planner      (packages/chapters)
  -> Script Writer        (packages/script)
  -> Narrative Reviewer   (packages/review)
  -> Script Quality Evaluator
  -> Revision Loop
  -> Approved Script
```

## Packages

| Package | Responsibility |
|---|---|
| `packages/story` | Story beats: opening, hook, curiosity progression, emotional pacing, information flow, reveal timing, ending, call to action. |
| `packages/narrative` | Emotional curve (peaks at hook and reveal), section pacing, information flow ordering. |
| `packages/hooks` | 8 hook types (question, contradiction, mystery, unexpected fact, problem, narrative, statistics, curiosity), scored by curiosity, novelty, retention, audience fit. |
| `packages/chapters` | Logical chapters with goal, key facts, visual opportunities, narration goal, emotional objective, expected duration, transition. |
| `packages/style` | 11 configurable styles (documentary, educational, storytelling, finance, technology, entertainment, podcast, news, historical, curiosity, professional). Each is a StyleConfig object: tone, sentence length, vocabulary, humor, energy, rhythm, curiosity, music mood, openers, closer, words per minute. |
| `packages/personas` | Channel personas derived from config: voice, tone, sentence length, vocabulary, humor, energy, narrative rhythm, curiosity level. Channel overrides win over style defaults. |
| `packages/script` | The writer. Resolves style from channel tone, builds persona, plans story, generates hooks, plans chapters, writes narration from report facts only, then runs the review loop until the script passes the quality gate. |
| `packages/review` | Narrative reviewer: 10 quality metrics (clarity, flow, curiosity, pacing, fact consistency, audience suitability, repetition, transitions, hook strength, ending strength). Detects weak hooks, repeated wording, unsupported facts, awkward transitions, weak endings, slow pacing, poor emotional flow. Auto-triggers revision below threshold. |

## Strict rule: no independent research

The Script Agent's only knowledge source is the ResearchReport. Every
narration paragraph carries `sourceIds` that anchor back to report facts,
claims, or citations. The reviewer's fact-consistency check validates every
paragraph against the known claims and sources, so an unsupported statement
is caught in review, not silently shipped.

## Style engine

Styles are configuration, never hardcoded behavior. The registry ships 11
canonical styles; channels override via persona configuration. `resolveStyle`
maps free-form channel tone strings (for example "calm documentary", "fast
tech news") to canonical style ids using longest-match resolution.

## Revision loop

The writer evaluates the draft against the channel quality gate
(`passThreshold` and `maxRevisions` from channel config). If the score is
below threshold, `revise` applies targeted revisions (stronger hook, tighter
pacing, smoother transitions, closer alignment to report facts) and
re-evaluates, bounded by `maxRevisions`. The final report and review are
returned together.

## Output

The ScriptReport validates against `scriptReportSchema` in shared and
contains: title, alternative titles, selected hook (scored), estimated
duration, word count, reading time, narration chapters, chapter breakdown,
story beats, visual cues, citation references, transition notes, music
suggestions, emotional curve, SEO keywords, thumbnail ideas, and confidence.

## Conventions

- All contracts live in `packages/shared/src/contracts/script-platform.ts`.
- The Phase 2 script stage contract (`script.ts`) aliases
  `scriptOutputSchema` to the Phase 5 `scriptReportSchema`, so the workflow
  engine consumes the rich report as the single output shape.
- All packages are provider-independent, niche-independent, and fully typed.
- Tests are offline and deterministic: fixed fixtures, no external calls.
