import crypto from 'node:crypto';
import brand from '../brand.json' with { type: 'json' };
import { layout } from './mailer.js';
import * as v from './validate.js';

const HOUR = 60 * 60 * 1000;
const EVENING = 21; // o'clock, in Hungary
const CONFIRM_HOURS = 48;
const MAX_TRIES = 3;
const FREE_PER_MONTH = 290; // the provider's free 300, with a little to spare for test letters
export const MODES = ['daily', 'missed', 'off'];

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');
const newToken = () => crypto.randomBytes(24).toString('base64url');

const clock = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Budapest', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
/** Date and hour in Hungary, whatever the server is set to. */
export function localTime(now) {
  const { year, month, day, hour } = Object.fromEntries(clock.formatToParts(now).map(({ type, value }) => [type, value]));
  return { date: `${year}-${month}-${day}`, hour: Number(hour) };
}
const dayText = new Intl.DateTimeFormat('hu-HU', { month: 'long', day: 'numeric', weekday: 'long', timeZone: 'UTC' });

/**
 * One coach's evening letter: a part for each group that asked for it, then those in no group.
 * `clients` had a workout today: { id, name, done }. Returns [] if there is nothing to tell.
 */
export function coachParts({ clients, groups, ungrouped }) {
  const grouped = new Set(groups.flatMap((group) => group.clientIds));
  const parts = [
    ...groups.map((group) => ({ name: group.name, mode: group.mail, members: clients.filter((client) => group.clientIds.includes(client.id)) })),
    { name: groups.length ? 'Csoport nélkül' : 'Klienseid', mode: ungrouped, members: clients.filter((client) => !grouped.has(client.id)) },
  ];
  return parts
    .map(({ name, mode, members }) => ({ name, mode, done: members.filter((c) => c.done), missed: members.filter((c) => !c.done) }))
    .filter(({ mode, done, missed }) => mode !== 'off' && (missed.length > 0 || (mode === 'daily' && done.length > 0)));
}

export const deleteMail = (userId) => ({ sql: 'DELETE FROM mail WHERE user_id = ?', args: [userId] });

/** Letters only go out if `send` is there. Everything in them stays free of health data, comments and titles. */
export function createPostman(db, send) {
  const tries = new Map();
  const link = (hash) => `${brand.url}/#/${hash}`;

  /** Stops at the free limit rather than run up a bill. */
  async function deliver(mail) {
    const month = localTime(Date.now()).date.slice(0, 7);
    const { sent = 0 } = (await db.get('SELECT sent FROM mail_count WHERE month = ?', [month])) ?? {};
    if (sent >= FREE_PER_MONTH) throw new Error(`elfogyott a havi ${FREE_PER_MONTH} ingyenes levél`);
    await send(mail);
    await db.run('INSERT INTO mail_count (month, sent) VALUES (?, 1) ON CONFLICT (month) DO UPDATE SET sent = sent + 1', [month]);
  }

  const letter = (row, content) => ({
    to: row.email,
    subject: content.subject,
    ...layout({
      ...content,
      footer: [
        { label: 'Beállítások', url: link('profil/ertesites') },
        { label: 'Leiratkozás', url: link(`leiratkozas/${row.unsubscribe}`) },
      ],
    }),
    headers: {
      'List-Unsubscribe': `<${brand.url}/api/mail/unsubscribe/${row.unsubscribe}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  });

  async function coachLetter(user, today) {
    const rows = await db.all(
      `SELECT c.id, c.name, MIN(a.status = 'done') AS done FROM assignments a
       JOIN workouts w ON w.id = a.workout_id JOIN users c ON c.id = a.client_id
       WHERE w.date = ? AND c.trainer_id = ? AND c.active = 1 ${user.role === 'admin' ? '' : 'AND w.trainer_id = ?'}
       GROUP BY c.id ORDER BY c.name COLLATE NOCASE`,
      [today, user.user_id, ...(user.role === 'admin' ? [] : [user.user_id])],
    );
    const clients = rows.map((row) => ({ id: row.id, name: row.name, done: Boolean(row.done) }));
    const groups = await db.all('SELECT * FROM groups WHERE owner_id = ? ORDER BY name COLLATE NOCASE', [user.user_id]);
    const members = await db.all('SELECT m.* FROM group_members m JOIN groups g ON g.id = m.group_id WHERE g.owner_id = ?', [user.user_id]);
    const parts = coachParts({
      clients,
      ungrouped: user.ungrouped,
      groups: groups.map((group) => ({ ...group, clientIds: members.filter((m) => m.group_id === group.id).map((m) => m.client_id) })),
    });
    if (!parts.length) return null;
    const names = (list) => list.map((c) => c.name).join(', ');
    return {
      subject: 'Esti összefoglaló', // the provider keeps the subjects, so they say nothing about anyone
      lines: parts.flatMap(({ name, done, missed: late }) => [
        `${name}: ${done.length}/${done.length + late.length} kész`,
        [...(late.length ? [`Nincs késznek jelölve: ${names(late)}`] : []), ...(done.length ? [`Kész: ${names(done)}`] : [])],
      ]),
      button: { label: 'Megnézem az áttekintőt', url: link('attekintes') },
    };
  }

  async function clientLetter(user, today, now) {
    const days = await db.all(
      `SELECT DISTINCT w.date FROM assignments a JOIN workouts w ON w.id = a.workout_id
       WHERE a.client_id = ? AND a.mail_new = 1 AND a.status = 'pending' AND w.date > ? ORDER BY w.date`,
      [user.user_id, today],
    );
    const replies = await db.all(
      `SELECT DISTINCT r.name FROM assignments a JOIN users r ON r.id = a.coach_reply_by WHERE a.client_id = ? AND a.mail_reply = 1 AND a.reply_seen = 0`,
      [user.user_id],
    );
    const comments = await db.all(
      `SELECT DISTINCT u.name FROM competition_comments m JOIN competitions c ON c.id = m.competition_id JOIN users u ON u.id = m.author_id
       WHERE c.client_id = ? AND m.author_id <> c.client_id AND m.at > ?`,
      [user.user_id, now - 24 * HOUR],
    );
    if (!days.length && !replies.length && !comments.length) return null;
    return {
      subject: days.length && !replies.length && !comments.length ? 'Új edzésed van' : days.length ? 'Új edzésed és üzeneted van' : 'Új üzeneted van',
      lines: [
        ...(days.length ? ['Új edzést kaptál ezekre a napokra:', days.map((row) => dayText.format(new Date(row.date)))] : []),
        ...replies.map((row) => `${row.name} válaszolt a kommentedre.`),
        ...comments.map((row) => `${row.name} írt a versenyedhez.`),
      ],
      button: { label: 'Megnézem', url: link(days.length || replies.length ? '' : 'verseny') },
    };
  }

  const clearFlags = (userId) => ({ sql: 'UPDATE assignments SET mail_new = 0, mail_reply = 0 WHERE client_id = ? AND (mail_new = 1 OR mail_reply = 1)', args: [userId] });

  /** Called every minute; from the evening on each address gets at most one letter a day. */
  async function round(now = Date.now()) {
    await db.run('DELETE FROM mail WHERE confirmed_at IS NULL AND asked_at < ?', [now - CONFIRM_HOURS * HOUR]);
    const { date, hour } = localTime(now);
    if (!send || hour < EVENING) return;
    const due = await db.all(
      `SELECT m.*, u.role FROM mail m JOIN users u ON u.id = m.user_id
       WHERE m.confirmed_at IS NOT NULL AND m.enabled = 1 AND m.last_day <> ? AND u.active = 1`,
      [date],
    );
    for (const user of due) {
      const client = user.role === 'client';
      const content = client ? await clientLetter(user, date, now) : await coachLetter(user, date);
      if (content) {
        const key = `${user.user_id}|${date}`;
        try {
          await deliver(letter(user, content));
          tries.delete(key);
        } catch (error) {
          const count = (tries.get(key) ?? 0) + 1;
          console.error(`Egy esti levél nem ment ki (${count}. próba): ${error.message}`);
          tries.set(key, count);
          if (count < MAX_TRIES) continue;
          tries.delete(key);
        }
      }
      await db.batch([{ sql: 'UPDATE mail SET last_day = ? WHERE user_id = ?', args: [date, user.user_id] }, ...(client ? [clearFlags(user.user_id)] : [])]);
    }
  }

  async function askConfirmation(user, email) {
    const token = newToken();
    await db.run(
      `INSERT INTO mail (user_id, email, confirm_hash, asked_at, unsubscribe) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (user_id) DO UPDATE SET email = excluded.email, confirm_hash = excluded.confirm_hash,
         asked_at = excluded.asked_at, unsubscribe = excluded.unsubscribe, confirmed_at = NULL`,
      [user.id, email, sha256(token), Date.now(), newToken()],
    );
    await deliver({
      to: email,
      subject: `Erősítsd meg az e-mail-címedet (${brand.shortName})`,
      ...layout({
        lines: [
          `Ezt a címet adták meg a ${brand.shortName} edzésnaplóban, hogy ide menjenek az értesítések. Ha te voltál, erősítsd meg.`,
          `Ha nem te voltál, nincs teendőd: ${CONFIRM_HOURS} óra múlva töröljük a címet, és nem írunk többet.`,
        ],
        button: { label: 'Megerősítem', url: link(`email/${token}`) },
      }),
    });
  }

  async function confirm(token) {
    const row = await db.get('SELECT user_id FROM mail WHERE confirm_hash = ? AND asked_at > ?', [sha256(String(token ?? '')), Date.now() - CONFIRM_HOURS * HOUR]);
    if (!row) v.fail(404, 'Ez a link lejárt vagy már nem érvényes. Kérj újat az appban.');
    await db.batch([
      { sql: 'UPDATE mail SET confirmed_at = COALESCE(confirmed_at, ?) WHERE user_id = ?', args: [Date.now(), row.user_id] },
      clearFlags(row.user_id),
    ]);
  }

  /** The address goes too: there is nothing left to keep it for. */
  const unsubscribe = (token) => db.run('DELETE FROM mail WHERE unsubscribe = ?', [String(token ?? '')]);

  return { on: Boolean(send), round, askConfirmation, confirm, unsubscribe, clearFlags };
}

/** Reached from the letters, so without signing in. */
export function publicMailRoutes(api, { postman }) {
  api.post('/mail/confirm', async (req, res) => {
    await postman.confirm(req.body?.token);
    res.json({ ok: true });
  });
  // Mail programs show their own button for this one (RFC 8058)
  api.post('/mail/unsubscribe/:token', async (req, res) => {
    await postman.unsubscribe(req.params.token);
    res.json({ ok: true });
  });
  api.get('/mail/unsubscribe/:token', (req, res) => res.redirect(`/#/leiratkozas/${encodeURIComponent(req.params.token)}`));
}

export function mailRoutes(api, { db, postman, limiter }) {
  const read = async (user) => {
    const row = await db.get('SELECT * FROM mail WHERE user_id = ?', [user.id]);
    const groups = user.role === 'client' ? [] : await db.all('SELECT id, name, mail FROM groups WHERE owner_id = ? ORDER BY name COLLATE NOCASE', [user.id]);
    return {
      email: row?.email ?? '',
      confirmed: Boolean(row?.confirmed_at),
      enabled: row ? Boolean(row.enabled) : true,
      ungrouped: row?.ungrouped ?? 'missed',
      groups: groups.map(({ id, name, mail }) => ({ id, name, mail })),
    };
  };

  api.get('/me/mail', async (req, res) => res.json(await read(req.user)));

  api.post('/me/mail', async (req, res) => {
    if (!postman.on) v.fail(503, 'Az e-mailes értesítés még nincs bekapcsolva.');
    const email = v.text(req.body?.email, 'E-mail-cím', { min: 5, max: 200 });
    if (!/^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;.]+$/.test(email)) v.fail(400, 'Ez nem tűnik e-mail-címnek.');
    const now = await read(req.user);
    if (now.confirmed && now.email === email) return res.json(now);
    // Each one is a letter to an address nobody has confirmed yet
    const key = String(req.user.id);
    if (limiter.blocked(key)) v.fail(429, 'Ma már több megerősítő levelet kértél. Próbáld holnap.');
    limiter.add(key);
    try {
      await postman.askConfirmation(req.user, email);
    } catch (error) {
      console.error('A megerősítő levél nem ment ki:', error.message);
      v.fail(502, 'A megerősítő levelet nem sikerült elküldeni. Nézd meg a címet, és próbáld újra.');
    }
    res.status(201).json(await read(req.user));
  });

  api.put('/me/mail', async (req, res) => {
    const { body = {} } = req;
    const mode = (value) => (MODES.includes(value) ? value : v.fail(400, 'Válassz a listából.'));
    const statements = [];
    if (typeof body.enabled === 'boolean') {
      statements.push({ sql: 'UPDATE mail SET enabled = ? WHERE user_id = ?', args: [Number(body.enabled), req.user.id] });
      if (body.enabled) statements.push(postman.clearFlags(req.user.id));
    }
    if (body.ungrouped !== undefined) statements.push({ sql: 'UPDATE mail SET ungrouped = ? WHERE user_id = ?', args: [mode(body.ungrouped), req.user.id] });
    if (body.group !== undefined) statements.push({ sql: 'UPDATE groups SET mail = ? WHERE id = ? AND owner_id = ?', args: [mode(body.group?.mail), body.group?.id ?? null, req.user.id] });
    if (statements.length) await db.batch(statements);
    res.json(await read(req.user));
  });

  api.delete('/me/mail', async (req, res) => {
    await db.batch([deleteMail(req.user.id)]);
    res.json(await read(req.user));
  });
}
