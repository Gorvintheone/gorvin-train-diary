import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createApp } from './app.js';
import { ensureAdmin, openDb } from './db.js';
import { attendance } from './overview.js';

const TERMS = { adult: true, notice: true, health: true };
const PASSWORD = 'teszt-jelszo-1';
const day = (shift) => new Date(Date.now() + shift * 86_400_000).toISOString().slice(0, 10);
const TODAY = day(0);
let base, db, dir, server;
let admin, coach, rival, anna, bela;

function session() {
  let cookie = '';
  return async (method, url, body) => {
    const response = await fetch(`${base}/api${url}`, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body && JSON.stringify(body) });
    const set = response.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: response.status, body: await response.json() };
  };
}
async function join(inviter, role, username) {
  const { code } = (await inviter('POST', '/invites', { role })).body;
  const call = session();
  const { body } = await call('POST', '/register', { code, name: username, username, password: PASSWORD, ...TERMS });
  return Object.assign(call, { id: body.user.id });
}
const plan = (date, clientIds, title = 'Láb') => coach('POST', '/workouts', { date, title, notes: 'Guggolás 5x5', clientIds }).then((r) => r.body.workout);

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gorvin-'));
  db = await openDb({ url: `file:${dir}/test.db` });
  await ensureAdmin(db, { username: 'Boss', password: PASSWORD });
  server = createApp(db).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://localhost:${server.address().port}`;
  admin = session();
  await admin('POST', '/login', { username: 'boss', password: PASSWORD });
  coach = await join(admin, 'trainer', 'edzo');
  rival = await join(admin, 'trainer', 'masik');
  anna = await join(coach, 'client', 'anna');
  bela = await join(coach, 'client', 'bela');
});
after(() => { server.close(); db.close(); fs.rmSync(dir, { recursive: true }); });

test('competitions: result only from the day on, comments both ways', async () => {
  assert.equal((await coach('POST', '/my/competitions', { name: 'x', date: TODAY })).status, 403);
  await anna('POST', '/my/competitions', { name: 'Tavaszi verseny', date: day(42) });
  const read = async () => (await anna('GET', '/my/competitions')).body.competitions[0];
  const { id } = await read();
  const change = { name: 'Tavaszi verseny', date: day(42), result: '1:12:45' };
  assert.equal((await anna('PUT', `/my/competitions/${id}`, change)).status, 400);
  assert.equal((await bela('PUT', `/my/competitions/${id}`, change)).status, 404);
  assert.equal((await anna('PUT', `/my/competitions/${id}`, { ...change, date: TODAY })).status, 200);

  assert.equal((await anna('POST', `/competitions/${id}/comments`, { text: 'Elfáradtam' })).status, 201);
  assert.equal((await coach('POST', `/competitions/${id}/comments`, { text: 'Szép volt' })).status, 201);
  for (const stranger of [bela, rival]) assert.equal((await stranger('POST', `/competitions/${id}/comments`, { text: 'x' })).status, 404);

  const seen = (await coach('GET', `/clients/${anna.id}`)).body.competitions[0];
  assert.deepEqual(seen.comments.map((c) => [c.author, c.text, c.mine]), [['anna', 'Elfáradtam', false], ['edzo', 'Szép volt', true]]);
  assert.equal((await rival('GET', `/clients/${anna.id}`)).status, 404);
  assert.equal((await coach('DELETE', `/competitions/${id}/comments/${seen.comments[0].id}`)).status, 404);
  assert.equal((await coach('DELETE', `/competitions/${id}/comments/${seen.comments[1].id}`)).status, 200);
});

test('attendance counts what was missed since the last finished workout', () => {
  const days = (...list) => list.map(([date, status]) => ({ date, status, title: 't' }));
  assert.deepEqual(attendance(days(['2026-01-01', 'pending'], ['2026-01-02', 'done'], ['2026-01-04', 'pending'], ['2026-01-05', 'pending'], ['2026-01-06', 'pending']), '2026-01-06'), {
    today: [{ title: 't', done: false }], missed: 2, lastDone: '2026-01-02',
  });
  assert.deepEqual(attendance([], '2026-01-06'), { today: [], missed: 0, lastDone: null });
});

test('the overview shows today, tiredness and what waits, only for the own clients', async () => {
  await plan(TODAY, [anna.id, bela.id]);
  const [workout] = (await anna('GET', `/my?from=${TODAY}&to=${TODAY}`)).body.workouts;
  await anna('PUT', `/my/${workout.log.id}`, { status: 'done' });
  await bela('PUT', '/my/checkin', { date: TODAY, sleep: 1, energy: 2, soreness: 4 });
  await anna('POST', '/my/competitions', { name: 'Nyári', date: day(90) });
  await anna('POST', '/my/competitions', { name: 'Közelebbi', date: day(9) });
  const { clients } = (await coach('GET', `/overview?today=${TODAY}`)).body;
  const [a, b] = clients;
  assert.equal(clients.length, 2);
  assert.deepEqual([a.name, a.today, a.missed, a.lastDone, a.waiting, a.competition.name], ['anna', [{ title: 'Láb', done: true }], 0, TODAY, true, 'Közelebbi']);
  assert.deepEqual([b.today[0].done, b.checkin, b.waiting, b.competition], [false, { sleep: 1, energy: 2, soreness: 4 }, false, null]);
  assert.deepEqual((await rival('GET', `/overview?today=${TODAY}`)).body.clients, []);
  assert.equal((await admin('GET', `/overview?today=${TODAY}`)).body.clients.length, 2);
  assert.equal((await anna('GET', `/overview?today=${TODAY}`)).status, 403);
});

test('a new coach sees the competition but not the earlier talk', async () => {
  await admin('PATCH', `/users/${anna.id}`, { trainerId: rival.id });
  const { competitions } = (await rival('GET', `/clients/${anna.id}`)).body;
  assert.equal(competitions.length, 3);
  assert.ok(competitions.every((c) => c.comments.length === 0));
  const seen = (await rival('GET', `/overview?today=${TODAY}`)).body.clients[0];
  assert.deepEqual([seen.today, seen.waiting], [[], false]);
  assert.equal((await anna('GET', '/my/competitions')).body.competitions[0].comments.length, 1);
  assert.equal((await coach('POST', `/competitions/${competitions[0].id}/comments`, { text: 'x' })).status, 404);
  await admin('PATCH', `/users/${anna.id}`, { trainerId: coach.id });
});

test('export has the new data, withdrawal clears the comments', async () => {
  const { body } = await anna('GET', '/me/export');
  assert.equal(body.versenyek[0].kommentek[0].szoveg, 'Elfáradtam');
  await anna('PUT', '/me/health-consent', { granted: false, deleteComments: true });
  assert.ok((await anna('GET', '/my/competitions')).body.competitions.every((c) => c.comments.length === 0));
});

test('deleting a client takes everything along', async () => {
  assert.equal((await anna('DELETE', '/me', { password: PASSWORD })).status, 200);
  for (const table of ['competitions', 'competition_comments']) assert.equal((await db.get(`SELECT COUNT(*) AS n FROM ${table}`)).n, 0);
});

test('a small change of the notice is told once and keeps the acceptance', async () => {
  const me = async () => (await bela('GET', '/me')).body.user;
  assert.deepEqual([(await me()).needsTerms, (await me()).noticeChanged], [false, false]);
  await db.run(`UPDATE users SET terms_version = '2026-12-28/2', notice_seen = '' WHERE id = ?`, [bela.id]);
  assert.deepEqual([(await me()).needsTerms, (await me()).noticeChanged, (await me()).healthConsent], [false, true, true]);
  await bela('POST', '/me/notice-seen');
  assert.equal((await me()).noticeChanged, false);
  await db.run(`UPDATE users SET terms_version = '2026-12-28' WHERE id = ?`, [bela.id]);
  assert.equal((await me()).needsTerms, true);
});
