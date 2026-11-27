import test from 'node:test';
import assert from 'node:assert/strict';

import { escapeHtml, hasClozeSyntax, renderMarkdown, stripFormattingPreview } from '../js/markdown.js';

test('escapeHtml & renderMarkdown neutralize XSS script and event-handler payloads', () => {
  const malicious = '<script>alert(1)</script> <img src=x onerror="alert(2)"> **safe**';
  const html = renderMarkdown(malicious);

  assert.equal(html.includes('<script>'), false);
  assert.equal(html.includes('<img'), false);
  assert.equal(html.includes('&lt;script&gt;'), true);
  assert.equal(html.includes('<strong>safe</strong>'), true);
  assert.equal(escapeHtml(`"a'&<>`), '&quot;a&#39;&amp;&lt;&gt;');
});

test('renderMarkdown handles fenced code blocks, inline code, headings, and lists', () => {
  const md = [
    '# Title',
    '- first `item`',
    '- second *item*',
    '```js',
    'const x = "<a>";',
    '```'
  ].join('\n');

  const html = renderMarkdown(md);
  assert.equal(html.includes('<h3 class="md-h3">Title</h3>'), true);
  assert.equal(html.includes('<ul class="md-list">'), true);
  assert.equal(html.includes('<code class="md-inline-code">item</code>'), true);
  assert.equal(html.includes('<em>item</em>'), true);
  assert.equal(html.includes('<span class="code-lang">js</span>'), true);
  assert.equal(html.includes('data-copy-code="1"'), true);
  assert.equal(html.includes('&lt;a&gt;'), true);
});

test('Cloze rendering hides answers with optional hints and reveals them on flip', () => {
  const text = 'Capital is {{Tbilisi::city}} and code is {{200}}.';
  assert.equal(hasClozeSyntax(text), true);
  assert.equal(hasClozeSyntax('Plain question'), false);

  const hidden = renderMarkdown(text, { cloze: true, revealed: false });
  assert.equal(hidden.includes('[ city ]'), true);
  assert.equal(hidden.includes('[ ... ]'), true);
  assert.equal(hidden.includes('Tbilisi'), false);
  assert.equal(hidden.includes('200'), false);

  const revealed = renderMarkdown(text, { cloze: true, revealed: true });
  assert.equal(revealed.includes('<span class="cloze cloze-revealed">Tbilisi</span>'), true);
  assert.equal(revealed.includes('<span class="cloze cloze-revealed">200</span>'), true);
});

test('stripFormattingPreview produces clean plain-text preview', () => {
  const preview = stripFormattingPreview('**Hello** `code` {{Tbilisi::city}} {{https://example.com::URL}}');
  assert.equal(preview, 'Hello code [Tbilisi] [https://example.com]');
});

test('renderMarkdown supports c++/c# and trailing spaces in fenced code blocks', () => {
  const md = '```c++  \n  int x = 1;\n```';
  const html = renderMarkdown(md);
  assert.equal(html.includes('<span class="code-lang">c++</span>'), true);
  assert.equal(html.includes('<pre class="md-pre"><code>  int x = 1;</code></pre>'), true);
});
