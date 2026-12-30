'use strict';
/**
 * HTTP application: REST API + Server-Sent Events (no frontend).
 * Only Node core modules here. (api/index.js, the Vercel entry, also uses @vercel/blob.)
 */
const http = require('node:http');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');

const { openDb, tx, topUpSlots } = require('./db');
const { hashPassword, verifyPassword, signToken, verifyToken, TOKEN_TTL_SECONDS } = require('./auth');
const { TTLCache } = require('./cache');
const { EventHub } = require('./events');
const { registerV1 } = require('./v1');

/* ------------------------------------------------------------------ helpers */

class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
const bad = (msg, details) => new HttpError(400, 'VALIDATION_ERROR', msg, details);

function send(res, status, body, headers = {}) {
  if (status === 204 || status === 304) {
    res.writeHead(status, headers);
    return res.end();
  }
  const payload = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
  res.end(payload);
}

function readJson(req, limit = 100_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return reject(bad('Body must be a JSON object'));
        }
        resolve(parsed);
      } catch {
        reject(bad('Malformed JSON body'));
      }
    });
    req.on('error', reject);
  });
}

const isIso = (s) => typeof s === 'string' && !Number.isNaN(Date.parse(s));
const str = (v, max = 200) => typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/* ------------------------------------------------------------- domain rules */

/** Rule 4 — appointments only move forward. */
const TRANSITIONS = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

const SLOT_SELECT = `
  SELECT s.*, a.id AS active_appt_id, a.status AS active_status
  FROM clinic_slots s
  LEFT JOIN appointments a ON a.slot_id = s.id AND a.status <> 'cancelled'`;

function slotDto(r) {
  const taken = r.active_appt_id != null;
  const past = new Date(r.start_time) <= new Date();
  return {
    id: r.id,
    clinician: r.clinician,
    service: r.service,
    location: r.location,
    startTime: r.start_time,
    endTime: r.end_time,
    notes: r.notes,
    status: taken ? 'taken' : past ? 'closed' : 'available',
    available: !taken && !past,
    bookingStatus: r.active_status ?? null,
    updatedAt: r.updated_at,
  };
}

const APPT_SELECT = `
  SELECT a.*, s.clinician, s.service, s.location, s.start_time, s.end_time,
         u.name AS student_name, u.reg_no AS student_reg, u.email AS student_email
  FROM appointments a
  JOIN clinic_slots s ON s.id = a.slot_id
  JOIN users u ON u.id = a.student_id`;

function apptDto(r) {
  return {
    id: r.id,
    status: r.status,
    reason: r.reason,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    allowedNext: TRANSITIONS[r.status],
    slot: {
      id: r.slot_id,
      clinician: r.clinician,
      service: r.service,
      location: r.location,
      startTime: r.start_time,
      endTime: r.end_time,
    },
    student: { id: r.student_id, name: r.student_name, regNo: r.student_reg, email: r.student_email },
  };
}

const userDto = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, regNo: u.reg_no, createdAt: u.created_at });

/* -------------------------------------------------------------- the app */

function createApp({ dbFile = path.join(__dirname, '..', 'data', 'clinic.db'), secret, log = true, cacheTtlMs = 60_000 } = {}) {
  const db = openDb(dbFile);
  const cache = new TTLCache({ ttlMs: cacheTtlMs });
  const hub = new EventHub();
  const JWT_SECRET = secret || process.env.JWT_SECRET || loadOrCreateSecret(dbFile);

  const q = {
    userByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
    userByUsername: db.prepare('SELECT * FROM users WHERE username = ?'),
    userById: db.prepare('SELECT * FROM users WHERE id = ?'),
    insertUser: db.prepare('INSERT INTO users (name, email, password_hash, role, reg_no) VALUES (?, ?, ?, ?, ?)'),
    slotById: db.prepare(`${SLOT_SELECT} WHERE s.id = ?`),
    rawSlot: db.prepare('SELECT * FROM clinic_slots WHERE id = ?'),
    apptById: db.prepare(`${APPT_SELECT} WHERE a.id = ?`),
    activeApptForSlot: db.prepare(`SELECT * FROM appointments WHERE slot_id = ? AND status <> 'cancelled'`),
    insertAppt: db.prepare('INSERT INTO appointments (slot_id, student_id, reason) VALUES (?, ?, ?)'),
    insertEvent: db.prepare('INSERT INTO appointment_events (appointment_id, from_status, to_status, changed_by) VALUES (?, ?, ?, ?)'),
    history: db.prepare(`SELECT e.from_status, e.to_status, e.at, u.name AS by_name, u.role AS by_role
                         FROM appointment_events e JOIN users u ON u.id = e.changed_by
                         WHERE e.appointment_id = ? ORDER BY e.id`),
    overlap: db.prepare(`SELECT id FROM clinic_slots
                         WHERE clinician = ? COLLATE NOCASE AND id <> ? AND start_time < ? AND end_time > ?`),
  };

  /* --------------------------------------------------------- auth middleware */

  function authenticate(req, url) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : url.searchParams.get('token'); // SSE can't set headers
    const payload = verifyToken(token, JWT_SECRET);
    if (!payload) throw new HttpError(401, 'UNAUTHENTICATED', 'Missing or invalid token — please sign in');
    const user = q.userById.get(payload.sub);
    if (!user) throw new HttpError(401, 'UNAUTHENTICATED', 'User no longer exists');
    return user;
  }

  /** RBAC guard — the single place role checks are enforced. */
  function requireRole(user, ...roles) {
    if (!roles.includes(user.role)) {
      throw new HttpError(403, 'FORBIDDEN', `This action requires role: ${roles.join(' or ')} (you are ${user.role})`);
    }
  }

  function invalidateSlots(reason) {
    const n = cache.invalidate('slots:');
    if (log && n) console.log(JSON.stringify({ level: 'info', time: new Date().toISOString(), service: 'clinic-api', msg: 'cache invalidated', entries: n, reason }));
  }

  /** Cached read helper: read-through + ETag/304. */
  function cachedJson(req, res, key, loader) {
    let entry = cache.get(key);
    let state = 'HIT';
    if (!entry) {
      entry = cache.set(key, loader());
      state = 'MISS';
    }
    const headers = { ETag: entry.etag, 'Cache-Control': 'no-cache', 'X-Cache': state };
    if (req.headers['if-none-match'] === entry.etag) return send(res, 304, null, headers);
    return send(res, 200, entry.body, headers);
  }

  /* ------------------------------------------------------------------ routes */

  const routes = [];
  const route = (method, pattern, handler, { auth = true } = {}) => {
    const keys = [];
    const re = new RegExp(
      '^' + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '(\\d+)')) + '/?$'
    );
    routes.push({ method, pattern, re, keys, handler, auth });
  };

  // ---- health & meta
  route('GET', '/api/health', (ctx) => send(ctx.res, 200, { ok: true, uptime: process.uptime(), liveClients: hub.size }), { auth: false });

  // ---- auth
  route('POST', '/api/auth/login', async ({ req, res }) => {
    const { email, password } = await readJson(req);
    if (!str(email) || !str(password)) throw bad('email and password are required');
    const user = q.userByEmail.get(email.trim());
    if (!user || !verifyPassword(password, user.password_hash)) {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
    }
    const token = signToken({ sub: user.id, role: user.role }, JWT_SECRET);
    send(res, 200, { token, expiresIn: TOKEN_TTL_SECONDS, user: userDto(user) });
  }, { auth: false });

  route('POST', '/api/auth/register', async ({ req, res }) => {
    const { name, email, password, regNo } = await readJson(req);
    const errors = {};
    if (!str(name, 80)) errors.name = 'Required (max 80 chars)';
    if (!str(email, 120) || !EMAIL_RE.test(email)) errors.email = 'A valid email is required';
    if (typeof password !== 'string' || password.length < 6) errors.password = 'At least 6 characters';
    if (regNo != null && regNo !== '' && !/^[A-Z]{2}\d{2}-[A-Z]{3}-\d{3}$/i.test(regNo)) errors.regNo = 'Format: FA23-BCS-147';
    if (Object.keys(errors).length) throw bad('Please fix the highlighted fields', errors);
    if (q.userByEmail.get(email.trim())) throw new HttpError(409, 'EMAIL_TAKEN', 'An account with this email already exists');
    // Self-registration always creates a STUDENT. Only an admin can promote roles.
    const id = Number(q.insertUser.run(name.trim(), email.trim(), hashPassword(password), 'student', regNo ? regNo.toUpperCase() : null).lastInsertRowid);
    const user = q.userById.get(id);
    const token = signToken({ sub: user.id, role: user.role }, JWT_SECRET);
    send(res, 201, { token, expiresIn: TOKEN_TTL_SECONDS, user: userDto(user) }, { Location: `/api/users/${id}` });
  }, { auth: false });

  route('GET', '/api/auth/me', ({ res, user }) => send(res, 200, { user: userDto(user) }));

  // ---- Clinic slots (resource A) — everyone reads (cached), staff/admin CRUD
  route('GET', '/api/clinic-slots', ({ req, res, url }) => {
    const p = url.searchParams;
    const key = `slots:${url.pathname}?${[...p.entries()].sort().map(([k, v]) => `${k}=${v}`).join('&')}`;
    cachedJson(req, res, key, () => {
      const where = [];
      const args = [];
      if (p.get('from')) { if (!isIso(p.get('from'))) throw bad('from must be ISO date-time'); where.push('s.end_time >= ?'); args.push(new Date(p.get('from')).toISOString()); }
      if (p.get('to')) { if (!isIso(p.get('to'))) throw bad('to must be ISO date-time'); where.push('s.start_time < ?'); args.push(new Date(p.get('to')).toISOString()); }
      if (p.get('clinician')) { where.push('s.clinician LIKE ?'); args.push(`%${p.get('clinician')}%`); }
      if (p.get('service')) { where.push('s.service LIKE ?'); args.push(`%${p.get('service')}%`); }
      const rows = db.prepare(`${SLOT_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY s.start_time, s.clinician`).all(...args);
      let data = rows.map(slotDto);
      if (p.get('available') === 'true') data = data.filter((s) => s.available);
      return { data, count: data.length, generatedAt: new Date().toISOString() };
    });
  });

  route('GET', '/api/clinic-slots/:id', ({ req, res, params, url }) => {
    cachedJson(req, res, `slots:${url.pathname}`, () => {
      const row = q.slotById.get(params.id);
      if (!row) throw new HttpError(404, 'NOT_FOUND', 'Clinic slot not found');
      return slotDto(row);
    });
  });

  function validateSlot(body, partial) {
    const errors = {};
    const fields = ['clinician', 'service', 'location', 'startTime', 'endTime'];
    for (const f of fields) {
      if (!partial || f in body) {
        if (f.endsWith('Time') ? !isIso(body[f]) : !str(body[f], 120)) errors[f] = f.endsWith('Time') ? 'Valid date-time required' : 'Required (max 120 chars)';
      }
    }
    if ('notes' in body && body.notes != null && (typeof body.notes !== 'string' || body.notes.length > 300)) errors.notes = 'Max 300 chars';
    if (Object.keys(errors).length) throw bad('Please fix the highlighted fields', errors);
  }

  function assertNoClinicianOverlap(clinician, startIso, endIso, exceptId = 0) {
    const clash = q.overlap.get(clinician, exceptId, endIso, startIso);
    if (clash) {
      throw new HttpError(409, 'SLOT_OVERLAP', `${clinician} already has slot #${clash.id} overlapping this time`, { conflictingSlotId: clash.id });
    }
  }

  route('POST', '/api/clinic-slots', async ({ req, res, user }) => {
    requireRole(user, 'staff', 'admin');
    const body = await readJson(req);
    validateSlot(body, false);
    const start = new Date(body.startTime).toISOString();
    const end = new Date(body.endTime).toISOString();
    if (end <= start) throw bad('endTime must be after startTime', { endTime: 'Must be after start' });
    assertNoClinicianOverlap(body.clinician.trim(), start, end);
    const id = Number(db.prepare(
      'INSERT INTO clinic_slots (clinician, service, location, start_time, end_time, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(body.clinician.trim(), body.service.trim(), body.location.trim(), start, end, body.notes?.trim() || null, user.id).lastInsertRowid);
    const slot = slotDto(q.slotById.get(id));
    invalidateSlots('slot created');
    hub.broadcast('slot:created', { slot });
    send(res, 201, slot, { Location: `/api/clinic-slots/${id}` });
  });

  route('PATCH', '/api/clinic-slots/:id', async ({ req, res, user, params }) => {
    requireRole(user, 'staff', 'admin');
    const existing = q.rawSlot.get(params.id);
    if (!existing) throw new HttpError(404, 'NOT_FOUND', 'Clinic slot not found');
    const body = await readJson(req);
    validateSlot(body, true);
    const next = {
      clinician: body.clinician?.trim() ?? existing.clinician,
      service: body.service?.trim() ?? existing.service,
      location: body.location?.trim() ?? existing.location,
      start_time: body.startTime ? new Date(body.startTime).toISOString() : existing.start_time,
      end_time: body.endTime ? new Date(body.endTime).toISOString() : existing.end_time,
      notes: 'notes' in body ? body.notes?.trim() || null : existing.notes,
    };
    if (next.end_time <= next.start_time) throw bad('endTime must be after startTime', { endTime: 'Must be after start' });
    assertNoClinicianOverlap(next.clinician, next.start_time, next.end_time, existing.id);
    db.prepare(`UPDATE clinic_slots SET clinician=?, service=?, location=?, start_time=?, end_time=?, notes=?,
                updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`)
      .run(next.clinician, next.service, next.location, next.start_time, next.end_time, next.notes, existing.id);
    const slot = slotDto(q.slotById.get(existing.id));
    invalidateSlots('slot updated');
    hub.broadcast('slot:updated', { slot });
    // If someone holds this slot, tell them (privately) that it changed.
    const active = q.activeApptForSlot.get(existing.id);
    if (active) hub.toUser(active.student_id, 'appointment:updated', { appointment: apptDto(q.apptById.get(active.id)), change: 'slot-details' });
    send(res, 200, slot);
  });

  route('DELETE', '/api/clinic-slots/:id', ({ res, user, params }) => {
    requireRole(user, 'staff', 'admin');
    const existing = q.rawSlot.get(params.id);
    if (!existing) throw new HttpError(404, 'NOT_FOUND', 'Clinic slot not found');
    const active = q.activeApptForSlot.get(existing.id);
    if (active) {
      throw new HttpError(409, 'SLOT_HAS_ACTIVE_APPOINTMENT',
        `Slot has an active appointment (#${active.id}, ${active.status}). Cancel it before deleting the slot.`,
        { appointmentId: active.id });
    }
    db.prepare('DELETE FROM clinic_slots WHERE id = ?').run(existing.id);
    invalidateSlots('slot deleted');
    hub.broadcast('slot:deleted', { slotId: existing.id });
    send(res, 204);
  });

  // Rule 3 — nested URI: appointments of ONE clinic slot (staff/admin)
  route('GET', '/api/clinic-slots/:id/appointments', ({ res, user, params }) => {
    requireRole(user, 'staff', 'admin');
    if (!q.rawSlot.get(params.id)) throw new HttpError(404, 'NOT_FOUND', 'Clinic slot not found');
    const rows = db.prepare(`${APPT_SELECT} WHERE a.slot_id = ? ORDER BY a.created_at DESC`).all(params.id);
    send(res, 200, { data: rows.map(apptDto), count: rows.length });
  });

  // ---- Appointments (resource B)
  /** The booking rule, shared by /api/appointments and /api/v1/bookings. */
  function createAppointment(user, slotId, reason) {
    const slot = q.rawSlot.get(slotId);
    if (!slot) throw new HttpError(404, 'NOT_FOUND', 'Clinic slot not found');
    if (new Date(slot.start_time) <= new Date()) {
      throw new HttpError(422, 'SLOT_CLOSED', 'This slot has already started and can no longer be booked');
    }

    let apptId;
    try {
      apptId = tx(db, () => {
        // Rule 5 / variant 3 — slot already taken → 409
        const active = q.activeApptForSlot.get(slotId);
        if (active) throw new HttpError(409, 'SLOT_TAKEN', 'Slot already taken', { slotId });
        const id = Number(q.insertAppt.run(slotId, user.id, reason.trim()).lastInsertRowid);
        q.insertEvent.run(id, null, 'pending', user.id);
        return id;
      });
    } catch (err) {
      // Defence in depth: the partial unique index catches any race that slipped through.
      if (/UNIQUE constraint failed/i.test(String(err.message))) throw new HttpError(409, 'SLOT_TAKEN', 'Slot already taken', { slotId });
      throw err;
    }

    const row = q.apptById.get(apptId);
    invalidateSlots('appointment created');
    hub.broadcast('slot:taken', { slotId, available: false });                         // everyone
    hub.toUser(user.id, 'appointment:created', { appointment: apptDto(row) });          // owner + staff
    return row;
  }

  route('POST', '/api/appointments', async ({ req, res, user }) => {
    requireRole(user, 'student'); // Rule 2 — a student creates B
    const { slotId, reason } = await readJson(req);
    const errors = {};
    if (!Number.isInteger(slotId)) errors.slotId = 'Integer slotId required';
    if (!str(reason, 300)) errors.reason = 'Please describe the reason (max 300 chars)';
    if (Object.keys(errors).length) throw bad('Please fix the highlighted fields', errors);
    const row = createAppointment(user, slotId, reason);
    send(res, 201, apptDto(row), { Location: `/api/appointments/${row.id}` });
  });

  route('GET', '/api/appointments', ({ res, user, url }) => {
    const where = [];
    const args = [];
    if (user.role === 'student') { where.push('a.student_id = ?'); args.push(user.id); } // own only
    const status = url.searchParams.get('status');
    if (status) {
      if (!TRANSITIONS[status]) throw bad('Unknown status filter');
      where.push('a.status = ?'); args.push(status);
    }
    const rows = db.prepare(`${APPT_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY s.start_time`).all(...args);
    send(res, 200, { data: rows.map(apptDto), count: rows.length });
  });

  function loadAppointmentFor(user, id) {
    const row = q.apptById.get(id);
    if (!row) throw new HttpError(404, 'NOT_FOUND', 'Appointment not found');
    if (user.role === 'student' && row.student_id !== user.id) {
      throw new HttpError(403, 'FORBIDDEN', 'Students can only access their own appointments');
    }
    return row;
  }

  route('GET', '/api/appointments/:id', ({ res, user, params }) => {
    const row = loadAppointmentFor(user, params.id);
    send(res, 200, { ...apptDto(row), history: q.history.all(row.id) });
  });

  /** Forward-only status change, shared by /api/appointments and /api/v1/bookings. */
  function changeStatus(user, id, status) {
    if (!TRANSITIONS[status]) throw bad('status must be one of pending, confirmed, completed, cancelled');
    const row = loadAppointmentFor(user, id);

    // RBAC on transitions: students may only cancel; staff/admin may confirm, complete, cancel.
    if (user.role === 'student' && status !== 'cancelled') {
      throw new HttpError(403, 'FORBIDDEN', 'Students can only cancel their own appointments');
    }
    // Rule 4 — forward-only state machine
    if (!TRANSITIONS[row.status].includes(status)) {
      throw new HttpError(409, 'INVALID_TRANSITION', `Cannot move an appointment from "${row.status}" to "${status}"`, {
        from: row.status, to: status, allowed: TRANSITIONS[row.status],
      });
    }

    tx(db, () => {
      db.prepare(`UPDATE appointments SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(status, row.id);
      q.insertEvent.run(row.id, row.status, status, user.id);
    });

    const updated = q.apptById.get(row.id);
    const appointment = apptDto(updated);
    invalidateSlots(`appointment ${status}`);
    hub.toUser(row.student_id, 'appointment:updated', { appointment, from: row.status, to: status, by: user.name }); // owner only (+staff)
    if (status === 'cancelled') hub.broadcast('slot:released', { slotId: row.slot_id, available: true });
    return updated;
  }

  route('PATCH', '/api/appointments/:id/status', async ({ req, res, user, params }) => {
    const { status } = await readJson(req);
    send(res, 200, apptDto(changeStatus(user, params.id, status)));
  });

  // ---- Lab Final contract
  registerV1({
    route, db, q, HttpError, send, readJson, str, requireRole, cachedJson, slotDto, apptDto,
    SLOT_SELECT, APPT_SELECT, signToken, verifyPassword, jwtSecret: JWT_SECRET, createAppointment, changeStatus,
  });

  // ---- Users (admin)
  route('GET', '/api/users', ({ res, user }) => {
    requireRole(user, 'admin');
    send(res, 200, { data: db.prepare('SELECT * FROM users ORDER BY role, name').all().map(userDto) });
  });

  route('PATCH', '/api/users/:id', async ({ req, res, user, params }) => {
    requireRole(user, 'admin');
    const { role } = await readJson(req);
    if (!['student', 'staff', 'admin'].includes(role)) throw bad('role must be student, staff or admin');
    const target = q.userById.get(params.id);
    if (!target) throw new HttpError(404, 'NOT_FOUND', 'User not found');
    if (target.id === user.id && role !== 'admin') throw new HttpError(409, 'SELF_DEMOTION', 'You cannot remove your own admin role');
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, target.id);
    send(res, 200, userDto(q.userById.get(target.id)));
  });

  // ---- Observability
  route('GET', '/api/cache/stats', ({ res, user }) => {
    requireRole(user, 'staff', 'admin');
    send(res, 200, cache.snapshot());
  });

  // ---- Real-time stream
  route('GET', '/api/events', ({ req, res, user }) => hub.attach(req, res, user));

  /* ------------------------------------------------------------- dispatcher */

  const apiIndex = () => ({
    name: 'CUI Campus Resource Booking — Clinic Slot API (Variant 3)',
    liveEvent: 'slot:taken',
    endpoints: routes.map((r) => `${r.method} ${r.pattern}`),
    docs: 'See README.md / docs/API.md',
  });

  /** Accept a caller's correlation id only if it is short and printable, so it cannot forge log lines. */
  const cleanId = (v) => (typeof v === 'string' && /^[\w.:-]{1,100}$/.test(v) ? v : randomUUID());

  async function handle(req, res) {
    const started = Date.now();
    const correlationId = cleanId(req.headers['x-correlation-id']);
    res.setHeader('X-Correlation-Id', correlationId);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const url = new URL(req.url, 'http://localhost');
    if (log && url.pathname.startsWith('/api/') && url.pathname !== '/api/events') {
      res.on('finish', () => console.log(JSON.stringify({
        level: 'info', time: new Date().toISOString(), service: 'clinic-api', correlationId,
        method: req.method, path: url.pathname, status: res.statusCode, durationMs: Date.now() - started, msg: 'request handled',
      })));
    }
    try {
      if (url.pathname === '/' || url.pathname === '/api' || url.pathname === '/api/') return send(res, 200, apiIndex());
      const matching = routes.filter((r) => r.re.test(url.pathname));
      if (!matching.length) throw new HttpError(404, 'NOT_FOUND', `No route for ${url.pathname}`);
      const r = matching.find((m) => m.method === req.method);
      if (!r) {
        res.setHeader('Allow', [...new Set(matching.map((m) => m.method))].join(', '));
        throw new HttpError(405, 'METHOD_NOT_ALLOWED', `${req.method} not allowed on ${url.pathname}`);
      }
      const m = url.pathname.match(r.re);
      const params = Object.fromEntries(r.keys.map((k, i) => [k, Number(m[i + 1])]));
      const user = r.auth ? authenticate(req, url) : null;
      await r.handler({ req, res, url, params, user });
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 500;
      if (status === 500) console.error(err);
      if (!res.headersSent) {
        send(res, status, {
          error: { code: err.code || 'INTERNAL', message: status === 500 ? 'Internal server error' : err.message, ...(err.details ? { details: err.details } : {}) },
        });
      }
    }
  }

  const server = http.createServer(handle);

  const shutdown = (cb) => { hub.close(); server.closeAllConnections?.(); server.close(() => { db.close(); cb?.(); }); };
  const refreshSlots = () => { if (topUpSlots(db)) invalidateSlots('new days added'); };
  return { server, handle, db, cache, hub, shutdown, refreshSlots };
}

function loadOrCreateSecret(dbFile) {
  if (dbFile === ':memory:') return require('node:crypto').randomBytes(32).toString('hex');
  const f = path.join(path.dirname(dbFile), '.jwt-secret');
  try {
    return fs.readFileSync(f, 'utf8').trim();
  } catch {
    const s = require('node:crypto').randomBytes(32).toString('hex');
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, s, { mode: 0o600 });
    return s;
  }
}

module.exports = { createApp, TRANSITIONS };
