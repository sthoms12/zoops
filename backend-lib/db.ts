import { Database } from "bun:sqlite";
import { mkdirSync } from "fs";
import { join } from "path";

const DATA_DIR = join(import.meta.dir, "../data");
mkdirSync(DATA_DIR, { recursive: true });

export const db = new Database(join(DATA_DIR, "zoops.db"), { create: true });
db.run("PRAGMA journal_mode=WAL");
db.run("PRAGMA foreign_keys=ON");
db.run("PRAGMA synchronous=NORMAL");
// Retry up to 5s on a locked DB instead of throwing immediately
db.run("PRAGMA busy_timeout=5000");

export function initDb() {
  db.run(`CREATE TABLE IF NOT EXISTS workflows (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    status TEXT DEFAULT 'unknown',
    failure_count INTEGER DEFAULT 0,
    success_rate REAL DEFAULT 0,
    last_run_at TEXT,
    last_success_at TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS workflow_runs (
    id TEXT PRIMARY KEY,
    workflow_id TEXT,
    workflow_name TEXT,
    input_prompt TEXT,
    output TEXT,
    summary TEXT,
    status TEXT DEFAULT 'pending',
    review_status TEXT DEFAULT 'pending',
    error TEXT,
    duration_ms INTEGER,
    notes TEXT,
    reviewer_notes TEXT,
    reviewed_by TEXT,
    started_at TEXT,
    completed_at TEXT,
    reviewed_at TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS services (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    path TEXT,
    type TEXT DEFAULT 'unknown',
    status TEXT DEFAULT 'unknown',
    endpoint TEXT,
    port INTEGER,
    last_checked_at TEXT,
    notes TEXT,
    is_auto_detected INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  )`);
  for (const migration of [
    "ALTER TABLE services ADD COLUMN last_health_checked_at TEXT",
    "ALTER TABLE services ADD COLUMN response_ms INTEGER",
    "ALTER TABLE services ADD COLUMN http_status INTEGER",
    "ALTER TABLE services ADD COLUMN consecutive_failures INTEGER DEFAULT 0",
    "ALTER TABLE services ADD COLUMN last_success_at TEXT",
    "ALTER TABLE services ADD COLUMN last_error TEXT",
  ]) {
    try { db.run(migration); } catch {}
  }

  db.run(`CREATE TABLE IF NOT EXISTS service_check_history (
    id TEXT PRIMARY KEY,
    service_id TEXT NOT NULL,
    status TEXT NOT NULL,
    response_ms INTEGER,
    http_status INTEGER,
    error TEXT,
    checked_at TEXT NOT NULL,
    FOREIGN KEY(service_id) REFERENCES services(id) ON DELETE CASCADE
  )`);
  db.run("CREATE INDEX IF NOT EXISTS idx_service_check_history_service_time ON service_check_history(service_id, checked_at DESC)");

  db.run(`CREATE TABLE IF NOT EXISTS skills_personas (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    name TEXT NOT NULL,
    path TEXT,
    purpose TEXT,
    notes TEXT,
    related_workflow TEXT,
    last_reviewed_at TEXT,
    is_auto_detected INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS discovered_items (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    name TEXT NOT NULL,
    path TEXT,
    description TEXT,
    metadata TEXT,
    discovered_at TEXT DEFAULT (datetime('now')),
    last_seen_at TEXT DEFAULT (datetime('now'))
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS review_items (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    ref_id TEXT,
    title TEXT,
    description TEXT,
    status TEXT DEFAULT 'pending',
    priority TEXT DEFAULT 'normal',
    notes TEXT,
    reviewed_at TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS health_snapshots (
    id TEXT PRIMARY KEY,
    timestamp TEXT DEFAULT (datetime('now')),
    overall_status TEXT,
    uptime_seconds INTEGER,
    load_avg TEXT,
    disk_used_percent REAL,
    disk_used_gb REAL,
    disk_total_gb REAL,
    mem_used_mb INTEGER,
    mem_total_mb INTEGER,
    mem_used_percent REAL,
    process_count INTEGER,
    bun_version TEXT,
    node_version TEXT,
    sqlite_version TEXT,
    failed_runs_24h INTEGER DEFAULT 0,
    pending_reviews INTEGER DEFAULT 0,
    stale_workflows INTEGER DEFAULT 0,
    service_count INTEGER DEFAULT 0,
    details TEXT
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT,
    updated_at TEXT DEFAULT (datetime('now'))
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS app_events (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'backend',
    message TEXT,
    stack TEXT,
    context TEXT,
    timestamp TEXT NOT NULL DEFAULT (datetime('now'))
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS zo_automations (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    category TEXT DEFAULT 'General',
    delivery_method TEXT,
    schedule_summary TEXT,
    next_run TEXT,
    active INTEGER DEFAULT 1,
    instruction_summary TEXT,
    user_notes TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  )`);

  // Migration: add user_notes to existing databases
  try { db.run("ALTER TABLE zo_automations ADD COLUMN user_notes TEXT"); } catch {}

  db.run(`CREATE TABLE IF NOT EXISTS automation_sync_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    source TEXT,
    source_updated_at TEXT,
    last_attempt_at TEXT,
    last_success_at TEXT,
    last_error TEXT,
    record_count INTEGER DEFAULT 0,
    complete INTEGER DEFAULT 0,
    updated_at TEXT DEFAULT (datetime('now'))
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS scan_deltas (
    id TEXT PRIMARY KEY,
    scan_at TEXT DEFAULT (datetime('now')),
    total_count INTEGER DEFAULT 0,
    added_count INTEGER DEFAULT 0,
    removed_count INTEGER DEFAULT 0,
    items_added TEXT DEFAULT '[]',
    items_removed TEXT DEFAULT '[]'
  )`);

  // Keep event log from growing unboundedly — prune on startup
  db.run("DELETE FROM app_events WHERE timestamp < datetime('now', '-30 days')");
}

export function generateId(): string {
  return Math.random().toString(36).substring(2, 10) + Date.now().toString(36);
}

export function now(): string {
  return new Date().toISOString();
}
