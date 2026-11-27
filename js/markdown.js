/**
 * XSS-safe lightweight Markdown + Cloze deletion parser.
 * Escapes all raw HTML before transforming safe Markdown tokens.
 */

const ESCAPE_MAP = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
};

/**
 * Escapes HTML special characters to neutralize any injected markup.
 * @param {string} str
 * @returns {string}
 */
export function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (ch) => ESCAPE_MAP[ch]);
}

/**
 * Checks whether a card text contains Cloze syntax (`{{answer}}` or `{{answer::hint}}`).
 * @param {string} text
 * @returns {boolean}
 */
export function hasClozeSyntax(text) {
  return /\{\{.+?\}\}/.test(String(text ?? ''));
}

/**
 * Transforms Cloze tokens inside already-escaped text.
 * @param {string} escapedText
 * @param {boolean} revealed
 * @returns {string}
 */
function applyCloze(escapedText, revealed) {
  return escapedText.replace(/\{\{([\s\S]+?)\}\}/g, (_, inner) => {
    const parts = inner.split('::');
    const answer = parts[0]?.trim() || '';
    const hint = parts.slice(1).join('::').trim();

    if (revealed) {
      return `<span class="cloze cloze-revealed">${answer}</span>`;
    }
    const placeholder = hint ? `[ ${hint} ]` : '[ ... ]';
    return `<span class="cloze cloze-hidden" aria-label="Hidden answer">${placeholder}</span>`;
  });
}

/**
 * Formats inline Markdown tokens on already-escaped text.
 * @param {string} escapedLine
 * @param {object} options
 * @returns {string}
 */
function formatInline(escapedLine, { cloze = false, revealed = false } = {}) {
  const inlineCodeTokens = [];
  let text = escapedLine.replace(/`([^`]+)`/g, (_, code) => {
    const idx = inlineCodeTokens.length;
    inlineCodeTokens.push(`<code class="md-inline-code">${code}</code>`);
    return `\u0000ICODE${idx}\u0000`;
  });

  if (cloze) {
    text = applyCloze(text, revealed);
  }

  text = text
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/__(.+?)__/g, '<strong>$1</strong>')
    .replace(/(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)/g, '<em>$1</em>')
    .replace(/(?<!_)_(?!_)(.+?)(?<!_)_(?!_)/g, '<em>$1</em>');

  return text.replace(/\u0000ICODE(\d+)\u0000/g, (_, idx) => inlineCodeTokens[Number(idx)] || '');
}

/**
 * Renders safe HTML from Markdown (with optional Cloze rendering).
 * @param {string} rawText
 * @param {{ cloze?: boolean, revealed?: boolean }} [options]
 * @returns {string}
 */
export function renderMarkdown(rawText, options = {}) {
  const { cloze = false, revealed = false } = options;
  const source = String(rawText ?? '').replace(/\r\n?/g, '\n').trim();
  if (!source) return '';

  // Extract fenced code blocks before escaping/parsing surrounding blocks
  const codeBlocks = [];
  const withPlaceholders = source.replace(/```([^\n`]*)\n([\s\S]*?)```/g, (_, lang, code) => {
    const idx = codeBlocks.length;
    const safeLang = escapeHtml(lang.trim());
    const safeCode = escapeHtml(code.replace(/\n$/, ''));
    const langBadge = safeLang ? `<span class="code-lang">${safeLang}</span>` : '<span></span>';
    codeBlocks.push(
      `<div class="md-code-wrap">` +
        `<div class="md-code-header">${langBadge}<button type="button" class="copy-code-btn" data-copy-code="1">Copy</button></div>` +
        `<pre class="md-pre"><code>${safeCode}</code></pre>` +
      `</div>`
    );
    return `\n\u0000BLOCK${idx}\u0000\n`;
  });

  const lines = escapeHtml(withPlaceholders).split('\n');
  const out = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      out.push('</ul>');
      inList = false;
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();

    if (!trimmed) {
      closeList();
      continue;
    }

    const blockMatch = trimmed.match(/^\u0000BLOCK(\d+)\u0000$/);
    if (blockMatch) {
      closeList();
      out.push(codeBlocks[Number(blockMatch[1])] || '');
      continue;
    }

    if (trimmed.startsWith('### ')) {
      closeList();
      out.push(`<h4 class="md-h4">${formatInline(trimmed.slice(4), { cloze, revealed })}</h4>`);
      continue;
    }

    if (trimmed.startsWith('## ') || trimmed.startsWith('# ')) {
      closeList();
      const content = trimmed.startsWith('## ') ? trimmed.slice(3) : trimmed.slice(2);
      out.push(`<h3 class="md-h3">${formatInline(content, { cloze, revealed })}</h3>`);
      continue;
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      if (!inList) {
        out.push('<ul class="md-list">');
        inList = true;
      }
      const itemText = trimmed.replace(/^[-*•]\s+/, '');
      out.push(`<li>${formatInline(itemText, { cloze, revealed })}</li>`);
      continue;
    }

    closeList();
    out.push(`<p class="md-p">${formatInline(trimmed, { cloze, revealed })}</p>`);
  }

  closeList();
  return out.join('');
}

/**
 * Strips Cloze braces for plain-text previews in card lists.
 * @param {string} text
 * @returns {string}
 */
export function stripFormattingPreview(text) {
  return String(text ?? '')
    .replace(/```[\s\S]*?```/g, '[code]')
    .replace(/\{\{([\s\S]+?)\}\}/g, (_, inner) => `[${inner.split('::')[0].trim()}]`)
    .replace(/[*_`#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
