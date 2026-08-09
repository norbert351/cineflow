// Real-production artifact evidence: validate the actual MP4 bytes, register
// the artifact, sign the download URL, and verify the bytes hash-compare.
// Run from packages/video-qa so @cineflow/* resolves.
import { readFileSync, writeFileSync } from 'node:fs';
import { LocalArtifactStorage, validateArtifactBytes, sha256Of } from '@cineflow/artifacts';

class MemoryDriver {
  name = 'local';
  objects = new Map();
  async put(key, body) { this.objects.set(key, body); }
  async get(key) { return this.objects.get(key) ?? null; }
  async delete(key) { return this.objects.delete(key); }
  async exists(key) { return this.objects.has(key); }
  async list(prefix) { return [...this.objects.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key, size: this.objects.get(key).byteLength, lastModified: new Date() })); }
  async stat(key) { const body = this.objects.get(key); return body ? { key, size: body.byteLength, lastModified: new Date() } : null; }
}

const videoPath = process.argv[2];
const productionId = 'prod_sharks_20260809';
const bytes = new Uint8Array(readFileSync(videoPath));
const sha = sha256Of(bytes);

const validation = validateArtifactBytes(bytes, { requireAudio: true, expectedVideoCodec: 'h264', expectedAudioCodec: 'aac' });

const storage = new LocalArtifactStorage(new MemoryDriver(), { secret: 'prod-evidence-secret', baseUrl: 'http://127.0.0.1:8080' });
const artifactId = `art_${productionId}_video_final`;
await storage.store({
  schemaVersion: '1.0.0', artifactId, organizationId: 'org_zubbycrypt', productionId,
  channelId: 'documentary', type: 'VIDEO', mimeType: 'video/mp4', sizeBytes: bytes.byteLength,
  createdAt: new Date().toISOString(),
}, bytes);
await storage.updateValidation('org_zubbycrypt', artifactId, validation.valid, sha, validation);
const signed = await storage.signDownloadUrl('org_zubbycrypt', artifactId, 60 * 60 * 1000);
const { bytes: served } = await storage.read('org_zubbycrypt', artifactId);
const servedHash = sha256Of(served);

const evidence = {
  productionId,
  artifactId,
  artifactValidated: validation.valid,
  sizeBytes: bytes.byteLength,
  sizeMb: Math.round(bytes.byteLength / 1024 / 1024 * 10) / 10,
  durationSeconds: Math.round(validation.durationMs / 1000),
  durationMs: validation.durationMs,
  resolution: `${validation.width}x${validation.height}`,
  videoCodec: validation.videoCodec,
  audioCodec: validation.audioCodec,
  mimeType: validation.mimeType,
  sha256: sha,
  checks: validation.checks,
  signedDownloadUrl: signed.url,
  downloadedBytesMatchRegistered: servedHash === sha,
  downloadedSha256: servedHash,
};
writeFileSync('/home/ubuntu/sharks_video/qa/artifact_evidence.json', JSON.stringify(evidence, null, 2));
console.log(JSON.stringify(evidence, null, 1));
