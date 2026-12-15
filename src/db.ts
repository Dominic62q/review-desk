import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { HOME } from './config.ts';

mkdirSync(HOME, { recursive: true });
export const db = new DatabaseSync(join(HOME, 'desk.db'));
db.exec(`
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY, repo TEXT NOT NULL, pr INTEGER NOT NULL, status TEXT NOT NULL,
  options TEXT NOT NULL, created INTEGER NOT NULL, started INTEGER, finished INTEGER,
  error TEXT, confirmed INTEGER, dropped INTEGER, report TEXT, report_path TEXT
);
CREATE INDEX IF NOT EXISTS reviews_pr ON reviews (repo, pr, created);
CREATE TABLE IF NOT EXISTS events (review_id TEXT NOT NULL, seq INTEGER NOT NULL, ts INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (review_id, seq));
CREATE TABLE IF NOT EXISTS sessions (session_id TEXT PRIMARY KEY, review_id TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS worktrees (dir TEXT PRIMARY KEY, review_id TEXT NOT NULL, repo TEXT NOT NULL, removed INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`);

// Columns added after the first version.
for (const col of ['chat_session TEXT', 'notified INTEGER NOT NULL DEFAULT 0', 'head_oid TEXT', 'posted_url TEXT', 'posted_at INTEGER']) {
  try {
    db.exec(`ALTER TABLE reviews ADD COLUMN ${col}`);
  } catch {}
}

// Reviews made before head_oid existed: take the commit from their report.
db.exec("UPDATE reviews SET head_oid = json_extract(report, '$.pr.headRefOid') WHERE head_oid IS NULL AND report IS NOT NULL");

export function getSetting<T>(key: string, fallback: T): T {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? (JSON.parse(row.value) as T) : fallback;
}
export function setSetting(key: string, value: unknown): void {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
}