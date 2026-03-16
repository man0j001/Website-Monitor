import fs from 'fs';
import path from 'path';
import { config } from '../config.js';

export function getBaselinePath(siteId: string, viewportLabel: string): string {
  return path.join('baselines', siteId, `${viewportLabel}.png`);
}

export function getCurrentPath(siteId: string, runId: string, viewportLabel: string): string {
  return path.join('current', siteId, runId, `${viewportLabel}.png`);
}

export function getDiffPath(siteId: string, runId: string, viewportLabel: string): string {
  return path.join('diffs', siteId, runId, `${viewportLabel}.png`);
}

export function resolveScreenshotPath(relativePath: string): string {
  return path.join(config.storage.screenshotDir, relativePath);
}

export async function saveScreenshot(relativePath: string, buffer: Buffer): Promise<void> {
  const fullPath = resolveScreenshotPath(relativePath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, buffer);
}

export function screenshotExists(relativePath: string): boolean {
  return fs.existsSync(resolveScreenshotPath(relativePath));
}

export function readScreenshot(relativePath: string): Buffer {
  return fs.readFileSync(resolveScreenshotPath(relativePath));
}

export function deleteScreenshotDir(relativePath: string): void {
  const fullPath = resolveScreenshotPath(relativePath);
  if (fs.existsSync(fullPath)) {
    fs.rmSync(fullPath, { recursive: true, force: true });
  }
}
