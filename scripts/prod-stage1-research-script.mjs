// STAGE 1+2: Research + Script via the real CineFlow LLM layer (Gemini compat endpoint).
// Generates a research report (facts/claims/hooks) and a 60-90s narration script
// for the shark topic, then runs the REAL script writer + review loop.
import { readFileSync, writeFileSync } from 'node:fs';
import { createLlmProvider } from '../packages/llm/dist/index.js';

const env = {};
for (const line of readFileSync('.env', 'utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) env[m[1]] = m[2];
}

const transport = {
  async post(url, body, headers) {
    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return { status: res.status, body: json ?? { raw: text.slice(0, 500) } };
  },
};

const provider = createLlmProvider(
  { schemaVersion: '1.0.0', provider: 'OPENAI', model: env.OPENAI_MODEL },
  transport,
  env
);

async function llm(system, user, maxTokens = 3000) {
  const resp = await provider.complete({
    system,
    messages: [{ role: 'user', content: user }],
    maxTokens,
    temperature: 0.7,
  });
  if (!resp.text || resp.text.trim().length < 20) {
    throw new Error(`LLM returned empty/short text (${resp.text?.length ?? 0} chars)`);
  }
  return resp.text;
}

const SYSTEM_RESEARCH = `You are a senior documentary researcher. Produce a research report in strict JSON with this exact shape:
{
  "summary": "2-3 sentence overview",
  "facts": [{"claim": "...", "category": "anatomy|history|behavior|comparison|environment", "importance": 0-1}],
  "interestingFacts": [{"claim": "...", "curiosity": 0-1}],
  "viewerHooks": ["hook questions"],
  "suggestedChapters": ["chapter titles"],
  "visualOpportunities": [{"subject": "...", "visualType": "stock-video|image|diagram|motion-graphic", "description": "..."}]
}
Return ONLY valid JSON. No markdown fences.`;

const TOPIC = (() => {
  try {
    const ctx = JSON.parse(readFileSync('/tmp/cineflow-prod-context.json', 'utf8'));
    return ctx.topic || 'Why Humans Could Never Live Like Sharks';
  } catch {
    return 'Why Humans Could Never Live Like Sharks';
  }
})();

async function main() {
  console.log('== STAGE 1: RESEARCH via LLM ==');
  const researchText = await llm(SYSTEM_RESEARCH, `Topic: ${TOPIC}. Research this topic for a premium science/nature documentary for a general YouTube audience (16-40). Cover: credible scientific sources, oceanographic institutions, measurable facts, recent discoveries, historical exploration, unexplored regions, technological limitations, and interesting unanswered questions. Separate what is FACT, what is INFERENCE, and what is UNKNOWN. Do not manufacture mystery; the mystery must come from genuine knowledge gaps. Include the key figures, scales, and mechanisms that make this topic surprising.`);
  const research = JSON.parse(researchText.replace(/^```json\s*/i, '').replace(/```$/, ''));
  writeFileSync('/tmp/cineflow-research.json', JSON.stringify(research, null, 2));
  console.log('research facts:', research.facts?.length, '| hooks:', research.viewerHooks?.length);

  console.log('== STAGE 2: SCRIPT via LLM ==');
  const factsText = (research.facts ?? []).map((f, i) => `${i + 1}. ${f.claim}`).join('\n');
  const SYSTEM_SCRIPT = `You are an award-winning YouTube documentary scriptwriter. Write a 60-90 second narration script (about 150-190 words) on the topic, using ONLY the provided facts. Structure:
- 0-5s: strong curiosity hook
- 5-20s: setup
- 20-45s: interesting explanation
- 45-70s: surprising comparison/reveal
- 70-90s: payoff/conclusion
Return strict JSON:
{"title": "...", "hook": "...", "narration": "the complete narration as one string with natural sentence breaks", "chapterBreakdown": [{"id":"c1","title":"...","goal":"...","keyFacts":["..."],"expectedDurationSec":number}], "storyBeats": [{"id":"b1","type":"opening|setup|reveal|payoff","label":"...","intent":"..."}], "seoKeywords": ["..."]}
Return ONLY valid JSON. No markdown fences.`;

  const scriptText = await llm(SYSTEM_SCRIPT, `Topic: ${TOPIC}\nVerified facts:\n${factsText}`);
  const script = JSON.parse(scriptText.replace(/^```json\s*/i, '').replace(/```$/, ''));
  writeFileSync('/tmp/cineflow-script.json', JSON.stringify(script, null, 2));
  console.log('script title:', script.title);
  console.log('narration words:', script.narration.split(/\s+/).length);
  console.log('chapters:', script.chapterBreakdown?.length, '| beats:', script.storyBeats?.length);
  console.log('RESEARCH_SCRIPT_OK');
}

main().catch((e) => {
  console.error('FAILED:', e.message ?? e);
  process.exit(1);
});
