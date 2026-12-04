import { wordOutlineLevel } from './wordStyles';

export const wordFieldSelector = 'span[data-word-field]';
export const wordBookmarkStart = 'data-word-bookmark-start';
export const wordBookmarkEnd = 'data-word-bookmark-end';
export const wordBookmarkKey = 'data-word-bookmark-key';
export const wordBookmarkSelector = `span[${wordBookmarkStart}],span[${wordBookmarkEnd}]`;
export const unresolvedWordReference = '错误！未找到引用源。';

export const wordNumberFormats = {
  ARABIC: '1, 2, 3', ROMAN: 'I, II, III', roman: 'i, ii, iii',
  ALPHABETIC: 'A, B, C', alphabetic: 'a, b, c',
} as const;
export type WordNumberFormat = keyof typeof wordNumberFormats;

export type WordField = {
  kind: 'seq';
  name: string;
  format: WordNumberFormat;
  reset?: number;
  chapter?: number;
  repeat?: boolean;
} | {
  kind: 'ref' | 'page';
  name: string;
  link: boolean;
};

export interface WordBookmark {
  name: string;
  start: HTMLElement;
  end: HTMLElement;
}

export const wordBookmarkName = (name: unknown): name is string =>
  typeof name === 'string' && /^[\p{L}_][\p{L}\p{N}_]{0,39}$/u.test(name);
export const wordSequenceName = (name: unknown): name is string =>
  typeof name === 'string' && /^[\p{L}][\p{L}\p{N}_]{0,39}$/u.test(name);
const deleted = 'del[data-word-change],[data-word-block-change*=\'"kind":"del"\']';

export function readWordField(node: Element): WordField | undefined {
  const record = node.getAttribute('data-word-field');
  if (!record) return;
  try {
    const field: WordField = JSON.parse(record);
    if (field?.kind === 'seq' && wordSequenceName(field.name)) {
      const format = Object.hasOwn(wordNumberFormats, field.format) ? field.format : 'ARABIC';
      const reset = Number.isInteger(field.reset) && Math.abs(field.reset!) <= 9999999 ? field.reset : undefined;
      const chapter = Number.isInteger(field.chapter) && field.chapter! > 0 && field.chapter! <= 9 ? field.chapter : undefined;
      return { kind: 'seq', name: field.name, format, reset, chapter, repeat: field.repeat ? true : undefined };
    }
    if ((field?.kind === 'ref' || field?.kind === 'page') && wordBookmarkName(field.name))
      return { kind: field.kind, name: field.name, link: field.link === true };
  } catch {
    return;
  }
}

export function createWordField(field: WordField, value = '') {
  const span = document.createElement('span');
  span.setAttribute('data-word-field', JSON.stringify(field));
  span.contentEditable = 'false';
  span.textContent = value;
  if (field.kind !== 'seq' && field.link) {
    span.setAttribute('data-word-field-link', '');
    span.setAttribute('role', 'link');
    span.tabIndex = 0;
  }
  return span;
}

export function createWordBookmark(name: string, end: boolean, key?: string | null) {
  const marker = document.createElement('span');
  marker.setAttribute(end ? wordBookmarkEnd : wordBookmarkStart, name);
  if (key && /^[a-z\d-]{1,50}$/i.test(key)) marker.setAttribute(wordBookmarkKey, key);
  marker.setAttribute('aria-hidden', 'true');
  marker.contentEditable = 'false';
  // An empty non-editable element makes Blink insert a line break on paste.
  const placeholder = document.createElement('i');
  placeholder.setAttribute('aria-hidden', 'true');
  marker.append(placeholder);
  return marker;
}

export function wordBookmarks(root: HTMLElement, includeDeleted = false) {
  const pairs = new Map<string, WordBookmark>();
  const starts = new Map<string, HTMLElement>();
  for (const node of Array.from(root.querySelectorAll<HTMLElement>(wordBookmarkSelector))) {
    if (!includeDeleted && node.closest(deleted)) continue;
    const name = node.getAttribute(wordBookmarkStart) ?? node.getAttribute(wordBookmarkEnd);
    if (!wordBookmarkName(name)) continue;
    const key = name.toLowerCase();
    const identity = key + ':' + (node.getAttribute(wordBookmarkKey) || '');
    if (node.hasAttribute(wordBookmarkStart)) starts.set(identity, node);
    else {
      const start = starts.get(identity);
      if (start && !pairs.has(key)) pairs.set(key, { name, start, end: node });
      starts.delete(identity);
    }
  }
  return pairs;
}

export function wordBookmarkRange(bookmark: WordBookmark) {
  const range = bookmark.start.ownerDocument.createRange();
  range.setStartAfter(bookmark.start);
  range.setEndBefore(bookmark.end);
  return range;
}

export function rekeyWordBookmarks(fragment: HTMLElement, destination: HTMLElement) {
  const markers = Array.from(fragment.querySelectorAll<HTMLElement>(wordBookmarkSelector));
  if (!markers.length) return;
  const pairs = wordBookmarks(fragment, true);
  const pairedMarkers = new Set<HTMLElement>();
  const reserved = new Set(Array.from(destination.querySelectorAll(wordBookmarkSelector), node =>
    (node.getAttribute(wordBookmarkStart) ?? node.getAttribute(wordBookmarkEnd) ?? '').toLowerCase()));
  const copiedNames = new Set(pairs.keys());
  const renamed = new Map<string, string>();
  for (const [key, { name, start, end }] of pairs) {
    pairedMarkers.add(start).add(end);
    if (!reserved.has(key)) continue;
    let number = 2;
    let replacement: string;
    do {
      const suffix = '_' + number++;
      replacement = Array.from(name).slice(0, 40 - suffix.length).join('') + suffix;
    } while (reserved.has(replacement.toLowerCase()) || copiedNames.has(replacement.toLowerCase()));
    reserved.add(replacement.toLowerCase());
    renamed.set(key, replacement);
    start.setAttribute(wordBookmarkStart, replacement);
    end.setAttribute(wordBookmarkEnd, replacement);
  }
  for (const marker of markers) {
    if (!pairedMarkers.has(marker)) marker.remove();
  }
  if (!renamed.size) return;
  fragment.querySelectorAll(wordFieldSelector).forEach(node => {
    const field = readWordField(node);
    if (!field || field.kind === 'seq') return;
    const name = renamed.get(field.name.toLowerCase());
    if (name) node.setAttribute('data-word-field', JSON.stringify({ ...field, name }));
  });
}

export function wordCaptionFields(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLElement>('p ' + wordFieldSelector)).flatMap(node => {
    const field = readWordField(node);
    const paragraph = node.closest<HTMLElement>('p');
    if (!paragraph || node.closest(deleted) || field?.kind !== 'seq' || field.repeat) return [];
    // Inline SEQ fields outside the Caption style are often list identifiers.
    const prefix = paragraph.ownerDocument.createRange();
    prefix.selectNodeContents(paragraph);
    prefix.setEndBefore(node);
    if (paragraph.dataset.wordStyle !== 'Caption' && !prefix.toString().trim().toLowerCase().endsWith(field.name.toLowerCase()))
      return [];
    return [{ field: node, paragraph, label: field.name }];
  });
}

function displayNumber(n: number, format: WordNumberFormat) {
  if (n < 1 || format === 'ARABIC') return String(n);
  if (format.toLowerCase() === 'alphabetic') {
    let out = '';
    for (let number = n; number > 0; number = Math.floor((number - 1) / 26))
      out = String.fromCharCode(65 + ((number - 1) % 26)) + out;
    return format === 'ALPHABETIC' ? out : out.toLowerCase();
  }
  if (n >= 4000) return String(n);
  const symbols: [number, string][] = [[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],[50,'L'],[40,'XL'],
    [10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']];
  let out = '';
  for (const [amount, token] of symbols)
    while (n >= amount) { n -= amount; out += token; }
  return format === 'ROMAN' ? out : out.toLowerCase();
}

/** Refresh cached field results. A missing layout measurement leaves PAGEREF
 * caches intact until the editor measures the visible document. */
export function refreshWordFields(root: HTMLElement, pageFor?: (bookmark: HTMLElement) => number | undefined) {
  const fields: { node: HTMLElement; field: WordField }[] = [];
  for (const node of Array.from(root.querySelectorAll<HTMLElement>(wordFieldSelector))) {
    const field = readWordField(node);
    if (field && !node.closest(deleted)) fields.push({ node, field });
  }
  if (!fields.length) return false;
  let changed = false;
  function setText(node: HTMLElement, text: string) {
    if (node.textContent !== text) { node.textContent = text; changed = true; }
  }

  const counts = new Map<string, { number: number; heading?: HTMLElement }>();
  const chapterLevels = new Set(fields.flatMap(({field}) => field.kind === 'seq' && field.chapter ? [field.chapter] : []));
  const headings = chapterLevels.size ? Array.from(root.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6,[data-word-outline]'))
    .filter(node => !node.closest(deleted) && chapterLevels.has(wordOutlineLevel(node))) : [];
  const preceding = new Map<number, HTMLElement>();
  let index = 0;
  for (const { node, field } of fields) {
    if (field.kind !== 'seq') continue;
    while (index < headings.length && headings[index].compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) {
      const heading = headings[index++];
      preceding.set(wordOutlineLevel(heading), heading);
    }
    const key = field.name.toLowerCase();
    const previous = counts.get(key);
    const heading = field.chapter ? preceding.get(field.chapter) : previous?.heading;
    const number = previous?.heading === heading ? previous?.number ?? 0 : 0;
    const next = field.reset ?? (field.repeat ? number : number + 1);
    counts.set(key, { number: next, heading });
    setText(node, displayNumber(next, field.format));
  }

  if (!fields.some(({field}) => field.kind !== 'seq')) return changed;
  const bookmarks = wordBookmarks(root);
  const stack = new Set<string>();
  const memo = new Map<string, string>();
  function textFor(name: string) {
    const cached = memo.get(name);
    if (cached !== undefined) return cached;
    const anchor = bookmarks.get(name);
    if (!anchor || stack.has(name) || stack.size >= 40) return unresolvedWordReference;
    stack.add(name);
    const content = wordBookmarkRange(anchor).cloneContents();
    content.querySelectorAll(deleted).forEach(node => node.remove());
    for (const child of Array.from(content.querySelectorAll<HTMLElement>(wordFieldSelector))) {
      const field = readWordField(child);
      if (field?.kind === 'ref') child.textContent = textFor(field.name.toLowerCase());
      else if (field?.kind === 'page') {
        const target = bookmarks.get(field.name.toLowerCase());
        if (!target) child.textContent = unresolvedWordReference;
        else {
          const page = pageFor?.(target.start);
          if (page) child.textContent = String(page);
        }
      }
    }
    const result = content.textContent?.trim() || '';
    stack.delete(name);
    memo.set(name, result);
    return result;
  }
  for (const { node, field } of fields) {
    if (field.kind === 'ref') setText(node, textFor(field.name.toLowerCase()));
    else if (field.kind === 'page') {
      const bookmark = bookmarks.get(field.name.toLowerCase());
      const page = bookmark && pageFor?.(bookmark.start);
      if (!bookmark) setText(node, unresolvedWordReference);
      else if (page) setText(node, String(page));
    }
  }
  return changed;
}
