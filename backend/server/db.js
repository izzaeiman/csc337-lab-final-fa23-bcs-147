'use strict';
/**
 * Data layer — SQLite via Node's built-in `node:sqlite` (Node >= 22.5).
 *
 * Tables
 *   users                 (id, name, email, password_hash, role, reg_no)
 *   clinic_slots     [A]  (id, clinician, service, location, start_time, end_time, notes, created_by)
 *   appointments     [B]  (id, slot_id → clinic_slots, student_id → users, reason, status)
 *   appointment_events    audit trail of every status change
 *
 * The "slot already taken" rule is enforced twice:
 *   1. in the route handler (friendly 409 message), and
 *   2. by a PARTIAL UNIQUE INDEX — only one non-cancelled appointment may exist per slot,
 *      so even a race between two requests can never double-book a slot.
 */
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const { hashPassword } = require('./auth');

const SCHEMA = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT    NOT NULL,
  email         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT    NOT NULL,
  role          TEXT    NOT NULL CHECK (role IN ('student','staff','admin')),
  reg_no        TEXT,
  created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS clinic_slots (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  clinician   TEXT    NOT NULL,
  service     TEXT    NOT NULL,
  location    TEXT    NOT NULL,
  start_time  TEXT    NOT NULL,
  end_time    TEXT    NOT NULL,
  notes       TEXT,
  created_by  INTEGER NOT NULL REFERENCES users(id),
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (end_time > start_time)
);
CREATE INDEX IF NOT EXISTS ix_slots_start ON clinic_slots(start_time);

CREATE TABLE IF NOT EXISTS appointments (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  slot_id     INTEGER NOT NULL REFERENCES clinic_slots(id) ON DELETE CASCADE,
  student_id  INTEGER NOT NULL REFERENCES users(id),
  reason      TEXT    NOT NULL,
  status      TEXT    NOT NULL DEFAULT 'pending'
              CHECK (status IN ('pending','confirmed','completed','cancelled')),
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS ix_appt_student ON appointments(student_id);
CREATE INDEX IF NOT EXISTS ix_appt_slot    ON appointments(slot_id);
-- Conflict rule (variant 3): a slot can hold only ONE active appointment.
CREATE UNIQUE INDEX IF NOT EXISTS ux_one_active_appt_per_slot
  ON appointments(slot_id) WHERE status <> 'cancelled';

CREATE TABLE IF NOT EXISTS appointment_events (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  appointment_id INTEGER NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  from_status    TEXT,
  to_status      TEXT    NOT NULL,
  changed_by     INTEGER NOT NULL REFERENCES users(id),
  at             TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
`;

function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  migrate(db);
  if (db.prepare('SELECT COUNT(*) AS c FROM users').get().c === 0) seed(db);
  seedExamUsers(db);
  topUpSlots(db);
  return db;
}

/** The Lab Final logs in by username, so databases made by the midterm version get the column. */
function migrate(db) {
  const columns = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!columns.includes('username')) db.exec('ALTER TABLE users ADD COLUMN username TEXT COLLATE NOCASE');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS ux_users_username ON users(username)');
}

/** The two test users named in the Lab Final paper. */
function seedExamUsers(db) {
  const insert = db.prepare('INSERT INTO users (name, email, password_hash, role, reg_no, username) VALUES (?, ?, ?, ?, ?, ?)');
  const exists = db.prepare('SELECT 1 FROM users WHERE username = ?');
  for (const [username, name, role] of [['student1', 'Student One', 'student'], ['staff1', 'Staff One', 'staff']]) {
    if (!exists.get(username)) insert.run(name, `${username}@cui.edu.pk`, hashPassword('pass1234'), role, null, username);
  }
}

/** Wrap a function in BEGIN/COMMIT. */
function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

const DAY_MS = 86_400_000;
const PKT_OFFSET_MS = 5 * 3_600_000; // The clinic runs on Pakistan time, whatever the server's zone is.
const DAYS_AHEAD = 7;

/** Index of a calendar day in Pakistan, so 9:00 means 9:00 on campus on any server. */
const pktDay = (ms) => Math.floor((ms + PKT_OFFSET_MS) / DAY_MS);
const at = (day, hh, mm) => new Date(day * DAY_MS + hh * 3_600_000 + mm * 60_000 - PKT_OFFSET_MS).toISOString();

const CLINICIANS = [
  ['Dr. Ayesha Khan', 'General Check-up', 'Medical Centre, Room 1', 'ayesha.staff@cui.edu.pk'],
  ['Dr. Bilal Ahmed', 'Counselling Session', 'Wellness Wing, Room 4', 'bilal.staff@cui.edu.pk'],
  ['Nurse Sana Malik', 'Vaccination / BP Check', 'Medical Centre, Room 2', 'ayesha.staff@cui.edu.pk'],
];

/**
 * Keep a week of slots open. Only days after the last one in the table are added, so a slot
 * that staff deleted does not come back. Returns the number of slots added.
 */
function topUpSlots(db, now = Date.now()) {
  const last = db.prepare('SELECT MAX(start_time) AS t FROM clinic_slots').get().t;
  const today = pktDay(now);
  const from = last ? Math.max(today, pktDay(Date.parse(last)) + 1) : today;
  const until = today + DAYS_AHEAD;
  if (from >= until) return 0;
  const owner = db.prepare('SELECT id FROM users WHERE email = ?');
  const insert = db.prepare(
    `INSERT INTO clinic_slots (clinician, service, location, start_time, end_time, notes, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  let added = 0;
  tx(db, () => {
    for (let day = from; day < until; day++) {
      CLINICIANS.forEach(([clinician, service, location, email], i) => {
        for (const minute of [0, 30]) {
          insert.run(clinician, service, location, at(day, 9 + i, minute), at(day, 9 + i, minute + 30),
            minute === 0 ? 'Walk-ins not accepted' : null, owner.get(email).id);
          added++;
        }
      });
    }
  });
  return added;
}

function seed(db) {
  const insertUser = db.prepare(
    'INSERT INTO users (name, email, password_hash, role, reg_no) VALUES (?, ?, ?, ?, ?)'
  );
  const users = [
    ['System Admin', 'admin@cui.edu.pk', 'admin123', 'admin', null],
    ['Dr. Ayesha Khan', 'ayesha.staff@cui.edu.pk', 'staff123', 'staff', null],
    ['Dr. Bilal Ahmed', 'bilal.staff@cui.edu.pk', 'staff123', 'staff', null],
    ['Izza Eiman', 'izza@student.cui.edu.pk', 'student123', 'student', 'FA23-BCS-147'],
    ['Ali Raza', 'ali@student.cui.edu.pk', 'student123', 'student', 'FA23-BCS-101'],
  ];
  const ids = {};
  tx(db, () => {
    for (const [name, email, pw, role, reg] of users) {
      ids[email] = Number(insertUser.run(name, email, hashPassword(pw), role, reg).lastInsertRowid);
    }

  });
  topUpSlots(db);

  tx(db, () => {
    // A couple of existing appointments so the dashboards are not empty.
    const future = db.prepare('SELECT id FROM clinic_slots WHERE start_time > ? ORDER BY start_time').all(new Date().toISOString());
    const insertAppt = db.prepare(
      'INSERT INTO appointments (slot_id, student_id, reason, status) VALUES (?, ?, ?, ?)'
    );
    const insertEvt = db.prepare(
      'INSERT INTO appointment_events (appointment_id, from_status, to_status, changed_by) VALUES (?, ?, ?, ?)'
    );
    const demo = [
      [future[1], ids['izza@student.cui.edu.pk'], 'Routine check-up', 'confirmed'],
      [future[4], ids['ali@student.cui.edu.pk'], 'Flu vaccination', 'pending'],
      [future[8], ids['ali@student.cui.edu.pk'], 'Stress & sleep issues', 'pending'],
    ];
    for (const [slot, student, reason, status] of demo) {
      if (!slot) continue;
      const apptId = Number(insertAppt.run(slot.id, student, reason, status).lastInsertRowid);
      insertEvt.run(apptId, null, 'pending', student);
      if (status === 'confirmed') insertEvt.run(apptId, 'pending', 'confirmed', ids['ayesha.staff@cui.edu.pk']);
    }
  });
}

module.exports = { openDb, tx, topUpSlots };
