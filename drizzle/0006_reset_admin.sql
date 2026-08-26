INSERT INTO `users` (`username`, `password_hash`, `password_salt`, `iterations`, `created_at`) VALUES
('admin', 'e27995ed632d70468217b7682790ad78ddd648b82cd7ef12132b18d60553d3e5', '662960d47cbda4404734f9e09e0df619', 210000, 0)
ON CONFLICT(`username`) DO UPDATE SET
  `password_hash` = excluded.`password_hash`,
  `password_salt` = excluded.`password_salt`,
  `iterations` = excluded.`iterations`;
--> statement-breakpoint
DELETE FROM `sessions` WHERE `user_id` = (SELECT `id` FROM `users` WHERE `username` = 'admin');
