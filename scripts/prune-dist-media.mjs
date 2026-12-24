#!/usr/bin/env node
/**
 * Runs after `vite build`. Vite copies the entire `public/` folder verbatim
 * into `dist/`, including source files the app itself never references
 * once a browser-safe replacement exists (a HEIC photo once it has a
 * converted .jpg, or a video once it has a transcoded web-safe .mp4).
 * Shipping both doubles storage/bandwidth for what might be a large photo
 * collection, so this trims the redundant originals from the *build
 * output only* — the real files in public/photos/originals/ are untouched.
 */
import { readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');
const MANIFEST_PATH = path.join(ROOT, 'src', 'generated', 'photo-manifest.json');

async function main() {
  const manifestRaw = await readFile(MANIFEST_PATH, 'utf-8').catch(() => null);
  if (!manifestRaw) {
    console.warn('[prune] No se encontró el manifiesto, se omite la limpieza.');
    return;
  }
  const manifest = JSON.parse(manifestRaw);

  let removed = 0;
  let savedBytes = 0;

  for (const photo of manifest.photos) {
    const rawOriginalRelative = `photos/originals/${photo.filename}`;
    const hasReplacement = photo.original !== rawOriginalRelative;
    if (!hasReplacement) continue; // this file IS the one being served, keep it

    const rawOriginalPath = path.join(DIST_DIR, rawOriginalRelative);
    try {
      const info = await stat(rawOriginalPath);
      await rm(rawOriginalPath, { force: true });
      removed++;
      savedBytes += info.size;
    } catch {
      // Already absent — nothing to do.
    }
  }

  if (removed > 0) {
    const savedMb = (savedBytes / (1024 * 1024)).toFixed(1);
    console.log(`[prune] Se quitaron ${removed} archivo(s) originales redundantes del build (~${savedMb} MB ahorrados).`);
  }
}

main().catch((err) => {
  console.error('[prune] Error:', err);
  process.exitCode = 1;
});
