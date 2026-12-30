'use strict';
/** The Lab Final contract (/api/v1) and the storage layer used on Vercel. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../server/app');
const { createSyncedHandler } = require('../server/sync');

let app, base;
const token = {};

async function call(origin, method, url, who, body, headers = {}) {
  const res = await fetch(origin + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(who ? { Authorization: `Bearer ${who}` } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, headers: res.headers, body: await res.json().catch(() => null) };
}
const api = (...args) => call(base, ...args);
const login = async (origin, username) =>
  (await call(origin, 'POST', '/api/v1/auth/login', null, { username, password: 'pass1234' })).body;
const freeSlots = async (origin) =>
  (await call(origin, 'GET', '/api/v1/resources?limit=50')).body.data.filter((s) => s.available);

before(async () => {
  app = createApp({ dbFile: ':memory:', secret: 'test-secret', log: false });
  await new Promise((r) => app.server.listen(0, r));
  base = `http://127.0.0.1:${app.server.address().port}`;
  token.student = (await login(base, 'student1')).accessToken;
  token.staff = (await login(base, 'staff1')).accessToken;
});
after(() => new Promise((r) => app.shutdown(r)));

test('login returns accessToken and a user with a role; a bad password is 401', async () => {
  assert.equal((await login(base, 'student1')).user.role, 'student');
  assert.equal((await login(base, 'staff1')).user.role, 'staff');
  assert.equal((await api('POST', '/api/v1/auth/login', null, { username: 'student1', password: 'x' })).status, 401);
});

test('resources are public, paged and searchable; an unknown id is 404', async () => {
  const first = await api('GET', '/api/v1/resources?page=1&limit=5');
  assert.equal(first.status, 200);
  assert.equal(first.body.data.length, 5);
  assert.deepEqual(Object.keys(first.body.meta), ['page', 'limit', 'total', 'totalPages']);
  const second = await api('GET', '/api/v1/resources?page=2&limit=5');
  assert.notEqual(second.body.data[0].id, first.body.data[0].id);
  const found = await api('GET', '/api/v1/resources?q=counselling&limit=50');
  assert.ok(found.body.data.length > 0 && found.body.data.every((s) => s.service === 'Counselling Session'));
  assert.equal((await api('GET', '/api/v1/resources?q=%25')).body.meta.total, 0, '% is text, not a wildcard');
  assert.equal((await api('GET', '/api/v1/resources/999999')).status, 404);
});

test('bookings: 401, 403, 422, 201, then 409 for the same slot', async () => {
  const [slot] = await freeSlots(base);
  const body = { resourceId: slot.id, reason: 'Sore throat' };
  assert.equal((await api('POST', '/api/v1/bookings', null, body)).status, 401);
  assert.equal((await api('POST', '/api/v1/bookings', token.staff, body)).status, 403);
  const invalid = await api('POST', '/api/v1/bookings', token.student, { resourceId: slot.id, reason: ' ' });
  assert.equal(invalid.status, 422);
  assert.ok(invalid.body.error.details.reason);
  const created = await api('POST', '/api/v1/bookings', token.student, body);
  assert.equal(created.status, 201);
  assert.equal(created.body.resource.id, slot.id);
  const clash = await api('POST', '/api/v1/bookings', token.student, body);
  assert.equal(clash.status, 409);
  assert.equal(clash.body.error.message, 'Slot already taken');
  const mine = await api('GET', '/api/v1/bookings/mine', token.student);
  assert.ok(mine.body.data.some((b) => b.id === created.body.id));
});

test('status: staff only, and forward only', async () => {
  const [slot] = await freeSlots(base);
  const { body: b } = await api('POST', '/api/v1/bookings', token.student, { resourceId: slot.id, reason: 'Check-up' });
  const url = `/api/v1/bookings/${b.id}/status`;
  assert.equal((await api('PATCH', url, token.student, { status: 'confirmed' })).status, 403);
  assert.equal((await api('PATCH', url, token.staff, { status: 'confirmed' })).status, 200);
  assert.equal((await api('PATCH', url, token.staff, { status: 'pending' })).status, 409);
});

test('the correlation id is echoed, and an unsafe one is replaced', async () => {
  const ok = await api('GET', '/api/v1/resources', null, null, { 'x-correlation-id': 'exam-1' });
  assert.equal(ok.headers.get('x-correlation-id'), 'exam-1');
  const unsafe = await api('GET', '/api/v1/resources', null, null, { 'x-correlation-id': 'a b{"level":"fatal"}' });
  assert.match(unsafe.headers.get('x-correlation-id'), /^[0-9a-f-]{36}$/);
});

test('the clinic is always open for the next week', () => {
  const before = app.db.prepare('SELECT COUNT(*) AS c FROM clinic_slots').get().c;
  const { topUpSlots } = require('../server/db');
  assert.equal(topUpSlots(app.db), 0, 'nothing to add today');
  assert.equal(topUpSlots(app.db, Date.now() + 2 * 86_400_000), 12, 'two days later, two more days');
  assert.equal(app.db.prepare('SELECT COUNT(*) AS c FROM clinic_slots').get().c, before + 12);
});

test('two server copies share one database, and a race for a slot has one winner', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clinic-'));
  let stored = null;
  let version = 0;
  const store = {
    get: async (etag) => (!stored ? null : etag === stored.etag ? { notModified: true } : { ...stored }),
    put: async (bytes, etag) => {
      await new Promise((r) => setTimeout(r, 20));
      if ((stored?.etag ?? null) !== etag) return null;
      stored = { etag: `v${++version}`, bytes };
      return stored.etag;
    },
  };
  const copies = [];
  for (const name of ['a', 'b']) {
    const handler = createSyncedHandler({ file: path.join(dir, `${name}.db`), store, secret: 's', log: false, freshForMs: 0 });
    const server = http.createServer(handler);
    await new Promise((r) => server.listen(0, r));
    copies.push({ server, origin: `http://127.0.0.1:${server.address().port}` });
  }
  const [a, b] = copies.map((c) => c.origin);
  const student = (await login(a, 'student1')).accessToken;
  const slots = await freeSlots(a);

  const one = await call(a, 'POST', '/api/v1/bookings', student, { resourceId: slots[0].id, reason: 'First' });
  assert.equal(one.status, 201);
  const seen = await call(b, 'GET', '/api/v1/bookings/mine', student);
  assert.deepEqual(seen.body.data.map((x) => x.reason), ['First'], 'copy b sees what copy a saved');

  const race = await Promise.all([a, b].map((o) => call(o, 'POST', '/api/v1/bookings', student, { resourceId: slots[1].id, reason: 'Race' })));
  assert.deepEqual(race.map((r) => r.status).sort(), [201, 409]);

  copies.forEach((c) => { c.server.closeAllConnections(); c.server.close(); });
  fs.rmSync(dir, { recursive: true, force: true });
});
