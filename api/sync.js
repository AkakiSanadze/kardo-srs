/**
 * Vercel Serverless Function for two-way encrypted-token sync backed by a Private GitHub Gist.
 * Env vars required on Vercel:
 *   - KARDO_SYNC_TOKEN (personal bearer token shared with Web UI & Hermes CLI)
 *   - GITHUB_TOKEN (GitHub PAT with `gist` scope, server-only)
 *   - KARDO_GIST_ID (private Gist ID storing `kardo-state.json`, server-only)
 */

import crypto from 'node:crypto';
import { createBackupPayload, validateBackupPayload, planSyncMerge } from '../js/backup.js';

const GIST_FILENAME = 'kardo-state.json';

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

async function readGistState(gistId, githubToken) {
  const resp = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
    headers: {
      Authorization: `Bearer ${githubToken}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'kardo-srs-sync'
    }
  });

  if (!resp.ok) {
    throw new Error(`GIST_READ_FAILED:${resp.status}`);
  }

  const gist = await resp.json();
  const file = gist?.files?.[GIST_FILENAME];
  if (!file) {
    return { decks: [], cards: [], reviewLogs: [], deletedIds: {} };
  }

  let content = file.content || '';
  if (file.truncated && file.raw_url) {
    const rawResp = await fetch(file.raw_url, {
      headers: { Authorization: `Bearer ${githubToken}` }
    });
    if (!rawResp.ok) throw new Error(`GIST_RAW_FAILED:${rawResp.status}`);
    content = await rawResp.text();
  }

  if (!content.trim()) {
    return { decks: [], cards: [], reviewLogs: [], deletedIds: {} };
  }

  return validateBackupPayload(content);
}

async function writeGistState(gistId, githubToken, state) {
  const payload = createBackupPayload(state, { scope: 'all' });
  const resp = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${githubToken}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'kardo-srs-sync'
    },
    body: JSON.stringify({
      files: {
        [GIST_FILENAME]: {
          content: JSON.stringify(payload, null, 2)
        }
      }
    })
  });

  if (!resp.ok) {
    throw new Error(`GIST_WRITE_FAILED:${resp.status}`);
  }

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
  const githubToken = process.env.GITHUB_TOKEN;
  const gistId = process.env.KARDO_GIST_ID;

  if (!syncToken || !githubToken || !gistId) {
    res.status(500).json({ error: 'Server sync environment variables are not configured' });
    return;
  }

  if (!verifyBearerToken(req.headers?.authorization, syncToken)) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  try {
    if (req.method === 'GET') {
      const remoteState = await readGistState(gistId, githubToken);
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

      const remoteState = await readGistState(gistId, githubToken);
      const merged = planSyncMerge(remoteState, incoming);
      const savedPayload = await writeGistState(gistId, githubToken, merged);
      res.status(200).json(savedPayload);
      return;
    }

    res.status(405).json({ error: 'Method Not Allowed' });
  } catch (err) {
    res.status(502).json({ error: err.message || 'Sync upstream failure' });
  }
}
