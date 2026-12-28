import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createClient } from '@libsql/client';
import { createApp } from './app.js';
import { backup } from './backup.js';
import { ensureAdmin, openDb } from './db.js';

const PASSWORD = 'teszt-jelszo-1';
const TERMS = { adult: true, notice: true };
const TODAY = new Date().toISOString().slice(0, 10);
const CHECKIN = { date: TODAY, sleep: 3, energy: 3, soreness: 3 };
let base, db, dir, server, admin;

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

async function join(inviter, role, username, extra = {}) {
  const { code } = (await inviter('POST', '/api/invites', { role, label: `Meghívott ${username}` })).body;
  const call = session();
  const { body, status } = await call('POST', '/api/register', { code, name: `Név ${username}`, username, password: PASSWORD, ...TERMS, ...extra });
  return Object.assign(call, { id: body.user?.id, status, code });
}

const today = async (client) => (await client('GET', `/api/my?from=${TODAY}&to=${TODAY}`)).body.workouts;
const count = async (table, column, id) => (await db.get(`SELECT COUNT(*) AS n FROM ${table} WHERE ${column} = ?`, [id])).n;

/** A client with one workout, a comment with a reply, pulse, check-in, record and group. */
async function busyClient(coach, username) {
  const client = await join(coach, 'client', username, { health: true });
  const { workout } = (await coach('POST', '/api/workouts', { date: TODAY, title: `Edzés ${username}`, notes: 'Terv', clientIds: [client.id] })).body;
  const [{ log }] = await today(client);
  await client('PUT', `/api/my/${log.id}`, { status: 'done', clientNote: 'fáj a térdem', hrAvg: 140, hrMax: 170, durationMin: 50 });
  await coach('PUT', `/api/workouts/${workout.id}/reply/${log.id}`, { reply: 'Pihentesd' });
  await client('PUT', '/api/my/checkin', CHECKIN);
  await client('POST', '/api/my/records', { name: 'Guggolás', value: 100, unit: 'kg', date: TODAY });
  await coach('POST', '/api/groups', { name: `Csoport ${username}`, clientIds: [client.id] });
  return Object.assign(client, { logId: log.id });
}

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gorvin-'));
  db = await openDb({ url: `file:${dir}/test.db` });
  await ensureAdmin(db, { username: 'Boss', password: PASSWORD });
  server = createApp(db).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://localhost:${server.address().port}`;
  admin = session();
  await admin('POST', '/api/login', { username: 'boss', password: PASSWORD });
});

after(() => {
  server.close();
  db.close();
  fs.rmSync(dir, { recursive: true });
});

test('registration needs age and notice, health consent stays optional', async () => {
  assert.equal((await join(admin, 'client', 'fiatal', { adult: false })).status, 400);
  assert.equal((await join(admin, 'client', 'sietos', { notice: undefined })).status, 400);
  const client = await join(admin, 'client', 'nemet.mond');
  assert.equal(client.status, 201);
  const { user } = (await client('GET', '/api/me')).body;
  assert.deepEqual([user.needsTerms, user.healthConsent], [false, false]);
  const rows = await db.all('SELECT kind, granted, version, at FROM consents WHERE user_id = ? ORDER BY id', [client.id]);
  assert.deepEqual(rows.map((row) => [row.kind, row.granted]), [['adult', 1], ['notice', 1], ['health', 0]]);
  assert.ok(rows.every((row) => row.version && row.at));
  assert.equal((await db.get('SELECT label FROM invites WHERE code = ?', [client.code])).label, '');
});

test('without consent the diary works, but takes no health data', async () => {
  const client = await join(admin, 'client', 'pulzus.nelkul');
  await admin('POST', '/api/workouts', { date: TODAY, title: 'Láb', notes: 'x', clientIds: [client.id] });
  const [{ log }] = await today(client);
  assert.equal((await client('PUT', `/api/my/${log.id}`, { status: 'done', hrAvg: 140 })).status, 403);
  assert.equal((await client('PUT', '/api/my/checkin', CHECKIN)).status, 403);
  assert.equal((await client('PUT', `/api/my/${log.id}`, { status: 'done', clientNote: 'jó volt', durationMin: 40 })).status, 200);
  await client('PUT', '/api/me/health-consent', { granted: true });
  assert.equal((await client('PUT', '/api/my/checkin', CHECKIN)).status, 200);
});

test('someone from before the notice is asked once, and a no removes earlier health data', async () => {
  const client = await busyClient(admin, 'regi.kliens');
  await db.run(`UPDATE users SET terms_version = '', health_consent = NULL WHERE id = ?`, [client.id]);
  assert.equal((await client('GET', '/api/me')).body.user.needsTerms, true);
  assert.equal((await client('PUT', '/api/my/checkin', CHECKIN)).status, 403);
  assert.equal((await client('POST', '/api/me/terms', { adult: true })).status, 400);
  assert.equal((await client('POST', '/api/me/terms', { ...TERMS, health: false })).status, 200);
  assert.equal((await client('GET', '/api/me')).body.user.needsTerms, false);
  const [{ log, checkin }] = await today(client);
  assert.deepEqual([log.hrAvg, log.hrMax, checkin, log.clientNote], [null, null, null, 'fáj a térdem']);
  assert.equal((await admin('GET', '/api/me')).body.user.needsTerms, false);
});

test('withdrawing keeps the comments unless the client asks otherwise', async () => {
  const client = await busyClient(admin, 'visszavon');
  const other = await busyClient(admin, 'masik.ember');
  await client('PUT', '/api/me/health-consent', { granted: false });
  let [{ log }] = await today(client);
  assert.deepEqual([log.hrAvg, log.clientNote, log.reply], [null, 'fáj a térdem', 'Pihentesd']);
  await client('PUT', '/api/me/health-consent', { granted: false, deleteComments: true });
  [{ log }] = await today(client);
  assert.deepEqual([log.clientNote, log.reply, log.status, log.durationMin], ['', '', 'done', 50]);
  const [untouched] = await today(other);
  assert.deepEqual([untouched.log.hrAvg, untouched.log.clientNote, untouched.checkin.sleep], [140, 'fáj a térdem', 3]);
});

test('the export holds everything of the user and nothing of others', async () => {
  const client = await busyClient(admin, 'letolt');
  await busyClient(admin, 'idegen.adat');
  const { body } = await client('GET', '/api/me/export');
  assert.equal(body.fiok.felhasznalonev, 'letolt');
  assert.deepEqual([body.naplo[0].komment, body.naplo[0].atlagpulzus, body.naplo[0].edzoValasza], ['fáj a térdem', 140, 'Pihentesd']);
  assert.deepEqual([body.hogyVagyMa.length, body.csucsok[0].eredmeny, body.hozzajarulasok.length], [1, 100, 3]);
  const text = JSON.stringify(body);
  assert.ok(!text.includes('idegen.adat') && !text.includes('$2'));
});

test('a client can delete the account, and nothing is left of it', async () => {
  const client = await busyClient(admin, 'torlom.magam');
  assert.equal((await client('DELETE', '/api/me', { password: 'rossz' })).status, 400);
  assert.equal((await client('DELETE', '/api/me', { password: PASSWORD })).status, 200);
  assert.equal((await client('GET', '/api/me')).status, 401);
  for (const table of ['assignments', 'checkins', 'records', 'group_members']) assert.equal(await count(table, 'client_id', client.id), 0, table);
  for (const table of ['sessions', 'consents']) assert.equal(await count(table, 'user_id', client.id), 0, table);
  assert.equal(await count('users', 'id', client.id), 0);
  assert.equal((await admin('DELETE', '/api/me', { password: PASSWORD })).status, 403);
});

test('only the admin deletes others, with the username typed in', async () => {
  const coach = await join(admin, 'trainer', 'edzo.torol');
  const client = await busyClient(coach, 'kerte.szoban');
  assert.equal((await coach('DELETE', `/api/users/${client.id}`, { username: 'kerte.szoban' })).status, 403);
  assert.equal((await admin('DELETE', `/api/users/${client.id}`, { username: 'mas' })).status, 400);
  assert.equal((await admin('DELETE', `/api/users/${client.id}`, { username: 'kerte.szoban' })).status, 200);
  assert.equal(await count('users', 'id', client.id), 0);
});

test('deleting a coach keeps the diaries, without the name', async () => {
  const coach = await join(admin, 'trainer', 'edzo.elmegy');
  const client = await busyClient(coach, 'marado.kliens');
  await coach('POST', '/api/workouts', { date: TODAY, title: 'Senkié', notes: 'x', clientIds: [] });
  const open = (await coach('POST', '/api/invites', { role: 'client', label: 'Valaki' })).body.code;
  assert.equal((await coach('DELETE', '/api/me', { password: PASSWORD })).status, 200);

  const [{ trainerName, log }] = await today(client);
  assert.deepEqual([trainerName, log.clientNote, log.reply, log.replyBy], ['Törölt edző', 'fáj a térdem', 'Pihentesd', 'Törölt edző']);
  assert.equal(await count('workouts', 'trainer_id', coach.id), 1);
  assert.equal(await count('groups', 'owner_id', coach.id), 0);
  assert.equal((await session()('GET', `/api/invite/${open}`)).status, 404);
  assert.equal((await session()('POST', '/api/login', { username: 'edzo.elmegy', password: PASSWORD })).status, 401);
  const people = (await admin('GET', '/api/people')).body;
  assert.ok(!people.trainers.some((t) => t.id === coach.id));
  const adminId = people.trainers.find((t) => t.role === 'admin').id;
  assert.equal(people.clients.find((c) => c.id === client.id).trainerId, adminId);
  assert.equal((await admin('PATCH', `/api/users/${coach.id}`, { active: true })).status, 404);
  assert.equal((await join(admin, 'trainer', 'edzo.elmegy')).status, 201);
});

test('after a change of coach the earlier one keeps the workout, not the diary', async () => {
  const before = await join(admin, 'trainer', 'elozo.edzo');
  const next = await join(admin, 'trainer', 'uj.edzo');
  const client = await busyClient(before, 'edzot.valt');
  const stays = await join(before, 'client', 'marad');
  const range = `/api/workouts?from=${TODAY}&to=${TODAY}`;
  const own = async (coach) => (await coach('GET', range)).body.workouts;
  const [workout] = await own(before);
  await admin('PATCH', `/api/users/${client.id}`, { trainerId: next.id });

  const [seen] = await own(before);
  assert.deepEqual([seen.title, seen.assignments], [workout.title, []]);
  assert.equal((await before('PUT', `/api/workouts/${workout.id}/reply/${client.logId}`, { reply: 'x' })).status, 404);
  assert.equal((await before('GET', `/api/clients/${client.id}/history?today=${TODAY}`)).status, 404);
  const body = { date: TODAY, title: 'Átírva', notes: 'Terv' };
  assert.equal((await before('PUT', `/api/workouts/${workout.id}`, { ...body, clientIds: [client.id] })).status, 403);
  const edited = await before('PUT', `/api/workouts/${workout.id}`, { ...body, clientIds: [stays.id] });
  assert.deepEqual(edited.body.workout.assignments.map((a) => a.clientId), [stays.id]);
  assert.equal((await before('DELETE', `/api/workouts/${workout.id}`)).status, 409);

  const [{ log, checkin }] = await today(client);
  assert.deepEqual([log.clientNote, log.hrAvg, log.reply, checkin.sleep], ['fáj a térdem', 140, 'Pihentesd', 3]);
  assert.deepEqual(await own(next), []);
  assert.equal((await admin('GET', range)).body.workouts.find((w) => w.id === workout.id).assignments.length, 2);
  await admin('PATCH', `/api/users/${client.id}`, { trainerId: before.id });
  assert.equal((await own(before))[0].assignments.length, 2);
});

test('the daily backup is a full copy and removes old ones', async () => {
  const folder = `${dir}/mentesek`;
  fs.mkdirSync(folder);
  const now = new Date('2026-12-28T03:00:00Z');
  for (const name of ['20261127-030000-gorvin.db', '20261127-181500-gorvin.db-wal', '20261201-030000-gorvin.db', 'jegyzet.txt']) fs.writeFileSync(`${folder}/${name}`, 'x');
  const file = await backup(`file:${dir}/test.db`, folder, now);
  assert.deepEqual(fs.readdirSync(folder).sort(), ['20261201-030000-gorvin.db', '20261228-030000-gorvin.db', 'jegyzet.txt']);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  const copy = createClient({ url: `file:${file}` });
  const { rows } = await copy.execute('SELECT COUNT(*) AS n FROM users');
  assert.equal(rows[0].n, (await db.get('SELECT COUNT(*) AS n FROM users')).n);
  copy.close();
});
