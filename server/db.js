import { createClient } from '@libsql/client';
import bcrypt from 'bcryptjs';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'trainer', 'client')),
    trainer_id INTEGER REFERENCES users(id),
    active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS invites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL CHECK (role IN ('trainer', 'client')),
    trainer_id INTEGER REFERENCES users(id),
    created_by INTEGER NOT NULL REFERENCES users(id),
    label TEXT NOT NULL DEFAULT '',
    expires_at INTEGER NOT NULL,
    used_at INTEGER
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    expires_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS workouts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    trainer_id INTEGER NOT NULL REFERENCES users(id),
    date TEXT NOT NULL,
    title TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    exercises TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS workouts_by_date ON workouts(date, trainer_id)`,
  `CREATE TABLE IF NOT EXISTS assignments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workout_id INTEGER NOT NULL REFERENCES workouts(id),
    client_id INTEGER NOT NULL REFERENCES users(id),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done')),
    results TEXT NOT NULL DEFAULT '{}',
    rating INTEGER,
    client_note TEXT NOT NULL DEFAULT '',
    hr_avg INTEGER,
    hr_max INTEGER,
    duration_min INTEGER,
    completed_at INTEGER,
    UNIQUE (workout_id, client_id)
  )`,
  `CREATE INDEX IF NOT EXISTS assignments_by_client ON assignments(client_id)`,
];

/** `file:...` runs on a local SQLite file, `libsql://...` on a hosted Turso database. */
export async function openDb({ url, authToken }) {
  const client = createClient({ url, authToken });
  await client.batch(SCHEMA, 'write');
  return {
    client,
    all: async (sql, args = []) => (await client.execute({ sql, args })).rows,
    get: async (sql, args = []) => (await client.execute({ sql, args })).rows[0],
    run: (sql, args = []) => client.execute({ sql, args }),
    batch: (statements) => client.batch(statements, 'write'),
    close: () => client.close(),
  };
}

/**
 * The first admin comes from the environment, so its login never lives in the code.
 * `name` is what others see, so that it doesn't give the username away.
 */
export async function ensureAdmin(db, { username, password, name = 'Gorvin WS' }) {
  if (await db.get(`SELECT id FROM users WHERE role = 'admin'`)) return;
  if (!username || !password || password.length < 8) {
    throw new Error(
      'Nincs még főadmin. Add meg az ADMIN_USERNAME és az ADMIN_PASSWORD (legalább 8 karakter) környezeti változót.',
    );
  }
  await db.run(
    `INSERT INTO users (username, name, password_hash, role, created_at) VALUES (?, ?, ?, 'admin', ?)`,
    [username, name, await bcrypt.hash(password, 12), Date.now()],
  );
}
