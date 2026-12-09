DROP INDEX `idx_tickets_status` ON `tickets`;--> statement-breakpoint
ALTER TABLE `tickets` DROP COLUMN `status`;--> statement-breakpoint
ALTER TABLE `tickets` DROP COLUMN `waiting_started_at`;--> statement-breakpoint
ALTER TABLE `tickets` DROP COLUMN `waiting_ended_at`;--> statement-breakpoint
ALTER TABLE `tickets` DROP COLUMN `acknowledged_at`;--> statement-breakpoint
ALTER TABLE `tickets` DROP COLUMN `triaged_at`;--> statement-breakpoint
ALTER TABLE `tickets` DROP COLUMN `completed_at`;--> statement-breakpoint
ALTER TABLE `tickets` DROP COLUMN `first_completed_at`;