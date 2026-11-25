import test from 'node:test';
import assert from 'node:assert/strict';

import { parseBulkText } from '../js/importer.js';

test('parseBulkText parses ::, |, TSV, and standalone Cloze lines accurately', () => {
  const input = [
    '// Comment line ignored',
    '',
    'What is Closure? :: A function with lexical scope',
    'HTTP 404 | Not Found',
    'Event Loop\tHandles async callbacks',
    'Capital of Georgia is {{Tbilisi::city}}',
    '{{42}} is the answer :: Extra note after double colon',
    'Invalid single line without separator or cloze'
  ].join('\n');

  const { items, skipped } = parseBulkText(input);
  assert.equal(skipped, 1);
  assert.equal(items.length, 5);

  assert.deepEqual(items[0], {
    type: 'basic',
    front: 'What is Closure?',
    back: 'A function with lexical scope',
    tags: []
  });

  assert.deepEqual(items[1], {
    type: 'basic',
    front: 'HTTP 404',
    back: 'Not Found',
    tags: []
  });

  assert.deepEqual(items[2], {
    type: 'basic',
    front: 'Event Loop',
    back: 'Handles async callbacks',
    tags: []
  });

  assert.deepEqual(items[3], {
    type: 'cloze',
    front: 'Capital of Georgia is {{Tbilisi::city}}',
    back: '',
    tags: []
  });

  assert.deepEqual(items[4], {
    type: 'cloze',
    front: '{{42}} is the answer',
    back: 'Extra note after double colon',
    tags: []
  });
});

test('parseBulkText skips empty sides on :: or | lines', () => {
  const { items, skipped } = parseBulkText('OnlyFront ::\n| OnlyBack');
  assert.equal(items.length, 0);
  assert.equal(skipped, 2);
});
