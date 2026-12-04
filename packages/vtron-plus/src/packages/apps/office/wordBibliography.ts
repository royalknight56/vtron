export const wordCitationSelector = 'span[data-word-citation]';
export const wordBibliographySelector = 'div[data-word-bibliography]';
const deleted = 'del[data-word-change],[data-word-block-change*=\'"kind":"del"\']';

export const wordCitationStyles = {
  apa: { label: 'APA', file: 'APASixthEditionOfficeOnline.xsl', name: 'APA', version: '6' },
  mla: { label: 'MLA', file: 'MLASeventhEditionOfficeOnline.xsl', name: 'MLA', version: '7' },
  ieee: { label: 'IEEE', file: 'IEEE2006OfficeOnline.xsl', name: 'IEEE', version: '2006' },
} as const;
export type WordCitationStyle = keyof typeof wordCitationStyles;
export const wordSourceLanguages: Record<number, string> = { 1033: '英语（美国）', 2052: '简体中文' };

export const wordSourceFields = {
  book: '书名', journal: '期刊名', site: '网站名', publisher: '出版者', city: '出版地', edition: '版次',
  volume: '卷', issue: '期', pages: '页码范围', month: '月', day: '日', url: '网址', identifier: 'DOI 或标准编号',
} as const;
export type WordSourceField = keyof typeof wordSourceFields;
export const wordSourceTypes: Record<string, { label: string; fields: readonly WordSourceField[] }> = {
  Book: { label: '书籍', fields: ['publisher', 'city', 'edition', 'volume', 'identifier', 'url'] },
  BookSection: { label: '书籍章节', fields: ['book', 'pages', 'publisher', 'city', 'edition', 'volume', 'identifier', 'url'] },
  JournalArticle: { label: '期刊文章', fields: ['journal', 'volume', 'issue', 'pages', 'identifier', 'url'] },
  ArticleInAPeriodical: { label: '报刊文章', fields: ['journal', 'month', 'day', 'volume', 'issue', 'pages', 'identifier', 'url'] },
  InternetSite: { label: '网站', fields: ['site', 'month', 'day', 'url'] },
  DocumentFromInternetSite: { label: '网页文档', fields: ['site', 'month', 'day', 'url'] },
  Report: { label: '报告', fields: ['publisher', 'city', 'identifier', 'url'] },
};

export interface WordSourcePerson { last: string; first: string; middle: string }
export interface WordBibliographySource {
  tag: string;
  type: string;
  title: string;
  year: string;
  organization: string;
  people: WordSourcePerson[];
  fields: Partial<Record<WordSourceField, string>>;
  locale?: number;
}
export interface WordNativeCitationStyle { file: string; name: string; uri: string; version: string }
export interface WordBibliography {
  style: WordCitationStyle | 'native';
  native?: WordNativeCitationStyle;
  sources: WordBibliographySource[];
}
export interface WordCitationItem {
  tag: string;
  pages?: string;
  volume?: string;
  prefix?: string;
  suffix?: string;
  hideAuthor?: boolean;
  hideYear?: boolean;
  hideTitle?: boolean;
}
export interface WordCitation {
  items: WordCitationItem[];
  locale: number;
}

export const defaultWordBibliography = (): WordBibliography => ({ style: 'apa', sources: [] });
export const emptyWordSource = (): WordBibliographySource => ({
  tag: '', type: 'Book', title: '', year: '', organization: '', people: [{ last: '', first: '', middle: '' }], fields: {},
});
const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const cleaned = (value: unknown, limit = 1000) =>
  typeof value === 'string' ? value.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, limit) : '';
const localeId = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 && value < 65536 ? value : undefined;
export const wordSourceKey = (tag: string) => tag.toLowerCase();
export const wordSourceType = (type: string) => Object.hasOwn(wordSourceTypes, type) ? wordSourceTypes[type] : undefined;

export function normalizeWordSource(input: unknown): WordBibliographySource {
  const src = asRecord(input);
  const fields: WordBibliographySource['fields'] = {};
  const values = asRecord(src.fields);
  for (const key of Object.keys(wordSourceFields) as WordSourceField[]) {
    const value = cleaned(values[key], key === 'url' ? 2000 : 1000);
    if (value) fields[key] = value;
  }
  const people = (Array.isArray(src.people) ? src.people.slice(0, 100) : []).map(input => {
    const person = asRecord(input);
    return { last: cleaned(person.last, 120), first: cleaned(person.first, 120), middle: cleaned(person.middle, 120) };
  }).filter(person => person.last || person.first || person.middle);
  const type = cleaned(src.type, 50);
  return {
    tag: cleaned(src.tag, 128),
    type: /^[A-Za-z][A-Za-z0-9]*$/.test(type) ? type : 'Book',
    title: cleaned(src.title, 1000),
    year: cleaned(src.year, 32),
    organization: cleaned(src.organization, 350),
    people, fields, locale: localeId(src.locale),
  };
}

export function normalizeWordBibliography(input: unknown): WordBibliography {
  const model = asRecord(input);
  const native = asRecord(model.native);
  const style = typeof model.style === 'string' && Object.hasOwn(wordCitationStyles, model.style)
    ? model.style as WordCitationStyle : model.style === 'native' ? 'native' : 'apa';
  const sources: WordBibliographySource[] = [];
  const tags = new Set<string>();
  for (const value of Array.isArray(model.sources) ? model.sources.slice(0, 4000) : []) {
    const source = normalizeWordSource(value);
    const key = wordSourceKey(source.tag);
    if (!key || tags.has(key)) continue;
    tags.add(key);
    sources.push(source);
  }
  return { style, native: style === 'native' ? {
    file: cleaned(native.file, 200), name: cleaned(native.name, 120), uri: cleaned(native.uri, 300),
    version: cleaned(native.version, 20),
  } : undefined, sources };
}

export function normalizeWordCitation(input: unknown): WordCitation | undefined {
  const src = asRecord(input);
  const items: WordCitationItem[] = [];
  for (const value of Array.isArray(src.items) ? src.items.slice(0, 30) : []) {
    const item = asRecord(value);
    const tag = cleaned(item.tag, 128);
    if (!tag) continue;
    const prefix = typeof item.prefix === 'string' ? item.prefix.replace(/[\u0000-\u001f]/g, ' ').slice(0, 200) : '';
    const suffix = typeof item.suffix === 'string' ? item.suffix.replace(/[\u0000-\u001f]/g, ' ').slice(0, 200) : '';
    items.push({
      tag, pages: cleaned(item.pages, 80) || undefined, volume: cleaned(item.volume, 80) || undefined,
      prefix: prefix || undefined, suffix: suffix || undefined,
      hideAuthor: item.hideAuthor === true || undefined, hideYear: item.hideYear === true || undefined,
      hideTitle: item.hideTitle === true || undefined,
    });
  }
  if (items.length) return { items, locale: localeId(src.locale) || 1033 };
}
export function readWordCitation(node: Element) {
  const raw = node.getAttribute('data-word-citation');
  if (raw) {
    try { return normalizeWordCitation(JSON.parse(raw)); }
    catch { return; }
  }
}
export function createWordCitation(citation: WordCitation, cached = '') {
  const node = document.createElement('span');
  node.dataset.wordCitation = JSON.stringify(citation);
  node.contentEditable = 'false';
  node.tabIndex = 0;
  node.title = '双击编辑引文';
  node.textContent = cached;
  return node;
}
export function wordBibliographyTitle(node: Element) {
  return cleaned(node.getAttribute('data-word-bibliography'), 120);
}
export function createWordBibliographyBlock(title: string) {
  const node = document.createElement('div');
  node.dataset.wordBibliography = title;
  node.contentEditable = 'false';
  node.setAttribute('aria-label', title || '书目');
  return node;
}

export function wordCitationNodes(root: HTMLElement, includeDeleted = false) {
  return Array.from(root.querySelectorAll<HTMLElement>(wordCitationSelector)).flatMap(node => {
    const citation = readWordCitation(node);
    return citation && (includeDeleted || !node.closest(deleted)) ? [{ node, citation }] : [];
  });
}

const endSentence = (value: string) => value && (/[.!?。！？]$/.test(value) ? value : value + '.');
const isHan = (value: string) => /\p{Script=Han}/u.test(value);
const initials = (name: string) => name.split(/\s+/).filter(Boolean).map(part =>
  part.split('-').map(word => Array.from(word)[0] ? Array.from(word)[0].toUpperCase() + '.' : '').join('-')).join(' ');
const given = (person: WordSourcePerson) => [person.first, person.middle].filter(Boolean).join(' ');
const surname = (person: WordSourcePerson) => person.last || given(person);
function authorName(person: WordSourcePerson, mode: 'apa' | 'mla' | 'mlaFirst' | 'ieee') {
  const first = given(person), last = person.last;
  if (!last) return first;
  if (!first) return last;
  if (isHan(last + first)) return last + first;
  if (mode === 'apa') return last + ', ' + initials(first);
  if (mode === 'mlaFirst') return last + ', ' + first;
  return (mode === 'ieee' ? initials(first) : first) + ' ' + last;
}
function joinedNames(names: string[], conjunction: string, commaBeforePair = false) {
  if (names.length < 2) return names[0] || '';
  return names.slice(0, -1).join(', ') + (names.length > 2 || commaBeforePair ? ', ' : ' ') + conjunction + ' ' + names.at(-1);
}
function shortAuthor(source: WordBibliographySource, style: WordCitationStyle) {
  if (source.organization) return source.organization;
  const names = source.people.map(surname);
  if (names.length >= 3) return names[0] + ' et al.';
  return joinedNames(names, style === 'mla' ? 'and' : '&');
}
function shortTitle(source: WordBibliographySource) {
  return source.title || source.tag;
}
const missingSource = '错误！未找到文献源。';

function citationText(citation: WordCitation, style: WordCitationStyle,
    sources: ReadonlyMap<string, WordBibliographySource>, numbers: ReadonlyMap<string, number>) {
  const parts = citation.items.map(item => {
    const key = wordSourceKey(item.tag);
    const source = sources.get(key);
    if (!source) return missingSource;
    const author = item.hideAuthor ? '' : shortAuthor(source, style);
    const title = item.hideTitle ? '' : shortTitle(source);
    const year = item.hideYear ? '' : source.year || 'n.d.';
    const pages = item.pages ? (/[-–,]/.test(item.pages) ? 'pp. ' : 'p. ') + item.pages : '';
    let text: string;
    if (style === 'ieee') text = '[' + numbers.get(key) +
      ([item.volume && 'vol. ' + item.volume, pages].filter(Boolean).map(part => ', ' + part).join('')) + ']';
    else if (style === 'mla') text = [author || title, item.volume, item.pages].filter(Boolean).join(' ');
    else text = [author || title, year, item.volume && 'vol. ' + item.volume, pages].filter(Boolean).join(', ');
    return (item.prefix || '') + text + (item.suffix || '');
  }).filter(Boolean);
  if (!parts.length) return '';
  return style === 'ieee' ? parts.join(', ') : '(' + parts.join('; ') + ')';
}

type Fragment = string | { italic: string };
const italic = (value: string): Fragment => ({ italic: value });
function appendFragments(node: HTMLElement, values: readonly Fragment[]) {
  for (const value of values) {
    if (typeof value === 'string') node.append(value);
    else if (value.italic) {
      const element = document.createElement('i');
      element.textContent = value.italic;
      node.append(element);
    }
  }
}
const joinPieces = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(', ');

function bibliographyEntry(source: WordBibliographySource, style: WordCitationStyle, number: number): Fragment[] {
  const { fields, organization, people, year } = source;
  const title = shortTitle(source);
  const periodical = source.type === 'JournalArticle' || source.type === 'ArticleInAPeriodical';
  const website = source.type === 'InternetSite' || source.type === 'DocumentFromInternetSite';
  const chapter = source.type === 'BookSection';
  const date = [year, fields.month, fields.day].filter(Boolean).join('-');
  const doi = fields.identifier?.match(/^(?:https?:\/\/doi\.org\/|doi:\s*)?(10\.\d{4,9}\/\S+)$/i)?.[1];
  const url = doi ? 'https://doi.org/' + doi : fields.url;
  if (style === 'ieee') {
    const name = organization || joinedNames(people.map(person => authorName(person, 'ieee')), 'and');
    const leading = '[' + number + ']  ' + (name ? name + ', ' : '');
    const details = joinPieces(fields.volume && 'vol. ' + fields.volume, fields.issue && 'no. ' + fields.issue,
      fields.pages && 'pp. ' + fields.pages, year);
    if (periodical || chapter || website) return [
      leading, '“' + title + ',” ', italic(fields.journal || fields.book || fields.site || ''),
      (fields.journal || fields.book || fields.site) && details ? ', ' : '', endSentence(details), url ? ' ' + url : '',
    ];
    return [leading, italic(title), '. ', endSentence(joinPieces(fields.city, fields.publisher, year)), url ? ' ' + url : ''];
  }
  if (style === 'mla') {
    const name = organization || joinedNames(people.map((person, i) => authorName(person, i === 0 ? 'mlaFirst' : 'mla')), 'and');
    const leading = name ? endSentence(name) + ' ' : '';
    const details = joinPieces(fields.volume && 'vol. ' + fields.volume, fields.issue && 'no. ' + fields.issue,
      fields.publisher, date, fields.pages && 'pp. ' + fields.pages, url);
    if (periodical || chapter || website) {
      const collection = fields.journal || fields.book || fields.site || '';
      return [leading, '“' + endSentence(title) + '” ', italic(collection), collection && details ? ', ' : '', endSentence(details)];
    }
    return [leading, italic(title), '. ', endSentence(details)];
  }

  const apaNames = people.map(person => authorName(person, 'apa'));
  const name = organization || (apaNames.length <= 7 ? joinedNames(apaNames, '&', true)
    : apaNames.slice(0, 6).join(', ') + ', … ' + apaNames.at(-1));
  const apaDate = (website || source.type === 'ArticleInAPeriodical') && date ? date : year || 'n.d.';
  const leading = (name ? endSentence(name) + ' ' : '') + '(' + apaDate + '). ';
  if (periodical) {
    const publication = [fields.journal, fields.volume].filter(Boolean).join(', ');
    return [leading, endSentence(title) + ' ', italic(publication), fields.issue ? '(' + fields.issue + ')' : '',
      fields.pages ? (publication || fields.issue ? ', ' : '') + fields.pages : '',
      publication || fields.issue || fields.pages ? '.' : '', url ? ' ' + url : ''];
  }
  const edition = fields.edition ? ' (' + fields.edition + ')' : '';
  const publication = [fields.city, fields.publisher].filter(Boolean).join(': ');
  const access = source.locale === 2052 ? ' 检索来源: ' : ' Retrieved from ';
  const tail = website ? (url ? access + (fields.site ? fields.site + ': ' : '') + url
    : fields.site ? ' ' + endSentence(fields.site) : '')
    : (publication && publication !== organization ? ' ' + endSentence(publication) : '') + (url ? ' ' + url : '');
  if (chapter) return [leading, endSentence(title) + ' ', 'In ', italic(fields.book || ''), edition,
    fields.pages ? ' (pp. ' + fields.pages + ')' : '', '.', tail];
  return [leading, italic(title), edition, '.', tail];
}

export function wordCitationOrder(citations: readonly { citation: WordCitation }[], sourceKeys: Iterable<string>) {
  const sources = new Set(sourceKeys);
  const numbers = new Map<string, number>();
  for (const { citation } of citations) {
    for (const { tag } of citation.items) {
      const key = wordSourceKey(tag);
      if (sources.has(key) && !numbers.has(key)) numbers.set(key, numbers.size + 1);
    }
  }
  for (const key of sources.keys()) {
    if (!numbers.has(key)) numbers.set(key, numbers.size + 1);
  }
  return numbers;
}

export function refreshWordBibliography(root: HTMLElement, model: WordBibliography) {
  const blocks = Array.from(root.querySelectorAll<HTMLElement>(wordBibliographySelector));
  const citations = wordCitationNodes(root);
  if ((!blocks.length && !citations.length) || model.style === 'native') return false;
  const sources = new Map(model.sources.map(source => [wordSourceKey(source.tag), source]));
  const numbers = wordCitationOrder(citations, sources.keys());
  let changed = false;
  for (const { node, citation } of citations) {
    const text = citationText(citation, model.style, sources, numbers);
    if (node.textContent !== text) {
      node.textContent = text;
      changed = true;
    }
  }
  if (!blocks.length) return changed;
  const bibliography = Array.from(sources.values());
  const style = model.style;
  const sortKey = (source: WordBibliographySource) =>
    [source.organization || source.people.map(surname).join(' '), source.year, source.title, source.tag].join('\0');
  const numberOf = (source: WordBibliographySource) => numbers.get(wordSourceKey(source.tag))!;
  bibliography.sort((a, b) => style === 'ieee' ? numberOf(a) - numberOf(b) : sortKey(a).localeCompare(sortKey(b)));
  const entries = bibliography.map(source => {
    const p = document.createElement('p');
    p.dataset.wordBibliographyEntry = '';
    appendFragments(p, bibliographyEntry(source, style, numberOf(source)));
    return p;
  });
  for (const block of blocks) {
    if (block.closest(deleted)) continue;
    const container = document.createElement('div');
    const title = wordBibliographyTitle(block);
    if (title) {
      const heading = document.createElement('p');
      heading.dataset.wordBibliographyHeading = '';
      heading.textContent = title;
      container.append(heading);
    }
    container.append(...entries.map(entry => entry.cloneNode(true)));
    if (container.innerHTML !== block.innerHTML) {
      block.replaceChildren(...Array.from(container.childNodes));
      changed = true;
    }
  }
  return changed;
}
