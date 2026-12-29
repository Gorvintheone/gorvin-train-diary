import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createApp } from './app.js';
import { ensureAdmin, openDb } from './db.js';
import { pace } from './kinds.js';
import { eveningParts, lastEvening, lastWeek } from './notices.js';

const PASSWORD = 'teszt-jelszo-1';
const TERMS = { adult: true, notice: true, health: true };
// A Wednesday, 21:30 in Hungary
let clock = Date.parse('2026-12-02T20:30:00Z');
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
async function join(inviter, role, username, terms = TERMS) {
  const { code } = (await inviter('POST', '/invites', { role })).body;
  const call = session();
  const { body } = await call('POST', '/register', { code, name: username, username, password: PASSWORD, ...terms });
  return Object.assign(call, { id: body.user.id });
}
const plan = async (date, clientIds) => (await coach('POST', '/workouts', { date, title: 'Láb', notes: 'Guggolás', clientIds })).body.workout;
const logOf = async (client, date) => (await client('GET', `/my?from=${date}&to=${date}`)).body.workouts[0].log;
const finish = async (client, date, extra = {}) => client('PUT', `/my/${(await logOf(client, date)).id}`, { status: 'done', clientNote: '', ...extra });

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gorvin-'));
  db = await openDb({ url: `file:${dir}/test.db` });
  await ensureAdmin(db, { username: 'Boss', password: PASSWORD });
  server = createApp(db, { now: () => clock }).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://localhost:${server.address().port}`;
  admin = session();
  await admin('POST', '/login', { username: 'boss', password: PASSWORD });
  coach = await join(admin, 'trainer', 'edzo');
  rival = await join(admin, 'trainer', 'masik');
  anna = await join(coach, 'client', 'anna');
  bela = await join(coach, 'client', 'bela', { ...TERMS, health: false });
});
after(() => { server.close(); db.close(); fs.rmSync(dir, { recursive: true }); });

test('the evening starts at 21, the week ends on Sunday at 18, Hungarian time', () => {
  assert.equal(lastEvening(Date.parse('2026-12-02T19:59:00Z')), '2026-12-01');
  assert.equal(lastEvening(Date.parse('2026-12-02T20:00:00Z')), '2026-12-02');
  assert.equal(lastEvening(Date.parse('2026-07-01T19:00:00Z')), '2026-07-01'); // summer time
  assert.equal(lastWeek(Date.parse('2026-12-06T16:59:00Z')), '2026-11-23');
  assert.equal(lastWeek(Date.parse('2026-12-06T17:00:00Z')), '2026-11-30');
  assert.equal(lastWeek(Date.parse('2026-12-07T09:00:00Z')), '2026-11-30');
});

test('pace', () => {
  assert.equal(pace('run', 5, 27.5), '5:30 perc/km');
  assert.equal(pace('row', 2, 8), '2:00 perc/500 m');
  assert.equal(pace('bike', 30, 60), '30 km/h');
  assert.equal(pace('run', null, 30), '');
  assert.equal(pace('run', 1, 4.9999), '5:00 perc/km');
});

test('evening parts by group', () => {
  const clients = [{ id: 1, name: 'A', done: 1 }, { id: 2, name: 'B', done: 0 }, { id: 3, name: 'C', done: 1 }];
  const group = (mode, clientIds) => ({ name: 'G', mode, clientIds });
  assert.deepEqual(eveningParts({ clients, groups: [group('daily', [1, 2])], ungrouped: 'missed' }), [{ name: 'G', done: [{ id: 1, name: 'A' }], missed: [{ id: 2, name: 'B' }] }]);
  assert.deepEqual(eveningParts({ clients, groups: [group('off', [1, 2])], ungrouped: 'daily' }).map((part) => part.name), ['Csoport nélkül']);
});

test('the coach gets one summary a day, can set it by group and turn it off', async () => {
  await plan('2026-12-02', [anna.id, bela.id]);
  await finish(anna, '2026-12-02');
  await coach('POST', '/groups', { name: 'Este', clientIds: [bela.id] });
  let { body } = await coach('GET', '/notices');
  assert.equal(body.unseen, true);
  assert.deepEqual(body.days[0].parts.map((part) => [part.name, part.done.length, part.missed.length]), [['Este', 0, 1], ['Csoport nélkül', 1, 0]]);
  assert.equal((await rival('GET', '/notices')).body.days.length, 0);

  await coach('PUT', '/notices/seen', { latest: body.latest });
  assert.equal((await coach('GET', '/notices')).body.unseen, false);

  const group = body.settings.groups[0];
  assert.equal((await coach('PUT', '/notices/settings', { group: { id: group.id, mode: 'x' } })).status, 400);
  await rival('PUT', '/notices/settings', { group: { id: group.id, mode: 'off' } });
  assert.equal((await coach('GET', '/notices')).body.settings.groups[0].mode, 'daily');
  await coach('PUT', '/notices/settings', { group: { id: group.id, mode: 'off' }, ungrouped: 'missed' });
  assert.equal((await coach('GET', '/notices')).body.days.length, 0);
  await coach('PUT', '/notices/settings', { ungrouped: 'daily' });
  await coach('PUT', '/notices/settings', { enabled: false });
  body = (await coach('GET', '/notices')).body;
  assert.deepEqual([body.settings.enabled, body.days, body.unseen], [false, [], false]);
  assert.equal((await anna('PUT', '/notices/settings', { enabled: false })).status, 403);
  await coach('PUT', '/notices/settings', { enabled: true });
});

test('own workouts are checked, belong to one client, and only the coach of the time sees them', async () => {
  const run = { date: '2026-12-01', kind: 'run', km: '5,25', durationMin: 30, effort: 7, note: 'parton' };
  assert.equal((await anna('POST', '/my/own', { ...run, kind: 'toString' })).status, 400);
  assert.equal((await anna('POST', '/my/own', { ...run, km: -1 })).status, 400);
  assert.equal((await anna('POST', '/my/own', { ...run, effort: 11 })).status, 400);
  assert.equal((await anna('POST', '/my/own', { ...run, date: '2999-01-01' })).status, 400);
  assert.equal((await coach('POST', '/my/own', run)).status, 403);
  assert.equal((await bela('POST', '/my/own', run)).status, 403); // no consent to the effort
  assert.equal((await anna('POST', '/my/own', run)).status, 201);
  assert.equal((await anna('POST', '/my/own', { date: '2026-12-01', kind: 'strength', km: 9 })).status, 201);
  const { own } = (await anna('GET', '/my?from=2026-12-01&to=2026-12-01')).body;
  assert.deepEqual(own.map((row) => [row.kind, row.km, row.durationMin, row.effort]), [['run', 5.25, 30, 7], ['strength', null, null, null]]);
  assert.equal((await bela('PUT', `/my/own/${own[0].id}`, { ...run, effort: '' })).status, 404);
  assert.equal((await bela('DELETE', `/my/own/${own[0].id}`)).status, 404);

  const seen = async (viewer) => (await viewer('GET', `/clients/${anna.id}/history?today=2026-12-31&q=futas`)).body.workouts;
  assert.equal((await seen(coach))[0].note, 'parton');
  await admin('PATCH', `/users/${anna.id}`, { trainerId: rival.id });
  assert.equal((await seen(rival)).length, 0);
  assert.equal((await coach('GET', `/clients/${anna.id}/history?today=2026-12-31`)).status, 404);
  assert.equal((await anna('GET', '/my/history?today=2026-12-31')).body.total, 3);
  await admin('PATCH', `/users/${anna.id}`, { trainerId: coach.id });
});

test('week and month count both kinds of workout, each once', async () => {
  await finish(anna, '2026-12-02', { kind: 'run', km: 10, durationMin: 50, effort: 9 });
  await plan('2026-12-03', [anna.id]); // not done, so it doesn't count
  const { summary } = (await anna('GET', '/my/summary?from=2026-11-30&to=2026-12-06')).body;
  assert.deepEqual([summary.count, summary.days, summary.km, summary.minutes, summary.effort], [3, 2, 15.25, 80, 8]);
  assert.deepEqual(summary.kinds.map((row) => [row.kind, row.count]), [['run', 2], ['strength', 1]]);
  assert.equal((await anna('GET', '/my/summary?from=2026-12-01&to=2026-12-31')).body.summary.count, 3);
  assert.equal((await anna('GET', '/my/summary?from=2026-01-01&to=2026-12-31')).status, 400);
  assert.equal((await coach('GET', '/my/summary?from=2026-12-01&to=2026-12-31')).status, 403);
  assert.equal((await anna('GET', '/my/progress?today=2026-12-02')).body.done, 3);
});

test('a page from before the update does not wipe the new fields', async () => {
  await finish(anna, '2026-12-02', { clientNote: 'régi oldal' });
  const log = await logOf(anna, '2026-12-02');
  assert.deepEqual([log.kind, log.km, log.effort, log.clientNote], ['run', 10, 9, 'régi oldal']);
});

test('the client is told about the week once it is over', async () => {
  assert.equal((await anna('GET', '/notices')).body.unseen, false);
  clock = Date.parse('2026-12-06T17:30:00Z');
  const { body } = await anna('GET', '/notices');
  assert.deepEqual([body.week, body.unseen], ['2026-11-30', true]);
  assert.equal((await bela('GET', '/notices')).body.unseen, false);
  await anna('PUT', '/notices/seen', { latest: body.latest });
  assert.equal((await anna('GET', '/notices')).body.unseen, false);
});

test('effort needs the new consent, which is asked apart and leaves the old one alone', async () => {
  await db.run('UPDATE users SET effort_consent = NULL WHERE id = ?', [anna.id]); // as it was before the update
  const { user } = (await anna('GET', '/me')).body;
  assert.deepEqual([user.healthConsent, user.effortConsent, user.needsTerms], [true, false, false]);
  const own = { date: '2026-12-01', kind: 'other', effort: 3 };
  assert.equal((await anna('POST', '/my/own', own)).status, 403);
  assert.equal((await anna('POST', '/me/effort-consent', {})).status, 400);
  assert.equal((await bela('POST', '/me/effort-consent', { granted: true })).status, 403);
  assert.equal((await anna('POST', '/me/effort-consent', { granted: true })).status, 200);
  assert.equal((await anna('POST', '/my/own', own)).status, 201);
});

test('withdrawing, exporting and deleting reach the new data', async () => {
  const exported = (await anna('GET', '/me/export')).body;
  assert.deepEqual(exported.sajatEdzesek.map((row) => [row.tipus, row.nehezseg]).sort(), [['Egyéb', 3], ['Erősítés', null], ['Futás', 7]]);
  assert.equal(exported.naplo[0].nehezseg, 9);
  await anna('PUT', '/me/health-consent', { granted: false, deleteComments: true });
  const { own, workouts } = (await anna('GET', '/my?from=2026-12-01&to=2026-12-02')).body;
  assert.ok(own.every((row) => row.effort === null && row.note === '') && own.length === 3);
  assert.equal(workouts[0].log.effort, null);
  assert.equal(workouts[0].log.km, 10);
  assert.equal((await anna('DELETE', '/me', { password: PASSWORD })).status, 200);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM own_workouts')).n, 0);
});
