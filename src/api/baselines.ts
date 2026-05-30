import { Router } from 'express';
import { eq, and } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import fs from 'fs';
import { db } from '../db/connection.js';
import { baselines, viewportResults, sites } from '../db/schema.js';
import { ApiError } from './middleware/error-handler.js';
import {
  saveScreenshot, screenshotExists, getBaselinePath,
  saveHtml, readHtml, htmlExists, saveResources, readResources,
  getBaselineHtmlPath, getBaselineResourcesPath, getBaselineTextPath,
  resolveScreenshotPath,
} from '../storage/screenshot-store.js';
import path from 'path';
import { captureScreenshot } from '../capture/screenshot.js';

function p(val: string | string[] | undefined): string {
  return Array.isArray(val) ? val[0] : val || '';
}

export function createBaselinesRouter(): Router {
  const router = Router();

  // List baselines for a site
  router.get('/site/:siteId', async (req, res, next) => {
    try {
      const siteBaselines = await db.select()
        .from(baselines)
        .where(eq(baselines.siteId, p(req.params.siteId)));

      res.json(siteBaselines);
    } catch (err) { next(err); }
  });

  // Update baseline from a specific run's viewport result
  router.post('/site/:siteId/from-run/:runId', async (req, res, next) => {
    try {
      const siteId = p(req.params.siteId);
      const runId = p(req.params.runId);
      const { viewportLabel } = req.body;

      if (!viewportLabel) throw new ApiError(400, 'viewportLabel is required');

      const vr = await db.query.viewportResults.findFirst({
        where: and(
          eq(viewportResults.runId, runId),
          eq(viewportResults.siteId, siteId),
          eq(viewportResults.viewportLabel, viewportLabel),
        ),
      });

      if (!vr || !vr.screenshotPath) {
        throw new ApiError(404, 'Viewport result not found or has no screenshot');
      }

      if (!screenshotExists(vr.screenshotPath)) {
        throw new ApiError(404, 'Screenshot file not found');
      }

      const baselinePath = getBaselinePath(siteId, viewportLabel);
      // Both current and baseline are WebP — copy file directly to avoid re-encoding
      const srcFull = resolveScreenshotPath(vr.screenshotPath);
      const dstFull = resolveScreenshotPath(baselinePath);
      fs.mkdirSync(path.dirname(dstFull), { recursive: true });
      fs.copyFileSync(srcFull, dstFull);

      // Copy HTML and resources to baseline if available
      let baselineHtmlPath: string | undefined;
      let baselineResourcesPath: string | undefined;
      if (vr.htmlPath && htmlExists(vr.htmlPath)) {
        baselineHtmlPath = getBaselineHtmlPath(siteId, viewportLabel);
        saveHtml(baselineHtmlPath, readHtml(vr.htmlPath));
        // Also copy text content
        const baselineTextPath = getBaselineTextPath(siteId, viewportLabel);
        // Try to read corresponding text file
        const textPath = vr.htmlPath.replace('.html', '.text').replace('.html', '');
        // Text is stored alongside HTML with .text extension
        const currentTextPath = vr.resourcesPath
          ? vr.resourcesPath.replace('.resources.json', '.text')
          : '';
        if (currentTextPath && htmlExists(currentTextPath)) {
          saveHtml(baselineTextPath, readHtml(currentTextPath));
        }
      }
      if (vr.resourcesPath && htmlExists(vr.resourcesPath)) {
        baselineResourcesPath = getBaselineResourcesPath(siteId, viewportLabel);
        saveResources(baselineResourcesPath, readResources(vr.resourcesPath));
      }

      const now = new Date().toISOString();

      const existing = await db.query.baselines.findFirst({
        where: and(
          eq(baselines.siteId, siteId),
          eq(baselines.viewportLabel, viewportLabel),
        ),
      });

      const baselineData = {
        screenshotPath: baselinePath,
        htmlPath: baselineHtmlPath || null,
        resourcesPath: baselineResourcesPath || null,
        setAt: now,
        setBy: 'manual' as const,
        runId,
      };

      if (existing) {
        await db.update(baselines)
          .set(baselineData)
          .where(eq(baselines.id, existing.id));
      } else {
        await db.insert(baselines).values({
          id: nanoid(),
          siteId,
          viewportLabel,
          ...baselineData,
        });
      }

      res.json({ success: true, baselinePath });
    } catch (err) { next(err); }
  });

  // Recapture baseline: take a fresh screenshot and set as new baseline
  router.post('/site/:siteId/recapture', async (req, res, next) => {
    try {
      const siteId = p(req.params.siteId);

      const site = await db.query.sites.findFirst({
        where: eq(sites.id, siteId),
      });
      if (!site) throw new ApiError(404, 'Site not found');

      const siteViewports = site.viewports as Array<{ width: number; height: number; label: string }>;
      const now = new Date().toISOString();
      const results: Array<{ viewportLabel: string; baselinePath: string }> = [];

      for (const viewport of siteViewports) {
        const result = await captureScreenshot({
          url: site.url,
          viewport,
          waitBeforeCapture: site.waitBeforeCapture,
          scrollForLazy: site.scrollForLazy,
          dismissCookies: site.dismissCookies,
          maskSelectors: site.maskSelectors as string[],
          authConfig: site.authConfig as any,
        });

        const baselinePath = getBaselinePath(siteId, viewport.label);
        await saveScreenshot(baselinePath, result.screenshot);

        // Save HTML, text, and resources as baseline
        const baselineHtmlPath = getBaselineHtmlPath(siteId, viewport.label);
        saveHtml(baselineHtmlPath, result.html);
        const baselineTextPath = getBaselineTextPath(siteId, viewport.label);
        saveHtml(baselineTextPath, result.textContent);
        const baselineResourcesPath = getBaselineResourcesPath(siteId, viewport.label);
        saveResources(baselineResourcesPath, result.resources);

        const existing = await db.query.baselines.findFirst({
          where: and(
            eq(baselines.siteId, siteId),
            eq(baselines.viewportLabel, viewport.label),
          ),
        });

        const baselineData = {
          screenshotPath: baselinePath,
          htmlPath: baselineHtmlPath,
          resourcesPath: baselineResourcesPath,
          setAt: now,
          setBy: 'manual' as const,
        };

        if (existing) {
          await db.update(baselines)
            .set(baselineData)
            .where(eq(baselines.id, existing.id));
        } else {
          await db.insert(baselines).values({
            id: nanoid(),
            siteId,
            viewportLabel: viewport.label,
            ...baselineData,
          });
        }

        results.push({ viewportLabel: viewport.label, baselinePath });
      }

      res.json({ success: true, baselines: results });
    } catch (err) { next(err); }
  });

  return router;
}
