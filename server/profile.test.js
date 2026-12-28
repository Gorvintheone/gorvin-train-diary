import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createApp } from './app.js';
import { ensureAdmin, openDb } from './db.js';
import { estimateMaxHr, zoneOf, zoneTable } from './zones.js';

const PASSWORD = 'teszt-jelszo-1';
const TODAY = new Date().toISOString().slice(0, 10);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
let base, db, dir, server, admin, coach, rival, anna, bela;

function session() {
  let cookie = '';
  return async (method, url, body) => {
    const raw = Buffer.isBuffer(body);
    const response = await fetch(base + url, {
      method,
      headers: { 'Content-Type': raw ? 'image/jpeg' : 'application/json', cookie },
      body: raw ? body : body && JSON.stringify(body),
    });
    const set = response.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const type = response.headers.get('content-type');
    return { status: response.status, type, body: type.includes('json') ? await response.json() : Buffer.from(await response.arrayBuffer()) };
  };
}

async function join(inviter, role, username, health = true) {
  const { code } = (await inviter('POST', '/api/invites', { role })).body;
  const call = session();
  const { body } = await call('POST', '/api/register', { code, name: username, username, password: PASSWORD, adult: true, notice: true, health });
  return Object.assign(call, { id: body.user.id });
}
const count = async (table, column, id) => (await db.get(`SELECT COUNT(*) AS n FROM ${table} WHERE ${column} = ?`, [id])).n;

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
  bela = await join(coach, 'client', 'bela', false);
});

after(() => {
  server.close();
  db.close();
  fs.rmSync(dir, { recursive: true });
});

test('each part of the profile saves on its own, and every field can be emptied', async () => {
  await anna('PUT', '/api/me/profile', { birthYear: 1994, sex: 'no', goal: 'Verseny márciusban' });
  await anna('PUT', '/api/me/profile', { heightCm: '168', maxHr: 190 });
  const { profile } = (await anna('GET', '/api/me/profile')).body;
  assert.deepEqual(profile, { birthYear: 1994, sex: 'no', goal: 'Verseny márciusban', heightCm: 168, maxHr: 190, shared: false });
  await anna('PUT', '/api/me/profile', { goal: '', sex: '' });
  assert.deepEqual((await anna('PUT', '/api/me/profile', { birthYear: '' })).body.profile.birthYear, null);
  await anna('PUT', '/api/me/profile', { birthYear: 1994 });
  for (const bad of [{ birthYear: new Date().getFullYear() - 10 }, { sex: 'x' }, { heightCm: 30 }, { maxHr: 300 }]) {
    assert.equal((await anna('PUT', '/api/me/profile', bad)).status, 400);
  }
});

test('clients and coaches have different fields', async () => {
  await coach('PUT', '/api/me/profile', { headline: 'Erő és futás', bio: 'Tíz éve edzek.', services: 'Egyéni edzés', goal: 'nem az övé' });
  const own = (await coach('GET', '/api/me/profile')).body;
  assert.equal(own.profile.headline, 'Erő és futás');
  assert.equal('goal' in own.profile, false);
  const seen = (await anna('GET', '/api/me/profile')).body.coach;
  assert.deepEqual([seen.name, seen.headline, seen.bio, seen.username], ['edzo', 'Erő és futás', 'Tíz éve edzek.', undefined]);
});

test('body data needs the health consent, the rest does not', async () => {
  assert.equal((await bela('PUT', '/api/me/profile', { birthYear: 1990, goal: 'fogyás' })).status, 200);
  for (const body of [{ heightCm: 180 }, { maxHr: 185 }]) assert.equal((await bela('PUT', '/api/me/profile', body)).status, 403);
  assert.equal((await bela('POST', '/api/my/weights', { kg: 80, date: TODAY })).status, 403);
});

test('the profile and the weight are private until the client lets the coach see them', async () => {
  await anna('POST', '/api/my/weights', { kg: '64,5', date: '2026-11-01' });
  await anna('POST', '/api/my/weights', { kg: 70, date: TODAY });
  const { weights } = (await anna('POST', '/api/my/weights', { kg: 63.8, date: TODAY })).body;
  assert.deepEqual(weights.map((w) => w.value), [64.5, 63.8]);
  assert.equal((await anna('POST', '/api/my/weights', { kg: 5, date: TODAY })).status, 400);
  assert.equal((await anna('POST', '/api/my/weights', { kg: 60, date: '2099-01-01' })).status, 400);

  const seen = async (who) => (await who('GET', `/api/clients/${anna.id}`)).body;
  for (const who of [coach, admin]) {
    const { profile, weights: hidden } = await seen(who);
    assert.deepEqual([profile, hidden], [null, []]);
  }
  await anna('PUT', '/api/me/profile', { shared: true });
  const open = await seen(coach);
  assert.deepEqual([open.weights.length, open.profile.birthYear, open.profile.heightCm], [2, 1994, 168]);
  assert.equal((await seen(admin)).profile, null);
  assert.equal((await rival('GET', `/api/clients/${anna.id}`)).status, 404);
  assert.equal((await bela('DELETE', `/api/my/weights/${weights[0].id}`)).status, 404);
  assert.equal((await anna('DELETE', `/api/my/weights/${weights[0].id}`)).body.weights.length, 1);
});

test('a picture follows the same sharing, that of a coach is for the clients', async () => {
  assert.equal((await anna('PUT', '/api/me/photo', Buffer.from('<svg onload=alert(1)>'.repeat(20)))).status, 400);
  assert.equal((await anna('PUT', '/api/me/photo', Buffer.concat([JPEG, Buffer.alloc(400_000)]))).status, 413);
  assert.equal((await anna('PUT', '/api/me/photo', JPEG)).status, 200);
  await coach('PUT', '/api/me/photo', JPEG);
  const url = `/api/users/${anna.id}/photo`;
  const own = await anna('GET', url);
  assert.deepEqual([own.type, own.body.equals(JPEG)], ['image/jpeg', true]);
  assert.deepEqual(await Promise.all([coach, admin, rival, bela, session()].map(async (who) => (await who('GET', url)).status)), [200, 404, 404, 404, 401]);
  await anna('PUT', '/api/me/profile', { shared: false });
  assert.equal((await coach('GET', url)).status, 404);
  assert.equal((await coach('GET', '/api/people')).body.clients.find((c) => c.id === anna.id).photoAt, null);
  await anna('PUT', '/api/me/profile', { shared: true });
  assert.equal((await anna('GET', `/api/users/${coach.id}/photo`)).status, 200);
  assert.ok((await coach('GET', '/api/people')).body.clients.find((c) => c.id === anna.id).photoAt);
  await coach('DELETE', '/api/me/photo');
  assert.equal((await anna('GET', `/api/users/${coach.id}/photo`)).status, 404);
});

test('the zone comes from the own maximum, or else from the age', async () => {
  await coach('POST', '/api/workouts', { date: TODAY, title: 'Láb', notes: 'x', clientIds: [anna.id] });
  const log = async () => (await anna('GET', `/api/my?from=${TODAY}&to=${TODAY}`)).body.workouts[0].log;
  await anna('PUT', `/api/my/${(await log()).id}`, { status: 'done', hrAvg: 150 });
  assert.equal((await log()).zone, 3); // 150 of 190
  await anna('PUT', '/api/me/profile', { maxHr: 160 });
  assert.equal((await log()).zone, 5);
  assert.equal((await coach('GET', `/api/workouts?from=${TODAY}&to=${TODAY}`)).body.workouts[0].assignments[0].zone, 5);
  assert.equal((await coach('GET', `/api/clients/${anna.id}/history?today=${TODAY}`)).body.workouts[0].log.zone, 5);
  assert.equal((await admin('GET', `/api/workouts?from=${TODAY}&to=${TODAY}`)).body.workouts[0].assignments[0].zone, null);
  assert.equal(estimateMaxHr(1994, 2026), 186);
  assert.equal(estimateMaxHr(null), null);
  assert.deepEqual(zoneTable(200).map((z) => [z.from, z.to]), [[100, 119], [120, 139], [140, 159], [160, 179], [180, 200]]);
  assert.deepEqual([zoneOf(80, 200), zoneOf(120, 200), zoneOf(210, 200), zoneOf(null, 200), zoneOf(120, null)], [1, 2, 5, null, null]);
});

test('changing coach switches the sharing off', async () => {
  const mover = await join(coach, 'client', 'koltozo');
  await mover('PUT', '/api/me/profile', { birthYear: 1980, shared: true });
  const shared = async () => (await mover('GET', '/api/me/profile')).body.profile.shared;
  await admin('PATCH', `/api/users/${mover.id}`, { trainerId: coach.id });
  assert.equal(await shared(), true);
  await admin('PATCH', `/api/users/${mover.id}`, { trainerId: rival.id });
  assert.equal(await shared(), false);
  assert.equal((await rival('GET', `/api/clients/${mover.id}`)).body.profile, null);
  await mover('PUT', '/api/me/profile', { shared: true });
  await rival('DELETE', '/api/me', { password: PASSWORD });
  assert.equal(await shared(), false);
});

test('the export, the withdrawal and the deletion cover the profile', async () => {
  const data = (await anna('GET', '/api/me/export')).body;
  assert.deepEqual([data.profil.heightCm, data.testsuly.length, data.profilkep.startsWith('data:image/jpeg;base64,')], [168, 1, true]);
  await anna('PUT', '/api/me/health-consent', { granted: false });
  const { profile, weights } = (await anna('GET', '/api/me/profile')).body;
  assert.deepEqual([profile.heightCm, profile.maxHr, profile.shared, profile.birthYear, weights], [null, null, true, 1994, []]);
  await anna('PUT', '/api/me/health-consent', { granted: true });
  await anna('POST', '/api/my/weights', { kg: 64, date: TODAY });
  assert.equal((await anna('DELETE', '/api/me', { password: PASSWORD })).status, 200);
  assert.deepEqual([await count('profiles', 'user_id', anna.id), await count('photos', 'user_id', anna.id), await count('weights', 'client_id', anna.id)], [0, 0, 0]);
  await coach('PUT', '/api/me/photo', JPEG);
  await coach('DELETE', '/api/me', { password: PASSWORD });
  assert.deepEqual([await count('profiles', 'user_id', coach.id), await count('photos', 'user_id', coach.id)], [0, 0]);
  assert.equal((await bela('GET', '/api/me/profile')).body.coach.name, 'Gorvin WS');
});
