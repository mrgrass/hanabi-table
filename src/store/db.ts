import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

const g = globalThis as unknown as { __hanabiDb?: Database.Database };

const SCHEMA = `
CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY, name TEXT UNIQUE NOT NULL, token TEXT UNIQUE NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS tables (id TEXT PRIMARY KEY, name TEXT NOT NULL, config TEXT NOT NULL, seed TEXT, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS table_players (table_id TEXT NOT NULL, player_id TEXT NOT NULL, seat INTEGER NOT NULL, PRIMARY KEY (table_id, player_id));
CREATE TABLE IF NOT EXISTS games (id INTEGER PRIMARY KEY AUTOINCREMENT, table_id TEXT NOT NULL, number INTEGER NOT NULL, config TEXT NOT NULL, players TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS events (game_id INTEGER NOT NULL, seq INTEGER NOT NULL, action TEXT NOT NULL, ts INTEGER NOT NULL, PRIMARY KEY (game_id, seq));
CREATE TABLE IF NOT EXISTS retro (id INTEGER PRIMARY KEY AUTOINCREMENT, table_id TEXT NOT NULL, game_id INTEGER NOT NULL, player_id TEXT NOT NULL, message TEXT NOT NULL, ts INTEGER NOT NULL);
`;

export function db(): Database.Database {
  if (!g.__hanabiDb) {
    const file = process.env.HANABI_DB ?? path.join(process.cwd(), "data", "hanabi.db");
    if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
    const d = new Database(file);
    d.pragma("journal_mode = WAL");
    d.exec(SCHEMA);
    const cols = (d.prepare("PRAGMA table_info(tables)").all() as { name: string }[]).map((c) => c.name);
    const pcols = (d.prepare("PRAGMA table_info(players)").all() as { name: string }[]).map((c) => c.name);
    if (!pcols.includes("human")) d.exec("ALTER TABLE players ADD COLUMN human INTEGER NOT NULL DEFAULT 0");
    if (!cols.includes("max_games")) d.exec("ALTER TABLE tables ADD COLUMN max_games INTEGER");
    if (!cols.includes("closed")) d.exec("ALTER TABLE tables ADD COLUMN closed INTEGER NOT NULL DEFAULT 0");
    g.__hanabiDb = d;
  }
  return g.__hanabiDb;
}

/** Test helper: drop the cached connection. */
export function resetDb() {
  g.__hanabiDb?.close();
  g.__hanabiDb = undefined;
}
