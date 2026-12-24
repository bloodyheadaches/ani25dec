#!/usr/bin/env node
/**
 * Runs before the manifest script. If dependencies haven't been installed
 * (fresh unzip, copied project folder, deleted node_modules...), installs
 * them instead of failing with a cryptic "Cannot find package 'sharp'".
 */
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const needed = ['sharp', 'vite', 'pixi.js', 'heic-convert', 'fluent-ffmpeg'];
const missing = needed.filter((pkg) => !existsSync(path.join(ROOT, 'node_modules', pkg)));

if (missing.length > 0) {
  console.log(`[preflight] Faltan dependencias (${missing.join(', ')}). Ejecutando "npm install"...\n`);
  const result = spawnSync('npm', ['install', '--no-audit', '--no-fund'], {
    cwd: ROOT,
    stdio: 'inherit',
    shell: process.platform === 'win32'
  });
  if (result.status !== 0) {
    console.error('\n[preflight] "npm install" falló. Revisá el error de arriba y volvé a intentar.');
    process.exit(result.status ?? 1);
  }
  console.log('\n[preflight] Dependencias instaladas.\n');
}
