ALTER TABLE `categories` DROP COLUMN `sla_critical`;--> statement-breakpoint
ALTER TABLE `categories` DROP COLUMN `sla_high`;--> statement-breakpoint
ALTER TABLE `categories` DROP COLUMN `sla_medium`;--> statement-breakpoint
ALTER TABLE `categories` DROP COLUMN `sla_low`;--> statement-breakpoint
ALTER TABLE `tickets` DROP COLUMN `category`;