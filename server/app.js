import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import bcrypt from 'bcryptjs';
import legal from './legal.json' with { type: 'json' };
import { competitionRoutes, deleteCompetitionComments, deleteCompetitions, listCompetitions } from './competitions.js';
import { KINDS } from './kinds.js';
import { noticeRoutes } from './notices.js';
import { overviewRoutes } from './overview.js';
import { deleteOwn, deleteOwnNotes, listOwn, ownRoutes, readEffort } from './own.js';
import { badges, fold, groupRecords, streaks } from './progress.js';
import { deleteProfile, profileRoutes, profileStore, stopSharing, withdrawHealthProfile } from './profile.js';
import * as v from './validate.js';
import { estimateMaxHr, zoneOf } from './zones.js';

const DAY = 24 * 60 * 60 * 1000;
const SESSION_DAYS = 30;
const HISTORY_PAGE = 30;
const UNITS = ['kg', 'ismétlés', 'm', 'perc', 'mp'];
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
  photoAt: user.photo_at,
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
  zone: null,
  durationMin: row.duration_min,
  kind: row.kind,
  km: row.km,
  effort: row.effort,
  completedAt: row.completed_at,
  reply: row.coach_reply,
  replyBy: row.reply_by_name ?? null,
  replySeen: Boolean(row.reply_seen),
});

const sharesWith = (viewer, client) => Boolean(client.shared) && client.trainer_id === viewer.id;

// The zone gives away the profile it is counted from, so it follows the same sharing
const zoneFor = (viewer, row) =>
  viewer.role === 'client' || sharesWith(viewer, row)
    ? zoneOf(row.hr_avg, row.max_hr ?? estimateMaxHr(row.birth_year))
    : null;

const publicCheckin = (row) =>
  row.sleep ? { sleep: row.sleep, energy: row.energy, soreness: row.soreness } : null;

// The admin runs the app, so there is nobody to accept the notice from
const needsTerms = (user) => user.role !== 'admin' && ![legal.version, ...legal.stillAccepted].includes(user.terms_version);

const publicWorkout = (row) => ({
  id: row.id,
  trainerId: row.trainer_id,
  trainerName: row.trainer_name,
  date: row.date,
  title: row.title,
  notes: row.notes,
});

export function createApp(db, { production = false, distDir, now = Date.now } = {}) {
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
      { sql: 'DELETE FROM invites WHERE used_at IS NULL AND expires_at < ?', args: [Date.now()] },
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

  // ---------- Consent ----------

  function readTerms(body, role) {
    if (body?.adult !== true) fail(400, 'Az appot csak 18 éven felüliek használhatják.');
    if (body?.notice !== true) fail(400, 'Előbb olvasd el az adatkezelési tájékoztatót.');
    return { health: role === 'client' ? body.health === true : null };
  }

  const consentRow = (userId, kind, granted) => ({
    sql: 'INSERT INTO consents (user_id, kind, granted, version, at) VALUES (?, ?, ?, ?, ?)',
    args: [userId, kind, Number(granted), legal.version, Date.now()],
  });

  /** Without consent no health data may stay behind, so a "no" also removes it. */
  const healthStatements = (userId, granted) => [
    consentRow(userId, 'health', granted),
    { sql: 'UPDATE users SET health_consent = ?, effort_consent = ? WHERE id = ?', args: [Number(granted), Number(granted), userId] },
    ...(granted
      ? []
      : [
          { sql: 'UPDATE assignments SET hr_avg = NULL, hr_max = NULL, effort = NULL WHERE client_id = ?', args: [userId] },
          { sql: 'UPDATE own_workouts SET effort = NULL WHERE client_id = ?', args: [userId] },
          { sql: 'DELETE FROM checkins WHERE client_id = ?', args: [userId] },
          ...withdrawHealthProfile(userId),
        ]),
  ];

  const termsStatements = (userId, { health }) => [
    consentRow(userId, 'adult', true),
    consentRow(userId, 'notice', true),
    { sql: 'UPDATE users SET terms_version = ?, notice_seen = ? WHERE id = ?', args: [legal.version, legal.version, userId] },
    ...(health === null ? [] : healthStatements(userId, health)),
  ];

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
    const terms = readTerms(req.body, invite.role);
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
    await db.batch([
      { sql: `UPDATE invites SET label = '' WHERE id = ?`, args: [invite.id] },
      ...termsStatements(userId, terms),
    ]);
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
  const requireHealthConsent = (req) => {
    if (req.user.health_consent !== 1) fail(403, 'Ehhez előbb hozzájárulás kell, a Fiók oldalon tudod megadni.');
  };
  const mayRate = (user) => user.health_consent === 1 && user.effort_consent === 1;
  const requireEffortConsent = (req) => {
    if (!mayRate(req.user)) fail(403, 'A nehézséghez előbb hozzájárulás kell.');
  };
  const profiles = profileStore(db);
  profileRoutes(api, { db, only, requireHealthConsent, publicUser });
  competitionRoutes(api, { db, only });
  overviewRoutes(api, { db, coach });
  noticeRoutes(api, { db, coach, now });
  ownRoutes(api, { db, only, requireEffortConsent });

  api.get('/me', async (req, res) => {
    const trainer =
      req.user.trainer_id && (await db.get('SELECT name FROM users WHERE id = ?', [req.user.trainer_id]));
    res.json({
      user: {
        ...publicUser(req.user),
        trainerName: trainer?.name ?? null,
        needsTerms: needsTerms(req.user),
        noticeChanged: req.user.role !== 'admin' && req.user.notice_seen !== legal.version,
        healthConsent: req.user.health_consent === 1,
        effortConsent: mayRate(req.user),
      },
    });
  });

  api.post('/me/terms', only('trainer', 'client'), async (req, res) => {
    await db.batch(termsStatements(req.user.id, readTerms(req.body, req.user.role)));
    res.json({ ok: true });
  });

  api.post('/me/notice-seen', async (req, res) => {
    await db.run('UPDATE users SET notice_seen = ? WHERE id = ?', [legal.version, req.user.id]);
    res.json({ ok: true });
  });

  api.put('/me/health-consent', only('client'), async (req, res) => {
    const granted = req.body?.granted === true;
    const statements = healthStatements(req.user.id, granted);
    if (!granted && req.body?.deleteComments === true) {
      statements.push({
        sql: `UPDATE assignments SET client_note = '', coach_reply = '', coach_reply_by = NULL, reply_seen = 1 WHERE client_id = ?`,
        args: [req.user.id],
      });
      statements.push(deleteCompetitionComments(req.user.id), deleteOwnNotes(req.user.id));
      statements.push({ sql: `UPDATE profiles SET goal = '' WHERE user_id = ?`, args: [req.user.id] });
    }
    await db.batch(statements);
    res.json({ ok: true });
  });

  /** For those who agreed before how hard a workout was came into the text; saying no changes nothing. */
  api.post('/me/effort-consent', only('client'), async (req, res) => {
    requireHealthConsent(req);
    if (req.body?.granted !== true) fail(400, 'Előbb jelöld be, hogy hozzájárulsz.');
    await db.batch([consentRow(req.user.id, 'health', true), { sql: 'UPDATE users SET effort_consent = 1 WHERE id = ?', args: [req.user.id] }]);
    res.json({ ok: true });
  });

  /** Everything the app knows about the user, in a file other programs can read too. */
  api.get('/me/export', async (req, res) => {
    const { id } = req.user;
    const isoTime = (ms) => (ms ? new Date(ms).toISOString() : null);
    const log = await db.all(
      `SELECT a.*, w.date, w.title, w.notes, t.name AS trainer_name, r.name AS reply_by_name
       FROM assignments a JOIN workouts w ON w.id = a.workout_id JOIN users t ON t.id = w.trainer_id
       LEFT JOIN users r ON r.id = a.coach_reply_by WHERE a.client_id = ? ORDER BY w.date, w.id`,
      [id],
    );
    const trainer = req.user.trainer_id && (await db.get('SELECT name FROM users WHERE id = ?', [req.user.trainer_id]));
    const photo = await db.get('SELECT jpeg FROM photos WHERE user_id = ?', [id]);
    const groups = await db.all('SELECT id, name FROM groups WHERE owner_id = ?', [id]);
    const consents = await db.all('SELECT kind, granted, version, at FROM consents WHERE user_id = ? ORDER BY id', [id]);
    const data = {
      keszult: new Date().toISOString(),
      fiok: {
        nev: req.user.name,
        felhasznalonev: req.user.username,
        szerep: req.user.role,
        edzo: trainer?.name ?? null,
        regisztralt: isoTime(req.user.created_at),
      },
      hozzajarulasok: consents.map((row) => ({ mi: row.kind, megadva: Boolean(row.granted), szovegvaltozat: row.version, mikor: isoTime(row.at) })),
      naplo: log.map((row) => ({
        nap: row.date,
        edzes: row.title,
        terv: row.notes,
        edzo: row.trainer_name,
        kesz: row.status === 'done',
        komment: row.client_note,
        atlagpulzus: row.hr_avg,
        maxPulzus: row.hr_max,
        perc: row.duration_min,
        tipus: KINDS[row.kind]?.label ?? null,
        km: row.km,
        nehezseg: row.effort,
        edzoValasza: row.coach_reply,
        valaszolt: row.reply_by_name,
      })),
      sajatEdzesek: (await listOwn(db, req.user, id, { to: '9999' })).map((row) => ({
        nap: row.date, tipus: KINDS[row.kind].label, km: row.km, perc: row.durationMin, nehezseg: row.effort, megjegyzes: row.note,
      })),
      hogyVagyMa: (await db.all('SELECT * FROM checkins WHERE client_id = ? ORDER BY date', [id])).map((row) => ({
        nap: row.date, alvas: row.sleep, energia: row.energy, izomlaz: row.soreness,
      })),
      csucsok: (await db.all('SELECT * FROM records WHERE client_id = ? ORDER BY date, id', [id])).map((row) => ({
        nap: row.date, gyakorlat: row.name, eredmeny: row.value, egyseg: row.unit,
      })),
      irtEdzesek: (await db.all('SELECT date, title, notes FROM workouts WHERE trainer_id = ? ORDER BY date, id', [id])).map((row) => ({
        nap: row.date, edzes: row.title, terv: row.notes,
      })),
      profil: await profiles.read(req.user),
      profilkep: photo ? `data:image/jpeg;base64,${Buffer.from(photo.jpeg).toString('base64')}` : null,
      testsuly: (await profiles.weights(id)).map((row) => ({ nap: row.date, kg: row.value })),
      csoportok: groups.map((group) => group.name),
      versenyek: (await listCompetitions(db, req.user, id)).map((row) => ({
        nap: row.date, verseny: row.name, vegeredmeny: row.result,
        kommentek: row.comments.map((comment) => ({ ki: comment.author, szoveg: comment.text, mikor: isoTime(comment.at) })),
      })),
      irtVersenyKommentek: req.user.role === 'client' ? [] : (await db.all('SELECT text, at FROM competition_comments WHERE author_id = ? ORDER BY id', [id])).map((row) => ({
        szoveg: row.text, mikor: isoTime(row.at),
      })),
    };
    res.set('Content-Disposition', 'attachment; filename="edzesnaplo-adataim.json"').json(data);
  });

  const deleteLogin = (id) => [
    ...deleteProfile(id),
    { sql: 'DELETE FROM consents WHERE user_id = ?', args: [id] },
    { sql: 'DELETE FROM sessions WHERE user_id = ?', args: [id] },
  ];

  const deleteClient = (id) =>
    db.batch([
      { sql: 'DELETE FROM assignments WHERE client_id = ?', args: [id] },
      { sql: 'DELETE FROM checkins WHERE client_id = ?', args: [id] },
      { sql: 'DELETE FROM records WHERE client_id = ?', args: [id] },
      ...deleteCompetitions(id),
      deleteOwn(id),
      { sql: 'DELETE FROM group_members WHERE client_id = ?', args: [id] },
      ...deleteLogin(id),
      { sql: 'DELETE FROM users WHERE id = ?', args: [id] },
    ]);

  /** The clients' diaries stay, only the coach's name disappears; the clients go to the admin. */
  async function deleteTrainer(id) {
    const admin = await db.get(`SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1`);
    await db.batch([
      stopSharing('trainer_id = ?', [id]),
      { sql: 'UPDATE users SET trainer_id = ? WHERE trainer_id = ?', args: [admin.id, id] },
      { sql: 'DELETE FROM invites WHERE used_at IS NULL AND (trainer_id = ? OR created_by = ?)', args: [id, id] },
      { sql: 'DELETE FROM group_members WHERE group_id IN (SELECT id FROM groups WHERE owner_id = ?)', args: [id] },
      { sql: 'DELETE FROM groups WHERE owner_id = ?', args: [id] },
      { sql: 'DELETE FROM workouts WHERE trainer_id = ? AND id NOT IN (SELECT workout_id FROM assignments)', args: [id] },
      ...deleteLogin(id),
      {
        sql: `UPDATE users SET name = 'Törölt edző', username = ?, password_hash = '', active = 0, terms_version = '', photo_at = NULL, deleted_at = ? WHERE id = ?`,
        args: [`torolt-${id}-${randomCode(6)}`, Date.now(), id],
      },
    ]);
  }

  const deleteUser = (user) => (user.role === 'client' ? deleteClient(user.id) : deleteTrainer(user.id));

  api.delete('/me', only('trainer', 'client'), async (req, res) => {
    const key = `delete|${req.user.id}`;
    if (loginByUser.blocked(key)) fail(429, 'Túl sok próbálkozás. Próbáld újra 15 perc múlva.');
    if (!(await bcrypt.compare(String(req.body?.password ?? ''), req.user.password_hash))) {
      loginByUser.add(key);
      fail(400, 'A jelszó nem stimmel.');
    }
    await deleteUser(req.user);
    res.clearCookie(COOKIE, cookieOptions).json({ ok: true });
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

  const clientFor = (viewer, row) => ({ ...publicUser(row), photoAt: sharesWith(viewer, row) ? row.photo_at : null });

  api.get('/people', coach, async (req, res) => {
    const admin = req.user.role === 'admin';
    const clients = await db.all(
      `SELECT u.*, p.shared FROM users u LEFT JOIN profiles p ON p.user_id = u.id
       WHERE role = 'client' ${admin ? '' : 'AND trainer_id = ?'} ORDER BY name COLLATE NOCASE`,
      admin ? [] : [req.user.id],
    );
    const trainers = admin
      ? await db.all(`SELECT * FROM users WHERE role IN ('admin', 'trainer') AND deleted_at IS NULL ORDER BY role, name COLLATE NOCASE`)
      : [req.user];
    res.json({ clients: clients.map((row) => clientFor(req.user, row)), trainers: trainers.map(publicUser) });
  });

  api.patch('/users/:id', only('admin'), async (req, res) => {
    const target = await db.get(`SELECT * FROM users WHERE id = ? AND role <> 'admin' AND deleted_at IS NULL`, [req.params.id]);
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
    if (trainerId !== target.trainer_id) statements.push(stopSharing('id = ?', [target.id]));
    if (!active) statements.push({ sql: 'DELETE FROM sessions WHERE user_id = ?', args: [target.id] });
    await db.batch(statements);
    res.json({ user: publicUser({ ...target, trainer_id: trainerId, active }) });
  });

  api.delete('/users/:id', only('admin'), async (req, res) => {
    const target = await db.get(`SELECT * FROM users WHERE id = ? AND role <> 'admin' AND deleted_at IS NULL`, [req.params.id]);
    if (!target) fail(404, 'Nincs ilyen felhasználó.');
    if (String(req.body?.username ?? '').trim().toLowerCase() !== target.username.toLowerCase()) fail(400, 'Nem ez a felhasználóneve.');
    await deleteUser(target);
    res.json({ ok: true });
  });

  api.post('/users/:id/reset-password', coach, async (req, res) => {
    const target = await db.get(`SELECT * FROM users WHERE id = ? AND role <> 'admin' AND deleted_at IS NULL`, [req.params.id]);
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

  // Once a client has moved on, the earlier coach keeps the workout's text but not the diary
  const mayRead = (user, row) => user.role === 'admin' || row.client_trainer_id === user.id;

  async function listWorkouts(viewer, where, args) {
    const workouts = await db.all(
      `SELECT w.*, t.name AS trainer_name FROM workouts w JOIN users t ON t.id = w.trainer_id
       WHERE ${where} ORDER BY w.date, w.id`,
      args,
    );
    const assignments = await db.all(
      `SELECT a.*, c.name AS client_name, c.trainer_id AS client_trainer_id, r.name AS reply_by_name, h.sleep, h.energy, h.soreness, p.birth_year, p.max_hr, p.shared
       FROM assignments a
       JOIN users c ON c.id = a.client_id JOIN workouts w ON w.id = a.workout_id
       LEFT JOIN users r ON r.id = a.coach_reply_by
       LEFT JOIN checkins h ON h.client_id = a.client_id AND h.date = w.date
       LEFT JOIN profiles p ON p.user_id = a.client_id
       WHERE ${where} ORDER BY c.name COLLATE NOCASE`,
      args,
    );
    const byWorkout = Map.groupBy(assignments.filter((row) => mayRead(viewer, row)), (row) => row.workout_id);
    return workouts.map((row) => ({
      ...publicWorkout(row),
      assignments: (byWorkout.get(row.id) ?? []).map((a) => ({
        ...publicLog(a),
        zone: zoneFor(viewer, { ...a, trainer_id: a.client_trainer_id }),
        clientId: a.client_id,
        clientName: a.client_name,
        checkin: publicCheckin(a),
      })),
    }));
  }

  const ownWorkout = async (req) => {
    const row = await db.get('SELECT * FROM workouts WHERE id = ?', [req.params.id]);
    if (!row || (req.user.role !== 'admin' && row.trainer_id !== req.user.id)) fail(404, 'Nincs ilyen edzés.');
    return row;
  };

  const ownClients = (user) =>
    db.all(
      `SELECT id FROM users WHERE role = 'client' AND active = 1 ${user.role === 'admin' ? '' : 'AND trainer_id = ?'}`,
      user.role === 'admin' ? [] : [user.id],
    );

  async function readWorkoutBody(req, alreadyAssigned = []) {
    const { body = {} } = req;
    const clientIds = v.ids(body.clientIds ?? []);
    const mine = await ownClients(req.user);
    // A client who has been locked out since may stay on an existing workout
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
      req.user,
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
    res.status(201).json({ workout: (await listWorkouts(req.user, 'w.id = ?', [id]))[0] });
  });

  api.put('/workouts/:id', coach, async (req, res) => {
    const workout = await ownWorkout(req);
    // Those the coach can't see any more are neither taken off nor reported
    const existing = (await db.all(
      'SELECT a.*, c.trainer_id AS client_trainer_id FROM assignments a JOIN users c ON c.id = a.client_id WHERE a.workout_id = ?',
      [workout.id],
    )).filter((row) => mayRead(req.user, row));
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
    res.json({ workout: (await listWorkouts(req.user, 'w.id = ?', [workout.id]))[0] });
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

  api.put('/workouts/:id/reply/:assignmentId', coach, async (req, res) => {
    const workout = await ownWorkout(req);
    const row = await db.get(
      'SELECT a.*, c.trainer_id AS client_trainer_id FROM assignments a JOIN users c ON c.id = a.client_id WHERE a.id = ? AND a.workout_id = ?',
      [req.params.assignmentId, workout.id],
    );
    if (!row || !mayRead(req.user, row)) fail(404, 'Nincs ilyen napló.');
    if (!isLogged(row)) fail(409, 'Válaszolni akkor lehet, ha a kliens már írt a naplójába.');
    const reply = v.text(req.body?.reply, 'Válasz', { max: 1000 });
    await db.run('UPDATE assignments SET coach_reply = ?, coach_reply_by = ?, reply_seen = ? WHERE id = ?', [
      reply,
      reply ? req.user.id : null,
      reply ? 0 : 1,
      row.id,
    ]);
    res.json({ workout: (await listWorkouts(req.user, 'w.id = ?', [workout.id]))[0] });
  });

  const addWeek = (date, days) => new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);

  /** Copies the coach's own week; what is already there word for word is skipped. */
  api.post('/workouts/copy-week', coach, async (req, res) => {
    const from = v.date(req.body?.from);
    const to = v.date(req.body?.to);
    const shift = (Date.parse(to) - Date.parse(from)) / DAY;
    if (shift === 0 || shift % 7 !== 0) fail(400, 'Egy másik hetet válassz.');
    const allowed = new Set((await ownClients(req.user)).map((row) => row.id));
    const tx = await db.client.transaction('write');
    let copied = 0;
    let skipped = 0;
    try {
      const between = 'SELECT * FROM workouts WHERE trainer_id = ? AND date BETWEEN ? AND ? ORDER BY date, id';
      const source = (await tx.execute({ sql: between, args: [req.user.id, from, addWeek(from, 6)] })).rows;
      const target = (await tx.execute({ sql: between, args: [req.user.id, to, addWeek(to, 6)] })).rows;
      const key = (date, row) => JSON.stringify([date, row.title, row.notes]);
      const present = new Set(target.map((row) => key(row.date, row)));
      for (const workout of source) {
        const date = addWeek(workout.date, shift);
        if (present.has(key(date, workout))) {
          skipped += 1;
          continue;
        }
        const inserted = await tx.execute({
          sql: 'INSERT INTO workouts (trainer_id, date, title, notes, created_at) VALUES (?, ?, ?, ?, ?)',
          args: [req.user.id, date, workout.title, workout.notes, Date.now()],
        });
        const { rows } = await tx.execute({ sql: 'SELECT client_id FROM assignments WHERE workout_id = ?', args: [workout.id] });
        for (const { client_id: clientId } of rows) {
          if (!allowed.has(clientId)) continue;
          await tx.execute({
            sql: 'INSERT INTO assignments (workout_id, client_id) VALUES (?, ?)',
            args: [Number(inserted.lastInsertRowid), clientId],
          });
        }
        copied += 1;
      }
      await tx.commit();
    } finally {
      tx.close();
    }
    res.status(201).json({ copied, skipped });
  });

  // ---------- Groups ----------

  async function listGroups(user) {
    const allowed = new Set((await ownClients(user)).map((row) => row.id));
    const groups = await db.all('SELECT * FROM groups WHERE owner_id = ? ORDER BY name COLLATE NOCASE', [user.id]);
    const members = await db.all(
      'SELECT m.* FROM group_members m JOIN groups g ON g.id = m.group_id WHERE g.owner_id = ?',
      [user.id],
    );
    return groups.map((group) => ({
      id: group.id,
      name: group.name,
      clientIds: members.filter((m) => m.group_id === group.id && allowed.has(m.client_id)).map((m) => m.client_id),
    }));
  }

  async function saveGroup(req, id) {
    const name = v.text(req.body?.name, 'Csoport neve', { min: 1, max: 40 });
    const clientIds = v.ids(req.body?.clientIds ?? []);
    const allowed = new Set((await ownClients(req.user)).map((row) => row.id));
    if (!clientIds.every((clientId) => allowed.has(clientId))) fail(403, 'Csak a saját klienseid lehetnek a csoportban.');
    const tx = await db.client.transaction('write');
    try {
      let groupId = id;
      if (groupId) {
        await tx.execute({ sql: 'UPDATE groups SET name = ? WHERE id = ?', args: [name, groupId] });
        await tx.execute({ sql: 'DELETE FROM group_members WHERE group_id = ?', args: [groupId] });
      } else {
        const inserted = await tx.execute({ sql: 'INSERT INTO groups (owner_id, name) VALUES (?, ?)', args: [req.user.id, name] });
        groupId = Number(inserted.lastInsertRowid);
      }
      for (const clientId of clientIds) {
        await tx.execute({ sql: 'INSERT INTO group_members (group_id, client_id) VALUES (?, ?)', args: [groupId, clientId] });
      }
      await tx.commit();
    } finally {
      tx.close();
    }
    return { groups: await listGroups(req.user) };
  }

  const ownGroup = async (req) => {
    const group = await db.get('SELECT id FROM groups WHERE id = ? AND owner_id = ?', [req.params.id, req.user.id]);
    return group?.id ?? fail(404, 'Nincs ilyen csoport.');
  };

  api.get('/groups', coach, async (req, res) => res.json({ groups: await listGroups(req.user) }));
  api.post('/groups', coach, async (req, res) => res.status(201).json(await saveGroup(req)));
  api.put('/groups/:id', coach, async (req, res) => res.json(await saveGroup(req, await ownGroup(req))));
  api.delete('/groups/:id', coach, async (req, res) => {
    const id = await ownGroup(req);
    await db.batch([
      { sql: 'DELETE FROM group_members WHERE group_id = ?', args: [id] },
      { sql: 'DELETE FROM groups WHERE id = ?', args: [id] },
    ]);
    res.json({ groups: await listGroups(req.user) });
  });

  // ---------- History and records, shared by the client and the coach ----------

  /** A coach gets only the workouts they wrote themselves. */
  async function history(viewer, client, query) {
    const trainerId = viewer.role === 'trainer' ? viewer.id : null;
    const rows = await db.all(
      `SELECT a.*, w.id AS w_id, w.trainer_id, w.date, w.title, w.notes, t.name AS trainer_name,
         r.name AS reply_by_name, h.sleep, h.energy, h.soreness, p.birth_year, p.max_hr, p.shared
       FROM assignments a JOIN workouts w ON w.id = a.workout_id JOIN users t ON t.id = w.trainer_id
       LEFT JOIN users r ON r.id = a.coach_reply_by
       LEFT JOIN checkins h ON h.client_id = a.client_id AND h.date = w.date
       LEFT JOIN profiles p ON p.user_id = a.client_id
       WHERE a.client_id = ? AND w.date <= ? ${trainerId ? 'AND w.trainer_id = ?' : ''} ORDER BY w.date DESC, w.id DESC`,
      [client.id, v.date(query.today), ...(trainerId ? [trainerId] : [])],
    );
    const words = fold(v.text(query.q, 'Keresés', { max: 100 })).split(/\s+/).filter(Boolean);
    const found = rows.filter((row) => {
      const haystack = fold([row.title, row.notes, row.client_note, row.coach_reply].join('\n'));
      return words.every((word) => haystack.includes(word));
    });
    const own = (await listOwn(db, viewer, client.id, { to: v.date(query.today) })).reverse().filter((row) => {
      const haystack = fold(`${KINDS[row.kind].label}\n${row.note}`);
      return words.every((word) => haystack.includes(word));
    });
    const all = [...found, ...own].sort((a, b) => b.date.localeCompare(a.date));
    const offset = v.optionalInt(query.offset, 'Lapozás', 0, 1_000_000) ?? 0;
    return {
      total: all.length,
      workouts: all.slice(offset, offset + HISTORY_PAGE).map((row) => (row.own ? row : {
        ...publicWorkout({ ...row, id: row.w_id }),
        log: { ...publicLog(row), zone: zoneFor(viewer, { ...row, trainer_id: client.trainer_id }) },
        checkin: publicCheckin(row),
      })),
    };
  }

  const recordsOf = async (clientId) => groupRecords(await db.all('SELECT * FROM records WHERE client_id = ?', [clientId]));

  const ownClient = async (req) => {
    const row = await db.get(`SELECT u.*, p.shared FROM users u LEFT JOIN profiles p ON p.user_id = u.id WHERE u.id = ? AND role = 'client'`, [req.params.id]);
    if (!row || (req.user.role !== 'admin' && row.trainer_id !== req.user.id)) fail(404, 'Nincs ilyen kliens.');
    return row;
  };

  api.get('/clients/:id', coach, async (req, res) => {
    const client = await ownClient(req);
    res.json({ client: clientFor(req.user, client), records: await recordsOf(client.id), competitions: await listCompetitions(db, req.user, client.id), ...(await profiles.forCoach(req.user, client)) });
  });

  api.get('/clients/:id/history', coach, async (req, res) => {
    const client = await ownClient(req);
    res.json(await history(req.user, client, req.query));
  });

  api.get('/my/history', only('client'), async (req, res) => res.json(await history(req.user, req.user, req.query)));

  api.get('/my/progress', only('client'), async (req, res) => {
    const today = v.date(req.query.today);
    const rows = await db.all(
      'SELECT w.date, a.status FROM assignments a JOIN workouts w ON w.id = a.workout_id WHERE a.client_id = ?',
      [req.user.id],
    );
    const own = await db.get('SELECT COUNT(*) AS count FROM own_workouts WHERE client_id = ?', [req.user.id]);
    const done = rows.filter((row) => row.status === 'done').length + own.count;
    const streak = streaks(rows, today);
    const records = await recordsOf(req.user.id);
    res.json({ done, streak: streak.current, bestStreak: streak.best, records, badges: badges({ done, bestStreak: streak.best, records }) });
  });

  api.post('/my/records', only('client'), async (req, res) => {
    const { body = {} } = req;
    if (!UNITS.includes(body.unit)) fail(400, 'Válassz mértékegységet.');
    const timed = body.unit === 'perc' || body.unit === 'mp';
    await db.run('INSERT INTO records (client_id, name, value, unit, lower_better, date) VALUES (?, ?, ?, ?, ?, ?)', [
      req.user.id,
      v.text(body.name, 'Gyakorlat', { min: 1, max: 60 }).replace(/\s+/g, ' '),
      v.amount(body.value),
      body.unit,
      Number(timed && body.lowerIsBetter === true),
      v.date(body.date),
    ]);
    res.status(201).json({ ok: true });
  });

  api.delete('/my/records/:id', only('client'), async (req, res) => {
    const result = await db.run('DELETE FROM records WHERE id = ? AND client_id = ?', [req.params.id, req.user.id]);
    if (!result.rowsAffected) fail(404, 'Nincs ilyen csúcs.');
    res.json({ ok: true });
  });

  // ---------- How the client feels today ----------

  api.put('/my/checkin', only('client'), async (req, res) => {
    requireHealthConsent(req);
    const date = v.date(req.body?.date);
    // One day of slack, because the server and the phone may be in different time zones
    if (Math.abs(Date.parse(date) - Date.now()) > 2 * DAY) fail(400, 'Ezt csak a mai napra lehet kitölteni.');
    await db.run(
      `INSERT INTO checkins (client_id, date, sleep, energy, soreness) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (client_id, date) DO UPDATE SET sleep = excluded.sleep, energy = excluded.energy, soreness = excluded.soreness`,
      [req.user.id, date, v.scale(req.body.sleep, 'Alvás'), v.scale(req.body.energy, 'Energia'), v.scale(req.body.soreness, 'Izomláz')],
    );
    res.json({ ok: true });
  });

  // ---------- Workouts, as the client sees them ----------

  api.get('/my/replies', only('client'), async (req, res) => {
    const rows = await db.all(
      `SELECT a.*, w.date, w.title, r.name AS reply_by_name FROM assignments a JOIN workouts w ON w.id = a.workout_id
       LEFT JOIN users r ON r.id = a.coach_reply_by
       WHERE a.client_id = ? AND a.reply_seen = 0 ORDER BY w.date DESC, w.id DESC`,
      [req.user.id],
    );
    res.json({ replies: rows.map((row) => ({ id: row.id, date: row.date, title: row.title, reply: row.coach_reply, replyBy: row.reply_by_name })) });
  });

  api.put('/my/:id/reply-seen', only('client'), async (req, res) => {
    await db.run('UPDATE assignments SET reply_seen = 1 WHERE id = ? AND client_id = ?', [req.params.id, req.user.id]);
    res.json({ ok: true });
  });

  api.get('/my', only('client'), async (req, res) => {
    const rows = await db.all(
      `SELECT a.*, w.id AS w_id, w.trainer_id, w.date, w.title, w.notes, t.name AS trainer_name,
         r.name AS reply_by_name, h.sleep, h.energy, h.soreness, p.birth_year, p.max_hr, p.shared
       FROM assignments a JOIN workouts w ON w.id = a.workout_id JOIN users t ON t.id = w.trainer_id
       LEFT JOIN users r ON r.id = a.coach_reply_by
       LEFT JOIN checkins h ON h.client_id = a.client_id AND h.date = w.date
       LEFT JOIN profiles p ON p.user_id = a.client_id
       WHERE a.client_id = ? AND w.date BETWEEN ? AND ? ORDER BY w.date, w.id`,
      [req.user.id, v.date(req.query.from), v.date(req.query.to)],
    );
    const own = await listOwn(db, req.user, req.user.id, { from: req.query.from, to: req.query.to });
    res.json({ own, workouts: rows.map((row) => ({ ...publicWorkout({ ...row, id: row.w_id }), log: { ...publicLog(row), zone: zoneFor(req.user, row) }, checkin: publicCheckin(row) })) });
  });

  api.put('/my/:id', only('client'), async (req, res) => {
    const row = await db.get('SELECT * FROM assignments WHERE id = ? AND client_id = ?', [req.params.id, req.user.id]);
    if (!row) fail(404, 'Nincs ilyen edzés.');
    const { body = {} } = req;
    const done = body.status === 'done';
    const hrAvg = v.optionalInt(body.hrAvg, 'Átlagpulzus', 30, 250);
    const hrMax = v.optionalInt(body.hrMax, 'Max pulzus', 30, 250);
    const effort = body.effort === undefined ? row.effort : v.optionalInt(body.effort, 'Nehézség', 1, 10);
    if (hrAvg || hrMax) requireHealthConsent(req);
    if (effort) requireEffortConsent(req);
    if (hrAvg && hrMax && hrAvg > hrMax) fail(400, 'Az átlagpulzus nem lehet nagyobb a maximumnál.');
    // A page loaded before the update doesn't know about these three
    const { kind, km } = body.kind === undefined ? row : readEffort(body, { required: false });
    await db.run(
      `UPDATE assignments SET status = ?, client_note = ?, hr_avg = ?, hr_max = ?,
       duration_min = ?, completed_at = ?, kind = ?, km = ?, effort = ? WHERE id = ?`,
      [
        done ? 'done' : 'pending',
        v.text(body.clientNote, 'Komment', { max: 2000 }),
        hrAvg,
        hrMax,
        v.optionalInt(body.durationMin, 'Időtartam', 1, 600),
        done ? (row.completed_at ?? Date.now()) : null,
        kind,
        km,
        effort,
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
