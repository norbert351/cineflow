#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';

const args = process.argv.slice(2);
const valueAfter = (flag, fallback) => {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : fallback;
};
if (!args.includes('--accept-sonniss-license')) {
  process.stderr.write('Read https://sonniss.com/gdc-bundle-license/ and download the bundle from https://gdc.sonniss.com/.\nAfter accepting the licence, rerun with --accept-sonniss-license.\n');
  process.exit(1);
}
const directory = resolve(valueAfter('--directory', 'assets/sfx-library'));
await mkdir(directory, { recursive: true });
const manifest = {
  schemaVersion: '1.0.0',
  library: 'Sonniss GDC Game Audio Bundle',
  licenseName: 'Sonniss GDC Game Audio Bundle License v2.0',
  licenseUrl: 'https://sonniss.com/gdc-bundle-license/',
  sourceUrl: 'https://gdc.sonniss.com/',
  licenseAccepted: true,
  acceptedAt: new Date().toISOString(),
  restrictions: { synchronizedProjectUseOnly: true, standaloneRedistribution: false, aiTraining: false },
};
try {
  await writeFile(join(directory, '.cineflow-sfx-library.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
} catch (error) {
  if (error.code === 'EEXIST') throw new Error('A sound-library licence manifest already exists. Review it before replacing it.');
  throw error;
}
process.stdout.write(`Sonniss GDC licence manifest created in ${directory}. Extract the bundle audio files into this directory.\n`);
