import { Router } from 'express';
import { eq, desc } from 'drizzle-orm';
import { db } from '../db/connection.js';
import { sites, runs, viewportResults } from '../db/schema.js';
import { config } from '../config.js';

function p(val: string | string[] | undefined): string {
  return Array.isArray(val) ? val[0] : val || '';
}

export function createDashboardRouter(): Router {
  const router = Router();

  // Dashboard home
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

          return { ...site, latestRun: latestRun[0] || null };
        }),
      );

      res.render('index', { title: 'Dashboard', active: 'home', sites: sitesWithStatus });
    } catch (err) { next(err); }
  });

  // Add new site form
  router.get('/sites/new', (_req, res) => {
    res.render('site-form', { title: 'Add Site', active: 'new-site', isEdit: false, site: null });
  });

  // Site detail
  router.get('/sites/:id', async (req, res, next) => {
    try {
      const id = p(req.params.id);
      const site = await db.query.sites.findFirst({ where: eq(sites.id, id) });
      if (!site) { res.status(404).send('Site not found'); return; }

      const siteRuns = await db.select()
        .from(runs)
        .where(eq(runs.siteId, id))
        .orderBy(desc(runs.createdAt))
        .limit(50);

      res.render('site-detail', { title: site.name, active: '', site, runs: siteRuns });
    } catch (err) { next(err); }
  });

  // Edit site form
  router.get('/sites/:id/edit', async (req, res, next) => {
    try {
      const id = p(req.params.id);
      const site = await db.query.sites.findFirst({ where: eq(sites.id, id) });
      if (!site) { res.status(404).send('Site not found'); return; }

      res.render('site-form', { title: 'Edit Site', active: '', isEdit: true, site });
    } catch (err) { next(err); }
  });

  // Run detail
  router.get('/runs/:id', async (req, res, next) => {
    try {
      const id = p(req.params.id);
      const run = await db.query.runs.findFirst({ where: eq(runs.id, id) });
      if (!run) { res.status(404).send('Run not found'); return; }

      const vResults = await db.select()
        .from(viewportResults)
        .where(eq(viewportResults.runId, id));

      res.render('run-detail', { title: 'Run Details', active: '', run, viewportResults: vResults });
    } catch (err) { next(err); }
  });

  // Settings
  router.get('/settings', (_req, res) => {
    res.render('settings', {
      title: 'Settings',
      active: 'settings',
      settings: {
        smtp: {
          host: config.smtp.host,
          port: config.smtp.port,
          secure: config.smtp.secure,
          user: config.smtp.user,
          from: config.smtp.from,
          configured: !!(config.smtp.user && config.smtp.pass),
        },
        queue: {
          concurrency: config.queue.concurrency,
          maxRetries: config.queue.maxRetries,
          retryDelay: config.queue.retryDelay,
        },
        storage: {
          maxRetainedRuns: config.storage.maxRetainedRuns,
        },
      },
    });
  });

  return router;
}
