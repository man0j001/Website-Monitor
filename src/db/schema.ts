import { sqliteTable, text, integer, real } from 'drizzle-orm/sqlite-core';

export const sites = sqliteTable('sites', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  url: text('url').notNull(),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),

  cronExpression: text('cron_expression').notNull().default('0 */6 * * *'),
  timezone: text('timezone').notNull().default('UTC'),

  viewports: text('viewports', { mode: 'json' }).notNull()
    .$type<Array<{ width: number; height: number; label: string }>>()
    .default([{ width: 1920, height: 1080, label: 'desktop' }]),

  diffThreshold: real('diff_threshold').notNull().default(0.0005),
  pixelThreshold: real('pixel_threshold').notNull().default(0.1),

  maskSelectors: text('mask_selectors', { mode: 'json' }).notNull()
    .$type<string[]>()
    .default([]),

  authConfig: text('auth_config', { mode: 'json' })
    .$type<{
      type: 'basic'; username: string; password: string;
    } | {
      type: 'form'; loginUrl: string; usernameSelector: string; passwordSelector: string;
      username: string; password: string; submitSelector: string; successIndicator: string;
    } | {
      type: 'cookies'; cookies: Array<{ name: string; value: string; domain: string; path: string }>;
    } | null>(),

  waitBeforeCapture: integer('wait_before_capture').notNull().default(60000),
  scrollForLazy: integer('scroll_for_lazy', { mode: 'boolean' }).notNull().default(true),
  dismissCookies: integer('dismiss_cookies', { mode: 'boolean' }).notNull().default(true),

  alertEmails: text('alert_emails', { mode: 'json' }).notNull()
    .$type<string[]>()
    .default([]),
  alertOnRecovery: integer('alert_on_recovery', { mode: 'boolean' }).notNull().default(true),

  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const runs = sqliteTable('runs', {
  id: text('id').primaryKey(),
  siteId: text('site_id').notNull().references(() => sites.id, { onDelete: 'cascade' }),
  status: text('status', { enum: ['pending', 'running', 'completed', 'failed'] }).notNull(),
  startedAt: text('started_at'),
  completedAt: text('completed_at'),
  error: text('error'),
  triggeredBy: text('triggered_by', { enum: ['schedule', 'manual'] }).notNull(),
  createdAt: text('created_at').notNull(),
});

export const viewportResults = sqliteTable('viewport_results', {
  id: text('id').primaryKey(),
  runId: text('run_id').notNull().references(() => runs.id, { onDelete: 'cascade' }),
  siteId: text('site_id').notNull().references(() => sites.id, { onDelete: 'cascade' }),
  viewportLabel: text('viewport_label').notNull(),
  viewportWidth: integer('viewport_width').notNull(),
  viewportHeight: integer('viewport_height').notNull(),

  screenshotPath: text('screenshot_path'),
  baselinePath: text('baseline_path'),
  diffPath: text('diff_path'),

  diffPercentage: real('diff_percentage'),
  diffPixelCount: integer('diff_pixel_count'),
  totalPixels: integer('total_pixels'),
  hasIssue: integer('has_issue', { mode: 'boolean' }).notNull().default(false),
  issueType: text('issue_type'),
  status: text('status', { enum: ['pending', 'captured', 'compared', 'error'] }).notNull(),
  error: text('error'),

  // HTML source comparison
  htmlPath: text('html_path'),
  baselineHtmlPath: text('baseline_html_path'),
  resourcesPath: text('resources_path'),
  baselineResourcesPath: text('baseline_resources_path'),
  htmlHasChanges: integer('html_has_changes', { mode: 'boolean' }).notNull().default(false),
  htmlChangeSummary: text('html_change_summary', { mode: 'json' })
    .$type<{
      totalChanges: number;
      categories: Record<string, Array<{ type: string; description: string; oldValue?: string; newValue?: string }>>;
    } | null>(),

  createdAt: text('created_at').notNull(),
});

export const baselines = sqliteTable('baselines', {
  id: text('id').primaryKey(),
  siteId: text('site_id').notNull().references(() => sites.id, { onDelete: 'cascade' }),
  viewportLabel: text('viewport_label').notNull(),
  screenshotPath: text('screenshot_path').notNull(),
  setAt: text('set_at').notNull(),
  setBy: text('set_by').notNull().default('auto'),
  runId: text('run_id'),
  htmlPath: text('html_path'),
  resourcesPath: text('resources_path'),
});

export const emailSettings = sqliteTable('email_settings', {
  id: text('id').primaryKey().default('default'),
  fromEmail: text('from_email').notNull().default(''),
  defaultRecipients: text('default_recipients', { mode: 'json' }).notNull()
    .$type<string[]>()
    .default([]),
  customMessage: text('custom_message').notNull().default(''),
});

export const alertLog = sqliteTable('alert_log', {
  id: text('id').primaryKey(),
  runId: text('run_id').notNull().references(() => runs.id, { onDelete: 'cascade' }),
  siteId: text('site_id').notNull().references(() => sites.id, { onDelete: 'cascade' }),
  recipients: text('recipients', { mode: 'json' }).notNull().$type<string[]>(),
  subject: text('subject').notNull(),
  sentAt: text('sent_at').notNull(),
  success: integer('success', { mode: 'boolean' }).notNull(),
  error: text('error'),
});
