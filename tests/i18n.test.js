import test from 'node:test';
import assert from 'node:assert/strict';

import { TRANSLATIONS, t } from '../js/i18n.js';
import { renderGuideView } from '../js/views/guideView.js';

test('KA and EN translation dictionaries have 100% key parity and non-empty values', () => {
  const kaKeys = Object.keys(TRANSLATIONS.ka).sort();
  const enKeys = Object.keys(TRANSLATIONS.en).sort();

  assert.deepEqual(kaKeys, enKeys);

  for (const key of kaKeys) {
    assert.equal(typeof TRANSLATIONS.ka[key], 'string');
    assert.ok(TRANSLATIONS.ka[key].length > 0, `Empty KA string for ${key}`);
    assert.equal(typeof TRANSLATIONS.en[key], 'string');
    assert.ok(TRANSLATIONS.en[key].length > 0, `Empty EN string for ${key}`);
  }
});

test('t() interpolates parameters in both languages', () => {
  assert.equal(t('ka', 'studyRemaining', { count: 7 }), 'დარჩა: 7');
  assert.equal(t('en', 'studyRemaining', { count: 7 }), 'Left: 7');
});

test('renderGuideView renders comprehensive KA and EN guide sections', () => {
  const container = { innerHTML: '', onclick: null };
  renderGuideView(container, { lang: 'ka', actions: {} });
  assert.equal(container.innerHTML.includes('Teach → Quiz → Auto-Schedule'), true);
  assert.equal(container.innerHTML.includes('Hermes Agent'), true);

  renderGuideView(container, { lang: 'en', actions: {} });
  assert.equal(container.innerHTML.includes('How Kardo Works'), true);
  assert.equal(container.innerHTML.includes('Keyboard Shortcuts'), true);
});
