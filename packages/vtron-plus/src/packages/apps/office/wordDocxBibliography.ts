import type JSZip from 'jszip';
import {
  defaultWordBibliography, normalizeWordBibliography, normalizeWordCitation, normalizeWordSource,
  wordCitationStyles, wordSourceKey, type WordBibliography, type WordBibliographySource, type WordCitation, type WordCitationItem,
  type WordCitationStyle, type WordSourceField,
} from './wordBibliography';

const bibliographyNamespace = 'http://schemas.openxmlformats.org/officeDocument/2006/bibliography';
const wordBibliographyNamespace = 'http://schemas.microsoft.com/office/word/2004/10/bibliography';
const customNamespace = 'http://schemas.openxmlformats.org/officeDocument/2006/customXml';
const relType = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const relNamespace = 'http://schemas.openxmlformats.org/package/2006/relationships';
const typesNamespace = 'http://schemas.openxmlformats.org/package/2006/content-types';
const relPath = 'word/_rels/document.xml.rels';
const typePath = '[Content_Types].xml';

const sourceTags: Record<WordSourceField, string> = {
  book: 'BookTitle', journal: 'JournalName', site: 'InternetSiteTitle', publisher: 'Publisher', city: 'City',
  edition: 'Edition', volume: 'Volume', issue: 'Issue', pages: 'Pages', month: 'Month', day: 'Day', url: 'URL',
  identifier: 'StandardNumber',
};
const isBibliography = (node: Element) =>
  node.namespaceURI === bibliographyNamespace || node.namespaceURI === wordBibliographyNamespace;
const partChildren = (node: Element | undefined, localName: string) =>
  Array.from(node?.children || []).filter(child => isBibliography(child) && child.localName === localName);
const partChild = (node: Element | undefined, localName: string) => partChildren(node, localName)[0];
const partText = (node: Element | undefined, tag: string) => partChild(node, tag)?.textContent?.trim() || '';
const xml = (data: string) => new DOMParser().parseFromString(data, 'application/xml');
const serialized = (node: Node) => new XMLSerializer().serializeToString(node);
const pathToPart = (part: string) => new URL(part, 'https://docx.invalid/word/document.xml');

async function sourcePart(zip: JSZip, rels: XMLDocument) {
  for (const rel of Array.from(rels.getElementsByTagNameNS(relNamespace, 'Relationship'))) {
    if (rel.getAttribute('Type') !== relType + 'customXml' || rel.getAttribute('TargetMode') === 'External') continue;
    const target = rel.getAttribute('Target');
    if (!target) continue;
    let url: URL;
    try { url = pathToPart(target); } catch { continue; }
    if (url.origin !== 'https://docx.invalid' || url.search || url.hash) continue;
    const path = url.pathname.slice(1);
    const data = await zip.file(path)?.async('string');
    if (!data || data.length > 5_000_000) continue;
    const doc = xml(data);
    if (doc.documentElement.localName === 'Sources' && isBibliography(doc.documentElement)) return { path, doc };
  }
}

function sourceFromXml(node: Element): WordBibliographySource {
  const author = partChild(partChild(node, 'Author'), 'Author');
  const fields = Object.fromEntries(Object.entries(sourceTags).map(([key, tag]) => [key, partText(node, tag)]));
  if (!fields.journal) fields.journal = partText(node, 'PeriodicalTitle');
  return normalizeWordSource({
    tag: partText(node, 'Tag'), type: partText(node, 'SourceType'),
    title: partText(node, 'Title'), year: partText(node, 'Year'),
    locale: Number(partText(node, 'LCID')),
    organization: partText(author, 'Corporate'),
    people: partChildren(partChild(author, 'NameList'), 'Person').map(person => ({
      last: partText(person, 'Last'), first: partText(person, 'First'), middle: partText(person, 'Middle'),
    })),
    fields,
  });
}

export async function readWordDocxBibliography(zip: JSZip, rels: XMLDocument | undefined | null): Promise<WordBibliography> {
  const part = rels && await sourcePart(zip, rels);
  if (!part) return defaultWordBibliography();
  const root = part.doc.documentElement;
  const native = {
    file: root.getAttribute('SelectedStyle') || '',
    name: root.getAttribute('StyleName') || '',
    uri: root.getAttribute('URI') || '',
    version: root.getAttribute('Version') || '',
  };
  const filename = native.file.split(/[\\/]/).at(-1)?.toLowerCase();
  const style = Object.entries(wordCitationStyles).find(([, definition]) =>
    filename === definition.file.toLowerCase() ||
    (!filename && definition.name.toLowerCase() === native.name.toLowerCase()))?.[0] as WordCitationStyle | undefined;
  return normalizeWordBibliography({
    style: style || (native.file || native.name || native.uri ? 'native' : 'apa'), native,
    sources: partChildren(root, 'Source').map(sourceFromXml),
  });
}

function guid() {
  const bytes = Array.from(crypto.getRandomValues(new Uint8Array(16)));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = bytes.map(byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
  return '{' + [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-') + '}';
}

function setSourceField(node: Element, name: string, value: string) {
  const old = partChild(node, name);
  if (!value) {
    old?.remove();
    return;
  }
  const field = old || node.appendChild(node.ownerDocument.createElementNS(node.namespaceURI, 'b:' + name));
  if (field.textContent !== value) field.textContent = value;
}

function updateSourceXml(node: Element, source: WordBibliographySource) {
  const doc = node.ownerDocument;
  const ns = node.namespaceURI;
  const create = (name: string) => doc.createElementNS(ns, 'b:' + name);
  const previous = sourceFromXml(node);
  const fields = {
    Tag: source.tag, SourceType: source.type, Title: source.title, Year: source.year,
    LCID: source.locale?.toString() || '',
  };
  for (const [name, value] of Object.entries(fields)) setSourceField(node, name, value);
  if (!partText(node, 'Guid')) setSourceField(node, 'Guid', guid());
  for (const [key, tag] of Object.entries(sourceTags) as [WordSourceField, string][]) {
    if (source.fields[key] === previous.fields[key]) continue;
    const field = key === 'journal' && source.type === 'ArticleInAPeriodical' ? 'PeriodicalTitle' : tag;
    if (key === 'journal') setSourceField(node, field === tag ? 'PeriodicalTitle' : tag, '');
    setSourceField(node, field, source.fields[key] || '');
  }

  if (source.organization === previous.organization && JSON.stringify(source.people) === JSON.stringify(previous.people)) return;
  const roles = partChild(node, 'Author') || node.appendChild(create('Author'));
  const author = partChild(roles, 'Author');
  if (!source.organization && !source.people.length) {
    author?.remove();
    if (!roles.children.length) roles.remove();
    return;
  }
  const names = author || roles.appendChild(create('Author'));
  names.replaceChildren();
  if (source.organization) {
    setSourceField(names, 'Corporate', source.organization);
  } else {
    const list = names.appendChild(create('NameList'));
    for (const person of source.people) {
      const element = list.appendChild(create('Person'));
      setSourceField(element, 'Last', person.last);
      setSourceField(element, 'First', person.first);
      setSourceField(element, 'Middle', person.middle);
    }
  }
}

export async function patchWordDocxBibliography(zip: JSZip, model: WordBibliography, order: ReadonlyMap<string, number>) {
  const links = xml(await zip.file(relPath)?.async('string') || '<Relationships xmlns="' + relNamespace + '"/>');
  const old = await sourcePart(zip, links);
  if (!old && !model.sources.length && model.style === 'apa') return true;
  const doc = old?.doc || xml('<b:Sources xmlns:b="' + bibliographyNamespace + '"/>');
  const root = doc.documentElement;
  const previous = new Map(partChildren(root, 'Source').map(node => [wordSourceKey(partText(node, 'Tag')), node]));
  const style = model.style === 'native' ? model.native : wordCitationStyles[model.style];
  if (style) {
    const file = model.style === 'native' ? style.file : '/' + style.file;
    const uri = 'uri' in style ? style.uri : '';
    for (const [key, value] of Object.entries({ SelectedStyle: file, StyleName: style.name, URI: uri, Version: style.version })) {
      if (value) root.setAttribute(key, value);
      else root.removeAttribute(key);
    }
  }
  for (const source of model.sources) {
    const key = wordSourceKey(source.tag);
    const original = previous.get(key);
    previous.delete(key);
    const node = original || root.appendChild(doc.createElementNS(root.namespaceURI, 'b:Source'));
    if (!original || JSON.stringify(sourceFromXml(original)) !== JSON.stringify(source)) updateSourceXml(node, source);
    const position = order.get(key);
    if (position !== undefined) setSourceField(node, 'RefOrder', String(position));
  }
  for (const node of previous.values()) node.remove();
  if (old) {
    zip.file(old.path, serialized(doc), { createFolders: false });
    return true;
  }

  const types = xml(await zip.file(typePath)?.async('string') || '');
  if (types.documentElement.namespaceURI !== typesNamespace || links.documentElement.namespaceURI !== relNamespace) return false;
  let index = 1;
  const available = (n: number) => !zip.file('customXml/item' + n + '.xml') && !zip.file('customXml/itemProps' + n + '.xml')
    && !zip.file('customXml/_rels/item' + n + '.xml.rels');
  while (!available(index)) index++;
  const item = 'item' + index + '.xml';
  const properties = 'itemProps' + index + '.xml';
  const relationship = links.createElementNS(relNamespace, 'Relationship');
  const used = new Set(Array.from(links.getElementsByTagNameNS(relNamespace, 'Relationship'), node => node.getAttribute('Id')));
  let id = 1;
  while (used.has('rId' + id)) id++;
  relationship.setAttribute('Id', 'rId' + id);
  relationship.setAttribute('Type', relType + 'customXml');
  relationship.setAttribute('Target', '../customXml/' + item);
  links.documentElement.append(relationship);
  function override(path: string, mimetype: string) {
    const node = types.createElementNS(typesNamespace, 'Override');
    node.setAttribute('PartName', '/customXml/' + path);
    node.setAttribute('ContentType', mimetype);
    types.documentElement.append(node);
  }
  if (!Array.from(types.getElementsByTagNameNS(typesNamespace, 'Default')).some(node => node.getAttribute('Extension') === 'xml'))
    override(item, 'application/xml');
  override(properties, 'application/vnd.openxmlformats-officedocument.customXmlProperties+xml');
  zip.file('customXml/' + item, serialized(doc));
  zip.file('customXml/' + properties, '<ds:datastoreItem xmlns:ds="' + customNamespace + '" ds:itemID="' + guid() +
    '"><ds:schemaRefs><ds:schemaRef ds:uri="' + bibliographyNamespace + '"/></ds:schemaRefs></ds:datastoreItem>');
  zip.file('customXml/_rels/' + item + '.rels', '<Relationships xmlns="' + relNamespace + '">' +
    '<Relationship Id="rId1" Type="' + relType + 'customXmlProps" Target="' + properties + '"/></Relationships>');
  zip.file(relPath, serialized(links), { createFolders: false });
  zip.file(typePath, serialized(types), { createFolders: false });
  return true;
}

const valueSwitches = { p: 'pages', v: 'volume', f: 'prefix', s: 'suffix' } as const;
const flags = { n: 'hideAuthor', y: 'hideYear', t: 'hideTitle' } as const;
function fieldArgument(value: string) {
  return '"' + value.replace(/[\\"]/g, '\\$&') + '"';
}
const tagArgument = (tag: string) => /[\s"\\]/.test(tag) ? fieldArgument(tag) : tag;

export function wordCitationInstruction(citation: WordCitation) {
  return 'CITATION ' + citation.items.map((item, index) => {
    const output = [index ? '\\m ' + tagArgument(item.tag) : tagArgument(item.tag)];
    for (const [flag, key] of Object.entries(valueSwitches)) {
      const value = item[key];
      if (value) output.push('\\' + flag + ' ' + fieldArgument(value));
    }
    for (const [flag, key] of Object.entries(flags)) {
      if (item[key]) output.push('\\' + flag);
    }
    if (!index) output.push('\\l ' + citation.locale);
    return output.join(' ');
  }).join(' ');
}

export function parseWordCitationInstruction(instruction: string) {
  const head = /^\s*CITATION\s+/i.exec(instruction);
  if (!head) return;
  const parts = instruction.slice(head[0].length).match(/"(?:[^"\\]|\\.)*"|[^\s]+/g);
  if (!parts?.length || parts[0].startsWith('\\')) return;
  function argument(token: string | undefined) {
    return token?.startsWith('"') && token.endsWith('"') ? token.slice(1, -1).replace(/\\([\\"])/g, '$1') : token;
  }
  const items: WordCitationItem[] = [{ tag: argument(parts[0])! }];
  let locale: number | undefined;
  for (let i = 1; i < parts.length; i++) {
    const token = parts[i].toLowerCase();
    if (!token.startsWith('\\')) return;
    const flag = token.slice(1);
    const item = items.at(-1)!;
    if (flag === 'l') locale = Number(parts[++i]);
    else if (flag === 'm') {
      const tag = argument(parts[++i]);
      if (!tag || tag.startsWith('\\')) return;
      items.push({ tag });
    } else if (Object.hasOwn(valueSwitches, flag)) {
      item[valueSwitches[flag as keyof typeof valueSwitches]] = argument(parts[++i]);
    } else if (Object.hasOwn(flags, flag)) item[flags[flag as keyof typeof flags]] = true;
    else if (flag === '*' && /^(?:mergeformat|charformat)$/i.test(parts[i + 1] || '')) i++;
    else return;
  }
  return normalizeWordCitation({ items, locale });
}
