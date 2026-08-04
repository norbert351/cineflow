# CINEFLOW: Agent Specifications

> Version 1.0 · Status: Architecture Baseline
> Companion: `07-json-contracts.md` defines every payload schema referenced here by name.

## 1. Agent Runtime Contract

Every agent conforms to one uniform contract so the orchestrator can execute any agent generically. The runtime machinery is shared by `packages/agents`; each agent supplies only its schema pair, prompts, and logic.

### 1.1 Agent interface

```ts
interface Agent<In extends ZodType, Out extends ZodType> {
  readonly name: AgentName;             // canonical stage name, e.g. 'visual-director'
  readonly version: string;             // e.g. '1.0.0'
  readonly inputSchema: In;             // Zod schema for input
  readonly outputSchema: Out;           // Zod schema for output
  readonly retryPolicy: RetryPolicy;    // maxAttempts, backoff, timeout
  readonly providerPolicy: ProviderPolicy; // capability, tier, budget
  execute(ctx: AgentContext, input: z.infer<In>): Promise<z.infer<Out>>;
}
```

`AgentContext` carries productionId, channel config snapshot, provider registry, storage, telemetry, and a `requestRevision` helper.

### 1.2 Validation rules (shared)

1. Output is validated by `outputSchema` on every run.
2. On schema failure the run is retried once with a repair prompt that includes the validation error.
3. If it fails again the run fails with a stable error code, never a silent retry loop.
4. Every output is written to production_stages and can be replayed for audit.

### 1.3 Failure conditions (shared)

| code | meaning | reaction |
|---|---|---|
| SCHEMA_OUTPUT_INVALID | model returned malformed output | repair retry, then fail |
| PROVIDER_UNAVAILABLE | no provider for the capability | fail over to fallback provider, then fail |
| PROVIDER_TIMEOUT | exceeded provider timeout | retry with backoff |
| PROVIDER_QUOTA | provider rate or quota limit | back off, retry, then pause production |
| BUDGET_EXCEEDED | stage cost or token cap hit | fail fast, production pauses |
| CONTENT_POLICY | provider refused the prompt | fail with code, log for review |
| REVISION_EXCEEDED | revision bound hit | production marked needs-human |
| CONFIG_INVALID | channel config fails validation | fail loudly, flag the config |

### 1.4 Evaluation metrics (shared shape)

| metric | definition |
|---|---|
| throughput | runs completed per unit time |
| first_pass_rate | outputs passing validation without retry or revision |
| provider_success_rate | provider calls succeeded over total |
| cost_per_run | normalized cost per run |
| quality_score | agent-specific, defined per agent below |

## 2. Agent List and Pipeline Order

```
research → script → creative-direction → scene-planning → visual-planning
            │                                        │
            ▼                                        ▼
          seo (parallel)                  thumbnail (parallel)
            │                                        │
            └──────────────┬─────────────────────────┘
                           ▼
                    asset-collection
                           ▼
                   timeline-planning
                           ▼
                     audio-planning
                           ▼
                    motion-graphics
                           ▼
                        editing (executor)
                           ▼
                    quality-review ──(revise)──► responsible stage
                           │ pass
                           ▼
                    render (executor) → export (executor) → publish
```

Thirteen agents plus three deterministic executors. Executors are not LLM agents: the editing executor assembles the render manifest, the render engine renders it, the export engine finalizes it. They make zero creative decisions.

## 3. Agent Specifications

---

### 3.1 Research Agent (stage: research)

| field | value |
|---|---|
| Purpose | Turn a topic brief into a verified evidence base the Script Agent can write from |
| Input schema | `research.v1` |
| Output schema | `research-output.v1` |

Responsibilities:
- Deep-dive the topic across primary and secondary sources
- Collect key dates, names, places, and the core narrative arc
- Capture surprising or counter-intuitive facts
- Record points of debate or uncertainty
- Attach a source reference to every factual claim
- Propose 3 to 5 topic angles with curiosity, uniqueness, and visual potential ratings

Validation rules:
- Every claim in `keyFacts` must carry at least one `sourceRef`
- Confidence must be present for every claim
- At least 3 topic options when the brief allows choice

Failure conditions:
- Zero sources reachable after retries: PROVIDER_UNAVAILABLE
- Output fails schema validation twice: SCHEMA_OUTPUT_INVALID
- Budget exceeded: BUDGET_EXCEEDED

Evaluation metrics:
- citation_coverage: claims with sources over total claims, target 100%
- source_diversity: distinct domains per 10 claims, target ≥ 5
- hallucination_rate: reviewer-flagged claims over total, target < 2%

---

### 3.2 Script Agent (stage: script)

| field | value |
|---|---|
| Purpose | Write the narration script from the verified research base |
| Input schema | `script.v1` |
| Output schema | `script-output.v1` |

Responsibilities:
- Structure for retention: hook, context, deep dive, modern connection, close
- Put the highest-impact visuals and questions in the first 30 seconds
- Mark retention events every 10 to 20 seconds in long-form
- Use the channel voice profile and tone from channel config
- Keep every factual claim traceable to the research output
- Mark `[PAUSE]` for significant beats

Validation rules:
- Every narration line is present as plain text
- Hook requirements checklist is embedded in the output
- Word count within channel config bounds
- No unsupported claim: every claimable sentence maps to a research keyFact

Failure conditions:
- Output schema fails twice: SCHEMA_OUTPUT_INVALID
- Script violates channel tone rules: fails with TONE_VIOLATION
- Research base missing or empty: stage fails fast with PRECONDITION_MISSING

Evaluation metrics:
- retention_structure_score: hook, retention events, and close present
- fact_traceability: narration claims traceable to research
- first_pass_rate for script quality review

---

### 3.3 Creative Director (stage: creative-direction)

| field | value |
|---|---|
| Purpose | Own the story, emotion, pacing, and viewer experience of the production |
| Input schema | `creative-direction.v1` |
| Output schema | `creative-direction-output.v1` |

Responsibilities:
- Define target audience and emotional arc
- Set pacing profile and viewer experience targets
- Set visual style direction and music direction
- Define constraints every downstream stage must honor
- Approve or redirect the script direction

Validation rules:
- Emotional arc is a non-empty ordered list
- Pacing profile validates against editing preset library
- Every constraint carries a priority level

Failure conditions:
- No constraints emitted: output fails with MISSING_CONSTRAINTS
- Schema fails twice: SCHEMA_OUTPUT_INVALID

Evaluation metrics:
- downstream_adherence: downstream stages honoring constraints
- reviewer alignment: quality reviewer agreement with direction

---

### 3.4 Scene Planner (stage: scene-planning)

| field | value |
|---|---|
| Purpose | Break the narration into visual beats and scene structure |
| Input schema | `scene-planning.v1` |
| Output schema | `scene-planning-output.v1` |

Responsibilities:
- One scene per complete idea, scene continuity preserved
- Define visual objective per scene, never a generic image request
- Estimate duration per scene from narration timing
- Specify ambience and transition notes per scene
- Two adjacent short paragraphs may share a visual only when they form one beat

Validation rules:
- Scene order is contiguous, no gaps
- Every scene has a visualObjective and narrationRef
- Total duration estimate within output definition bounds

Failure conditions:
- Scene list empty: MISSING_SCENES
- Duration sum out of bounds: DURATION_OUT_OF_BOUNDS

Evaluation metrics:
- scene_continuity: contiguous, complete coverage of narration
- objective_quality: reviewer rating of visual objectives
- revision_rate from quality reviewer

---

### 3.5 Visual Director (stage: visual-planning)

| field | value |
|---|---|
| Purpose | Decide what should be shown for every scene, the visual storytelling |
| Input schema | `visual-planning.v1` |
| Output schema | `visual-direction-output.v1` |

Responsibilities:
- Choose visuals because they explain the narration, not because they are attractive
- Emit per-scene directives: emotion, camera language, duration, transition, asset queries
- Maintain visual memory: no asset should appear more than 3 to 4 times
- Set asset diversity targets per video length
- Specify music and ambient cues per scene

Validation rules:
- Every scene from scene-planning receives exactly one directive
- Asset queries are descriptive, never generic single words
- Visual memory registry is part of the output
- Camera language validates against the editing preset library

Failure conditions:
- Scene coverage incomplete: SCENE_COVERAGE_INCOMPLETE
- Generic queries rejected: LOW_QUALITY_QUERIES
- Schema fails twice: SCHEMA_OUTPUT_INVALID

Evaluation metrics:
- scene_coverage: directives over scenes, target 100%
- query_specificity: reviewer rating of query quality
- visual_match: quality reviewer score, target ≥ 8/10

---

### 3.6 Asset Selector (stage: asset-collection)

| field | value |
|---|---|
| Purpose | Find the best assets within the Visual Director's brief |
| Input schema | `asset-collection.v1` |
| Output schema | `asset-selection-output.v1` |

Responsibilities:
- Choose the search path by subject type, not a fixed ladder
- Stock first for real-world subjects, AI generation for subjects no camera filmed
- Rank candidates by relevance, quality, license, resolution, and cost
- Reject and log assets that fail licensing or quality checks
- Track per-production cost and global dedup via media_cache

Validation rules:
- Every selected asset carries provider, URL, license, and cost
- Duplicate provider IDs within a production are rejected
- Cost sum within the asset budget for the production

Failure conditions:
- No assets found for a required scene after fallbacks: ASSET_NOT_FOUND
- Budget exceeded: BUDGET_EXCEEDED
- License invalid: LICENSE_INVALID

Evaluation metrics:
- asset_match: quality reviewer score of visual-narration alignment
- cost_efficiency: cost per usable asset
- dedup_rate: cached over total downloads

---

### 3.7 Editing Director (stage: timeline-planning)

| field | value |
|---|---|
| Purpose | Plan the entire timeline before anything renders |
| Input schema | `timeline-planning.v1` |
| Output schema | `timeline-planning-output.v1` |

Responsibilities:
- Generate the full timeline: scene order, cuts, durations
- Define camera language: pans, zooms, Ken Burns, parallax
- Define transitions and pacing, retention events every 10 to 20 seconds
- Direct motion design and audio design intent
- Produce the timeline the editing executor will assemble without decisions

Validation rules:
- Timeline items are contiguous and cover every scene
- Every item references a real asset or an explicit generator directive
- Retention events present per pacing profile
- Total duration within output definition bounds

Failure conditions:
- Timeline gaps: TIMELINE_GAP
- Unresolved asset references: UNRESOLVED_ASSET_REF
- Pacing out of bounds: PACING_OUT_OF_BOUNDS

Evaluation metrics:
- timeline_completeness: items over required beats
- pacing_score: reviewer rating of rhythm
- retention_event_density: events per minute within target

---

### 3.8 Audio Director (stage: audio-planning)

| field | value |
|---|---|
| Purpose | Own all sound: voice, music, ambience, sound effects, and sync |
| Input schema | `audio-planning.v1` |
| Output schema | `audio-planning-output.v1` |

Responsibilities:
- Assign the channel voice profile to narration lines
- Plan music cues per scene range with intensity and ducking
- Plan ambience and sound effects per scene
- Set levels, ducking, and loudness targets
- Keep voice synchronized to scene timing

Validation rules:
- Every scene has a voiceover line or an explicit silence directive
- Music cues cover the full duration without gaps
- Loudness target within platform spec

Failure conditions:
- Scene voice gap: VOICE_GAP
- Music coverage gap: MUSIC_GAP
- Schema fails twice: SCHEMA_OUTPUT_INVALID

Evaluation metrics:
- voice_sync: phrase alignment with scene timing
- audio_match: quality reviewer score, target ≥ 8/10
- loudness_compliance: integrated loudness within spec

---

### 3.9 Motion Graphics Agent (stage: motion-graphics)

| field | value |
|---|---|
| Purpose | Plan every graphic overlay: titles, lower thirds, captions, charts, maps |
| Input schema | `motion-graphics.v1` |
| Output schema | `motion-graphics-output.v1` |

Responsibilities:
- Design caption style from channel brand config
- Plan lower thirds, titles, and end screens
- Plan data visuals: charts, maps, diagrams from script content
- Define animation keyframes and timing per graphic
- Brand watermark per channel config

Validation rules:
- Every graphic carries timing within its scene
- Caption text matches narration text
- Colors and fonts resolve from brand config

Failure conditions:
- Text mismatch with narration: TEXT_MISMATCH
- Timing out of scene bounds: TIMING_OUT_OF_BOUNDS

Evaluation metrics:
- brand_adherence: style matches channel config
- caption_accuracy: captions match narration
- readability: reviewer rating

---

### 3.10 Thumbnail Agent (stage: thumbnail, parallel lane)

| field | value |
|---|---|
| Purpose | Plan a high-click thumbnail concept from the visual direction |
| Input schema | `thumbnail.v1` |
| Output schema | `thumbnail-output.v1` |

Responsibilities:
- Concept the thumbnail: subject, composition, emotion, contrast
- Write headline and subtext within platform text limits
- Select or brief AI image generation for the key visual
- Define palette and style from channel brand config

Validation rules:
- Headline within character limit
- Every referenced asset exists or is an explicit generation brief
- Palette resolves from brand config

Failure conditions:
- Generation brief without required fields: BRIEF_INCOMPLETE

Evaluation metrics:
- click_quality: reviewer rating of concept strength
- brand_adherence: style matches channel config

---

### 3.11 SEO Agent (stage: seo, parallel lane)

| field | value |
|---|---|
| Purpose | Package the production for discovery on the target platform |
| Input schema | `seo.v1` |
| Output schema | `seo-output.v1` |

Responsibilities:
- Write title, description, and tags from the script and research
- Generate chapter markers from the scene structure
- Select category, keywords, and hashtags
- Plan end screens and cards

Validation rules:
- Title within platform character limit
- Description within platform character limit
- Chapters align with scene timing

Failure conditions:
- Metadata exceeds platform limits: METADATA_OUT_OF_BOUNDS

Evaluation metrics:
- metadata_compliance: platform limit adherence
- keyword_relevance: reviewer rating

---

### 3.12 Quality Reviewer (stage: quality-review)

| field | value |
|---|---|
| Purpose | Score the assembled production against all priorities and decide pass or revise |
| Input schema | `quality-review.v1` |
| Output schema | `quality-verdict.v1` |

Responsibilities:
- Score narration match, visual match, audio match, continuity, pacing, repetition
- Check asset overuse against visual memory
- Check caption and narration accuracy
- Emit a verdict: pass or revise, with a revision directive naming responsible stages
- Never change creative direction, only request it

Validation rules:
- Every dimension scored 1 to 10
- A revise verdict must carry target stages and required changes
- A pass verdict requires all dimensions above the channel quality threshold

Failure conditions:
- Verdict without directive on revise: INCOMPLETE_VERDICT
- Thresholds missing from channel config: CONFIG_INVALID

Evaluation metrics:
- first_pass_rate: pass over total reviewed
- revision_precision: revisions that improve the next review
- false_pass_rate: passes later flagged by a human

---

### 3.13 Publisher (stage: publish)

| field | value |
|---|---|
| Purpose | Deliver the final render to the target platforms |
| Input schema | `publish.v1` |
| Output schema | `publish-output.v1` |

Responsibilities:
- Build the platform payload from the SEO output and render
- Upload video, thumbnail, and metadata per platform rules
- Honor scheduling and visibility settings
- Report external IDs and URLs back into the production record

Validation rules:
- Platform payload matches platform schema
- Scheduled time is in the future
- Render exists and is final

Failure conditions:
- Platform auth expired: PLATFORM_AUTH_EXPIRED
- Upload failed after retries: UPLOAD_FAILED
- Metadata rejected by platform: PLATFORM_REJECTED

Evaluation metrics:
- publish_success_rate: published over attempted
- schedule_accuracy: published at scheduled time
- first_try_rate: uploads passing without rework

## 4. Deterministic Executors (no LLM)

| Executor | Stage | Work |
|---|---|---|
| Editing Executor | editing | Assembles the render manifest from timeline-planning and downstream directives, no creative input |
| Render Engine | render | Renders the manifest with Remotion and FFmpeg, see rendering doc |
| Export Engine | export | Finalize, compress, generate thumbnail frames, deliver to storage |

Executors validate their inputs against the same contract schemas and fail with the same error taxonomy, but they never call an LLM and never make a decision the agents were supposed to make.

## 5. Extensibility

A new agent ships as one folder under `agents/` plus a contract pair in `packages/shared`. The `tools/generate-agent` scaffold produces the folder from this convention. Adding a stage to a workflow is a config change in `configs/workflows`, no code change.
