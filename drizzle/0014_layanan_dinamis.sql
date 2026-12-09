CREATE TABLE `category_phases` (
	`id` varchar(50) NOT NULL,
	`category_id` varchar(50) NOT NULL,
	`name` varchar(100) NOT NULL,
	`sort_order` int unsigned NOT NULL DEFAULT 0,
	`is_initial` int unsigned NOT NULL DEFAULT 0,
	`is_final` int unsigned NOT NULL DEFAULT 0,
	`pauses_sla` int unsigned NOT NULL DEFAULT 0,
	`is_active` int unsigned NOT NULL DEFAULT 1,
	CONSTRAINT `category_phases_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `phase_actions` (
	`phase_id` varchar(50) NOT NULL,
	`action_key` varchar(40) NOT NULL,
	`required` int unsigned NOT NULL DEFAULT 0,
	`allowed_roles` json NOT NULL,
	CONSTRAINT `phase_actions_phase_id_action_key_pk` PRIMARY KEY(`phase_id`,`action_key`)
);
--> statement-breakpoint
CREATE TABLE `ticket_phase_log` (
	`id` varchar(50) NOT NULL,
	`ticket_id` varchar(50) NOT NULL,
	`phase_id` varchar(50) NOT NULL,
	`entered_at` timestamp NOT NULL,
	`left_at` timestamp,
	`by_user` varchar(50),
	CONSTRAINT `ticket_phase_log_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `user_layanan` (
	`user_id` varchar(50) NOT NULL,
	`category_id` varchar(50) NOT NULL,
	`is_admin` int unsigned NOT NULL DEFAULT 0,
	CONSTRAINT `user_layanan_user_id_category_id_pk` PRIMARY KEY(`user_id`,`category_id`)
);
--> statement-breakpoint
ALTER TABLE `categories` ADD `code` varchar(10);--> statement-breakpoint
ALTER TABLE `categories` ADD `prefix` varchar(10);--> statement-breakpoint
ALTER TABLE `categories` ADD `item_label` varchar(50);--> statement-breakpoint
ALTER TABLE `categories` ADD `require_location` int unsigned DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `categories` ADD `allow_guest` int unsigned DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `categories` ADD `is_active` int unsigned DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `categories` ADD `sort_order` int unsigned DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `tickets` ADD `category_id` varchar(50);--> statement-breakpoint
ALTER TABLE `tickets` ADD `phase_id` varchar(50);--> statement-breakpoint
ALTER TABLE `tickets` ADD `outcome` varchar(20);--> statement-breakpoint
ALTER TABLE `tickets` ADD `guest_name` varchar(255);--> statement-breakpoint
ALTER TABLE `tickets` ADD `guest_contact` varchar(255);--> statement-breakpoint
ALTER TABLE `tickets` ADD `track_token_hash` varchar(64);--> statement-breakpoint
UPDATE `categories` SET `code` = 'SW', `prefix` = 'TIKSW', `item_label` = 'Aplikasi', `sort_order` = 1 WHERE `name` = 'IT Programmer';--> statement-breakpoint
UPDATE `categories` SET `code` = 'SP', `prefix` = 'TIKSP', `item_label` = 'Kendala', `sort_order` = 2 WHERE `name` = 'Support IT';--> statement-breakpoint
ALTER TABLE `categories` ADD CONSTRAINT `categories_code_unique` UNIQUE(`code`);--> statement-breakpoint
ALTER TABLE `sla_targets` ADD `category_id` varchar(50);--> statement-breakpoint
UPDATE `sla_targets` SET `category_id` = COALESCE(
  (SELECT `id` FROM `categories` WHERE `id` = 'CAT-02'),
  (SELECT `id` FROM `categories` WHERE `name` = 'IT Programmer' ORDER BY `id` LIMIT 1),
  (SELECT `id` FROM `categories` ORDER BY `id` LIMIT 1));--> statement-breakpoint
DELETE FROM `sla_targets` WHERE `category_id` IS NULL;--> statement-breakpoint
ALTER TABLE `sla_targets` MODIFY `category_id` varchar(50) NOT NULL;--> statement-breakpoint
ALTER TABLE `sla_targets` DROP PRIMARY KEY;--> statement-breakpoint
ALTER TABLE `sla_targets` ADD PRIMARY KEY(`category_id`,`priority_id`);--> statement-breakpoint
ALTER TABLE `category_phases` ADD CONSTRAINT `category_phases_category_id_categories_id_fk` FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `phase_actions` ADD CONSTRAINT `phase_actions_phase_id_category_phases_id_fk` FOREIGN KEY (`phase_id`) REFERENCES `category_phases`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ticket_phase_log` ADD CONSTRAINT `ticket_phase_log_ticket_id_tickets_id_fk` FOREIGN KEY (`ticket_id`) REFERENCES `tickets`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ticket_phase_log` ADD CONSTRAINT `ticket_phase_log_phase_id_category_phases_id_fk` FOREIGN KEY (`phase_id`) REFERENCES `category_phases`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ticket_phase_log` ADD CONSTRAINT `ticket_phase_log_by_user_users_id_fk` FOREIGN KEY (`by_user`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_layanan` ADD CONSTRAINT `user_layanan_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_layanan` ADD CONSTRAINT `user_layanan_category_id_categories_id_fk` FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_category_phases_category` ON `category_phases` (`category_id`);--> statement-breakpoint
CREATE INDEX `idx_ticket_phase_log_ticket` ON `ticket_phase_log` (`ticket_id`);--> statement-breakpoint
CREATE INDEX `idx_ticket_phase_log_phase` ON `ticket_phase_log` (`phase_id`);--> statement-breakpoint
CREATE INDEX `idx_user_layanan_category` ON `user_layanan` (`category_id`);--> statement-breakpoint
ALTER TABLE `sla_targets` ADD CONSTRAINT `sla_targets_category_id_categories_id_fk` FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tickets` ADD CONSTRAINT `tickets_category_id_categories_id_fk` FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tickets` ADD CONSTRAINT `tickets_phase_id_category_phases_id_fk` FOREIGN KEY (`phase_id`) REFERENCES `category_phases`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_tickets_category_id` ON `tickets` (`category_id`);--> statement-breakpoint
CREATE INDEX `idx_tickets_phase_id` ON `tickets` (`phase_id`);