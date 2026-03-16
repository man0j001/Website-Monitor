import { eq } from 'drizzle-orm';
import { screenshotQueue } from './queue.js';
import { db } from '../db/connection.js';
import { sites } from '../db/schema.js';

export async function syncSchedules(): Promise<void> {
  // Get all repeatable jobs currently in the queue
  const existingRepeatables = await screenshotQueue.getRepeatableJobs();

  // Get all active sites from the database
  const activeSites = await db.select().from(sites).where(eq(sites.isActive, true));
  const activeSiteIds = new Set(activeSites.map((s) => s.id));

  // Remove repeatables for sites that no longer exist or are inactive
  for (const repeatable of existingRepeatables) {
    if (!activeSiteIds.has(repeatable.name!)) {
      await screenshotQueue.removeRepeatableByKey(repeatable.key);
    }
  }

  // Add or update repeatables for active sites
  for (const site of activeSites) {
    const existing = existingRepeatables.find((r) => r.name === site.id);

    if (!existing || existing.pattern !== site.cronExpression) {
      // Remove old one if cron changed
      if (existing) {
        await screenshotQueue.removeRepeatableByKey(existing.key);
      }

      // Add new repeatable job
      await screenshotQueue.add(
        site.id,
        { siteId: site.id, triggeredBy: 'schedule' },
        {
          repeat: { pattern: site.cronExpression, tz: site.timezone },
          jobId: `schedule-${site.id}`,
        },
      );
    }
  }
}

export async function addSiteSchedule(siteId: string): Promise<void> {
  const site = await db.query.sites.findFirst({ where: eq(sites.id, siteId) });
  if (!site || !site.isActive) return;

  await screenshotQueue.add(
    site.id,
    { siteId: site.id, triggeredBy: 'schedule' },
    {
      repeat: { pattern: site.cronExpression, tz: site.timezone },
      jobId: `schedule-${site.id}`,
    },
  );
}

export async function removeSiteSchedule(siteId: string): Promise<void> {
  const repeatables = await screenshotQueue.getRepeatableJobs();
  const existing = repeatables.find((r) => r.name === siteId);
  if (existing) {
    await screenshotQueue.removeRepeatableByKey(existing.key);
  }
}

export async function triggerManualRun(siteId: string): Promise<void> {
  await screenshotQueue.add(
    `manual-${siteId}-${Date.now()}`,
    { siteId, triggeredBy: 'manual' },
  );
}
