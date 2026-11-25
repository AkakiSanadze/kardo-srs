/**
 * Vercel Serverless Function for two-way sync backed by a Private Vercel Blob store.
 * Env vars required on Vercel:
 *   - KARDO_SYNC_TOKEN (personal bearer token shared with Web UI & Hermes CLI)
 *   - BLOB_READ_WRITE_TOKEN (auto-injected by Vercel when linked to the private Blob store)
 */

import crypto from 'node:crypto';
import { get, put } from '@vercel/blob';
import { createBackupPayload, validateBackupPayload, planSyncMerge } from '../js/backup.js';

const BLOB_PATHNAME = 'kardo-state.json';

/**
 * Constant-time Bearer token check.
 * @param {string|undefined} authHeader
 * @param {string|undefined} expectedToken
 * @returns {boolean}
 */
export function verifyBearerToken(authHeader, expectedToken) {
  if (!authHeader || !expectedToken) return false;
  const match = String(authHeader).match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  const providedBuf = Buffer.from(match[1].trim(), 'utf8');
  const expectedBuf = Buffer.from(String(expectedToken).trim(), 'utf8');
  if (providedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

async function readBlobState() {
  const result = await get(BLOB_PATHNAME, { access: 'private', useCache: false });
  if (!result || result.statusCode === 304 || !result.stream) {
    return { decks: [], cards: [], reviewLogs: [], deletedIds: {} };
  }

  const content = await new Response(result.stream).text();
  if (!content.trim()) {
    return { decks: [], cards: [], reviewLogs: [], deletedIds: {} };
  }
  return validateBackupPayload(content);
}

async function writeBlobState(state) {
  const payload = createBackupPayload(state, { scope: 'all' });
  await put(BLOB_PATHNAME, JSON.stringify(payload, null, 2), {
    access: 'private',
    contentType: 'application/json',
    addRandomSuffix: false,
    allowOverwrite: true
  });
  return payload;
}

async function readJsonBody(req) {
  if (req.body !== undefined && req.body !== null) {
    return req.body;
  }
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  const syncToken = process.env.KARDO_SYNC_TOKEN;
  const blobToken = process.env.BLOB_READ_WRITE_TOKEN;

  if (!syncToken || !blobToken) {
    res.status(500).json({ error: 'Server sync environment variables are not configured' });
    return;
  }

  if (!verifyBearerToken(req.headers?.authorization, syncToken)) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  try {
    if (req.method === 'GET') {
      const remoteState = await readBlobState();
      res.status(200).json(createBackupPayload(remoteState, { scope: 'all' }));
      return;
    }

    if (req.method === 'POST') {
      let body;
      try {
        body = await readJsonBody(req);
      } catch {
        res.status(400).json({ error: 'Invalid JSON body' });
        return;
      }

      let incoming;
      try {
        incoming = validateBackupPayload(body);
      } catch (err) {
        res.status(400).json({ error: err.message });
        return;
      }

      const remoteState = await readBlobState();
      const merged = planSyncMerge(remoteState, incoming);
      const savedPayload = await writeBlobState(merged);
      res.status(200).json(savedPayload);
      return;
    }

    res.status(405).json({ error: 'Method Not Allowed' });
  } catch (err) {
    res.status(502).json({ error: err.message || 'Blob storage sync failure' });
  }
}
