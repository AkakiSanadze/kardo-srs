import test from 'node:test';
import assert from 'node:assert/strict';

import { planSyncMerge, validateBackupPayload } from '../js/backup.js';
import { verifyBearerToken } from '../api/sync.js';

test('planSyncMerge merges concurrent edits keeping newer updatedAt and non-conflicting additions', () => {
  const base = {
    decks: [{ id: 'd1', name: 'JS', createdAt: '2026-11-20T00:00:00Z', updatedAt: '2026-11-20T00:00:00Z' }],
    cards: [
      { id: 'c1', deckId: 'd1', front: 'Q1 old', back: 'A1', createdAt: '2026-11-20T00:00:00Z', updatedAt: '2026-11-20T00:00:00Z' },
      { id: 'c2', deckId: 'd1', front: 'Q2 from web', back: 'A2', createdAt: '2026-11-21T00:00:00Z', updatedAt: '2026-11-21T00:00:00Z' }
    ],
    reviewLogs: [{ id: 'l1', cardId: 'c1', rating: 3, dateKey: '2026-11-21', reviewedAt: '2026-11-21T10:00:00Z' }],
    deletedIds: {}
  };

  const incoming = {
    decks: [
      { id: 'd1', name: 'JS', createdAt: '2026-11-20T00:00:00Z', updatedAt: '2026-11-20T00:00:00Z' },
      { id: 'd2', name: 'Telegram Deck', createdAt: '2026-11-25T10:00:00Z', updatedAt: '2026-11-25T10:00:00Z' }
    ],
    cards: [
      { id: 'c1', deckId: 'd1', front: 'Q1 updated via Hermes', back: 'A1', createdAt: '2026-11-20T00:00:00Z', updatedAt: '2026-11-25T12:00:00Z' },
      { id: 'c3', deckId: 'd2', front: 'Q3 from Telegram', back: 'A3', createdAt: '2026-11-25T10:05:00Z', updatedAt: '2026-11-25T10:05:00Z' }
    ],
    reviewLogs: [
      { id: 'l2', cardId: 'c1', rating: 4, dateKey: '2026-11-25', reviewedAt: '2026-11-25T12:00:00Z' }
    ],
    deletedIds: {}
  };

  const merged = planSyncMerge(base, incoming);
  assert.equal(merged.decks.length, 2);
  assert.equal(merged.cards.length, 3);
  assert.equal(merged.cards.find((c) => c.id === 'c1').front, 'Q1 updated via Hermes');
  assert.equal(merged.reviewLogs.length, 2);
});

test('planSyncMerge respects deletedIds tombstones and prevents resurrection', () => {
  const base = {
    decks: [{ id: 'd1', name: 'JS', updatedAt: '2026-11-20T00:00:00Z' }],
    cards: [
      { id: 'c1', deckId: 'd1', front: 'Still here', back: 'A', updatedAt: '2026-11-20T00:00:00Z' },
      { id: 'c2', deckId: 'd1', front: 'Deleted elsewhere', back: 'B', updatedAt: '2026-11-20T00:00:00Z' }
    ],
    reviewLogs: [
      { id: 'l1', cardId: 'c1', rating: 3, dateKey: '2026-11-25', reviewedAt: '2026-11-25T10:00:00Z' },
      { id: 'l2', cardId: 'c2', rating: 3, dateKey: '2026-11-25', reviewedAt: '2026-11-25T10:00:00Z' },
      { id: 'l_undone', cardId: 'c1', rating: 1, dateKey: '2026-11-25', reviewedAt: '2026-11-25T10:01:00Z' }
    ],
    deletedIds: {}
  };

  const incoming = {
    decks: [{ id: 'd1', name: 'JS', updatedAt: '2026-11-20T00:00:00Z' }],
    cards: [{ id: 'c1', deckId: 'd1', front: 'Still here', back: 'A', updatedAt: '2026-11-20T00:00:00Z' }],
    reviewLogs: [],
    deletedIds: {
      c2: '2026-11-25T11:00:00Z',
      l_undone: '2026-11-25T11:00:00Z'
    }
  };

  const merged = planSyncMerge(base, incoming);
  assert.equal(merged.cards.length, 1);
  assert.equal(merged.cards[0].id, 'c1');
  assert.equal(merged.reviewLogs.length, 1);
  assert.equal(merged.reviewLogs[0].id, 'l1');
});

test('validateBackupPayload preserves valid deletedIds tombstones', () => {
  const payload = validateBackupPayload({
    decks: [],
    cards: [],
    reviewLogs: [],
    deletedIds: { c1: '2026-11-25T12:00:00Z', bad: 123 }
  });
  assert.deepEqual(payload.deletedIds, { c1: '2026-11-25T12:00:00Z' });
});

test('verifyBearerToken enforces exact constant-time Bearer token matching', () => {
  assert.equal(verifyBearerToken('Bearer secret-token-123', 'secret-token-123'), true);
  assert.equal(verifyBearerToken('bearer secret-token-123', 'secret-token-123'), true);
  assert.equal(verifyBearerToken('Bearer wrong-token-1234', 'secret-token-123'), false);
  assert.equal(verifyBearerToken('Bearer wrong', 'secret-token-123'), false);
  assert.equal(verifyBearerToken('Basic secret-token-123', 'secret-token-123'), false);
  assert.equal(verifyBearerToken(undefined, 'secret-token-123'), false);
  assert.equal(verifyBearerToken('Bearer anything', ''), false);
});
