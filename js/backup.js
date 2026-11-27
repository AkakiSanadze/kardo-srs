/**
 * Pure JSON backup & cloud sync validation, payload builders, tombstone handling,
 * and deterministic merge/replace planners.
 * Shared between IndexedDB storage (db.js), Vercel Serverless (/api/sync.js), and unit tests.
 */

import { toLocalDateKey } from './sm2.js';

export const BACKUP_FORMAT = 'kardo-srs-backup';
export const BACKUP_VERSION = 1;

/**
 * Normalizes a tombstone map `{ [id]: isoString }`.
 * @param {unknown} raw
 * @returns {Record<string, string>}
 */
export function normalizeDeletedIds(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const [id, ts] of Object.entries(raw)) {
    if (id && typeof ts === 'string' && ts.length >= 10) {
      out[String(id)] = ts;
    }
  }
  return out;
}

/**
 * Builds a complete backup / sync JSON payload.
 * @param {{ decks: Array<object>, cards: Array<object>, reviewLogs: Array<object>, deletedIds?: Record<string, string> }} data
 * @param {{ scope?: 'all'|'deck', deckName?: string }} [meta]
 * @returns {object}
 */
export function createBackupPayload(data, meta = {}) {
  return {
    app: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    scope: meta.scope || 'all',
    ...(meta.deckName ? { deckName: meta.deckName } : {}),
    decks: Array.isArray(data?.decks) ? data.decks : [],
    cards: Array.isArray(data?.cards) ? data.cards : [],
    reviewLogs: Array.isArray(data?.reviewLogs) ? data.reviewLogs : [],
    deletedIds: normalizeDeletedIds(data?.deletedIds)
  };
}

/**
 * Validates and normalizes an imported or synced JSON payload.
 * Throws a descriptive Error if invalid.
 * @param {unknown} raw
 * @returns {{ decks: Array<object>, cards: Array<object>, reviewLogs: Array<object>, deletedIds: Record<string, string> }}
 */
export function validateBackupPayload(raw) {
  let parsed = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error('INVALID_JSON');
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('INVALID_FORMAT');
  }

  if (parsed.app && parsed.app !== BACKUP_FORMAT) {
    throw new Error('UNSUPPORTED_APP');
  }

  if (!Array.isArray(parsed.decks) || !Array.isArray(parsed.cards)) {
    throw new Error('MISSING_COLLECTIONS');
  }

  const today = toLocalDateKey();
  const decks = parsed.decks
    .filter((d) => d && typeof d === 'object' && d.id && String(d.name ?? '').trim())
    .map((d) => ({
      id: String(d.id),
      name: String(d.name).trim(),
      description: String(d.description || '').trim(),
      color: String(d.color || '#4f46e5'),
      createdAt: d.createdAt || new Date().toISOString(),
      updatedAt: d.updatedAt || new Date().toISOString()
    }));

  const deckIds = new Set(decks.map((d) => d.id));

  const cards = parsed.cards
    .filter((c) => c && typeof c === 'object' && c.id && c.deckId && String(c.front ?? '').trim())
    .map((c) => ({
      id: String(c.id),
      deckId: String(c.deckId),
      type: c.type === 'cloze' ? 'cloze' : 'basic',
      front: String(c.front).trim(),
      back: String(c.back || '').trim(),
      frontImage: c.frontImage ? String(c.frontImage) : null,
      backImage: c.backImage ? String(c.backImage) : null,
      tags: Array.isArray(c.tags) ? c.tags.map((t) => String(t).trim()).filter(Boolean) : [],
      repetitions: Math.max(0, Math.floor(Number(c.repetitions) || 0)),
      interval: Math.max(0, Math.floor(Number(c.interval) || 0)),
      easeFactor: Math.max(1.3, Number(c.easeFactor) || 2.5),
      lapses: Math.max(0, Math.floor(Number(c.lapses) || 0)),
      dueDate: typeof c.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(c.dueDate) ? c.dueDate : today,
      lastReviewedAt: c.lastReviewedAt || null,
      createdAt: c.createdAt || new Date().toISOString(),
      updatedAt: c.updatedAt || new Date().toISOString()
    }))
    .filter((c) => deckIds.has(c.deckId));

  const cardIds = new Set(cards.map((c) => c.id));

  const reviewLogs = Array.isArray(parsed.reviewLogs)
    ? parsed.reviewLogs
        .filter((l) => l && typeof l === 'object' && l.id && l.cardId && l.dateKey && cardIds.has(String(l.cardId)))
        .map((l) => {
          const ratingNum = Number(l.rating);
          return {
            id: String(l.id),
            cardId: String(l.cardId),
            deckId: l.deckId ? String(l.deckId) : '',
            rating: [1, 2, 3, 4].includes(ratingNum) ? ratingNum : 3,
            dateKey: String(l.dateKey),
            reviewedAt: l.reviewedAt || new Date().toISOString()
          };
        })
    : [];

  const deletedIds = normalizeDeletedIds(parsed.deletedIds);

  return { decks, cards, reviewLogs, deletedIds };
}

/**
 * Computes the resulting collections after importing a validated payload in `merge` or `replace` mode.
 */
export function planImportMerge(existing, incoming, mode = 'merge', nowIso = new Date().toISOString()) {
  const existingDeleted = normalizeDeletedIds(existing?.deletedIds);
  const incomingDeleted = normalizeDeletedIds(incoming?.deletedIds);

  if (mode === 'replace') {
    const incomingDeckIds = new Set(incoming.decks.map((d) => d.id));
    const incomingCardIds = new Set(incoming.cards.map((c) => c.id));
    const incomingLogIds = new Set(incoming.reviewLogs.map((l) => l.id));

    const deletedIds = { ...existingDeleted, ...incomingDeleted };
    for (const d of existing?.decks || []) {
      if (!incomingDeckIds.has(d.id)) deletedIds[d.id] = nowIso;
    }
    for (const c of existing?.cards || []) {
      if (!incomingCardIds.has(c.id)) deletedIds[c.id] = nowIso;
    }

    const decks = incoming.decks.map((d) => {
      const delTs = deletedIds[d.id];
      delete deletedIds[d.id];
      return delTs && delTs >= (d.updatedAt || '') ? { ...d, updatedAt: nowIso } : d;
    });
    const cards = incoming.cards.map((c) => {
      const delTs = deletedIds[c.id];
      delete deletedIds[c.id];
      return delTs && delTs >= (c.updatedAt || '') ? { ...c, updatedAt: nowIso } : c;
    });
    for (const id of incomingLogIds) {
      delete deletedIds[id];
    }

    return {
      decks,
      cards,
      reviewLogs: [...incoming.reviewLogs],
      deletedIds,
      stats: {
        decksAdded: decks.length,
        cardsAdded: cards.length,
        cardsUpdated: 0,
        logsAdded: incoming.reviewLogs.length
      }
    };
  }

  const deletedIds = { ...existingDeleted };
  for (const [id, ts] of Object.entries(incomingDeleted)) {
    if (!deletedIds[id] || ts > deletedIds[id]) {
      deletedIds[id] = ts;
    }
  }

  const deckMap = new Map((existing.decks || []).map((d) => [d.id, d]));
  const cardMap = new Map((existing.cards || []).map((c) => [c.id, c]));
  const logMap = new Map((existing.reviewLogs || []).map((l) => [l.id, l]));

  let decksAdded = 0;
  for (const rawDeck of incoming.decks) {
    const delTs = deletedIds[rawDeck.id];
    delete deletedIds[rawDeck.id];
    const d = delTs && delTs >= (rawDeck.updatedAt || '') ? { ...rawDeck, updatedAt: nowIso } : rawDeck;

    if (!deckMap.has(d.id)) {
      decksAdded++;
      deckMap.set(d.id, d);
    } else {
      const prev = deckMap.get(d.id);
      if ((d.updatedAt || '') > (prev.updatedAt || '')) {
        deckMap.set(d.id, d);
      }
    }
  }

  let cardsAdded = 0;
  let cardsUpdated = 0;
  for (const rawCard of incoming.cards) {
    const delTs = deletedIds[rawCard.id];
    delete deletedIds[rawCard.id];
    const c = delTs && delTs >= (rawCard.updatedAt || '') ? { ...rawCard, updatedAt: nowIso } : rawCard;

    if (!cardMap.has(c.id)) {
      cardsAdded++;
      cardMap.set(c.id, c);
    } else {
      const prev = cardMap.get(c.id);
      if ((c.updatedAt || '') > (prev.updatedAt || '')) {
        cardsUpdated++;
        cardMap.set(c.id, c);
      }
    }
  }

  let logsAdded = 0;
  for (const l of incoming.reviewLogs) {
    delete deletedIds[l.id];
    if (!logMap.has(l.id)) {
      logsAdded++;
      logMap.set(l.id, l);
    }
  }

  return {
    decks: Array.from(deckMap.values()),
    cards: Array.from(cardMap.values()),
    reviewLogs: Array.from(logMap.values()),
    deletedIds,
    stats: { decksAdded, cardsAdded, cardsUpdated, logsAdded }
  };
}

/**
 * Performs a two-way conflict-free merge using `updatedAt` timestamps and `deletedIds` tombstones.
 * Used identically on the server (/api/sync) and client (js/sync.js).
 * @param {object} baseState
 * @param {object} incomingState
 * @returns {{ decks: Array<object>, cards: Array<object>, reviewLogs: Array<object>, deletedIds: Record<string, string> }}
 */
export function planSyncMerge(baseState, incomingState) {
  const baseDeleted = normalizeDeletedIds(baseState?.deletedIds);
  const incDeleted = normalizeDeletedIds(incomingState?.deletedIds);
  const deletedIds = { ...baseDeleted };

  for (const [id, ts] of Object.entries(incDeleted)) {
    if (!deletedIds[id] || ts > deletedIds[id]) {
      deletedIds[id] = ts;
    }
  }

  const deckMap = new Map();
  for (const d of [...(baseState?.decks || []), ...(incomingState?.decks || [])]) {
    if (!d?.id) continue;
    const prev = deckMap.get(d.id);
    if (!prev || (d.updatedAt || '') > (prev.updatedAt || '')) {
      deckMap.set(d.id, d);
    }
  }

  const decks = Array.from(deckMap.values())
    .filter((d) => {
      const delTs = deletedIds[d.id];
      return !delTs || (d.updatedAt || '') > delTs;
    })
    .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));

  const survivingDeckIds = new Set(decks.map((d) => d.id));

  const cardMap = new Map();
  for (const c of [...(baseState?.cards || []), ...(incomingState?.cards || [])]) {
    if (!c?.id) continue;
    const prev = cardMap.get(c.id);
    if (!prev || (c.updatedAt || '') > (prev.updatedAt || '')) {
      cardMap.set(c.id, c);
    }
  }

  const cards = Array.from(cardMap.values())
    .filter((c) => {
      if (!survivingDeckIds.has(c.deckId)) return false;
      const delTs = deletedIds[c.id];
      return !delTs || (c.updatedAt || '') > delTs;
    })
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

  const survivingCardIds = new Set(cards.map((c) => c.id));

  const logMap = new Map();
  for (const l of [...(baseState?.reviewLogs || []), ...(incomingState?.reviewLogs || [])]) {
    if (!l?.id) continue;
    if (!logMap.has(l.id)) {
      logMap.set(l.id, l);
    }
  }

  const reviewLogs = Array.from(logMap.values()).filter((l) => {
    if (deletedIds[l.id]) return false;
    if (!survivingCardIds.has(l.cardId)) return false;
    const cardDelTs = deletedIds[l.cardId];
    if (cardDelTs && cardDelTs >= (l.reviewedAt || '')) return false;
    return true;
  });

  return { decks, cards, reviewLogs, deletedIds };
}
