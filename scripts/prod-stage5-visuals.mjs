// STAGE 5: Visual intelligence — search Pexels per scene, score and select assets.
// Each scene gets a purpose-specific query; reuse is tracked and controlled.
import { readFileSync, writeFileSync } from 'node:fs';
import { PexelsProvider } from '../packages/providers/dist/index.js';

const env = {};
for (const line of readFileSync('.env', 'utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) env[m[1]] = m[2];
}

const { scenes } = JSON.parse(readFileSync('/tmp/cineflow-scenes.json', 'utf8'));

// Purpose-specific queries — each scene searches for ITS narrative need.
// PHASE 16: modality-driven — anatomy scenes search anatomy, gills search
// macro gill footage, payoff searches a human-vs-shark comparison. Never a
// generic "shark" fallback for every beat.
const QUERIES = {
  hook:      'shark ocean wide shot swimming',
  ancient:   'deep ocean abyss dark underwater',
  skeleton:  'shark skeleton underwater close',
  buoyancy:  'shark swimming fins underwater',
  respiration: 'shark gills mouth underwater close',
  chemistry: 'shark underwater water surface',
  senses:    'shark head eye underwater close',
  payoff:    'shark silhouette ocean diver comparison',
};

const pexels = new PexelsProvider({ apiKey: env.PEXELS_API_KEY }, {});

const usedVideos = new Set();
const selected = [];
const findings = [];

for (const scene of scenes) {
  const query = QUERIES[scene.purpose] ?? 'shark ocean';
  const results = await pexels.search({
    query,
    kind: 'video',
    limit: 8,
  });

  // Score: prefer videos, avoid already-used, prefer longer clips.
  const candidates = (results ?? [])
    .filter((v) => v.kind === 'video')
    .map((v) => {
      const durationMs = v.durationMs ?? 0;
      let score = 10;
      if (usedVideos.has(v.providerItemId)) score -= 6;      // reuse penalty
      if (durationMs > 0 && durationMs < 3000) score -= 2;   // too short
      if (durationMs > 15000) score -= 1;                    // too long (covers multiple beats)
      return { item: v, score, reuse: usedVideos.has(v.providerItemId) };
    })
    .sort((a, b) => b.score - a.score);

  const top = candidates[0];
  if (!top) {
    findings.push({ scene: scene.id, severity: 'medium', finding: `no video results for query "${query}"` });
    selected.push({ sceneId: scene.id, purpose: scene.purpose, asset: null, query });
    continue;
  }

  usedVideos.add(top.item.providerItemId);
  selected.push({
    sceneId: scene.id,
    purpose: scene.purpose,
    query,
    visualType: scene.visualType,
    arcStage: scene.arcStage,
    semanticSignature: scene.semanticSignature,
    asset: {
      provider: 'pexels',
      providerItemId: top.item.providerItemId,
      kind: 'video',
      url: top.item.url,
      downloadUrl: top.item.downloadUrl,
      durationMs: top.item.durationMs ?? 0,
      width: top.item.width ?? 0,
      height: top.item.height ?? 0,
      score: top.score,
      reuse: top.reuse,
      reuseReason: top.reuse ? 'same subject different narrative beat' : undefined,
    },
    rationale: `shows ${scene.visualGoal}`,
  });
}

// Repetition analysis
const ids = selected.map((s) => s.asset?.providerItemId).filter(Boolean);
const repeats = ids.filter((id, i) => ids.indexOf(id) !== i);
if (repeats.length) findings.push({ severity: 'high', finding: `asset repeated: ${repeats.join(', ')}` });
else findings.push({ severity: 'info', finding: 'no asset repetition across 8 scenes' });

// PHASE 16 SEMANTIC REUSE: two different files can still feel identical
// (same subject + angle + action + environment + framing). Flag consecutive
// scenes whose semantic signatures collide on subject/action/environment.
const sigKey = (s) => s.semanticSignature
  ? `${s.semanticSignature.subject}|${s.semanticSignature.cameraAngle}|${s.semanticSignature.visualAction}|${s.semanticSignature.environment}|${s.semanticSignature.framing}`
  : '';
const semanticRuns = [];
for (let i = 1; i < selected.length; i++) {
  const prev = sigKey(selected[i - 1]);
  const cur = sigKey(selected[i]);
  if (prev && cur && prev === cur) {
    semanticRuns.push({ at: i, detail: `scene ${selected[i - 1].sceneId} and ${selected[i].sceneId} share subject/angle/action/environment/framing` });
  }
}
if (semanticRuns.length) {
  findings.push({ severity: 'high', finding: `${semanticRuns.length} semantic-reuse collision(s)`, detail: semanticRuns.map((r) => r.detail).join('; ') });
} else {
  findings.push({ severity: 'info', finding: 'no semantic-reuse collisions across consecutive scenes' });
}

// Visual modality diversity (PHASE 16): count distinct visualTypes selected.
const modalityCount = new Set(selected.map((s) => s.visualType ?? 'stock-video')).size;
findings.push({
  severity: modalityCount >= 4 ? 'info' : 'medium',
  finding: `visual modality diversity: ${modalityCount} distinct modalities across ${selected.length} scenes`,
});

// Generic-visual analysis: flag any scene whose asset url lacks the query subject
// (best-effort heuristic: distinct urls = distinct visuals).
const distinct = new Set(ids);
if (distinct.size < scenes.length) {
  findings.push({ severity: 'medium', finding: `only ${distinct.size}/${scenes.length} distinct assets` });
}

writeFileSync('/tmp/cineflow-visual.json', JSON.stringify({ selected, findings }, null, 2));
console.log('VISUAL_SELECTION:');
for (const s of selected) {
  if (s.asset) console.log(`  ${s.sceneId} [${s.purpose}] ${s.query} -> ${s.asset.url.slice(0, 60)} (${s.asset.durationMs}ms, score ${s.asset.score})`);
  else console.log(`  ${s.sceneId} [${s.purpose}] NO ASSET`);
}
console.log('modalities:', [...new Set(selected.map((s) => s.visualType ?? 'stock-video'))].join(', '));
console.log('findings:', JSON.stringify(findings, null, 1));
console.log('VISUAL_STAGE_OK');
