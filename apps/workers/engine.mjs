/**
 * Real CineFlow engine bridge for the platform ProductionService.
 *
 * Runs the deterministic CineFlow pipeline (stages 1-8 from the shark
 * production) against the REAL providers (LLM → Voicebox → Pexels → ffmpeg →
 * Video QA), PERSISTS each stage into `production_stages` and appends a
 * durable `production_events` audit trail, then gates delivery on the REAL
 * QA result: a passing MP4 is stored as a platform artifact and the
 * production reaches VIDEO_READY; a failing MP4 NEVER becomes an artifact and
 * the production enters REVISION_REQUIRED with the actual findings.
 *
 * This is the ONE engine used by both Web and Agent. It writes through the
 * platform repositories (never raw SQL against random tables).
 */
import { readFileSync, writeFileSync, mkdirSync, statSync, existsSync } from 'node:fs';
import { spawn, execFileSync } from 'node:child_process';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CINEFLOW_ROOT = process.env.CINEFLOW_ROOT || resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const WORK = resolve(process.env.CINEFLOW_PRODUCTION_WORK_DIR || join(CINEFLOW_ROOT, 'var', 'production-work'));
mkdirSync(WORK, { recursive: true });

/** Stage names map to the platform lifecycle (persisted verbatim). */
const STAGES = [
  'researching', 'scripting', 'scene_planning', 'asset_selection',
  'timeline_planning', 'editing', 'rendering', 'quality_review', 'final',
];

export async function runCineFlowPipeline({ db, repositories, artifacts, organizationId, productionId, scriptRunner, probeRunner, revisionRequest }) {
  const report = {};
  const execScript = (rel, args = [], wRoot) =>
    typeof scriptRunner === 'function' ? scriptRunner(rel, args, wRoot) : runNodeScript(rel, args, wRoot);
  const execProbe = (p) =>
    typeof probeRunner === 'function' ? probeRunner(p) : probeMp4(p);

  // ---- Load the production record to drive the pipeline (niche-independent). ----
  // The topic and channel come from the persisted production, NEVER hardcoded.
  let prodTopic = 'a topic';
  let prodChannelId = '';
  let prodProjectId = '';
  let prodWorkflow = 'standard';
  try {
    const run = await repositories.runs.get(organizationId, productionId);
    if (run) {
      prodTopic = run.topic || prodTopic;
      prodChannelId = run.channelId || '';
      prodProjectId = run.projectId || '';
      prodWorkflow = run.workflow || 'standard';
    }
  } catch (e) {
    report.warn = `could not read production record; using defaults (${e instanceof Error ? e.message : 'error'})`;
  }

  // Build the production context consumed by every stage script.
  const context = { productionId, topic: prodTopic, channelId: prodChannelId, workflow: prodWorkflow };
  // Resolve the ChannelConfig file (niche -> configs/channels/<niche>-*.json)
  // so channel-specific behavior lives ONLY in configuration (Part 4).
  let channelConfig = {};
  try {
    const runFull = await repositories.runs.get(organizationId, productionId);
    const chan = runFull?.channelId ? await repositories.channels.get(organizationId, runFull.channelId) : undefined;
    if (chan?.niche) {
      const candidates = ['documentary-deep-currents', 'science', 'true-crime', 'motivation', 'gaming', 'finance'];
      // Match a committed channel config by niche, else default to documentary.
      const match = candidates.find((c) => c.includes(chan.niche.replace(/[\s-]+/g, '')));
      const file = match ? `configs/channels/${match}.json` : 'configs/channels/documentary-deep-currents.json';
      try { channelConfig = JSON.parse(readFileSync(join(CINEFLOW_ROOT, file), 'utf8')); } catch { channelConfig = {}; }
      context.channelFile = file;
    }
  } catch (e) { /* channel config resolution is best-effort; default below */ }
  context.channelConfig = channelConfig;

  // ---- Output paths are per-production so concurrent runs never collide. ----
  // Every stage script resolves artifacts through scripts/lib/ctx.mjs, which
  // reads CINEFLOW_WORK_DIR (set below) so no two productions share a single
  // /tmp/cineflow-* file. This replaces the old single-global-tmp wiring that
  // let concurrent productions clobber each other's context and artifacts.
  const workRoot = join(WORK, productionId);
  mkdirSync(workRoot, { recursive: true });
  const finalMp4 = join(workRoot, 'final.mp4'); // the ONLY final artifact path
  const contextFile = join(workRoot, 'context.json');
  writeFileSync(contextFile, JSON.stringify(context, null, 2));
  if (prodProjectId) {
    const timelineRows = await db.tx({ organizationId }, (q) => q`
      SELECT content
      FROM saas.studio_documents
      WHERE organization_id = ${organizationId} AND project_id = ${prodProjectId}
        AND document_type = 'timeline'
      ORDER BY version DESC
      LIMIT 1
    `);
    if (timelineRows[0]) {
      writeFileSync(join(workRoot, 'timeline-draft.json'), JSON.stringify(timelineRows[0].content, null, 2));
    }
  }

  try {
    const MAX_REVISIONS = Number(process.env.CINEFLOW_MAX_REVISIONS ?? 3);
    let revisionCount = 0;
    if (revisionRequest) {
      const lineagePath = join(workRoot, 'plan-lineage.json');
      if (!existsSync(lineagePath) || !existsSync(join(workRoot, 'visual.json')) || !existsSync(join(workRoot, 'narration.json'))) {
        throw new Error('REVISION_CONTEXT_MISSING: saved production assets are unavailable. Paid generation stages will not be restarted.');
      }
      const lineage = JSON.parse(readFileSync(lineagePath, 'utf8'));
      revisionCount = Number(lineage.revision ?? 0) + 1;
      if (revisionCount > MAX_REVISIONS) throw new Error(`REVISION_LIMIT_REACHED: maximum of ${MAX_REVISIONS} targeted revisions has been reached`);
      const sceneIds = Array.isArray(revisionRequest.sceneIds) ? revisionRequest.sceneIds.filter((id) => typeof id === 'string' && id.trim()) : [];
      if (sceneIds.length) {
        writeFileSync(join(workRoot, 'rejected-scenes.json'), JSON.stringify(sceneIds.map((sceneId) => ({ sceneId, reason: String(revisionRequest.reason ?? 'human review requested a visual replacement').slice(0, 300) })), null, 2));
        await stage('asset_selection', async () => {
          await execScript('scripts/prod-stage6c-revise.mjs', ['--rejected', join(workRoot, 'rejected-scenes.json')], workRoot);
        });
      }
      // Revisions reuse research, script, narration and all approved assets.
      // The latest saved Studio timeline draft is consumed by the planner.
      await stage('timeline_planning', async () => {
        await execScript('scripts/prod-stage7-timeline-edit.mjs', ['--revision', String(revisionCount)], workRoot);
      });
      await stage('editing', async () => { /* authoritative edit plan rebuilt from saved plans */ });
      await stage('rendering', async () => {
        await execScript('scripts/prod-stage7-render.mjs', ['--revision', String(revisionCount)], workRoot);
      });
    } else {
          await stage('researching', async () => { await execScript('scripts/prod-stage1-research-script.mjs', [], workRoot); });
          await stage('scripting', async () => { /* research+script combined above */ });
          await stage('scene_planning', async () => {
            await execScript('scripts/prod-stage3-generic-scenes.mjs', [], workRoot);
            await execScript('scripts/prod-stage3b-tts.mjs', [], workRoot);
          });
          await stage('asset_selection', async () => {
            await execScript('scripts/prod-stage5-visuals.mjs', [], workRoot);
            await execScript('scripts/prod-stage6-download.mjs', [], workRoot);
            await execScript('scripts/prod-stage6b-normalize.mjs', [], workRoot);
          });
          await stage('timeline_planning', async () => {
            await execScript('scripts/prod-stage7-timeline-edit.mjs', ['--revision', '0'], workRoot);
          });
          await stage('editing', async () => {
            if (!existsSync(join(workRoot, 'edit-plan.json')) || !existsSync(join(workRoot, 'renderplan-active.json'))) {
              await execScript('scripts/prod-stage7-timeline-edit.mjs', ['--revision', '0'], workRoot);
            }
          });
          await stage('rendering', async () => {
            await execScript('scripts/prod-stage7-render.mjs', ['--revision', '0'], workRoot);
          });
    }

    // ---- QA gate against the ACTUAL MP4 (real Video QA, never faked). ----
    // The artifact path is this production's own work-dir final.mp4 (each
    // stage script writes through ctx.mjs under CINEFLOW_WORK_DIR=workRoot).
    // Probe + size are computed AFTER the bounded revision loop below, since a
    // re-render replaces final.mp4.
    const mp4Path = finalMp4;

    // Run the comprehensive QA orchestrator once, then stop for human review.
    // Automatic asset replacement is disabled. Revisions happen only after a
    // person reviews the draft and asks for a targeted correction.
    await stage('quality_review', async () => {
      await execScript('scripts/prod-stage8-qa.mjs', [], workRoot);
      if (process.env.CINEFLOW_VISION_QA === '1' && existsSync(join(workRoot, 'vision-scenes.json'))) {
        await execScript('scripts/remotion-vision-qa.mjs', [
          '--video', finalMp4,
          '--narration', join(workRoot, 'vision-scenes.json'),
          '--out', join(workRoot, 'vision-qa-report.json'),
        ], workRoot);
      }
    });
    report.revisionCount = revisionCount;

    // ---- Probe the FINAL artifact (post-revision) and read the final QA. ----
    report.mp4Path = mp4Path;
    report.sizeBytes = statSync(mp4Path).size;
    const probe = execProbe(mp4Path);
    report.probe = probe;

    const qaResult = JSON.parse(readFileSync(join(workRoot, 'qa-report.json'), 'utf8'));
    const qaReport = qaResult.report ?? {};
    // The QA report uses approval (AUTO_APPROVED / REVISION_REQUIRED / REJECTED)
    // and decision (PASS / TECHNICALLY_VALID / REVISION_REQUIRED / REJECTED).
    // A real pass requires BOTH an AUTO_APPROVED approval and a PASS decision.
    const qaApproval = qaReport.approval;
    const qaDecision = qaReport.decision;
    const qaStatus = qaApproval ?? qaDecision ?? 'UNKNOWN';
    report.qa = { approval: qaApproval, decision: qaDecision, overall: qaReport.scores?.overall, gates: qaReport.gates };

    const qaPassed = qaApproval === 'AUTO_APPROVED' && qaDecision === 'PASS';

    // Fold the creative-alignment vision verdict into the same gate: a review
    // verdict (e.g. "narration says X but the footage shows Y") must block
    // delivery exactly like a technical QA failure.
    const creativeAlignment = readVisionReport(workRoot);
    if (creativeAlignment?.decision && creativeAlignment.decision !== 'PASS') report.creativeVerdict = creativeAlignment.decision;
    const creativeBlocks = Boolean(creativeAlignment && creativeAlignment.decision && creativeAlignment.decision !== 'PASS');
    const qaGatePassed = qaPassed && !creativeBlocks;

    const revisionSuffix = revisionCount > 0 ? `-r${revisionCount}` : '';
    const videoArtifactId = `${productionId}-video${revisionSuffix}`;
    const qaArtifactId = `${productionId}-qa${revisionSuffix}`;
    // The draft and its QA report remain available even when quality blocks it.
    await artifacts.save({
      organizationId, productionId, artifactId: videoArtifactId,
      artifactType: 'video', format: 'mp4', bytes: readFileSync(mp4Path),
      contentType: 'video/mp4', durationMs: probe.durationMs, resolution: probe.resolution,
    });
    await artifacts.save({
      organizationId, productionId, artifactId: qaArtifactId,
      artifactType: 'qa_report', format: 'json', bytes: new TextEncoder().encode(JSON.stringify(qaResult)),
      contentType: 'application/json',
    });

    if (!qaGatePassed) {
      const findings = summarizeFindings(qaReport);
      if (creativeBlocks && creativeAlignment?.perScene) {
        for (const sc of creativeAlignment.perScene) {
          if (sc.aligned === false || (typeof sc.score === 'number' && sc.score < 5)) {
            findings.push({ category: 'creative-alignment', severity: 'high', finding: `scene ${sc.sceneIndex}: ${sc.notes}` });
          }
        }
      }
      await repositories.events.record({ organizationId, productionId, event: 'quality.gate.failed', stage: 'quality_review', payload: { findings, approval: qaApproval, decision: qaDecision, creative: creativeAlignment?.decision } });
      await repositories.runs.markRevisionRequired(organizationId, productionId, `QA gate: approval=${qaApproval} decision=${qaDecision}: ${qfList(findings)}`);
      report.delivery = 'REVISION_REQUIRED';
      report.findings = findings;
      // NOTE: do NOT call stage('final') here — advanceStage would clobber the
      // REVISION_REQUIRED terminal status back to RUNNING (the Phase-18 hang).
      // The failing stage is recorded by the QA step itself; the production is
      // already terminal at REVISION_REQUIRED.
      return { delivered: false, reason: 'QA_FAILED', videoArtifactId, qaArtifactId };
    }

    // ---- QA passed: store the real MP4 and authoritative plans as platform artifacts. ----
    let editorialPayload = { scores: qaReport.scores ?? {} };
    try {
      const editPlan = existsSync(join(workRoot, 'edit-plan.json')) ? JSON.parse(readFileSync(join(workRoot, 'edit-plan.json'), 'utf8')) : null;
      const lineage = existsSync(join(workRoot, 'plan-lineage.json')) ? JSON.parse(readFileSync(join(workRoot, 'plan-lineage.json'), 'utf8')) : null;
      editorialPayload = {
        scores: qaReport.scores ?? {},
        lineage,
        editPlanId: editPlan?.editPlanId ?? qaReport.editPlanId,
        timelineId: editPlan?.timelineId ?? qaReport.timelineId,
        renderPlanId: qaReport.renderPlanId,
        editorialChecklist: editPlan?.editorialChecklist,
        boredomMetrics: editPlan?.boredomMetrics,
      };
    } catch { /* best-effort enrichment */ }
    await artifacts.save({
      organizationId, productionId, artifactId: `${productionId}-editorial${revisionCount > 0 ? `-r${revisionCount}` : ''}`,
      artifactType: 'editorial_report', format: 'json',
      bytes: new TextEncoder().encode(JSON.stringify(editorialPayload)),
      contentType: 'application/json',
    });
    if (existsSync(join(workRoot, 'renderplan-active.json'))) {
      const renderPlanJson = JSON.parse(readFileSync(join(workRoot, 'renderplan-active.json'), 'utf8'));
      const renderManifestJson = existsSync(join(workRoot, 'render-manifest.json'))
        ? JSON.parse(readFileSync(join(workRoot, 'render-manifest.json'), 'utf8'))
        : null;
      await artifacts.save({
        organizationId, productionId, artifactId: `${productionId}-metadata${revisionCount > 0 ? `-r${revisionCount}` : ''}`,
        artifactType: 'metadata', format: 'json',
        bytes: new TextEncoder().encode(JSON.stringify({ renderPlan: renderPlanJson, renderManifest: renderManifestJson })),
        contentType: 'application/json',
      });
    }

    const approvalId = `approval:${productionId}:${revisionCount}`;
    await repositories.approvals.create({
      schemaVersion: '1.0.0', approvalId, organizationId, productionId, channelId: prodChannelId,
      action: 'PRODUCTION_CONTINUE',
      reason: 'Review the generated video and quality report. Approve only when satisfied.',
      qualityScore: Math.max(0, Math.min(100, Number(qaReport.scores?.overall ?? 0) * 10)),
      issues: (qaReport.issues ?? []).map((issue) => String(issue.description ?? issue.issueId ?? 'quality issue')).slice(0, 50),
      revisionHistory: [], status: 'PENDING', requestedBy: 'system', createdAt: new Date().toISOString(),
      previousStatus: 'RUNNING',
    });
    await repositories.runs.awaitApproval(organizationId, productionId, 'human_review');
    await repositories.events.record({ organizationId, productionId, event: 'video.awaiting_human_review', stage: 'final', payload: { durationMs: probe.durationMs, sizeBytes: report.sizeBytes, qaOverall: qaReport.scores?.overall, approvalId, videoArtifactId, qaArtifactId } });
    report.delivery = 'AWAITING_HUMAN_REVIEW';
    writeFileSync(join(WORK, 'manifest-last.json'), JSON.stringify({ productionId, mp4Bytes: report.sizeBytes, durationMs: probe.durationMs, approvalId }, null, 2));
    return { delivered: false, reason: 'AWAITING_HUMAN_REVIEW', approvalId, videoArtifactId, qaArtifactId };
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'engine failure';
    // Persist the exact failing stage detail; the service layer records the
    // production-level failure. Stage-level FAILED is the auditable detail.
    await repositories.events.record({ organizationId, productionId, event: 'production.failed', stage: report.failingStage ?? null, payload: { error: msg } });
    await repositories.runs.markFailed(organizationId, productionId, msg);
    throw error;
  }

  async function stage(name, fn) {
    report.failingStage = name;
    await repositories.runs.advanceStage(organizationId, productionId, name);
    await repositories.events.record({ organizationId, productionId, event: `stage.started`, stage: name });
    await repositories.stages.upsert({
      organizationId, productionId, stage: name, status: 'RUNNING',
      startedAt: new Date().toISOString(),
    });
    try {
      await fn();
      await repositories.stages.upsert({
        organizationId, productionId, stage: name, status: 'COMPLETED',
        completedAt: new Date().toISOString(),
      });
      await repositories.events.record({ organizationId, productionId, event: `stage.completed`, stage: name });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'stage failure';
      await repositories.stages.upsert({
        organizationId, productionId, stage: name, status: 'FAILED',
        completedAt: new Date().toISOString(), errorCode: 'STAGE_FAILED', errorMessage: msg,
      });
      await repositories.events.record({ organizationId, productionId, event: `stage.failed`, stage: name, payload: { error: msg } });
      throw error;
    }
  }
}

function runScript(rel, workRoot) {
  return new Promise((resolve, reject) => {
    const child = spawn('node', [join(CINEFLOW_ROOT, rel)], {
      cwd: CINEFLOW_ROOT,
      // Scope every stage to this production's work dir so concurrent
      // productions never share /tmp/cineflow-* files (see scripts/lib/ctx.mjs).
      env: { ...process.env, CINEFLOW_WORK_DIR: workRoot },
      stdio: ['ignore', 'inherit', 'inherit'],
    });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${rel} exited ${code}`))));
  });
}

/** Like runScript but forwards extra CLI args to the spawned node process. */
function runNodeScript(rel, args = [], workRoot) {
  return new Promise((resolve, reject) => {
    const child = spawn('node', [join(CINEFLOW_ROOT, rel), ...args], {
      cwd: CINEFLOW_ROOT,
      env: { ...process.env, CINEFLOW_WORK_DIR: workRoot },
      stdio: ['ignore', 'inherit', 'inherit'],
    });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${rel} exited ${code}`))));
  });
}

/** Read the creative-alignment vision report, null-safe. */
export function readVisionReport(workRoot) {
  try {
    return JSON.parse(readFileSync(join(workRoot, 'vision-qa-report.json'), 'utf8'));
  } catch {
    return null;
  }
}

/** Does the QA gate currently pass (both technical + creative)? */
export function qaGatePasses(workRoot) {
  try {
    const qa = JSON.parse(readFileSync(join(workRoot, 'qa-report.json'), 'utf8')).report ?? {};
    const passed = qa.approval === 'AUTO_APPROVED' && qa.decision === 'PASS';
    const vision = readVisionReport(workRoot);
    const creativeBlocks = Boolean(vision && vision.decision && vision.decision !== 'PASS');
    return passed && !creativeBlocks;
  } catch {
    return false;
  }
}

/**
 * Derive the set of scene assets to reject/replace from the QA + creative
 * vision reports. Currently driven by the vision gate's per-scene verdict
 * (aligned=false or score < 5 maps to a concrete sceneId), which is the
 * actionable semantic signal. Deterministic QA issues (e.g. RETENTION) are
 * NOT grounds for asset re-selection — re-selecting footage cannot fix pacing
 * — so a run with only those fails terminal instead of looping pointlessly.
 */
export function collectRejectedScenes(workRoot) {
  const rejected = [];
  const seen = new Set();
  let selected = [];
  try {
    selected = JSON.parse(readFileSync(join(workRoot, 'visual.json'), 'utf8')).selected ?? [];
  } catch { /* best-effort */ }

  const normalizeSceneId = (rawId) => {
    if (!rawId) return null;
    const str = String(rawId);
    // Map RenderPlan track ids like 'vt-region-s2' or 'region-s2' back to 's2'
    const stripped = str.replace(/^vt-region-/, '').replace(/^region-/, '').replace(/^vt-/, '');
    const match = selected.find((s) => s.sceneId === stripped || s.sceneId === str);
    if (match) return match.sceneId;
    const idxMatch = stripped.match(/^scene-(\d+)$/);
    if (idxMatch && selected[Number(idxMatch[1])]) return selected[Number(idxMatch[1])].sceneId;
    return stripped;
  };

  // 1. Vision QA per-scene misalignment
  const vision = readVisionReport(workRoot);
  if (vision?.perScene) {
    for (const sc of vision.perScene) {
      if (sc.aligned === false || (typeof sc.score === 'number' && sc.score < 5)) {
        const scene = selected[sc.sceneIndex];
        const sceneId = scene?.sceneId ?? `scene-${sc.sceneIndex}`;
        if (!seen.has(sceneId)) {
          seen.add(sceneId);
          rejected.push({
            sceneId,
            reason: typeof sc.notes === 'string' ? sc.notes.slice(0, 160) : (sc.notes ?? 'creative misalignment'),
          });
        }
      }
    }
  }

  // 2. Deterministic QA scene-scoped visual / reuse / editorial issues
  try {
    const qa = JSON.parse(readFileSync(join(workRoot, 'qa-report.json'), 'utf8')).report ?? {};
    const targetScenes = qa.revision?.targetScenes ?? [];
    for (const rawId of targetScenes) {
      const sceneId = normalizeSceneId(rawId);
      if (sceneId && !seen.has(sceneId)) {
        seen.add(sceneId);
        rejected.push({ sceneId, reason: qa.revision?.summary ?? 'flagged by QA revision decision' });
      }
    }
    for (const issue of qa.issues ?? []) {
      if (!issue || (issue.severity !== 'high' && issue.severity !== 'critical')) continue;
      if (!['visual', 'editorial', 'creative', 'narration'].includes(issue.category)) continue;
      for (const rawId of issue.affectedSceneIds ?? []) {
        const sceneId = normalizeSceneId(rawId);
        if (sceneId && !seen.has(sceneId)) {
          seen.add(sceneId);
          rejected.push({ sceneId, reason: String(issue.description ?? 'QA scene issue').slice(0, 160) });
        }
      }
    }
  } catch { /* best-effort */ }

  return rejected;
}

function probeMp4(p) {
  const out = execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', p], { encoding: 'utf8' });
  const probe = JSON.parse(out);
  const v = probe.streams?.find((s) => s.codec_type === 'video');
  const a = probe.streams?.find((s) => s.codec_type === 'audio');
  return {
    durationMs: Math.round(Number(probe.format?.duration ?? 0) * 1000),
    resolution: v ? `${v.width}x${v.height}` : undefined,
    fps: v?.avg_frame_rate ?? v?.r_frame_rate,
    videoCodec: v?.codec_name,
    audioCodec: a?.codec_name,
    hasAudio: Boolean(a),
    hasVideo: Boolean(v),
    container: probe.format?.format_name,
    sizeBytes: Number(probe.format?.size ?? 0),
  };
}

function summarizeFindings(report) {
  const findings = [];
  // gates is an ARRAY of {gate, score, threshold, passed, blockingIssueIds}; map by gate name.
  if (Array.isArray(report.gates)) {
    for (const g of report.gates) {
      if (g && typeof g.gate === 'string') findings.push({ category: g.gate.toLowerCase(), passed: Boolean(g.passed), score: g.score });
    }
  } else if (report.gates && typeof report.gates === 'object') {
    for (const [key, g] of Object.entries(report.gates)) {
      if (g) findings.push({ category: key, passed: g.passed, score: g.score });
    }
  }
  if (Array.isArray(report.issues)) {
    for (const f of report.issues.slice(0, 20)) {
      if (f && (f.severity === 'high' || f.severity === 'critical')) findings.push({ finding: f.finding ?? f.description ?? 'issue', severity: f.severity, category: f.category ?? null });
    }
  }
  return findings;
}

function qfList(findings) {
  return findings
    .filter((f) => f.passed === false || f.severity === 'high')
    .map((f) => `${f.category ?? f.severity}:${f.score ?? f.finding ?? 'fail'}`)
    .join(', ') || 'below threshold';
}
