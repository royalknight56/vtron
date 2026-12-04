import { applyDirectWordParagraph, directWordParagraph, normalizeWordParagraph, type WordParagraphFormat } from './wordParagraph';
import { wordStyleId, wordStyleOf } from './wordStyles';
import { applyWordRunFormat, normalizeWordRunFormat, type WordRunFormat } from './wordRunFormat';

export const wordReviewLabels = {
  all: '所有标记', simple: '简单标记', final: '无标记', original: '原始状态',
} as const;
export type WordReviewView = keyof typeof wordReviewLabels;

export const wordRunChange = 'data-word-run-change';
export const wordParagraphChange = 'data-word-paragraph-change';
export const wordBreakChange = 'data-word-break-change';
export const wordBlockChange = 'data-word-block-change';
export const wordRevisionSelector = `[data-word-change],[${wordRunChange}],[${wordParagraphChange}],[${wordBreakChange}],[${wordBlockChange}]`;
export const wordRevisionBlock = 'p,h1,h2,h3,h4,h5,h6,pre,blockquote,div:not([data-word-section],[data-word-toc])';

export interface WordRevisionAuthor {
  author: string;
  date: string;
}
export interface WordRunChange extends WordRevisionAuthor {
  before: WordRunFormat;
}
export interface WordParagraphAppearance {
  style?: string;
  outline?: number;
  pageBreak?: boolean;
  format: WordParagraphFormat;
}
export interface WordParagraphChange extends WordRevisionAuthor {
  before: WordParagraphAppearance;
}
export interface WordBreakChange extends WordRevisionAuthor {
  kind: 'ins' | 'del';
}
export interface WordRevision {
  node: HTMLElement;
  kind: 'ins' | 'del' | 'run' | 'paragraph' | 'break' | 'block';
  author: string;
}

export function wordRevisionAuthor(input?: Partial<WordRevisionAuthor>): WordRevisionAuthor {
  return {
    author: typeof input?.author === 'string' ? input.author : '',
    date: typeof input?.date === 'string' && Number.isFinite(Date.parse(input.date)) ? input.date : '',
  };
}

export function wordReviewAuthor(author: string): WordRevisionAuthor {
  return { author, date: new Date().toISOString() };
}

function readRecord<T>(node: Element | undefined, attribute: string) {
  const value = node?.getAttribute(attribute);
  if (!value) return;
  try {
    const data: unknown = JSON.parse(value);
    if (data && typeof data === 'object') return data as T;
  } catch {
    return;
  }
}

function paragraphAppearance(input?: Partial<WordParagraphAppearance>): WordParagraphAppearance {
  return {
    style: typeof input?.style === 'string' && wordStyleId(input.style) ? input.style : undefined,
    outline: typeof input?.outline === 'number' && Number.isInteger(input.outline) &&
      input.outline >= 0 && input.outline <= 9 ? input.outline : undefined,
    pageBreak: input?.pageBreak === true ? true : undefined,
    format: normalizeWordParagraph(input?.format && typeof input.format === 'object' ? input.format : {}),
  };
}

export function wordParagraphAppearance(node: HTMLElement) {
  return paragraphAppearance({
    style: node.dataset.wordStyle || (/^H[1-6]$/.test(node.tagName) ? wordStyleOf(node) : undefined),
    outline: node.dataset.wordOutlineExplicit === undefined ? undefined : Number(node.dataset.wordOutlineExplicit),
    pageBreak: node.style.breakBefore === 'page' || node.style.pageBreakBefore === 'always',
    format: directWordParagraph(node),
  });
}

export function applyWordParagraphAppearance(node: HTMLElement, appearance: WordParagraphAppearance) {
  if (appearance.style) node.dataset.wordStyle = appearance.style;
  else delete node.dataset.wordStyle;
  if (appearance.outline === undefined) delete node.dataset.wordOutlineExplicit;
  else node.dataset.wordOutlineExplicit = String(appearance.outline);
  if (appearance.pageBreak) node.style.breakBefore = 'page';
  else node.style.removeProperty('break-before');
  applyDirectWordParagraph(node, appearance.format);
  if (!node.style.length) node.removeAttribute('style');
}

export function readWordRunChange(node?: Element): WordRunChange | undefined {
  const data = readRecord<WordRunChange>(node, wordRunChange);
  if (data?.before && typeof data.before === 'object')
    return { ...wordRevisionAuthor(data), before: normalizeWordRunFormat(data.before) };
}

export function readWordParagraphChange(node?: Element): WordParagraphChange | undefined {
  const data = readRecord<WordParagraphChange>(node, wordParagraphChange);
  if (data?.before && typeof data.before === 'object')
    return { ...wordRevisionAuthor(data), before: paragraphAppearance(data.before) };
}

function readBoundary(node: Element | undefined, attribute: string): WordBreakChange | undefined {
  const data = readRecord<WordBreakChange>(node, attribute);
  if (data?.kind === 'ins' || data?.kind === 'del') return { ...wordRevisionAuthor(data), kind: data.kind };
}
export const readWordBreakChange = (node?: Element) => readBoundary(node, wordBreakChange);
export const readWordBlockChange = (node?: Element) => readBoundary(node, wordBlockChange);

export function wordRevisionEntries(root: HTMLElement): WordRevision[] {
  const result: WordRevision[] = [];
  const after: WordRevision[] = [];
  for (const node of Array.from(root.querySelectorAll<HTMLElement>(wordRevisionSelector))) {
    while (after.length && !after[after.length - 1].node.contains(node)) result.push(after.pop()!);
    if (node.matches('ins[data-word-change],del[data-word-change]'))
      result.push({ node, kind: node.localName as 'ins' | 'del', author: node.dataset.author || '' });
    const block = readWordBlockChange(node);
    if (block) result.push({ node, kind: 'block', author: block.author });
    const run = readWordRunChange(node);
    const paragraph = readWordParagraphChange(node);
    const boundary = readWordBreakChange(node);
    if (run) result.push({ node, kind: 'run', author: run.author });
    if (paragraph) result.push({ node, kind: 'paragraph', author: paragraph.author });
    if (boundary) after.push({ node, kind: 'break', author: boundary.author });
  }
  result.push(...after.reverse());
  return result;
}

export function wordRevisionLabel(entry: WordRevision) {
  const { kind, node } = entry;
  if (kind === 'break') return readWordBreakChange(node)?.kind === 'ins' ? '插入段落标记' : '删除段落标记';
  if (kind === 'block') return (readWordBlockChange(node)?.kind === 'ins' ? '插入' : '删除') + (node.tagName === 'TR' ? '表格行' : '段落');
  return { ins: '插入', del: '删除', run: '字体格式', paragraph: '段落格式' }[kind];
}

export function wordAdjacentParagraph(block: HTMLElement) {
  const next = block.nextElementSibling;
  return next instanceof HTMLElement && next.matches(wordRevisionBlock) && !next.querySelector(wordRevisionBlock)
    ? next : undefined;
}

function joinWordParagraphs(leading: HTMLElement, following: HTMLElement, keepFollowing: boolean) {
  // These breaks are caret placeholders and contribute no line to either paragraph.
  for (const block of [leading, following])
    if (block.childNodes.length === 1 && block.firstElementChild?.tagName === 'BR') block.replaceChildren();
  const nextBreak = readWordBreakChange(following);
  if (keepFollowing) {
    following.prepend(...Array.from(leading.childNodes));
    leading.remove();
    if (!following.hasChildNodes()) following.append(following.ownerDocument.createElement('br'));
    return following;
  }
  leading.append(...Array.from(following.childNodes));
  following.remove();
  if (nextBreak) leading.setAttribute(wordBreakChange, JSON.stringify(nextBreak));
  if (!leading.hasChildNodes()) leading.append(leading.ownerDocument.createElement('br'));
  return leading;
}

function removeWordRevisionBlock(node: HTMLElement) {
  const parent = node.parentElement;
  const table = node.tagName === 'TR' ? node.closest('table') : null;
  node.remove();
  if (!parent) return;
  if (table) {
    if (!parent.children.length && parent.matches('thead,tbody,tfoot')) parent.remove();
    if (!table.rows.length) table.remove();
  } else if (!parent.childNodes.length && parent.matches('td,th')) {
    const paragraph = parent.appendChild(parent.ownerDocument.createElement('p'));
    paragraph.append(parent.ownerDocument.createElement('br'));
  } else {
    let item: HTMLElement | null = parent;
    while (item && item.matches('li,ul,ol') && !item.children.length && !item.textContent?.trim()) {
      const list: HTMLElement | null = item.parentElement;
      item.remove();
      item = list;
    }
  }
}

export function resolveWordRevision(entry: WordRevision, accept: boolean) {
  const { node, kind } = entry;
  if (kind === 'run') {
    const revision = readWordRunChange(node);
    node.removeAttribute(wordRunChange);
    if (!accept && revision) applyWordRunFormat(node, revision.before);
    if (!node.hasAttributes()) node.replaceWith(...Array.from(node.childNodes));
  } else if (kind === 'paragraph') {
    const revision = readWordParagraphChange(node);
    node.removeAttribute(wordParagraphChange);
    if (!accept && revision) applyWordParagraphAppearance(node, revision.before);
  } else if (kind === 'block') {
    const revision = readWordBlockChange(node);
    node.removeAttribute(wordBlockChange);
    node.removeAttribute('contenteditable');
    if (revision && (revision.kind === 'ins') !== accept) removeWordRevisionBlock(node);
  } else if (kind === 'break') {
    const revision = readWordBreakChange(node);
    node.removeAttribute(wordBreakChange);
    const next = wordAdjacentParagraph(node);
    if (revision && next && (revision.kind === 'del') === accept)
      return joinWordParagraphs(node, next, revision.kind === 'del');
  } else if ((kind === 'ins') === accept) node.replaceWith(...Array.from(node.childNodes));
  else node.remove();
  return node;
}

export function projectWordRevisions(root: HTMLElement, view: WordReviewView) {
  if (view === 'all') return;
  const entries = wordRevisionEntries(root);
  if (view === 'simple') {
    for (const { node, kind } of entries) {
      const physical = kind === 'block' ? node : node.closest(wordRevisionBlock);
      const block = kind === 'block' && readWordBlockChange(node)?.kind === 'del'
        ? physical?.nextElementSibling || physical?.previousElementSibling : physical;
      block?.setAttribute('data-word-revision-line', '');
    }
  } else {
    root.querySelectorAll('[data-word-comment],[data-word-comment-end]').forEach(node => node.remove());
  }
  for (const entry of entries.reverse()) {
    if (!root.contains(entry.node)) continue;
    const block = resolveWordRevision(entry, view !== 'original');
    if (view === 'simple' && entry.kind === 'break' && root.contains(block))
      block.setAttribute('data-word-revision-line', '');
  }
}

export function resolveAllWordRevisions(root: HTMLElement, accept: boolean) {
  for (const entry of wordRevisionEntries(root).reverse())
    if (root.contains(entry.node)) resolveWordRevision(entry, accept);
}
