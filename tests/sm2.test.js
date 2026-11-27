import test from 'node:test';
import assert from 'node:assert/strict';

import {
  RATINGS,
  toLocalDateKey,
  addLocalDays,
  isCardNew,
  isCardDue,
  isReviewDue,
  isCardMastered,
  getCardMaturity,
  calculateSM2,
  previewIntervals,
  formatInterval
} from '../js/sm2.js';
import {
  createStudySession,
  completeTeachStep,
  applyQuizOutcomeToSession
} from '../js/views/studyView.js';

test('SM-2 Good rating follows 3d -> 6d -> interval * easeFactor progression', () => {
  const day0 = new Date(2026, 10, 25, 14, 0, 0);
  let card = { id: 'c1', repetitions: 0, interval: 0, easeFactor: 2.5, lapses: 0, dueDate: '2026-11-25', lastReviewedAt: null };

  const r1 = calculateSM2(card, RATINGS.GOOD, day0);
  assert.equal(r1.repetitions, 1);
  assert.equal(r1.interval, 3);
  assert.equal(r1.dueDate, '2026-11-28');

  const day3 = new Date(2026, 10, 28, 14, 0, 0);
  const r2 = calculateSM2({ ...card, ...r1 }, RATINGS.GOOD, day3);
  assert.equal(r2.repetitions, 2);
  assert.equal(r2.interval, 6);
  assert.equal(r2.dueDate, '2026-12-04');

  const day9 = new Date(2026, 11, 4, 14, 0, 0);
  const r3 = calculateSM2({ ...card, ...r2 }, RATINGS.GOOD, day9);
  assert.equal(r3.repetitions, 3);
  assert.equal(r3.interval, 15);
  assert.equal(r3.dueDate, '2026-12-19');
});

test('SM-2 Again does not penalize brand-new cards, but penalizes already-studied cards', () => {
  const now = new Date(2026, 10, 25, 20, 0, 0);
  const newCard = { repetitions: 0, interval: 0, easeFactor: 2.5, lapses: 0, lastReviewedAt: null };

  const newAgain = calculateSM2(newCard, RATINGS.AGAIN, now);
  assert.equal(newAgain.repetitions, 0);
  assert.equal(newAgain.interval, 0);
  assert.equal(newAgain.lapses, 0);
  assert.equal(newAgain.easeFactor, 2.5);

  const studiedCard = { repetitions: 4, interval: 20, easeFactor: 1.35, lapses: 1, lastReviewedAt: '2026-11-05T10:00:00Z' };
  const studiedAgain = calculateSM2(studiedCard, RATINGS.AGAIN, now);
  assert.equal(studiedAgain.repetitions, 0);
  assert.equal(studiedAgain.interval, 0);
  assert.equal(studiedAgain.lapses, 2);
  assert.equal(studiedAgain.easeFactor, 1.3);
  assert.equal(studiedAgain.dueDate, '2026-11-25');
});

test('SM-2 guarantees strictly increasing Hard < Good < Easy intervals across states', () => {
  const now = new Date(2026, 10, 25, 12, 0, 0);

  const newIntervals = previewIntervals({ repetitions: 0, interval: 0, easeFactor: 2.5 }, now);
  assert.deepEqual(newIntervals, { 1: 0, 2: 1, 3: 3, 4: 5 });

  const lowEaseCard = { repetitions: 2, interval: 10, easeFactor: 1.3, lapses: 0, lastReviewedAt: '2026-11-15T10:00:00Z' };
  const lowEasePreview = previewIntervals(lowEaseCard, now);
  assert.ok(lowEasePreview[2] < lowEasePreview[3]);
  assert.ok(lowEasePreview[3] < lowEasePreview[4]);

  const card = { repetitions: 2, interval: 10, easeFactor: 2.5, lapses: 0, lastReviewedAt: '2026-11-15T10:00:00Z' };
  const hard = calculateSM2(card, RATINGS.HARD, now);
  assert.equal(hard.easeFactor, 2.35);
  assert.equal(hard.interval, 12);

  const easy = calculateSM2(card, RATINGS.EASY, now);
  assert.equal(easy.easeFactor, 2.65);
  assert.equal(easy.interval, 33);
  assert.equal(isCardMastered(easy), true);
});

test('Card maturity and Review Due helpers separate New cards from Review Due cards', () => {
  const now = new Date(2026, 10, 25, 12, 0, 0);
  const newCard = { repetitions: 0, interval: 0, dueDate: '2026-11-25', lastReviewedAt: null };
  const dueLearning = { repetitions: 1, interval: 3, dueDate: '2026-11-25', lastReviewedAt: '2026-11-22T10:00:00Z' };
  const futureMastered = { repetitions: 5, interval: 30, dueDate: '2026-12-20', lastReviewedAt: '2026-11-20T10:00:00Z' };

  assert.equal(isCardNew(newCard), true);
  assert.equal(isReviewDue(newCard, now), false);
  assert.equal(getCardMaturity(newCard), 'new');

  assert.equal(isCardNew(dueLearning), false);
  assert.equal(isReviewDue(dueLearning, now), true);
  assert.equal(getCardMaturity(dueLearning), 'learning');

  assert.equal(isReviewDue(futureMastered, now), false);
  assert.equal(getCardMaturity(futureMastered), 'mastered');
});

test('Timezone-safe local calendar date keys avoid UTC midnight drift', () => {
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
  assert.deepEqual(p, { 1: 0, 2: 1, 3: 3, 4: 5 });

  assert.equal(formatInterval(0, 'ka'), '< 10 წთ');
  assert.equal(formatInterval(1, 'ka'), '1 დღე');
  assert.equal(formatInterval(14, 'ka'), '2 კვირა');
  assert.equal(formatInterval(60, 'en'), '2mo');
});

test('createStudySession puts Review Due cards first and orders New cards chronologically (1 -> 2 -> 3)', () => {
  const now = new Date(2026, 10, 25, 12, 0, 0);
  const cards = [
    { id: 'new2', deckId: 'd1', dueDate: '2026-11-25', repetitions: 0, lastReviewedAt: null, createdAt: '2026-11-25T10:02:00Z' },
    { id: 'due2', deckId: 'd1', dueDate: '2026-11-25', repetitions: 2, lastReviewedAt: '2026-11-20T10:00:00Z', createdAt: '2026-11-18T10:00:00Z' },
    { id: 'new1', deckId: 'd1', dueDate: '2026-11-25', repetitions: 0, lastReviewedAt: null, createdAt: '2026-11-25T10:01:00Z' },
    { id: 'due1', deckId: 'd1', dueDate: '2026-11-23', repetitions: 1, lastReviewedAt: '2026-11-22T10:00:00Z', createdAt: '2026-11-19T10:00:00Z' },
    { id: 'future', deckId: 'd1', dueDate: '2026-11-28', repetitions: 2, lastReviewedAt: '2026-11-24T10:00:00Z', createdAt: '2026-11-15T10:00:00Z' }
  ];

  const session = createStudySession(cards, { deckId: 'd1', mode: 'due', now });
  assert.deepEqual(
    session.queue.map((c) => c.id),
    ['due1', 'due2', 'new1', 'new2']
  );

  const practice = createStudySession(cards, { deckId: 'd1', mode: 'practice', shuffleFn: () => 0 });
  assert.equal(practice.queue.length, 5);
  assert.deepEqual(
    practice.queue.map((c) => c.id),
    ['due2', 'new1', 'due1', 'future', 'new2']
  );
});

test('createStudySession starts New cards in teach phase, quizzes them after, and auto-grades responses', () => {
  const now = new Date(2026, 10, 25, 15, 0, 0);
  const cards = [
    {
      id: 'c1',
      deckId: 'd1',
      type: 'cloze',
      front: 'Model error is {{Loss Function}}',
      back: 'Measures error',
      repetitions: 0,
      interval: 0,
      easeFactor: 2.5,
      lapses: 0,
      dueDate: '2026-11-25',
      lastReviewedAt: null,
      createdAt: '2026-11-25T10:00:00Z'
    },
    {
      id: 'c2',
      deckId: 'd1',
      type: 'cloze',
      front: 'Optimization is {{Gradient Descent}}',
      back: 'Minimizes loss',
      repetitions: 0,
      interval: 0,
      easeFactor: 2.5,
      lapses: 0,
      dueDate: '2026-11-25',
      lastReviewedAt: null,
      createdAt: '2026-11-25T10:01:00Z'
    }
  ];

  const session = createStudySession(cards, { deckId: 'd1', mode: 'due', now });
  assert.equal(session.current.card.id, 'c1');
  assert.equal(session.current.phase, 'teach');
  assert.equal(session.current.revealed, true);

  // Completing Teach moves c1 later in queue and presents c2 in teach phase
  completeTeachStep(session, cards);
  assert.equal(session.taughtIds.has('c1'), true);
  assert.equal(session.current.card.id, 'c2');
  assert.equal(session.current.phase, 'teach');

  completeTeachStep(session, cards);
  // Now c1 returns in quiz phase with 2 MC options
  assert.equal(session.current.card.id, 'c1');
  assert.equal(session.current.phase, 'quiz');
  assert.equal(session.current.options.length, 2);

  // Wrong answer auto-grades as AGAIN (1) and re-queues c1
  const wrong = applyQuizOutcomeToSession(session, { isCorrect: false, now });
  assert.equal(wrong.rating, RATINGS.AGAIN);
  assert.equal(wrong.wasRequeued, true);
  assert.equal(session.current.phase, 'result');
  assert.equal(session.completedCount, 0);
  assert.equal(session.failedIds.has('c1'), true);
});
