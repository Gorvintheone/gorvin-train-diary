import { KINDS } from './kinds.js';
import * as v from './validate.js';

const DAY = 24 * 60 * 60 * 1000;

const readKind = (value) => (Object.hasOwn(KINDS, value ?? '') ? value : v.fail(400, 'Válaszd ki, milyen edzés volt.'));

/** What kind of workout it was and how far; the distance only counts where there is one. */
export function readEffort(body, { required }) {
  const kind = !required && !body?.kind ? '' : readKind(body?.kind);
  return { kind, km: KINDS[kind]?.distance ? v.optionalKm(body.km) : null };
}

const publicOwn = (row) => ({ own: true, id: row.id, date: row.date, kind: row.kind, km: row.km, durationMin: row.duration_min, effort: row.effort, note: row.note });

/** A coach sees what was written in their own time with the client, just like with the other workouts. */
export async function listOwn(db, viewer, clientId, { from = '', to }) {
  const trainer = viewer.role === 'trainer';
  const rows = await db.all(
    `SELECT * FROM own_workouts WHERE client_id = ? AND date BETWEEN ? AND ? ${trainer ? 'AND trainer_id = ?' : ''} ORDER BY date, id`,
    [clientId, from, to, ...(trainer ? [viewer.id] : [])],
  );
  return rows.map(publicOwn);
}

export const deleteOwn = (clientId) => ({ sql: 'DELETE FROM own_workouts WHERE client_id = ?', args: [clientId] });
export const deleteOwnNotes = (clientId) => ({ sql: `UPDATE own_workouts SET note = '' WHERE client_id = ?`, args: [clientId] });

const sum = (rows) => ({
  count: rows.length,
  km: Math.round(rows.reduce((total, row) => total + (row.km ?? 0), 0) * 100) / 100,
  minutes: rows.reduce((total, row) => total + (row.duration_min ?? 0), 0),
});

/** What the client got done between two days: the coach's workouts and their own. */
export async function summary(db, clientId, from, to) {
  const rows = await db.all(
    `SELECT w.date, a.kind, a.km, a.duration_min, a.effort FROM assignments a JOIN workouts w ON w.id = a.workout_id
       WHERE a.client_id = ? AND a.status = 'done' AND w.date BETWEEN ? AND ?
     UNION ALL
     SELECT date, kind, km, duration_min, effort FROM own_workouts WHERE client_id = ? AND date BETWEEN ? AND ?`,
    [clientId, from, to, clientId, from, to],
  );
  const rated = rows.filter((row) => row.effort);
  return {
    from,
    to,
    ...sum(rows),
    days: new Set(rows.map((row) => row.date)).size,
    effort: rated.length ? Math.round((rated.reduce((total, row) => total + row.effort, 0) / rated.length) * 10) / 10 : null,
    kinds: [...Object.keys(KINDS), ''].map((kind) => ({ kind, ...sum(rows.filter((row) => row.kind === kind)) })).filter(({ count }) => count),
  };
}

export function ownRoutes(api, { db, only, requireEffortConsent }) {
  const read = (req) => {
    const { body } = req;
    const date = v.date(body?.date);
    // A day of slack, because the server and the phone may be in different time zones
    if (Date.parse(date) - Date.now() > DAY) v.fail(400, 'Csak olyan edzést vegyél fel, amelyik már megvolt.');
    const { kind, km } = readEffort(body, { required: true });
    const effort = v.optionalInt(body.effort, 'Nehézség', 1, 10);
    if (effort) requireEffortConsent(req);
    return [date, kind, km, v.optionalInt(body.durationMin, 'Időtartam', 1, 1440), effort, v.text(body.note, 'Megjegyzés', { max: 2000 })];
  };

  api.post('/my/own', only('client'), async (req, res) => {
    await db.run('INSERT INTO own_workouts (client_id, trainer_id, date, kind, km, duration_min, effort, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
      req.user.id, req.user.trainer_id, ...read(req),
    ]);
    res.status(201).json({ ok: true });
  });

  api.put('/my/own/:id', only('client'), async (req, res) => {
    const result = await db.run('UPDATE own_workouts SET date = ?, kind = ?, km = ?, duration_min = ?, effort = ?, note = ? WHERE id = ? AND client_id = ?', [
      ...read(req), req.params.id, req.user.id,
    ]);
    if (!result.rowsAffected) v.fail(404, 'Nincs ilyen edzés.');
    res.json({ ok: true });
  });

  api.delete('/my/own/:id', only('client'), async (req, res) => {
    const result = await db.run('DELETE FROM own_workouts WHERE id = ? AND client_id = ?', [req.params.id, req.user.id]);
    if (!result.rowsAffected) v.fail(404, 'Nincs ilyen edzés.');
    res.json({ ok: true });
  });

  /** A week or a month, or anything shorter. */
  api.get('/my/summary', only('client'), async (req, res) => {
    const [from, to] = [v.date(req.query.from), v.date(req.query.to)];
    if (to < from || Date.parse(to) - Date.parse(from) > 31 * DAY) v.fail(400, 'Legfeljebb egy hónapot lehet összesíteni.');
    res.json({ summary: await summary(db, req.user.id, from, to) });
  });
}
