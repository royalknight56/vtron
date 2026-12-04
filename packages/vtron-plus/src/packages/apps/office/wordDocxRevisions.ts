import { domWordRunFormat, readWordRunProperties, wordRunPropertiesXml, type WordRunFormat } from './wordRunFormat';
import {
  readWordRunChange, type WordRevisionAuthor, type WordRunChange,
} from './wordRevisions';

const w = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const space = 'http://www.w3.org/XML/1998/namespace';
const xmlChild = (node: Element | undefined, name: string) =>
  Array.from(node?.children || []).find(child => child.namespaceURI === w && child.localName === name);

export function wordDocxRevisionIds(doc: XMLDocument) {
  const taken = new Set(Array.from(doc.getElementsByTagNameNS(w, '*'))
    .map(el => el.getAttributeNS(w, 'id')).filter(id => id !== null));
  let index = 0;
  return () => {
    while (taken.has(String(index))) index++;
    const id = String(index++);
    taken.add(id);
    return id;
  };
}

export function setWordDocxRevision(node: Element, metadata: WordRevisionAuthor, nextId: () => string) {
  if (!node.hasAttributeNS(w, 'id')) node.setAttributeNS(w, 'w:id', nextId());
  node.setAttributeNS(w, 'w:author', metadata.author);
  if (metadata.date) node.setAttributeNS(w, 'w:date', metadata.date);
  else node.removeAttributeNS(w, 'date');
}

interface InlineRevision extends WordRevisionAuthor {
  kind: 'ins' | 'del';
}
interface RunPiece {
  text: string;
  format: WordRunFormat;
  revision?: WordRunChange;
  tracking?: InlineRevision;
}

const inlineTags = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'SPAN', 'FONT', 'SUP', 'SUB']);

function inlinePieces(block: HTMLElement) {
  const pieces: RunPiece[] = [];
  if (block.childNodes.length === 1 && block.firstElementChild?.tagName === 'BR') return pieces;
  function collect(node: Node, format: WordRunFormat, tracking?: InlineRevision, revision?: WordRunChange): boolean {
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.nodeValue) pieces.push({ text: node.nodeValue, format, tracking, revision });
      return true;
    }
    if (!(node instanceof HTMLElement)) return false;
    if (node.matches('ins[data-word-change],del[data-word-change]')) {
      if (tracking) return false;
      const kind = node.localName as InlineRevision['kind'];
      const edit = { kind, author: node.dataset.author || '', date: node.getAttribute('datetime') || '' };
      return Array.from(node.childNodes).every(child => collect(child, format, edit, revision));
    }
    if (!inlineTags.has(node.tagName) || node.hasAttribute('contenteditable') ||
        node.hasAttribute('data-word-note') || node.hasAttribute('data-word-picture')) return false;
    const next = domWordRunFormat(node, format);
    const changed = readWordRunChange(node) || revision;
    return Array.from(node.childNodes).every(child => collect(child, next, tracking, changed));
  }
  if (Array.from(block.childNodes).every(node => collect(node, {}))) return pieces;
}

const runPropertyOrder = ['rStyle', 'rFonts', 'b', 'bCs', 'i', 'iCs', 'caps', 'smallCaps', 'strike', 'dstrike',
  'outline', 'shadow', 'emboss', 'imprint', 'noProof', 'snapToGrid', 'vanish', 'webHidden',
  'color', 'spacing', 'w', 'kern', 'position', 'sz', 'szCs', 'highlight', 'u', 'effect', 'bdr', 'shd',
  'fitText', 'vertAlign', 'rtl', 'cs', 'em', 'lang', 'eastAsianLayout', 'specVanish', 'oMath', 'rPrChange'];

const propertyTags: Record<keyof WordRunFormat, string[]> = {
  font: ['rFonts'], bold: ['b'], italic: ['i'], strike: ['strike', 'dstrike'],
  color: ['color'], halfPoints: ['sz'], highlight: ['highlight', 'shd'], underline: ['u'], vertical: ['vertAlign'],
};
const formatEntries = Object.entries(propertyTags) as [keyof WordRunFormat, string[]][];
const sameFormat = (a: WordRunFormat, b: WordRunFormat) => formatEntries.every(([key]) => a[key] === b[key]);

function makeRunProperties(doc: XMLDocument, format: WordRunFormat) {
  const properties = wordRunPropertiesXml(format, value => value.replace(/[<>&"]/g, character =>
    ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[character]!));
  const parsed = new DOMParser().parseFromString('<w:rPr xmlns:w="' + w + '">' + properties + '</w:rPr>', 'application/xml');
  return doc.importNode(parsed.documentElement, true);
}

function patchRunProperties(props: Element, before: WordRunFormat, after: WordRunFormat) {
  if (sameFormat(before, after)) return;
  const rendered = makeRunProperties(props.ownerDocument, after);
  for (const [key, tags] of formatEntries) {
    if (before[key] === after[key]) continue;
    Array.from(props.children).filter(node => tags.includes(node.localName) && node.namespaceURI === w).forEach(node => node.remove());
    for (const tag of tags) {
      const value = xmlChild(rendered, tag);
      if (!value) continue;
      const position = runPropertyOrder.indexOf(tag);
      const next = Array.from(props.children).find(node =>
        node.namespaceURI === w && runPropertyOrder.indexOf(node.localName) > position);
      props.insertBefore(value, next || null);
    }
  }
}

function copyRun(doc: XMLDocument, piece: RunPiece, text: string, nextId: () => string, source?: Element) {
  const original = xmlChild(source, 'rPr');
  const sourceFormat = readWordRunProperties(original);
  let current = original?.cloneNode(true) as Element | undefined;
  const previous = xmlChild(current, 'rPrChange');
  const previousProps = xmlChild(previous, 'rPr');
  if (piece.revision) {
    current ||= doc.createElementNS(w, 'w:rPr');
    if (previousProps && !sameFormat(piece.revision.before, readWordRunProperties(previousProps))) return;
    if (!previousProps && source && !sameFormat(piece.revision.before, sourceFormat)) return;
    patchRunProperties(current, sourceFormat, piece.format);
    const revision = previous || current.appendChild(doc.createElementNS(w, 'w:rPrChange'));
    if (!previousProps) {
      const snapshot = (original?.cloneNode(true) as Element | undefined) || makeRunProperties(doc, piece.revision.before);
      xmlChild(snapshot, 'rPrChange')?.remove();
      revision.append(snapshot);
    }
    // A changed selection can split one tracked run into multiple native runs.
    revision.removeAttributeNS(w, 'id');
    setWordDocxRevision(revision, piece.revision, nextId);
  } else if (current && previous && previousProps && !sameFormat(piece.format, sourceFormat) &&
      sameFormat(piece.format, readWordRunProperties(previousProps))) {
    current = previousProps.cloneNode(true) as Element;
  } else if (current) {
    previous?.remove();
    patchRunProperties(current, sourceFormat, piece.format);
  } else current = makeRunProperties(doc, piece.format);
  const run = (source?.cloneNode() as Element | undefined) || doc.createElementNS(w, 'w:r');
  if (current.hasChildNodes() || current.hasAttributes()) run.append(current);
  const content = doc.createElementNS(w, piece.tracking?.kind === 'del' ? 'w:delText' : 'w:t');
  if (/^\s|\s$/.test(text)) content.setAttributeNS(space, 'xml:space', 'preserve');
  content.textContent = text;
  run.append(content);
  return run;
}

/** Reconcile styled text with the original runs. Keep original properties that
 * the web editor cannot render (for example language or character styles). */
export function patchWordDocxRevisionRuns(paragraph: Element, before: HTMLElement, destinations: { xml: Element; block: HTMLElement }[],
    nextId: () => string) {
  const originalInline = Array.from(paragraph.children).filter(node => node !== xmlChild(paragraph, 'pPr'));
  if (originalInline.some(run => run.namespaceURI !== w || run.localName !== 'r' ||
      Array.from(run.children).some(node => node.namespaceURI !== w || !['rPr', 't'].includes(node.localName)))) return false;
  const fragments = destinations.map(target => inlinePieces(target.block));
  if (!inlinePieces(before) || fragments.some(fragment => !fragment)) return false;
  const original = originalInline.flatMap(run => Array.from(run.children)
    .filter(node => node.localName === 't' && node.textContent).map(node => ({ run, text: node.textContent! })));
  const originalText = original.map(item => item.text).join('');
  if (originalText !== before.textContent) return false;
  const surviving = fragments.flatMap(fragment => fragment!.filter(piece => piece.tracking?.kind !== 'ins')).map(piece => piece.text).join('');
  if (surviving.length !== originalText.length) return false;
  for (let i = 0; i < surviving.length; i++)
    if (surviving[i] !== originalText[i] && !(surviving[i] === '\u00a0' && originalText[i] === ' ')) return false;
  const doc = paragraph.ownerDocument;
  let index = 0, offset = 0;
  const result: Element[][] = [];
  for (const fragment of fragments) {
    const children: Element[] = [];
    let tracking: InlineRevision | undefined, wrapper: Element | undefined;
    for (const piece of fragment!) {
      if (piece.tracking !== tracking) {
        tracking = piece.tracking;
        wrapper = tracking && doc.createElementNS(w, 'w:' + tracking.kind);
        if (wrapper && tracking) {
          setWordDocxRevision(wrapper, tracking, nextId);
          children.push(wrapper);
        }
      }
      if (tracking?.kind === 'ins') {
        const added = copyRun(doc, piece, piece.text, nextId);
        if (!added) return false;
        wrapper!.append(added);
        continue;
      }
      for (let remaining = piece.text.length; remaining > 0;) {
        const source = original[index];
        if (!source) return false;
        const length = Math.min(remaining, source.text.length - offset);
        const copy = copyRun(doc, piece, source.text.slice(offset, offset + length), nextId, source.run);
        if (!copy) return false;
        if (wrapper) wrapper.append(copy);
        else children.push(copy);
        remaining -= length;
        offset += length;
        if (offset === source.text.length) { index++; offset = 0; }
      }
    }
    result.push(children);
  }
  originalInline.forEach(run => run.remove());
  destinations.forEach((target, i) => target.xml.append(...result[i]));
  return true;
}
