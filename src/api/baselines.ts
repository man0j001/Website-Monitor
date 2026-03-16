import { Router } from 'express';
import { eq, and } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { db } from '../db/connection.js';
import { baselines, viewportResults } from '../db/schema.js';
import { ApiError } from './middleware/error-handler.js';
import { saveScreenshot, readScreenshot, screenshotExists, getBaselinePath } from '../storage/screenshot-store.js';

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
      const screenshot = readScreenshot(vr.screenshotPath);
      await saveScreenshot(baselinePath, screenshot);

      const now = new Date().toISOString();

      const existing = await db.query.baselines.findFirst({
        where: and(
          eq(baselines.siteId, siteId),
          eq(baselines.viewportLabel, viewportLabel),
        ),
      });

      if (existing) {
        await db.update(baselines)
          .set({ screenshotPath: baselinePath, setAt: now, setBy: 'manual', runId })
          .where(eq(baselines.id, existing.id));
      } else {
        await db.insert(baselines).values({
          id: nanoid(),
          siteId,
          viewportLabel,
          screenshotPath: baselinePath,
          setAt: now,
          setBy: 'manual',
          runId,
        });
      }

      res.json({ success: true, baselinePath });
    } catch (err) { next(err); }
  });

  return router;
}
