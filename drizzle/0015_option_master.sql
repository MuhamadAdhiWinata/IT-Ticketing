CREATE TABLE `option_master` (
	`id` varchar(50) NOT NULL,
	`group_key` varchar(40) NOT NULL,
	`value` varchar(50) NOT NULL,
	`label` varchar(100) NOT NULL,
	`sort_order` int NOT NULL DEFAULT 0,
	`is_active` tinyint NOT NULL DEFAULT 1,
	`is_locked` tinyint NOT NULL DEFAULT 0,
	`category_id` varchar(50),
	CONSTRAINT `option_master_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_option_master_scope_value` UNIQUE(`group_key`,`category_id`,`value`)
);
--> statement-breakpoint
ALTER TABLE `tickets` ADD `contact_email` varchar(255);--> statement-breakpoint
ALTER TABLE `tickets` ADD `request_kind` varchar(50);--> statement-breakpoint
ALTER TABLE `tickets` ADD `request_nature` varchar(50);--> statement-breakpoint
ALTER TABLE `option_master` ADD CONSTRAINT `option_master_category_id_categories_id_fk` FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_option_master_group` ON `option_master` (`group_key`);