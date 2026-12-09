import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  passwordSalt: text("password_salt").notNull(),
  iterations: integer("iterations").notNull(),
  createdAt: integer("created_at").notNull(),
});

export const sessions = sqliteTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: integer("expires_at").notNull(),
  createdAt: integer("created_at").notNull(),
}, (table) => [index("sessions_expires_at_idx").on(table.expiresAt)]);

export const appSettings = sqliteTable("app_settings", {
  id: integer("id").primaryKey(),
  theme: text("theme").notNull(),
  logo: text("logo").notNull(),
  background: text("background").notNull().default(""),
  participantCount: integer("participant_count").notNull().default(100),
  prizesJson: text("prizes_json").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const loginAttempts = sqliteTable("login_attempts", {
  clientKey: text("client_key").primaryKey(),
  attempts: integer("attempts").notNull(),
  windowStartedAt: integer("window_started_at").notNull(),
}, (table) => [index("login_attempts_window_idx").on(table.windowStartedAt)]);

export const mediaAssets = sqliteTable("media_assets", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull(),
  name: text("name").notNull(),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  dataBase64: text("data_base64").notNull().default(""),
  createdAt: integer("created_at").notNull(),
});

export const drawState = sqliteTable("draw_state", {
  id: integer("id").primaryKey(),
  round: integer("round").notNull().default(1),
  drawnJson: text("drawn_json").notNull().default("[]"),
  disqualifiedJson: text("disqualified_json").notNull().default("[]"),
  completedPrizeIdsJson: text("completed_prize_ids_json").notNull().default("[]"),
  resultsJson: text("results_json").notNull().default("{}"),
  updatedAt: integer("updated_at").notNull(),
});

export const participants = sqliteTable("participants", {
  number: integer("number").primaryKey(),
  department: text("department").notNull().default(""),
  name: text("name").notNull(),
  updatedAt: integer("updated_at").notNull(),
});
