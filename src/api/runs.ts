import { Router } from 'express';
import { eq, desc, and } from 'drizzle-orm';
import { db } from '../db/connection.js';
import { runs, viewportResults } from '../db/schema.js';
import { ApiError } from './middleware/error-handler.js';
import { readHtml, htmlExists } from '../storage/screenshot-store.js';
import { computeHtmlDiff } from '../comparison/html-comparator.js';

function p(val: string | string[] | undefined): string {
  return Array.isArray(val) ? val[0] : val || '';
}

export function createRunsRouter(): Router {
  const router = Router();

  // List runs for a site (paginated)
  router.get('/site/:siteId', async (req, res, next) => {
    try {
      const page = parseInt(req.query.page as string) || 1;
      const limit = parseInt(req.query.limit as string) || 20;
      const offset = (page - 1) * limit;

      const siteRuns = await db.select()
        .from(runs)
        .where(eq(runs.siteId, p(req.params.siteId)))
        .orderBy(desc(runs.createdAt))
        .limit(limit)
        .offset(offset);

      res.json(siteRuns);
    } catch (err) { next(err); }
  });

  // Get single run with viewport results
  router.get('/:id', async (req, res, next) => {
    try {
      const id = p(req.params.id);
      const run = await db.query.runs.findFirst({ where: eq(runs.id, id) });
      if (!run) throw new ApiError(404, 'Run not found');

      const vResults = await db.select()
        .from(viewportResults)
        .where(eq(viewportResults.runId, id));

      res.json({ ...run, viewportResults: vResults });
    } catch (err) { next(err); }
  });

  // Get HTML diff for a viewport result (on-demand computation)
  router.get('/:runId/viewport/:viewportLabel/html-diff', async (req, res, next) => {
    try {
      const runId = p(req.params.runId);
      const viewportLabel = p(req.params.viewportLabel);

      const vr = await db.query.viewportResults.findFirst({
        where: and(
          eq(viewportResults.runId, runId),
          eq(viewportResults.viewportLabel, viewportLabel),
        ),
      });

      if (!vr) throw new ApiError(404, 'Viewport result not found');
      if (!vr.htmlPath || !htmlExists(vr.htmlPath)) {
        throw new ApiError(404, 'Current HTML not available');
      }
      if (!vr.baselineHtmlPath || !htmlExists(vr.baselineHtmlPath)) {
        throw new ApiError(404, 'Baseline HTML not available');
      }

      const currentHtml = readHtml(vr.htmlPath);
      const baselineHtml = readHtml(vr.baselineHtmlPath);
      const diff = computeHtmlDiff(baselineHtml, currentHtml);

      res.json({ diff });
    } catch (err) { next(err); }
  });

  return router;
}
