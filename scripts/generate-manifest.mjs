#!/usr/bin/env node
/**
 * Build-time media discovery.
 *
 * Reads every photo AND video in `public/photos/originals/`, generates a
 * small, compressed thumbnail for each one in `public/photos/thumbs/` (used
 * by the GPU tree composition — videos get a thumbnail too, extracted as a
 * still frame), and writes a manifest describing every item (id, paths,
 * dimensions, average color, media type, duration) to
 * `src/generated/photo-manifest.json`.
 *
 * It also handles two formats browsers can't display directly:
 *  - HEIC/HEIF photos (the default format for iPhone photos) are converted
 *    to a JPEG copy in `public/photos/converted/`, used for both the
 *    thumbnail and the full-screen viewer.
 *  - Videos not already in a browser-safe H.264/AAC MP4 are transcoded to
 *    one in `public/photos/web/`, used for the full-screen viewer. The
 *    thumbnail frame is always extracted from the original file directly.
 *
 * This is the ONLY place that touches the filesystem. The app itself, once
 * built, only ever reads the generated JSON manifest — which is what makes
 * this work as a static site on GitHub Pages while still letting you add or
 * replace photos/videos without touching any application code.
 */
import { readdir, mkdir, writeFile, stat, rm, readFile, access } from 'node:fs/promises';
import { chmodSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import sharp from 'sharp';
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg';
import ffprobeInstaller from '@ffprobe-installer/ffprobe';
import ffmpeg from 'fluent-ffmpeg';
import heicConvert from 'heic-convert';

// Some environments (npm with ignore-scripts, certain sandboxes/CI images,
// files extracted from a zip/tarball) drop the executable bit on these
// prebuilt binaries, which makes `spawn` fail with EACCES even though the
// file is otherwise fine. Forcing it back on is harmless and fixes that
// whole class of failure outright. (No-op, safely ignored, on Windows.)
function ensureExecutable(binPath) {
  try {
    chmodSync(binPath, 0o755);
  } catch {
    // Nothing to do: either it's already executable, or chmod isn't
    // meaningful on this platform.
  }
}
ensureExecutable(ffmpegInstaller.path);
ensureExecutable(ffprobeInstaller.path);

ffmpeg.setFfmpegPath(ffmpegInstaller.path);
ffmpeg.setFfprobePath(ffprobeInstaller.path);

const ROOT = path.resolve(import.meta.dirname, '..');
const ORIGINALS_DIR = path.join(ROOT, 'public', 'photos', 'originals');
const THUMBS_DIR = path.join(ROOT, 'public', 'photos', 'thumbs');
const CONVERTED_DIR = path.join(ROOT, 'public', 'photos', 'converted'); // HEIC -> JPEG
const WEB_VIDEO_DIR = path.join(ROOT, 'public', 'photos', 'web'); // re-encoded, browser-safe videos
const PREVIEW_VIDEO_DIR = path.join(ROOT, 'public', 'photos', 'previews'); // tiny silent looping clips for the tree
const MANIFEST_PATH = path.join(ROOT, 'src', 'generated', 'photo-manifest.json');

const PHOTO_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const HEIC_EXT = new Set(['.heic', '.heif']);
const VIDEO_EXT = new Set(['.mp4', '.mov', '.m4v', '.webm']);
const SUPPORTED_EXT = new Set([...PHOTO_EXT, ...HEIC_EXT, ...VIDEO_EXT]);

// Width of the thumbnail used for the GPU tree composition. Kept small and
// uniform on purpose: the tree can hold hundreds of photos/videos without
// ever loading full-resolution textures into GPU memory at once.
const THUMB_WIDTH = 220;
const THUMB_QUALITY = 72;
const HEIC_JPEG_QUALITY = 0.92;
// How far into a video to grab the still frame used as its thumbnail.
const VIDEO_FRAME_SEEK_RATIO = 0.15;
// A video is re-encoded unless it's already exactly this: H.264 video in an
// .mp4 container. Anything else (HEVC/.mov from iPhones, webm, etc.) isn't
// reliably playable across Chrome/Firefox/Safari, so we normalize it.
const WEB_SAFE_VIDEO_CODEC = 'h264';

// The tree's video thumbnails loop continuously, so they're built as their
// own tiny, silent, short, low-resolution clip rather than reusing the
// full-quality viewer video — "alive" without the weight.
const PREVIEW_MAX_WIDTH = 240;
const PREVIEW_MAX_DURATION_SECONDS = 6;
const PREVIEW_CRF = 30;
const PREVIEW_FPS = 12; // the tree only samples ~10 frames/s anyway; fewer frames = cheaper decode

// Bump this whenever thumbnail/preview/transcode settings change, so cached
// outputs made with the old settings get rebuilt exactly once.
const PIPELINE_VERSION = 3;
const FORCE = process.argv.includes('--force');
// Viewer videos bigger than this (long side) are re-encoded even if already
// H.264 .mp4: 4K streams are what makes playback stutter on many machines.
const WEB_SAFE_MAX_LONG_SIDE = 1920;

/** Small deterministic hash so ids stay stable across rebuilds. */
function idFromFilename(filename) {
  let hash = 0;
  for (let i = 0; i < filename.length; i++) {
    hash = (hash * 31 + filename.charCodeAt(i)) >>> 0;
  }
  return `p${hash.toString(36)}`;
}

async function ensureDir(dir) {
  await mkdir(dir, { recursive: true });
}

async function getAverageColor(image) {
  const { dominant } = await image.stats();
  return `#${[dominant.r, dominant.g, dominant.b]
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')}`;
}

function probeVideo(filePath) {
  return new Promise((resolve, reject) => {
    ffmpeg.ffprobe(filePath, (err, data) => {
      if (err) return reject(err);
      const videoStream = data.streams.find((s) => s.codec_type === 'video');
      const duration = data.format?.duration ?? videoStream?.duration ?? 0;
      let width = videoStream?.width ?? 0;
      let height = videoStream?.height ?? 0;
      // Account for rotation metadata (portrait phone videos) so the
      // reported dimensions match what's actually visible.
      const rotation = Math.abs(Number(videoStream?.tags?.rotate ?? 0));
      if (rotation === 90 || rotation === 270) {
        [width, height] = [height, width];
      }
      resolve({
        width,
        height,
        duration: Number(duration) || 0,
        videoCodec: videoStream?.codec_name ?? null
      });
    });
  });
}

/** Extracts a single still frame from a video into a temp PNG, for use as its thumbnail source. */
function extractFrame(filePath, atSeconds, outPath) {
  return new Promise((resolve, reject) => {
    ffmpeg(filePath)
      .on('end', () => resolve())
      .on('error', (err) => reject(err))
      .screenshots({
        timestamps: [atSeconds],
        filename: path.basename(outPath),
        folder: path.dirname(outPath),
        size: `${THUMB_WIDTH * 2}x?`
      });
  });
}

/** Builds the tiny, silent, looping clip used for the tree's live video thumbnails. */
function makePreviewClip(inputPath, outputPath, sourceDurationSeconds) {
  return new Promise((resolve, reject) => {
    ffmpeg(inputPath)
      .noAudio()
      .videoCodec('libx264')
      .duration(Math.max(0.5, Math.min(sourceDurationSeconds || PREVIEW_MAX_DURATION_SECONDS, PREVIEW_MAX_DURATION_SECONDS)))
      .outputOptions([
        '-preset veryfast',
        `-crf ${PREVIEW_CRF}`,
        '-movflags +faststart',
        `-vf scale='min(${PREVIEW_MAX_WIDTH},iw)':-2`,
        '-pix_fmt yuv420p',
        `-r ${PREVIEW_FPS}`,
        '-an'
      ])
      .on('end', () => resolve())
      .on('error', (err) => reject(err))
      .save(outputPath);
  });
}

/** Re-encodes a video to H.264/AAC in an .mp4 container, which plays reliably in every major browser. */
function transcodeToWebSafeMp4(inputPath, outputPath) {
  return new Promise((resolve, reject) => {
    ffmpeg(inputPath)
      .videoCodec('libx264')
      .audioCodec('aac')
      .outputOptions([
        '-preset veryfast',
        '-crf 23',
        '-movflags +faststart',
        // Cap resolution for reasonable file sizes/decoding cost; never upscale.
        "-vf scale='min(1920,iw)':-2",
        '-pix_fmt yuv420p'
      ])
      .on('end', () => resolve())
      .on('error', (err) => reject(err))
      .save(outputPath);
  });
}

async function convertHeicToJpeg(inputPath, outputPath) {
  const inputBuffer = await readFile(inputPath);
  const outputBuffer = await heicConvert({ buffer: inputBuffer, format: 'JPEG', quality: HEIC_JPEG_QUALITY });
  await writeFile(outputPath, outputBuffer);
}

async function processPhoto(sourcePath, thumbPath) {
  const image = sharp(sourcePath, { failOn: 'none' }).rotate(); // auto-orient via EXIF
  const metadata = await image.metadata();
  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;

  const avgColor = await getAverageColor(image.clone());

  await image.clone().resize({ width: THUMB_WIDTH, withoutEnlargement: true }).webp({ quality: THUMB_QUALITY }).toFile(thumbPath);

  return { width, height, avgColor };
}

async function processVideo(filename, id, thumbPath) {
  const originalPath = path.join(ORIGINALS_DIR, filename);
  const probe = await probeVideo(originalPath);

  // Thumbnail: always extracted straight from the original — ffmpeg decodes
  // virtually any codec/container, so there's no need to wait for a
  // transcode just to get a preview frame.
  const frameTmpPath = path.join(os.tmpdir(), `${id}-frame-${Date.now()}.png`);
  const seekAt = Math.max(0.1, probe.duration * VIDEO_FRAME_SEEK_RATIO);
  await extractFrame(originalPath, seekAt, frameTmpPath);
  const frameImage = sharp(frameTmpPath, { failOn: 'none' });
  const avgColor = await getAverageColor(frameImage.clone());
  await frameImage.clone().resize({ width: THUMB_WIDTH, withoutEnlargement: true }).webp({ quality: THUMB_QUALITY }).toFile(thumbPath);
  await rm(frameTmpPath, { force: true });

  // Playable copy for the full-screen viewer.
  const isAlreadyWebSafe =
    probe.videoCodec === WEB_SAFE_VIDEO_CODEC &&
    path.extname(filename).toLowerCase() === '.mp4' &&
    Math.max(probe.width, probe.height) <= WEB_SAFE_MAX_LONG_SIDE;
  let playablePath;
  const previewFilename = `${id}.mp4`;
  const jobs = [makePreviewClip(originalPath, path.join(PREVIEW_VIDEO_DIR, previewFilename), probe.duration)];
  if (isAlreadyWebSafe) {
    playablePath = `photos/originals/${filename}`;
  } else {
    const webFilename = `${id}.mp4`;
    jobs.push(transcodeToWebSafeMp4(originalPath, path.join(WEB_VIDEO_DIR, webFilename)));
    playablePath = `photos/web/${webFilename}`;
  }
  // The two ffmpeg passes are independent, so run them side by side.
  await Promise.all(jobs);
  const previewPath = `photos/previews/${previewFilename}`;

  return {
    width: probe.width,
    height: probe.height,
    avgColor,
    duration: probe.duration,
    playablePath,
    previewPath
  };
}

async function exists(publicRelative) {
  try {
    await access(path.join(ROOT, 'public', publicRelative));
    return true;
  } catch {
    return false;
  }
}

async function loadPreviousManifest() {
  if (FORCE) return new Map();
  try {
    const prev = JSON.parse(await readFile(MANIFEST_PATH, 'utf-8'));
    if (prev.pipelineVersion !== PIPELINE_VERSION) return new Map();
    return new Map(prev.photos.map((p) => [p.filename, p]));
  } catch {
    return new Map();
  }
}

/**
 * A previous result can be reused when the source file is byte-for-byte the
 * same one we processed (size + mtime) AND every derived file it points to
 * is still on disk. Anything else gets processed again.
 */
async function canReuse(cached, sourceStat) {
  if (!cached) return false;
  if (cached.sourceSize !== sourceStat.size) return false;
  if (Math.round(cached.sourceMtimeMs) !== Math.round(sourceStat.mtimeMs)) return false;
  const derived = [cached.thumb, cached.original, cached.previewVideo].filter(Boolean);
  for (const rel of derived) {
    if (!(await exists(rel))) return false;
  }
  return true;
}

/** Deletes generated files no manifest entry points to anymore (photo removed or renamed). */
async function removeOrphans(photos) {
  const keep = {
    [THUMBS_DIR]: new Set(photos.map((p) => path.basename(p.thumb))),
    [CONVERTED_DIR]: new Set(photos.filter((p) => p.original.startsWith('photos/converted/')).map((p) => path.basename(p.original))),
    [WEB_VIDEO_DIR]: new Set(photos.filter((p) => p.original.startsWith('photos/web/')).map((p) => path.basename(p.original))),
    [PREVIEW_VIDEO_DIR]: new Set(photos.filter((p) => p.previewVideo).map((p) => path.basename(p.previewVideo)))
  };
  let removed = 0;
  for (const [dir, allowed] of Object.entries(keep)) {
    for (const name of await readdir(dir)) {
      if (name.startsWith('.')) continue; // .gitkeep
      if (!allowed.has(name)) {
        await rm(path.join(dir, name), { force: true });
        removed++;
      }
    }
  }
  if (removed > 0) console.log(`[manifest] Limpieza: ${removed} archivo(s) generado(s) huérfano(s) eliminados.`);
}

async function main() {
  await ensureDir(ORIGINALS_DIR);
  await ensureDir(THUMBS_DIR);
  await ensureDir(CONVERTED_DIR);
  await ensureDir(WEB_VIDEO_DIR);
  await ensureDir(PREVIEW_VIDEO_DIR);
  await ensureDir(path.dirname(MANIFEST_PATH));

  const entries = await readdir(ORIGINALS_DIR, { withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .filter((name) => SUPPORTED_EXT.has(path.extname(name).toLowerCase()))
    .sort();

  if (files.length === 0) {
    console.warn(
      '\n[manifest] No se encontraron fotos ni videos en public/photos/originals/.\n' +
        '           La app va a arrancar con un árbol de muestra (placeholders).\n'
    );
  }

  const previous = await loadPreviousManifest();
  if (FORCE) console.log('[manifest] --force: se reprocesa todo.');

  const photos = [];
  let reused = 0;
  let processed = 0;

  const writeManifest = async () => {
    // Snapshot includes not-yet-visited cached entries, so an interrupted run
    // (Ctrl-C halfway through a pile of videos) never loses finished work.
    const visited = new Set(photos.map((p) => p.filename));
    const carried = [...previous.values()].filter((p) => files.includes(p.filename) && !visited.has(p.filename));
    const all = [...photos, ...carried].sort((a, b) => a.filename.localeCompare(b.filename));
    await writeFile(
      MANIFEST_PATH,
      JSON.stringify({ generatedAt: new Date().toISOString(), pipelineVersion: PIPELINE_VERSION, count: all.length, photos: all }, null, 2)
    );
    return all;
  };

  for (const filename of files) {
    const ext = path.extname(filename).toLowerCase();
    const isVideo = VIDEO_EXT.has(ext);
    const isHeic = HEIC_EXT.has(ext);
    const id = idFromFilename(filename);
    const thumbFilename = `${id}.webp`;
    const thumbPath = path.join(THUMBS_DIR, thumbFilename);
    const originalPath = path.join(ORIGINALS_DIR, filename);
    const sourceStat = await stat(originalPath);

    const cached = previous.get(filename);
    if (await canReuse(cached, sourceStat)) {
      photos.push(cached);
      reused++;
      continue;
    }

    try {
      let result;
      let viewerPath = `photos/originals/${filename}`;
      let durationSeconds = 0;
      let previewVideoPath;

      if (isVideo) {
        const videoResult = await processVideo(filename, id, thumbPath);
        result = videoResult;
        viewerPath = videoResult.playablePath;
        durationSeconds = videoResult.duration;
        previewVideoPath = videoResult.previewPath;
      } else if (isHeic) {
        // Browsers (other than Safari) can't display HEIC/HEIF at all, so
        // we convert a JPEG copy up front and use that everywhere.
        const convertedFilename = `${id}.jpg`;
        const convertedPath = path.join(CONVERTED_DIR, convertedFilename);
        await convertHeicToJpeg(originalPath, convertedPath);
        result = await processPhoto(convertedPath, thumbPath);
        viewerPath = `photos/converted/${convertedFilename}`;
      } else {
        result = await processPhoto(originalPath, thumbPath);
      }

      photos.push({
        id,
        filename,
        type: isVideo ? 'video' : 'photo',
        original: viewerPath,
        thumb: `photos/thumbs/${thumbFilename}`,
        width: result.width,
        height: result.height,
        aspect: result.height > 0 ? result.width / result.height : 1,
        avgColor: result.avgColor,
        durationSeconds,
        originalBytes: sourceStat.size,
        sourceSize: sourceStat.size,
        sourceMtimeMs: sourceStat.mtimeMs,
        ...(previewVideoPath ? { previewVideo: previewVideoPath } : {})
      });
      processed++;

      const tag = isVideo ? '🎬' : isHeic ? '🖼️ (heic)' : '🖼️ ';
      console.log(
        `[manifest] ${tag} ${filename} -> ${thumbFilename} (${result.width}x${result.height}, ${result.avgColor}${
          isVideo ? `, ${durationSeconds.toFixed(1)}s` : ''
        })`
      );
      await writeManifest();
    } catch (err) {
      console.error(`[manifest] Se saltó "${filename}" por un error:`, err.message);
    }
  }

  const finalPhotos = await writeManifest();
  await removeOrphans(finalPhotos);

  const videoCount = finalPhotos.filter((p) => p.type === 'video').length;
  console.log(
    `\n[manifest] Listo: ${finalPhotos.length} elementos (${finalPhotos.length - videoCount} fotos, ${videoCount} videos) — ` +
      `${processed} procesados, ${reused} reutilizados de la caché -> ${path.relative(ROOT, MANIFEST_PATH)}\n`
  );
}

main().catch((err) => {
  console.error('[manifest] Error generando el manifiesto:', err);
  process.exitCode = 1;
});
