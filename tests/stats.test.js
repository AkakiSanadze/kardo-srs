import test from 'node:test';
import assert from 'node:assert/strict';

import { computeStats, computeCurrentStreak } from '../js/stats.js';

test('computeStats calculates currentStreak (today/yesterday), bestStreak, retention, and maturity', () => {
  const today = new Date(2026, 10, 25, 18, 0, 0);
  const cards = [
    { id: 'c1', repetitions: 0, interval: 0, lastReviewedAt: null }, // new
    { id: 'c2', repetitions: 2, interval: 6, lastReviewedAt: '2026-11-25T10:00:00Z' }, // learning
    { id: 'c3', repetitions: 5, interval: 25, lastReviewedAt: '2026-11-24T10:00:00Z' } // mastered
  ];

  const logs = [
    // Old 3-day streak in Oct
    { id: 'l1', cardId: 'c3', rating: 3, dateKey: '2026-10-01' },
    { id: 'l2', cardId: 'c3', rating: 3, dateKey: '2026-10-02' },
    { id: 'l3', cardId: 'c3', rating: 4, dateKey: '2026-10-03' },
    // Current 2-day streak (yesterday + today); l4=1 followed by retry l5=3 on same card/day
    { id: 'l4', cardId: 'c2', rating: 1, dateKey: '2026-11-24' },
    { id: 'l5', cardId: 'c2', rating: 3, dateKey: '2026-11-24' },
    { id: 'l6', cardId: 'c2', rating: 3, dateKey: '2026-11-25' }
  ];

  const stats = computeStats(cards, logs, today);
  assert.equal(stats.reviewedToday, 1);
  assert.equal(stats.currentStreak, 2);
  assert.equal(computeCurrentStreak(logs, today), 2);
  assert.equal(stats.bestStreak, 3);
  // Last 30 days: 2 unique (cardId, dateKey) outcomes -> 2026-11-24 failed (Again), 2026-11-25 passed -> 1/2 = 50%
  assert.equal(stats.retentionRate, 50);
  assert.deepEqual(stats.maturity, { new: 1, learning: 1, mastered: 1 });
  assert.equal(stats.heatmap.length, 112);
  assert.equal(stats.heatmap[stats.heatmap.length - 1].dateKey, '2026-11-25');
  assert.equal(stats.heatmap[stats.heatmap.length - 1].count, 1);
});

test('computeStats keeps currentStreak alive if studied yesterday but not yet today', () => {
  const today = new Date(2026, 10, 25, 9, 0, 0);
  const logs = [
    { id: 'l1', cardId: 'c1', rating: 3, dateKey: '2026-11-23' },
    { id: 'l2', cardId: 'c1', rating: 3, dateKey: '2026-11-24' }
  ];

  const stats = computeStats([], logs, today);
  assert.equal(stats.reviewedToday, 0);
  assert.equal(stats.currentStreak, 2);
});

test('computeStats resets currentStreak to 0 if last review was 2+ days ago', () => {
  const today = new Date(2026, 10, 25, 9, 0, 0);
  const logs = [{ id: 'l1', cardId: 'c1', rating: 3, dateKey: '2026-11-23' }];
  const stats = computeStats([], logs, today);
  assert.equal(stats.currentStreak, 0);
  assert.equal(stats.bestStreak, 1);
});
