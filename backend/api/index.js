'use strict';
/**
 * Vercel entry point. Every path is rewritten here (see vercel.json).
 * Run locally with `npm start` instead, which keeps the database in ./data.
 */
const os = require('node:os');
const path = require('node:path');
const { get, put, BlobPreconditionFailedError } = require('@vercel/blob');
const { createSyncedHandler } = require('../server/sync');

const PATHNAME = 'clinic.db';

const blobStore = {
  async get(etag) {
    const found = await get(PATHNAME, { access: 'private', useCache: false, ...(etag ? { ifNoneMatch: etag } : {}) });
    if (!found) return null;
    if (found.statusCode === 304) return { notModified: true };
    return { etag: found.blob.etag, bytes: Buffer.from(await new Response(found.stream).arrayBuffer()) };
  },
  async put(bytes, etag) {
    try {
      const saved = await put(PATHNAME, bytes, {
        access: 'private',
        addRandomSuffix: false,
        contentType: 'application/vnd.sqlite3',
        ...(etag ? { ifMatch: etag, allowOverwrite: true } : { allowOverwrite: false }),
      });
      return saved.etag;
    } catch (err) {
      if (err instanceof BlobPreconditionFailedError || /already exists/i.test(String(err?.message))) return null;
      throw err;
    }
  },
};

if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is not set');

module.exports = createSyncedHandler({
  file: path.join(os.tmpdir(), 'clinic.db'),
  store: blobStore,
  secret: process.env.JWT_SECRET,
});
