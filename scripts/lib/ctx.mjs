// CineFlow stage context helpers.
//
// Every production stage reads and writes artifacts through THIS module so a
// single run is fully scoped to one work directory (no two productions can
// clobber each other's /tmp/cineflow-* files). The engine sets
// CINEFLOW_WORK_DIR to a per-production directory before spawning each stage
// script; scripts fall back to a fixed directory for standalone use.
//
// `ctx(name)` resolves a relative artifact name (e.g. 'narration.json',
// 'final.mp4') into this production's work directory:
//   import { ctx } from './lib/ctx.mjs';
//   const plan = JSON.parse(readFileSync(ctx('script.json'), 'utf8'));
//     ... writeFileSync(ctx('renderplan.json'), JSON.stringify(plan, null, 2));
import { join, isAbsolute, resolve } from 'node:path';
import { mkdirSync } from 'node:fs';

const raw = process.env.CINEFLOW_WORK_DIR ?? '/tmp/cineflow';
export const WORK_DIR = isAbsolute(raw) ? raw : resolve(raw);
export const WORK_ROOT = WORK_DIR;

mkdirSync(WORK_DIR, { recursive: true });

/** Resolve a stage artifact filename into this production's work directory. */
export function ctx(name) {
  return join(WORK_DIR, name);
}