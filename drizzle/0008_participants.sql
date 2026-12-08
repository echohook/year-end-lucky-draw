CREATE TABLE IF NOT EXISTS `participants` (
	`number` integer PRIMARY KEY NOT NULL,
	`department` text DEFAULT '' NOT NULL,
	`name` text NOT NULL,
	`updated_at` integer NOT NULL
);
