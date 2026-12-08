CREATE TABLE IF NOT EXISTS `draw_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`round` integer DEFAULT 1 NOT NULL,
	`drawn_json` text DEFAULT '[]' NOT NULL,
	`disqualified_json` text DEFAULT '[]' NOT NULL,
	`completed_prize_ids_json` text DEFAULT '[]' NOT NULL,
	`results_json` text DEFAULT '{}' NOT NULL,
	`updated_at` integer NOT NULL
);
