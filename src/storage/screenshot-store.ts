import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import sharp from 'sharp';
import { config } from '../config.js';

// --- Screenshot paths (now WebP) ---
export function getBaselinePath(siteId: string, viewportLabel: string): string {
  return path.join('baselines', siteId, `${viewportLabel}.webp`);
}

export function getCurrentPath(siteId: string, runId: string, viewportLabel: string): string {
  return path.join('current', siteId, runId, `${viewportLabel}.webp`);
}

export function getDiffPath(siteId: string, runId: string, viewportLabel: string): string {
  return path.join('diffs', siteId, runId, `${viewportLabel}.webp`);
}

export function resolveScreenshotPath(relativePath: string): string {
  return path.join(config.storage.screenshotDir, relativePath);
}

/**
 * Save a PNG buffer as a WebP-compressed file (~70% smaller than PNG).
 * Auto-detects PNG vs already-WebP input.
 */
export async function saveScreenshot(relativePath: string, buffer: Buffer): Promise<void> {
  const fullPath = resolveScreenshotPath(relativePath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });

  // Convert PNG → WebP unless the file already has a non-webp extension (legacy)
  if (relativePath.endsWith('.webp')) {
    const webpBuffer = await sharp(buffer).webp({ quality: 85, effort: 4 }).toBuffer();
    fs.writeFileSync(fullPath, webpBuffer);
  } else {
    // Legacy/PNG path: save as-is
    fs.writeFileSync(fullPath, buffer);
  }
}

export function screenshotExists(relativePath: string): boolean {
  return fs.existsSync(resolveScreenshotPath(relativePath));
}

export function readScreenshot(relativePath: string): Buffer {
  return fs.readFileSync(resolveScreenshotPath(relativePath));
}

/**
 * Read a stored screenshot and return raw PNG bytes for in-memory comparison.
 * If the stored file is WebP, decode it back to PNG.
 */
export async function readScreenshotAsPng(relativePath: string): Promise<Buffer> {
  const fullPath = resolveScreenshotPath(relativePath);
  const buf = fs.readFileSync(fullPath);
  if (relativePath.endsWith('.webp')) {
    return await sharp(buf).png().toBuffer();
  }
  return buf;
}

// --- HTML / text / resources storage helpers (now gzipped) ---
export function getBaselineHtmlPath(siteId: string, viewportLabel: string): string {
  return path.join('baselines', siteId, `${viewportLabel}.html.gz`);
}

export function getCurrentHtmlPath(siteId: string, runId: string, viewportLabel: string): string {
  return path.join('current', siteId, runId, `${viewportLabel}.html.gz`);
}

export function getBaselineTextPath(siteId: string, viewportLabel: string): string {
  return path.join('baselines', siteId, `${viewportLabel}.text.gz`);
}

export function getCurrentTextPath(siteId: string, runId: string, viewportLabel: string): string {
  return path.join('current', siteId, runId, `${viewportLabel}.text.gz`);
}

export function getBaselineResourcesPath(siteId: string, viewportLabel: string): string {
  return path.join('baselines', siteId, `${viewportLabel}.resources.json.gz`);
}

export function getCurrentResourcesPath(siteId: string, runId: string, viewportLabel: string): string {
  return path.join('current', siteId, runId, `${viewportLabel}.resources.json.gz`);
}

/**
 * Save text content with gzip compression. Auto-detects .gz extension.
 */
export function saveHtml(relativePath: string, content: string): void {
  const fullPath = resolveScreenshotPath(relativePath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  if (relativePath.endsWith('.gz')) {
    const compressed = zlib.gzipSync(Buffer.from(content, 'utf-8'));
    fs.writeFileSync(fullPath, compressed);
  } else {
    fs.writeFileSync(fullPath, content, 'utf-8');
  }
}

/**
 * Read text content. Auto-decompresses if file has .gz extension.
 */
export function readHtml(relativePath: string): string {
  const fullPath = resolveScreenshotPath(relativePath);
  if (relativePath.endsWith('.gz')) {
    const compressed = fs.readFileSync(fullPath);
    return zlib.gunzipSync(compressed).toString('utf-8');
  }
  return fs.readFileSync(fullPath, 'utf-8');
}

export function htmlExists(relativePath: string): boolean {
  return fs.existsSync(resolveScreenshotPath(relativePath));
}

export function saveResources(relativePath: string, resources: any): void {
  const fullPath = resolveScreenshotPath(relativePath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  const json = JSON.stringify(resources, null, 2);
  if (relativePath.endsWith('.gz')) {
    const compressed = zlib.gzipSync(Buffer.from(json, 'utf-8'));
    fs.writeFileSync(fullPath, compressed);
  } else {
    fs.writeFileSync(fullPath, json, 'utf-8');
  }
}

export function readResources(relativePath: string): any {
  const fullPath = resolveScreenshotPath(relativePath);
  let json: string;
  if (relativePath.endsWith('.gz')) {
    const compressed = fs.readFileSync(fullPath);
    json = zlib.gunzipSync(compressed).toString('utf-8');
  } else {
    json = fs.readFileSync(fullPath, 'utf-8');
  }
  return JSON.parse(json);
}

// SEO resources (sitemap, robots.txt) - stored at site level, not per viewport
export function getBaselineSeoPath(siteId: string): string {
  return path.join('baselines', siteId, 'seo.json.gz');
}

export function getCurrentSeoPath(siteId: string, runId: string): string {
  return path.join('current', siteId, runId, 'seo.json.gz');
}

export function deleteScreenshotDir(relativePath: string): void {
  const fullPath = resolveScreenshotPath(relativePath);
  if (fs.existsSync(fullPath)) {
    fs.rmSync(fullPath, { recursive: true, force: true });
  }
}
