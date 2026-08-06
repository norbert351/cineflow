# CINEFLOW Research Intelligence Platform

Phase 4 delivers the research layer: the single source of truth every
downstream agent consumes. No script agent performs independent research.
Each future agent reads the structured research package produced here.

## Pipeline

```
Topic
  -> Research Planner          (packages/topics)
  -> Research Tasks            (8 passes)
  -> Search Providers          (packages/search, provider-agnostic)
  -> Document Collection
  -> Content Extraction        (packages/citations)
  -> Knowledge Graph           (packages/knowledge)
  -> Fact Verification         (packages/fact-check)
  -> Citation Builder          (packages/citations)
  -> Ranking                   (packages/ranking)
  -> Research Report           (packages/research)
```

## Packages

| Package | Responsibility |
|---|---|
| `packages/topics` | TopicSpec -> ResearchPlan. Depth, strategy, required sources, fact sensitivity, 8 pass queries. |
| `packages/search` | Provider abstraction. Any registered web-research provider becomes searchable; multi-pass collection with URL dedupe. |
| `packages/citations` | Content extraction: WebSource -> ExtractedSource (title, author, date, sections, images, references, confidence). Citations stay traceable to source, section, paragraph, evidence, extraction date. |
| `packages/knowledge` | Entities (people, places, organizations, events, animals, concepts, technologies), typed relationships, topic timeline. Reused across future videos. |
| `packages/fact-check` | Every claim gets evidence, supporting sources, confidence. Conflicts are recorded, never silently resolved. |
| `packages/ranking` | Source rank: authority, freshness, completeness, originality, relevance, citation quality, trustworthiness. Quality metrics: coverage, accuracy, novelty, diversity, fact confidence, visual richness, narrative potential, SEO. |
| `packages/research` | Orchestration. Runs the pipeline, caches results by topic (24h), assembles the ResearchReport. |

## Research Planner

Inputs: topic, channel config, target audience, video type, length, language.
Outputs: depth (overview/standard/deep), strategy, required source count,
fact sensitivity, and the 8 multi-pass research tasks:

1. General understanding
2. Historical context
3. Technical details
4. Contradictions
5. Interesting facts
6. Viewer curiosity
7. Visual opportunities
8. Missing information

Every pass has purpose-built queries, so the same topic searched 8 ways
yields divergent, richer sources than a single search.

## Search layer

`packages/search` wraps the Phase 3 web-research capability. The research
system never depends on one engine: any provider registered with the
`web-research` capability (firecrawl and searxng today) is wrapped in a
`ProviderSearchAdapter`. A failed provider never fails a pass.

## Content extraction

Every source normalizes to `ExtractedSource` with title, author,
publication date, content, sections, images, references, metadata,
language, and confidence. The raw provider shape never escapes.

## Knowledge graph

Entities are extracted deterministically (dictionary + repetition
heuristics) and linked with typed relationships (born_in, founded,
discovered, located_in, occurred_during, influenced, part_of,
related_to). The timeline derives from dated mentions. An LLM extractor
can replace the heuristics later without changing the graph contract.

## Fact checking

Claims are verified against citations using significant-word overlap.
Each verdict carries supporting and contradicting evidence and a
confidence score. When sources disagree the status is `contradicted`,
both sides are kept, and the report surfaces the disagreement as a hook.

## Ranking and quality

Sources rank by seven weighted signals. The research-level quality
profile reports eight metrics (coverage, accuracy, novelty, source
diversity, fact confidence, visual richness, narrative potential, SEO
potential), all 0..1 and part of the report contract.

## Report

The ResearchReport validates against `researchReportSchema` in shared and
contains: executive summary, knowledge graph, timeline, important facts,
interesting facts, viewer hooks, visual opportunities, suggested
chapters, suggested story arc, questions raised, knowledge gaps,
citations, verdicts, quality metrics, and an overall confidence score.
Visual opportunities (reconstructions, maps, animations, satellite,
diagrams) flow to the Visual Director in later phases.

## Conventions

- All contracts live in `packages/shared/src/contracts/research-platform.ts`.
- All packages are provider-independent and fully typed.
- Tests are offline: search providers are mocked, no external calls.
- Research results cache in the `research` cache namespace for 24 hours.
