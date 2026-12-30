'use strict';
/**
 * Keeps the SQLite file in durable storage when the API runs on Vercel.
 *
 * A Vercel function has no permanent disk, and more than one copy of it can run at once.
 * So the database file lives in a store (Vercel Blob in production, a fake in the tests):
 *   - before a request, `pull()` downloads the file if another copy has changed it;
 *   - after a write, the file is uploaded only if nobody else changed it since our last pull.
 *     If somebody did, the write is run again on the fresh database. A slot that two copies
 *     tried to book is therefore still booked once, and the second student gets the 409.
 *
 * store.get(etag)        -> null (no file yet) | { notModified: true } | { etag, bytes }
 * store.put(bytes, etag) -> new etag, or null when the stored file has changed
 */
const fs = require('node:fs');
const { Readable } = require('node:stream');
const { createApp } = require('./app');

const MAX_ATTEMPTS = 4;
const MAX_BODY_BYTES = 100_000;

/** Holds a response in memory until the database behind it is safely stored. */
class HeldResponse {
  constructor() {
    this.headers = {};
    this.statusCode = 200;
    this.headersSent = false;
    this.body = '';
    this.finishers = [];
  }
  setHeader(name, value) { this.headers[name.toLowerCase()] = value; }
  getHeader(name) { return this.headers[name.toLowerCase()]; }
  writeHead(status, headers = {}) {
    this.statusCode = status;
    for (const [k, v] of Object.entries(headers)) this.setHeader(k, v);
    this.headersSent = true;
  }
  on(event, fn) { if (event === 'finish') this.finishers.push(fn); }
  end(body = '') { this.body = body; }
  release(res) {
    this.finishers.forEach((fn) => fn());
    res.writeHead(this.statusCode, this.headers);
    res.end(this.body);
  }
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function createSyncedHandler({ file, store, secret, log = true, freshForMs = 5_000 }) {
  let app = null;
  let etag = null;
  let pulledAt = 0;
  let queue = Promise.resolve();

  /** One at a time: pulls and writes replace the database file. */
  const exclusive = (fn) => {
    const run = queue.then(fn);
    queue = run.catch(() => {});
    return run;
  };

  function open() {
    if (app) app.shutdown();
    app = createApp({ dbFile: file, secret, log });
  }

  async function pull() {
    const found = await store.get(etag);
    pulledAt = Date.now();
    if (found && !found.notModified) {
      if (app) { app.shutdown(); app = null; }
      fs.writeFileSync(file, found.bytes);
      etag = found.etag;
    }
    if (!app) open();
    app.refreshSlots();
  }

  async function write(req, res) {
    const body = await readBody(req);
    if (body === null) {
      res.writeHead(413, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body too large' } }));
    }
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      await pull();
      const held = new HeldResponse();
      const copy = Object.assign(Readable.from(body.length ? [body] : []), { method: req.method, url: req.url, headers: req.headers });
      await app.handle(copy, held);
      if (held.statusCode >= 400) return held.release(res); // nothing was written
      const saved = await store.put(fs.readFileSync(file), etag);
      if (saved) {
        etag = saved;
        return held.release(res);
      }
      // Another copy saved first. Drop our version and run the request on theirs.
      app.shutdown();
      app = null;
      etag = null;
    }
    res.writeHead(503, { 'Content-Type': 'application/json', 'Retry-After': '1' });
    return res.end(JSON.stringify({ error: { code: 'BUSY', message: 'The service is busy. Please try again.' } }));
  }

  return async function handler(req, res) {
    try {
      const isLogin = req.url.split('?')[0].endsWith('/auth/login');
      const isRead = ['GET', 'HEAD', 'OPTIONS'].includes(req.method);
      if (!isRead && !isLogin) return await exclusive(() => write(req, res));
      // The public catalogue may be a few seconds old. Anything personal is always checked.
      const personal = Boolean(req.headers.authorization);
      if (!app || personal || Date.now() - pulledAt > freshForMs) await exclusive(pull);
      return await app.handle(req, res);
    } catch (err) {
      console.error(JSON.stringify({ level: 'error', time: new Date().toISOString(), service: 'clinic-api', msg: 'storage failure', error: String(err?.message ?? err) }));
      if (!res.headersSent) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'STORAGE_UNAVAILABLE', message: 'The booking service is temporarily unavailable' } }));
      }
    }
  };
}

module.exports = { createSyncedHandler };
