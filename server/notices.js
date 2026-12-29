import { summary } from './own.js';
import * as v from './validate.js';

const DAY = 24 * 60 * 60 * 1000;
const EVENING = 21; // o'clock in Hungary, when the coach's summary of the day appears
const WEEK_END = 18; // o'clock on Sunday, when the client's summary of the week appears
const DAYS_BACK = 7;
const MODES = ['daily', 'missed', 'off'];

const clock = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Budapest', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
/** Date and hour in Hungary, whatever the server is set to. */
export function localTime(now) {
  const { year, month, day, hour } = Object.fromEntries(clock.formatToParts(now).map(({ type, value }) => [type, value]));
  return { date: `${year}-${month}-${day}`, hour: Number(hour) };
}
const shift = (date, days) => new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);

export function lastEvening(now) {
  const { date, hour } = localTime(now);
  return hour >= EVENING ? date : shift(date, -1);
}

/** Monday of the last week that is over, or as good as over. */
export function lastWeek(now) {
  const { date, hour } = localTime(now);
  const weekday = (new Date(date).getUTCDay() + 6) % 7;
  return shift(date, -weekday - (weekday === 6 && hour >= WEEK_END ? 0 : 7));
}

/**
 * A coach's summary of one day: a part for each group that isn't turned off, then those in no group.
 * `clients` had a workout that day: { id, name, done }. Returns [] if there is nothing to tell.
 */
export function eveningParts({ clients, groups, ungrouped }) {
  const grouped = new Set(groups.flatMap((group) => group.clientIds));
  const parts = [
    ...groups.map((group) => ({ name: group.name, mode: group.mode, members: clients.filter((client) => group.clientIds.includes(client.id)) })),
    { name: groups.length ? 'Csoport nélkül' : 'Klienseid', mode: ungrouped, members: clients.filter((client) => !grouped.has(client.id)) },
  ];
  const people = (list) => list.map(({ id, name }) => ({ id, name }));
  return parts
    .map(({ name, mode, members }) => ({ name, mode, done: people(members.filter((c) => c.done)), missed: people(members.filter((c) => !c.done)) }))
    .filter(({ mode, done, missed }) => mode !== 'off' && (missed.length > 0 || (mode === 'daily' && done.length > 0)))
    .map(({ name, done, missed }) => ({ name, done, missed }));
}

export function noticeRoutes(api, { db, coach, now }) {
  async function settingsOf(user) {
    const groups = await db.all('SELECT id, name, evening FROM groups WHERE owner_id = ? ORDER BY name COLLATE NOCASE', [user.id]);
    return { enabled: Boolean(user.evening), ungrouped: user.evening_ungrouped, groups: groups.map(({ id, name, evening }) => ({ id, name, mode: evening })) };
  }

  /** Newest first; it always shows how things stand now, so a workout logged later still gets its tick. */
  async function evenings(user, settings) {
    if (!settings.enabled) return [];
    const last = lastEvening(now());
    const trainer = user.role === 'trainer';
    const rows = await db.all(
      `SELECT w.date, c.id, c.name, MIN(a.status = 'done') AS done FROM assignments a
       JOIN workouts w ON w.id = a.workout_id JOIN users c ON c.id = a.client_id
       WHERE w.date BETWEEN ? AND ? AND c.trainer_id = ? AND c.active = 1 ${trainer ? 'AND w.trainer_id = ?' : ''}
       GROUP BY w.date, c.id ORDER BY c.name COLLATE NOCASE`,
      [shift(last, 1 - DAYS_BACK), last, user.id, ...(trainer ? [user.id] : [])],
    );
    const members = await db.all('SELECT m.* FROM group_members m JOIN groups g ON g.id = m.group_id WHERE g.owner_id = ?', [user.id]);
    const groups = settings.groups.map((group) => ({ ...group, clientIds: members.filter((m) => m.group_id === group.id).map((m) => m.client_id) }));
    return [...Map.groupBy(rows, (row) => row.date)]
      .map(([date, clients]) => ({ date, parts: eveningParts({ clients, groups, ungrouped: settings.ungrouped }) }))
      .filter(({ parts }) => parts.length)
      .sort((a, b) => b.date.localeCompare(a.date));
  }

  /** `latest` is the day of the newest notice; one is unseen until its day is sent back. */
  async function read(user) {
    if (user.role === 'client') {
      const monday = lastWeek(now());
      const week = await summary(db, user.id, monday, shift(monday, 6));
      const latest = week.count ? monday : null;
      return { week: monday, latest, unseen: Boolean(latest) && latest > user.notices_seen };
    }
    const settings = await settingsOf(user);
    const days = await evenings(user, settings);
    const latest = days[0]?.date ?? null;
    return { settings, days, latest, unseen: Boolean(latest) && latest > user.notices_seen };
  }

  api.get('/notices', async (req, res) => res.json(await read(req.user)));

  api.put('/notices/seen', async (req, res) => {
    await db.run('UPDATE users SET notices_seen = MAX(notices_seen, ?) WHERE id = ?', [v.date(req.body?.latest), req.user.id]);
    res.json({ ok: true });
  });

  api.put('/notices/settings', coach, async (req, res) => {
    const { body = {} } = req;
    const mode = (value) => (MODES.includes(value) ? value : v.fail(400, 'Válassz a listából.'));
    const statements = [];
    if (typeof body.enabled === 'boolean') statements.push({ sql: 'UPDATE users SET evening = ? WHERE id = ?', args: [Number(body.enabled), req.user.id] });
    if (body.ungrouped !== undefined) statements.push({ sql: 'UPDATE users SET evening_ungrouped = ? WHERE id = ?', args: [mode(body.ungrouped), req.user.id] });
    if (body.group !== undefined) statements.push({ sql: 'UPDATE groups SET evening = ? WHERE id = ? AND owner_id = ?', args: [mode(body.group?.mode), body.group?.id ?? null, req.user.id] });
    if (statements.length) await db.batch(statements);
    res.json({ ok: true });
  });
}
