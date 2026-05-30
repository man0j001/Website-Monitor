import { eq, desc, inArray } from 'drizzle-orm';
import { db } from '../db/connection.js';
import { sites, runs, viewportResults } from '../db/schema.js';
import { config } from '../config.js';
import { deleteScreenshotDir } from './screenshot-store.js';

const RETENTION_DAYS = 30;

export async function cleanupOldRuns(): Promise<void> {
  const allSites = await db.select().from(sites);

  // Calculate the cutoff date for time-based retention (30 days ago)
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - RETENTION_DAYS);
  const cutoffIso = cutoffDate.toISOString();

  for (const site of allSites) {
    const maxRuns = config.storage.maxRetainedRuns;

    // Get all runs for this site, ordered newest first
    const siteRuns = await db.select()
      .from(runs)
      .where(eq(runs.siteId, site.id))
      .orderBy(desc(runs.createdAt));

    // Find runs to delete:
    // (1) anything beyond maxRuns count, OR
    // (2) anything older than 30 days
    const runsToDelete = siteRuns.filter((r, i) =>
      i >= maxRuns || r.createdAt < cutoffIso
    );

    if (runsToDelete.length === 0) continue;

    const runIds = runsToDelete.map((r) => r.id);

    // Get viewport results for these runs to clean up files
    const vResults = await db.select()
      .from(viewportResults)
      .where(inArray(viewportResults.runId, runIds));

    // Delete screenshot, diff, HTML, and resources files
    for (const vr of vResults) {
      if (vr.screenshotPath) {
        try { deleteScreenshotDir(vr.screenshotPath); } catch { /* ignore */ }
      }
      if (vr.diffPath) {
        try { deleteScreenshotDir(vr.diffPath); } catch { /* ignore */ }
      }
      if (vr.htmlPath) {
        try { deleteScreenshotDir(vr.htmlPath); } catch { /* ignore */ }
      }
      if (vr.resourcesPath) {
        try { deleteScreenshotDir(vr.resourcesPath); } catch { /* ignore */ }
      }
    }

    // Delete from database (cascade will handle viewport_results and alert_log)
    await db.delete(runs).where(inArray(runs.id, runIds));

    console.log(`[Cleanup] Deleted ${runsToDelete.length} old runs for site ${site.name} (retention: ${RETENTION_DAYS} days, max: ${maxRuns})`);
  }
}
