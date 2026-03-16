export interface ScreenshotJobData {
  siteId: string;
  triggeredBy: 'schedule' | 'manual';
}

export interface ScreenshotJobResult {
  runId: string;
  siteId: string;
  hasIssues: boolean;
  viewportCount: number;
  issueCount: number;
}
