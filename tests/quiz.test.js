import test from 'node:test';
import assert from 'node:assert/strict';

import { RATINGS } from '../js/sm2.js';
import {
  extractClozeAnswers,
  extractQuizTarget,
  evaluateTypedAnswer,
  generateMultipleChoiceOptions,
  canTypeAnswer,
  computeAutoRating
} from '../js/quiz.js';

test('extractClozeAnswers and extractQuizTarget extract clean answers for Cloze and Basic cards', () => {
  const clozeCard = {
    id: 'c1',
    type: 'cloze',
    front: '{{Backpropagation::algorithm}} computes {{gradients}} backwards.'
  };
  assert.deepEqual(extractClozeAnswers(clozeCard.front), ['Backpropagation', 'gradients']);
  assert.equal(extractQuizTarget(clozeCard), 'Backpropagation · gradients');

  const basicCard = {
    id: 'c2',
    type: 'basic',
    front: 'What is **RAG**?',
    back: '- **Retrieval-Augmented Generation:** fetches external docs before generating.'
  };
  assert.equal(
    extractQuizTarget(basicCard),
    'Retrieval-Augmented Generation: fetches external docs before generating.'
  );
});

test('evaluateTypedAnswer supports case-insensitive, parentheticals, and minor typo tolerance', () => {
  assert.deepEqual(evaluateTypedAnswer('quantization', 'Quantization'), {
    isCorrect: true,
    isClose: false,
    outcome: 'exact'
  });

  // Parenthetical abbreviation / stripping
  assert.equal(evaluateTypedAnswer('CoT', 'Chain-of-Thought (CoT)').isCorrect, true);
  assert.equal(evaluateTypedAnswer('chain of thought', 'Chain-of-Thought (CoT)').isCorrect, true);

  // Minor typo on 5+ char term
  assert.deepEqual(evaluateTypedAnswer('Quantizaton', 'Quantization'), {
    isCorrect: true,
    isClose: true,
    outcome: 'close'
  });

  assert.deepEqual(evaluateTypedAnswer('Transformer', 'Quantization'), {
    isCorrect: false,
    isClose: false,
    outcome: 'wrong'
  });
});

test('generateMultipleChoiceOptions prioritizes same-deck/same-type distractors without duplicates', () => {
  const cards = [
    { id: 'c1', deckId: 'd1', type: 'cloze', front: 'A is {{Alpha}}', tags: ['ml'] },
    { id: 'c2', deckId: 'd1', type: 'cloze', front: 'B is {{Beta}}', tags: ['ml'] },
    { id: 'c3', deckId: 'd1', type: 'cloze', front: 'C is {{Gamma}}', tags: ['ml'] },
    { id: 'c4', deckId: 'd1', type: 'cloze', front: 'D is {{Delta}}', tags: ['llm'] },
    { id: 'c5', deckId: 'd2', type: 'basic', front: 'Other?', back: 'Other answer', tags: ['other'] }
  ];

  const options = generateMultipleChoiceOptions(cards[0], cards, { rng: () => 0.4 });
  assert.equal(options.length, 4);
  assert.equal(options.filter((o) => o.isCorrect).length, 1);
  assert.equal(options.find((o) => o.isCorrect).text, 'Alpha');
  assert.deepEqual(
    options.map((o) => o.key),
    ['A', 'B', 'C', 'D']
  );
  // Same-deck cloze distractors should be selected over cross-deck basic card
  assert.equal(options.some((o) => o.text === 'Other answer'), false);
});

test('canTypeAnswer and computeAutoRating grade responses automatically without manual day selection', () => {
  assert.equal(canTypeAnswer({ type: 'cloze', front: 'Term {{RAG}}' }), true);
  assert.equal(canTypeAnswer({ type: 'basic', back: 'Short answer' }), true);
  assert.equal(canTypeAnswer({ type: 'basic', back: 'A '.repeat(50) }), false);

  assert.equal(computeAutoRating({ isCorrect: false }), RATINGS.AGAIN);
  assert.equal(computeAutoRating({ isCorrect: true, isClose: true }), RATINGS.HARD);
  assert.equal(computeAutoRating({ isCorrect: true, failedInSession: true }), RATINGS.HARD);
  assert.equal(computeAutoRating({ isCorrect: true, isNewCard: true, answerMode: 'choice' }), RATINGS.GOOD);
  assert.equal(
    computeAutoRating({ isCorrect: true, isNewCard: false, answerMode: 'type', isClose: false }),
    RATINGS.EASY
  );
  assert.equal(
    computeAutoRating({ isCorrect: true, isNewCard: false, answerMode: 'choice', elapsedMs: 2500 }),
    RATINGS.EASY
  );
});
