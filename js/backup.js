/**
 * Pure JSON backup validation, export payload builders, and merge/replace planners.
 * Shared between IndexedDB storage (db.js) and unit tests (tests/db-backup.test.js).
 */

import { toLocalDateKey } from './sm2.js';

export const BACKUP_FORMAT = 'kardo-srs-backup';
export const BACKUP_VERSION = 1;

/**
 * Builds a complete backup JSON payload.
 * @param {{ decks: Array<object>, cards: Array<object>, reviewLogs: Array<object> }} data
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
    reviewLogs: Array.isArray(data?.reviewLogs) ? data.reviewLogs : []
  };
}

/**
 * Validates and normalizes an imported JSON backup object.
 * Throws a descriptive Error if invalid.
 * @param {unknown} raw
 * @returns {{ decks: Array<object>, cards: Array<object>, reviewLogs: Array<object> }}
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
    .filter((d) => d && typeof d === 'object' && d.id && d.name)
    .map((d) => ({
      id: String(d.id),
      name: String(d.name),
      description: String(d.description || ''),
      color: String(d.color || '#4f46e5'),
      createdAt: d.createdAt || new Date().toISOString(),
      updatedAt: d.updatedAt || new Date().toISOString()
    }));

  const deckIds = new Set(decks.map((d) => d.id));

  const cards = parsed.cards
    .filter((c) => c && typeof c === 'object' && c.id && c.deckId && c.front)
    .map((c) => ({
      id: String(c.id),
      deckId: String(c.deckId),
      type: c.type === 'cloze' ? 'cloze' : 'basic',
      front: String(c.front),
      back: String(c.back || ''),
      frontImage: c.frontImage ? String(c.frontImage) : null,
      backImage: c.backImage ? String(c.backImage) : null,
      tags: Array.isArray(c.tags) ? c.tags.map((t) => String(t).trim()).filter(Boolean) : [],
      repetitions: Number(c.repetitions) || 0,
      interval: Number(c.interval) || 0,
      easeFactor: Number(c.easeFactor) || 2.5,
      lapses: Number(c.lapses) || 0,
      dueDate: typeof c.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(c.dueDate) ? c.dueDate : today,
      lastReviewedAt: c.lastReviewedAt || null,
      createdAt: c.createdAt || new Date().toISOString(),
      updatedAt: c.updatedAt || new Date().toISOString()
    }))
    .filter((c) => deckIds.has(c.deckId));

  const reviewLogs = Array.isArray(parsed.reviewLogs)
    ? parsed.reviewLogs
        .filter((l) => l && typeof l === 'object' && l.id && l.cardId && l.dateKey)
        .map((l) => ({
          id: String(l.id),
          cardId: String(l.cardId),
          deckId: l.deckId ? String(l.deckId) : '',
          rating: Number(l.rating) || 3,
          dateKey: String(l.dateKey),
          reviewedAt: l.reviewedAt || new Date().toISOString()
        }))
    : [];

  return { decks, cards, reviewLogs };
}

/**
 * Computes the resulting collections after importing a validated payload in `merge` or `replace` mode.
 * Pure helper for deterministic testing and IndexedDB execution.
 * @param {{ decks: Array<object>, cards: Array<object>, reviewLogs: Array<object> }} existing
 * @param {{ decks: Array<object>, cards: Array<object>, reviewLogs: Array<object> }} incoming
 * @param {'merge'|'replace'} [mode]
 * @returns {{ decks: Array<object>, cards: Array<object>, reviewLogs: Array<object>, stats: { decksAdded: number, cardsAdded: number, cardsUpdated: number, logsAdded: number } }}
 */
export function planImportMerge(existing, incoming, mode = 'merge') {
  if (mode === 'replace') {
    return {
      decks: [...incoming.decks],
      cards: [...incoming.cards],
      reviewLogs: [...incoming.reviewLogs],
      stats: {
        decksAdded: incoming.decks.length,
        cardsAdded: incoming.cards.length,
        cardsUpdated: 0,
        logsAdded: incoming.reviewLogs.length
      }
    };
  }

  const deckMap = new Map((existing.decks || []).map((d) => [d.id, d]));
  const cardMap = new Map((existing.cards || []).map((c) => [c.id, c]));
  const logMap = new Map((existing.reviewLogs || []).map((l) => [l.id, l]));

  let decksAdded = 0;
  for (const d of incoming.decks) {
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
  for (const c of incoming.cards) {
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
    if (!logMap.has(l.id)) {
      logsAdded++;
      logMap.set(l.id, l);
    }
  }

  return {
    decks: Array.from(deckMap.values()),
    cards: Array.from(cardMap.values()),
    reviewLogs: Array.from(logMap.values()),
    stats: { decksAdded, cardsAdded, cardsUpdated, logsAdded }
  };
}
