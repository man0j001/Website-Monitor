import { Worker } from 'bullmq';
import { eq, and } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { redisConnection } from './queue.js';
import { config } from '../config.js';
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
  getBaselineSeoPath, getCurrentSeoPath,
} from '../storage/screenshot-store.js';
import { compareHtml } from '../comparison/html-comparator.js';
import { sendAlert } from '../alerts/email.js';
import type { SeoResources } from '../capture/screenshot.js';
import type { ScreenshotJobData, ScreenshotJobResult } from './types.js';

async function fetchSeoResources(siteUrl: string): Promise<SeoResources> {
  const baseUrl = new URL(siteUrl).origin;

  let robotsTxt = { exists: false, statusCode: 0, content: '' };
  try {
    const resp = await fetch(`${baseUrl}/robots.txt`, { signal: AbortSignal.timeout(10000) });
    robotsTxt = { exists: resp.ok, statusCode: resp.status, content: resp.ok ? await resp.text() : '' };
  } catch { /* non-fatal */ }

  let sitemapStatus = { exists: false, statusCode: 0, urls: [] as string[] };
  try {
    const resp = await fetch(`${baseUrl}/sitemap.xml`, { signal: AbortSignal.timeout(15000) });
    if (resp.ok) {
      const text = await resp.text();
      const urls = [...text.matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]).slice(0, 500);
      sitemapStatus = { exists: true, statusCode: resp.status, urls };
    } else {
      sitemapStatus = { exists: false, statusCode: resp.status, urls: [] };
    }
  } catch { /* non-fatal */ }

  return { sitemapStatus, robotsTxt };
}

async function processJob(data: ScreenshotJobData): Promise<ScreenshotJobResult> {
  const { siteId, triggeredBy } = data;

  // Get site config
  const site = await db.query.sites.findFirst({ where: eq(sites.id, siteId) });
  if (!site) throw new Error(`Site ${siteId} not found`);
  if (!site.isActive) throw new Error(`Site ${siteId} is inactive`);

  // Create run record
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

  // Fetch SEO resources (sitemap.xml, robots.txt) once per run
  let currentSeoResources: SeoResources | undefined;
  let baselineSeoResources: SeoResources | undefined;
  try {
    currentSeoResources = await fetchSeoResources(site.url);
    const currentSeoPath = getCurrentSeoPath(siteId, runId);
    saveResources(currentSeoPath, currentSeoResources);

    const baselineSeoPath = getBaselineSeoPath(siteId);
    if (htmlExists(baselineSeoPath)) {
      baselineSeoResources = readResources(baselineSeoPath) as SeoResources;
    }
  } catch {
    // SEO fetch failure is non-fatal
  }

  let issueCount = 0;
  const issueViewportResults: Array<typeof viewportResults.$inferSelect> = [];

  try {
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
        // Capture screenshot
        const result = await captureScreenshot({
          url: site.url,
          viewport,
          waitBeforeCapture: site.waitBeforeCapture,
          scrollForLazy: site.scrollForLazy,
          dismissCookies: site.dismissCookies,
          maskSelectors: site.maskSelectors as string[],
          authConfig: site.authConfig as any,
        });

        // Save current screenshot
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

        // Check if baseline exists
        const baseline = await db.query.baselines.findFirst({
          where: and(
            eq(baselines.siteId, siteId),
            eq(baselines.viewportLabel, viewport.label),
          ),
        });

        if (!baseline || !screenshotExists(baseline.screenshotPath)) {
          // First run: set this as baseline
          const baselinePath = getBaselinePath(siteId, viewport.label);
          await saveScreenshot(baselinePath, result.screenshot);

          // Save HTML, text, and resources as baseline
          const baselineHtmlPath = getBaselineHtmlPath(siteId, viewport.label);
          saveHtml(baselineHtmlPath, result.html);
          const baselineTextPath = getBaselineTextPath(siteId, viewport.label);
          saveHtml(baselineTextPath, result.textContent);
          const baselineResourcesPath = getBaselineResourcesPath(siteId, viewport.label);
          saveResources(baselineResourcesPath, result.resources);

          // Save SEO resources as baseline (once, first viewport only)
          if (currentSeoResources) {
            const seoBasePath = getBaselineSeoPath(siteId);
            saveResources(seoBasePath, currentSeoResources);
          }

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
          }).onConflictDoNothing();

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
        } else {
          // Compare with baseline
          const baselineBuffer = await readScreenshotAsPng(baseline.screenshotPath);
          const comparison = compareScreenshots(result.screenshot, baselineBuffer, {
            pixelThreshold: site.pixelThreshold,
            diffThreshold: site.diffThreshold,
          });

          // Always generate diff image when there are any pixel differences
          let diffPath: string | undefined;
          if (comparison.diffPixelCount > 0) {
            diffPath = getDiffPath(siteId, runId, viewport.label);
            const annotatedDiff = createAnnotatedDiff(
              baselineBuffer, result.screenshot, comparison.diffImageBuffer,
            );
            await saveScreenshot(diffPath, annotatedDiff);
          }
          if (comparison.hasIssue) {
            issueCount++;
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
              currentSeoResources, baselineSeoResources,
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

          const updateData: Record<string, any> = {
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
          };

          await db.update(viewportResults)
            .set(updateData)
            .where(eq(viewportResults.id, vrId));

          if (comparison.hasIssue) {
            const vr = await db.query.viewportResults.findFirst({
              where: eq(viewportResults.id, vrId),
            });
            if (vr) issueViewportResults.push(vr);
          }
        }
      } catch (err: any) {
        // Per-viewport error handling
        const errorMsg = err instanceof CaptureError
          ? `${err.code}: ${err.message}`
          : err.message || String(err);

        await db.update(viewportResults)
          .set({ status: 'error', error: errorMsg })
          .where(eq(viewportResults.id, vrId));

        issueCount++;
      }
    }

    // Mark run as completed
    await db.update(runs)
      .set({ status: 'completed', completedAt: new Date().toISOString() })
      .where(eq(runs.id, runId));

    // Send alert if issues found
    if (issueViewportResults.length > 0) {
      const alertEmails = site.alertEmails as string[];
      if (alertEmails.length > 0) {
        try {
          await sendAlert({
            site,
            runId,
            viewportResults: issueViewportResults,
          });
        } catch {
          // Alert failure is non-fatal
        }
      }
    }

    return {
      runId,
      siteId,
      hasIssues: issueCount > 0,
      viewportCount: (site.viewports as any[]).length,
      issueCount,
    };
  } catch (err: any) {
    // Run-level error
    await db.update(runs)
      .set({
        status: 'failed',
        completedAt: new Date().toISOString(),
        error: err.message || String(err),
      })
      .where(eq(runs.id, runId));

    throw err;
  }
}

export function startWorker(): Worker<ScreenshotJobData, ScreenshotJobResult> {
  const worker = new Worker<ScreenshotJobData, ScreenshotJobResult>(
    'screenshot-jobs',
    async (job) => processJob(job.data),
    {
      connection: redisConnection,
      concurrency: config.queue.concurrency,
      limiter: {
        max: 10,
        duration: 60000,
      },
    },
  );

  worker.on('completed', (job, result) => {
    if (result) {
      console.log(`[Worker] Job ${job.id} completed: site=${result.siteId}, issues=${result.issueCount}`);
    }
  });

  worker.on('failed', (job, err) => {
    console.error(`[Worker] Job ${job?.id} failed:`, err.message);
  });

  return worker;
}
