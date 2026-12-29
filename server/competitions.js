import * as v from './validate.js';

const DAY = 24 * 60 * 60 * 1000;

/** A coach sees the comments of their own time with the client, not those exchanged with an earlier coach. */
const visibleComments = (viewer) =>
  viewer.role === 'trainer' ? { sql: 'AND m.trainer_id = ?', args: [viewer.id] } : { sql: '', args: [] };

export async function listCompetitions(db, viewer, clientId) {
  const { sql, args } = visibleComments(viewer);
  const rows = await db.all('SELECT * FROM competitions WHERE client_id = ? ORDER BY date, id', [clientId]);
  const comments = await db.all(
    `SELECT m.*, u.name FROM competition_comments m JOIN competitions c ON c.id = m.competition_id JOIN users u ON u.id = m.author_id
     WHERE c.client_id = ? ${sql} ORDER BY m.id`,
    [clientId, ...args],
  );
  const byCompetition = Map.groupBy(comments, (row) => row.competition_id);
  return rows.map(({ id, name, date, result }) => ({
    id, name, date, result,
    comments: (byCompetition.get(id) ?? []).map((row) => ({ id: row.id, text: row.text, author: row.name, mine: row.author_id === viewer.id, at: row.at })),
  }));
}

export const deleteCompetitionComments = (clientId) => ({
  sql: 'DELETE FROM competition_comments WHERE competition_id IN (SELECT id FROM competitions WHERE client_id = ?)',
  args: [clientId],
});
export const deleteCompetitions = (clientId) => [
  deleteCompetitionComments(clientId),
  { sql: 'DELETE FROM competitions WHERE client_id = ?', args: [clientId] },
];

const readCompetition = (body) => ({
  name: v.text(body?.name, 'Verseny neve', { min: 1, max: 80 }),
  date: v.date(body?.date),
});

export function competitionRoutes(api, { db, only }) {
  const mine = async (req) =>
    (await db.get('SELECT * FROM competitions WHERE id = ? AND client_id = ?', [req.params.id, req.user.id])) ?? v.fail(404, 'Nincs ilyen verseny.');

  api.get('/my/competitions', only('client'), async (req, res) => res.json({ competitions: await listCompetitions(db, req.user, req.user.id) }));

  api.post('/my/competitions', only('client'), async (req, res) => {
    const { name, date } = readCompetition(req.body);
    await db.run('INSERT INTO competitions (client_id, name, date) VALUES (?, ?, ?)', [req.user.id, name, date]);
    res.status(201).json({ ok: true });
  });

  api.put('/my/competitions/:id', only('client'), async (req, res) => {
    const { id } = await mine(req);
    const { name, date } = readCompetition(req.body);
    const result = v.text(req.body.result, 'Végeredmény', { max: 60 });
    // A day of slack, because the server and the phone may be in different time zones
    if (result && Date.parse(date) - Date.now() > DAY) v.fail(400, 'Végeredményt a verseny napjától lehet beírni.');
    await db.run('UPDATE competitions SET name = ?, date = ?, result = ? WHERE id = ?', [name, date, result, id]);
    res.json({ ok: true });
  });

  api.delete('/my/competitions/:id', only('client'), async (req, res) => {
    const { id } = await mine(req);
    await db.batch([
      { sql: 'DELETE FROM competition_comments WHERE competition_id = ?', args: [id] },
      { sql: 'DELETE FROM competitions WHERE id = ?', args: [id] },
    ]);
    res.json({ ok: true });
  });

  // ---------- Comments: the client, their present coach and the admin ----------

  api.post('/competitions/:id/comments', async (req, res) => {
    const { user } = req;
    const row = await db.get('SELECT c.*, u.trainer_id FROM competitions c JOIN users u ON u.id = c.client_id WHERE c.id = ?', [req.params.id]);
    if (!row || !(row.client_id === user.id || row.trainer_id === user.id || user.role === 'admin')) v.fail(404, 'Nincs ilyen verseny.');
    const text = v.text(req.body?.text, 'Komment', { min: 1, max: 1000 });
    await db.run('INSERT INTO competition_comments (competition_id, author_id, trainer_id, text, at) VALUES (?, ?, ?, ?, ?)', [
      row.id, user.id, row.trainer_id, text, Date.now(),
    ]);
    res.status(201).json({ ok: true });
  });

  api.delete('/competitions/:id/comments/:commentId', async (req, res) => {
    const result = await db.run('DELETE FROM competition_comments WHERE id = ? AND competition_id = ? AND author_id = ?', [
      req.params.commentId, req.params.id, req.user.id,
    ]);
    if (!result.rowsAffected) v.fail(404, 'Nincs ilyen komment.');
    res.json({ ok: true });
  });
}
