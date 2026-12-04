const ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
export const wordParagraphSelector = 'p,h1,h2,h3,h4,h5,h6,li,blockquote,pre,div:not([data-word-section])';
export const wordTabMarker = '<span data-word-tab="" contenteditable="false">\t</span>';
export const wordTabAlignments = ['left', 'center', 'right', 'decimal', 'clear'] as const;
export const wordTabLeaders = ['none', 'dot', 'hyphen', 'underscore'] as const;

export interface WordTabStop {
  position: number;
  align: (typeof wordTabAlignments)[number];
  leader: (typeof wordTabLeaders)[number];
}

export interface WordParagraphFormat {
  left?: number;
  right?: number;
  firstLine?: number;
  before?: number;
  after?: number;
  line?: number;
  lineRule?: 'auto' | 'exact' | 'atLeast';
  align?: 'left' | 'center' | 'right' | 'justify';
  tabs?: WordTabStop[];
}

export const wordParagraphProperties = {
  left: 'margin-left',
  right: 'margin-right',
  firstLine: 'text-indent',
  before: 'margin-top',
  after: 'margin-bottom',
} as const;
const measures = Object.entries(wordParagraphProperties) as [keyof typeof wordParagraphProperties, string][];
const alignments = ['left', 'center', 'right', 'justify'] as const;

const child = (root: Element | undefined, tag: string) =>
  Array.from(root?.children || []).find(el => el.namespaceURI === ns && el.localName === tag);
const attr = (node: Element | undefined, name: string) => node?.getAttributeNS(ns, name) ?? undefined;
function measure(value: unknown, min = -31680, max = 31680) {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : undefined;
}
const number = (value?: string) => value === undefined || value === '' ? undefined : Number(value);

export function normalizeWordTabs(input: unknown): WordTabStop[] {
  if (!Array.isArray(input)) return [];
  const map = new Map<number, WordTabStop>();
  for (const tab of input.slice(0, 128)) {
    const position = measure(tab?.position, 1);
    if (position === undefined || !wordTabAlignments.includes(tab.align)) continue;
    const leader = wordTabLeaders.includes(tab.leader) ? tab.leader : 'none';
    map.set(position, { position, align: tab.align, leader });
  }
  return Array.from(map.values()).sort((a, b) => a.position - b.position);
}

export function normalizeWordParagraph(input: Partial<WordParagraphFormat> = {}): WordParagraphFormat {
  const result: WordParagraphFormat = {};
  for (const [key] of measures) {
    const value = measure(input[key], key === 'before' || key === 'after' ? 0 : undefined);
    if (value !== undefined) result[key] = value;
  }
  if (input.align && alignments.includes(input.align)) result.align = input.align;
  const line = measure(input.line, 1);
  if (line !== undefined) {
    result.line = line;
    result.lineRule = input.lineRule === 'exact' || input.lineRule === 'atLeast' ? input.lineRule : 'auto';
  }
  if (Array.isArray(input.tabs)) result.tabs = normalizeWordTabs(input.tabs);
  return result;
}

export function readWordParagraphFormat(props?: Element): WordParagraphFormat {
  const indent = child(props, 'ind');
  const spacing = child(props, 'spacing');
  const first = number(attr(indent, 'firstLine'));
  const hanging = number(attr(indent, 'hanging'));
  const line = number(attr(spacing, 'line'));
  const rule = attr(spacing, 'lineRule');
  const align = attr(child(props, 'jc'), 'val');
  const tabs = child(props, 'tabs');
  return normalizeWordParagraph({
    left: number(attr(indent, 'start') ?? attr(indent, 'left')),
    right: number(attr(indent, 'end') ?? attr(indent, 'right')),
    firstLine: hanging === undefined ? first : -hanging,
    before: number(attr(spacing, 'before')),
    after: number(attr(spacing, 'after')),
    line,
    lineRule: rule as WordParagraphFormat['lineRule'],
    align: (align === 'both' ? 'justify' : align) as WordParagraphFormat['align'],
    tabs: tabs && Array.from(tabs.children).map(tab => ({
      position: Number(attr(tab, 'pos')),
      align: attr(tab, 'val') as WordTabStop['align'],
      leader: attr(tab, 'leader') as WordTabStop['leader'],
    })),
  });
}

function cssTwips(value: string) {
  if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:px|pt)$/.test(value)) return;
  return Math.round(parseFloat(value) * (value.endsWith('px') ? 15 : 20));
}

export function readWordTabsAttribute(element: Element) {
  const value = element.getAttribute('data-word-tabs');
  if (!value) return undefined;
  try { return normalizeWordTabs(JSON.parse(value)); }
  catch { return undefined; }
}

export function directWordParagraph(el: HTMLElement): WordParagraphFormat {
  const format: WordParagraphFormat = {};
  for (const [field, property] of measures) format[field] = cssTwips(el.style.getPropertyValue(property));
  format.align = el.style.textAlign as WordParagraphFormat['align'];
  const line = el.style.lineHeight;
  if (/^\d+(?:\.\d+)?$/.test(line)) {
    format.line = Math.round(Number(line) * 240);
    format.lineRule = 'auto';
  } else if (line.endsWith('%')) {
    format.line = Math.round(parseFloat(line) * 2.4);
    format.lineRule = 'auto';
  } else {
    format.line = cssTwips(line);
    format.lineRule = el.dataset.wordLineRule === 'atLeast' ? 'atLeast' : 'exact';
  }
  format.tabs = readWordTabsAttribute(el);
  return normalizeWordParagraph(format);
}

export function wordParagraphCss(format: WordParagraphFormat) {
  const css: Record<string, string> = {};
  for (const [field, property] of measures) {
    const value = format[field];
    if (value !== undefined) css[property] = value / 20 + 'pt';
  }
  if (format.align) css['text-align'] = format.align;
  if (format.line) css['line-height'] = format.lineRule === 'auto' ? String(format.line / 240) : format.line / 20 + 'pt';
  return css;
}

export function applyDirectWordParagraph(el: HTMLElement, format: WordParagraphFormat) {
  for (const [field] of measures) el.style.removeProperty(wordParagraphProperties[field]);
  el.style.removeProperty('text-align');
  el.style.removeProperty('line-height');
  for (const [prop, value] of Object.entries(wordParagraphCss(format))) el.style.setProperty(prop, value);
  if (format.lineRule === 'atLeast') el.dataset.wordLineRule = 'atLeast';
  else delete el.dataset.wordLineRule;
  if (format.tabs?.length) el.dataset.wordTabs = JSON.stringify(format.tabs);
  else delete el.dataset.wordTabs;
}

export function wordParagraphXml(format: WordParagraphFormat) {
  const attr = (name: string, value: number | string | undefined) => value === undefined ? '' : ` w:${name}="${value}"`;
  const spacing = attr('before', format.before) + attr('after', format.after)
    + (format.line === undefined ? '' : attr('line', format.line) + attr('lineRule', format.lineRule || 'auto'));
  const ind = attr('left', format.left) + attr('right', format.right)
    + (format.firstLine !== undefined && format.firstLine < 0 ? attr('hanging', -format.firstLine) : attr('firstLine', format.firstLine));
  const tabs = (format.tabs || []).map(tab => `<w:tab w:val="${tab.align}" w:pos="${tab.position}" w:leader="${tab.leader}"/>`).join('');
  return (tabs ? '<w:tabs>' + tabs + '</w:tabs>' : '') + (spacing ? '<w:spacing' + spacing + '/>' : '')
    + (ind ? '<w:ind' + ind + '/>' : '') + (format.align ? '<w:jc' + attr('val', format.align === 'justify' ? 'both' : format.align) + '/>' : '');
}

export function mergeWordTabs(base: readonly WordTabStop[], additions: readonly WordTabStop[]) {
  const map = new Map(base.map(tab => [tab.position, tab]));
  for (const tab of additions) {
    if (tab.align === 'clear') map.delete(tab.position);
    else map.set(tab.position, tab);
  }
  return Array.from(map.values()).sort((a, b) => a.position - b.position);
}

export interface WordParagraphDraft {
  align: NonNullable<WordParagraphFormat['align']>;
  left: number;
  right: number;
  special: 'none' | 'first' | 'hanging';
  indent: number;
  before: number;
  after: number;
  line: number;
  lineRule: NonNullable<WordParagraphFormat['lineRule']>;
  tabs: WordTabStop[];
}

export function wordParagraphDraft(format: WordParagraphFormat = {}): WordParagraphDraft {
  const mm = (value: number) => Math.round(value * 25.4 / 1440 * 10) / 10;
  const first = format.firstLine || 0;
  const lineRule = format.lineRule || 'auto';
  return {
    align: format.align || 'left', left: mm((format.left || 0) + Math.min(0, first)), right: mm(format.right || 0),
    special: first < 0 ? 'hanging' : first > 0 ? 'first' : 'none', indent: mm(Math.abs(first)),
    before: (format.before || 0) / 20, after: (format.after ?? 160) / 20,
    lineRule, line: format.line === undefined ? (lineRule === 'auto' ? 1.5 : 18) : format.line / (lineRule === 'auto' ? 240 : 20),
    tabs: (format.tabs || []).filter(tab => tab.align !== 'clear').map(tab => ({ ...tab, position: mm(tab.position) })),
  };
}

export function wordParagraphFromDraft(draft: WordParagraphDraft) {
  const mm = (value: number) => Math.round(value * 1440 / 25.4);
  const hanging = draft.special === 'hanging';
  const indent = draft.special === 'none' ? 0 : mm(Number(draft.indent));
  return normalizeWordParagraph({
    align: draft.align, left: mm(Number(draft.left)) + (hanging ? indent : 0), right: mm(Number(draft.right)),
    firstLine: hanging ? -indent : indent, before: Math.round(draft.before * 20), after: Math.round(draft.after * 20),
    lineRule: draft.lineRule, line: Math.round(draft.line * (draft.lineRule === 'auto' ? 240 : 20)),
    tabs: draft.tabs.map(tab => ({ ...tab, position: mm(Number(tab.position)) })),
  });
}

function tabTailSize(marker: HTMLElement, paragraph: HTMLElement, decimal: boolean) {
  const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  walker.currentNode = marker;
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return 0;
  let width = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (marker.contains(node)) continue;
    if (node instanceof Element) {
      if (node.matches('[data-word-tab],br')) break;
      continue;
    }
    const text = node.textContent || '';
    const style = getComputedStyle(node.parentElement!);
    ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const until = decimal ? text.indexOf('.') : -1;
    width += ctx.measureText(until >= 0 ? text.slice(0, until) : text).width;
    if (until >= 0) break;
  }
  return width;
}

export function layOutWordTabs(root: HTMLElement, zoom: number, styleTabs: (element: HTMLElement) => WordTabStop[]) {
  for (const marker of Array.from(root.querySelectorAll<HTMLElement>('[data-word-tab]'))) {
    const paragraph = marker.closest<HTMLElement>(wordParagraphSelector);
    if (!paragraph || paragraph === root) continue;
    const rect = marker.getBoundingClientRect();
    const block = Array.from(paragraph.getClientRects()).find(box => rect.top >= box.top - 2 && rect.top < box.bottom) || paragraph.getBoundingClientRect();
    const style = getComputedStyle(paragraph);
    const margin = Number.parseFloat(style.marginLeft) || 0;
    const offset = (rect.left - block.left) / zoom + margin;
    const direct = readWordTabsAttribute(paragraph) || [];
    const stops = mergeWordTabs(styleTabs(paragraph), direct);
    const stop = stops.find(tab => tab.position / 15 > offset + 0.75);
    const defaultInterval = 48;
    const position = stop ? stop.position / 15 : Math.max(1, Math.floor((offset + 0.75) / defaultInterval) + 1) * defaultInterval;
    const tail = stop && stop.align !== 'left'
      ? tabTailSize(marker, paragraph, stop.align === 'decimal') / (stop.align === 'center' ? 2 : 1)
      : 0;
    const width = Math.max(2, Math.min(block.width / zoom - (offset - margin), position - offset - tail));
    const size = width.toFixed(2) + 'px';
    if (marker.style.getPropertyValue('--word-tab-width') !== size) marker.style.setProperty('--word-tab-width', size);
    if (stop && stop.leader !== 'none') marker.dataset.wordTabLeader = stop.leader;
    else delete marker.dataset.wordTabLeader;
  }
}

export function copyWordTabLayout(source: HTMLElement, target: HTMLElement) {
  const originals = source.querySelectorAll<HTMLElement>('[data-word-tab]');
  Array.from(target.querySelectorAll<HTMLElement>('[data-word-tab]')).forEach((tab, i) => {
    const original = originals[i];
    if (!original) return;
    const width = original.style.getPropertyValue('--word-tab-width');
    if (/^\d+(?:\.\d+)?px$/.test(width)) tab.style.setProperty('--word-tab-width', width);
    if (wordTabLeaders.includes(original.dataset.wordTabLeader as WordTabStop['leader']))
      tab.dataset.wordTabLeader = original.dataset.wordTabLeader;
  });
}
