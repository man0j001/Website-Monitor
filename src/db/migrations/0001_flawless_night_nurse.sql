CREATE TABLE `email_settings` (
	`id` text PRIMARY KEY DEFAULT 'default' NOT NULL,
	`from_email` text DEFAULT '' NOT NULL,
	`default_recipients` text DEFAULT '[]' NOT NULL,
	`custom_message` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_sites` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`url` text NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`cron_expression` text DEFAULT '0 */6 * * *' NOT NULL,
	`timezone` text DEFAULT 'UTC' NOT NULL,
	`viewports` text DEFAULT '[{"width":1920,"height":1080,"label":"desktop"}]' NOT NULL,
	`diff_threshold` real DEFAULT 0.0005 NOT NULL,
	`pixel_threshold` real DEFAULT 0.1 NOT NULL,
	`mask_selectors` text DEFAULT '[]' NOT NULL,
	`auth_config` text,
	`wait_before_capture` integer DEFAULT 60000 NOT NULL,
	`scroll_for_lazy` integer DEFAULT true NOT NULL,
	`dismiss_cookies` integer DEFAULT true NOT NULL,
	`alert_emails` text DEFAULT '[]' NOT NULL,
	`alert_on_recovery` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_sites`("id", "name", "url", "is_active", "cron_expression", "timezone", "viewports", "diff_threshold", "pixel_threshold", "mask_selectors", "auth_config", "wait_before_capture", "scroll_for_lazy", "dismiss_cookies", "alert_emails", "alert_on_recovery", "created_at", "updated_at") SELECT "id", "name", "url", "is_active", "cron_expression", "timezone", "viewports", "diff_threshold", "pixel_threshold", "mask_selectors", "auth_config", "wait_before_capture", "scroll_for_lazy", "dismiss_cookies", "alert_emails", "alert_on_recovery", "created_at", "updated_at" FROM `sites`;--> statement-breakpoint
DROP TABLE `sites`;--> statement-breakpoint
ALTER TABLE `__new_sites` RENAME TO `sites`;--> statement-breakpoint
PRAGMA foreign_keys=ON;