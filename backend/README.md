# CUI Campus Resource Booking — Clinic Slot API (Variant 3)

CSC337 Advanced Web Technologies, Lab Mid-Term, extended for the Lab Final · Izza Eiman (FA23-BCS-147)

Variant: last digit 7 → 7 mod 4 = **3**

| Catalogue resource (A) | Booking resource (B) | 409 rule | Live event |
|---|---|---|---|
| Clinic Slot | Appointment | Slot already taken | `slot:taken` |

## Added for the Lab Final

The midterm code and its routes still work. These parts are new:

- `server/v1.js`: the `/api/v1` contract from the exam paper, on the same tables and the same booking rule.
- `server/db.js`: usernames, the test users `student1` and `staff1` (password `pass1234`), and a clinic calendar that always covers the next seven days.
- `server/sync.js` and `api/index.js`: run the API on Vercel and keep its SQLite file in a private Vercel Blob store.
- JSON request logs with `x-correlation-id`.
- `tests/v1.test.js`: 7 more tests.

| Method | URI | Access | Success | Errors |
|---|---|---|---|---|
| POST | /api/v1/auth/login `{username, password}` | public | 200 `accessToken`, `user` | 401, 422 |
| GET | /api/v1/resources `?page=&limit=&q=` | public | 200 `data`, `meta` | |
| GET | /api/v1/resources/:id | public | 200 | 404 |
| POST | /api/v1/bookings `{resourceId, reason}` | student | 201 | 401, 403, 404, 409 Slot already taken, 422 |
| GET | /api/v1/bookings/mine | student | 200 | 401, 403 |
| GET | /api/v1/bookings | staff (extra route for the staff page) | 200 | 401, 403 |
| PATCH | /api/v1/bookings/:id/status `{status}` | staff | 200 | 401, 403, 404, 409 |

## The midterm API

Backend only: a REST API with Server-Sent Events (SSE) for live updates. It runs locally with **no npm install**, because the server uses only Node.js built-ins (`node:http`, `node:sqlite`, `node:crypto`). The one package, `@vercel/blob`, is used on Vercel only.

## Run it

Requires **Node.js 22.5 or newer** (`node -v`).

```bash
npm start          # http://localhost:3000/api   (PORT=4000 npm start to change)
npm test           # 18 tests: 11 from the midterm, 7 for the Lab Final
npm run reset      # delete data/ → fresh seed on next start
```

The SQLite database is created at `data/clinic.db` and seeded on first start.

| Email | Password | Role |
|---|---|---|
| admin@cui.edu.pk | admin123 | admin |
| ayesha.staff@cui.edu.pk | staff123 | staff |
| bilal.staff@cui.edu.pk | staff123 | staff |
| izza@student.cui.edu.pk | student123 | student |
| ali@student.cui.edu.pk | student123 | student |

Postman: import `docs/CUI-Clinic.postman_collection.json`. The login requests save each role's token into collection variables automatically.

## Project structure

```
server/
  index.js    start-up, graceful shutdown
  app.js      router, auth middleware, RBAC guard, all REST handlers, domain rules
  db.js       SQLite schema (incl. partial UNIQUE index) + seed data
  auth.js     scrypt password hashing, JWT (HS256) sign/verify
  cache.js    in-memory TTL cache with ETag + prefix invalidation
  events.js   SSE hub — public / staff / per-user audiences
tests/api.test.js   node:test suite covering every rule in the brief
docs/               Postman collection
```

## API contract

All bodies are JSON. All routes except login, register and health need `Authorization: Bearer <token>`.
Errors always look like `{ "error": { "code", "message", "details?" } }`.

| Method | URI | Roles | Success | Errors |
|---|---|---|---|---|
| POST | /api/auth/register | public | 201 student account + token | 400, 409 EMAIL_TAKEN |
| POST | /api/auth/login | public | 200 token + user | 400, 401 |
| GET | /api/auth/me | any | 200 | 401 |
| GET | /api/clinic-slots `?available=true&from=&to=&clinician=&service=` | any | 200 (cached, ETag, X-Cache) / 304 | 401 |
| GET | /api/clinic-slots/:id | any | 200 (cached) / 304 | 404 |
| POST | /api/clinic-slots | staff, admin | 201 + Location | 400, 403, 409 SLOT_OVERLAP |
| PATCH | /api/clinic-slots/:id | staff, admin | 200 | 400, 403, 404, 409 SLOT_OVERLAP |
| DELETE | /api/clinic-slots/:id | staff, admin | 204 | 403, 404, 409 SLOT_HAS_ACTIVE_APPOINTMENT |
| GET | /api/clinic-slots/:id/appointments | staff, admin | 200 | 403, 404 |
| POST | /api/appointments `{slotId, reason}` | student | 201 pending + Location | 400, 403, 404, 422 SLOT_CLOSED, **409 SLOT_TAKEN** |
| GET | /api/appointments `?status=` | student (own) / staff, admin (all) | 200 | 400 |
| GET | /api/appointments/:id | owner, staff, admin | 200 with history | 403, 404 |
| PATCH | /api/appointments/:id/status `{status}` | student (cancel own) / staff, admin | 200 | 400, 403, 404, 409 INVALID_TRANSITION |
| GET | /api/users | admin | 200 | 403 |
| PATCH | /api/users/:id `{role}` | admin | 200 | 400, 403, 404, 409 SELF_DEMOTION |
| GET | /api/cache/stats | staff, admin | 200 | 403 |
| GET | /api/events?token= | any | 200 text/event-stream | 401 |
| GET | /api/health | public | 200 | — |

## Domain rules → where they live

1. **Staff CRUD on A, students read** — `requireRole(user, 'staff', 'admin')` on POST, PATCH and DELETE of clinic slots.
2. **Student creates B, reads and cancels only their own** — POST /appointments is student-only. GET is filtered by `student_id`. `loadAppointmentFor()` returns 403 for anyone else's appointment.
3. **Staff list all B + nested URI** — `GET /api/appointments` and `GET /api/clinic-slots/:id/appointments`.
4. **Forward-only state machine** — `TRANSITIONS = { pending: [confirmed, cancelled], confirmed: [completed, cancelled], completed: [], cancelled: [] }`. Any other move returns 409 INVALID_TRANSITION.
5. **409 on conflict** — checked inside a transaction, and backed by `CREATE UNIQUE INDEX … ON appointments(slot_id) WHERE status <> 'cancelled'`, so two simultaneous requests can never double-book a slot.
6. **Browsing A is cached** — read-through TTL cache (60 s) keyed by URL. It is invalidated on every write that changes availability, and responses carry ETag/304.
7. **Live updates** — SSE. `slot:taken`, `slot:released` and `slot:created|updated|deleted` go to everyone. `appointment:created` and `appointment:updated` go only to the owning student plus staff and admin.
