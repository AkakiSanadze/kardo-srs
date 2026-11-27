import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BACKUP_FORMAT,
  createBackupPayload,
  validateBackupPayload,
  planImportMerge
} from '../js/backup.js';
import { buildCardRecord, AI_SAMPLE_CARDS_KA, AI_SAMPLE_CARDS_EN } from '../js/db.js';
import { hasClozeSyntax } from '../js/markdown.js';

test('createBackupPayload and validateBackupPayload round-trip cleanly', () => {
  const payload = createBackupPayload(
    {
      decks: [{ id: 'd1', name: 'JS', color: '#4f46e5' }],
      cards: [
        { id: 'c1', deckId: 'd1', front: 'Q', back: 'A', dueDate: '2026-11-25' },
        { id: 'orphan', deckId: 'missing-deck', front: 'X', back: 'Y' }
      ],
      reviewLogs: [
        { id: 'l1', cardId: 'c1', rating: 3, dateKey: '2026-11-25' },
        { id: 'l_orphan', cardId: 'orphan', rating: 3, dateKey: '2026-11-25' }
      ]
    },
    { scope: 'all' }
  );

  assert.equal(payload.app, BACKUP_FORMAT);
  const normalized = validateBackupPayload(JSON.stringify(payload));
  assert.equal(normalized.decks.length, 1);
  // Orphan card without matching deck and orphan log without matching card must be filtered out
  assert.equal(normalized.cards.length, 1);
  assert.equal(normalized.reviewLogs.length, 1);
  assert.equal(normalized.reviewLogs[0].id, 'l1');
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

  const replaced = planImportMerge(
    {
      ...existing,
      deletedIds: { c_old_deleted: '2026-11-21T00:00:00Z' }
    },
    { decks: [incoming.decks[1]], cards: [incoming.cards[1]], reviewLogs: [] },
    'replace',
    '2026-11-26T00:00:00Z'
  );
  assert.equal(replaced.decks.length, 1);
  assert.equal(replaced.decks[0].id, 'd2');
  assert.equal(replaced.cards.length, 1);
  assert.equal(replaced.reviewLogs.length, 0);
  // Replaced-away items are tombstoned so cloud sync doesn't resurrect them
  assert.equal(replaced.deletedIds.d1, '2026-11-26T00:00:00Z');
  assert.equal(replaced.deletedIds.c1, '2026-11-26T00:00:00Z');
  assert.equal(replaced.deletedIds.d2, undefined);
  assert.equal(replaced.deletedIds.c2, undefined);
});

test('planImportMerge merge mode clears tombstones and bumps updatedAt for restored items', () => {
  const existing = {
    decks: [],
    cards: [],
    reviewLogs: [],
    deletedIds: { d1: '2026-11-24T00:00:00Z', c1: '2026-11-24T00:00:00Z' }
  };
  const incoming = {
    decks: [{ id: 'd1', name: 'Restored Deck', updatedAt: '2026-11-20T00:00:00Z' }],
    cards: [{ id: 'c1', deckId: 'd1', front: 'Restored Q', updatedAt: '2026-11-20T00:00:00Z' }],
    reviewLogs: []
  };

  const merged = planImportMerge(existing, incoming, 'merge', '2026-11-27T00:00:00Z');
  assert.equal(merged.deletedIds.d1, undefined);
  assert.equal(merged.deletedIds.c1, undefined);
  assert.equal(merged.decks[0].updatedAt, '2026-11-27T00:00:00Z');
  assert.equal(merged.cards[0].updatedAt, '2026-11-27T00:00:00Z');
});

test('buildCardRecord creates new cards, preserves SM-2 on edit, allows clearing images, and validates required fields', () => {
  const created = buildCardRecord(
    {
      deckId: 'd1',
      type: 'cloze',
      front: '  Capital is {{Tbilisi}}  ',
      back: '  Georgia  ',
      frontImage: 'data:image/webp;base64,AAA',
      backImage: null,
      tags: [' geo ', '', 'capitals']
    },
    null,
    { now: '2026-11-25T18:00:00.000Z', today: '2026-11-25', generateCardId: () => 'card_1' }
  );

  assert.equal(created.id, 'card_1');
  assert.equal(created.deckId, 'd1');
  assert.equal(created.type, 'cloze');
  assert.equal(created.front, 'Capital is {{Tbilisi}}');
  assert.equal(created.back, 'Georgia');
  assert.equal(created.frontImage, 'data:image/webp;base64,AAA');
  assert.equal(created.backImage, null);
  assert.deepEqual(created.tags, ['geo', 'capitals']);
  assert.equal(created.repetitions, 0);
  assert.equal(created.dueDate, '2026-11-25');

  // Editing an existing card preserves SM-2 stats and allows explicitly removing frontImage with null
  const existing = {
    ...created,
    repetitions: 3,
    interval: 15,
    easeFactor: 2.6,
    lapses: 1,
    dueDate: '2026-12-10',
    lastReviewedAt: '2026-11-25T18:05:00.000Z'
  };
  const edited = buildCardRecord(
    {
      id: existing.id,
      deckId: 'd1',
      type: 'basic',
      front: 'Updated Q',
      back: 'Updated A',
      frontImage: null,
      backImage: undefined,
      tags: ['updated']
    },
    existing,
    { now: '2026-11-25T19:00:00.000Z', today: '2026-11-25' }
  );

  assert.equal(edited.repetitions, 3);
  assert.equal(edited.interval, 15);
  assert.equal(edited.easeFactor, 2.6);
  assert.equal(edited.frontImage, null);
  assert.equal(edited.backImage, null);
  assert.equal(edited.updatedAt, '2026-11-25T19:00:00.000Z');

  assert.throws(() => buildCardRecord({ deckId: '', front: 'Q' }), /DECK_REQUIRED/);
  assert.throws(() => buildCardRecord({ deckId: 'd1', front: '   ' }), /FRONT_REQUIRED/);
});

test('AI sample deck contains 50 valid KA and EN cards covering Basic, Cloze, and Code', () => {
  assert.equal(AI_SAMPLE_CARDS_KA.length, 50);
  assert.equal(AI_SAMPLE_CARDS_EN.length, 50);

  for (const list of [AI_SAMPLE_CARDS_KA, AI_SAMPLE_CARDS_EN]) {
    for (const card of list) {
      assert.ok(card.front && card.front.trim().length > 0);
      assert.ok(card.back && card.back.trim().length > 0);
      assert.ok(Array.isArray(card.tags) && card.tags.length > 0);
      if (card.type === 'cloze') {
        assert.equal(hasClozeSyntax(card.front), true, `Missing cloze syntax in: ${card.front}`);
      }
    }
  }
});
