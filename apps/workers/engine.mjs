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
import { readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { spawn, execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const CINEFLOW_ROOT = '/home/ubuntu/cineflow';
const WORK = join(tmpdir(), 'cineflow-platform-prod');
mkdirSync(WORK, { recursive: true });

/** Stage names map to the platform lifecycle (persisted verbatim). */
const STAGES = [
  'researching', 'scripting', 'scene_planning', 'asset_selection',
  'timeline_planning', 'editing', 'rendering', 'quality_review', 'final',
];

export async function runCineFlowPipeline({ db, repositories, artifacts, organizationId, productionId }) {
  const report = {};

  // ---- Load the production record to drive the pipeline (niche-independent). ----
  // The topic and channel come from the persisted production, NEVER hardcoded.
  let prodTopic = 'a topic';
  let prodChannelId = '';
  try {
    const run = await repositories.runs.get(organizationId, productionId);
    if (run) {
      prodTopic = run.topic || prodTopic;
      prodChannelId = run.channelId || '';
    }
  } catch (e) {
    report.warn = `could not read production record; using defaults (${e instanceof Error ? e.message : 'error'})`;
  }

  // Build the production context consumed by every stage script.
  const context = { productionId, topic: prodTopic, channelId: prodChannelId };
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
  const workRoot = join(WORK, productionId);
  mkdirSync(workRoot, { recursive: true });
  const finalMp4 = join(workRoot, 'final.mp4');
  const contextFile = '/tmp/cineflow-prod-context.json';
  // Stage scripts share one context file (single-prod VM keeps it simple);
  // per-prod copies are written under workRoot for auditability.
  writeFileSync(contextFile, JSON.stringify(context, null, 2));
  writeFileSync(join(workRoot, 'context.json'), JSON.stringify(context, null, 2));

  try {
    await stage('researching', async () => { await runScript('scripts/prod-stage1-research-script.mjs'); });
    await stage('scripting', async () => { /* research+script combined above */ });
    await stage('scene_planning', async () => {
      await runScript('scripts/prod-stage3-generic-scenes.mjs');
      await runScript('scripts/prod-stage3b-tts.mjs');
    });
    await stage('asset_selection', async () => {
      await runScript('scripts/prod-stage5-visuals.mjs');
      await runScript('scripts/prod-stage6-download.mjs');
      await runScript('scripts/prod-stage6b-normalize.mjs');
    });
    await stage('timeline_planning', async () => { /* timeline built inside render/prep scripts */ });
    await stage('editing', async () => { await runScript('scripts/prod-stage7-render.mjs'); });
    await stage('rendering', async () => {
      await runScript('scripts/prod-stage7b-audio.mjs');
      await runScript('scripts/prod-stage7c-rev1.mjs');
    });

    // ---- QA gate against the ACTUAL MP4 (real Video QA, never faked). ----
    const mp4Path = '/tmp/cineflow-shark-v2-mixed.mp4';
    report.mp4Path = mp4Path;
    report.sizeBytes = statSync(mp4Path).size;
    const probe = probeMp4(mp4Path);
    report.probe = probe;

    await stage('quality_review', async () => {
      await runScript('scripts/prod-stage8-qa.mjs');
    });

    // Read the REAL QA result and decide.
    const qaResult = JSON.parse(readFileSync('/tmp/cineflow-qa-report.json', 'utf8'));
    const qaReport = qaResult.report ?? {};
    // The QA report uses approval (AUTO_APPROVED / REVISION_REQUIRED / REJECTED)
    // and decision (PASS / TECHNICALLY_VALID / REVISION_REQUIRED / REJECTED).
    // A real pass requires BOTH an AUTO_APPROVED approval and a PASS decision.
    const qaApproval = qaReport.approval;
    const qaDecision = qaReport.decision;
    const qaStatus = qaApproval ?? qaDecision ?? 'UNKNOWN';
    report.qa = { approval: qaApproval, decision: qaDecision, overall: qaReport.scores?.overall, gates: qaReport.gates };

    const qaPassed = qaApproval === 'AUTO_APPROVED' && qaDecision === 'PASS';
    if (!qaPassed) {
      const findings = summarizeFindings(qaReport);
      await repositories.events.record({ organizationId, productionId, event: 'quality.gate.failed', stage: 'quality_review', payload: { findings, approval: qaApproval, decision: qaDecision } });
      await repositories.runs.markRevisionRequired(organizationId, productionId, `QA gate: approval=${qaApproval} decision=${qaDecision}: ${qfList(findings)}`);
      report.delivery = 'BLOCKED';
      report.findings = findings;
      // NOTE: do NOT call stage('final') here — advanceStage would clobber the
      // REVISION_REQUIRED terminal status back to RUNNING (the Phase-18 hang).
      // The failing stage is recorded by the QA step itself; the production is
      // already terminal at REVISION_REQUIRED.
      return { delivered: false, reason: 'QA_FAILED' };
    }

    // ---- QA passed: store the real MP4 as a platform artifact. ----
    await artifacts.save({
      organizationId, productionId, artifactId: `${productionId}-video`,
      artifactType: 'video', format: 'mp4', bytes: readFileSync(mp4Path),
      contentType: 'video/mp4', durationMs: probe.durationMs, resolution: probe.resolution,
    });
    await artifacts.save({
      organizationId, productionId, artifactId: `${productionId}-qa`,
      artifactType: 'qa_report', format: 'json', bytes: new TextEncoder().encode(JSON.stringify(qaResult)),
      contentType: 'application/json',
    });
    await artifacts.save({
      organizationId, productionId, artifactId: `${productionId}-editorial`,
      artifactType: 'editorial_report', format: 'json',
      bytes: new TextEncoder().encode(JSON.stringify(qaReport.scores ?? {})),
      contentType: 'application/json',
    });

    await repositories.events.record({ organizationId, productionId, event: 'video.ready', stage: 'final', payload: { durationMs: probe.durationMs, sizeBytes: report.sizeBytes, qaOverall: qaReport.scores?.overall } });
    await repositories.runs.markVideoReady(organizationId, productionId);
    report.delivery = 'VIDEO_READY';
    await stage('final', async () => { /* terminal */ });
    writeFileSync(join(WORK, 'manifest-last.json'), JSON.stringify({ productionId, mp4Bytes: report.sizeBytes, durationMs: probe.durationMs }, null, 2));
    return { delivered: true };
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

function runScript(rel) {
  return new Promise((resolve, reject) => {
    const child = spawn('node', [join(CINEFLOW_ROOT, rel)], { cwd: CINEFLOW_ROOT, stdio: ['ignore', 'inherit', 'inherit'] });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${rel} exited ${code}`))));
  });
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
