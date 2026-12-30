'use strict';
/**
 * Real-time hub using Server-Sent Events (SSE) — rule 7.
 *
 * Audiences
 *   public  → every connected client          (availability: slot:taken, slot:released, slot:*)
 *   staff   → staff + admin                    (new bookings to triage)
 *   user:N  → only the student with id N       (their own appointment:updated)
 *
 * A student therefore never receives another student's appointment updates,
 * while everyone receives availability changes.
 */
class EventHub {
  constructor() {
    this.clients = new Set();
    this.seq = 0;
    this.heartbeat = setInterval(() => {
      for (const c of this.clients) c.res.write(`: ping ${Date.now()}\n\n`);
    }, 25_000);
    this.heartbeat.unref();
  }

  attach(req, res, user) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 3000\n\n');
    const client = { res, user };
    this.clients.add(client);
    this.#write(client, 'connected', { userId: user.id, role: user.role, clients: this.clients.size });
    req.on('close', () => this.clients.delete(client));
  }

  #write(client, event, data) {
    const id = ++this.seq;
    client.res.write(`id: ${id}\nevent: ${event}\ndata: ${JSON.stringify({ ...data, at: new Date().toISOString() })}\n\n`);
  }

  /** Everyone. */
  broadcast(event, data) {
    for (const c of this.clients) this.#write(c, event, data);
  }

  /** Only one user (e.g. the student who owns an appointment) + optionally staff/admin. */
  toUser(userId, event, data, { alsoStaff = true } = {}) {
    for (const c of this.clients) {
      const isOwner = c.user.id === userId;
      const isStaff = c.user.role === 'staff' || c.user.role === 'admin';
      if (isOwner || (alsoStaff && isStaff)) this.#write(c, event, data);
    }
  }

  /** Staff + admin only. */
  toStaff(event, data) {
    for (const c of this.clients) {
      if (c.user.role === 'staff' || c.user.role === 'admin') this.#write(c, event, data);
    }
  }

  get size() {
    return this.clients.size;
  }

  close() {
    clearInterval(this.heartbeat);
    for (const c of this.clients) c.res.end();
    this.clients.clear();
  }
}

module.exports = { EventHub };
