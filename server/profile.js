import express from 'express';
import * as v from './validate.js';

const SEXES = ['', 'no', 'ferfi', 'egyeb'];
const MIN_AGE = 18;

const optionalText = (label, max) => (value) => v.text(value, label, { max });

// What each role may fill in; everything is optional. `health` needs the separate consent.
const CLIENT_FIELDS = {
  birthYear: { column: 'birth_year', read: (value) => v.optionalInt(value, 'Születési év', 1900, new Date().getFullYear() - MIN_AGE) },
  sex: { column: 'sex', read: (value) => (SEXES.includes(value) ? value : v.fail(400, 'Nem: válassz a listából.')) },
  goal: { column: 'goal', read: optionalText('Cél', 300) },
  heightCm: { column: 'height_cm', health: true, read: (value) => v.optionalInt(value, 'Magasság', 100, 250) },
  maxHr: { column: 'max_hr', health: true, read: (value) => v.optionalInt(value, 'Maximális pulzus', 100, 230) },
  shared: { column: 'shared', read: (value) => Number(value === true) },
};
const COACH_FIELDS = {
  headline: { column: 'headline', read: optionalText('Összefoglaló', 120) },
  bio: { column: 'bio', read: optionalText('Bemutatkozás', 2000) },
  specialties: { column: 'specialties', read: optionalText('Szakterület', 300) },
  qualifications: { column: 'qualifications', read: optionalText('Végzettség', 500) },
  services: { column: 'services', read: optionalText('Szolgáltatások', 1000) },
};
const fieldsOf = (user) => (user.role === 'client' ? CLIENT_FIELDS : COACH_FIELDS);

const publicProfile = (user, row) =>
  Object.fromEntries(
    Object.entries(fieldsOf(user)).map(([key, { column }]) => [
      key,
      key === 'shared' ? Boolean(row?.[column]) : (row?.[column] ?? (['birthYear', 'heightCm', 'maxHr'].includes(key) ? null : '')),
    ]),
  );

export const withdrawHealthProfile = (userId) => [
  { sql: 'UPDATE profiles SET height_cm = NULL, max_hr = NULL WHERE user_id = ?', args: [userId] },
  { sql: 'DELETE FROM weights WHERE client_id = ?', args: [userId] },
];

/** Sharing is meant for one coach; the next one has to be allowed anew. */
export const stopSharing = (where, args) => ({ sql: `UPDATE profiles SET shared = 0 WHERE user_id IN (SELECT id FROM users WHERE ${where})`, args });

export const deleteProfile = (userId) => [
  { sql: 'DELETE FROM profiles WHERE user_id = ?', args: [userId] },
  { sql: 'DELETE FROM photos WHERE user_id = ?', args: [userId] },
  { sql: 'DELETE FROM weights WHERE client_id = ?', args: [userId] },
];

export function profileStore(db) {
  const read = async (user) => publicProfile(user, await db.get('SELECT * FROM profiles WHERE user_id = ?', [user.id]));
  const weights = (userId) => db.all('SELECT id, date, kg AS value FROM weights WHERE client_id = ? ORDER BY date', [userId]);

  const isShared = async (client) => Boolean((await db.get('SELECT shared FROM profiles WHERE user_id = ?', [client.id]))?.shared);

  /** The profile is the client's own, until they let their current coach see it. Not even the admin sees it otherwise. */
  const mayRead = async (viewer, client) => viewer.id === client.id || (client.trainer_id === viewer.id && (await isShared(client)));

  const forCoach = async (viewer, client) =>
    (await mayRead(viewer, client)) ? { profile: await read(client), weights: await weights(client.id) } : { profile: null, weights: [] };
  return { read, weights, mayRead, forCoach };
}

export function profileRoutes(api, { db, only, requireHealthConsent, publicUser }) {
  const store = profileStore(db);

  api.get('/me/profile', async (req, res) => {
    const client = req.user.role === 'client';
    const coach = client && req.user.trainer_id && (await db.get('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL', [req.user.trainer_id]));
    res.json({
      profile: await store.read(req.user),
      weights: client ? await store.weights(req.user.id) : [],
      coach: coach ? { ...publicUser(coach), username: undefined, ...(await store.read(coach)) } : null,
    });
  });

  /** Saves only the fields that were sent, so each part of the page can save on its own. */
  api.put('/me/profile', async (req, res) => {
    const changes = [];
    for (const [key, field] of Object.entries(fieldsOf(req.user))) {
      if (req.body?.[key] === undefined) continue;
      if (field.health) requireHealthConsent(req);
      changes.push([field.column, field.read(req.body[key])]);
    }
    if (changes.length) {
      await db.batch([
        { sql: 'INSERT INTO profiles (user_id) VALUES (?) ON CONFLICT DO NOTHING', args: [req.user.id] },
        {
          sql: `UPDATE profiles SET ${changes.map(([column]) => `${column} = ?`).join(', ')} WHERE user_id = ?`,
          args: [...changes.map(([, value]) => value), req.user.id],
        },
      ]);
    }
    res.json({ profile: await store.read(req.user) });
  });

  // The page has already shrunk the picture and written it anew, which drops the place it was taken
  api.put('/me/photo', express.raw({ type: 'image/jpeg', limit: '300kb' }), async (req, res) => {
    const jpeg = req.body;
    if (!Buffer.isBuffer(jpeg) || jpeg.length < 100 || jpeg.readUIntBE(0, 3) !== 0xffd8ff) v.fail(400, 'Ez nem JPEG kép.');
    const now = Date.now();
    await db.batch([
      { sql: 'INSERT INTO photos (user_id, jpeg) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET jpeg = excluded.jpeg', args: [req.user.id, jpeg] },
      { sql: 'UPDATE users SET photo_at = ? WHERE id = ?', args: [now, req.user.id] },
    ]);
    res.json({ photoAt: now });
  });

  api.delete('/me/photo', async (req, res) => {
    await db.batch([
      { sql: 'DELETE FROM photos WHERE user_id = ?', args: [req.user.id] },
      { sql: 'UPDATE users SET photo_at = NULL WHERE id = ?', args: [req.user.id] },
    ]);
    res.json({ ok: true });
  });

  /** A client's picture follows the sharing of the profile; a coach's is for their clients and the admin. */
  api.get('/users/:id/photo', async (req, res) => {
    const row = await db.get('SELECT u.id, u.role, u.trainer_id, p.jpeg FROM photos p JOIN users u ON u.id = p.user_id WHERE u.id = ?', [req.params.id]);
    const { user } = req;
    const allowed =
      row && (row.role === 'client' ? await store.mayRead(user, row) : row.id === user.id || row.id === user.trainer_id || user.role === 'admin');
    if (!allowed) v.fail(404, 'Nincs ilyen kép.');
    res.type('image/jpeg').send(Buffer.from(row.jpeg));
  });

  api.post('/my/weights', only('client'), async (req, res) => {
    requireHealthConsent(req);
    const kg = v.amount(req.body?.kg);
    if (kg < 30 || kg > 300) v.fail(400, 'A testsúly 30 és 300 kg között legyen.');
    const date = v.date(req.body?.date);
    if (Date.parse(date) - Date.now() > 24 * 60 * 60 * 1000) v.fail(400, 'Jövőbeli nap nem adható meg.');
    await db.run('INSERT INTO weights (client_id, date, kg) VALUES (?, ?, ?) ON CONFLICT (client_id, date) DO UPDATE SET kg = excluded.kg', [req.user.id, date, kg]);
    res.status(201).json({ weights: await store.weights(req.user.id) });
  });

  api.delete('/my/weights/:id', only('client'), async (req, res) => {
    const result = await db.run('DELETE FROM weights WHERE id = ? AND client_id = ?', [req.params.id, req.user.id]);
    if (!result.rowsAffected) v.fail(404, 'Nincs ilyen mérés.');
    res.json({ weights: await store.weights(req.user.id) });
  });
}
