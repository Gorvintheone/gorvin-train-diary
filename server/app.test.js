import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createApp } from './app.js';
import { ensureAdmin, openDb } from './db.js';

const TERMS = { adult: true, notice: true, health: true };
const PASSWORD = 'teszt-jelszo-1';
let base, db, dir, server;
let admin, trainerA, trainerB, clientA, clientB;

function session() {
  let cookie = '';
  const call = async (method, url, body, headers = {}) => {
    const response = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', cookie, ...headers },
      body: body && JSON.stringify(body),
    });
    const set = response.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: response.status, body: await response.json() };
  };
  return call;
}

async function join(inviter, invite, username) {
  const { body } = await inviter('POST', '/api/invites', invite);
  const call = session();
  const result = await call('POST', '/api/register', { code: body.code, name: username, username, password: PASSWORD, ...TERMS });
  assert.equal(result.status, 201);
  return Object.assign(call, { id: result.body.user.id, user: result.body.user, code: body.code });
}

const plan = (clientIds, extra = {}) => ({
  date: '2026-12-29',
  title: 'Láb',
  notes: 'Guggolás 5x5, 80 kg\nPlank 3x45 mp',
  clientIds,
  ...extra,
});

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gorvin-'));
  db = await openDb({ url: `file:${dir}/test.db` });
  await ensureAdmin(db, { username: 'Boss', password: PASSWORD });
  server = createApp(db).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://localhost:${server.address().port}`;

  admin = session();
  assert.equal((await admin('POST', '/api/login', { username: 'boss', password: PASSWORD })).status, 200);
  trainerA = await join(admin, { role: 'trainer' }, 'edzo.a');
  trainerB = await join(admin, { role: 'trainer' }, 'edzo.b');
  clientA = await join(trainerA, { role: 'client' }, 'kliens.a');
  clientB = await join(trainerB, { role: 'client' }, 'kliens.b');
});

after(() => {
  server.close();
  db.close();
  fs.rmSync(dir, { recursive: true });
});

test('admin is required and comes from the environment', async () => {
  const empty = await openDb({ url: `file:${dir}/empty.db` });
  await assert.rejects(ensureAdmin(empty, {}), /ADMIN_USERNAME/);
  empty.close();
});

test('nobody gets in without an invite, and a code works once', async () => {
  const stranger = session();
  const form = { name: 'Idegen', username: 'idegen', password: PASSWORD };
  assert.equal((await stranger('POST', '/api/register', { ...form, code: 'ROSSZ' })).status, 404);
  assert.equal((await stranger('POST', '/api/register', { ...form, code: clientA.code })).status, 404);
  for (const url of ['/api/me', '/api/people', '/api/invites', '/api/my', '/api/workouts']) {
    assert.equal((await stranger('GET', url)).status, 401, url);
  }
});

test('two simultaneous registrations cannot share a code', async () => {
  const { body } = await trainerA('POST', '/api/invites', { role: 'client' });
  const results = await Promise.all(
    ['par.egy', 'par.ketto'].map((username) =>
      session()('POST', '/api/register', { code: body.code, name: username, username, password: PASSWORD, ...TERMS }),
    ),
  );
  assert.equal(results.filter((result) => result.status === 201).length, 1);
});

test('a taken username leaves the invite usable', async () => {
  const { body } = await trainerA('POST', '/api/invites', { role: 'client' });
  const form = { code: body.code, name: 'Valaki', password: PASSWORD, ...TERMS };
  assert.equal((await session()('POST', '/api/register', { ...form, username: 'KLIENS.A' })).status, 409);
  assert.equal((await session()('POST', '/api/register', { ...form, username: 'szabad' })).status, 201);
});

test('an expired invite is refused', async () => {
  const { body } = await trainerA('POST', '/api/invites', { role: 'client' });
  await db.run('UPDATE invites SET expires_at = 1 WHERE code = ?', [body.code]);
  assert.equal((await session()('GET', `/api/invite/${body.code}`)).status, 404);
});

test('invites decide the role and the coach', async () => {
  assert.equal(trainerA.user.role, 'trainer');
  assert.equal(clientA.user.role, 'client');
  assert.equal(clientA.user.trainerId, trainerA.id);
  assert.equal((await trainerA('POST', '/api/invites', { role: 'trainer' })).status, 403);
  assert.equal((await clientA('POST', '/api/invites', { role: 'client' })).status, 403);
});

test('a coach sees and plans only for their own clients', async () => {
  const people = (await trainerA('GET', '/api/people')).body;
  assert.ok(people.clients.every((client) => client.trainerId === trainerA.id));
  assert.ok(!JSON.stringify(people).includes('hash'));
  assert.equal((await trainerA('POST', '/api/workouts', plan([clientB.id]))).status, 403);
});

test('only assigned clients see a workout, and their log reaches the coach', async () => {
  const { body } = await trainerA('POST', '/api/workouts', plan([clientA.id]));
  const { id } = body.workout;
  const range = '?from=2026-12-28&to=2027-01-03';
  assert.equal((await clientB('GET', `/api/my${range}`)).body.workouts.length, 0);
  const [mine] = (await clientA('GET', `/api/my${range}`)).body.workouts;
  assert.equal(mine.notes, 'Guggolás 5x5, 80 kg\nPlank 3x45 mp');

  const log = { status: 'done', clientNote: 'Jól ment, 85 kg-mal.', hrAvg: 132, hrMax: 171 };
  assert.equal((await clientB('PUT', `/api/my/${mine.log.id}`, log)).status, 404);
  assert.equal((await clientA('PUT', `/api/my/${mine.log.id}`, log)).status, 200);
  assert.equal((await clientA('PUT', `/api/my/${mine.log.id}`, { ...log, hrAvg: 180 })).status, 400);

  const seen = (await trainerA('GET', `/api/workouts${range}`)).body.workouts.find((w) => w.id === id);
  assert.equal(seen.assignments[0].clientNote, 'Jól ment, 85 kg-mal.');
  assert.equal(seen.assignments[0].hrMax, 171);

  assert.equal((await trainerB('PUT', `/api/workouts/${id}`, plan([]))).status, 404);
  assert.equal((await trainerB('DELETE', `/api/workouts/${id}`)).status, 404);
  assert.equal((await trainerA('PUT', `/api/workouts/${id}`, plan([]))).status, 409);
  const edited = await trainerA('PUT', `/api/workouts/${id}`, plan([clientA.id], { title: 'Láb nehéz' }));
  assert.equal(edited.body.workout.assignments[0].status, 'done');
  assert.equal((await trainerA('DELETE', `/api/workouts/${id}`)).status, 409);
  assert.equal((await admin('DELETE', `/api/workouts/${id}`)).status, 409);
  assert.equal((await clientA('GET', `/api/my${range}`)).body.workouts[0].log.clientNote, 'Jól ment, 85 kg-mal.');
});

test('an untouched workout can be deleted, a half-written log protects it', async () => {
  const date = '2027-03-01';
  const range = `?from=${date}&to=${date}`;
  const { id } = (await trainerA('POST', '/api/workouts', plan([clientA.id], { date }))).body.workout;
  const [mine] = (await clientA('GET', `/api/my${range}`)).body.workouts;
  for (const draft of [{ clientNote: 'félkész' }, { hrMax: 150 }, { durationMin: 40 }]) {
    await clientA('PUT', `/api/my/${mine.log.id}`, { status: 'pending', ...draft });
    assert.equal((await trainerA('DELETE', `/api/workouts/${id}`)).status, 409);
    assert.equal((await trainerA('PUT', `/api/workouts/${id}`, plan([], { date }))).status, 409);
  }
  await clientA('PUT', `/api/my/${mine.log.id}`, { status: 'pending' });
  assert.equal((await trainerA('DELETE', `/api/workouts/${id}`)).status, 200);
  assert.equal((await clientA('GET', `/api/my${range}`)).body.workouts.length, 0);
});

test('a client keeps the diary when moving to another coach or being locked out', async () => {
  const person = await join(trainerA, { role: 'client' }, 'naplos');
  const date = '2027-04-01';
  const range = `?from=${date}&to=${date}`;
  await trainerA('POST', '/api/workouts', plan([person.id], { date }));
  const [mine] = (await person('GET', `/api/my${range}`)).body.workouts;
  await person('PUT', `/api/my/${mine.log.id}`, { status: 'done', clientNote: 'megmarad' });
  await admin('PATCH', `/api/users/${person.id}`, { trainerId: trainerB.id });
  assert.equal((await person('GET', `/api/my${range}`)).body.workouts[0].log.clientNote, 'megmarad');
  await admin('PATCH', `/api/users/${person.id}`, { active: false });
  await admin('PATCH', `/api/users/${person.id}`, { active: true });
  await person('POST', '/api/login', { username: 'naplos', password: PASSWORD });
  assert.equal((await person('GET', `/api/my${range}`)).body.workouts[0].log.clientNote, 'megmarad');
});

test('a comment is hidden from other clients and other coaches', async () => {
  const mate = await join(trainerA, { role: 'client' }, 'edzotars');
  const date = '2027-02-01';
  const range = `?from=${date}&to=${date}`;
  await trainerA('POST', '/api/workouts', plan([clientA.id, mate.id], { date }));
  const [mine] = (await clientA('GET', `/api/my${range}`)).body.workouts;
  await clientA('PUT', `/api/my/${mine.log.id}`, { status: 'done', clientNote: 'titkos-komment' });

  const sees = async (call, url) => JSON.stringify((await call('GET', url + range)).body).includes('titkos-komment');
  assert.equal(await sees(trainerA, '/api/workouts'), true);
  assert.equal(await sees(trainerB, '/api/workouts'), false);
  assert.equal(await sees(mate, '/api/my'), false);
  assert.equal((await mate('GET', `/api/workouts${range}`)).status, 403);
});

test('admin moves a client to another coach and can lock people out', async () => {
  const moving = await join(trainerA, { role: 'client' }, 'koltozo');
  assert.equal((await trainerA('PATCH', `/api/users/${moving.id}`, { trainerId: trainerB.id })).status, 403);
  assert.equal((await admin('PATCH', `/api/users/${moving.id}`, { trainerId: clientA.id })).status, 400);
  assert.equal((await admin('PATCH', `/api/users/${moving.id}`, { trainerId: trainerB.id })).status, 200);
  assert.ok((await trainerB('GET', '/api/people')).body.clients.some((client) => client.id === moving.id));
  await admin('PATCH', `/api/users/${moving.id}`, { active: false });
  assert.equal((await moving('GET', '/api/me')).status, 401);
  assert.equal((await session()('POST', '/api/login', { username: 'koltozo', password: PASSWORD })).status, 401);
});

test('password reset and change', async () => {
  const person = await join(trainerA, { role: 'client' }, 'feledekeny');
  assert.equal((await trainerB('POST', `/api/users/${person.id}/reset-password`)).status, 404);
  const { body } = await trainerA('POST', `/api/users/${person.id}/reset-password`);
  assert.equal((await person('GET', '/api/me')).status, 401);
  const again = session();
  assert.equal((await again('POST', '/api/login', { username: 'feledekeny', password: body.password })).status, 200);
  assert.equal((await again('POST', '/api/me/password', { current: 'rossz', next: 'uj-jelszo-99' })).status, 400);
  assert.equal((await again('POST', '/api/me/password', { current: body.password, next: 'uj-jelszo-99' })).status, 200);
  assert.equal((await session()('POST', '/api/login', { username: 'feledekeny', password: 'uj-jelszo-99' })).status, 200);
});

test('requests from another site and bad input are refused', async () => {
  assert.equal((await trainerA('POST', '/api/invites', {}, { origin: 'https://gonosz.example' })).status, 403);
  assert.equal((await trainerA('POST', '/api/workouts', plan([], { date: '2026-02-31' }))).status, 400);
  assert.equal((await trainerA('POST', '/api/workouts', plan([], { title: ' ' }))).status, 400);
  assert.equal((await trainerA('POST', '/api/workouts', plan([], { notes: '' }))).status, 400);
});

test('repeated wrong passwords lock the login', async () => {
  const attacker = session();
  for (let i = 0; i < 8; i++) {
    assert.equal((await attacker('POST', '/api/login', { username: 'edzo.b', password: 'x' })).status, 401);
  }
  assert.equal((await attacker('POST', '/api/login', { username: 'edzo.b', password: PASSWORD })).status, 429);
});
