import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BACKUP_FORMAT,
  createBackupPayload,
  validateBackupPayload,
  planImportMerge
} from '../js/backup.js';

test('createBackupPayload and validateBackupPayload round-trip cleanly', () => {
  const payload = createBackupPayload(
    {
      decks: [{ id: 'd1', name: 'JS', color: '#4f46e5' }],
      cards: [
        { id: 'c1', deckId: 'd1', front: 'Q', back: 'A', dueDate: '2026-11-25' },
        { id: 'orphan', deckId: 'missing-deck', front: 'X', back: 'Y' }
      ],
      reviewLogs: [{ id: 'l1', cardId: 'c1', rating: 3, dateKey: '2026-11-25' }]
    },
    { scope: 'all' }
  );

  assert.equal(payload.app, BACKUP_FORMAT);
  const normalized = validateBackupPayload(JSON.stringify(payload));
  assert.equal(normalized.decks.length, 1);
  // Orphan card without matching deck must be filtered out
  assert.equal(normalized.cards.length, 1);
  assert.equal(normalized.reviewLogs.length, 1);
});

test('validateBackupPayload rejects malformed JSON and wrong format', () => {
  assert.throws(() => validateBackupPayload('{bad json'), /INVALID_JSON/);
  assert.throws(() => validateBackupPayload('[]'), /INVALID_FORMAT/);
  assert.throws(() => validateBackupPayload({ app: 'other-app', decks: [], cards: [] }), /UNSUPPORTED_APP/);
  assert.throws(() => validateBackupPayload({ app: BACKUP_FORMAT }), /MISSING_COLLECTIONS/);
});

test('planImportMerge merges without duplicates and updates newer cards; replace overwrites all', () => {
  const existing = {
    decks: [{ id: 'd1', name: 'Deck 1', updatedAt: '2026-11-20T00:00:00Z' }],
    cards: [{ id: 'c1', deckId: 'd1', front: 'Old', back: 'A', updatedAt: '2026-11-20T00:00:00Z' }],
    reviewLogs: [{ id: 'l1', cardId: 'c1', rating: 3, dateKey: '2026-11-20' }]
  };

  const incoming = {
    decks: [
      { id: 'd1', name: 'Deck 1', updatedAt: '2026-11-20T00:00:00Z' },
      { id: 'd2', name: 'Deck 2', updatedAt: '2026-11-25T00:00:00Z' }
    ],
    cards: [
      { id: 'c1', deckId: 'd1', front: 'Newer', back: 'A', updatedAt: '2026-11-25T00:00:00Z' },
      { id: 'c2', deckId: 'd2', front: 'Second', back: 'B', updatedAt: '2026-11-25T00:00:00Z' }
    ],
    reviewLogs: [
      { id: 'l1', cardId: 'c1', rating: 3, dateKey: '2026-11-20' },
      { id: 'l2', cardId: 'c1', rating: 4, dateKey: '2026-11-25' }
    ]
  };

  const merged = planImportMerge(existing, incoming, 'merge');
  assert.equal(merged.decks.length, 2);
  assert.equal(merged.cards.length, 2);
  assert.equal(merged.cards.find((c) => c.id === 'c1').front, 'Newer');
  assert.equal(merged.reviewLogs.length, 2);
  assert.deepEqual(merged.stats, {
    decksAdded: 1,
    cardsAdded: 1,
    cardsUpdated: 1,
    logsAdded: 1
  });

  const replaced = planImportMerge(existing, { decks: [incoming.decks[1]], cards: [incoming.cards[1]], reviewLogs: [] }, 'replace');
  assert.equal(replaced.decks.length, 1);
  assert.equal(replaced.decks[0].id, 'd2');
  assert.equal(replaced.cards.length, 1);
  assert.equal(replaced.reviewLogs.length, 0);
});
