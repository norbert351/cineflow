import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { executeRender, RenderJob } from '@cineflow/renderer';
import { runVideoQa } from './orchestrator.js';

interface AuthoritativePlanModule {
  FsProcessingCache: new (root: string) => { get: (key: string) => string | undefined; put: (key: string, path: string) => void };
  cacheKey: (op: string, input: string, params: object) => string;
  buildAuthoritativePipelineArtifacts: (options: Record<string, unknown>) => {
    channel: Record<string, unknown>;
    scriptReport: Record<string, unknown>;
    creativeBlueprint: Record<string, unknown>;
    scenePlan: { scenes: Array<{ id: string; estimatedDurationSec: number }> };
    visualPlan: { scenes: Array<{ sceneId: string; selectedAssets: Array<{ asset: { provider: string; providerItemId: string } }> }> };
    timelinePlan: {
      planId: string;
      validation: { passed: boolean };
      captions: { entries: Array<{ startMs: number; endMs: number; text: string; lines: string[] }> };
      synchronization: {
        narration: Array<{ sceneId: string; startMs: number; endMs: number; text: string }>;
        music: Array<{ id: string; startMs: number; endMs: number }>;
      };
    };
    editPlan: {
      editPlanId: string;
      timelineId: string;
      approvalStatus: string;
      qualityScore: number;
      beats: Array<{ beatId: string; sceneId: string; primaryVisual: string }>;
      review: { passed: boolean };
    };
    renderPlan: {
      renderPlanId: string;
      editPlanId: string;
      timelineId: string;
      project: { durationMs: number; resolution: { width: number; height: number }; fps: number };
      videoTracks: Array<{ id: string; assetRef?: string; sourcePath?: string; startMs: number; endMs: number; motion: unknown[] }>;
      audioTracks: Array<{ id: string; kind: string; assetRef?: string; startMs: number; endMs: number }>;
      captions?: { enabled: boolean; entries: Array<{ startMs: number; endMs: number; text: string }> };
      transitions: Array<{ id: string; type: string; atMs: number }>;
      hashes: { editPlanHash: string; configHash: string; renderPlanHash?: string };
    };
    assetPaths: Record<string, string>;
    visionScenes: Array<{ sceneId: string; startMs: number; endMs: number; text: string }>;
    lineage: {
      revision: number;
      timelineId: string;
      editPlanId: string;
      renderPlanId: string;
      artifactFingerprint: string;
    };
  };
  assertNotStaleRevision: (workDir: string, revision: number) => void;
}

interface WorkerEngineModule {
  runCineFlowPipeline: (input: {
    db?: unknown;
    repositories: Record<string, unknown>;
    artifacts: { save: (item: Record<string, unknown>) => Promise<void> };
    organizationId: string;
    productionId: string;
    scriptRunner?: (rel: string, args: string[], workRoot: string) => Promise<void>;
    probeRunner?: (mp4Path: string) => Record<string, unknown>;
  }) => Promise<{ delivered: boolean; reason?: string }>;
  collectRejectedScenes: (workRoot: string) => Array<{ sceneId: string; reason: string }>;
  qaGatePasses: (workRoot: string) => boolean;
}

const authoritativePlanUrl = new URL('../../../scripts/lib/authoritative-plan.mjs', import.meta.url).href;
const workerEngineUrl = new URL('../../../apps/workers/engine.mjs', import.meta.url).href;

function hasFfmpeg(): boolean {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function seedStageFixtures(workDir: string, topic = 'Why Deep Ocean Pressure Crushes Submarines') {
  mkdirSync(workDir, { recursive: true });
  const normDir = join(workDir, 'assets-norm');
  mkdirSync(normDir, { recursive: true });

  const sceneIds = ['s1', 's2', 's3', 's4', 's5', 's6'];
  const visualTypes = ['wide-establishing', 'macro-footage', 'scientific-diagram', 'infographic', 'comparison-visual', 'stock-video'];
  const purposes = ['opening', 'setup', 'reveal', 'setup', 'reveal', 'payoff'];
  const arcStages = ['SETUP', 'BUILD', 'CLIMAX', 'BUILD', 'CLIMAX', 'PAYOFF'];
  const sentences = [
    'At four thousand meters below the ocean surface, water pressure reaches four hundred atmospheres.',
    'Every square inch of a deep-sea hull bears more thanba two-ton crushing load.',
    'Titanium spheres survive because compressive forces distribute evenly across curved geometry.',
    'By contrast, cylindrical cabins buckle when even a microscopic imperfection deforms the wall.',
    'Deep-dwelling snailfish replace rigid air bladders with gelatinous tissue and Trimethylamine N-oxide.',
    'Understanding these molecular adaptations is reshaping how engineers build the next generation of submersibles.',
  ];

  const script = {
    title: topic,
    hook: sentences[0],
    narration: sentences.join(' '),
    chapterBreakdown: sceneIds.map((id, i) => ({
      id: `c${i + 1}`,
      title: `Chapter ${i + 1}: ${purposes[i]}`,
      goal: `Explain beat ${i + 1} of ${topic}`,
      keyFacts: [sentences[i]!],
      expectedDurationSec: 6,
    })),
    storyBeats: sceneIds.map((id, i) => ({
      id: `b${i + 1}`,
      type: purposes[i],
      label: `Beat ${i + 1}`,
      intent: sentences[i],
    })),
    seoKeywords: ['deep ocean', 'hydrostatic pressure', 'submersibles'],
  };

  const scenes = sceneIds.map((id, i) => ({
    id,
    purpose: purposes[i],
    arcStage: arcStages[i],
    visualType: visualTypes[i],
    semanticSignature: {
      subject: `subject-${id}-${topic.toLowerCase().slice(0, 12).replace(/\s+/g, '-')}`,
      cameraAngle: i % 2 === 0 ? 'wide' : 'macro',
      composition: i % 3 === 0 ? 'rule-of-thirds' : 'centered',
      visualAction: `action-${id}`,
      environment: `deep-sea-zone-${i + 1}`,
      colorPattern: i % 2 === 0 ? 'abyssal-blue' : 'bioluminescent-cyan',
      framing: i % 2 === 0 ? 'wide' : 'close-up',
      narrativePurpose: purposes[i],
    },
    visualGoal: `Show ${sentences[i]}`,
    primarySubject: `ocean-subject-${i + 1}`,
    requiredVisualType: visualTypes[i],
    motion: 'push-in',
    sentenceRange: [i, i + 1],
    narrationText: sentences[i],
  }));

  const assetsNorm: Record<string, string> = {};
  for (const id of sceneIds) {
    const file = join(normDir, `${id}.mp4`);
    writeFileSync(file, `normalized-video-bytes-${id}-${topic}`);
    assetsNorm[id] = file;
  }

  const selected = scenes.map((sc, i) => ({
    sceneId: sc.id,
    purpose: sc.purpose,
    query: sc.primarySubject,
    visualType: sc.visualType,
    arcStage: sc.arcStage,
    semanticSignature: sc.semanticSignature,
    asset: {
      provider: 'pexels',
      providerItemId: `px-${sc.id}-${1000 + i}`,
      kind: 'video',
      url: `https://www.pexels.com/video/${1000 + i}/`,
      downloadUrl: `https://cdn.pexels.com/video/${1000 + i}.mp4`,
      durationMs: 7000,
      width: 1920,
      height: 1080,
      score: 9,
      reuse: false,
    },
    rationale: sc.visualGoal,
  }));

  const narration = {
    durationMs: 36000,
    engine: 'kokoro',
    model: '1.7B',
    voiceId: 'cineflow-narrator',
    artifactId: 'tts-art-001',
  };

  writeFileSync(join(workDir, 'context.json'), JSON.stringify({ productionId: 'prod-test', topic, channelConfig: {} }, null, 2));
  writeFileSync(join(workDir, 'script.json'), JSON.stringify(script, null, 2));
  writeFileSync(join(workDir, 'scenes.json'), JSON.stringify({ scenes, narration: script.narration, topic }, null, 2));
  writeFileSync(join(workDir, 'visual.json'), JSON.stringify({ selected, findings: [] }, null, 2));
  writeFileSync(join(workDir, 'narration.json'), JSON.stringify(narration, null, 2));
  writeFileSync(join(workDir, 'narration.wav'), 'RIFF-mock-narration-wav');
  writeFileSync(join(workDir, 'assets-norm.json'), JSON.stringify(assetsNorm, null, 2));

  return { script, scenes, selected, narration, assetsNorm };
}

function makeMockRepositories() {
  const stages: Array<Record<string, unknown>> = [];
  const events: Array<Record<string, unknown>> = [];
  const statusHistory: string[] = [];
  const approvals: Array<Record<string, unknown>> = [];
  let currentStatus = 'RUNNING';
  let lastError: string | undefined;

  return {
    state: { stages, events, statusHistory, approvals, get status() { return currentStatus; }, get error() { return lastError; } },
    repositories: {
      runs: {
        get: async (_orgId: string, prodId: string) => ({
          productionId: prodId,
          topic: 'Why Deep Ocean Pressure Crushes Submarines',
          channelId: 'ch-deep-currents',
          status: currentStatus,
        }),
        advanceStage: async (_orgId: string, _prodId: string, _stage: string) => {},
        markVideoReady: async () => { currentStatus = 'VIDEO_READY'; statusHistory.push('VIDEO_READY'); },
        awaitApproval: async (_orgId: string, _prodId: string, _reason: string) => {
          currentStatus = 'AWAITING_APPROVAL';
          statusHistory.push('AWAITING_APPROVAL');
        },
        markRevisionRequired: async (_orgId: string, _prodId: string, reason: string) => {
          currentStatus = 'REVISION_REQUIRED';
          lastError = reason;
          statusHistory.push('REVISION_REQUIRED');
        },
        markFailed: async (_orgId: string, _prodId: string, err: string) => {
          currentStatus = 'FAILED';
          lastError = err;
          statusHistory.push('FAILED');
        },
      },
      approvals: {
        create: async (approval: Record<string, unknown>) => { approvals.push(approval); },
      },
      channels: {
        get: async () => ({ channelId: 'ch-deep-currents', niche: 'documentary' }),
      },
      stages: {
        upsert: async (entry: Record<string, unknown>) => { stages.push(entry); },
      },
      events: {
        record: async (entry: Record<string, unknown>) => { events.push(entry); },
      },
    },
  };
}

describe('Phase 1: Production Pipeline Unification', () => {
  const tempDirs: string[] = [];

  function makeTempDir(prefix = 'cineflow-p1-'): string {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        // best-effort cleanup
      }
    }
  });

  it('builds TimelinePlan -> EditPlan -> RenderPlan through one authoritative chain and persists linked artifacts', async () => {
    const mod = (await import(authoritativePlanUrl)) as AuthoritativePlanModule;
    const workDir = makeTempDir();
    seedStageFixtures(workDir);

    const result = mod.buildAuthoritativePipelineArtifacts({ workDir, revision: 0 });

    // 1. TimelinePlan verification
    expect(result.timelinePlan.planId).toBeTruthy();
    expect(result.timelinePlan.validation.passed).toBe(true);
    expect(result.timelinePlan.synchronization.narration.length).toBe(6);

    // 2. EditPlan verification (consumes TimelinePlan)
    expect(result.editPlan.timelineId).toBe(result.timelinePlan.planId);
    expect(result.editPlan.beats.length).toBe(6);
    expect(result.editPlan.review.passed).toBe(true);
    expect(result.editPlan.approvalStatus).toBe('approved');

    // 3. Compiled RenderPlan verification (consumes EditPlan + TimelinePlan)
    expect(result.renderPlan.editPlanId).toBe(result.editPlan.editPlanId);
    expect(result.renderPlan.timelineId).toBe(result.timelinePlan.planId);
    expect(result.renderPlan.videoTracks.length).toBe(6);
    expect(result.renderPlan.hashes.editPlanHash).toBeTruthy();
    expect(result.renderPlan.hashes.configHash).toBeTruthy();
    expect(result.renderPlan.hashes.renderPlanHash).toBeTruthy();

    // Every video track resolves to the normalized asset selected for its scene
    for (let i = 0; i < result.renderPlan.videoTracks.length; i++) {
      const track = result.renderPlan.videoTracks[i]!;
      expect(track.assetRef).toBe(`pexels:px-s${i + 1}-${1000 + i}`);
      expect(track.sourcePath).toContain(`s${i + 1}.mp4`);
      expect(track.endMs).toBeGreaterThan(track.startMs);
    }

    // 4. Audio & Subtitle integration verification
    expect(result.renderPlan.audioTracks.some((t) => t.kind === 'voiceover')).toBe(true);
    expect(result.renderPlan.audioTracks.some((t) => t.kind === 'music')).toBe(true);
    expect(result.renderPlan.captions?.enabled).toBe(true);
    expect(result.renderPlan.captions?.entries.length).toBe(6);
    expect(result.renderPlan.captions?.entries[0]?.text).toContain('four thousand meters');

    // 5. Persisted files in workDir match the in-memory authoritative plans
    expect(existsSync(join(workDir, 'timeline-plan.json'))).toBe(true);
    expect(existsSync(join(workDir, 'edit-plan.json'))).toBe(true);
    expect(existsSync(join(workDir, 'renderplan.json'))).toBe(true);
    expect(existsSync(join(workDir, 'renderplan-active.json'))).toBe(true);
    expect(existsSync(join(workDir, 'plan-lineage.json'))).toBe(true);

    const activePlan = JSON.parse(readFileSync(join(workDir, 'renderplan-active.json'), 'utf8'));
    expect(activePlan.renderPlanId).toBe(result.renderPlan.renderPlanId);
    expect(activePlan.editPlanId).toBe(result.editPlan.editPlanId);
    expect(activePlan.timelineId).toBe(result.timelinePlan.planId);
  });

  it('supports scene-level revision, preserves unaffected scene asset cache keys, and blocks stale revision overwrites', async () => {
    const mod = (await import(authoritativePlanUrl)) as AuthoritativePlanModule;
    const engineMod = (await import(workerEngineUrl)) as WorkerEngineModule;
    const workDir = makeTempDir();
    seedStageFixtures(workDir);

    const rev0 = mod.buildAuthoritativePipelineArtifacts({ workDir, revision: 0 });
    const rev0TrackKeys = rev0.renderPlan.videoTracks.map((t) =>
      mod.cacheKey('trim', t.sourcePath!, { sourceInMs: 0, durationMs: t.endMs - t.startMs }),
    );

    // Simulate Vision QA & deterministic QA flagging scene s2 (index 1)
    writeFileSync(
      join(workDir, 'vision-qa-report.json'),
      JSON.stringify({
        decision: 'FAIL',
        perScene: [
          { sceneIndex: 0, aligned: true, score: 9, notes: 'matches deep ocean' },
          { sceneIndex: 1, aligned: false, score: 3, notes: 'shows desert instead of submarine hull' },
        ],
      }),
    );
    writeFileSync(
      join(workDir, 'qa-report.json'),
      JSON.stringify({
        report: {
          decision: 'REVISION_REQUIRED',
          approval: 'REVISION_REQUIRED',
          revision: { targetScenes: ['vt-region-s4'], summary: 'replace s4 visual' },
          issues: [],
        },
      }),
    );

    const rejected = engineMod.collectRejectedScenes(workDir);
    expect(rejected.map((r) => r.sceneId)).toEqual(['s2', 's4']);

    // Replace ONLY scene s2's normalized asset and visual selection
    const visual = JSON.parse(readFileSync(join(workDir, 'visual.json'), 'utf8'));
    visual.selected[1].asset.providerItemId = 'px-s2-replacement-9999';
    writeFileSync(join(workDir, 'visual.json'), JSON.stringify(visual, null, 2));
    writeFileSync(join(workDir, 'assets-norm/s2.mp4'), 'NEW-REPLACEMENT-VIDEO-BYTES-FOR-S2');

    // Rebuild authoritative plans at revision 1
    const rev1 = mod.buildAuthoritativePipelineArtifacts({ workDir, revision: 1 });
    expect(rev1.lineage.revision).toBe(1);
    expect(rev1.lineage.artifactFingerprint).not.toBe(rev0.lineage.artifactFingerprint);
    expect(rev1.renderPlan.videoTracks[1]?.assetRef).toBe('pexels:px-s2-replacement-9999');

    // Verify unaffected scenes (s1, s3, s4, s5, s6) produce the EXACT same media-processing cache keys
    const rev1TrackKeys = rev1.renderPlan.videoTracks.map((t) =>
      mod.cacheKey('trim', t.sourcePath!, { sourceInMs: 0, durationMs: t.endMs - t.startMs }),
    );
    expect(rev1TrackKeys[0]).toBe(rev0TrackKeys[0]);
    expect(rev1TrackKeys[1]).not.toBe(rev0TrackKeys[1]); // Only s2 changed!
    expect(rev1TrackKeys[2]).toBe(rev0TrackKeys[2]);
    expect(rev1TrackKeys[3]).toBe(rev0TrackKeys[3]);
    expect(rev1TrackKeys[4]).toBe(rev0TrackKeys[4]);
    expect(rev1TrackKeys[5]).toBe(rev0TrackKeys[5]);

    // Verify FsProcessingCache persists entries to index.json and returns cache hits
    const cache = new mod.FsProcessingCache(join(workDir, 'render-work/cache'));
    const dummyCachedFile = join(workDir, 'assets-norm/s1.mp4');
    cache.put(rev0TrackKeys[0]!, dummyCachedFile);
    const reloadedCache = new mod.FsProcessingCache(join(workDir, 'render-work/cache'));
    expect(reloadedCache.get(rev1TrackKeys[0]!)).toBe(dummyCachedFile);

    // Stale revision guard: revision 0 must NOT be allowed to overwrite revision 1
    expect(() => mod.buildAuthoritativePipelineArtifacts({ workDir, revision: 0 })).toThrow(/STALE_REVISION/);
    expect(() => mod.assertNotStaleRevision(workDir, 0)).toThrow(/STALE_REVISION/);
  });

  it('runs QA once and waits for explicit human approval before VIDEO_READY', async () => {
    const mod = (await import(authoritativePlanUrl)) as AuthoritativePlanModule;
    const engineMod = (await import(workerEngineUrl)) as WorkerEngineModule;
    const { state, repositories } = makeMockRepositories();
    const savedArtifacts: Array<Record<string, unknown>> = [];
    const artifacts = {
      save: async (item: Record<string, unknown>) => { savedArtifacts.push(item); },
    };

    let qaAttempts = 0;
    const prodId = `prod-p1-e2e-${Date.now()}`;

    const result = await engineMod.runCineFlowPipeline({
      repositories,
      artifacts,
      organizationId: 'org-test',
      productionId: prodId,
      probeRunner: () => ({ durationMs: 36000, resolution: '1920x1080', hasAudio: true, hasVideo: true }),
      scriptRunner: async (rel, args, workRoot) => {
        if (rel === 'scripts/prod-stage1-research-script.mjs') {
          seedStageFixtures(workRoot);
        } else if (rel === 'scripts/prod-stage7-timeline-edit.mjs') {
          const revIdx = args.indexOf('--revision');
          const rev = revIdx >= 0 ? Number(args[revIdx + 1]) : 0;
          mod.buildAuthoritativePipelineArtifacts({ workDir: workRoot, revision: rev });
        } else if (rel === 'scripts/prod-stage7-render.mjs') {
          const revIdx = args.indexOf('--revision');
          const rev = revIdx >= 0 ? Number(args[revIdx + 1]) : 0;
          const built = mod.buildAuthoritativePipelineArtifacts({ workDir: workRoot, revision: rev });
          writeFileSync(join(workRoot, 'final.mp4'), `rendered-mp4-rev-${rev}-${built.lineage.artifactFingerprint}`);
          writeFileSync(join(workRoot, 'render-manifest.json'), JSON.stringify({
            renderPlanId: built.renderPlan.renderPlanId,
            editPlanId: built.editPlan.editPlanId,
            timelineId: built.timelinePlan.planId,
            validation: { passed: true },
          }, null, 2));
        } else if (rel === 'scripts/prod-stage6c-revise.mjs') {
          const visual = JSON.parse(readFileSync(join(workRoot, 'visual.json'), 'utf8'));
          visual.selected[2].asset.providerItemId = 'px-s3-revised-2002';
          writeFileSync(join(workRoot, 'visual.json'), JSON.stringify(visual, null, 2));
          writeFileSync(join(workRoot, 'assets-norm/s3.mp4'), 'revised-s3-bytes');
        } else if (rel === 'scripts/prod-stage8-qa.mjs') {
          qaAttempts++;
          const activePlan = JSON.parse(readFileSync(join(workRoot, 'renderplan-active.json'), 'utf8'));
          const editPlan = JSON.parse(readFileSync(join(workRoot, 'edit-plan.json'), 'utf8'));
          const timelinePlan = JSON.parse(readFileSync(join(workRoot, 'timeline-plan.json'), 'utf8'));
          // Verify QA inspects the exact same plan IDs compiled before rendering
          expect(activePlan.editPlanId).toBe(editPlan.editPlanId);
          expect(activePlan.timelineId).toBe(timelinePlan.planId);

          if (qaAttempts === 1) {
            // The initial QA pass succeeds. The engine must stop for human review.
            writeFileSync(join(workRoot, 'qa-report.json'), JSON.stringify({
              report: {
                renderPlanId: activePlan.renderPlanId,
                editPlanId: editPlan.editPlanId,
                timelineId: timelinePlan.planId,
                approval: 'AUTO_APPROVED',
                decision: 'PASS',
                scores: { overall: 5.4 },
                gates: [{ gate: 'visual', passed: true, score: 0.9 }],
                issues: [],
              },
            }));
          } else {
            // No automatic retry or asset revision is allowed after this passing QA result.
            writeFileSync(join(workRoot, 'qa-report.json'), JSON.stringify({
              report: {
                renderPlanId: activePlan.renderPlanId,
                editPlanId: editPlan.editPlanId,
                timelineId: timelinePlan.planId,
                approval: 'AUTO_APPROVED',
                decision: 'PASS',
                scores: { overall: 8.7 },
                gates: [{ gate: 'visual', passed: true, score: 0.9 }],
                issues: [],
              },
            }));
          }
        }
      },
    });

    expect(result.delivered).toBe(false);
    expect(result.reason).toBe('AWAITING_HUMAN_REVIEW');
    expect(qaAttempts).toBe(1);
    expect(state.status).toBe('AWAITING_APPROVAL');
    expect(state.events.some((e) => e.event === 'video.awaiting_human_review')).toBe(true);

    // Only the draft video and QA report are saved before explicit approval.
    const artifactTypes = savedArtifacts.map((a) => a.artifactType);
    expect(artifactTypes).toEqual(['video', 'qa_report', 'editorial_report', 'metadata']);
  });

  it('blocks VIDEO_READY and marks REVISION_REQUIRED when QA rejects a production', async () => {
    const mod = (await import(authoritativePlanUrl)) as AuthoritativePlanModule;
    const engineMod = (await import(workerEngineUrl)) as WorkerEngineModule;
    const { state, repositories } = makeMockRepositories();
    const savedArtifacts: Array<Record<string, unknown>> = [];
    const prodId = `prod-p1-reject-${Date.now()}`;

    const result = await engineMod.runCineFlowPipeline({
      repositories,
      artifacts: { save: async (item) => { savedArtifacts.push(item); } },
      organizationId: 'org-test',
      productionId: prodId,
      probeRunner: () => ({ durationMs: 36000, resolution: '1920x1080' }),
      scriptRunner: async (rel, _args, workRoot) => {
        if (rel === 'scripts/prod-stage1-research-script.mjs') {
          seedStageFixtures(workRoot);
        } else if (rel === 'scripts/prod-stage7-timeline-edit.mjs' || rel === 'scripts/prod-stage7-render.mjs') {
          mod.buildAuthoritativePipelineArtifacts({ workDir: workRoot, revision: 0 });
          writeFileSync(join(workRoot, 'final.mp4'), 'rendered-mp4-bytes');
        } else if (rel === 'scripts/prod-stage8-qa.mjs') {
          writeFileSync(join(workRoot, 'qa-report.json'), JSON.stringify({
            report: {
              approval: 'REJECTED',
              decision: 'REJECTED',
              scores: { overall: 3.1 },
              gates: [{ gate: 'technical', passed: false, score: 0.2 }],
              issues: [{ category: 'technical', severity: 'critical', description: 'Black frames detected' }],
            },
          }));
        }
      },
    });

    expect(result.delivered).toBe(false);
    expect(result.reason).toBe('QA_FAILED');
    expect(state.status).toBe('REVISION_REQUIRED');
    // The failed draft and QA report remain available for human inspection.
    expect(savedArtifacts.map((artifact) => artifact.artifactType)).toEqual(['video', 'qa_report']);
  });

  it('records stage failure, marks production FAILED, and recovers on retry', async () => {
    const mod = (await import(authoritativePlanUrl)) as AuthoritativePlanModule;
    const engineMod = (await import(workerEngineUrl)) as WorkerEngineModule;
    const { state, repositories } = makeMockRepositories();
    const savedArtifacts: Array<Record<string, unknown>> = [];
    const prodId = `prod-p1-recover-${Date.now()}`;
    let shouldFailRender = true;

    const runner = async (rel: string, _args: string[], workRoot: string) => {
      if (rel === 'scripts/prod-stage1-research-script.mjs') {
        seedStageFixtures(workRoot);
      } else if (rel === 'scripts/prod-stage7-timeline-edit.mjs') {
        mod.buildAuthoritativePipelineArtifacts({ workDir: workRoot, revision: 0 });
      } else if (rel === 'scripts/prod-stage7-render.mjs') {
        if (shouldFailRender) throw new Error('Simulated transient FFmpeg render failure');
        mod.buildAuthoritativePipelineArtifacts({ workDir: workRoot, revision: 0 });
        writeFileSync(join(workRoot, 'final.mp4'), 'recovered-mp4-bytes');
      } else if (rel === 'scripts/prod-stage8-qa.mjs') {
        writeFileSync(join(workRoot, 'qa-report.json'), JSON.stringify({
          report: { approval: 'AUTO_APPROVED', decision: 'PASS', scores: { overall: 8.5 }, gates: [], issues: [] },
        }));
      }
    };

    await expect(
      engineMod.runCineFlowPipeline({
        repositories,
        artifacts: { save: async (item) => { savedArtifacts.push(item); } },
        organizationId: 'org-test',
        productionId: prodId,
        probeRunner: () => ({ durationMs: 36000, resolution: '1920x1080' }),
        scriptRunner: runner,
      }),
    ).rejects.toThrow(/Simulated transient FFmpeg render failure/);

    expect(state.status).toBe('FAILED');
    expect(state.stages.some((s) => s.stage === 'rendering' && s.status === 'FAILED')).toBe(true);
    expect(savedArtifacts.length).toBe(0);

    // Retry: transient error cleared -> pipeline recovers and waits for human approval
    shouldFailRender = false;
    const retryResult = await engineMod.runCineFlowPipeline({
      repositories,
      artifacts: { save: async (item) => { savedArtifacts.push(item); } },
      organizationId: 'org-test',
      productionId: prodId,
      probeRunner: () => ({ durationMs: 36000, resolution: '1920x1080' }),
      scriptRunner: runner,
    });

    expect(retryResult.delivered).toBe(false);
    expect(retryResult.reason).toBe('AWAITING_HUMAN_REVIEW');
    expect(state.status).toBe('AWAITING_APPROVAL');
    expect(savedArtifacts.some((a) => a.artifactType === 'video')).toBe(true);
  });

  it('isolates concurrent productions so parallel runs never share work directories or overwrite plans', async () => {
    const mod = (await import(authoritativePlanUrl)) as AuthoritativePlanModule;
    const engineMod = (await import(workerEngineUrl)) as WorkerEngineModule;
    const mockA = makeMockRepositories();
    const mockB = makeMockRepositories();
    const artifactsA: Array<Record<string, unknown>> = [];
    const artifactsB: Array<Record<string, unknown>> = [];
    const prodA = `prod-conc-A-${Date.now()}`;
    const prodB = `prod-conc-B-${Date.now()}`;
    const workRoots = new Set<string>();

    const makeRunner = (topic: string) => async (rel: string, _args: string[], workRoot: string) => {
      workRoots.add(workRoot);
      if (rel === 'scripts/prod-stage1-research-script.mjs') {
        seedStageFixtures(workRoot, topic);
      } else if (rel === 'scripts/prod-stage7-timeline-edit.mjs' || rel === 'scripts/prod-stage7-render.mjs') {
        const built = mod.buildAuthoritativePipelineArtifacts({ workDir: workRoot, revision: 0 });
        writeFileSync(join(workRoot, 'final.mp4'), `mp4-${topic}-${built.lineage.artifactFingerprint}`);
      } else if (rel === 'scripts/prod-stage8-qa.mjs') {
        writeFileSync(join(workRoot, 'qa-report.json'), JSON.stringify({
          report: { approval: 'AUTO_APPROVED', decision: 'PASS', scores: { overall: 8.8 }, gates: [], issues: [] },
        }));
      }
    };

    const [resA, resB] = await Promise.all([
      engineMod.runCineFlowPipeline({
        repositories: mockA.repositories,
        artifacts: { save: async (item) => { artifactsA.push(item); } },
        organizationId: 'org-A',
        productionId: prodA,
        probeRunner: () => ({ durationMs: 36000, resolution: '1920x1080' }),
        scriptRunner: makeRunner('Topic Alpha Submarine Engineering'),
      }),
      engineMod.runCineFlowPipeline({
        repositories: mockB.repositories,
        artifacts: { save: async (item) => { artifactsB.push(item); } },
        organizationId: 'org-B',
        productionId: prodB,
        probeRunner: () => ({ durationMs: 36000, resolution: '1920x1080' }),
        scriptRunner: makeRunner('Topic Beta Bioluminescent Coral Reefs'),
      }),
    ]);

    expect(resA.delivered).toBe(false);
    expect(resB.delivered).toBe(false);
    expect(mockA.state.status).toBe('AWAITING_APPROVAL');
    expect(mockB.state.status).toBe('AWAITING_APPROVAL');
    expect(workRoots.size).toBe(2);

    const videoBytesA = new TextDecoder().decode(artifactsA.find((a) => a.artifactType === 'video')?.bytes as Uint8Array);
    const videoBytesB = new TextDecoder().decode(artifactsB.find((a) => a.artifactType === 'video')?.bytes as Uint8Array);
    expect(videoBytesA).toContain('Topic Alpha');
    expect(videoBytesB).toContain('Topic Beta');
    expect(videoBytesA).not.toBe(videoBytesB);
  });

  it.skipIf(!hasFfmpeg())('renders a real MP4 end-to-end through executeRender and passes runVideoQa when ffmpeg is installed', async () => {
    const mod = (await import(authoritativePlanUrl)) as AuthoritativePlanModule;
    const workDir = makeTempDir('cineflow-p1-mp4-');
    seedStageFixtures(workDir);
    const built = mod.buildAuthoritativePipelineArtifacts({ workDir, revision: 0 });

    const assets: Record<string, string> = {};
    built.renderPlan.videoTracks.forEach((track, i) => {
      if (!track.assetRef) return;
      const clipPath = join(workDir, `real-clip-${i}.mp4`);
      const durSec = Math.max(1, (track.endMs - track.startMs) / 1000);
      execFileSync('ffmpeg', [
        '-y', '-f', 'lavfi', '-i', `testsrc2=s=1920x1080:r=30:d=${durSec}`,
        '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', clipPath,
      ], { stdio: 'ignore' });
      assets[track.assetRef] = clipPath;
    });

    const audioAssets: Record<string, string> = {};
    for (const track of built.renderPlan.audioTracks) {
      if (!track.assetRef) continue;
      const durSec = Math.max(1, (track.endMs - track.startMs) / 1000);
      const wavPath = join(workDir, `${track.assetRef.replace(/[^a-zA-Z0-9_-]/g, '_')}.wav`);
      execFileSync('ffmpeg', [
        '-y', '-f', 'lavfi', '-i', `sine=frequency=220:duration=${durSec}`,
        '-af', 'volume=0.15', '-ar', '48000', '-ac', '2', wavPath,
      ], { stdio: 'ignore' });
      audioAssets[track.assetRef] = wavPath;
    }

    const outMp4 = join(workDir, 'final.mp4');
    const manifest = await executeRender({
      editPlan: built.editPlan as never,
      timelinePlan: built.timelinePlan as never,
      channel: built.channel as never,
      assets,
      audioAssets,
      workDir: join(workDir, 'render-work'),
      outputPath: outMp4,
      job: new RenderJob(),
    });

    expect(existsSync(outMp4)).toBe(true);
    expect(manifest.validation.passed).toBe(true);

    const qaResult = await runVideoQa({
      videoPath: outMp4,
      renderPlan: built.renderPlan as never,
      timelinePlan: built.timelinePlan as never,
      channel: built.channel as never,
      editPlan: built.editPlan as never,
    });
    expect(qaResult.report.technicalValidity).toBe('PASS');
  }, 180000);
});
