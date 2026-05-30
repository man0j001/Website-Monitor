import { screenshotQueue } from './queue.js';

/**
 * Scheduling has been removed - runs are manual-only.
 * These no-op functions are kept to satisfy the SchedulerInterface.
 *
 * Also clears any leftover repeatable jobs from previous scheduled runs.
 */
export async function syncSchedules(): Promise<void> {
  // Clean up any leftover scheduled jobs from before scheduling was removed
  try {
    const existingRepeatables = await screenshotQueue.getRepeatableJobs();
    for (const repeatable of existingRepeatables) {
      await screenshotQueue.removeRepeatableByKey(repeatable.key);
    }
  } catch {
    // ignore
  }
}

export async function addSiteSchedule(_siteId: string): Promise<void> {
  // No-op: scheduling removed
}

export async function removeSiteSchedule(_siteId: string): Promise<void> {
  // No-op: scheduling removed
}

export async function triggerManualRun(siteId: string): Promise<void> {
  await screenshotQueue.add(
    `manual-${siteId}-${Date.now()}`,
    { siteId, triggeredBy: 'manual' },
  );
}
