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
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS workouts_by_date ON workouts(date, trainer_id)`,
  `CREATE TABLE IF NOT EXISTS assignments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workout_id INTEGER NOT NULL REFERENCES workouts(id),
    client_id INTEGER NOT NULL REFERENCES users(id),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done')),
    client_note TEXT NOT NULL DEFAULT '',
    hr_avg INTEGER,
    hr_max INTEGER,
    duration_min INTEGER,
    completed_at INTEGER,
    UNIQUE (workout_id, client_id)
  )`,
  `CREATE INDEX IF NOT EXISTS assignments_by_client ON assignments(client_id)`,
  `CREATE TABLE IF NOT EXISTS groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL REFERENCES users(id),
    name TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS group_members (
    group_id INTEGER NOT NULL REFERENCES groups(id),
    client_id INTEGER NOT NULL REFERENCES users(id),
    PRIMARY KEY (group_id, client_id)
  )`,
  `CREATE TABLE IF NOT EXISTS checkins (
    client_id INTEGER NOT NULL REFERENCES users(id),
    date TEXT NOT NULL,
    sleep INTEGER NOT NULL,
    energy INTEGER NOT NULL,
    soreness INTEGER NOT NULL,
    PRIMARY KEY (client_id, date)
  )`,
  `CREATE TABLE IF NOT EXISTS records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id INTEGER NOT NULL REFERENCES users(id),
    name TEXT NOT NULL,
    value REAL NOT NULL,
    unit TEXT NOT NULL,
    lower_better INTEGER NOT NULL DEFAULT 0,
    date TEXT NOT NULL
  )`,
  // These cascade, so that an earlier version can still delete an account after a rollback
  `CREATE TABLE IF NOT EXISTS profiles (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    birth_year INTEGER,
    sex TEXT NOT NULL DEFAULT '',
    goal TEXT NOT NULL DEFAULT '',
    height_cm INTEGER,
    max_hr INTEGER,
    shared INTEGER NOT NULL DEFAULT 0, -- whether the client's coach may see it
    headline TEXT NOT NULL DEFAULT '',
    bio TEXT NOT NULL DEFAULT '',
    specialties TEXT NOT NULL DEFAULT '',
    qualifications TEXT NOT NULL DEFAULT '',
    services TEXT NOT NULL DEFAULT ''
  )`,
  `CREATE TABLE IF NOT EXISTS photos (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    jpeg BLOB NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS weights (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    kg REAL NOT NULL,
    UNIQUE (client_id, date)
  )`,
  `CREATE TABLE IF NOT EXISTS competitions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    date TEXT NOT NULL,
    result TEXT NOT NULL DEFAULT ''
  )`,
  `CREATE TABLE IF NOT EXISTS competition_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    competition_id INTEGER NOT NULL REFERENCES competitions(id) ON DELETE CASCADE,
    author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    trainer_id INTEGER REFERENCES users(id), -- the client's coach at the time; a later one can't read it
    text TEXT NOT NULL,
    at INTEGER NOT NULL
  )`,
  // What the client did on their own, besides the coach's plan
  `CREATE TABLE IF NOT EXISTS own_workouts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    trainer_id INTEGER REFERENCES users(id), -- the client's coach at the time; a later one can't read it
    date TEXT NOT NULL,
    kind TEXT NOT NULL,
    km REAL,
    duration_min INTEGER,
    effort INTEGER, -- how hard it was, 1 to 10
    note TEXT NOT NULL DEFAULT ''
  )`,
  `CREATE INDEX IF NOT EXISTS own_workouts_by_client ON own_workouts(client_id, date)`,
  `CREATE TABLE IF NOT EXISTS consents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    kind TEXT NOT NULL CHECK (kind IN ('adult', 'notice', 'health')),
    granted INTEGER NOT NULL,
    version TEXT NOT NULL,
    at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS records_by_client ON records(client_id)`,
];

// Columns that came after the first release. Only ever add here: live databases
// are upgraded in place, and the previous version must still run on the result.
const ADDED_COLUMNS = {
  users: {
    terms_version: `TEXT NOT NULL DEFAULT ''`,
    health_consent: 'INTEGER', // null until asked
    effort_consent: 'INTEGER', // 1 once they accepted the health text that also names how hard a workout was
    notice_seen: `TEXT NOT NULL DEFAULT ''`, // the last version of the notice whose changes they were told about
    photo_at: 'INTEGER', // when the picture in `photos` last changed
    notices_seen: `TEXT NOT NULL DEFAULT ''`, // the day of the last summary they opened
    evening: 'INTEGER NOT NULL DEFAULT 1', // whether a coach wants the evening summary
    evening_ungrouped: `TEXT NOT NULL DEFAULT 'daily'`, // the same as groups.evening, for the clients in no group
    deleted_at: 'INTEGER', // only coaches: the row stays, without a name, under the workouts they wrote
  },
  assignments: {
    coach_reply: `TEXT NOT NULL DEFAULT ''`,
    coach_reply_by: 'INTEGER REFERENCES users(id)',
    reply_seen: 'INTEGER NOT NULL DEFAULT 1',
    kind: `TEXT NOT NULL DEFAULT ''`, // a key of KINDS, once the client has told
    km: 'REAL',
    effort: 'INTEGER', // how hard it was, 1 to 10
  },
  groups: {
    evening: `TEXT NOT NULL DEFAULT 'daily'`, // when it is in the coach's evening summary: daily, missed (only then), off
  },
};

async function addColumns(client) {
  for (const [table, columns] of Object.entries(ADDED_COLUMNS)) {
    const { rows } = await client.execute(`PRAGMA table_info(${table})`);
    const present = new Set(rows.map((row) => row.name));
    for (const [name, type] of Object.entries(columns)) {
      if (!present.has(name)) await client.execute(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
    }
  }
}

/** `file:...` runs on a local SQLite file, `libsql://...` on a hosted Turso database. */
export async function openDb({ url, authToken }) {
  const client = createClient({ url, authToken });
  await client.batch(SCHEMA, 'write');
  await addColumns(client);
  // The label is somebody's name, and nothing needs it once the invite is used
  await client.execute(`UPDATE invites SET label = '' WHERE used_at IS NOT NULL AND label <> ''`);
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
