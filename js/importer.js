/**
 * Bulk flashcard text parser (`::`, `|`, Tab/TSV, and Cloze auto-detection)
 * plus client-side image compression via <canvas>.
 */

import { hasClozeSyntax } from './markdown.js';

/**
 * Parses a block of text into normalized card drafts.
 * Supported per-line formats:
 * - Cloze line containing `{{answer}}` or `{{answer::hint}}` (optional `:: note` after?)
 *   Wait: if a line has `{{...}}` AND no ` | ` or `\t`, or if `front` contains `{{...}}` and separator `::` is NOT inside `{{...}}`:
 *   Let's handle `{{answer::hint}}` safely so `::` inside `{{...}}` doesn't split the card!
 * - `Front :: Back`
 * - `Front | Back`
 * - `Front\tBack` (TSV)
 *
 * @param {string} rawText
 * @returns {{ items: Array<{ type: 'basic'|'cloze', front: string, back: string, tags: string[] }>, skipped: number }}
 */
export function parseBulkText(rawText) {
  const lines = String(rawText ?? '').replace(/\r\n?/g, '\n').split('\n');
  const items = [];
  let skipped = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#//') || line.startsWith('//')) {
      continue;
    }

    // Extract optional trailing `#tag1 #tag2`? Keep it simple & predictable: don't strip `#` if it's markdown,
    // instead parse separators outside `{{...}}`.
    let separatorIndex = -1;
    let separatorLen = 0;

    // Mask `{{...}}` when searching for `::` so `{{ans::hint}}` is not treated as Front :: Back
    const masked = line.replace(/\{\{[\s\S]*?\}\}/g, (m) => '\u0000'.repeat(m.length));

    if (masked.includes('\t')) {
      separatorIndex = masked.indexOf('\t');
      separatorLen = 1;
    } else if (masked.includes('::')) {
      separatorIndex = masked.indexOf('::');
      separatorLen = 2;
    } else if (masked.includes(' | ')) {
      separatorIndex = masked.indexOf(' | ');
      separatorLen = 3;
    } else if (masked.includes('|')) {
      separatorIndex = masked.indexOf('|');
      separatorLen = 1;
    }

    if (separatorIndex !== -1) {
      const front = line.slice(0, separatorIndex).trim();
      const back = line.slice(separatorIndex + separatorLen).trim();
      if (!front || (!back && !hasClozeSyntax(front))) {
        skipped++;
        continue;
      }
      const isCloze = hasClozeSyntax(front);
      items.push({
        type: isCloze ? 'cloze' : 'basic',
        front,
        back,
        tags: []
      });
      continue;
    }

    // No separator: valid if it is a standalone Cloze card
    if (hasClozeSyntax(line)) {
      items.push({
        type: 'cloze',
        front: line,
        back: '',
        tags: []
      });
      continue;
    }

    skipped++;
  }

  return { items, skipped };
}

/**
 * Compresses an image File/Blob to a lightweight WebP/JPEG Data URL using <canvas>.
 * Browser-only helper.
 * @param {Blob|File} file
 * @param {{ maxDimension?: number, quality?: number }} [opts]
 * @returns {Promise<string>}
 */
export async function compressImage(file, { maxDimension = 1000, quality = 0.82 } = {}) {
  if (!file || !file.type?.startsWith('image/')) {
    throw new Error('Invalid image file');
  }

  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Failed to decode image'));
    el.src = dataUrl;
  });

  let { width, height } = img;
  if (width > maxDimension || height > maxDimension) {
    const ratio = Math.min(maxDimension / width, maxDimension / height);
    width = Math.max(1, Math.round(width * ratio));
    height = Math.max(1, Math.round(height * ratio));
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, width, height);

  const webp = canvas.toDataURL('image/webp', quality);
  if (webp.startsWith('data:image/webp')) {
    return webp;
  }
  return canvas.toDataURL('image/jpeg', quality);
}
