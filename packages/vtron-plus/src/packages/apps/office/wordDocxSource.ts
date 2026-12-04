import JSZip from 'jszip';
import type { WordPageLayout } from './wordFormats';
import { patchWordDocxPageText, type WordSectionChange } from './wordDocxPageText';
import { patchWordDocxTables } from './wordDocxTables';
import { patchWordDocxPictures } from './wordDocxPictures';
import { wordParagraphProperties } from './wordParagraph';
import type { WordParagraphStyle } from './wordStyles';
import {
  changedWordStyles, patchWordDocxStyles, patchWordParagraphFormat, setWordParagraphOutline,
  setWordParagraphPageBreak, setWordParagraphStyle, wordParagraphMarkProperties,
} from './wordDocxStyles';
import { collectWordDocxCommentEdits, patchWordDocxComments } from './wordDocxComments';
import { patchWordDocxRevisionRuns, setWordDocxRevision, wordDocxRevisionIds } from './wordDocxRevisions';
import { readWordField, wordFieldSelector } from './wordFields';
import {
  defaultWordBibliography, wordBibliographySelector, wordBibliographyTitle, wordCitationNodes, wordCitationOrder, wordSourceKey,
  type WordBibliography,
} from './wordBibliography';
import { parseWordCitationInstruction, patchWordDocxBibliography } from './wordDocxBibliography';
import { wordBibliographyContentXml, wordCitationRunsXml } from './wordDocxFields';
import { domWordRunFormat, wordRunPropertiesXml } from './wordRunFormat';
import { wordEscape } from './wordFormats';
import { nativeWordEquations, readWordEquation, wordEquationSelector, wordEquationSource } from './wordMath';
import { readWordBreakChange, readWordParagraphChange, wordBreakChange, wordParagraphAppearance, wordParagraphChange } from './wordRevisions';

const wordNamespace = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const xmlNamespace = 'http://www.w3.org/XML/1998/namespace';
const documentPath = 'word/document.xml';
const docxMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const wordParagraphSource = 'data-word-source-paragraph';

export interface WordDocxSource {
  data: ArrayBuffer | string;
  document: XMLDocument;
  html: string;
  layout: WordPageLayout;
  tracking: boolean;
  styles: WordParagraphStyle[];
  bibliography?: WordBibliography;
}

interface TextEdit {
  start: number;
  end: number;
  text: string;
  usePreviousRun?: boolean;
}

const wordElement = (node: Element, name: string) =>
  node.namespaceURI === wordNamespace && node.localName === name;
const wordChild = (parent: Element, name: string) =>
  Array.from(parent.children).find(node => wordElement(node, name));

function wordProperty(parent: Element, name: string, following: readonly string[] = []) {
  const existing = wordChild(parent, name);
  if (existing) return existing;
  const next = Array.from(parent.children).find(node =>
    node.namespaceURI === wordNamespace && following.includes(node.localName));
  return parent.insertBefore(parent.ownerDocument.createElementNS(wordNamespace, 'w:' + name), next || null);
}

const setWordValue = (node: Element, name: string, value: string | number) =>
  node.setAttributeNS(wordNamespace, 'w:' + name, String(value));

function textRuns(paragraph: Element, includeTabs = false) {
  const runs = Array.from(paragraph.children).filter(el => !wordElement(el, 'pPr'));
  if (runs.every(run => wordElement(run, 'r') &&
      Array.from(run.children).every(el => wordElement(el, 'rPr') || wordElement(el, 't') || (includeTabs && wordElement(el, 'tab'))))) return runs;
}

/** Compare the rendered inline structure and find edits within the same formatting span. */
function paragraphTextEdits(before: HTMLElement, after: HTMLElement): TextEdit[] | undefined {
  if (before.tagName !== after.tagName || !before.cloneNode().isEqualNode(after.cloneNode())) return;
  const old = before.cloneNode(true) as HTMLElement;
  const current = after.cloneNode(true) as HTMLElement;
  const removeEmptyParagraphBreak = (el: HTMLElement) => {
    if (el.childNodes.length === 1 && el.firstElementChild?.tagName === 'BR') el.replaceChildren();
  };
  removeEmptyParagraphBreak(old);
  removeEmptyParagraphBreak(current);
  old.normalize();
  current.normalize();
  let offset = 0;
  const edits: TextEdit[] = [];
  function compare(a: Node, b: Node): boolean {
    if (a.nodeType === Node.TEXT_NODE && b.nodeType === Node.TEXT_NODE) {
      const from = a.nodeValue!;
      const to = b.nodeValue!;
      if (from !== to) {
        let prefix = 0;
        let suffix = 0;
        const limit = Math.min(from.length, to.length);
        while (prefix < limit && from[prefix] === to[prefix]) prefix++;
        while (suffix < limit - prefix && from[from.length - suffix - 1] === to[to.length - suffix - 1]) suffix++;
        edits.push({ start: offset + prefix, end: offset + from.length - suffix, text: to.slice(prefix, to.length - suffix),
          usePreviousRun: prefix === from.length,
        });
      }
      offset += from.length;
      return true;
    }
    if (a.nodeType !== Node.ELEMENT_NODE || b.nodeType !== Node.ELEMENT_NODE ||
        !a.cloneNode().isEqualNode(b.cloneNode())) return false;
    if (a.childNodes.length !== b.childNodes.length) return false;
    return Array.from(a.childNodes).every((node, index) => compare(node, b.childNodes[index]));
  }
  if (!old.hasChildNodes() && current.childNodes.length === 1 && current.firstChild?.nodeType === Node.TEXT_NODE)
    return [{ start: 0, end: 0, text: current.textContent! }];
  if (!current.hasChildNodes() && old.childNodes.length === 1 && old.firstChild?.nodeType === Node.TEXT_NODE)
    return [{ start: 0, end: old.textContent!.length, text: '' }];
  return compare(old, current) ? edits : undefined;
}

function setText(node: Element, text: string) {
  node.textContent = text;
  if (/^\s|\s$/.test(text)) node.setAttributeNS(xmlNamespace, 'xml:space', 'preserve');
}

function patchText(original: Element, before: HTMLElement, after: HTMLElement) {
  const edits = paragraphTextEdits(before, after);
  if (!edits?.length) return false;
  // Patching runs that also contain fields, drawings or revision markers would require
  // mapping those objects into the editing surface. Keep their XML intact on this path.
  const runs = textRuns(original, true);
  if (!runs) return false;
  const nodes = runs.flatMap(run => Array.from(run.children).filter(el => wordElement(el, 't') || wordElement(el, 'tab')));
  const textValue = (node: Element) => wordElement(node, 'tab') ? '\t' : node.textContent || '';
  if (nodes.map(textValue).join('') !== before.textContent) return false;

  if (!nodes.length) {
    const run = original.ownerDocument.createElementNS(wordNamespace, 'w:r');
    const text = original.ownerDocument.createElementNS(wordNamespace, 'w:t');
    setText(text, edits[0].text);
    run.append(text);
    original.append(run);
    return true;
  }

  const ranges = nodes.map(node => {
    const value = textValue(node);
    return { node, value, start: 0, end: 0 };
  });
  let offset = 0;
  for (const range of ranges) {
    range.start = offset;
    offset += range.value.length;
    range.end = offset;
  }
  // Apply from right to left so earlier edits still use their original offsets.
  for (const edit of edits.reverse()) {
    // For insertion at the end of a span, use the run on that side of the boundary.
    const startIndex = ranges.findIndex(range => !wordElement(range.node, 'tab') && (edit.usePreviousRun
      ? range.start < edit.start && range.end >= edit.start
      : range.start <= edit.start && range.end > edit.start));
    if (startIndex < 0) return false;
    for (let i = startIndex; i < ranges.length; i++) {
      const { node, start, end } = ranges[i];
      if (i > startIndex && start >= edit.end) break;
      if (i !== startIndex && end <= edit.start) continue;
      if (wordElement(node, 'tab')) return false;
      const value = node.textContent || '';
      const left = Math.max(0, edit.start - start);
      const right = Math.max(left, edit.end - start);
      setText(node, value.slice(0, left) + (i === startIndex ? edit.text : '') + value.slice(right));
    }
  }
  return true;
}

function patchParagraphTabs(original: Element, before: HTMLElement, after: HTMLElement) {
  function extract(block: HTMLElement, normalizeSpace = false) {
    const clone = block.cloneNode(true) as HTMLElement;
    const markers = Array.from(clone.querySelectorAll<HTMLElement>('[data-word-tab]'));
    const positions = markers.map((marker, index) => {
      const prior = document.createRange();
      prior.selectNodeContents(clone);
      prior.setEndBefore(marker);
      return prior.toString().length - index;
    });
    if (normalizeSpace) {
      // Chromium makes a space beside a newly pasted inline marker non-breaking
      // to keep it visible. Keep the original character in the DOCX run.
      for (const marker of markers) {
        const next = marker.nextSibling;
        const previous = marker.previousSibling;
        if (next?.nodeType === Node.TEXT_NODE) next.nodeValue = next.nodeValue!.replace(/^\u00a0+/, value => ' '.repeat(value.length));
        if (previous?.nodeType === Node.TEXT_NODE) previous.nodeValue = previous.nodeValue!.replace(/\u00a0+$/, value => ' '.repeat(value.length));
      }
    }
    markers.forEach(marker => marker.remove());
    clone.normalize();
    if (clone.childNodes.length === 1 && clone.firstElementChild?.tagName === 'BR') clone.replaceChildren();
    return { clone, positions };
  }
  const first = extract(before), last = extract(after);
  if (JSON.stringify(first.positions) === JSON.stringify(last.positions)) return false;
  if (!first.clone.isEqualNode(last.clone) && !first.clone.isEqualNode(extract(after, true).clone)) return false;
  const runs = textRuns(original, true);
  if (!runs) return false;
  const nodes = runs.flatMap(run => Array.from(run.children).filter(el => !wordElement(el, 'rPr')));
  const native = nodes.filter(node => wordElement(node, 't'));
  if (native.map(node => node.textContent || '').join('') !== first.clone.textContent) return false;
  nodes.filter(el => wordElement(el, 'tab')).forEach(el => el.remove());
  if (!native.length) {
    const doc = original.ownerDocument;
    const run = runs[0] || original.appendChild(doc.createElementNS(wordNamespace, 'w:r'));
    for (const _ of last.positions) run.append(doc.createElementNS(wordNamespace, 'w:tab'));
    return true;
  }
  let start = 0;
  for (const [index, node] of native.entries()) {
    const text = node.textContent || '';
    const end = start + text.length;
    const cuts = last.positions.filter(offset => offset >= start && (offset < end || (index === native.length - 1 && offset === end)));
    if (cuts.length) {
      const doc = original.ownerDocument;
      const replacements: Element[] = [];
      let from = 0;
      for (const [i, cut] of [...cuts, end].entries()) {
        const to = cut - start;
        if (to > from) {
          const part = node.cloneNode() as Element;
          setText(part, text.slice(from, to));
          replacements.push(part);
        }
        if (i < cuts.length) replacements.push(doc.createElementNS(wordNamespace, 'w:tab'));
        from = to;
      }
      node.replaceWith(...replacements);
    }
    start = end;
  }
  return true;
}

const paragraphStyles = [...Object.values(wordParagraphProperties), 'text-align', 'line-height', 'break-before', 'page-break-before'];
const paragraphAttributes = ['data-word-style', 'data-word-outline', 'data-word-outline-explicit', 'data-word-line-rule',
  'data-word-tabs', wordParagraphChange, wordBreakChange];

function patchParagraph(original: Element, before: HTMLElement, after: HTMLElement, requiredStyles: Set<string>, nextId: () => string) {
  const copyWithoutParagraphStyles = (block: HTMLElement) => {
    const copy = block.cloneNode(true) as HTMLElement;
    paragraphStyles.forEach(name => copy.style.removeProperty(name));
    paragraphAttributes.forEach(name => copy.removeAttribute(name));
    if (!copy.style.length) copy.removeAttribute('style');
    return copy;
  };
  const old = copyWithoutParagraphStyles(before);
  const current = copyWithoutParagraphStyles(after);
  if (!old.isEqualNode(current) && !patchParagraphTabs(original, old, current) &&
      !patchWordDocxRevisionRuns(original, old, [{ xml: original, block: current }], nextId) && !patchText(original, old, current)) return false;
  return patchParagraphProperties(original, before, after, requiredStyles, nextId);
}

function patchParagraphProperties(original: Element, before: HTMLElement, after: HTMLElement, requiredStyles: Set<string>, nextId: () => string) {
  const previous = wordParagraphAppearance(before), current = wordParagraphAppearance(after);
  const previousChange = readWordParagraphChange(before), revision = readWordParagraphChange(after);
  const previousBreak = readWordBreakChange(before), boundary = readWordBreakChange(after);
  const propertiesChanged = JSON.stringify(previous) !== JSON.stringify(current);
  const revisionChanged = JSON.stringify(previousChange) !== JSON.stringify(revision);
  const breakChanged = JSON.stringify(previousBreak) !== JSON.stringify(boundary);
  if (!propertiesChanged && !revisionChanged && !breakChanged) return true;

  const props = wordProperty(original, 'pPr', Array.from(original.children, child => child.localName));
  const oldRevision = wordChild(props, 'pPrChange');
  const snapshot = oldRevision ? wordChild(oldRevision, 'pPr') : undefined;
  let restored = false;
  if (revision) {
    const node = oldRevision || props.appendChild(props.ownerDocument.createElementNS(wordNamespace, 'w:pPrChange'));
    if (!snapshot) {
      const former = props.cloneNode() as Element;
      for (const child of Array.from(props.children))
        if (!['rPr', 'sectPr', 'pPrChange'].includes(child.localName)) former.append(child.cloneNode(true));
      node.append(former);
    }
    if (revisionChanged) setWordDocxRevision(node, revision, nextId);
  } else if (revisionChanged) {
    oldRevision?.remove();
    if (snapshot && JSON.stringify(current) === JSON.stringify(previousChange?.before)) {
      const paragraphMark = wordChild(props, 'rPr'), section = wordChild(props, 'sectPr');
      props.replaceChildren(...Array.from(snapshot.childNodes));
      if (paragraphMark) props.append(paragraphMark);
      if (section) props.append(section);
      if (!breakChanged) return true;
      restored = true;
    }
  }
  if (!restored) {
    if (current.style !== previous.style) {
      setWordParagraphStyle(props, current.style);
      if (current.style) requiredStyles.add(current.style);
    }
    if (current.outline !== previous.outline) setWordParagraphOutline(props, current.outline);
    if (current.pageBreak !== previous.pageBreak) setWordParagraphPageBreak(props, !!current.pageBreak);
    if (JSON.stringify(current.format) !== JSON.stringify(previous.format)) patchWordParagraphFormat(props, previous.format, current.format);
  }
  if (breakChanged) {
    const mark = boundary ? wordParagraphMarkProperties(props) : wordChild(props, 'rPr');
    if (mark) {
      for (const kind of ['ins', 'del']) if (kind !== boundary?.kind) wordChild(mark, kind)?.remove();
      if (boundary) {
        const change = wordProperty(mark, boundary.kind, ['moveFrom', 'moveTo', 'rStyle', 'rFonts', 'b', 'i', 'rPrChange']);
        setWordDocxRevision(change, boundary, nextId);
      } else if (!mark.hasChildNodes() && !mark.hasAttributes()) mark.remove();
    }
  }
  return true;
}

function insertTrackedParagraphs(anchor: Element, before: HTMLElement, blocks: HTMLElement[],
    requiredStyles: Set<string>, nextId: () => string) {
  const props = wordChild(anchor, 'pPr');
  if (props && ['sectPr', 'pPrChange'].some(key => wordChild(props, key))) return;
  if (readWordBreakChange(before)) return;
  const targets = blocks.map((block, index) => {
    if (index === 0) return { block, xml: anchor };
    const xml = anchor.ownerDocument.createElementNS(wordNamespace, 'w:p');
    if (props) xml.append(props.cloneNode(true));
    return { block, xml };
  });
  if (!patchWordDocxRevisionRuns(anchor, before, targets, nextId)) return;
  anchor.after(...targets.slice(1).map(target => target.xml));
  for (const { block, xml } of targets) {
    if (!patchParagraphProperties(xml, before, block, requiredStyles, nextId)) return;
  }
  return targets;
}

function insertPlainParagraph(anchor: Element, previous: HTMLElement, block: HTMLElement) {
  // Native Enter carries the source marker forward when it splits an HTML paragraph.
  // Reuse the paragraph and run properties only when the new block's visible format agrees.
  if (block.tagName !== 'P' || !block.cloneNode().isEqualNode(previous.cloneNode()) ||
      block.querySelector(':not(br)') || block.querySelectorAll('br').length > (block.textContent ? 0 : 1)) return;
  const props = wordChild(anchor, 'pPr');
  if (props && wordChild(props, 'sectPr')) return;
  const runs = textRuns(anchor);
  if (!runs) return;
  const runProps = runs.map(run => wordChild(run, 'rPr'));
  const format = runProps[0];
  if (runProps.some(node => format ? !format.isEqualNode(node || null) : node)) return;
  const doc = anchor.ownerDocument;
  const paragraph = doc.createElementNS(wordNamespace, 'w:p');
  if (props) paragraph.append(props.cloneNode(true));
  if (block.textContent) {
    const run = doc.createElementNS(wordNamespace, 'w:r');
    const text = doc.createElementNS(wordNamespace, 'w:t');
    if (format) run.append(format.cloneNode(true));
    setText(text, block.textContent);
    run.append(text);
    paragraph.append(run);
  }
  anchor.after(paragraph);
  return paragraph;
}

function equalDocumentStructure(before: HTMLElement, after: HTMLElement) {
  // The editor rebuilds the visible TOC from headings. The saved Word field is
  // preserved with its original formatting and can be refreshed in Word.
  for (const body of [before, after])
    body.querySelectorAll('[data-word-toc]').forEach(toc => toc.replaceChildren());
  return before.isEqualNode(after);
}

function referenceResultPatches(doc: XMLDocument, before: HTMLElement, after: HTMLElement, paragraphs: readonly Element[]) {
  const oldCitations = wordCitationNodes(before, true);
  const citations = wordCitationNodes(after, true);
  const oldLists = Array.from(before.querySelectorAll<HTMLElement>(wordBibliographySelector));
  const lists = Array.from(after.querySelectorAll<HTMLElement>(wordBibliographySelector));
  if (oldCitations.length !== citations.length || oldLists.length !== lists.length) return;
  const patches: { old: HTMLElement; current: HTMLElement; xml: Element; content: string }[] = [];
  const controls = (root: Element, type: 'citation' | 'bibliography') =>
    Array.from(root.getElementsByTagNameNS(wordNamespace, 'sdt')).flatMap(node => {
      const properties = wordChild(node, 'sdtPr'), content = wordChild(node, 'sdtContent');
      return properties && content && wordChild(properties, type) ? [content] : [];
    });
  const instruction = (node: Element) => Array.from(node.getElementsByTagNameNS(wordNamespace, 'instrText'),
    run => run.textContent).join('').trim();
  const selector = '[' + wordParagraphSource + ']';
  const positions = new Map<Element, number>();
  const nativeCitations = new Map<Element, Element[]>();
  for (const [index, previous] of oldCitations.entries()) {
    const current = citations[index];
    const paragraph = previous.node.closest(selector);
    const numberInParagraph = paragraph ? positions.get(paragraph) || 0 : 0;
    if (paragraph) positions.set(paragraph, numberInParagraph + 1);
    if (previous.node.isEqualNode(current.node)) continue;
    const key = paragraph?.getAttribute(wordParagraphSource);
    if (!key || key !== current.node.closest(selector)?.getAttribute(wordParagraphSource)) return;
    const native = paragraphs[Number(key)];
    if (!native || !paragraph) return;
    let targets = nativeCitations.get(native);
    if (!targets) {
      targets = controls(native, 'citation');
      if (targets.length !== wordCitationNodes(paragraph as HTMLElement, true).length) return;
      nativeCitations.set(native, targets);
    }
    const field = targets[numberInParagraph];
    if (!field || JSON.stringify(parseWordCitationInstruction(instruction(field))) !== JSON.stringify(previous.citation)) return;
    const style = wordRunPropertiesXml(domWordRunFormat(current.node), wordEscape);
    patches.push({
      old: previous.node, current: current.node, xml: field,
      content: wordCitationRunsXml(current.citation, current.node.textContent || '', style, wordEscape),
    });
  }
  if (oldLists.some((list, index) => !list.isEqualNode(lists[index]))) {
    const nativeLists = controls(doc.documentElement, 'bibliography');
    if (nativeLists.length !== oldLists.length) return;
    const render = (entry: HTMLElement) => Array.from(entry.childNodes, node => {
      const text = wordEscape(node.textContent || '');
      const style = node instanceof HTMLElement && node.tagName === 'I' ? '<w:rPr><w:i/></w:rPr>' : '';
      return `<w:r>${style}<w:t xml:space="preserve">${text}</w:t></w:r>`;
    }).join('');
    for (const [index, old] of oldLists.entries()) {
      const current = lists[index];
      if (old.isEqualNode(current)) continue;
      const field = nativeLists[index];
      if (!/^BIBLIOGRAPHY(?:\s|$)/i.test(instruction(field)) || wordBibliographyTitle(old) !== wordBibliographyTitle(current)) return;
      if (Array.from(current.children).some(node => node.tagName !== 'P' || node.querySelector(':not(i)'))) return;
      patches.push({ old, current, xml: field, content: wordBibliographyContentXml(current, render, wordEscape) });
    }
  }
  // Leave the structures available to the normal paragraph comparison.
  // Only the original field result will be replaced in the saved package.
  for (const patch of patches) patch.current.replaceWith(patch.old.cloneNode(true));
  return patches;
}

function equationResultPatches(doc: XMLDocument, before: HTMLElement, after: HTMLElement) {
  const original = Array.from(before.querySelectorAll(wordEquationSelector));
  const current = Array.from(after.querySelectorAll(wordEquationSelector));
  if (original.length !== current.length) return;
  if (original.every((node, index) => node.isEqualNode(current[index]))) return [];
  const native = nativeWordEquations(doc);
  const selector = '[' + wordParagraphSource + ']';
  const patches: { xml: Element; replacement: Element }[] = [];
  for (const [index, previous] of original.entries()) {
    const next = current[index];
    if (previous.isEqualNode(next)) continue;
    const id = previous.getAttribute(wordEquationSource);
    const paragraph = previous.closest(selector);
    if (id === null || id !== next.getAttribute(wordEquationSource) ||
        paragraph?.getAttribute(wordParagraphSource) !== next.closest(selector)?.getAttribute(wordParagraphSource)) return;
    const xml = native[Number(id)];
    const replacement = readWordEquation(next);
    if (!xml || !replacement) return;
    patches.push({ xml, replacement });
    next.replaceWith(previous.cloneNode(true));
  }
  return patches;
}

function patchPageGeometry(properties: Element, before: WordPageLayout, after: WordPageLayout) {
  const { width, height, orientation, margins } = after;
  const { width: oldWidth, height: oldHeight, orientation: oldOrientation, margins: oldMargins } = before;
  const doc = properties.ownerDocument;
  if (after.sectionStart !== before.sectionStart) {
    const order = ['headerReference', 'footerReference', 'footnotePr', 'endnotePr'];
    const type = wordChild(properties, 'type') || properties.insertBefore(
      doc.createElementNS(wordNamespace, 'w:type'),
      Array.from(properties.children).find(el => !order.includes(el.localName)) || null
    );
    setWordValue(type, 'val', after.sectionStart);
  }
  function pageProperty(name: 'pgSz' | 'pgMar', predecessors: string[]) {
    const existing = wordChild(properties, name);
    if (existing) return existing;
    const next = Array.from(properties.children).find(el => !predecessors.includes(el.localName));
    return properties.insertBefore(doc.createElementNS(wordNamespace, 'w:' + name), next || null);
  }
  const predecessors = ['headerReference', 'footerReference', 'footnotePr', 'endnotePr', 'type'];
  if (width !== oldWidth || height !== oldHeight || orientation !== oldOrientation) {
    const size = pageProperty('pgSz', predecessors);
    setWordValue(size, 'w', width);
    setWordValue(size, 'h', height);
    setWordValue(size, 'orient', orientation);
  }
  const sides = Object.keys(margins) as (keyof typeof margins)[];
  const changedMargins = sides.filter(side => margins[side] !== oldMargins[side]);
  if (changedMargins.length) {
    const isNew = !wordChild(properties, 'pgMar');
    const margin = pageProperty('pgMar', [...predecessors, 'pgSz']);
    if (isNew) {
      setWordValue(margin, 'header', before.header.distance);
      setWordValue(margin, 'footer', before.footer.distance);
      setWordValue(margin, 'gutter', 0);
    }
    for (const side of isNew ? sides : changedMargins) setWordValue(margin, side, margins[side]);
  }
}

function patchSections(xml: Element, before: HTMLElement, after: HTMLElement, oldLayout: WordPageLayout, layout: WordPageLayout) {
  const originalSections = Array.from(before.querySelectorAll<HTMLElement>(':scope > div[data-word-section]'));
  const currentSections = Array.from(after.querySelectorAll<HTMLElement>(':scope > div[data-word-section]'));
  if (originalSections.length !== currentSections.length) return;
  function update(element: Element | undefined, before: WordPageLayout, after: WordPageLayout): WordSectionChange {
    const properties = element || xml.appendChild(xml.ownerDocument.createElementNS(wordNamespace, 'w:sectPr'));
    patchPageGeometry(properties, before, after);
    return { element: properties, before, after };
  }
  const finalProperties = wordChild(xml, 'sectPr');
  if (!originalSections.length)
    return !finalProperties && JSON.stringify(oldLayout) === JSON.stringify(layout)
      ? [] : [update(finalProperties, oldLayout, layout)];

  const sectionBreaks = Array.from(xml.children).filter(el => wordElement(el, 'p')).flatMap(el => {
    const props = wordChild(el, 'pPr');
    const section = props && wordChild(props, 'sectPr');
    return section ? [section] : [];
  });
  if (sectionBreaks.length + 1 !== originalSections.length) return;
  return currentSections.map((block, i) => {
    const original = originalSections[i].dataset.wordSection!;
    const properties = i < sectionBreaks.length ? sectionBreaks[i] : finalProperties;
    const change = update(properties, JSON.parse(original), JSON.parse(block.dataset.wordSection!));
    block.dataset.wordSection = original;
    return change;
  });
}

export async function saveWordDocxSource(
  source: WordDocxSource, html: string, layout: WordPageLayout, tracking: boolean, styles: WordParagraphStyle[],
  bibliography = defaultWordBibliography(),
): Promise<Blob | undefined> {
  const trackingChanged = source.tracking !== tracking;
  const sourcesChanged = JSON.stringify(source.bibliography || defaultWordBibliography()) !== JSON.stringify(bibliography);
  const sameSettings = !trackingChanged && !sourcesChanged && JSON.stringify(source.layout) === JSON.stringify(layout)
    && !changedWordStyles(source.styles, styles).changed.length;
  const originalBlob = () => {
    const bytes = typeof source.data === 'string' ? Uint8Array.from(atob(source.data), s => s.charCodeAt(0)) : source.data;
    return new Blob([bytes], { type: docxMime });
  };
  if (sameSettings && html === source.html) return originalBlob();
  const parser = new DOMParser();
  const before = parser.parseFromString(source.html, 'text/html').body;
  const after = parser.parseFromString(html, 'text/html').body;
  // PAGEREF uses the browser's pagination for display. Keep Word's own cached
  // number and field code when only that display result changed.
  for (const body of [before, after])
    body.querySelectorAll(wordFieldSelector).forEach(node => {
      if (readWordField(node)?.kind === 'page') node.replaceChildren();
    });
  if (sameSettings && before.isEqualNode(after)) return originalBlob();
  const doc = source.document.cloneNode(true) as XMLDocument;
  const paragraphs = Array.from(doc.getElementsByTagNameNS(wordNamespace, 'p'));
  const citations = wordCitationNodes(after);
  const equationPatches = equationResultPatches(doc, before, after);
  if (!equationPatches) return;
  const referencePatches = referenceResultPatches(doc, before, after, paragraphs);
  if (!referencePatches) return;
  const citationOrder = sourcesChanged || referencePatches.length
    ? wordCitationOrder(citations, bibliography.sources.map(source => wordSourceKey(source.tag))) : undefined;
  const nextRevisionId = wordDocxRevisionIds(doc);
  const commentEdits = collectWordDocxCommentEdits(before, after, wordParagraphSource);
  if (!commentEdits) return;
  const xml = doc.getElementsByTagNameNS(wordNamespace, 'body')[0];
  const sectionChanges = patchSections(xml, before, after, source.layout, layout);
  if (!sectionChanges) return;
  if (!patchWordDocxTables(doc, before, after, layout)) return;
  if (!patchWordDocxPictures(doc, before, after)) return;
  const selector = '[' + wordParagraphSource + ']';
  const originalBlocks = Array.from(before.querySelectorAll<HTMLElement>(selector));
  const currentBlocks = Array.from(after.querySelectorAll<HTMLElement>(selector));
  let index = 0;
  const matched = new Map<HTMLElement, Element>();
  const requiredStyles = new Set<string>();
  const restore: { block: HTMLElement; original?: HTMLElement }[] = [];
  for (let position = 0; position < currentBlocks.length; position++) {
    const block = currentBlocks[position];
    const original = originalBlocks[index];
    const id = block.getAttribute(wordParagraphSource);
    if (id !== original?.getAttribute(wordParagraphSource)) {
      const previous = block.previousElementSibling as HTMLElement | null;
      const anchor = previous && matched.get(previous);
      const inserted = anchor && insertPlainParagraph(anchor, previous, block);
      if (!inserted) return;
      matched.set(block, inserted);
      restore.push({ block });
      continue;
    }
    const paragraph = paragraphs[Number(id)];
    if (!paragraph) return;
    const splitBlocks = [block];
    while (readWordBreakChange(splitBlocks[splitBlocks.length - 1])?.kind === 'ins') {
      const next = currentBlocks[position + splitBlocks.length];
      if (!next || next.getAttribute(wordParagraphSource) !== id || splitBlocks[splitBlocks.length - 1].nextElementSibling !== next) break;
      splitBlocks.push(next);
    }
    if (splitBlocks.length > 1) {
      const inserted = insertTrackedParagraphs(paragraph, original, splitBlocks, requiredStyles, nextRevisionId);
      if (!inserted) return;
      for (const [i, { block, xml }] of inserted.entries()) {
        matched.set(block, xml);
        restore.push({ block, original: i === 0 ? original : undefined });
      }
      position += splitBlocks.length - 1;
      index++;
      continue;
    }
    matched.set(block, paragraph);
    index++;
    if (!original.isEqualNode(block)) {
      if (!patchParagraph(paragraph, original, block, requiredStyles, nextRevisionId)) return;
      restore.push({ block, original });
    }
  }
  if (index !== originalBlocks.length) return;
  for (const { block, original } of restore) {
    if (original) block.replaceWith(original.cloneNode(true));
    else block.remove();
  }
  if (!equalDocumentStructure(before, after)) return;
  const zip = await JSZip.loadAsync(source.data, typeof source.data === 'string' ? { base64: true } : undefined);
  if (!await patchWordDocxComments(zip, doc, commentEdits, matched)) return;
  if (!await patchWordDocxStyles(zip, source.styles, styles, requiredStyles)) return;
  if (!await patchWordDocxPageText(zip, sectionChanges, trackingChanged ? tracking : undefined)) return;
  if (citationOrder && !await patchWordDocxBibliography(zip, bibliography, citationOrder)) return;
  for (const patch of referencePatches) {
    const parsed = parser.parseFromString('<w:root xmlns:w="' + wordNamespace + '">' + patch.content + '</w:root>', 'application/xml');
    if (parsed.documentElement.namespaceURI !== wordNamespace) return;
    patch.xml.replaceChildren(...Array.from(parsed.documentElement.childNodes, child => doc.importNode(child, true)));
  }
  for (const patch of equationPatches) patch.xml.replaceWith(doc.importNode(patch.replacement, true));
  if (!doc.isEqualNode(source.document))
    zip.file(documentPath, new XMLSerializer().serializeToString(doc), { createFolders: false });
  return zip.generateAsync({ type: 'blob', mimeType: docxMime, compression: 'DEFLATE' });
}
