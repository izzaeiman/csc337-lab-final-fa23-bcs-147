'use strict';
/**
 * Caching plan (rule 6 — browsing Clinic Slots is the most frequent read).
 *
 * Strategy: server-side, in-memory, read-through cache with TTL + event-driven invalidation.
 *   - Key   : the full request path + query  (e.g. "slots:/api/clinic-slots?available=true")
 *   - Value : the serialized JSON body and a strong ETag (sha1 of the body)
 *   - TTL   : 60 s safety net
 *   - Invalidation: ANY write that changes availability (slot create/update/delete,
 *     appointment create/cancel) calls invalidate('slots:') so the next read is fresh.
 *   - HTTP  : responses carry ETag + `Cache-Control: no-cache` so browsers revalidate and
 *     receive 304 Not Modified when nothing changed.
 *
 * The data cached is role-agnostic (no student identities), so one entry serves every user.
 */
const crypto = require('node:crypto');

class TTLCache {
  constructor({ ttlMs = 60_000, maxEntries = 500 } = {}) {
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
    this.store = new Map();
    this.stats = { hits: 0, misses: 0, invalidations: 0, lastInvalidatedAt: null };
  }

  get(key) {
    const entry = this.store.get(key);
    if (!entry) {
      this.stats.misses++;
      return null;
    }
    if (entry.expiresAt < Date.now()) {
      this.store.delete(key);
      this.stats.misses++;
      return null;
    }
    this.stats.hits++;
    return entry;
  }

  set(key, value) {
    const body = JSON.stringify(value);
    const etag = `"${crypto.createHash('sha1').update(body).digest('base64url')}"`;
    if (this.store.size >= this.maxEntries) this.store.delete(this.store.keys().next().value);
    const entry = { body, etag, expiresAt: Date.now() + this.ttlMs, storedAt: Date.now() };
    this.store.set(key, entry);
    return entry;
  }

  invalidate(prefix = '') {
    let n = 0;
    for (const key of [...this.store.keys()]) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
        n++;
      }
    }
    this.stats.invalidations++;
    this.stats.lastInvalidatedAt = new Date().toISOString();
    return n;
  }

  snapshot() {
    const total = this.stats.hits + this.stats.misses;
    return {
      ...this.stats,
      hitRatio: total ? +(this.stats.hits / total).toFixed(3) : 0,
      entries: this.store.size,
      ttlSeconds: this.ttlMs / 1000,
      keys: [...this.store.keys()],
    };
  }
}

module.exports = { TTLCache };
