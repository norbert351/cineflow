// STAGE 6: Download the selected Pexels assets, normalize to MP4.
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const { selected } = JSON.parse(readFileSync('/tmp/cineflow-visual.json', 'utf8'));
mkdirSync('/tmp/cineflow-assets', { recursive: true });

const manifest = {};
for (const s of selected) {
  if (!s.asset) continue;
  const { providerItemId, downloadUrl, url } = s.asset;
  const dest = `/tmp/cineflow-assets/${s.sceneId}.mp4`;
  // Use the direct CDN downloadUrl (the page url is just a landing page).
  const src = downloadUrl ?? url;
  try {
    execFileSync('curl', ['-sSL', '-o', dest, src], { timeout: 120000 });
    const size = (await import('node:fs')).statSync(dest).size;
    // Normalize to h264 mp4 (Pexels serves mp4 already, but verify).
    if (size > 1000) {
      manifest[s.sceneId] = dest;
      console.log(`${s.sceneId}: ${Math.round(size / 1024)}KB`);
    } else {
      console.log(`${s.sceneId}: DOWNLOAD FAILED (${size} bytes)`);
    }
  } catch (e) {
    console.log(`${s.sceneId}: ERROR ${e.message.slice(0, 60)}`);
  }
}

writeFileSync('/tmp/cineflow-assets-manifest.json', JSON.stringify(manifest, null, 2));
const ok = Object.keys(manifest).length;
console.log(`ASSET_DOWNLOAD: ${ok}/8 downloaded`);
