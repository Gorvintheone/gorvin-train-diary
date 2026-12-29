import * as v from './validate.js';

const LOOK_BACK_DAYS = 90;
const WAITING_DAYS = 14;
const DAY = 24 * 60 * 60 * 1000;

/** `days` are one client's workouts up to today. Today isn't over yet, so it can't count as missed. */
export function attendance(days, today) {
  const done = days.filter((day) => day.status === 'done').map((day) => day.date);
  const lastDone = done.length ? done.reduce((a, b) => (a > b ? a : b)) : null;
  return {
    today: days.filter((day) => day.date === today).map(({ title, status }) => ({ title, done: status === 'done' })),
    missed: days.filter((day) => day.date < today && day.status !== 'done' && (!lastDone || day.date > lastDone)).length,
    lastDone,
  };
}

/** One row for each client of the coach; the admin gets everyone's. */
export function overviewRoutes(api, { db, coach }) {
  api.get('/overview', coach, async (req, res) => {
    const today = v.date(req.query.today);
    const from = new Date(Date.parse(today) - LOOK_BACK_DAYS * DAY).toISOString().slice(0, 10);
    const admin = req.user.role === 'admin';
    const mine = (condition) => ({ sql: admin ? '' : `AND ${condition}`, args: admin ? [] : [req.user.id] });
    const own = mine('u.trainer_id = ?');
    const written = mine('w.trainer_id = ?');
    const heard = mine('m.trainer_id = ?');
    const active = `u.role = 'client' AND u.active = 1 ${own.sql}`;

    const clients = await db.all(
      `SELECT u.id, u.name, t.name AS trainer_name, CASE WHEN p.shared = 1 AND u.trainer_id = ? THEN u.photo_at END AS photo_at,
         h.sleep, h.energy, h.soreness
       FROM users u LEFT JOIN users t ON t.id = u.trainer_id LEFT JOIN profiles p ON p.user_id = u.id
       LEFT JOIN checkins h ON h.client_id = u.id AND h.date = ?
       WHERE ${active} ORDER BY u.name COLLATE NOCASE`,
      [req.user.id, today, ...own.args],
    );
    const workouts = await db.all(
      `SELECT a.client_id, a.status, w.date, w.title FROM assignments a JOIN workouts w ON w.id = a.workout_id JOIN users u ON u.id = a.client_id
       WHERE w.date BETWEEN ? AND ? AND ${active} ${written.sql} ORDER BY w.id`,
      [from, today, ...own.args, ...written.args],
    );
    const competitions = await db.all(
      `SELECT c.client_id, c.name, c.date FROM competitions c JOIN users u ON u.id = c.client_id WHERE c.date >= ? AND c.result = '' AND ${active} ORDER BY c.date DESC, c.id DESC`,
      [today, ...own.args],
    );
    // The last word is the client's, so somebody may be waiting for an answer
    const waiting = await db.all(
      `SELECT c.client_id FROM competition_comments m JOIN competitions c ON c.id = m.competition_id JOIN users u ON u.id = c.client_id
       WHERE m.author_id = c.client_id AND m.at > ? AND ${active} ${heard.sql}
         AND m.id = (SELECT MAX(id) FROM competition_comments WHERE competition_id = c.id)`,
      [Date.now() - WAITING_DAYS * DAY, ...own.args, ...heard.args],
    );

    const byClient = Map.groupBy(workouts, (row) => row.client_id);
    const next = new Map(competitions.map((row) => [row.client_id, { name: row.name, date: row.date }]));
    const waits = new Set(waiting.map((row) => row.client_id));
    res.json({
      clients: clients.map((row) => ({
        id: row.id,
        name: row.name,
        photoAt: row.photo_at,
        trainerName: row.trainer_name,
        ...attendance(byClient.get(row.id) ?? [], today),
        checkin: row.sleep ? { sleep: row.sleep, energy: row.energy, soreness: row.soreness } : null,
        competition: next.get(row.id) ?? null,
        waiting: waits.has(row.id),
      })),
    });
  });
}
