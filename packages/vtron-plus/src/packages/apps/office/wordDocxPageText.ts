import type JSZip from 'jszip';
import type { WordPageLayout } from './wordFormats';
import { pageTextKinds, pageTextPair, pageTextVariants, pageTextXml, type PageText } from './wordPageText';

const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const relationship = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const opc = 'http://schemas.openxmlformats.org/package/2006';
const relationshipPath = 'word/_rels/document.xml.rels';
const contentPath = '[Content_Types].xml';
const contentType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.';
const member = (parent: Element, name: string) =>
  Array.from(parent.children).find(node => node.namespaceURI === word && node.localName === name);

export interface WordSectionChange {
  element: Element;
  before: WordPageLayout;
  after: WordPageLayout;
}

const plainPageText = new Set(['hdr', 'ftr', 'p', 'pPr', 'jc', 'r', 't', 'tab', 'br', 'fldSimple']);
const textChanged = (before: PageText, after: PageText) => before.text !== after.text || before.align !== after.align;

type WordSettingsFlag = 'trackRevisions' | 'evenAndOddHeaders';

export async function patchWordDocxPageText(zip: JSZip, sections: WordSectionChange[], trackRevisions?: boolean) {
  const evenBefore = sections[0]?.before.differentOddEven;
  const evenAfter = sections[0]?.after.differentOddEven;
  const flags: [WordSettingsFlag, boolean][] = [];
  if (trackRevisions !== undefined) flags.push(['trackRevisions', trackRevisions]);
  if (evenAfter !== undefined && evenBefore !== evenAfter) flags.push(['evenAndOddHeaders', evenAfter]);
  const parser = new DOMParser();
  const serializer = new XMLSerializer();
  const serialize = (xml: Document) => serializer.serializeToString(xml);
  const write = (path: string, data: string) => zip.file(path, data, { createFolders: false });
  const value = (el: Element, attr: string, data: string) => el.setAttributeNS(word, 'w:' + attr, data);

  const needsParts = sections.some(({before, after}) =>
    pageTextVariants.some(variant => {
      const a = pageTextPair(before, variant);
      const b = pageTextPair(after, variant);
      return pageTextKinds.some(kind => a.linked[kind] !== b.linked[kind] || (!b.linked[kind] && textChanged(a[kind], b[kind])));
    })
  );
  for (const { element, before, after } of sections) {
    if (before.differentFirstPage === after.differentFirstPage) continue;
    const title = member(element, 'titlePg');
    if (!after.differentFirstPage) title?.remove();
    else if (title) value(title, 'val', '1');
    else {
      const later = ['textDirection', 'bidi', 'rtlGutter', 'docGrid', 'printerSettings', 'sectPrChange'];
      const next = Array.from(element.children).find(node => later.includes(node.localName));
      element.insertBefore(element.ownerDocument.createElementNS(word, 'w:titlePg'), next || null);
    }
  }
  if (!needsParts && !flags.length) return true;
  const relFile = await zip.file(relationshipPath)?.async('string');
  const partFile = await zip.file(contentPath)?.async('string');
  if (!partFile) return false;
  const rels = parser.parseFromString(relFile || '<Relationships xmlns="' + opc + '/relationships"/>', 'application/xml');
  const types = parser.parseFromString(partFile, 'application/xml');
  if (rels.documentElement.localName !== 'Relationships' || types.documentElement.localName !== 'Types') return false;
  const relationships = new Map(Array.from(rels.documentElement.children, node => [node.getAttribute('Id') || '', node]));
  let counter = 0;
  let partsAdded = false;
  function path(target: string) {
    return target.startsWith('/') ? target.slice(1) : 'word/' + target;
  }
  function addPart(kind: string, target: string, xml: string) {
    let id: string;
    do id = 'rIdVtronPage' + (++counter);
    while (relationships.has(id));
    const rel = rels.createElementNS(opc + '/relationships', 'Relationship');
    rel.setAttribute('Id', id);
    rel.setAttribute('Type', relationship + '/' + kind);
    rel.setAttribute('Target', target);
    rels.documentElement.append(rel);
    relationships.set(id, rel);
    const override = types.createElementNS(opc + '/content-types', 'Override');
    override.setAttribute('PartName', '/' + path(target));
    override.setAttribute('ContentType', contentType + kind + '+xml');
    types.documentElement.append(override);
    write(path(target), xml);
    partsAdded = true;
    return id;
  }

  if (flags.length) {
    const rel = Array.from(relationships.values()).find(item => item.getAttribute('Type') === relationship + '/settings');
    const target = rel?.getAttribute('Target');
    const source = target && await zip.file(path(target))?.async('string');
    if (source) {
      const settings = parser.parseFromString(source, 'application/xml');
      if (settings.documentElement.namespaceURI !== word || settings.documentElement.localName !== 'settings') return false;
      const root = settings.documentElement;
      const afterEven = ['bookFoldRevPrinting', 'bookFoldPrinting', 'bookFoldPrintingSheets', 'drawingGridHorizontalSpacing',
          'drawingGridVerticalSpacing', 'displayHorizontalDrawingGridEvery', 'displayVerticalDrawingGridEvery',
          'doNotUseMarginsForDrawingGridOrigin', 'drawingGridHorizontalOrigin', 'drawingGridVerticalOrigin',
          'doNotShadeFormData', 'noPunctuationKerning', 'characterSpacingControl', 'printTwoOnOne',
          'strictFirstAndLastChars', 'noLineBreaksAfter', 'noLineBreaksBefore', 'savePreviewPicture',
          'doNotValidateAgainstSchema', 'saveInvalidXml', 'ignoreMixedContent', 'alwaysShowPlaceholderText',
          'doNotDemarcateInvalidXml', 'saveXmlDataOnly', 'useXSLTWhenSaving', 'saveThroughXslt',
          'showXMLTags', 'alwaysMergeEmptyNamespace', 'updateFields', 'hdrShapeDefaults', 'footnotePr', 'endnotePr',
          'compat', 'docVars', 'rsids', 'mathPr', 'themeFontLang', 'clrSchemeMapping', 'shapeDefaults'];
      const afterTracking = ['doNotTrackMoves', 'doNotTrackFormatting', 'documentProtection', 'autoFormatOverride',
        'styleLockTheme', 'styleLockQFSet', 'defaultTabStop', 'autoHyphenation', 'consecutiveHyphenLimit',
        'hyphenationZone', 'doNotHyphenateCaps', 'showEnvelope', 'summaryLength', 'clickAndTypeStyle',
        'defaultTableStyle', 'evenAndOddHeaders', ...afterEven];
      for (const [name, enabled] of flags) {
        const flag = member(root, name);
        if (!enabled) flag?.remove();
        else if (flag) value(flag, 'val', '1');
        else {
          const later = name === 'trackRevisions' ? afterTracking : afterEven;
          const next = Array.from(root.children).find(node => later.includes(node.localName) || node.namespaceURI !== word);
          root.insertBefore(settings.createElementNS(word, 'w:' + name), next || null);
        }
      }
      write(path(target), serialize(settings));
    } else if (flags.some(([,enabled]) => enabled)) {
      if (rel) return false;
      let i = 0;
      let target = 'settings.xml';
      while (zip.file(path(target))) target = 'settings-vtron' + (++i) + '.xml';
      const values = flags.filter(([, enabled]) => enabled).map(([name]) => '<w:' + name + '/>').join('');
      addPart('settings', target, '<w:settings xmlns:w="' + word + '">' + values + '</w:settings>');
    }
  }
  if (needsParts) {
    const originalParents = new Map<string, string>();
    for (const { element, before, after } of sections) {
      for (const kind of pageTextKinds) {
        for (const variant of pageTextVariants) {
          const key = kind + '/' + variant;
          const a = pageTextPair(before, variant);
          const b = pageTextPair(after, variant);
          const original = Array.from(element.children).find(node =>
            node.namespaceURI === word && node.localName === kind + 'Reference' && node.getAttributeNS(word, 'type') === variant);
          const id = original?.getAttributeNS(relationship, 'id');
          const originalId = id || originalParents.get(key);
          if (originalId) originalParents.set(key, originalId);
          if (a.linked[kind] !== b.linked[kind] || (!b.linked[kind] && textChanged(a[kind], b[kind]))) {
            if (b.linked[kind]) {
              original?.remove();
              continue;
            }
            let nextId = originalId;
            if (!originalId || textChanged(a[kind], b[kind])) {
              if (originalId) {
                const target = relationships.get(originalId)?.getAttribute('Target');
                const existing = target && await zip.file(path(target))?.async('string');
                if (!existing) return false;
                const xml = parser.parseFromString(existing, 'application/xml');
                const elements = Array.from(xml.getElementsByTagName('*'));
                // A plain-text editor cannot replace a rich header without losing objects.
                if (elements.some(node => node.namespaceURI !== word || !plainPageText.has(node.localName))) return false;
                // PAGE / NUMPAGES are the two fields exposed by the editor.
                if (elements.some(node => node.localName === 'fldSimple' &&
                  !/^\s*(PAGE|NUMPAGES)\s*$/i.test(node.getAttributeNS(word, 'instr') || ''))) return false;
              }
              let number = counter;
              let target: string;
              do target = kind + '-vtron' + (++number) + '.xml';
              while (zip.file(path(target)));
              const tag = kind === 'header' ? 'hdr' : 'ftr';
              const escape = (text: string) => serializer.serializeToString(element.ownerDocument.createTextNode(text));
              nextId = addPart(kind, target, '<w:' + tag + ' xmlns:w="' + word + '">' + pageTextXml(b[kind], escape) + '</w:' + tag + '>');
            }
            const targetRef = original || element.ownerDocument.createElementNS(word, 'w:' + kind + 'Reference');
            value(targetRef, 'type', variant);
            targetRef.setAttributeNS(relationship, 'r:id', nextId!);
            if (!original) {
              const next = Array.from(element.children).find(node =>
                node.localName !== 'headerReference' && (kind === 'header' || node.localName !== 'footerReference'));
              element.insertBefore(targetRef, next || null);
            }
          }
        }
      }
    }
  }
  if (partsAdded) {
    write(relationshipPath, serialize(rels));
    write(contentPath, serialize(types));
  }
  return true;
}
