'use strict';
/**
 * End-to-end API tests covering every rule in the brief.
 * Run: npm test   (uses an in-memory database, nothing is written to disk)
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createApp } = require('../server/app');

let app, base;
const tokens = {};

before(async () => {
  app = createApp({ dbFile: ':memory:', secret: 'test-secret', log: false });
  await new Promise((r) => app.server.listen(0, r));
  base = `http://127.0.0.1:${app.server.address().port}`;
  for (const [k, email, pw] of [
    ['admin', 'admin@cui.edu.pk', 'admin123'],
    ['staff', 'ayesha.staff@cui.edu.pk', 'staff123'],
    ['izza', 'izza@student.cui.edu.pk', 'student123'],
    ['ali', 'ali@student.cui.edu.pk', 'student123'],
  ]) {
    const r = await api('POST', '/api/auth/login', null, { email, password: pw });
    assert.equal(r.status, 200);
    tokens[k] = r.body.token;
  }
});

after(() => new Promise((r) => app.shutdown(r)));

async function api(method, path, who, body, headers = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(who ? { Authorization: `Bearer ${tokens[who]}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
}

function listen(who) {
  const events = [];
  const req = http.get(`${base}/api/events?token=${tokens[who]}`, (res) => {
    let buf = '';
    res.on('data', (c) => {
      buf += c;
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const ev = /event: (.+)/.exec(chunk)?.[1];
        const data = /data: (.+)/.exec(chunk)?.[1];
        if (ev) events.push({ event: ev, data: JSON.parse(data) });
      }
    });
  });
  return { events, close: () => req.destroy() };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function freeSlot() {
  const r = await api('GET', '/api/clinic-slots?available=true', 'izza');
  return r.body.data.at(-1);
}

test('auth: bad credentials → 401, missing token → 401', async () => {
  assert.equal((await api('POST', '/api/auth/login', null, { email: 'izza@student.cui.edu.pk', password: 'nope' })).status, 401);
  assert.equal((await api('GET', '/api/clinic-slots')).status, 401);
});

test('register always creates a student', async () => {
  const r = await api('POST', '/api/auth/register', null, { name: 'New', email: 'new@student.cui.edu.pk', password: 'secret1', regNo: 'FA23-BCS-150' });
  assert.equal(r.status, 201);
  assert.equal(r.body.user.role, 'student');
  assert.equal((await api('POST', '/api/auth/register', null, { name: 'New', email: 'new@student.cui.edu.pk', password: 'secret1' })).status, 409);
});

test('rule 6: slot list is cached (MISS → HIT → 304 with ETag)', async () => {
  app.cache.invalidate('slots:');
  const a = await api('GET', '/api/clinic-slots', 'izza');
  assert.equal(a.status, 200);
  assert.equal(a.headers.get('x-cache'), 'MISS');
  const b = await api('GET', '/api/clinic-slots', 'ali');
  assert.equal(b.headers.get('x-cache'), 'HIT');
  const c = await api('GET', '/api/clinic-slots', 'izza', null, { 'If-None-Match': b.headers.get('etag') });
  assert.equal(c.status, 304);
});

test('rule 1: staff CRUD on slots; students read-only', async () => {
  const body = { clinician: 'Dr. Test', service: 'Eye check', location: 'Room 9', startTime: new Date(Date.now() + 864e5 * 10).toISOString(), endTime: new Date(Date.now() + 864e5 * 10 + 18e5).toISOString() };
  assert.equal((await api('POST', '/api/clinic-slots', 'izza', body)).status, 403);
  const created = await api('POST', '/api/clinic-slots', 'staff', body);
  assert.equal(created.status, 201);
  assert.match(created.headers.get('location'), /\/api\/clinic-slots\/\d+/);
  // write invalidated the cache
  assert.equal((await api('GET', '/api/clinic-slots', 'izza')).headers.get('x-cache'), 'MISS');
  // overlapping slot for the same clinician → 409
  assert.equal((await api('POST', '/api/clinic-slots', 'staff', body)).status, 409);
  const id = created.body.id;
  assert.equal((await api('PATCH', `/api/clinic-slots/${id}`, 'izza', { location: 'X' })).status, 403);
  const upd = await api('PATCH', `/api/clinic-slots/${id}`, 'staff', { location: 'Room 10' });
  assert.equal(upd.body.location, 'Room 10');
  assert.equal((await api('DELETE', `/api/clinic-slots/${id}`, 'izza')).status, 403);
  assert.equal((await api('DELETE', `/api/clinic-slots/${id}`, 'staff')).status, 204);
  assert.equal((await api('GET', `/api/clinic-slots/${id}`, 'izza')).status, 404);
});

test('rules 2, 5: student books; second booking of same slot → 409 Slot already taken', async () => {
  const slot = await freeSlot();
  assert.equal((await api('POST', '/api/appointments', 'staff', { slotId: slot.id, reason: 'x' })).status, 403);
  const first = await api('POST', '/api/appointments', 'izza', { slotId: slot.id, reason: 'Fever' });
  assert.equal(first.status, 201);
  assert.equal(first.body.status, 'pending');
  const second = await api('POST', '/api/appointments', 'ali', { slotId: slot.id, reason: 'Cough' });
  assert.equal(second.status, 409);
  assert.equal(second.body.error.code, 'SLOT_TAKEN');
  assert.equal(second.body.error.message, 'Slot already taken');
  // cannot delete a slot that has an active appointment
  assert.equal((await api('DELETE', `/api/clinic-slots/${slot.id}`, 'staff')).status, 409);
});

test('rule 2: students see and touch only their own appointments', async () => {
  const mine = await api('GET', '/api/appointments', 'izza');
  assert.ok(mine.body.data.length > 0);
  assert.ok(mine.body.data.every((a) => a.student.name === 'Izza Eiman'));
  const alis = await api('GET', '/api/appointments', 'ali');
  const other = alis.body.data[0];
  assert.equal((await api('GET', `/api/appointments/${other.id}`, 'izza')).status, 403);
  assert.equal((await api('PATCH', `/api/appointments/${other.id}/status`, 'izza', { status: 'cancelled' })).status, 403);
});

test('rule 3: staff list all + nested /clinic-slots/:id/appointments', async () => {
  const all = await api('GET', '/api/appointments', 'staff');
  assert.ok(all.body.data.some((a) => a.student.name === 'Ali Raza') && all.body.data.some((a) => a.student.name === 'Izza Eiman'));
  const slotId = all.body.data[0].slot.id;
  const nested = await api('GET', `/api/clinic-slots/${slotId}/appointments`, 'staff');
  assert.equal(nested.status, 200);
  assert.ok(nested.body.data.every((a) => a.slot.id === slotId));
  assert.equal((await api('GET', `/api/clinic-slots/${slotId}/appointments`, 'izza')).status, 403);
});

test('rule 4: forward-only state machine', async () => {
  const slot = await freeSlot();
  const a = (await api('POST', '/api/appointments', 'ali', { slotId: slot.id, reason: 'Check-up' })).body;
  const set = (who, status) => api('PATCH', `/api/appointments/${a.id}/status`, who, { status });
  assert.equal((await set('ali', 'confirmed')).status, 403); // student can't confirm
  assert.equal((await set('staff', 'completed')).status, 409); // pending → completed skips a step
  assert.equal((await set('staff', 'confirmed')).status, 200);
  assert.equal((await set('staff', 'pending')).status, 409); // backwards
  assert.equal((await set('staff', 'completed')).status, 200);
  assert.equal((await set('staff', 'cancelled')).status, 409); // terminal
  const hist = await api('GET', `/api/appointments/${a.id}`, 'ali');
  assert.deepEqual(hist.body.history.map((h) => h.to_status), ['pending', 'confirmed', 'completed']);
});

test('cancel releases the slot so someone else can book it', async () => {
  const slot = await freeSlot();
  const a = (await api('POST', '/api/appointments', 'izza', { slotId: slot.id, reason: 'Allergy' })).body;
  assert.equal((await api('PATCH', `/api/appointments/${a.id}/status`, 'izza', { status: 'cancelled' })).status, 200);
  assert.equal((await api('POST', '/api/appointments', 'ali', { slotId: slot.id, reason: 'Allergy too' })).status, 201);
});

test('rule 7: live events — availability to everyone, appointment updates only to owner', async () => {
  const izza = listen('izza');
  const ali = listen('ali');
  const staff = listen('staff');
  await wait(150);
  const slot = await freeSlot();
  const appt = (await api('POST', '/api/appointments', 'izza', { slotId: slot.id, reason: 'Live test' })).body;
  await api('PATCH', `/api/appointments/${appt.id}/status`, 'staff', { status: 'confirmed' });
  await wait(200);
  for (const c of [izza, ali, staff]) assert.ok(c.events.some((e) => e.event === 'slot:taken' && e.data.slotId === slot.id), 'everyone sees slot:taken');
  assert.ok(izza.events.some((e) => e.event === 'appointment:updated' && e.data.appointment.id === appt.id));
  assert.ok(staff.events.some((e) => e.event === 'appointment:updated' && e.data.appointment.id === appt.id));
  assert.ok(!ali.events.some((e) => e.event.startsWith('appointment:')), 'Ali must not receive Izza’s appointment events');
  [izza, ali, staff].forEach((c) => c.close());
});

test('admin-only user management', async () => {
  assert.equal((await api('GET', '/api/users', 'staff')).status, 403);
  const users = await api('GET', '/api/users', 'admin');
  assert.equal(users.status, 200);
  const ali = users.body.data.find((u) => u.email === 'ali@student.cui.edu.pk');
  assert.equal((await api('PATCH', `/api/users/${ali.id}`, 'admin', { role: 'student' })).status, 200);
});
