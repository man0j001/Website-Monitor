import { eq, desc, inArray } from 'drizzle-orm';
import { db } from '../db/connection.js';
import { sites, runs, viewportResults } from '../db/schema.js';
import { config } from '../config.js';
import { deleteScreenshotDir } from './screenshot-store.js';

export async function cleanupOldRuns(): Promise<void> {
  const allSites = await db.select().from(sites);

  for (const site of allSites) {
    const maxRuns = config.storage.maxRetainedRuns;

    // Get all runs for this site, ordered newest first
    const siteRuns = await db.select()
      .from(runs)
      .where(eq(runs.siteId, site.id))
      .orderBy(desc(runs.createdAt));

    if (siteRuns.length <= maxRuns) continue;

    // Runs to delete (oldest ones beyond the retention limit)
    const runsToDelete = siteRuns.slice(maxRuns);
    const runIds = runsToDelete.map((r) => r.id);

    // Get viewport results for these runs to clean up screenshot files
    const vResults = await db.select()
      .from(viewportResults)
      .where(inArray(viewportResults.runId, runIds));

    // Delete screenshot files
    for (const vr of vResults) {
      if (vr.screenshotPath) {
        try { deleteScreenshotDir(vr.screenshotPath); } catch { /* ignore */ }
      }
      if (vr.diffPath) {
        try { deleteScreenshotDir(vr.diffPath); } catch { /* ignore */ }
      }
    }

    // Delete from database (cascade will handle viewport_results and alert_log)
    await db.delete(runs).where(inArray(runs.id, runIds));
  }
}
