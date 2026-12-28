import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createClient } from '@libsql/client';
import { createApp } from './app.js';
import { ensureAdmin, openDb } from './db.js';
import { badges, groupRecords, streaks } from './progress.js';

const TERMS = { adult: true, notice: true, health: true };
const PASSWORD = 'teszt-jelszo-1';
const TODAY = new Date().toISOString().slice(0, 10);
let base, db, dir, server;
let admin, coach, rival, anna, bela;

function session() {
  let cookie = '';
  return async (method, url, body) => {
    const response = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', cookie },
      body: body && JSON.stringify(body),
    });
    const set = response.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: response.status, body: await response.json() };
  };
}

async function join(inviter, role, username) {
  const { code } = (await inviter('POST', '/api/invites', { role })).body;
  const call = session();
  const { body } = await call('POST', '/api/register', { code, name: username, username, password: PASSWORD, ...TERMS });
  return Object.assign(call, { id: body.user.id });
}

const plan = (by, date, clientIds, title = 'Láb', notes = 'Guggolás 5x5') =>
  by('POST', '/api/workouts', { date, title, notes, clientIds }).then((result) => result.body.workout);
const mine = async (client, date) => (await client('GET', `/api/my?from=${date}&to=${date}`)).body.workouts;

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gorvin-'));
  db = await openDb({ url: `file:${dir}/test.db` });
  await ensureAdmin(db, { username: 'Boss', password: PASSWORD });
  server = createApp(db).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://localhost:${server.address().port}`;
  admin = session();
  await admin('POST', '/api/login', { username: 'boss', password: PASSWORD });
  coach = await join(admin, 'trainer', 'edzo');
  rival = await join(admin, 'trainer', 'masik.edzo');
  anna = await join(coach, 'client', 'anna');
  bela = await join(coach, 'client', 'bela');
});

after(() => {
  server.close();
  db.close();
  fs.rmSync(dir, { recursive: true });
});

test('a database from the first release is upgraded without losing logs', async () => {
  const url = `file:${dir}/old.db`;
  const old = createClient({ url });
  await old.executeMultiple(`
    CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
      password_hash TEXT NOT NULL, role TEXT NOT NULL, trainer_id INTEGER, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL);
    CREATE TABLE workouts (id INTEGER PRIMARY KEY AUTOINCREMENT, trainer_id INTEGER NOT NULL, date TEXT NOT NULL, title TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
    CREATE TABLE assignments (id INTEGER PRIMARY KEY AUTOINCREMENT, workout_id INTEGER NOT NULL, client_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending', client_note TEXT NOT NULL DEFAULT '', hr_avg INTEGER, hr_max INTEGER,
      duration_min INTEGER, completed_at INTEGER, UNIQUE (workout_id, client_id));
    INSERT INTO assignments (workout_id, client_id, status, client_note) VALUES (1, 2, 'done', 'régi komment');`);
  old.close();
  for (let start = 0; start < 2; start++) {
    const upgraded = await openDb({ url });
    const row = await upgraded.get('SELECT * FROM assignments');
    assert.equal(row.client_note, 'régi komment');
    assert.equal(row.coach_reply, '');
    assert.equal(row.reply_seen, 1);
    upgraded.close();
  }
});

test('the coach answers a comment and the client is told once', async () => {
  const workout = await plan(coach, '2026-05-04', [anna.id, bela.id]);
  const [own] = await mine(anna, '2026-05-04');
  const url = `/api/workouts/${workout.id}/reply/${own.log.id}`;
  assert.equal((await coach('PUT', url, { reply: 'túl korán' })).status, 409);
  await anna('PUT', `/api/my/${own.log.id}`, { status: 'done', clientNote: 'Nehéz volt' });
  assert.equal((await rival('PUT', url, { reply: 'x' })).status, 404);
  assert.equal((await anna('PUT', url, { reply: 'x' })).status, 403);
  assert.equal((await coach('PUT', url, { reply: 'Ügyes!' })).status, 200);

  const { replies } = (await anna('GET', '/api/my/replies')).body;
  assert.deepEqual(replies.map((r) => [r.reply, r.replyBy]), [['Ügyes!', 'edzo']]);
  assert.equal((await bela('GET', '/api/my/replies')).body.replies.length, 0);
  await bela('PUT', `/api/my/${own.log.id}/reply-seen`);
  assert.equal((await anna('GET', '/api/my/replies')).body.replies.length, 1);
  await anna('PUT', `/api/my/${own.log.id}/reply-seen`);
  assert.equal((await anna('GET', '/api/my/replies')).body.replies.length, 0);

  await anna('PUT', `/api/my/${own.log.id}`, { status: 'done', clientNote: 'Nehéz volt, de jó' });
  assert.equal((await mine(anna, '2026-05-04'))[0].log.reply, 'Ügyes!');
});

test('groups hold only own, current clients', async () => {
  const stranger = await join(rival, 'client', 'idegen.kliens');
  assert.equal((await coach('POST', '/api/groups', { name: 'Reggel', clientIds: [stranger.id] })).status, 403);
  const { groups } = (await coach('POST', '/api/groups', { name: 'Reggel', clientIds: [anna.id, bela.id] })).body;
  assert.deepEqual(groups[0].clientIds, [anna.id, bela.id]);
  assert.equal((await rival('GET', '/api/groups')).body.groups.length, 0);
  assert.equal((await rival('PUT', `/api/groups/${groups[0].id}`, { name: 'Enyém', clientIds: [] })).status, 404);
  assert.equal((await rival('DELETE', `/api/groups/${groups[0].id}`)).status, 404);
  assert.equal((await anna('GET', '/api/groups')).status, 403);

  await admin('PATCH', `/api/users/${bela.id}`, { trainerId: rival.id });
  assert.deepEqual((await coach('GET', '/api/groups')).body.groups[0].clientIds, [anna.id]);
  await admin('PATCH', `/api/users/${bela.id}`, { trainerId: coach.id });
  assert.equal((await coach('DELETE', `/api/groups/${groups[0].id}`)).body.groups.length, 0);
});

test('copying a week keeps days and people, skips repeats and leaves logs behind', async () => {
  await plan(coach, '2026-06-01', [anna.id, bela.id], 'Hétfő');
  await plan(coach, '2026-06-07', [anna.id], 'Vasárnap');
  await plan(rival, '2026-06-02', [], 'Másé');
  const [own] = await mine(anna, '2026-06-01');
  await anna('PUT', `/api/my/${own.log.id}`, { status: 'done', clientNote: 'kész' });
  await admin('PATCH', `/api/users/${bela.id}`, { active: false });

  const week = { from: '2026-06-01', to: '2026-06-08' };
  assert.deepEqual((await coach('POST', '/api/workouts/copy-week', week)).body, { copied: 2, skipped: 0 });
  assert.deepEqual((await coach('POST', '/api/workouts/copy-week', week)).body, { copied: 0, skipped: 2 });
  await admin('PATCH', `/api/users/${bela.id}`, { active: true });
  await bela('POST', '/api/login', { username: 'bela', password: PASSWORD });

  const { workouts } = (await coach('GET', '/api/workouts?from=2026-06-08&to=2026-06-14')).body;
  assert.deepEqual(workouts.map((w) => [w.date, w.title]), [['2026-06-08', 'Hétfő'], ['2026-06-14', 'Vasárnap']]);
  assert.deepEqual(workouts[0].assignments.map((a) => [a.clientId, a.status, a.clientNote]), [[anna.id, 'pending', '']]);
  assert.equal((await coach('POST', '/api/workouts/copy-week', { from: '2026-06-01', to: '2026-06-09' })).status, 400);
  assert.equal((await anna('POST', '/api/workouts/copy-week', week)).status, 403);
});

test('history is searchable without accents and stays within the coach', async () => {
  const client = await join(coach, 'client', 'naplos');
  await plan(coach, '2026-03-02', [client.id], 'Alsótest', 'Guggolás 80 kg');
  await plan(coach, '2026-03-04', [client.id], 'Felsőtest', 'Fekvenyomás');
  await plan(coach, '2099-01-01', [client.id], 'Jövő', 'Guggolás');
  const [own] = await mine(client, '2026-03-04');
  await client('PUT', `/api/my/${own.log.id}`, { status: 'done', clientNote: 'Fájt a vállam' });

  const search = async (who, url, q) => (await who('GET', `${url}?today=${TODAY}&q=${encodeURIComponent(q)}`)).body;
  assert.deepEqual((await search(client, '/api/my/history', '')).workouts.map((w) => w.title), ['Felsőtest', 'Alsótest']);
  assert.deepEqual((await search(client, '/api/my/history', 'guggolas 80')).workouts.map((w) => w.title), ['Alsótest']);
  assert.equal((await search(client, '/api/my/history', 'VALLAM')).total, 1);
  assert.equal((await search(coach, `/api/clients/${client.id}/history`, '')).total, 2);
  assert.equal((await rival('GET', `/api/clients/${client.id}/history?today=${TODAY}`)).status, 404);

  await admin('PATCH', `/api/users/${client.id}`, { trainerId: rival.id });
  await plan(rival, '2026-03-06', [client.id], 'Új edzőtől');
  assert.deepEqual((await search(rival, `/api/clients/${client.id}/history`, '')).workouts.map((w) => w.title), ['Új edzőtől']);
  assert.equal((await search(client, '/api/my/history', '')).total, 3);
  assert.equal((await search(admin, `/api/clients/${client.id}/history`, '')).total, 3);
});

test('records belong to the client and are read by the current coach', async () => {
  const add = (body) => anna('POST', '/api/my/records', { name: 'Guggolás', unit: 'kg', date: '2026-02-01', ...body });
  assert.equal((await add({ value: '100' })).status, 201);
  await add({ name: 'guggolás', value: '107,5', date: '2026-04-01' });
  await add({ name: '5 km futás', value: 26, unit: 'perc', lowerIsBetter: true });
  assert.equal((await add({ value: 'sok' })).status, 400);
  assert.equal((await add({ value: 5, unit: 'font' })).status, 400);

  const { records, badges: list } = (await anna('GET', `/api/my/progress?today=${TODAY}`)).body;
  assert.deepEqual(records.map((r) => [r.name, r.best.value, r.entries.length]), [['guggolás', 107.5, 2], ['5 km futás', 26, 1]]);
  assert.ok(list.find((badge) => badge.id === 'better-1').earned);
  assert.equal((await coach('GET', `/api/clients/${anna.id}`)).body.records.length, 2);
  assert.equal((await rival('GET', `/api/clients/${anna.id}`)).status, 404);
  const { id } = records[0].entries[0];
  assert.equal((await bela('DELETE', `/api/my/records/${id}`)).status, 404);
  assert.equal((await anna('DELETE', `/api/my/records/${id}`)).status, 200);
});

test('the daily check-in reaches the coach of that day only', async () => {
  const workout = await plan(coach, TODAY, [anna.id, bela.id]);
  const checkin = { date: TODAY, sleep: 2, energy: 3, soreness: 5 };
  assert.equal((await anna('PUT', '/api/my/checkin', { ...checkin, sleep: 6 })).status, 400);
  assert.equal((await anna('PUT', '/api/my/checkin', { ...checkin, energy: null })).status, 400);
  assert.equal((await anna('PUT', '/api/my/checkin', { ...checkin, date: '2026-01-01' })).status, 400);
  await anna('PUT', '/api/my/checkin', { ...checkin, sleep: 4 });
  assert.equal((await anna('PUT', '/api/my/checkin', checkin)).status, 200);
  const seen = (await coach('GET', `/api/workouts?from=${TODAY}&to=${TODAY}`)).body.workouts.find((w) => w.id === workout.id);
  assert.deepEqual(seen.assignments.map((a) => a.checkin), [{ sleep: 2, energy: 3, soreness: 5 }, null]);
  assert.ok(!JSON.stringify(await mine(bela, TODAY)).includes('"soreness":5'));
});

test('streaks count full weeks', () => {
  const day = (date, status = 'done') => ({ date, status });
  const past = [day('2026-06-01'), day('2026-06-03'), day('2026-06-08'), day('2026-06-22')]; // one week off in between
  assert.deepEqual(streaks(past, '2026-06-24'), { current: 3, best: 3 });
  assert.deepEqual(streaks([...past, day('2026-06-26', 'pending')], '2026-06-24'), { current: 2, best: 2 });
  assert.deepEqual(streaks([...past, day('2026-06-10', 'pending')], '2026-06-24'), { current: 1, best: 1 });
  assert.deepEqual(streaks([...past, day('2026-07-20', 'pending')], '2026-06-28'), { current: 3, best: 3 });
  assert.deepEqual(streaks([], '2026-06-24'), { current: 0, best: 0 });
});

test('for times, less is better', () => {
  const row = (id, value, date) => ({ id, name: 'Futás', unit: 'perc', lower_better: 1, value, date });
  const [group] = groupRecords([row(2, 24, '2026-03-01'), row(1, 26, '2026-02-01'), row(3, 25, '2026-04-01')]);
  assert.equal(group.best.value, 24);
  assert.equal(group.improved, true);
  assert.equal(badges({ done: 10, bestStreak: 1, records: [group] }).filter((badge) => badge.earned).length, 4);
});
