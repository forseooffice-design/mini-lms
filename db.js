// db.js — SQLite database (file-based, zero external services)
// Primary driver: better-sqlite3 (fast, standard). If it isn't built on the
// host, fall back to Node's built-in SQLite (node:sqlite) automatically.
const path = require('path');
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'lms.db');

let db;
try {
  const Database = require('better-sqlite3');
  db = new Database(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL');
} catch (e) {
  // Fallback: built-in SQLite (Node 22.5+). Same prepare/get/all/run API.
  const { DatabaseSync } = require('node:sqlite');
  db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL');
  console.log('[db] using built-in node:sqlite (better-sqlite3 not available)');
}

// --- Schema ---
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  email         TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at    TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS courses (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  title       TEXT NOT NULL,
  description TEXT,
  price       INTEGER NOT NULL DEFAULT 0   -- price in smallest currency unit (e.g. paise/cents)
);

CREATE TABLE IF NOT EXISTS videos (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  course_id INTEGER NOT NULL,
  title     TEXT NOT NULL,
  filename  TEXT NOT NULL,           -- file inside /videos
  position  INTEGER NOT NULL DEFAULT 0,
  is_free   INTEGER NOT NULL DEFAULT 0,  -- 1 = free for everyone
  FOREIGN KEY (course_id) REFERENCES courses(id)
);

CREATE TABLE IF NOT EXISTS purchases (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL,
  course_id  INTEGER NOT NULL,
  amount     INTEGER NOT NULL,
  status     TEXT NOT NULL DEFAULT 'paid',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (user_id, course_id),
  FOREIGN KEY (user_id)  REFERENCES users(id),
  FOREIGN KEY (course_id) REFERENCES courses(id)
);
`);

module.exports = db;
