import express from 'express';
import expressLayouts from 'express-ejs-layouts';
import path from 'path';
import net from 'net';
import { config } from './config.js';
import { runMigrations } from './db/migrate.js';
import { createApiRouter } from './api/router.js';
import { createDashboardRouter } from './dashboard/routes.js';
import { errorHandler } from './api/middleware/error-handler.js';
import { initBrowserPool, closeBrowserPool } from './capture/browser-pool.js';
import { setScheduler } from './queue/scheduler-provider.js';
import { cleanupOldRuns } from './storage/cleanup.js';
import pino from 'pino';

export const logger = pino({
  transport: config.nodeEnv === 'development'
    ? { target: 'pino-pretty', options: { colorize: true } }
    : undefined,
});

async function checkRedis(): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(2000);
    socket.on('connect', () => { socket.destroy(); resolve(true); });
    socket.on('error', () => resolve(false));
    socket.on('timeout', () => { socket.destroy(); resolve(false); });
    socket.connect(config.redis.port, config.redis.host);
  });
}

async function main() {
  // Run database migrations
  logger.info('Running database migrations...');
  runMigrations();
  logger.info('Migrations complete');

  // Initialize browser pool (non-fatal if Playwright browsers aren't installed)
  logger.info('Initializing browser pool...');
  await initBrowserPool();
  logger.info('Browser pool initialization complete');

  // Check Redis availability and choose scheduler
  const redisAvailable = await checkRedis();
  let shutdownWorker: (() => Promise<void>) | undefined;

  if (redisAvailable) {
    logger.info('Redis available - using BullMQ queue');
    const { startWorker } = await import('./queue/worker.js');
    const bullScheduler = await import('./queue/scheduler.js');
    const worker = startWorker();
    setScheduler(bullScheduler);
    await bullScheduler.syncSchedules();
    shutdownWorker = () => worker.close();
    logger.info('BullMQ worker and schedules started');
  } else {
    logger.info('Redis not available - using in-memory scheduler');
    const memScheduler = await import('./queue/memory-scheduler.js');
    setScheduler(memScheduler);
    await memScheduler.syncSchedules();
    logger.info('In-memory scheduler started');
  }

  // Create Express app
  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  // EJS view engine with layouts
  app.set('view engine', 'ejs');
  app.set('views', path.join(config.rootDir, 'src', 'dashboard', 'views'));
  app.set('layout', 'layout');
  app.use(expressLayouts);

  // Static files
  app.use('/static', express.static(path.join(config.rootDir, 'src', 'dashboard', 'public')));
  app.use('/screenshots', express.static(config.storage.screenshotDir));

  // Routes
  app.use('/api', createApiRouter());
  app.use('/', createDashboardRouter());

  // Error handler
  app.use(errorHandler);

  // Start server
  app.listen(config.port, () => {
    logger.info(`Website Monitor running at http://localhost:${config.port}`);
  });

  // Run cleanup on startup, then every 6 hours (deletes runs > 30 days old)
  cleanupOldRuns().catch((err) => logger.error(err, 'Initial cleanup failed'));
  setInterval(() => {
    cleanupOldRuns().catch((err) => logger.error(err, 'Scheduled cleanup failed'));
  }, 6 * 60 * 60 * 1000);

  // Graceful shutdown
  const shutdown = async () => {
    logger.info('Shutting down...');
    if (shutdownWorker) await shutdownWorker();
    await closeBrowserPool();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  logger.error(err, 'Failed to start application');
  process.exit(1);
});
