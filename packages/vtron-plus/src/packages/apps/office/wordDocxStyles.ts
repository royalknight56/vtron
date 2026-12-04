import type JSZip from 'jszip';
import { type WordParagraphFormat } from './wordParagraph';
import { normalizeWordStyles, wordStyleXml, type WordParagraphStyle } from './wordStyles';

const w = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const relationshipsNs = 'http://schemas.openxmlformats.org/package/2006/relationships';
const relationshipType = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles';
const typesNs = 'http://schemas.openxmlformats.org/package/2006/content-types';
const relPath = 'word/_rels/document.xml.rels';
const typesPath = '[Content_Types].xml';
const serializer = new XMLSerializer();
const child = (parent: Element, name: string) =>
  Array.from(parent.children).find(node => node.namespaceURI === w && node.localName === name);
const set = (node: Element, name: string, value: string | number | undefined) => {
  if (value === undefined) node.removeAttributeNS(w, name);
  else node.setAttributeNS(w, 'w:' + name, String(value));
};

export function orderedWordProperty(parent: Element, name: string, order: readonly string[]) {
  const current = child(parent, name);
  if (current) return current;
  const index = order.indexOf(name);
  const next = Array.from(parent.children).find(node => node.namespaceURI === w && order.indexOf(node.localName) > index);
  return parent.insertBefore(parent.ownerDocument.createElementNS(w, 'w:' + name), next || null);
}

const paraOrder = [
  'pStyle', 'keepNext', 'keepLines', 'pageBreakBefore', 'framePr', 'widowControl', 'numPr',
  'suppressLineNumbers', 'pBdr', 'shd', 'tabs', 'suppressAutoHyphens', 'kinsoku', 'wordWrap',
  'overflowPunct', 'topLinePunct', 'autoSpaceDE', 'autoSpaceDN', 'bidi', 'adjustRightInd',
  'snapToGrid', 'spacing', 'ind', 'contextualSpacing', 'mirrorIndents', 'suppressOverlap',
  'jc', 'textDirection', 'textAlignment', 'textboxTightWrap', 'outlineLvl', 'divId', 'rPr', 'sectPr', 'pPrChange',
];

export function setWordParagraphStyle(props: Element, style: string | undefined) {
  if (style) set(orderedWordProperty(props, 'pStyle', paraOrder), 'val', style);
  else child(props, 'pStyle')?.remove();
}
export function setWordParagraphOutline(props: Element, outline: number | undefined) {
  if (outline !== undefined) set(orderedWordProperty(props, 'outlineLvl', paraOrder), 'val', outline === 0 ? 9 : outline - 1);
  else child(props, 'outlineLvl')?.remove();
}
export function setWordParagraphPageBreak(props: Element, pageBreak: boolean) {
  if (pageBreak) set(orderedWordProperty(props, 'pageBreakBefore', paraOrder), 'val', 1);
  else child(props, 'pageBreakBefore')?.remove();
}
export function wordParagraphMarkProperties(props: Element) {
  return orderedWordProperty(props, 'rPr', paraOrder);
}

export function patchWordParagraphFormat(props: Element, before: WordParagraphFormat, after: WordParagraphFormat) {
  const ensure = (name: string) => orderedWordProperty(props, name, paraOrder);
  if (before.align !== after.align) {
    if (after.align) set(ensure('jc'), 'val', after.align === 'justify' ? 'both' : after.align);
    else child(props, 'jc')?.remove();
  }
  for (const side of ['left', 'right'] as const) {
    if (before[side] === after[side]) continue;
    const ind = ensure('ind');
    const logical = side === 'left' ? 'start' : 'end';
    for (const alias of [logical, logical + 'Chars', side + 'Chars']) set(ind, alias, undefined);
    set(ind, side, after[side]);
  }
  if (before.firstLine !== after.firstLine) {
    const ind = ensure('ind');
    for (const alias of ['firstLine', 'firstLineChars', 'hanging', 'hangingChars']) set(ind, alias, undefined);
    if (after.firstLine !== undefined) set(ind, after.firstLine < 0 ? 'hanging' : 'firstLine', Math.abs(after.firstLine));
  }
  for (const side of ['before', 'after'] as const) {
    if (before[side] === after[side]) continue;
    const spacing = ensure('spacing');
    set(spacing, side + 'Lines', undefined);
    set(spacing, side + 'Autospacing', undefined);
    set(spacing, side, after[side]);
  }
  if (before.line !== after.line || before.lineRule !== after.lineRule) {
    const spacing = ensure('spacing');
    set(spacing, 'line', after.line);
    set(spacing, 'lineRule', after.line === undefined ? undefined : after.lineRule || 'auto');
  }
  if (JSON.stringify(before.tabs || []) !== JSON.stringify(after.tabs || [])) {
    child(props, 'tabs')?.remove();
    if (after.tabs?.length) {
      const tabs = ensure('tabs');
      for (const stop of after.tabs) {
        const node = tabs.ownerDocument.createElementNS(w, 'w:tab');
        set(node, 'pos', stop.position);
        set(node, 'val', stop.align);
        if (stop.leader !== 'none' && stop.align !== 'clear') set(node, 'leader', stop.leader);
        tabs.append(node);
      }
    }
  }
  for (const name of ['ind', 'spacing']) {
    const property = child(props, name);
    if (property && !property.hasAttributes() && !property.hasChildNodes()) property.remove();
  }
}

function patchStyle(node: Element, before: WordParagraphStyle, after: WordParagraphStyle) {
  const styleOrder = ['name', 'aliases', 'basedOn', 'next', 'link', 'autoRedefine', 'hidden', 'uiPriority', 'semiHidden', 'unhideWhenUsed',
    'qFormat', 'locked', 'personal', 'personalCompose', 'personalReply', 'rsid', 'pPr', 'rPr'];
  const ensure = (name: string) => orderedWordProperty(node, name, styleOrder);
  for (const key of ['name', 'basedOn', 'next'] as const) {
    if (before[key] === after[key]) continue;
    if (after[key]) set(ensure(key), 'val', after[key]);
    else child(node, key)?.remove();
  }
  if (before.outline !== after.outline) setWordParagraphOutline(ensure('pPr'), after.outline);
  if (JSON.stringify(before.paragraph) !== JSON.stringify(after.paragraph))
    patchWordParagraphFormat(ensure('pPr'), before.paragraph, after.paragraph);
  if (JSON.stringify(before.text) === JSON.stringify(after.text)) return;
  const run = ensure('rPr');
  const props = { font: 'rFonts', halfPoints: 'sz', bold: 'b', italic: 'i', color: 'color' } as const;
  const order = ['rStyle', 'rFonts', 'b', 'bCs', 'i', 'iCs', 'caps', 'smallCaps', 'strike', 'dstrike',
    'outline', 'shadow', 'emboss', 'imprint', 'noProof', 'snapToGrid', 'vanish', 'webHidden', 'color',
    'spacing', 'w', 'kern', 'position', 'sz', 'szCs', 'highlight', 'u', 'effect', 'bdr', 'shd', 'vertAlign', 'lang'];
  for (const key of Object.keys(props) as Array<keyof typeof props>) {
    if (before.text[key] === after.text[key]) continue;
    const value = after.text[key];
    const tag = props[key];
    if (value === undefined) {
      child(run, tag)?.remove();
      continue;
    }
    const property = orderedWordProperty(run, tag, order);
    if (key === 'font') {
      for (const name of ['asciiTheme', 'hAnsiTheme', 'eastAsiaTheme', 'cstheme']) set(property, name, undefined);
      for (const name of ['ascii', 'hAnsi', 'eastAsia']) set(property, name, value as string);
    } else {
      if (key === 'color') for (const name of ['themeColor', 'themeTint', 'themeShade']) set(property, name, undefined);
      set(property, 'val', typeof value === 'boolean' ? (value ? 1 : 0) : value);
    }
  }
}

export function changedWordStyles(before: readonly WordParagraphStyle[], after: readonly WordParagraphStyle[]) {
  const previous = new Map(normalizeWordStyles(before).map(style => [style.id, style]));
  const styles = normalizeWordStyles(after);
  return { previous, styles, changed: styles.filter(style => JSON.stringify(style) !== JSON.stringify(previous.get(style.id))) };
}

export async function patchWordDocxStyles(zip: JSZip, prev: readonly WordParagraphStyle[], next: readonly WordParagraphStyle[], required: Set<string>) {
  const { previous, styles, changed } = changedWordStyles(prev, next);
  if (!changed.length && !required.size) return true;
  const parser = new DOMParser();
  const relSource = await zip.file(relPath)?.async('string');
  const rels = parser.parseFromString(relSource || '<Relationships xmlns="' + relationshipsNs + '"/>', 'application/xml');
  if (rels.documentElement.namespaceURI !== relationshipsNs) return false;
  const relation = Array.from(rels.documentElement.children).find(el => el.getAttribute('Type') === relationshipType);
  const target = relation?.getAttribute('Target');
  const path = target?.startsWith('/') ? target.slice(1) : target ? 'word/' + target : 'word/styles.xml';
  const existing = await zip.file(path)?.async('string');
  const definitions = parser.parseFromString(existing || '<w:styles xmlns:w="' + w + '"/>', 'application/xml');
  if (definitions.documentElement.namespaceURI !== w || definitions.documentElement.localName !== 'styles') return false;
  const nodes = new Map(Array.from(definitions.documentElement.children)
    .filter(el => el.localName === 'style' && el.namespaceURI === w && el.getAttributeNS(w, 'type') === 'paragraph')
    .map(node => [node.getAttributeNS(w, 'styleId'), node]));
  for (const style of changed) required.add(style.id);
  const indexed = new Map(styles.map(style => [style.id, style]));
  const changedIds = new Set(changed.map(style => style.id));
  for (const id of required) {
    const style = indexed.get(id);
    if (!style) continue;
    const node = nodes.get(id);
    if (node) {
      if (changedIds.has(id) && previous.has(id)) patchStyle(node, previous.get(id)!, style);
      continue;
    }
    const escape = (text: string) => text.replace(/[&<>"']/g, value => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[value]!));
    const wrapped = parser.parseFromString('<w:styles xmlns:w="' + w + '">' + wordStyleXml(style, escape) + '</w:styles>', 'application/xml');
    if (wrapped.documentElement.namespaceURI !== w) return false;
    definitions.documentElement.append(definitions.importNode(wrapped.documentElement.firstElementChild!, true));
    for (const dep of [style.basedOn, style.next])
      if (dep && !nodes.has(dep)) required.add(dep);
  }
  if (!relation) {
    const typesXml = await zip.file(typesPath)?.async('string');
    if (!typesXml) return false;
    const types = parser.parseFromString(typesXml, 'application/xml');
    if (types.documentElement.namespaceURI !== typesNs) return false;
    const occupied = new Set(Array.from(rels.documentElement.children).map(el => el.getAttribute('Id')));
    let id = 'rIdVtronStyles';
    for (let i = 2; occupied.has(id); i++) id = 'rIdVtronStyles' + i;
    const rel = rels.createElementNS(relationshipsNs, 'Relationship');
    rel.setAttribute('Id', id);
    rel.setAttribute('Type', relationshipType);
    rel.setAttribute('Target', 'styles.xml');
    rels.documentElement.append(rel);
    if (!Array.from(types.documentElement.children).some(el => el.getAttribute('PartName') === '/' + path)) {
      const override = types.createElementNS(typesNs, 'Override');
      override.setAttribute('PartName', '/' + path);
      override.setAttribute('ContentType', 'application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml');
      types.documentElement.append(override);
    }
    zip.file(relPath, serializer.serializeToString(rels), { createFolders: false });
    zip.file(typesPath, serializer.serializeToString(types), { createFolders: false });
  }
  zip.file(path, serializer.serializeToString(definitions), { createFolders: false });
  return true;
}
