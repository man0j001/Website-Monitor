import { Router } from 'express';
import { createSitesRouter } from './sites.js';
import { createRunsRouter } from './runs.js';
import { createBaselinesRouter } from './baselines.js';
import { createSettingsRouter } from './settings.js';

export function createApiRouter(): Router {
  const router = Router();

  router.use('/sites', createSitesRouter());
  router.use('/runs', createRunsRouter());
  router.use('/baselines', createBaselinesRouter());
  router.use('/settings', createSettingsRouter());

  // Health check
  router.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });


  return router;
}
