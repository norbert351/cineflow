# CINEFLOW: JSON Contracts

> Version 1.0 · Status: Architecture Baseline
> Single source of truth: `packages/shared/src/contracts` (Zod). This document is the human-readable mirror.

## 1. Envelope

Every payload exchanged between agents, the orchestrator, and the API is wrapped in the same envelope. The payload itself is always one of the typed contracts below.

```json
{
  "schemaVersion": "1.0.0",
  "contract": "visual-direction-output.v1",
  "runId": "run_01J8K2MZQ9",
  "productionId": "prod_01J8K2MN01",
  "stage": "visual-planning",
  "agent": "visual-director",
  "revision": 0,
  "createdAt": "2026-08-04T09:00:00.000Z"
}
```

| field | rule |
|---|---|
| schemaVersion | semver of the envelope, not the contract |
| contract | contract name with major version, e.g. visual-direction-output.v1 |
| runId | unique per agent run, idempotency key |
| revision | current revision round of the production |

## 2. ChannelConfig

The only variable between niches. Captured as `config_snapshot` on every production.

```json
{
  "schemaVersion": "1.0.0",
  "brand": {
    "name": "Deep Currents",
    "colors": ["#0b1026", "#1e3a8a", "#60a5fa"],
    "fonts": { "heading": "Archivo Black", "body": "Inter" },
    "watermark": { "enabled": true, "assetRef": "logo_deep_currents.png", "position": "bottom-right" }
  },
  "voice": {
    "provider": "google-tts",
    "voice": "en-US-News-N",
    "speed": 1.0,
    "pitch": 0
  },
  "tone": { "style": "calm documentary", "pacing": "measured", "language": "en" },
  "pacing": { "retentionEventEverySec": 15, "maxStaticVisualSec": 8 },
  "visual": {
    "kenBurns": { "enabled": true, "intensity": 0.002 },
    "diversity": { "minUniqueAssets": 30, "maxUsesPerAsset": 3 }
  },
  "music": { "provider": "pixabay-music", "defaultMood": "low suspense", "duckingDb": 6 },
  "captions": { "enabled": true, "style": "bottom-center", "maxCharsPerLine": 42 },
  "thumbnail": { "palette": "channel", "textStyle": "bold headline" },
  "qualityGate": { "passThreshold": 8, "maxRevisions": 3 },
  "platform": { "targets": ["youtube"] },
  "publishing": {
    "approval": "AUTO_PUBLISH",
    "defaultVisibility": "unlisted",
    "madeForKids": false,
    "license": "standard",
    "allowScheduling": true,
    "maxRetries": 2
  }
}
```

The `publishing` section is Phase 13 and optional: when absent it defaults to
AUTO_PUBLISH with unlisted visibility, so older channel configs stay valid.

## 3. Research Output (research-output.v1)

```json
{
  "schemaVersion": "1.0.0",
  "summary": "Bioluminescence evolved independently at least 27 times in marine lineages",
  "narrativeArc": ["light in darkness", "first organisms", "arms race", "human science"],
  "keyFacts": [
    {
      "claim": "Bioluminescence evolved independently at least 27 times in marine organisms",
      "confidence": "high",
      "sourceRefs": [
        { "source": "UC San Diego Scripps study", "url": "https://example.org/study", "accessedAt": "2026-08-03", "type": "peer-reviewed" }
      ]
    },
    {
      "claim": "Most deep sea species generate their own light",
      "confidence": "medium",
      "sourceRefs": [
        { "source": "NOAA Ocean Explorer", "url": "https://example.org/noaa", "accessedAt": "2026-08-03", "type": "government" }
      ]
    }
  ],
  "controversies": [
    { "topic": "exact count of independent evolutions", "positions": ["27", "40+"], "note": "varies by dating method" }
  ],
  "topicOptions": [
    { "title": "The Arms Race in the Dark Ocean", "hook": "Light is a weapon down here", "curiosity": 9, "uniqueness": 8, "visualPotential": 9, "rationale": "strong visuals, clear conflict" }
  ]
}
```

Validation: every keyFact carries a sourceRef and confidence. Options carry all three scores.

## 4. Script Output (script-output.v1)

```json
{
  "schemaVersion": "1.0.0",
  "title": "How the Deep Sea Evolved Its Own Darkness",
  "wordCount": 1480,
  "hook": {
    "question": "What lives in a place where the sun never reaches?",
    "promise": "By the end you will understand the light they make for themselves"
  },
  "sections": [
    {
      "id": "s1",
      "purpose": "hook",
      "narration": "Beneath two thousand meters, sunlight dies. [PAUSE] And yet, something down there is glowing.",
      "claimRefs": ["fact_01"],
      "retentionEvents": ["visual reveal", "open question"],
      "estimatedDurationSec": 28
    },
    {
      "id": "s2",
      "purpose": "context",
      "narration": "Bioluminescence is a chemical fire that animals light inside their own bodies.",
      "claimRefs": ["fact_02"],
      "estimatedDurationSec": 40
    }
  ]
}
```

Validation: hook fields present, sections contiguous, claimRefs resolve to research keyFacts.

## 5. Creative Direction Output (creative-direction-output.v1)

```json
{
  "schemaVersion": "1.0.0",
  "targetAudience": { "age": "25-44", "interest": "science, nature documentaries" },
  "emotionalArc": ["curiosity", "wonder", "tension", "resolution"],
  "pacingProfile": "documentary-measured",
  "visualStyle": "cinematic, low-light, deep blues",
  "musicDirection": "low suspense, swelling at reveals",
  "referencePoints": ["Blue Planet II deep sea sequences"],
  "constraints": [
    { "priority": "P1", "rule": "no factual claim without a source" },
    { "priority": "P2", "rule": "hook must open with an unanswered question" },
    { "priority": "P3", "rule": "prefer real footage for real animals" }
  ]
}
```

## 6. Scene Planning Output (scene-planning-output.v1)

The scene planning output is the complete ScenePlan, validated by
`scenePlanSchema`: scenes, storyboard, continuity report, timing points,
total duration, and scene confidence.

```json
{
  "schemaVersion": "1.0.0",
  "scriptId": "deep-ocean-trenches",
  "scenes": [
    {
      "id": "scene-1",
      "narrationRef": "chapter-1:para-0",
      "startTimeSec": 0,
      "endTimeSec": 12,
      "estimatedDurationSec": 12,
      "narrativePurpose": "establish the subject and the stakes",
      "viewerObjective": "form a mental picture of the subject",
      "emotion": "curiosity",
      "energy": 0.6,
      "revealStage": "setup",
      "visualGoal": "show the trench in context",
      "primarySubject": "the trench",
      "secondarySubject": "",
      "action": "slow pan over the subject",
      "location": "the deep ocean",
      "historicalPeriod": "",
      "timeOfDay": "unknown",
      "requiredVisualType": "stock-video",
      "visualComplexity": 0.5,
      "expectedMotion": "smooth pan",
      "cameraLanguage": "wide-shot",
      "transitionStyle": "hard-cut",
      "soundPriority": "medium",
      "musicIntensity": 0.5,
      "silenceOpportunity": false,
      "graphicOpportunity": true,
      "expectedVisualDensity": 0.5,
      "sceneConfidence": 0.8,
      "composition": {
        "subjectPlacement": "center",
        "negativeSpace": 0.6,
        "focusDirection": "screen-right",
        "depth": 0.8,
        "foreground": "framing arch",
        "background": "the deep ocean",
        "visualHierarchy": "environment leads, subject anchored center"
      }
    }
  ],
  "storyboard": [
    {
      "sceneId": "scene-1",
      "purpose": "establish the subject and the stakes",
      "visualDescription": "show the trench in context",
      "cameraDirection": "wide shot, smooth pan",
      "motionIntent": "slow pan over the subject",
      "transition": "hard-cut",
      "timing": "12s steady",
      "expectedAssets": ["stock video of the trench"],
      "graphicPlaceholders": ["location label"],
      "audioNotes": "balanced, music at 50%"
    }
  ],
  "continuity": { "violations": [], "passed": true },
  "timing": [{ "sceneId": "scene-1", "durationSec": 12, "attentionCurve": "hold" }],
  "totalDurationSec": 12,
  "sceneConfidence": 0.8
}
```

## 7. Visual Direction Output (visual-direction-output.v1)

One directive per scene. This is the contract shape the user example demonstrates:

```json
{
  "schemaVersion": "1.0.0",
  "directives": [
    {
      "sceneId": "scene_07",
      "emotion": "mystery",
      "camera": "slow push",
      "duration": 4.8,
      "transition": "cross dissolve",
      "assetQueries": ["deep ocean whale underwater", "dark ocean bubbles"],
      "music": "low suspense",
      "ambient": ["underwater ambience"]
    },
    {
      "sceneId": "scene_01",
      "emotion": "awe",
      "camera": "slow tilt down",
      "duration": 5.2,
      "transition": "fade from black",
      "assetQueries": ["ocean surface sun rays from above", "deep blue gradient"],
      "music": "minimal drone",
      "ambient": ["wind over water"]
    }
  ],
  "visualMemory": {
    "assetUses": { "pexels:12345": 1, "pexels:9876": 2 },
    "maxUsesPerAsset": 3
  }
}
```

Validation: one directive per scene, descriptive queries, visualMemory carried forward.

## 8. Asset Selection Output (asset-selection-output.v1)

```json
{
  "schemaVersion": "1.0.0",
  "selections": [
    {
      "sceneId": "scene_07",
      "kind": "stock_video",
      "provider": "pexels",
      "assetId": "9876",
      "url": "https://videos.pexels.com/9876.mp4",
      "thumbnailUrl": "https://images.pexels.com/9876.jpg",
      "width": 1920,
      "height": 1080,
      "durationMs": 12000,
      "license": "free",
      "costUsd": 0,
      "score": 9.2,
      "query": "deep ocean whale underwater",
      "rationale": "matches mystery emotion, slow motion, dark grade"
    }
  ],
  "rejected": [
    { "query": "ocean", "reason": "generic, low relevance" }
  ],
  "costEstimateUsd": 0.18
}
```

Validation: every selection has provider, url, license, cost. Cost within budget.

## 9. Audio Planning Output (audio-planning-output.v1)

```json
{
  "schemaVersion": "1.0.0",
  "voiceover": {
    "provider": "google-tts",
    "voice": "en-US-News-N",
    "lines": [
      { "sceneId": "scene_01", "text": "Beneath two thousand meters, sunlight dies.", "ttsConfig": { "speed": 1.0 } }
    ]
  },
  "music": [
    { "sceneRange": ["scene_01", "scene_07"], "cue": "low suspense drone", "intensity": "rising", "trackRef": "pixabay-music:8821", "duckingDb": 6 }
  ],
  "sfx": [
    { "sceneId": "scene_07", "cue": "underwater ambience", "assetRef": "zapsplat:441" }
  ],
  "levels": { "voicePeakDb": -3, "musicPeakDb": -12, "integratedLoudnessLufs": -14 }
}
```

Validation: every scene has a voice line or explicit silence, music covers full duration.

## 10. Timeline Planning Output (timeline-planning-output.v1)

```json
{
  "schemaVersion": "1.0.0",
  "fps": 30,
  "resolution": { "width": 1920, "height": 1080 },
  "items": [
    {
      "id": "tl_01",
      "sceneId": "scene_01",
      "kind": "video",
      "layer": 0,
      "startMs": 0,
      "durationMs": 5200,
      "assetId": "asset_01",
      "motion": { "type": "tilt", "from": "top", "to": "bottom", "ease": "easeInOut" },
      "transitionIn": { "type": "fade", "durationMs": 600, "from": "black" },
      "transitionOut": { "type": "cut" },
      "camera": "slow tilt down"
    },
    {
      "id": "tl_02",
      "sceneId": "scene_07",
      "kind": "video",
      "layer": 0,
      "startMs": 15000,
      "durationMs": 4800,
      "assetId": "asset_02",
      "motion": { "type": "push", "target": "center", "zoom": 1.08, "ease": "easeOut" },
      "transitionIn": { "type": "cross-dissolve", "durationMs": 700 },
      "camera": "slow push"
    }
  ],
  "retentionEvents": [ { "atMs": 15000, "type": "visual reveal" } ],
  "durationSec": 605
}
```

Validation: items contiguous with no gaps, assetIds resolve, duration within bounds.

## 11. Motion Graphics Output (motion-graphics-output.v1)

```json
{
  "schemaVersion": "1.0.0",
  "captions": { "enabled": true, "style": "bottom-center", "font": "Inter", "maxCharsPerLine": 42 },
  "graphics": [
    {
      "id": "gfx_01",
      "sceneId": "scene_01",
      "kind": "title",
      "startMs": 800,
      "durationMs": 3200,
      "config": { "text": "The Deep Sea", "font": "Archivo Black", "color": "#60a5fa", "position": "center", "animation": "fade-up" }
    },
    {
      "id": "gfx_02",
      "sceneId": "scene_07",
      "kind": "lower-third",
      "startMs": 16000,
      "durationMs": 4000,
      "config": { "text": "Sperm whale, 2,000 m", "font": "Inter", "color": "#ffffff", "position": "bottom-left" }
    }
  ],
  "watermark": { "assetRef": "logo_deep_currents.png", "position": "bottom-right", "opacity": 0.6 }
}
```

Validation: graphic timing inside scene bounds, caption text matches narration.

## 12. Thumbnail Output (thumbnail-output.v1)

```json
{
  "schemaVersion": "1.0.0",
  "concept": "Glowing jellyfish on pure black, headline below",
  "headline": "The Light They Make",
  "subtext": "Deep sea bioluminescence",
  "composition": "subject center-right, headline bottom-left",
  "palette": ["#0b1026", "#60a5fa", "#ffffff"],
  "assetRefs": ["asset_03"],
  "aiImageBrief": "Bioluminescent jellyfish, deep blue glow, black background, cinematic, high contrast",
  "titleText": "THE LIGHT THEY MAKE",
  "style": "channel"
}
```

Validation: headline within platform limit, asset or generation brief present.

## 13. SEO Output (seo-output.v1)

```json
{
  "schemaVersion": "1.0.0",
  "title": "How the Deep Sea Evolved Its Own Darkness",
  "description": "Bioluminescence evolved in the deep ocean at least 27 separate times. Here is the chemistry, the arms race, and the animals that light up the abyss.",
  "tags": ["deep sea", "bioluminescence", "ocean documentary", "marine biology"],
  "chapters": [
    { "title": "The Descent", "startSec": 0 },
    { "title": "Chemical Fire", "startSec": 95 }
  ],
  "category": "Science & Technology",
  "keywords": ["deep sea creatures", "how bioluminescence works"],
  "hashtags": ["#deepsea", "#ocean"],
  "endScreen": { "type": "subscribe", "videoRef": "next_production" }
}
```

## 14. Quality Verdict (quality-verdict.v1)

```json
{
  "schemaVersion": "1.0.0",
  "verdict": "revise",
  "scores": {
    "narrationMatch": 9,
    "visualMatch": 6,
    "audioMatch": 8,
    "continuity": 9,
    "pacing": 7,
    "retentionRisk": 6,
    "repetition": 8
  },
  "issues": [
    { "severity": "high", "dimension": "visualMatch", "message": "scene_07 asset reused 4 times", "stageRef": "visual-planning" }
  ],
  "revisionDirective": {
    "targetStages": ["visual-planning", "asset-collection"],
    "reason": "asset overuse breaks visual diversity targets",
    "requiredChanges": ["find 2 new assets for scene_07", "recheck visual memory"]
  }
}
```

Validation: revise verdict carries targetStages and requiredChanges, pass requires all scores at or above channel threshold.

## 15. Publish Output (publish-output.v1)

```json
{
  "schemaVersion": "1.0.0",
  "platform": "youtube",
  "videoRef": "render_01J8L3",
  "title": "How the Deep Sea Evolved Its Own Darkness",
  "description": "Full metadata from seo-output",
  "tags": ["deep sea", "bioluminescence"],
  "thumbnailRef": "asset_thumb_01",
  "visibility": "public",
  "scheduleFor": "2026-08-05T14:00:00.000Z",
  "playlistIds": ["PL_deep_ocean"],
  "publishResult": { "externalId": "dQw4w9WgXcQ", "externalUrl": "https://youtu.be/dQw4w9WgXcQ", "status": "published" }
}
```

## 16. Render Manifest (render-manifest.v1)

Legacy Phase 6 contract, retained for backward compatibility and aliased as
`legacyRenderManifestSchema`. Superseded by the render-output.v1 RenderPlan
input / RenderManifest output flow described in section 18 and
`docs/19-rendering-engine.md`.

```json
{
  "schemaVersion": "1.0.0",
  "template": "documentary-16x9.v1",
  "output": { "width": 1920, "height": 1080, "fps": 30, "codec": "h264", "crf": 20, "audioCodec": "aac", "audioBitrateKbps": 192 },
  "scenes": [ { "id": "scene_01", "durationMs": 5200, "transitionIn": "fade", "transitionOut": "cut" } ],
  "timeline": [ "items from timeline-planning-output" ],
  "assets": [ { "id": "asset_01", "kind": "video", "objectKey": "prod_01J8K2MN01/asset_01.mp4", "durationMs": 12000 } ],
  "audioTracks": [
    { "kind": "voiceover", "assetRef": "vo_01", "startMs": 0, "volume": 1.0 },
    { "kind": "music", "assetRef": "music_01", "startMs": 0, "volume": 0.6, "duck": { "trigger": "voiceover", "reductionDb": 6 } }
  ],
  "captions": [ { "startMs": 0, "endMs": 2800, "text": "Beneath two thousand meters, sunlight dies." } ],
  "graphics": [ "graphics from motion-graphics-output" ],
  "branding": { "watermark": "logo_deep_currents.png", "position": "bottom-right" }
}
```

## 17. Edit Planning Output (edit-planning-output.v1)

The approved EditPlan. The deterministic renderer input: it carries every
decision a renderer needs and nothing that requires interpretation.

```json
{
  "schemaVersion": "1.0.0",
  "editPlanId": "edit-timeline-prod-1-v1",
  "timelineId": "timeline-prod-1",
  "scriptId": "script-1",
  "editVersion": 1,
  "sourceRefs": { "scenePlan": "1.0.0", "visualPlan": "1.0.0", "timelinePlan": "1.0.0" },
  "decisions": [
    { "decisionId": "dec-motion-sc1", "type": "motion", "regionId": "region-sc1", "sceneId": "sc1", "reason": "image hold needs subtle life", "source": "motion-director", "priority": 0.5, "confidence": 0.8, "expectedEffect": "subtle movement", "dependencies": [], "params": {} }
  ],
  "rhythmMap": { "metrics": { "averageShotDurationMs": 10000, "shotDurationVarianceMs": 0, "cutFrequencyPerMin": 3.75, "sceneCount": 3, "sceneDensityPerMin": 5.6, "narrationDensityWpm": 34, "informationDensity": 0.2, "visualChangeFrequencyPerMin": 3.75, "emotionalIntensity": 0.5 }, "issues": [] },
  "transitionMap": { "entries": [] },
  "motionMap": { "entries": [] },
  "attentionMap": { "risks": [], "predictedRetention": 0.9 },
  "audioInteractionMap": { "entries": [] },
  "revisionHistory": { "entries": [] },
  "qualityScore": 0.9,
  "confidence": 0.9,
  "approvalStatus": "approved",
  "review": { "schemaVersion": "1.0.0", "editVersion": 1, "scores": { "narrationAlignment": 1 }, "overall": 1, "issues": [], "passed": true, "revision": 0 }
}
```

## 18. Render Output (render-output.v1)

The validated RenderManifest produced by every render. Contains the artifact
metadata (path, size, duration, resolution, fps, codec, audio info), the
provider and renderer versions, render duration, validation results
(per-check outcomes, SHA-256 checksum, black/corrupted frame counts), and
the reproducibility block (editPlanHash, renderPlanHash, asset hashes,
configuration hash, timestamp).

```json
{
  "schemaVersion": "1.0.0",
  "renderPlanId": "render-plan-1",
  "editPlanId": "edit-timeline-1-v1",
  "artifact": {
    "path": "/renders/final.mp4",
    "sizeBytes": 1048576,
    "durationMs": 62000,
    "resolution": { "width": 1920, "height": 1080 },
    "fps": 30,
    "videoCodec": "h264",
    "audioStreams": [{ "codec": "aac", "channels": 2, "sampleRate": 48000 }],
    "hasAudio": true
  },
  "provider": { "id": "ffmpeg", "version": "6.1.1", "ffmpegVersion": "6.1.1" },
  "render": { "version": "11.0.0", "durationMs": 142000, "startedAt": "...", "finishedAt": "..." },
  "validation": {
    "passed": true,
    "checks": [{ "name": "duration", "passed": true, "detail": "expected=62000ms actual=62010ms" }],
    "checksums": { "sha256": "..." },
    "blackFrames": 0,
    "corruptedFrames": 0,
    "clippedSamples": 0
  },
  "reproducibility": {
    "editPlanHash": "...",
    "renderPlanHash": "...",
    "assetHashes": { "a1": "..." },
    "configurationHash": "...",
    "timestamp": "..."
  }
}
```

## 19. Contract Rules

| Rule | Detail |
|---|---|
| One source of truth | Zod schemas in packages/shared, JSON Schema mirrors in configs/schemas |
| Validate every write | API, orchestrator, agent runtime, and executors all validate |
| Version by contract | Major bump on breaking change, both versions served during transition |
| No free text | Agents never exchange unstructured prose between stages |
| Envelope always | No payload travels without runId, productionId, and schemaVersion |
