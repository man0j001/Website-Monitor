CREATE TABLE `alert_log` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`site_id` text NOT NULL,
	`recipients` text NOT NULL,
	`subject` text NOT NULL,
	`sent_at` text NOT NULL,
	`success` integer NOT NULL,
	`error` text,
	FOREIGN KEY (`run_id`) REFERENCES `runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `baselines` (
	`id` text PRIMARY KEY NOT NULL,
	`site_id` text NOT NULL,
	`viewport_label` text NOT NULL,
	`screenshot_path` text NOT NULL,
	`set_at` text NOT NULL,
	`set_by` text DEFAULT 'auto' NOT NULL,
	`run_id` text,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `runs` (
	`id` text PRIMARY KEY NOT NULL,
	`site_id` text NOT NULL,
	`status` text NOT NULL,
	`started_at` text,
	`completed_at` text,
	`error` text,
	`triggered_by` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `sites` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`url` text NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`cron_expression` text DEFAULT '0 */6 * * *' NOT NULL,
	`timezone` text DEFAULT 'UTC' NOT NULL,
	`viewports` text DEFAULT '[{"width":1920,"height":1080,"label":"desktop"}]' NOT NULL,
	`diff_threshold` real DEFAULT 0.01 NOT NULL,
	`pixel_threshold` real DEFAULT 0.1 NOT NULL,
	`mask_selectors` text DEFAULT '[]' NOT NULL,
	`auth_config` text,
	`wait_before_capture` integer DEFAULT 5000 NOT NULL,
	`scroll_for_lazy` integer DEFAULT true NOT NULL,
	`dismiss_cookies` integer DEFAULT true NOT NULL,
	`alert_emails` text DEFAULT '[]' NOT NULL,
	`alert_on_recovery` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `viewport_results` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`site_id` text NOT NULL,
	`viewport_label` text NOT NULL,
	`viewport_width` integer NOT NULL,
	`viewport_height` integer NOT NULL,
	`screenshot_path` text,
	`baseline_path` text,
	`diff_path` text,
	`diff_percentage` real,
	`diff_pixel_count` integer,
	`total_pixels` integer,
	`has_issue` integer DEFAULT false NOT NULL,
	`issue_type` text,
	`status` text NOT NULL,
	`error` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade
);
