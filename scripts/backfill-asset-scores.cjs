/* Add the professional-editor relevance axes to every AssetScore literal.
 * Pattern: narrationMatch: <n>,  ->  narrationMatch: <n>, semanticRelevance: <n>,
 * narrationAlignment: <n>, storyImportance: 8, novelty: 8, temporalFit: 8,
 * ONLY when the object also has a visualQuality key (asset score shape). */
const fs = require('fs');
const pathMod = require('path');

const files = [
  'packages/editing/src/editing.spec.ts',
  'packages/attention/src/attention.spec.ts',
  'packages/orchestration/src/__tests__/fixtures.ts',
  'packages/timeline/src/timeline.spec.ts',
  'packages/sequencing/src/sequencer.spec.ts',
  'packages/cues/src/cues.spec.ts',
  'packages/shared/src/contracts/visual-platform.spec.ts',
  'packages/synchronization/src/sync.spec.ts',
  'packages/effects-plan/src/effects.spec.ts',
];

const insertAfter = (text, match, insertion) => {
  return text.replace(match, (full) => full + insertion);
};

for (const f of files) {
  const path = pathMod.resolve(__dirname, '..', f);
  let text = fs.readFileSync(path, 'utf8');
  // narrationMatch: <n>,  (capture the number)
  const re = /(narrationMatch:\s*)(\d+)(,)/g;
  const matches = [];
  let m;
  while ((m = re.exec(text)) !== null) matches.push(m);
  // Only rewrite score literals that also carry visualQuality in the same object:
  // filter matches whose following 200 chars contain 'visualQuality'.
  let changed = 0;
  // process from the end so indexes stay valid
  for (let i = matches.length - 1; i >= 0; i--) {
    const match = matches[i];
    const window = text.slice(match.index, match.index + 200);
    if (!/visualQuality/.test(window)) continue;
    const val = match[2];
    const insert =
      match[1] + val + ',' + match[3] +
      ' semanticRelevance: ' + val + ', narrationAlignment: ' + val +
      ', storyImportance: 8, novelty: 8, temporalFit: 8,';
    // preserve original number formatting
    const original = match[0];
    text = text.slice(0, match.index) + insert + text.slice(match.index + original.length);
    changed += 1;
  }
  fs.writeFileSync(path, text);
  console.log(`${f}: ${changed} asset score(s) updated`);
}
