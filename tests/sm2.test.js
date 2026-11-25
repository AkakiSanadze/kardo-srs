import test from 'node:test';
import assert from 'node:assert/strict';

import {
  RATINGS,
  toLocalDateKey,
  addLocalDays,
  isCardDue,
  isCardMastered,
  calculateSM2,
  previewIntervals,
  formatInterval
} from '../js/sm2.js';
import { applyRatingToSession } from '../js/views/studyView.js';

test('SM-2 Good rating follows 1d -> 6d -> interval * easeFactor progression', () => {
  const day0 = new Date(2026, 10, 25, 14, 0, 0);
  let card = { id: 'c1', repetitions: 0, interval: 0, easeFactor: 2.5, lapses: 0, dueDate: '2026-11-25' };

  const r1 = calculateSM2(card, RATINGS.GOOD, day0);
  assert.equal(r1.repetitions, 1);
  assert.equal(r1.interval, 1);
  assert.equal(r1.dueDate, '2026-11-26');

  const day1 = new Date(2026, 10, 26, 14, 0, 0);
  const r2 = calculateSM2({ ...card, ...r1 }, RATINGS.GOOD, day1);
  assert.equal(r2.repetitions, 2);
  assert.equal(r2.interval, 6);
  assert.equal(r2.dueDate, '2026-12-02');

  const day7 = new Date(2026, 11, 2, 14, 0, 0);
  const r3 = calculateSM2({ ...card, ...r2 }, RATINGS.GOOD, day7);
  assert.equal(r3.repetitions, 3);
  assert.equal(r3.interval, 15);
  assert.equal(r3.dueDate, '2026-12-17');
});

test('SM-2 Again resets repetitions & interval, increments lapses, and floors easeFactor at 1.3', () => {
  const now = new Date(2026, 10, 25, 20, 0, 0);
  const card = { repetitions: 4, interval: 20, easeFactor: 1.35, lapses: 1 };

  const res = calculateSM2(card, RATINGS.AGAIN, now);
  assert.equal(res.repetitions, 0);
  assert.equal(res.interval, 0);
  assert.equal(res.lapses, 2);
  assert.equal(res.easeFactor, 1.3);
  assert.equal(res.dueDate, '2026-11-25');
});

test('SM-2 Hard decreases easeFactor and Easy increases easeFactor & interval', () => {
  const now = new Date(2026, 10, 25, 12, 0, 0);
  const card = { repetitions: 2, interval: 10, easeFactor: 2.5, lapses: 0 };

  const hard = calculateSM2(card, RATINGS.HARD, now);
  assert.equal(hard.easeFactor, 2.35);
  assert.equal(hard.interval, 12);

  const easy = calculateSM2(card, RATINGS.EASY, now);
  assert.equal(easy.easeFactor, 2.65);
  assert.equal(easy.interval, 33);
  assert.equal(isCardMastered(easy), true);
});

test('Timezone-safe local calendar date keys avoid UTC midnight drift', () => {
  // 00:30 local time and 23:30 local time on the same local date must share the same dateKey
  const earlyMorning = new Date(2026, 10, 25, 0, 30, 0);
  const lateNight = new Date(2026, 10, 25, 23, 30, 0);

  assert.equal(toLocalDateKey(earlyMorning), '2026-11-25');
  assert.equal(toLocalDateKey(lateNight), '2026-11-25');
  assert.equal(toLocalDateKey(addLocalDays(earlyMorning, 1)), '2026-11-26');

  const cardDueTomorrow = { dueDate: '2026-11-26' };
  assert.equal(isCardDue(cardDueTomorrow, lateNight), false);
  assert.equal(isCardDue(cardDueTomorrow, new Date(2026, 10, 26, 0, 5, 0)), true);
});

test('previewIntervals and formatInterval return expected KA/EN labels', () => {
  const card = { repetitions: 0, interval: 0, easeFactor: 2.5 };
  const p = previewIntervals(card, new Date(2026, 10, 25, 10, 0, 0));
  assert.deepEqual(p, { 1: 0, 2: 1, 3: 1, 4: 4 });

  assert.equal(formatInterval(0, 'ka'), '< 10 წთ');
  assert.equal(formatInterval(1, 'ka'), '1 დღე');
  assert.equal(formatInterval(14, 'ka'), '2 კვირა');
  assert.equal(formatInterval(60, 'en'), '2mo');
});

test('applyRatingToSession re-queues Again cards to tail and removes Good cards', () => {
  const now = new Date(2026, 10, 25, 15, 0, 0);
  const session = {
    queue: [
      { id: 'c1', repetitions: 0, interval: 0, easeFactor: 2.5, lapses: 0 },
      { id: 'c2', repetitions: 0, interval: 0, easeFactor: 2.5, lapses: 0 }
    ],
    initialCount: 2,
    completedCount: 0,
    revealed: true,
    undoStack: []
  };

  const first = applyRatingToSession(session, RATINGS.AGAIN, now);
  assert.equal(first.wasRequeued, true);
  assert.equal(first.previousCard.id, 'c1');
  assert.equal(session.queue.length, 2);
  assert.equal(session.queue[0].id, 'c2');
  assert.equal(session.queue[1].id, 'c1');
  assert.equal(session.completedCount, 0);

  const second = applyRatingToSession(session, RATINGS.GOOD, now);
  assert.equal(second.wasRequeued, false);
  assert.equal(session.queue.length, 1);
  assert.equal(session.completedCount, 1);
});
