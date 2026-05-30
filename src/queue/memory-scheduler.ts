import { eq } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { db } from '../db/connection.js';
import { sites, runs, viewportResults, baselines } from '../db/schema.js';
import { captureScreenshot, CaptureError } from '../capture/screenshot.js';
import { compareScreenshots } from '../comparison/comparator.js';
import { createAnnotatedDiff } from '../comparison/diff-image.js';
import {
  saveScreenshot, readScreenshotAsPng, screenshotExists, deleteScreenshotDir,
  getBaselinePath, getCurrentPath, getDiffPath,
  saveHtml, readHtml, htmlExists, saveResources, readResources,
  getBaselineHtmlPath, getCurrentHtmlPath, getBaselineResourcesPath, getCurrentResourcesPath,
  getBaselineTextPath, getCurrentTextPath,
} from '../storage/screenshot-store.js';
import { compareHtml } from '../comparison/html-comparator.js';
import { sendAlert } from '../alerts/email.js';
import { and } from 'drizzle-orm';

// In-memory job runner (no Redis required) - manual triggers only

const timers = new Map<string, NodeJS.Timeout>();
const runningJobs = new Set<string>();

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

        // Save current HTML, text content, and resources
        const currentHtmlPath = getCurrentHtmlPath(siteId, runId, viewport.label);
        saveHtml(currentHtmlPath, result.html);
        const currentTextPath = getCurrentTextPath(siteId, runId, viewport.label);
        saveHtml(currentTextPath, result.textContent);
        const currentResourcesPath = getCurrentResourcesPath(siteId, runId, viewport.label);
        saveResources(currentResourcesPath, result.resources);

        await db.update(viewportResults)
          .set({ screenshotPath: currentPath, htmlPath: currentHtmlPath, resourcesPath: currentResourcesPath, status: 'captured' })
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

          // Save HTML, text, and resources as baseline
          const baselineHtmlPath = getBaselineHtmlPath(siteId, viewport.label);
          saveHtml(baselineHtmlPath, result.html);
          const baselineTextPath = getBaselineTextPath(siteId, viewport.label);
          saveHtml(baselineTextPath, result.textContent);
          const baselineResourcesPath = getBaselineResourcesPath(siteId, viewport.label);
          saveResources(baselineResourcesPath, result.resources);

          // Delete existing baseline if any, then insert
          await db.delete(baselines).where(
            and(eq(baselines.siteId, siteId), eq(baselines.viewportLabel, viewport.label)),
          );
          await db.insert(baselines).values({
            id: nanoid(),
            siteId,
            viewportLabel: viewport.label,
            screenshotPath: baselinePath,
            htmlPath: baselineHtmlPath,
            resourcesPath: baselineResourcesPath,
            setAt: now,
            setBy: 'auto',
            runId,
          });

          await db.update(viewportResults)
            .set({
              baselinePath: baselinePath,
              baselineHtmlPath: baselineHtmlPath,
              baselineResourcesPath: baselineResourcesPath,
              status: 'compared',
              diffPercentage: 0,
              diffPixelCount: 0,
              totalPixels: viewport.width * viewport.height,
              hasIssue: false,
            })
            .where(eq(viewportResults.id, vrId));

          console.log(`[Scheduler] Baseline established for ${site.name} / ${viewport.label}`);
        } else {
          const baselineBuffer = await readScreenshotAsPng(baseline.screenshotPath);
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

          // HTML comparison
          let htmlHasChanges = false;
          let htmlChangeSummary = null;
          if (baseline.htmlPath && htmlExists(baseline.htmlPath)) {
            const baselineHtmlContent = readHtml(baseline.htmlPath);
            const baselineResourcesData = baseline.resourcesPath && htmlExists(baseline.resourcesPath)
              ? readResources(baseline.resourcesPath) : result.resources;
            const baselineTextPath = getBaselineTextPath(siteId, viewport.label);
            const baselineTextContent = htmlExists(baselineTextPath) ? readHtml(baselineTextPath) : '';
            const htmlComparison = compareHtml(
              result.html, baselineHtmlContent,
              result.resources, baselineResourcesData,
              result.textContent, baselineTextContent,
            );
            htmlHasChanges = htmlComparison.hasChanges;
            htmlChangeSummary = htmlComparison.changeSummary;
          }

          const hasAnyChange = comparison.diffPixelCount > 0 || htmlHasChanges;

          // If no changes at all, delete stored current files to save space
          if (!hasAnyChange) {
            try { deleteScreenshotDir(currentPath); } catch { /* ignore */ }
            try { deleteScreenshotDir(currentHtmlPath); } catch { /* ignore */ }
            try { deleteScreenshotDir(currentTextPath); } catch { /* ignore */ }
            try { deleteScreenshotDir(currentResourcesPath); } catch { /* ignore */ }
          }

          await db.update(viewportResults)
            .set({
              screenshotPath: hasAnyChange ? currentPath : null,
              htmlPath: hasAnyChange ? currentHtmlPath : null,
              resourcesPath: hasAnyChange ? currentResourcesPath : null,
              baselinePath: baseline.screenshotPath,
              baselineHtmlPath: baseline.htmlPath || null,
              baselineResourcesPath: baseline.resourcesPath || null,
              diffPath: diffPath || null,
              diffPercentage: comparison.diffPercentage,
              diffPixelCount: comparison.diffPixelCount,
              totalPixels: comparison.totalPixels,
              hasIssue: comparison.hasIssue,
              issueType: hasAnyChange ? comparison.issueType : 'no_change',
              htmlHasChanges,
              htmlChangeSummary,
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

/**
 * Scheduling has been removed - runs are manual-only.
 * These no-op functions are kept to satisfy the SchedulerInterface.
 * Also clears any existing timers from previous scheduled runs.
 */
export async function syncSchedules(): Promise<void> {
  for (const [id, timer] of timers) {
    clearInterval(timer);
    timers.delete(id);
  }
}

export async function addSiteSchedule(_siteId: string): Promise<void> {
  // No-op: scheduling removed
}

export async function removeSiteSchedule(_siteId: string): Promise<void> {
  // No-op: scheduling removed
}

export async function triggerManualRun(siteId: string): Promise<void> {
  // Run immediately in background
  processMonitoringJob(siteId, 'manual').catch(console.error);
}
