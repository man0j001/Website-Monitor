import { Router } from 'express';
import { eq, desc } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { db } from '../db/connection.js';
import { sites, runs } from '../db/schema.js';
import { validate, createSiteSchema, updateSiteSchema } from './middleware/validation.js';
import { ApiError } from './middleware/error-handler.js';
import { getScheduler } from '../queue/scheduler-provider.js';
import { deleteScreenshotDir } from '../storage/screenshot-store.js';

function paramStr(val: string | string[] | undefined): string {
  return Array.isArray(val) ? val[0] : val || '';
}

export function createSitesRouter(): Router {
  const router = Router();

  // List all sites with latest run status
  router.get('/', async (_req, res, next) => {
    try {
      const allSites = await db.select().from(sites).orderBy(desc(sites.createdAt));

      const sitesWithStatus = await Promise.all(
        allSites.map(async (site) => {
          const latestRun = await db.select()
            .from(runs)
            .where(eq(runs.siteId, site.id))
            .orderBy(desc(runs.createdAt))
            .limit(1);

          return {
            ...site,
            latestRun: latestRun[0] || null,
          };
        }),
      );

      res.json(sitesWithStatus);
    } catch (err) { next(err); }
  });

  // Get single site
  router.get('/:id', async (req, res, next) => {
    try {
      const site = await db.query.sites.findFirst({ where: eq(sites.id, paramStr(req.params.id)) });
      if (!site) throw new ApiError(404, 'Site not found');
      res.json(site);
    } catch (err) { next(err); }
  });

  // Create new site
  router.post('/', validate(createSiteSchema), async (req, res, next) => {
    try {
      const id = nanoid();
      const now = new Date().toISOString();

      await db.insert(sites).values({
        id,
        ...req.body,
        createdAt: now,
        updatedAt: now,
      });

      await getScheduler().addSiteSchedule(id);

      const site = await db.query.sites.findFirst({ where: eq(sites.id, id) });
      res.status(201).json(site);
    } catch (err) { next(err); }
  });

  // Update site
  router.put('/:id', validate(updateSiteSchema), async (req, res, next) => {
    try {
      const site = await db.query.sites.findFirst({ where: eq(sites.id, paramStr(req.params.id)) });
      if (!site) throw new ApiError(404, 'Site not found');

      await db.update(sites)
        .set({ ...req.body, updatedAt: new Date().toISOString() })
        .where(eq(sites.id, paramStr(req.params.id)));

      // Re-sync schedule if cron or active status changed
      await getScheduler().removeSiteSchedule(paramStr(req.params.id));
      await getScheduler().addSiteSchedule(paramStr(req.params.id));

      const updated = await db.query.sites.findFirst({ where: eq(sites.id, paramStr(req.params.id)) });
      res.json(updated);
    } catch (err) { next(err); }
  });

  // Delete site
  router.delete('/:id', async (req, res, next) => {
    try {
      const site = await db.query.sites.findFirst({ where: eq(sites.id, paramStr(req.params.id)) });
      if (!site) throw new ApiError(404, 'Site not found');

      await getScheduler().removeSiteSchedule(paramStr(req.params.id));
      await db.delete(sites).where(eq(sites.id, paramStr(req.params.id)));

      // Clean up screenshots
      deleteScreenshotDir(`baselines/${paramStr(req.params.id)}`);
      deleteScreenshotDir(`current/${paramStr(req.params.id)}`);
      deleteScreenshotDir(`diffs/${paramStr(req.params.id)}`);

      res.json({ success: true });
    } catch (err) { next(err); }
  });

  // Toggle site active/inactive
  router.put('/:id/toggle', async (req, res, next) => {
    try {
      const site = await db.query.sites.findFirst({ where: eq(sites.id, paramStr(req.params.id)) });
      if (!site) throw new ApiError(404, 'Site not found');

      const newActive = !site.isActive;
      await db.update(sites)
        .set({ isActive: newActive, updatedAt: new Date().toISOString() })
        .where(eq(sites.id, paramStr(req.params.id)));

      if (newActive) {
        await getScheduler().addSiteSchedule(paramStr(req.params.id));
      } else {
        await getScheduler().removeSiteSchedule(paramStr(req.params.id));
      }

      res.json({ isActive: newActive });
    } catch (err) { next(err); }
  });

  // Manually trigger a monitoring run
  router.post('/:id/trigger', async (req, res, next) => {
    try {
      const site = await db.query.sites.findFirst({ where: eq(sites.id, paramStr(req.params.id)) });
      if (!site) throw new ApiError(404, 'Site not found');

      await getScheduler().triggerManualRun(paramStr(req.params.id));
      res.json({ message: 'Run triggered successfully' });
    } catch (err) { next(err); }
  });

  return router;
}
