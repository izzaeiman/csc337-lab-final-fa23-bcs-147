'use strict';
/**
 * /api/v1: the contract given in the Lab Final paper, on top of the midterm code.
 *
 * The midterm routes (/api/clinic-slots, /api/appointments, ...) are unchanged. These
 * routes reuse the same tables, the same RBAC guard and the same booking rule, and only
 * change the names (resource = clinic slot, booking = appointment) and response shapes.
 */
const DEFAULT_LIMIT = 9;
const MAX_LIMIT = 50;

const toInt = (value, fallback) => (/^\d{1,6}$/.test(value ?? '') ? Number(value) : fallback);
const escapeLike = (s) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

function registerV1({ route, db, q, HttpError, send, readJson, str, requireRole, cachedJson, slotDto, apptDto, SLOT_SELECT, APPT_SELECT, signToken, verifyPassword, jwtSecret, createAppointment, changeStatus }) {
  const bookingDto = (row) => {
    const { slot, ...rest } = apptDto(row);
    return { ...rest, resource: slot };
  };
  const userV1 = (u) => ({
    id: u.id,
    username: u.username,
    name: u.name,
    // The exam contract knows two roles. The midterm's admin can do everything staff can.
    role: u.role === 'admin' ? 'staff' : u.role,
  });

  route('POST', '/api/v1/auth/login', async ({ req, res }) => {
    const { username, password } = await readJson(req);
    if (!str(username) || !str(password)) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'username and password are required');
    }
    const user = q.userByUsername.get(username.trim());
    if (!user || !verifyPassword(password, user.password_hash)) {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Username or password is incorrect');
    }
    const accessToken = signToken({ sub: user.id, role: user.role }, jwtSecret);
    send(res, 200, { accessToken, user: userV1(user) });
  }, { auth: false });

  // Public catalogue: upcoming slots only, because a slot in the past cannot be booked.
  route('GET', '/api/v1/resources', ({ req, res, url }) => {
    const p = url.searchParams;
    const page = Math.max(1, toInt(p.get('page'), 1));
    const limit = Math.min(MAX_LIMIT, Math.max(1, toInt(p.get('limit'), DEFAULT_LIMIT)));
    const term = (p.get('q') ?? '').trim().slice(0, 100);

    cachedJson(req, res, `slots:v1:${page}:${limit}:${term.toLowerCase()}`, () => {
      const like = `%${escapeLike(term)}%`;
      const where = `WHERE s.start_time > ? AND (s.clinician LIKE ? ESCAPE '\\' OR s.service LIKE ? ESCAPE '\\' OR s.location LIKE ? ESCAPE '\\')`;
      const args = [new Date().toISOString(), like, like, like];
      const total = db.prepare(`SELECT COUNT(*) AS c FROM clinic_slots s ${where}`).get(...args).c;
      const rows = db
        .prepare(`${SLOT_SELECT} ${where} ORDER BY s.start_time, s.id LIMIT ? OFFSET ?`)
        .all(...args, limit, (page - 1) * limit);
      return {
        data: rows.map(slotDto),
        meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      };
    });
  }, { auth: false });

  route('GET', '/api/v1/resources/:id', ({ res, params }) => {
    const row = q.slotById.get(params.id);
    if (!row) throw new HttpError(404, 'NOT_FOUND', 'Clinic slot not found');
    send(res, 200, slotDto(row));
  }, { auth: false });

  route('POST', '/api/v1/bookings', async ({ req, res, user }) => {
    requireRole(user, 'student');
    const { resourceId, reason } = await readJson(req);
    const details = {};
    if (!Number.isInteger(resourceId)) details.resourceId = 'Choose a clinic slot';
    if (!str(reason, 300)) details.reason = 'Give a reason for the visit (up to 300 characters)';
    if (Object.keys(details).length) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'Some fields need attention', details);
    }
    const row = createAppointment(user, resourceId, reason);
    send(res, 201, bookingDto(row), { Location: `/api/v1/bookings/${row.id}` });
  });

  route('GET', '/api/v1/bookings/mine', ({ res, user }) => {
    requireRole(user, 'student');
    const rows = db.prepare(`${APPT_SELECT} WHERE a.student_id = ? ORDER BY a.id DESC`).all(user.id);
    send(res, 200, { data: rows.map(bookingDto) });
  });

  // Not in the exam table: staff need a list before they can change a status.
  route('GET', '/api/v1/bookings', ({ res, user }) => {
    requireRole(user, 'staff', 'admin');
    const rows = db.prepare(`${APPT_SELECT} ORDER BY a.id DESC LIMIT 200`).all();
    send(res, 200, { data: rows.map(bookingDto) });
  });

  route('PATCH', '/api/v1/bookings/:id/status', async ({ req, res, user, params }) => {
    requireRole(user, 'staff', 'admin');
    const { status } = await readJson(req);
    send(res, 200, bookingDto(changeStatus(user, params.id, status)));
  });
}

module.exports = { registerV1 };
