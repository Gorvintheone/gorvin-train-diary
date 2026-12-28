import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import bcrypt from 'bcryptjs';
import * as v from './validate.js';

const DAY = 24 * 60 * 60 * 1000;
const SESSION_DAYS = 30;
const INVITE_DAYS = 14;
const COOKIE = 'gorvin_session';
const DUMMY_HASH = bcrypt.hashSync(crypto.randomUUID(), 12);
// No 0/O or 1/I, because people read these out loud
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const { fail } = v;
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');
const randomCode = (length) =>
  Array.from({ length }, () => CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)]).join('');

function createLimiter(max, windowMs) {
  const hits = new Map();
  const current = (key) => {
    const entry = hits.get(key);
    if (entry && entry.until > Date.now()) return entry;
    hits.delete(key);
    return null;
  };
  return {
    blocked: (key) => (current(key)?.count ?? 0) >= max,
    add(key) {
      if (hits.size > 10_000) for (const k of hits.keys()) current(k);
      const entry = current(key) ?? { count: 0, until: Date.now() + windowMs };
      entry.count += 1;
      hits.set(key, entry);
    },
    clear: (key) => hits.delete(key),
  };
}

const publicUser = (user) => ({
  id: user.id,
  username: user.username,
  name: user.name,
  role: user.role,
  trainerId: user.trainer_id,
  active: Boolean(user.active),
});

// Whatever a client has written stays for good; the SQL and the JS below must agree
const LOGGED = `(status = 'done' OR client_note <> '' OR hr_avg IS NOT NULL OR hr_max IS NOT NULL OR duration_min IS NOT NULL)`;
const isLogged = (row) =>
  row.status === 'done' || row.client_note !== '' || [row.hr_avg, row.hr_max, row.duration_min].some((value) => value !== null);

const publicLog = (row) => ({
  id: row.id,
  logged: isLogged(row),
  status: row.status,
  clientNote: row.client_note,
  hrAvg: row.hr_avg,
  hrMax: row.hr_max,
  durationMin: row.duration_min,
  completedAt: row.completed_at,
});

const publicWorkout = (row) => ({
  id: row.id,
  trainerId: row.trainer_id,
  trainerName: row.trainer_name,
  date: row.date,
  title: row.title,
  notes: row.notes,
});

export function createApp(db, { production = false, distDir } = {}) {
  const app = express();
  const loginByUser = createLimiter(8, 15 * 60 * 1000);
  const attemptsByIp = createLimiter(60, 15 * 60 * 1000);

  app.disable('x-powered-by');
  if (production) app.set('trust proxy', 1);

  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
    });
    if (production) {
      res.set({
        'Strict-Transport-Security': 'max-age=31536000',
        'Content-Security-Policy':
          "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
      });
    }
    next();
  });

  const api = express.Router();
  app.use('/api', api);

  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const { origin, host } = req.headers;
    if (origin && req.method !== 'GET') {
      if (!URL.canParse(origin) || new URL(origin).host !== host) fail(403, 'Idegen oldalról érkező kérés.');
    }
    next();
  });
  api.use(express.json({ limit: '200kb' }));

  const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: production, path: '/' };

  async function startSession(res, userId) {
    const token = crypto.randomBytes(32).toString('base64url');
    const expires = Date.now() + SESSION_DAYS * DAY;
    await db.batch([
      { sql: 'DELETE FROM sessions WHERE expires_at < ?', args: [Date.now()] },
      { sql: 'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', args: [sha256(token), userId, expires] },
    ]);
    res.cookie(COOKIE, token, { ...cookieOptions, maxAge: SESSION_DAYS * DAY });
  }

  const readToken = (req) =>
    req.headers.cookie
      ?.split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${COOKIE}=`))
      ?.slice(COOKIE.length + 1);

  // ---------- Public routes ----------

  api.post('/login', async (req, res) => {
    const name = String(req.body?.username ?? '').trim();
    const pass = String(req.body?.password ?? '');
    const key = `${req.ip}|${name.toLowerCase()}`;
    if (loginByUser.blocked(key) || attemptsByIp.blocked(req.ip)) {
      fail(429, 'Túl sok sikertelen próbálkozás. Próbáld újra 15 perc múlva.');
    }
    const user = await db.get('SELECT * FROM users WHERE username = ?', [name]);
    const matches = await bcrypt.compare(pass, user?.password_hash ?? DUMMY_HASH);
    if (!user || !matches || !user.active) {
      loginByUser.add(key);
      attemptsByIp.add(req.ip);
      fail(401, 'Hibás felhasználónév vagy jelszó.');
    }
    loginByUser.clear(key);
    await startSession(res, user.id);
    res.json({ user: publicUser(user) });
  });

  const findInvite = async (req, rawCode) => {
    if (attemptsByIp.blocked(req.ip)) fail(429, 'Túl sok próbálkozás. Próbáld újra 15 perc múlva.');
    const code = String(rawCode ?? '').trim().toUpperCase();
    const invite = await db.get(
      `SELECT i.*, t.name AS trainer_name FROM invites i LEFT JOIN users t ON t.id = i.trainer_id
       WHERE i.code = ? AND i.used_at IS NULL AND i.expires_at > ?`,
      [code, Date.now()],
    );
    if (!invite) {
      attemptsByIp.add(req.ip);
      fail(404, 'Ez a meghívó érvénytelen, lejárt, vagy már felhasználták.');
    }
    return invite;
  };

  api.get('/invite/:code', async (req, res) => {
    const invite = await findInvite(req, req.params.code);
    res.json({ role: invite.role, trainerName: invite.trainer_name, label: invite.label });
  });

  api.post('/register', async (req, res) => {
    const invite = await findInvite(req, req.body?.code);
    const name = v.text(req.body.name, 'Név', { min: 2, max: 60 });
    const username = v.username(req.body.username);
    const hash = await bcrypt.hash(v.password(req.body.password), 12);

    // Claim first, so that two people can't both use the same code
    const claim = await db.run('UPDATE invites SET used_at = ? WHERE id = ? AND used_at IS NULL', [Date.now(), invite.id]);
    if (claim.rowsAffected !== 1) fail(409, 'Ezt a meghívót épp most használták fel.');
    let userId;
    try {
      const inserted = await db.run(
        `INSERT INTO users (username, name, password_hash, role, trainer_id, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
        [username, name, hash, invite.role, invite.trainer_id, Date.now()],
      );
      userId = Number(inserted.lastInsertRowid);
    } catch (error) {
      await db.run('UPDATE invites SET used_at = NULL WHERE id = ?', [invite.id]);
      if (String(error.message).includes('UNIQUE')) fail(409, 'Ez a felhasználónév már foglalt.');
      throw error;
    }
    await startSession(res, userId);
    res.status(201).json({ user: publicUser(await db.get('SELECT * FROM users WHERE id = ?', [userId])) });
  });

  // ---------- Everything below needs a signed-in user ----------

  api.use(async (req, res, next) => {
    const token = readToken(req);
    const user =
      token &&
      (await db.get(
        `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1`,
        [sha256(token), Date.now()],
      ));
    if (!user) fail(401, 'Jelentkezz be.');
    req.user = user;
    next();
  });

  const only = (...roles) => (req, res, next) => {
    if (!roles.includes(req.user.role)) fail(403, 'Ehhez nincs jogosultságod.');
    next();
  };
  const coach = only('admin', 'trainer');

  api.get('/me', async (req, res) => {
    const trainer =
      req.user.trainer_id && (await db.get('SELECT name FROM users WHERE id = ?', [req.user.trainer_id]));
    res.json({ user: { ...publicUser(req.user), trainerName: trainer?.name ?? null } });
  });

  api.post('/logout', async (req, res) => {
    await db.run('DELETE FROM sessions WHERE token_hash = ?', [sha256(readToken(req))]);
    res.clearCookie(COOKIE, cookieOptions).json({ ok: true });
  });

  api.post('/me/password', async (req, res) => {
    const matches = await bcrypt.compare(String(req.body?.current ?? ''), req.user.password_hash);
    if (!matches) fail(400, 'A jelenlegi jelszó nem stimmel.');
    const hash = await bcrypt.hash(v.password(req.body.next), 12);
    await db.batch([
      { sql: 'UPDATE users SET password_hash = ? WHERE id = ?', args: [hash, req.user.id] },
      { sql: 'DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?', args: [req.user.id, sha256(readToken(req))] },
    ]);
    res.json({ ok: true });
  });

  // ---------- People and invites ----------

  const requireCoachId = async (id) => {
    const row = await db.get(`SELECT id FROM users WHERE id = ? AND role IN ('admin', 'trainer') AND active = 1`, [id ?? null]);
    if (!row) fail(400, 'Nincs ilyen edző.');
    return row.id;
  };

  api.get('/people', coach, async (req, res) => {
    const admin = req.user.role === 'admin';
    const clients = await db.all(
      `SELECT * FROM users WHERE role = 'client' ${admin ? '' : 'AND trainer_id = ?'} ORDER BY name COLLATE NOCASE`,
      admin ? [] : [req.user.id],
    );
    const trainers = admin
      ? await db.all(`SELECT * FROM users WHERE role IN ('admin', 'trainer') ORDER BY role, name COLLATE NOCASE`)
      : [req.user];
    res.json({ clients: clients.map(publicUser), trainers: trainers.map(publicUser) });
  });

  api.patch('/users/:id', only('admin'), async (req, res) => {
    const target = await db.get(`SELECT * FROM users WHERE id = ? AND role <> 'admin'`, [req.params.id]);
    if (!target) fail(404, 'Nincs ilyen felhasználó.');
    let trainerId = target.trainer_id;
    if (req.body?.trainerId !== undefined) {
      if (target.role !== 'client') fail(400, 'Csak klienst lehet edzőhöz sorolni.');
      trainerId = await requireCoachId(req.body.trainerId);
    }
    const active = typeof req.body?.active === 'boolean' ? Number(req.body.active) : target.active;
    const statements = [
      { sql: 'UPDATE users SET trainer_id = ?, active = ? WHERE id = ?', args: [trainerId, active, target.id] },
    ];
    if (!active) statements.push({ sql: 'DELETE FROM sessions WHERE user_id = ?', args: [target.id] });
    await db.batch(statements);
    res.json({ user: publicUser({ ...target, trainer_id: trainerId, active }) });
  });

  api.post('/users/:id/reset-password', coach, async (req, res) => {
    const target = await db.get(`SELECT * FROM users WHERE id = ? AND role <> 'admin'`, [req.params.id]);
    const allowed = target && (req.user.role === 'admin' || (target.role === 'client' && target.trainer_id === req.user.id));
    if (!allowed) fail(404, 'Nincs ilyen felhasználó.');
    const temporary = randomCode(10);
    await db.batch([
      { sql: 'UPDATE users SET password_hash = ? WHERE id = ?', args: [await bcrypt.hash(temporary, 12), target.id] },
      { sql: 'DELETE FROM sessions WHERE user_id = ?', args: [target.id] },
    ]);
    res.json({ password: temporary });
  });

  api.get('/invites', coach, async (req, res) => {
    const admin = req.user.role === 'admin';
    const rows = await db.all(
      `SELECT i.*, t.name AS trainer_name FROM invites i LEFT JOIN users t ON t.id = i.trainer_id
       WHERE i.used_at IS NULL AND i.expires_at > ? ${admin ? '' : 'AND i.trainer_id = ?'} ORDER BY i.id DESC`,
      admin ? [Date.now()] : [Date.now(), req.user.id],
    );
    res.json({
      invites: rows.map((row) => ({
        id: row.id,
        code: row.code,
        role: row.role,
        label: row.label,
        trainerName: row.trainer_name,
        expiresAt: row.expires_at,
      })),
    });
  });

  api.post('/invites', coach, async (req, res) => {
    const role = req.body?.role === 'trainer' ? 'trainer' : 'client';
    if (role === 'trainer' && req.user.role !== 'admin') fail(403, 'Edzőt csak a főadmin hívhat meg.');
    const label = v.text(req.body?.label, 'Kinek szól', { max: 60 });
    let trainerId = null;
    if (role === 'client') {
      trainerId = req.user.role === 'admin' ? await requireCoachId(req.body?.trainerId ?? req.user.id) : req.user.id;
    }
    const code = randomCode(10);
    await db.run(
      'INSERT INTO invites (code, role, trainer_id, created_by, label, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
      [code, role, trainerId, req.user.id, label, Date.now() + INVITE_DAYS * DAY],
    );
    res.status(201).json({ code });
  });

  api.delete('/invites/:id', coach, async (req, res) => {
    const admin = req.user.role === 'admin';
    const result = await db.run(
      `DELETE FROM invites WHERE id = ? AND used_at IS NULL ${admin ? '' : 'AND trainer_id = ?'}`,
      admin ? [req.params.id] : [req.params.id, req.user.id],
    );
    if (!result.rowsAffected) fail(404, 'Nincs ilyen meghívó.');
    res.json({ ok: true });
  });

  // ---------- Workouts, as the coach sees them ----------

  async function listWorkouts(where, args) {
    const workouts = await db.all(
      `SELECT w.*, t.name AS trainer_name FROM workouts w JOIN users t ON t.id = w.trainer_id
       WHERE ${where} ORDER BY w.date, w.id`,
      args,
    );
    const assignments = await db.all(
      `SELECT a.*, c.name AS client_name FROM assignments a
       JOIN users c ON c.id = a.client_id JOIN workouts w ON w.id = a.workout_id
       WHERE ${where} ORDER BY c.name COLLATE NOCASE`,
      args,
    );
    const byWorkout = Map.groupBy(assignments, (row) => row.workout_id);
    return workouts.map((row) => ({
      ...publicWorkout(row),
      assignments: (byWorkout.get(row.id) ?? []).map((a) => ({
        ...publicLog(a),
        clientId: a.client_id,
        clientName: a.client_name,
      })),
    }));
  }

  const ownWorkout = async (req) => {
    const row = await db.get('SELECT * FROM workouts WHERE id = ?', [req.params.id]);
    if (!row || (req.user.role !== 'admin' && row.trainer_id !== req.user.id)) fail(404, 'Nincs ilyen edzés.');
    return row;
  };

  async function readWorkoutBody(req, alreadyAssigned = []) {
    const { body = {} } = req;
    const clientIds = v.ids(body.clientIds ?? []);
    const admin = req.user.role === 'admin';
    const mine = await db.all(
      `SELECT id FROM users WHERE role = 'client' AND active = 1 ${admin ? '' : 'AND trainer_id = ?'}`,
      admin ? [] : [req.user.id],
    );
    // A client who has since moved to another coach may stay on an existing workout
    const allowed = new Set([...mine.map((row) => row.id), ...alreadyAssigned]);
    if (!clientIds.every((id) => allowed.has(id))) fail(403, 'Csak a saját klienseidnek oszthatsz ki edzést.');
    return {
      date: v.date(body.date),
      title: v.text(body.title, 'Edzés neve', { min: 1, max: 80 }),
      notes: v.text(body.notes, 'Edzés leírása', { min: 1, max: 5000 }),
      clientIds,
    };
  }

  api.get('/workouts', coach, async (req, res) => {
    const range = [v.date(req.query.from), v.date(req.query.to)];
    const admin = req.user.role === 'admin';
    const workouts = await listWorkouts(
      `w.date BETWEEN ? AND ? ${admin ? '' : 'AND w.trainer_id = ?'}`,
      admin ? range : [...range, req.user.id],
    );
    res.json({ workouts });
  });

  api.post('/workouts', coach, async (req, res) => {
    const data = await readWorkoutBody(req);
    const tx = await db.client.transaction('write');
    let id;
    try {
      const inserted = await tx.execute({
        sql: 'INSERT INTO workouts (trainer_id, date, title, notes, created_at) VALUES (?, ?, ?, ?, ?)',
        args: [req.user.id, data.date, data.title, data.notes, Date.now()],
      });
      id = Number(inserted.lastInsertRowid);
      for (const clientId of data.clientIds) {
        await tx.execute({ sql: 'INSERT INTO assignments (workout_id, client_id) VALUES (?, ?)', args: [id, clientId] });
      }
      await tx.commit();
    } finally {
      tx.close();
    }
    res.status(201).json({ workout: (await listWorkouts('w.id = ?', [id]))[0] });
  });

  api.put('/workouts/:id', coach, async (req, res) => {
    const workout = await ownWorkout(req);
    const existing = await db.all('SELECT * FROM assignments WHERE workout_id = ?', [workout.id]);
    const data = await readWorkoutBody(req, existing.map((row) => row.client_id));
    const removed = existing.filter((row) => !data.clientIds.includes(row.client_id));
    if (removed.some(isLogged)) {
      fail(409, 'Aki már írt a naplójába, arról nem lehet levenni az edzést.');
    }
    await db.batch([
      {
        sql: 'UPDATE workouts SET date = ?, title = ?, notes = ? WHERE id = ?',
        args: [data.date, data.title, data.notes, workout.id],
      },
      ...removed.map((row) => ({
        sql: `DELETE FROM assignments WHERE workout_id = ? AND client_id = ? AND NOT ${LOGGED}`,
        args: [workout.id, row.client_id],
      })),
      ...data.clientIds.map((clientId) => ({
        sql: 'INSERT INTO assignments (workout_id, client_id) VALUES (?, ?) ON CONFLICT DO NOTHING',
        args: [workout.id, clientId],
      })),
    ]);
    res.json({ workout: (await listWorkouts('w.id = ?', [workout.id]))[0] });
  });

  api.delete('/workouts/:id', coach, async (req, res) => {
    const workout = await ownWorkout(req);
    const tx = await db.client.transaction('write');
    try {
      const { rows } = await tx.execute({
        sql: `SELECT 1 FROM assignments WHERE workout_id = ? AND ${LOGGED} LIMIT 1`,
        args: [workout.id],
      });
      if (rows.length) fail(409, 'Ezt az edzést már naplózta valaki, ezért nem törölhető.');
      await tx.execute({ sql: 'DELETE FROM assignments WHERE workout_id = ?', args: [workout.id] });
      await tx.execute({ sql: 'DELETE FROM workouts WHERE id = ?', args: [workout.id] });
      await tx.commit();
    } finally {
      tx.close();
    }
    res.json({ ok: true });
  });

  // ---------- Workouts, as the client sees them ----------

  api.get('/my', only('client'), async (req, res) => {
    const rows = await db.all(
      `SELECT a.*, w.id AS w_id, w.trainer_id, w.date, w.title, w.notes, t.name AS trainer_name
       FROM assignments a JOIN workouts w ON w.id = a.workout_id JOIN users t ON t.id = w.trainer_id
       WHERE a.client_id = ? AND w.date BETWEEN ? AND ? ORDER BY w.date, w.id`,
      [req.user.id, v.date(req.query.from), v.date(req.query.to)],
    );
    res.json({ workouts: rows.map((row) => ({ ...publicWorkout({ ...row, id: row.w_id }), log: publicLog(row) })) });
  });

  api.put('/my/:id', only('client'), async (req, res) => {
    const row = await db.get('SELECT * FROM assignments WHERE id = ? AND client_id = ?', [req.params.id, req.user.id]);
    if (!row) fail(404, 'Nincs ilyen edzés.');
    const { body = {} } = req;
    const done = body.status === 'done';
    const hrAvg = v.optionalInt(body.hrAvg, 'Átlagpulzus', 30, 250);
    const hrMax = v.optionalInt(body.hrMax, 'Max pulzus', 30, 250);
    if (hrAvg && hrMax && hrAvg > hrMax) fail(400, 'Az átlagpulzus nem lehet nagyobb a maximumnál.');
    await db.run(
      `UPDATE assignments SET status = ?, client_note = ?, hr_avg = ?, hr_max = ?,
       duration_min = ?, completed_at = ? WHERE id = ?`,
      [
        done ? 'done' : 'pending',
        v.text(body.clientNote, 'Komment', { max: 2000 }),
        hrAvg,
        hrMax,
        v.optionalInt(body.durationMin, 'Időtartam', 1, 600),
        done ? (row.completed_at ?? Date.now()) : null,
        row.id,
      ],
    );
    res.json({ log: publicLog(await db.get('SELECT * FROM assignments WHERE id = ?', [row.id])) });
  });

  api.use(() => fail(404, 'Nincs ilyen végpont.'));

  // ---------- Built frontend ----------

  if (distDir && fs.existsSync(distDir)) {
    app.use('/assets', express.static(path.join(distDir, 'assets'), { immutable: true, maxAge: '1y' }));
    app.use(express.static(distDir));
    app.get('/{*path}', (req, res) => res.sendFile(path.join(distDir, 'index.html')));
  }

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error.status ?? 500;
    if (status >= 500) console.error(error);
    const message = error instanceof v.HttpError ? error.message : status < 500 ? 'Hibás kérés.' : 'Váratlan szerverhiba.';
    res.status(status).json({ error: message });
  });

  return app;
}
