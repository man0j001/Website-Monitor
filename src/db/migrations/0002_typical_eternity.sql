ALTER TABLE `baselines` ADD `html_path` text;--> statement-breakpoint
ALTER TABLE `baselines` ADD `resources_path` text;--> statement-breakpoint
ALTER TABLE `viewport_results` ADD `html_path` text;--> statement-breakpoint
ALTER TABLE `viewport_results` ADD `baseline_html_path` text;--> statement-breakpoint
ALTER TABLE `viewport_results` ADD `resources_path` text;--> statement-breakpoint
ALTER TABLE `viewport_results` ADD `baseline_resources_path` text;--> statement-breakpoint
ALTER TABLE `viewport_results` ADD `html_has_changes` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `viewport_results` ADD `html_change_summary` text;