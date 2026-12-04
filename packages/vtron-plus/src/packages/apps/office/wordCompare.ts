import { commentSelector, rekeyComments, wordComments } from './wordComments';
import { forWordSequenceMatches, wordSequenceMatches } from './wordDiff';
import { documentSections, sectionLayout, wordSanitize, type WordDocument } from './wordFormats';
import { readWordField, wordBookmarkEnd, wordBookmarkRange, wordBookmarks, wordBookmarkSelector, wordBookmarkStart, wordFieldSelector } from './wordFields';
import { readWordCitation, wordBibliographySelector, wordCitationSelector } from './wordBibliography';
import { wordEquationAtomXml, wordEquationSelector } from './wordMath';
import { readWordPicture, wordPictureSelector } from './wordPictures';
import {
  resolveAllWordRevisions, wordBlockChange, wordParagraphAppearance, wordParagraphChange, wordReviewAuthor,
  wordRevisionBlock, wordRevisionEntries, wordRunChange,
} from './wordRevisions';
import { applyWordRunFormat, domWordRunFormat, type WordRunFormat } from './wordRunFormat';
import { normalizeWordStyles, resolveWordStyles, wordStyleOf, type WordParagraphStyle } from './wordStyles';
import { readWordTable, wordTableWidths } from './wordTables';
import { revisionNode } from './wordTracking';

export interface WordCompareOptions {
  granularity: 'word' | 'grapheme';
  formatting: boolean;
  author: string;
}

interface Run {
  text: string;
  format: WordRunFormat;
  link: string;
}
type Token = { key: string; runs: Run[]; object?: never } | { key: string; object: HTMLElement; runs?: never };
type Piece = { node: HTMLElement; revised?: HTMLElement };
type RevisionKind = 'ins' | 'del';

const paragraph = wordRevisionBlock + ',li';
const toc = '[data-word-toc]';
const generatedBlocks = toc + ',' + wordBibliographySelector;
const markers = commentSelector + ',' + wordBookmarkSelector;
const atomic = 'br,[data-word-page-break],[data-word-tab],[data-word-note],' +
  [wordPictureSelector, markers, wordFieldSelector, wordCitationSelector, wordEquationSelector].join(',');
const matches = <T>(a: T[], b: T[], value: (element: T) => string) => wordSequenceMatches(a.map(value), b.map(value));
const outlineAttributes = '[data-word-outline],[data-word-style],h1,h2,h3,h4,h5,h6';
const leafParagraph = (node: Element) => node.matches(paragraph) && !node.querySelector(paragraph + ',ol,ul,table');

function mergeStyles(original: WordDocument, revised: WordDocument) {
  const old = normalizeWordStyles(original.styles);
  const styles = normalizeWordStyles(revised.styles);
  const existing = new Map(styles.map(style => [style.id, style]));
  const oldStyles = resolveWordStyles(old), revisedStyles = resolveWordStyles(styles);
  const look = (style?: WordParagraphStyle) => style && JSON.stringify([style.outline, style.paragraph, style.text]);
  const aliases = new Map<string, string>();
  let counter = 0;
  for (const entry of old) {
    if (look(oldStyles.get(entry.id)) === look(revisedStyles.get(entry.id))) continue;
    let id = entry.id;
    if (existing.has(id)) {
      do id = 'VtronCompareOriginal' + (++counter);
      while (existing.has(id) || oldStyles.has(id));
    }
    aliases.set(entry.id, id);
    existing.set(id, entry);
  }
  for (const entry of old) {
    const id = aliases.get(entry.id);
    if (!id) continue;
    const remap = (ref: string | undefined) => ref && (aliases.get(ref) || ref);
    styles.push({ ...entry, id, basedOn: remap(entry.basedOn), next: remap(entry.next) });
  }
  return { styles, aliases };
}

function readBody(input: WordDocument) {
  const body = new DOMParser().parseFromString(wordSanitize(input.html), 'text/html').body;
  const revisions = wordRevisionEntries(body).length;
  resolveAllWordRevisions(body, true);
  return { body, revisions };
}

function blocks(parent: HTMLElement) {
  const list: HTMLElement[] = [];
  let pending: HTMLElement | undefined;
  for (const node of Array.from(parent.childNodes)) {
    if (node instanceof HTMLElement && node.matches(paragraph + ',table,ol,ul,' + generatedBlocks)) {
      pending = undefined;
      if (node.tagName === 'DIV' && !leafParagraph(node) && !node.matches(generatedBlocks)) list.push(...blocks(node));
      else list.push(node);
    } else if (pending || node instanceof HTMLElement || node.textContent?.trim()) {
      if (!pending) {
        pending = parent.ownerDocument.createElement('p');
        list.push(pending);
      }
      pending.append(node.cloneNode(true));
    }
  }
  return list;
}

function family(node: HTMLElement) {
  if (node.matches(wordBibliographySelector)) return 'bibliography';
  return leafParagraph(node) ? 'paragraph' : node.matches(toc) ? 'toc' : node.tagName;
}
function blockKey(node: HTMLElement): string {
  if (node.matches(generatedBlocks)) return family(node);
  if (node instanceof HTMLTableElement) return 'TABLE:' + JSON.stringify(Array.from(node.rows, row =>
    Array.from(row.cells, cell => cell.textContent)));
  return family(node) + ':' + (node.textContent || '');
}

function allSameParts(a: Run[], b: Run[]) {
  if (a.length !== b.length) return false;
  return a.every((run, i) => run.text === b[i].text && run.link === b[i].link &&
    JSON.stringify(run.format) === JSON.stringify(b[i].format));
}

function incompleteNativeObjects(source: WordDocument) {
  const xml = source.source?.document;
  return xml && ['chart', 'txbxContent', 'object', 'pict'].some(tag => xml.getElementsByTagNameNS('*', tag).length);
}

function setupKey(source: WordDocument, body: HTMLElement) {
  return JSON.stringify([source.layout, documentSections(body).map(sectionLayout)]);
}

function threadContents(body: HTMLElement) {
  return JSON.stringify(wordComments(body).map(({ text, author, resolved, replies }) =>
    [text, author, resolved, replies.map(reply => [reply.text, reply.author])]));
}

function bookmarksContents(body: HTMLElement) {
  return JSON.stringify(Array.from(wordBookmarks(body).values(), bookmark => [bookmark.name, wordBookmarkRange(bookmark).toString()]));
}

export function compareWordDocuments(original: WordDocument, revised: WordDocument, options: WordCompareOptions) {
  const left = readBody(original), right = readBody(revised);
  const limits: string[] = [];
  if (incompleteNativeObjects(original) || incompleteNativeObjects(revised))
    limits.push('图表、文本框等对象未纳入比较结果');
  if (threadContents(left.body) !== threadContents(right.body)) limits.push('沿用修订后文档的批注');
  if (bookmarksContents(left.body) !== bookmarksContents(right.body)) limits.push('沿用修订后文档的书签');
  if (JSON.stringify(original.bibliography) !== JSON.stringify(revised.bibliography) &&
      (left.body.querySelector(wordCitationSelector + ',' + wordBibliographySelector) ||
        right.body.querySelector(wordCitationSelector + ',' + wordBibliographySelector)))
    limits.push('沿用修订后文档的引文样式与文献源');
  if (setupKey(original, left.body) !== setupKey(revised, right.body)) limits.push('沿用修订后文档的页面设置和页眉页脚');
  left.body.querySelectorAll(markers).forEach(node => node.remove());

  const { styles, aliases } = mergeStyles(original, revised);
  if (aliases.size) {
    left.body.querySelectorAll<HTMLElement>(outlineAttributes + ',p,li,pre,blockquote,div:not([data-word-section], [data-word-toc])').forEach(node => {
      const id = aliases.get(wordStyleOf(node));
      if (id && leafParagraph(node)) node.dataset.wordStyle = id;
    });
  }
  const owner = right.body.ownerDocument;
  const revision = wordReviewAuthor(options.author);
  const segmenter = new Intl.Segmenter(undefined, { granularity: options.granularity });
  const imageIds = new Map<string, number>();
  const tokens = (block: HTMLElement) => {
    const output: Token[] = [];
    let textRuns: Run[] = [];
    function flush() {
      if (!textRuns.length) return;
      const text = textRuns.map(run => run.text).join('');
      let at = 0, offset = 0;
      for (const { segment } of segmenter.segment(text)) {
        const runs: Run[] = [];
        for (let rest = segment.length; rest;) {
          const run = textRuns[at];
          const size = Math.min(rest, run.text.length - offset);
          runs.push({ ...run, text: run.text.slice(offset, offset + size) });
          rest -= size;
          offset += size;
          if (offset === run.text.length) { at++; offset = 0; }
        }
        output.push({ key: 'text:' + segment, runs });
      }
      textRuns = [];
    }
    function collect(node: Node, format: WordRunFormat, link: string) {
      if (node.nodeType === Node.TEXT_NODE) {
        if (node.nodeValue) textRuns.push({ text: node.nodeValue, format, link });
      } else if (node instanceof HTMLElement) {
        if (node.matches(atomic)) {
          flush();
          let key = node.tagName;
          if (node.matches(commentSelector)) key = 'comment:' + (node.dataset.wordComment ?? node.dataset.wordCommentEnd);
          else if (node.matches(wordBookmarkSelector)) key = 'bookmark:' + JSON.stringify([
            node.getAttribute(wordBookmarkStart), node.getAttribute(wordBookmarkEnd),
          ]);
          else if (node.matches(wordFieldSelector)) key = 'field:' + JSON.stringify([
            readWordField(node), options.formatting ? domWordRunFormat(node, format) : undefined,
          ]);
          else if (node.matches(wordCitationSelector)) key = 'citation:' + JSON.stringify([
            readWordCitation(node), options.formatting ? domWordRunFormat(node, format) : undefined,
          ]);
          else if (node.matches(wordEquationSelector)) key = 'equation:' + wordEquationAtomXml(node);
          else if (node.matches(wordPictureSelector)) {
            const src = node.querySelector('img')?.getAttribute('src') || '';
            if (!imageIds.has(src)) imageIds.set(src, imageIds.size);
            key = 'image:' + imageIds.get(src) + (options.formatting
              ? JSON.stringify([readWordPicture(node), node.querySelector('img')?.alt]) : '');
          } else if (node.dataset.wordNote) key = 'note:' + node.dataset.wordNote + ':' + node.title;
          else if (node.hasAttribute('data-word-tab')) key = 'tab';
          else if (node.hasAttribute('data-word-page-break')) key = 'page-break';
          output.push({ key, object: node });
        } else {
          const current = domWordRunFormat(node, format);
          for (const child of Array.from(node.childNodes))
            collect(child, current, node.getAttribute('href') || link);
        }
      }
    }
    const placeholder = block.childNodes.length === 1 && block.firstElementChild?.tagName === 'BR';
    if (!placeholder) {
      const format = domWordRunFormat(block);
      for (const node of Array.from(block.childNodes)) collect(node, format, '');
      flush();
    }
    return output;
  };

  function appendRun(parent: HTMLElement | DocumentFragment, run: Run, former?: WordRunFormat) {
    let target = parent;
    if (run.link) {
      const existing = parent.lastElementChild;
      if (existing?.tagName === 'A' && existing.getAttribute('href') === run.link) target = existing as HTMLElement;
      else {
        const anchor = owner.createElement('a');
        anchor.setAttribute('href', run.link);
        parent.append(anchor);
        target = anchor;
      }
    }
    const span = owner.createElement('span');
    applyWordRunFormat(span, run.format);
    if (former) span.setAttribute(wordRunChange, JSON.stringify({ ...revision, before: former }));
    if (span.hasAttributes()) {
      const last = target.lastChild;
      if (last instanceof HTMLElement && last.cloneNode(false).isEqualNode(span)) last.append(run.text);
      else { span.append(run.text); target.append(span); }
    } else if (target.lastChild instanceof Text) target.lastChild.appendData(run.text);
    else target.append(run.text);
  }

  function writeTokens(parent: HTMLElement | DocumentFragment, values: Token[], kind?: RevisionKind) {
    if (!kind) {
      for (const token of values) {
        if (token.object) parent.append(token.object.cloneNode(true));
        else for (const run of token.runs) appendRun(parent, run);
      }
      return;
    }
    let chunk = owner.createDocumentFragment();
    function flush() {
      if (!chunk.hasChildNodes()) return;
      parent.append(revisionNode(kind!, chunk, revision.author, revision.date));
      chunk = owner.createDocumentFragment();
    }
    for (const token of values) {
      if (token.object?.matches(markers)) {
        flush();
        parent.append(token.object.cloneNode(true));
      } else if (token.object) chunk.append(token.object.cloneNode(true));
      else for (const run of token.runs) appendRun(chunk, run);
    }
    flush();
  }

  function writeMatchedToken(parent: HTMLElement, a: Token, b: Token) {
    if (a.object || b.object || !a.runs || !b.runs || allSameParts(a.runs, b.runs)) {
      writeTokens(parent, [b]);
      return;
    }
    let i = 0, j = 0, offsetA = 0, offsetB = 0;
    while (i < a.runs.length && j < b.runs.length) {
      const x = a.runs[i], y = b.runs[j];
      const size = Math.min(x.text.length - offsetA, y.text.length - offsetB);
      const text = y.text.slice(offsetB, offsetB + size);
      if (x.link !== y.link) {
        writeTokens(parent, [{ key: a.key, runs: [{ ...x, text }] }], 'del');
        writeTokens(parent, [{ key: b.key, runs: [{ ...y, text }] }], 'ins');
      } else {
        const before = options.formatting && JSON.stringify(x.format) !== JSON.stringify(y.format) ? x.format : undefined;
        appendRun(parent, { ...y, text }, before);
      }
      offsetA += size;
      offsetB += size;
      if (offsetA === x.text.length) { i++; offsetA = 0; }
      if (offsetB === y.text.length) { j++; offsetB = 0; }
    }
  }

  function compareParagraph(a: HTMLElement, b: HTMLElement) {
    const copy = b.cloneNode(false) as HTMLElement;
    const before = wordParagraphAppearance(a);
    const after = wordParagraphAppearance(b);
    const effective = (style?: string) => style || 'Normal';
    if (options.formatting && (effective(before.style) !== effective(after.style) ||
        before.outline !== after.outline || before.pageBreak !== after.pageBreak ||
        JSON.stringify(before.format) !== JSON.stringify(after.format))) {
      const originalStyle = before.style || (/^H[1-6]$/.test(b.tagName) ? 'Normal' : undefined);
      copy.setAttribute(wordParagraphChange, JSON.stringify({ ...revision, before: { ...before, style: originalStyle } }));
    }
    if (a.childNodes.length === b.childNodes.length && Array.from(a.childNodes).every((node, i) => node.isEqualNode(b.childNodes[i])) &&
        (!options.formatting || JSON.stringify(domWordRunFormat(a)) === JSON.stringify(domWordRunFormat(b)))) {
      copy.append(...Array.from(b.childNodes, node => node.cloneNode(true)));
      return copy;
    }
    applyWordRunFormat(copy, {});
    const from = tokens(a), to = tokens(b);
    forWordSequenceMatches(from, to, matches(from, to, token => token.key), (removed, added) => {
      writeTokens(copy, removed, 'del');
      writeTokens(copy, added, 'ins');
    }, (old, next) => writeMatchedToken(copy, old, next));
    if (!copy.hasChildNodes()) copy.append(owner.createElement('br'));
    return copy;
  }

  function blockMark(node: HTMLElement, kind: RevisionKind) {
    node.setAttribute(wordBlockChange, JSON.stringify({ ...revision, kind }));
    node.contentEditable = 'false';
  }
  function whole(source: HTMLElement, kind: RevisionKind): HTMLElement {
    const copy = source.cloneNode(false) as HTMLElement;
    if (source instanceof HTMLTableElement) {
      const table = source.cloneNode(true) as HTMLTableElement;
      for (const row of Array.from(table.rows)) blockMark(row, kind);
      return table;
    }
    if (leafParagraph(source)) {
      copy.append(...Array.from(source.childNodes, child => child.cloneNode(true)));
      blockMark(copy, kind);
    } else {
      for (const child of blocks(source))
        if (!child.matches(generatedBlocks) || kind === 'ins')
          copy.append(child.matches(generatedBlocks) ? child.cloneNode(true) : whole(child, kind));
    }
    return copy;
  }

  function compareTable(a: HTMLTableElement, b: HTMLTableElement) {
    const first = readWordTable(a), last = readWordTable(b);
    const heading = (row: HTMLTableRowElement) => row.parentElement?.tagName === 'THEAD' ? 'head' : 'body';
    const rowShape = (row: HTMLTableRowElement) => JSON.stringify([heading(row), Array.from(row.cells, cell => [cell.colSpan, cell.rowSpan])]);
    const hasRowspans = [...first.cells, ...last.cells].some(cell => cell.rowSpan > 1);
    if (first.columnCount !== last.columnCount ||
        (hasRowspans && (first.rows.length !== last.rows.length ||
          first.rows.some((row, i) => rowShape(row) !== rowShape(last.rows[i])))))
      return [whole(a, 'del'), whole(b, 'ins')];
    if (options.formatting && (a.style.width !== b.style.width ||
        JSON.stringify(wordTableWidths(a, first.columnCount)) !== JSON.stringify(wordTableWidths(b, last.columnCount))))
      if (!limits.includes('表格宽度沿用修订后文档')) limits.push('表格宽度沿用修订后文档');
    const output = b.cloneNode(false) as HTMLTableElement;
    for (const colgroup of Array.from(b.children).filter(node => node.tagName === 'COLGROUP')) output.append(colgroup.cloneNode(true));
    const body = output.createTBody();
    function append(row: HTMLTableRowElement, type: 'head' | 'body') {
      (type === 'head' ? output.tHead || output.createTHead() : body).append(row);
    }
    function paired(old: HTMLTableRowElement, next: HTMLTableRowElement) {
      if (rowShape(old) !== rowShape(next)) {
        append(wholeRow(old, 'del'), heading(old));
        append(wholeRow(next, 'ins'), heading(next));
        return;
      }
      const row = next.cloneNode(false) as HTMLTableRowElement;
      for (const [index, revisedCell] of Array.from(next.cells).entries()) {
        const cell = revisedCell.cloneNode(false) as HTMLTableCellElement;
        const originalCell = old.cells[index];
        const children = compareBlocks(blocks(originalCell), blocks(revisedCell)).map(piece => piece.node);
        cell.append(...children);
        if (!cell.hasChildNodes()) cell.append(owner.createElement('p'));
        row.append(cell);
      }
      append(row, heading(next));
    }
    function wholeRow(row: HTMLTableRowElement, kind: RevisionKind) {
      const copy = row.cloneNode(true) as HTMLTableRowElement;
      blockMark(copy, kind);
      return copy;
    }
    if (hasRowspans) for (const [i, row] of first.rows.entries()) paired(row, last.rows[i]);
    else {
      const key = (row: HTMLTableRowElement) => rowShape(row) + JSON.stringify(Array.from(row.cells, cell => cell.textContent));
      forWordSequenceMatches(first.rows, last.rows, matches(first.rows, last.rows, key), (removed, added) => {
        const count = Math.min(removed.length, added.length);
        for (let i = 0; i < count; i++) paired(removed[i], added[i]);
        for (const row of removed.slice(count)) append(wholeRow(row, 'del'), heading(row));
        for (const row of added.slice(count)) append(wholeRow(row, 'ins'), heading(row));
      }, paired);
    }
    return [output];
  }

  function comparePair(a: HTMLElement, b: HTMLElement): HTMLElement[] {
    if (a.matches(generatedBlocks)) return [b.cloneNode(true) as HTMLElement];
    if (a instanceof HTMLTableElement && b instanceof HTMLTableElement) return compareTable(a, b);
    if (leafParagraph(a) && leafParagraph(b)) return [compareParagraph(a, b)];
    const sameList = a.matches('ol,ul') && ['type', 'start'].every(key => a.getAttribute(key) === b.getAttribute(key));
    if (a.matches('ol,ul') && !sameList) return [whole(a, 'del'), whole(b, 'ins')];
    const copy = b.cloneNode(false) as HTMLElement;
    const inlineOriginal = leafParagraph(a) ? [a] : blocks(a);
    const inlineRevised = leafParagraph(b) ? [b] : blocks(b);
    copy.append(...compareBlocks(inlineOriginal, inlineRevised).map(piece => piece.node));
    return [copy];
  }

  function compareBlocks(from: HTMLElement[], to: HTMLElement[]): Piece[] {
    const output: Piece[] = [];
    function change(a: HTMLElement, b: HTMLElement) {
      for (const node of comparePair(a, b)) output.push({ node, revised: b });
    }
    function removed(node: HTMLElement) {
      if (!node.matches(generatedBlocks)) output.push({ node: whole(node, 'del') });
    }
    function inserted(node: HTMLElement) {
      output.push({ node: node.matches(generatedBlocks) ? node.cloneNode(true) as HTMLElement : whole(node, 'ins'), revised: node });
    }
    forWordSequenceMatches(from, to, matches(from, to, blockKey), (old, next) => {
      let a = 0, b = 0;
      while (a < old.length && b < next.length) {
        if (family(old[a]) === family(next[b])) change(old[a++], next[b++]);
        else if (next.slice(b + 1).some(node => family(node) === family(old[a]))) inserted(next[b++]);
        else removed(old[a++]);
      }
      old.slice(a).forEach(removed);
      next.slice(b).forEach(inserted);
    }, change);
    return output;
  }

  const aRoots = documentSections(left.body);
  const bRoots = documentSections(right.body);
  const oldBlocks = (aRoots.length ? aRoots : [left.body]).flatMap(blocks);
  const newBlocks = (bRoots.length ? bRoots : [right.body]).map(blocks);
  const groups = new Map(newBlocks.flatMap((group, index) => group.map(node => [node, index] as const)));
  const result = owner.createElement('div');
  const targets = bRoots.length ? bRoots.map(section => result.appendChild(section.cloneNode(false) as HTMLElement)) : [result];
  let group = 0;
  for (const { node, revised: basis } of compareBlocks(oldBlocks, newBlocks.flat())) {
    if (basis) group = groups.get(basis) ?? group;
    targets[group].append(node);
  }
  rekeyComments(result, index => String(index));
  const changes = wordRevisionEntries(result).length;
  return {
    document: { html: result.innerHTML, layout: revised.layout, bibliography: revised.bibliography, styles } satisfies WordDocument,
    changes, limits, hadRevisions: !!(left.revisions || right.revisions),
  };
}
