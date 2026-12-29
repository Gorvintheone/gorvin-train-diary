import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createApp } from './app.js';
import { ensureAdmin, openDb } from './db.js';
import { coachParts, createPostman, localTime } from './mail.js';
import { createMailer } from './mailer.js';

const TERMS = { adult: true, notice: true, health: true };
const PASSWORD = 'teszt-jelszo-1';
const DAY = 86_400_000;
const TODAY = localTime(Date.now()).date;
const at = (days, hour) => Date.parse(`${TODAY}T00:00:00Z`) + days * DAY + (hour - 1) * 3_600_000; // Hungary is UTC+1 or +2
const date = (days) => new Date(Date.parse(TODAY) + days * DAY).toISOString().slice(0, 10);
const EVENING = 21.5;
const sent = [];
let broken = false;
let base, db, dir, postman, server;
let admin, coach, anna, bela, cili;

function session() {
  let cookie = '';
  return async (method, url, body) => {
    const response = await fetch(`${base}/api${url}`, { method, redirect: 'manual', headers: { 'Content-Type': 'application/json', cookie }, body: body && JSON.stringify(body) });
    const set = response.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: response.status, body: await response.json().catch(() => null), location: response.headers.get('location') };
  };
}
async function join(inviter, role, username) {
  const { code } = (await inviter('POST', '/invites', { role })).body;
  const call = session();
  const { body } = await call('POST', '/register', { code, name: username, username, password: PASSWORD, ...TERMS });
  return Object.assign(call, { id: body.user.id });
}
const mails = () => sent.splice(0);
const plan = (days, clientIds) => coach('POST', '/workouts', { date: date(days), title: 'Titkos vállrehab', notes: 'x', clientIds }).then((r) => r.body.workout);
async function signUp(user, email) {
  assert.equal((await user('POST', '/me/mail', { email })).status, 201);
  const [mail] = mails();
  assert.equal(mail.to, email);
  const token = mail.text.match(/#\/email\/([\w-]+)/)[1];
  assert.equal((await session()('POST', '/mail/confirm', { token })).status, 200);
}
const finish = async (user, days) => {
  const { workouts } = (await user('GET', `/my?from=${date(days)}&to=${date(days)}`)).body;
  for (const { log } of workouts) await user('PUT', `/my/${log.id}`, { status: 'done', clientNote: 'fáj a térdem' });
  return workouts[0];
};

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gorvin-'));
  db = await openDb({ url: `file:${dir}/test.db` });
  await ensureAdmin(db, { username: 'Boss', password: PASSWORD });
  postman = createPostman(db, async (mail) => { if (broken) throw new Error('elromlott'); sent.push(mail); });
  server = createApp(db, { postman }).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://localhost:${server.address().port}`;
  admin = session();
  await admin('POST', '/login', { username: 'boss', password: PASSWORD });
  coach = await join(admin, 'trainer', 'edzo');
  anna = await join(coach, 'client', 'anna');
  bela = await join(coach, 'client', 'bela');
  cili = await join(coach, 'client', 'cili');
});
after(() => { server.close(); db.close(); fs.rmSync(dir, { recursive: true }); });

test('the evening is counted in Hungary, in winter and in summer', () => {
  assert.deepEqual(localTime(Date.parse('2026-12-29T20:00:00Z')), { date: '2026-12-29', hour: 21 });
  assert.deepEqual(localTime(Date.parse('2026-07-01T22:30:00Z')), { date: '2026-07-02', hour: 0 });
});

test('coachParts follows the choice of each group', () => {
  const clients = [{ id: 1, name: 'a', done: true }, { id: 2, name: 'b', done: false }, { id: 3, name: 'c', done: true }];
  const parts = (modes, ungrouped = 'missed') => coachParts({ clients, ungrouped, groups: modes.map(([mail, ...clientIds], i) => ({ name: `g${i}`, mail, clientIds })) }).map((p) => p.name);
  assert.deepEqual(parts([]), ['Klienseid']);
  assert.deepEqual(parts([], 'off'), []);
  assert.deepEqual(parts([['missed', 1, 2], ['missed', 3]]), ['g0']);
  assert.deepEqual(parts([['daily', 1], ['off', 2], ['missed', 9]]), ['g0']);
  assert.deepEqual(parts([['off', 1, 2]], 'daily'), ['Csoport nélkül']);
});

test('without keys the app offers no e-mail', async () => {
  assert.equal(createMailer({}), null);
  assert.equal(createPostman(db, null).on, false);
  assert.equal((await anna('GET', '/me')).body.user.mailAvailable, true);
});

test('Scaleway gets the letter with our headers, and its errors come through', async () => {
  let call;
  const answer = (status, body) => async (url, options) => { call = { url, ...options }; return new Response(JSON.stringify(body), { status }); };
  const keys = { SCW_SECRET_KEY: 'k', SCW_PROJECT_ID: 'p' };
  await createMailer(keys, answer(200, { emails: [{ status: 'new' }] }))({ to: 'a@b.hu', subject: 'x', text: 't', html: 'h', headers: { 'List-Unsubscribe': '<u>' } });
  const body = JSON.parse(call.body);
  assert.deepEqual([body.project_id, body.to, body.from.email, body.additional_headers], ['p', [{ email: 'a@b.hu' }], 'ertesites@gorvinws.com', [{ key: 'List-Unsubscribe', value: '<u>' }]]);
  assert.equal(call.headers['X-Auth-Token'], 'k');
  await assert.rejects(createMailer(keys, answer(403, { message: 'rossz kulcs' }))({ to: 'a@b.hu' }), /rossz kulcs/);
});

test('nothing goes to an address before it is confirmed, and it is forgotten after two days', async () => {
  for (const email of ['', 'valami', 'a@b', 'a@b.hu, c@d.hu', '<a@b.hu>']) assert.equal((await anna('POST', '/me/mail', { email })).status, 400);
  await anna('POST', '/me/mail', { email: 'anna@pelda.hu' });
  assert.equal(mails().length, 1);
  assert.equal((await anna('GET', '/me/mail')).body.confirmed, false);
  await plan(3, [anna.id]);
  await postman.round(at(0, EVENING));
  assert.equal(mails().length, 0);
  await postman.round(Date.now() + 2 * DAY + 60_000);
  assert.equal((await anna('GET', '/me/mail')).body.email, '');
  assert.equal((await session()('POST', '/mail/confirm', { token: 'x' })).status, 404);
  assert.equal((await session()('POST', '/mail/confirm', {})).status, 404);
});

test('a client gets one letter in the evening, without titles or texts', async () => {
  await signUp(anna, 'anna@pelda.hu');
  await plan(1, [anna.id]);
  await plan(2, [anna.id]);
  await plan(0, [anna.id]);
  const workout = await finish(anna, 0);
  await coach('PUT', `/workouts/${workout.id}/reply/${workout.log.id}`, { reply: 'pihentesd a térded' });
  await postman.round(at(0, 20.5));
  assert.equal(mails().length, 0);
  await postman.round(at(0, EVENING));
  const [mail, ...rest] = mails();
  assert.equal(rest.length, 0);
  assert.equal(mail.subject, 'Új edzésed és üzeneted van');
  assert.match(mail.text, /edzo válaszolt a kommentedre/);
  assert.equal(mail.text.match(/^- /gm).length, 2);
  for (const secret of ['térd', 'váll', 'anna']) assert.ok(!(mail.text + mail.html + mail.subject).toLowerCase().includes(secret), secret);
  await plan(4, [anna.id]);
  await postman.round(at(0, 22.5));
  assert.equal(mails().length, 0);
  await postman.round(at(1, EVENING));
  assert.equal(mails().length, 1);
  await postman.round(at(2, EVENING));
  assert.equal(mails().length, 0);
});

test('a coach gets one summary by groups, and can turn off one or all', async () => {
  await signUp(coach, 'edzo@pelda.hu');
  await plan(0, [bela.id, cili.id]);
  await finish(bela, 0);
  const { groups } = (await coach('POST', '/groups', { name: 'Reggeli <b>', clientIds: [anna.id, bela.id] })).body;
  await postman.round(at(0, EVENING));
  const [mail, ...rest] = mails();
  assert.equal(rest.length, 0);
  assert.equal(mail.subject, 'Esti összefoglaló');
  assert.match(mail.text, /Csoport nélkül: 0\/1 kész\n\n- Nincs késznek jelölve: cili/);
  assert.ok(!mail.text.includes('Reggeli') && !mail.text.includes('váll'));

  const again = async () => { await db.run(`UPDATE mail SET last_day = ''`); await postman.round(at(0, EVENING)); return mails().filter((m) => m.to === 'edzo@pelda.hu'); };
  await coach('PUT', '/me/mail', { group: { id: groups[0].id, mail: 'daily' } });
  const [daily] = await again();
  assert.match(daily.text, /Reggeli <b>: 2\/2 kész\n\n- Kész: anna, bela/);
  assert.ok(daily.html.includes('Reggeli &#60;b&#62;'));
  await coach('PUT', '/me/mail', { group: { id: groups[0].id, mail: 'missed' }, ungrouped: 'off' });
  assert.equal((await again()).length, 0);
  await coach('PUT', '/me/mail', { ungrouped: 'daily', enabled: false });
  assert.equal((await again()).length, 0);
  await coach('PUT', '/me/mail', { enabled: true });
  assert.equal((await again()).length, 1);
  assert.equal((await coach('PUT', '/me/mail', { ungrouped: 'hetente' })).status, 400);
  await anna('PUT', '/me/mail', { group: { id: groups[0].id, mail: 'off' } });
  assert.equal((await coach('GET', '/me/mail')).body.groups[0].mail, 'missed');
});

test('a client who has left or was locked out is not in the summary', async () => {
  const again = async () => { await db.run(`UPDATE mail SET last_day = ''`); await postman.round(at(0, EVENING)); return mails().find((m) => m.to === 'edzo@pelda.hu')?.text ?? ''; };
  assert.ok((await again()).includes('cili'));
  await admin('PATCH', `/users/${cili.id}`, { trainerId: 1 });
  assert.ok(!(await again()).includes('cili'));
  await admin('PATCH', `/users/${cili.id}`, { trainerId: coach.id, active: false });
  assert.ok(!(await again()).includes('cili'));
});

test('a failed letter is tried again, but not for ever', async () => {
  await db.run(`UPDATE mail SET last_day = ''`);
  await coach('PUT', '/me/mail', { ungrouped: 'daily', group: { id: 1, mail: 'daily' } });
  broken = true;
  await postman.round(at(0, EVENING));
  broken = false;
  await postman.round(at(0, EVENING));
  assert.equal(mails().filter((m) => m.to === 'edzo@pelda.hu').length, 1);
  await db.run(`UPDATE mail SET last_day = ''`);
  broken = true;
  for (let i = 0; i < 3; i++) await postman.round(at(0, EVENING));
  broken = false;
  await postman.round(at(0, EVENING));
  assert.equal(mails().filter((m) => m.to === 'edzo@pelda.hu').length, 0);
});

test('one click unsubscribes and removes the address, from the letter or the mail program', async () => {
  const { unsubscribe } = await db.get('SELECT unsubscribe FROM mail WHERE user_id = ?', [anna.id]);
  assert.equal((await anna('GET', '/me/export')).body.fiok.email, 'anna@pelda.hu');
  assert.equal((await session()('GET', `/mail/unsubscribe/${unsubscribe}`)).location, `/#/leiratkozas/${unsubscribe}`);
  assert.equal((await anna('GET', '/me/mail')).body.confirmed, true);
  const response = await fetch(`${base}/api/mail/unsubscribe/${unsubscribe}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' });
  assert.equal(response.status, 200);
  assert.equal((await anna('GET', '/me/mail')).body.email, '');
});

test('too many confirmation letters are refused, and deleting the account removes the address', async () => {
  let status;
  for (let i = 0; i < 6; i++) ({ status } = await bela('POST', '/me/mail', { email: `b${i}@pelda.hu` }));
  assert.equal(status, 429);
  mails();
  await bela('DELETE', '/me', { password: PASSWORD });
  assert.equal(await db.get('SELECT 1 FROM mail WHERE user_id = ?', [bela.id]), undefined);
});

test('it stops at the free monthly limit', async () => {
  await db.run('UPDATE mail_count SET sent = 290');
  assert.equal((await cili('GET', '/me/mail')).status, 401);
  assert.equal((await admin('POST', '/me/mail', { email: 'boss@pelda.hu' })).status, 502);
  assert.equal(mails().length, 0);
});
