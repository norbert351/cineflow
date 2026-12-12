import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { basename, extname, join, relative, resolve, sep } from 'node:path';

const AUDIO_EXTENSIONS = new Set(['.wav', '.mp3', '.ogg', '.flac', '.m4a', '.aiff', '.aif', '.aac']);
const MANIFEST_NAME = '.cineflow-sfx-library.json';

async function readManifest(libraryDirectory) {
  const manifestPath = join(resolve(libraryDirectory), MANIFEST_NAME);
  let manifest;
  try { manifest = JSON.parse(await readFile(manifestPath, 'utf8')); }
  catch { throw new Error(`Sound library is not configured. Run pnpm sfx:setup after downloading the library and accepting its licence. Expected ${MANIFEST_NAME} in ${resolve(libraryDirectory)}.`); }
  if (manifest?.schemaVersion !== '1.0.0' || manifest?.licenseAccepted !== true || !manifest?.licenseName || !manifest?.licenseUrl) {
    throw new Error('Sound library licence manifest is invalid or has not been accepted.');
  }
  return manifest;
}

async function walkAudioFiles(root, directory = root) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walkAudioFiles(root, path));
    else if (entry.isFile() && AUDIO_EXTENSIONS.has(extname(entry.name).toLowerCase())) files.push(path);
  }
  return files;
}

function soundIdFor(relativePath) {
  return createHash('sha256').update(relativePath.split(sep).join('/')).digest('hex').slice(0, 20);
}

async function readOptionalMetadata(filePath) {
  try { return JSON.parse(await readFile(`${filePath}.json`, 'utf8')); }
  catch { return {}; }
}

async function buildCatalog(libraryDirectory) {
  const root = resolve(libraryDirectory);
  const manifest = await readManifest(root);
  let files;
  try { files = await walkAudioFiles(root); }
  catch (error) {
    if (error?.code === 'ENOENT') throw new Error(`Sound library folder not found: ${root}. Download and extract your licensed sound pack into this folder.`);
    throw error;
  }
  const catalog = [];
  for (const filePath of files) {
    const info = await stat(filePath);
    const relativePath = relative(root, filePath);
    const metadata = await readOptionalMetadata(filePath);
    const folder = relativePath.split(sep).slice(0, -1).join(' ');
    const fileName = basename(filePath, extname(filePath));
    const title = String(metadata.title ?? fileName).replace(/[_-]+/g, ' ').trim();
    const tags = Array.isArray(metadata.tags) ? metadata.tags.map(String) : [];
    catalog.push({
      soundId: soundIdFor(relativePath), title, relativePath,
      format: extname(filePath).slice(1).toLowerCase(), sizeBytes: info.size,
      durationMs: Number.isFinite(metadata.durationMs) ? Number(metadata.durationMs) : undefined,
      category: String(metadata.category ?? (folder || 'uncategorized')),
      tags, searchText: [title, fileName, folder, ...tags].join(' ').toLowerCase(),
      licenseName: manifest.licenseName, licenseUrl: manifest.licenseUrl,
      sourceUrl: manifest.sourceUrl, attributionRequired: manifest.attributionRequired === true,
    });
  }
  return { root, manifest, catalog };
}

export async function searchLocalSoundEffects({ libraryDirectory, query, limit = 20 }) {
  const { catalog } = await buildCatalog(libraryDirectory);
  const tokens = String(query ?? '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const ranked = catalog.map((item) => ({
    item,
    score: tokens.reduce((total, token) => total + (item.searchText.includes(token) ? (item.title.toLowerCase().includes(token) ? 3 : 1) : 0), 0),
  })).filter(({ score }) => tokens.length === 0 || score > 0)
    .sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title))
    .slice(0, Math.max(1, Math.min(50, Number(limit) || 20)));
  return ranked.map(({ item, score }) => ({
    provider: 'local-library', soundId: item.soundId, kind: 'sfx',
    title: item.title, category: item.category, tags: item.tags,
    format: item.format, sizeBytes: item.sizeBytes, durationMs: item.durationMs,
    score: Math.min(10, score * 2), licenseName: item.licenseName,
    licenseUrl: item.licenseUrl, sourceUrl: item.sourceUrl,
    attributionRequired: item.attributionRequired,
  }));
}

export async function importLocalSoundEffect({ libraryDirectory, assetDirectory, soundId, startMs, sceneId }) {
  if (!Number.isSafeInteger(startMs) || startMs < 0) throw new Error('startMs must be a non-negative integer');
  const { root, manifest, catalog } = await buildCatalog(libraryDirectory);
  const item = catalog.find((candidate) => candidate.soundId === soundId);
  if (!item) throw new Error('Sound effect was not found in the configured local library. Search again and use a returned soundId.');
  const sourcePath = resolve(root, item.relativePath);
  if (!sourcePath.startsWith(root + sep)) throw new Error('Invalid sound library path');
  const assetRef = `sfx:local-${item.soundId}`;
  const safeName = assetRef.replace(/[^a-zA-Z0-9_-]/g, '_');
  const extension = extname(sourcePath).toLowerCase();
  const targetDirectory = resolve(assetDirectory);
  const targetPath = join(targetDirectory, `${safeName}${extension}`);
  await mkdir(targetDirectory, { recursive: true });
  await copyFile(sourcePath, targetPath);
  let durationMs = item.durationMs;
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    try {
      const raw = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', sourcePath], { encoding: 'utf8', timeout: 15000 }).trim();
      durationMs = Math.max(1, Math.round(Number(raw) * 1000));
    } catch {
      throw new Error('Could not read this sound effect duration. Install ffprobe or add durationMs to its adjacent .json metadata file.');
    }
  }
  await writeFile(join(targetDirectory, `${safeName}.json`), JSON.stringify({
    assetRef, soundId: item.soundId, provider: 'local-library',
    sourceName: item.relativePath, sourceUrl: manifest.sourceUrl,
    licenseName: manifest.licenseName, licenseUrl: manifest.licenseUrl,
    attributionRequired: manifest.attributionRequired === true, importedAt: new Date().toISOString(),
  }, null, 2));
  const endMs = startMs + durationMs;
  return {
    assetRef, title: item.title, format: item.format, durationMs,
    licenseName: manifest.licenseName, licenseUrl: manifest.licenseUrl,
    attributionRequired: manifest.attributionRequired === true,
    timelineSyncEntry: {
      id: `local-sfx-${item.soundId}`, kind: 'sfx',
      ...(sceneId ? { sceneId } : {}), startMs, endMs, ref: assetRef, label: item.title,
    },
    instruction: 'Add timelineSyncEntry to timeline.synchronization.sfx. The canonical renderer resolves the imported local file from CINEFLOW_SFX_DIR. Use the sound only synchronized in the licensed project. Do not distribute the source sound file separately.',
  };
}
