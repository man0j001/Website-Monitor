import { eq } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { db } from '../db/connection.js';
import { sites, runs, viewportResults, baselines } from '../db/schema.js';
import { captureScreenshot, CaptureError } from '../capture/screenshot.js';
import { compareScreenshots } from '../comparison/comparator.js';
import { createAnnotatedDiff } from '../comparison/diff-image.js';
import {
  saveScreenshot, readScreenshot, screenshotExists,
  getBaselinePath, getCurrentPath, getDiffPath,
} from '../storage/screenshot-store.js';
import { sendAlert } from '../alerts/email.js';
import { and } from 'drizzle-orm';
import { CronExpressionParser } from 'cron-parser';

// Simple in-memory scheduler (no Redis required)
// For production, use BullMQ + Redis via the queue/worker.ts module

const timers = new Map<string, NodeJS.Timeout>();
const runningJobs = new Set<string>();

function parseCronToMs(cronExpression: string): number {
  try {
    const interval = CronExpressionParser.parse(cronExpression);
    const next = interval.next().getTime();
    const afterNext = interval.next().getTime();
    return afterNext - next;
  } catch {
    return 6 * 60 * 60 * 1000; // Default: 6 hours
  }
}

export async function processMonitoringJob(siteId: string, triggeredBy: 'schedule' | 'manual'): Promise<void> {
  if (runningJobs.has(siteId)) {
    console.log(`[Scheduler] Job already running for site ${siteId}, skipping`);
    return;
  }

  runningJobs.add(siteId);

  try {
    const site = await db.query.sites.findFirst({ where: eq(sites.id, siteId) });
    if (!site || !site.isActive) return;

    const runId = nanoid();
    const now = new Date().toISOString();

    await db.insert(runs).values({
      id: runId,
      siteId,
      status: 'running',
      startedAt: now,
      triggeredBy,
      createdAt: now,
    });

    const issueViewportResults: Array<typeof viewportResults.$inferSelect> = [];
    const siteViewports = site.viewports as Array<{ width: number; height: number; label: string }>;

    for (const viewport of siteViewports) {
      const vrId = nanoid();

      await db.insert(viewportResults).values({
        id: vrId,
        runId,
        siteId,
        viewportLabel: viewport.label,
        viewportWidth: viewport.width,
        viewportHeight: viewport.height,
        status: 'pending',
        createdAt: now,
      });

      try {
        const result = await captureScreenshot({
          url: site.url,
          viewport,
          waitBeforeCapture: site.waitBeforeCapture,
          scrollForLazy: site.scrollForLazy,
          dismissCookies: site.dismissCookies,
          maskSelectors: site.maskSelectors as string[],
          authConfig: site.authConfig as any,
        });

        const currentPath = getCurrentPath(siteId, runId, viewport.label);
        await saveScreenshot(currentPath, result.screenshot);

        await db.update(viewportResults)
          .set({ screenshotPath: currentPath, status: 'captured' })
          .where(eq(viewportResults.id, vrId));

        const baseline = await db.query.baselines.findFirst({
          where: and(
            eq(baselines.siteId, siteId),
            eq(baselines.viewportLabel, viewport.label),
          ),
        });

        if (!baseline || !screenshotExists(baseline.screenshotPath)) {
          const baselinePath = getBaselinePath(siteId, viewport.label);
          await saveScreenshot(baselinePath, result.screenshot);

          // Delete existing baseline if any, then insert
          await db.delete(baselines).where(
            and(eq(baselines.siteId, siteId), eq(baselines.viewportLabel, viewport.label)),
          );
          await db.insert(baselines).values({
            id: nanoid(),
            siteId,
            viewportLabel: viewport.label,
            screenshotPath: baselinePath,
            setAt: now,
            setBy: 'auto',
            runId,
          });

          await db.update(viewportResults)
            .set({
              baselinePath: baselinePath,
              status: 'compared',
              diffPercentage: 0,
              diffPixelCount: 0,
              totalPixels: viewport.width * viewport.height,
              hasIssue: false,
            })
            .where(eq(viewportResults.id, vrId));

          console.log(`[Scheduler] Baseline established for ${site.name} / ${viewport.label}`);
        } else {
          const baselineBuffer = readScreenshot(baseline.screenshotPath);
          const comparison = compareScreenshots(result.screenshot, baselineBuffer, {
            pixelThreshold: site.pixelThreshold,
            diffThreshold: site.diffThreshold,
          });

          let diffPath: string | undefined;
          // Always generate diff image when there are any pixel differences
          if (comparison.diffPixelCount > 0) {
            diffPath = getDiffPath(siteId, runId, viewport.label);
            const annotatedDiff = createAnnotatedDiff(
              baselineBuffer, result.screenshot, comparison.diffImageBuffer,
            );
            await saveScreenshot(diffPath, annotatedDiff);
          }

          await db.update(viewportResults)
            .set({
              baselinePath: baseline.screenshotPath,
              diffPath: diffPath || null,
              diffPercentage: comparison.diffPercentage,
              diffPixelCount: comparison.diffPixelCount,
              totalPixels: comparison.totalPixels,
              hasIssue: comparison.hasIssue,
              issueType: comparison.issueType,
              status: 'compared',
            })
            .where(eq(viewportResults.id, vrId));

          if (comparison.hasIssue) {
            const vr = await db.query.viewportResults.findFirst({
              where: eq(viewportResults.id, vrId),
            });
            if (vr) issueViewportResults.push(vr);
          }

          console.log(`[Scheduler] ${site.name} / ${viewport.label}: ${comparison.diffPercentage.toFixed(2)}% diff ${comparison.hasIssue ? '(ISSUE)' : '(OK)'}`);
        }
      } catch (err: any) {
        const errorMsg = err instanceof CaptureError
          ? `${err.code}: ${err.message}`
          : err.message || String(err);

        await db.update(viewportResults)
          .set({ status: 'error', error: errorMsg })
          .where(eq(viewportResults.id, vrId));

        console.error(`[Scheduler] Error capturing ${site.name} / ${viewport.label}:`, errorMsg);
      }
    }

    await db.update(runs)
      .set({ status: 'completed', completedAt: new Date().toISOString() })
      .where(eq(runs.id, runId));

    // Send alert if issues found
    if (issueViewportResults.length > 0) {
      const alertEmails = site.alertEmails as string[];
      if (alertEmails.length > 0) {
        try {
          await sendAlert({ site, runId, viewportResults: issueViewportResults });
        } catch (err) {
          console.error(`[Scheduler] Failed to send alert:`, err);
        }
      }
    }

    console.log(`[Scheduler] Run completed for ${site.name} (${runId})`);
  } catch (err: any) {
    console.error(`[Scheduler] Run failed for site ${siteId}:`, err.message);
  } finally {
    runningJobs.delete(siteId);
  }
}

export async function syncSchedules(): Promise<void> {
  // Clear existing timers
  for (const [id, timer] of timers) {
    clearInterval(timer);
    timers.delete(id);
  }

  const activeSites = await db.select().from(sites).where(eq(sites.isActive, true));

  for (const site of activeSites) {
    const intervalMs = parseCronToMs(site.cronExpression);
    console.log(`[Scheduler] Scheduling ${site.name}: every ${Math.round(intervalMs / 60000)} minutes`);

    const timer = setInterval(() => {
      processMonitoringJob(site.id, 'schedule').catch(console.error);
    }, intervalMs);

    timers.set(site.id, timer);
  }
}

export async function addSiteSchedule(siteId: string): Promise<void> {
  const site = await db.query.sites.findFirst({ where: eq(sites.id, siteId) });
  if (!site || !site.isActive) return;

  // Remove existing timer
  if (timers.has(siteId)) {
    clearInterval(timers.get(siteId)!);
  }

  const intervalMs = parseCronToMs(site.cronExpression);
  const timer = setInterval(() => {
    processMonitoringJob(siteId, 'schedule').catch(console.error);
  }, intervalMs);

  timers.set(siteId, timer);
}

export async function removeSiteSchedule(siteId: string): Promise<void> {
  if (timers.has(siteId)) {
    clearInterval(timers.get(siteId)!);
    timers.delete(siteId);
  }
}

export async function triggerManualRun(siteId: string): Promise<void> {
  // Run immediately in background
  processMonitoringJob(siteId, 'manual').catch(console.error);
}
