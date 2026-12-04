import { commentMarker, commentSelector, commentText, rekeyComments } from './wordComments';
import { readWordDocxComments, writeWordDocxComments } from './wordDocxComments';
import { collectWordNotes, noteKinds, noteMarker, notePartXml, readNotePart } from './wordNotes';
import { refreshWordToc, tocMarker, tocXml, wordHeadings } from './wordToc';
import {
  normalizePageTextPair, pageTextKinds, pageTextPair, pageTextVariants, pageTextXml, readPageText,
  type PageTextPair,
} from './wordPageText';
import JSZip from 'jszip';
import { createListWriter, readNumbering } from './wordNumbering';
import { wordParagraphSource, type WordDocxSource } from './wordDocxSource';
import { readWordTable, setWordTableWidths, wordTableWidths } from './wordTables';
import { wordColumnTwips, wordTableSource } from './wordDocxTables';
import { drawingWordPicture, wordDrawingXml, wordImageAsset } from './wordDocxPictures';
import { fitWordPicture, legacyWordPicture, makeWordPicture, readWordPicture, wordPictureSelector, wordPictureSize, wordPictureSource, type WordPicture } from './wordPictures';
import { readWordParagraphFormat, readWordTabsAttribute, wordParagraphCss, wordParagraphXml, wordTabMarker } from './wordParagraph';
import { normalizeWordStyles, readWordStyles, resolveWordStyles, wordStyleId, wordStyleOf, wordStyleXml, type WordParagraphStyle } from './wordStyles';
import { applyWordRunFormat, domWordRunFormat, readWordRunProperties, wordRunPropertiesXml, type WordRunFormat } from './wordRunFormat';
import {
  createWordBookmark, createWordField, readWordField, refreshWordFields,
  wordBookmarkEnd, wordBookmarkKey, wordBookmarkName, wordBookmarks, wordBookmarkSelector, wordBookmarkStart, wordFieldSelector,
} from './wordFields';
import { readWordInlineFields, wordBibliographyContentXml, wordCitationXml, wordFieldXml } from './wordDocxFields';
import {
  createWordBibliographyBlock, createWordCitation, defaultWordBibliography, readWordCitation, refreshWordBibliography,
  wordBibliographySelector, wordBibliographyTitle, wordCitationNodes, wordCitationOrder, wordCitationSelector,
  wordSourceKey, type WordBibliography,
} from './wordBibliography';
import { patchWordDocxBibliography, readWordDocxBibliography } from './wordDocxBibliography';
import { isWordEquation, nativeWordEquations, readWordEquation, wordEquationAtomXml, wordEquationMarker, wordEquationSelector,
  wordEquationSource } from './wordMath';
import {
  readWordBlockChange, readWordBreakChange, readWordParagraphChange, readWordRunChange, wordBlockChange, wordBreakChange, wordParagraphAppearance,
  wordParagraphChange, wordRevisionAuthor, wordRevisionBlock, wordRunChange,
  type WordParagraphAppearance, type WordRevisionAuthor, type WordRunChange,
} from './wordRevisions';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
export const wordPageBreak = '<span data-word-page-break="" contenteditable="false"></span>';
export const wordMarginSides = ['top', 'right', 'bottom', 'left'] as const;
export type WordMargins = Record<(typeof wordMarginSides)[number], number>;
export const sectionStarts = ['nextPage', 'continuous', 'oddPage', 'evenPage', 'nextColumn'] as const;
export interface WordPageLayout extends PageTextPair {
  sectionStart: (typeof sectionStarts)[number];
  width: number;
  height: number;
  orientation: 'portrait' | 'landscape';
  margins: WordMargins;
  differentFirstPage: boolean;
  differentOddEven: boolean;
  variants: Record<'first' | 'even', PageTextPair>;
}
export interface WordDocument {
  tracking?: boolean;
  html: string;
  layout: WordPageLayout;
  styles?: WordParagraphStyle[];
  bibliography?: WordBibliography;
  source?: WordDocxSource;
}

// Store page dimensions and margins in twips, the units used by DOCX.
export const wordDefaultLayout: WordPageLayout = {
  sectionStart: 'nextPage',
  ...normalizePageTextPair(),
  differentFirstPage: false,
  differentOddEven: false,
  variants: { first: normalizePageTextPair(), even: normalizePageTextPair() },
  width: 11906,
  height: 16838,
  orientation: 'portrait',
  margins: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
};
export const wordMmToTwips = (mm: number) => Math.round((mm * 1440) / 25.4);
export const wordTwipsToMm = (twips: number) => Math.round((twips * 25.4 * 1000) / 1440) / 1000;

export function wordPageLayout(value: Partial<WordPageLayout> = {}): WordPageLayout {
  const orientation = value.orientation === 'landscape' ? 'landscape' : 'portrait';
  const landscape = orientation === 'landscape';
  const dimension = (size: number | undefined, fallback: number) =>
    size !== undefined && Number.isInteger(size) && size > 0 && size <= 31680 ? size : fallback;
  const margins = { ...wordDefaultLayout.margins };
  for (const side of wordMarginSides) {
    const size = value.margins?.[side];
    if (
      size !== undefined && Number.isInteger(size) && Math.abs(size) <= 31680 &&
      (size >= 0 || side === 'top' || side === 'bottom')
    ) margins[side] = size;
  }
  const text = normalizePageTextPair(value);
  return {
    sectionStart: value.sectionStart && sectionStarts.includes(value.sectionStart) ? value.sectionStart : 'nextPage',
    width: dimension(value.width, landscape ? wordDefaultLayout.height : wordDefaultLayout.width),
    height: dimension(value.height, landscape ? wordDefaultLayout.width : wordDefaultLayout.height),
    orientation,
    margins,
    ...text,
    differentFirstPage: value.differentFirstPage === true,
    differentOddEven: value.differentOddEven === true,
    variants: {
      first: normalizePageTextPair(value.variants?.first, text),
      even: normalizePageTextPair(value.variants?.even, text),
    },
  };
}

export function sectionLayout(section: HTMLElement) {
  try {
    return wordPageLayout(JSON.parse(section.dataset.wordSection || '{}') || {});
  } catch {
    return wordPageLayout();
  }
}
export function documentSections(editor: HTMLElement) {
  return Array.from(editor.children).filter((node): node is HTMLElement =>
    node instanceof HTMLElement && node.matches('div[data-word-section]'));
}
export const wordEscape = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (s) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[s]!
  );
export function wordSafeUrl(value: string, image = false) {
  if (image) return /^data:image\/(png|jpe?g|gif|webp);base64,[a-z\d+/=\s]+$/i.test(value);
  try {
    return ['https:', 'http:', 'mailto:', 'tel:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

export function wordSanitize(html: string, keepDocxSource = false) {
  const body = new DOMParser().parseFromString(html, 'text/html').body;
  body.querySelectorAll('aside[data-word-note-list]').forEach(el => el.remove());
  const allowed = new Set(
    'P DIV SPAN BR B STRONG I EM U S STRIKE SUB SUP INS DEL H1 H2 H3 H4 H5 H6 UL OL LI BLOCKQUOTE PRE CODE TABLE COLGROUP COL THEAD TBODY TFOOT TR TD TH HR IMG A FONT'.split(
      ' '
    )
  );
  const styles = new Set(
    'color background-color font-family font-size font-weight font-style text-decoration text-align line-height margin-left margin-right margin-top margin-bottom text-indent padding-left padding-right border border-collapse width height max-width vertical-align page-break-before break-before'.split(
      ' '
    )
  );
  body
    .querySelectorAll('script,style,iframe,object,embed,form,input,button,svg,math,link,meta')
    .forEach((el) => el.remove());
  for (const el of Array.from(body.querySelectorAll('*')).reverse()) {
    if (!allowed.has(el.tagName)) {
      el.replaceWith(...Array.from(el.childNodes));
      continue;
    }
    const kept: Record<string, string> = {};
    if (el.matches(wordEquationSelector)) {
      const native = readWordEquation(el);
      const equation = native && wordEquationMarker(native, el.getAttribute('data-word-equation-latex') || undefined,
        keepDocxSource ? el.getAttribute(wordEquationSource) || undefined : undefined);
      if (equation) el.replaceWith(equation);
      else el.remove();
      continue;
    }
    if (el.matches(wordBookmarkSelector)) {
      const start = el.getAttribute(wordBookmarkStart);
      const name = start ?? el.getAttribute(wordBookmarkEnd);
      if (wordBookmarkName(name)) el.replaceWith(createWordBookmark(name, start === null, el.getAttribute(wordBookmarkKey)));
      else el.remove();
      continue;
    }
    if (el.matches(wordFieldSelector)) {
      const field = readWordField(el);
      if (field) {
        const node = createWordField(field, el.textContent || '');
        if (el instanceof HTMLElement) applyWordRunFormat(node, domWordRunFormat(el));
        el.replaceWith(node);
      } else el.replaceWith(...Array.from(el.childNodes));
      continue;
    }
    if (el.matches(wordCitationSelector)) {
      const citation = readWordCitation(el);
      if (citation) {
        const node = createWordCitation(citation, el.textContent || '');
        if (el instanceof HTMLElement) applyWordRunFormat(node, domWordRunFormat(el));
        el.replaceWith(node);
      } else el.replaceWith(...Array.from(el.childNodes));
      continue;
    }
    if (el.matches(wordBibliographySelector)) {
      const block = createWordBibliographyBlock(wordBibliographyTitle(el));
      block.append(...Array.from(el.childNodes));
      el.replaceWith(block);
      continue;
    }
    for (const flag of ['data-word-bibliography-heading', 'data-word-bibliography-entry']) {
      if (el.tagName === 'P' && el.hasAttribute(flag)) kept[flag] = '';
    }
    if (el instanceof HTMLElement && el.matches(wordPictureSelector)) {
      const img = el.querySelector('img');
      const src = img?.getAttribute('src') || '';
      if (!img || !wordSafeUrl(src, true)) el.remove();
      else el.replaceWith(makeWordPicture(src, img.alt, readWordPicture(el), keepDocxSource ? el.getAttribute(wordPictureSource) : undefined));
      continue;
    }
    const styleId = el.getAttribute('data-word-style');
    if (wordStyleId(styleId) && /^(P|H[1-6]|DIV|LI|BLOCKQUOTE|PRE)$/.test(el.tagName)) kept['data-word-style'] = styleId;
    for (const key of ['data-word-outline', 'data-word-outline-explicit']) {
      const value = el.getAttribute(key);
      if (value && /^[0-9]$/.test(value)) kept[key] = value;
    }
    const tabs = readWordTabsAttribute(el);
    if (tabs?.length) kept['data-word-tabs'] = JSON.stringify(tabs);
    if (el.getAttribute('data-word-line-rule') === 'atLeast') kept['data-word-line-rule'] = 'atLeast';
    if (el.tagName === 'SPAN' && el.hasAttribute('data-word-tab')) {
      el.outerHTML = wordTabMarker;
      continue;
    }
    const sourceParagraph = el.getAttribute(wordParagraphSource);
    if (keepDocxSource && sourceParagraph && /^\d{1,8}$/.test(sourceParagraph) && /^(P|H[1-6])$/.test(el.tagName))
      kept[wordParagraphSource] = sourceParagraph;
    const sourceTable = el.getAttribute(wordTableSource);
    if (keepDocxSource && el.tagName === 'TABLE' && sourceTable && /^\d{1,8}$/.test(sourceTable))
      kept[wordTableSource] = sourceTable;
    if (el instanceof HTMLElement && el.matches(commentSelector)) {
      const id = el.dataset.wordComment ?? el.dataset.wordCommentEnd!;
      if (/^[a-zA-Z0-9_-]{1,100}$/.test(id))
        el.outerHTML = commentMarker(id, el.dataset.wordComment !== undefined ? commentText(el) : undefined);
      else el.remove();
      continue;
    }
    if (el.matches('ins[data-word-change],del[data-word-change]')) {
      kept['data-word-change'] = '';
      kept.contenteditable = 'false';
      kept['data-author'] = el.getAttribute('data-author') || '';
      const date = el.getAttribute('datetime');
      if (date && Number.isFinite(Date.parse(date))) kept.datetime = date;
    }
    if (el.tagName === 'SPAN') {
      const change = readWordRunChange(el);
      if (change) kept[wordRunChange] = JSON.stringify(change);
    }
    if (el.matches(wordRevisionBlock + ',li')) {
      const change = readWordParagraphChange(el);
      if (change) kept[wordParagraphChange] = JSON.stringify(change);
      const boundary = readWordBreakChange(el);
      if (boundary) kept[wordBreakChange] = JSON.stringify(boundary);
    }
    if (el.matches(wordRevisionBlock + ',li,tr')) {
      const block = readWordBlockChange(el);
      if (block) {
        kept[wordBlockChange] = JSON.stringify(block);
        kept.contenteditable = 'false';
      }
    }
    const kind = el.getAttribute('data-word-note');
    if (el.tagName === 'SUP' && (kind === 'footnote' || kind === 'endnote')) {
      el.outerHTML = noteMarker(kind, el.getAttribute('title') || '');
      continue;
    }
    if (el.tagName === 'DIV' && el.hasAttribute('data-word-toc')) {
      el.outerHTML = tocMarker;
      continue;
    }
    if (el.tagName === 'SPAN' && el.hasAttribute('data-word-page-break')) {
      el.outerHTML = wordPageBreak;
      continue;
    }
    if (el instanceof HTMLElement) {
      const declarations: string[] = [];
      for (let i = 0; i < el.style.length; i++) {
        const prop = el.style.item(i);
        const value = el.style.getPropertyValue(prop);
        if (styles.has(prop) && !/url\s*\(|expression|javascript|@import|var\s*\(/i.test(value))
          declarations.push(`${prop}:${value}`);
      }
      if (declarations.length) kept.style = declarations.join(';');
    }
    if (el.matches('ol,ul') && /^\d{1,10}$/.test(el.getAttribute('data-word-num') || ''))
      kept['data-word-num'] = el.getAttribute('data-word-num')!;
    if (el.matches('ol,ul') && /^[1-8]$/.test(el.getAttribute('data-word-level-gap') || ''))
      kept['data-word-level-gap'] = el.getAttribute('data-word-level-gap')!;
    if (el.matches('ol[type]') && /^[1aAiI]$/.test(el.getAttribute('type') || ''))
      kept.type = el.getAttribute('type')!;
    for (const [tag, attribute] of [['OL', 'start'], ['LI', 'value']]) {
      const number = el.getAttribute(attribute);
      if (el.tagName === tag && number && /^-?\d{1,9}$/.test(number)) kept[attribute] = number;
    }
    if (el.tagName === 'A' && wordSafeUrl(el.getAttribute('href') || '')) {
      kept.href = el.getAttribute('href')!;
      kept.target = '_blank';
      kept.rel = 'noopener noreferrer';
    }
    if (el.tagName === 'IMG') {
      const src = el.getAttribute('src') || '';
      if (!wordSafeUrl(src, true)) {
        el.remove();
        continue;
      }
      if (!el.closest(wordPictureSelector)) {
        el.replaceWith(makeWordPicture(src, el.getAttribute('alt') ?? '图片', legacyWordPicture(el as HTMLImageElement)));
        continue;
      }
      kept.src = src;
      kept.alt = el.getAttribute('alt') ?? '图片';
    }
    if (el.tagName === 'FONT')
      for (const attr of ['color', 'face', 'size']) {
        const value = el.getAttribute(attr);
        if (value && !/[<>]/.test(value)) kept[attr] = value;
      }
    if (['TD', 'TH'].includes(el.tagName))
      for (const attr of ['rowspan', 'colspan']) {
        const value = Number(el.getAttribute(attr));
        if (Number.isInteger(value) && value > 0 && value <= (attr === 'rowspan' ? 65534 : 100))
          kept[attr] = String(value);
      }
    if (el.tagName === 'COL' && /^[1-9]\d?$|^100$/.test(el.getAttribute('span') || '')) kept.span = el.getAttribute('span')!;
    if (el instanceof HTMLElement && el.matches('div[data-word-section]')) {
      kept['data-word-section'] = JSON.stringify(sectionLayout(el));
      delete kept.style;
    }
    Array.from(el.attributes).forEach((attr) => el.removeAttribute(attr.name));
    Object.entries(kept).forEach(([name, value]) => el.setAttribute(name, value));
  }
  collectWordNotes(body);
  refreshWordFields(body);
  refreshWordToc(body);
  return body.innerHTML;
}

export async function wordReadDocx(data: ArrayBuffer | string): Promise<WordDocument> {
  const zip = await JSZip.loadAsync(data, typeof data === 'string' ? { base64: true } : undefined);
  const entry = zip.file('word/document.xml');
  if (!entry) throw new Error('不是有效的 DOCX 文件');
  if (Object.keys(zip.files).length > 5000) throw new Error('文件包含过多资源');
  const xml = await entry.async('string');
  if (xml.length > 15_000_000) throw new Error('文档过大');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const paragraphIds = new Map(Array.from(doc.getElementsByTagNameNS(W, 'p'), (node, index) => [node, index]));
  const equationIds = new Map(nativeWordEquations(doc).map((node, index) => [node, String(index)] as const));
  const pictureIds = new Map(Array.from(doc.getElementsByTagNameNS(W, 'drawing'), (node, index) => [node, index]));
  const tableIds = new Map(Array.from(doc.getElementsByTagNameNS(W, 'tbl'), (node, index) => [node, index]));
  const relEntry = zip.file('word/_rels/document.xml.rels');
  const rels = relEntry
    ? new DOMParser().parseFromString(await relEntry.async('string'), 'application/xml')
    : null;
  const map = new Map<string, string>();
  Array.from(rels?.getElementsByTagName('Relationship') || []).forEach((el) =>
    map.set(el.getAttribute('Id') || '', el.getAttribute('Target') || '')
  );
  const attr = (el: Element | undefined | null, name: string) =>
    el?.getAttributeNS(W, name) || el?.getAttribute(`w:${name}`) || '';
  const get = (el: Element, name: string) => el.getElementsByTagNameNS(W, name)[0];
  const direct = (el: Element | undefined, name: string) => Array.from(el?.children || [])
    .find(child => child.namespaceURI === W && child.localName === name);
  async function relatedXml(kind: string) {
    const rel = Array.from(rels?.getElementsByTagName('Relationship') || [])
      .find(item => item.getAttribute('Type') === R + '/' + kind);
    const path = rel?.getAttribute('Target') || kind + '.xml';
    return zip.file(path.startsWith('/') ? path.slice(1) : 'word/' + path)?.async('string');
  }
  const settingsXml = await relatedXml('settings');
  const settings = settingsXml && new DOMParser().parseFromString(settingsXml, 'application/xml');
  const isOn = (flag?: Element) => !!flag && !['0', 'false', 'off'].includes(attr(flag, 'val'));
  const author = (node: Element) => wordRevisionAuthor({ author: attr(node, 'author'), date: attr(node, 'date') });
  const tracking = isOn(settings ? get(settings.documentElement, 'trackRevisions') : undefined);
  const differentOddEven = isOn(settings ? get(settings.documentElement, 'evenAndOddHeaders') : undefined);
  const stylesXml = await relatedXml('styles');
  const stylesDoc = stylesXml ? new DOMParser().parseFromString(stylesXml, 'application/xml') : null;
  const styles = new Map(Array.from(stylesDoc?.getElementsByTagNameNS(W, 'style') || [])
    .filter(style => attr(style, 'type') === 'paragraph').map(style => [attr(style, 'styleId'), style]));
  const paragraphStyles = readWordStyles(styles.values());
  const resolvedStyles = resolveWordStyles(paragraphStyles);
  const noteParts = { footnote: new Map<string, string>(), endnote: new Map<string, string>() };
  for (const kind of noteKinds) {
    const rel = Array.from(rels?.getElementsByTagName('Relationship') || [])
      .find(item => item.getAttribute('Type') === R + '/' + kind + 's');
    const target = rel?.getAttribute('Target') || kind + 's.xml';
    const part = zip.file(target.startsWith('/') ? target.slice(1) : 'word/' + target);
    if (part) noteParts[kind] = readNotePart(await part.async('string'), kind, W);
  }
  const comments = await readWordDocxComments(zip, rels);
  const bibliography = await readWordDocxBibliography(zip, rels);
  const anchorIds = (name: string) => new Set(Array.from(doc.getElementsByTagNameNS(W, name), el => attr(el, 'id')));
  const startIds = anchorIds('commentRangeStart'), endIds = anchorIds('commentRangeEnd');
  const bookmarkNames = new Map(Array.from(doc.getElementsByTagNameNS(W, 'bookmarkStart'),
    node => [attr(node, 'id'), attr(node, 'name')]));
  function bookmarkMarker(node: Element) {
    const name = bookmarkNames.get(attr(node, 'id'));
    return wordBookmarkName(name) ? createWordBookmark(name, node.localName === 'bookmarkEnd').outerHTML : '';
  }
  function annotation(node: Element) {
    const id = attr(node, 'id');
    const entry = comments.get(id);
    if (!entry) return '';
    if (node.localName === 'commentRangeStart') return commentMarker(id, entry);
    if (node.localName === 'commentRangeEnd') return commentMarker(id, startIds.has(id) ? undefined : entry);
    return startIds.has(id) || endIds.has(id) ? '' : commentMarker(id, entry);
  }
  function equationHtml(node: Element) {
    return wordEquationMarker(node, undefined, equationIds.get(node))?.outerHTML || '';
  }
  async function readRun(child: Element): Promise<string> {
    let text = '';
    for (const node of Array.from(child.children)) {
      if (node.localName === 'footnoteReference' || node.localName === 'endnoteReference') {
        const kind = node.localName === 'footnoteReference' ? 'footnote' : 'endnote';
        text += noteMarker(kind, noteParts[kind].get(attr(node, 'id')) || '');
      }
      if (node.localName === 'commentReference') text += annotation(node);
      if (node.localName === 't' || node.localName === 'delText') text += wordEscape(node.textContent || '');
      if (node.localName === 'br' || node.localName === 'cr')
        text += attr(node, 'type') === 'page' ? wordPageBreak : '<br>';
      if (node.localName === 'tab') text += wordTabMarker;
      if (isWordEquation(node)) text += equationHtml(node);
      if (node.localName === 'drawing') {
        const picture = drawingWordPicture(node);
        const target = picture && map.get(picture.image);
        if (picture && target && !target.includes('..') && !target.includes(':')) {
          const img = zip.file(target.startsWith('/') ? target.slice(1) : 'word/' + target);
          const ext = target.split('.').pop()?.toLowerCase();
          if (img && ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext || ''))
            text += makeWordPicture(
              `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,${await img.async('base64')}`, picture.alt, picture.model, String(pictureIds.get(node))
            ).outerHTML;
        }
      }
    }
    const props = direct(child, 'rPr');
    const span = document.createElement('span');
    applyWordRunFormat(span, readWordRunProperties(props));
    const revision = direct(props, 'rPrChange');
    if (revision) span.setAttribute(wordRunChange, JSON.stringify({
      ...author(revision), before: readWordRunProperties(direct(revision, 'rPr')),
    }));
    if (!span.hasAttributes()) return text;
    span.innerHTML = text;
    return span.outerHTML;
  }
  async function inlineContent(parent: Element, wholeParagraph: Element | undefined = undefined): Promise<string> {
    return readWordInlineFields(parent, async child => {
      if (child.localName === 'commentRangeStart' || child.localName === 'commentRangeEnd')
        return annotation(child);
      if (child.localName === 'bookmarkStart' || child.localName === 'bookmarkEnd') return bookmarkMarker(child);
      if (isWordEquation(child)) return equationHtml(child);
      if (child.localName === 'r') return readRun(child);
      else if (child.localName === 'hyperlink') {
        const href = map.get(child.getAttributeNS(R, 'id') || '') || '';
        const content = await inlineContent(child);
        return wordSafeUrl(href) ? `<a href="${wordEscape(href)}">${content}</a>` : content;
      } else if (child.localName === 'ins' || child.localName === 'del') {
        if (wholeParagraph?.localName === child.localName && attr(wholeParagraph, 'author') === attr(child, 'author'))
          return inlineContent(child);
        const tag = child.localName;
        const author = wordEscape(attr(child, 'author'));
        const date = wordEscape(attr(child, 'date'));
        return `<${tag} data-word-change="" data-author="${author}" datetime="${date}" contenteditable="false">${await inlineContent(child)}</${tag}>`;
      }
      if (child.localName === 'sdt') {
        const content = direct(child, 'sdtContent');
        if (content) return inlineContent(content);
      }
      return '';
    });
  }
  async function paragraph(el: Element): Promise<string> {
    const props = direct(el, 'pPr');
    const mark = direct(props, 'rPr');
    const boundary = direct(mark, 'ins') || direct(mark, 'del');
    const bodyRuns = Array.from(el.children).filter(child =>
      !['pPr', 'bookmarkStart', 'bookmarkEnd', 'proofErr', 'commentRangeStart', 'commentRangeEnd'].includes(child.localName));
    const whole = boundary && bodyRuns.length && bodyRuns.every(child =>
      child.localName === boundary.localName && attr(child, 'author') === attr(boundary, 'author'));
    const content = await inlineContent(el, whole ? boundary : undefined);
    const styleId = attr(direct(props, 'pStyle'), 'val');
    const outlineLevel = (props: Element | undefined) => {
      const outline = attr(direct(props, 'outlineLvl'), 'val');
      return /^[0-9]$/.test(outline) ? (outline === '9' ? 0 : Number(outline) + 1) : undefined;
    };
    const explicitLevel = outlineLevel(props);
    const level = explicitLevel ?? resolvedStyles.get(styleId || 'Normal')?.outline ?? 0;
    const tag = level > 0 && level <= 6 ? 'h' + level : 'p';
    const format = readWordParagraphFormat(props);
    const pStyleValues = Object.entries(wordParagraphCss(format)).map(([key, value]) => key + ':' + value);
    const breakBefore = direct(props, 'pageBreakBefore');
    if (breakBefore && !['0', 'false', 'off'].includes(attr(breakBefore, 'val')))
      pStyleValues.push('break-before:page');
    const style = styleId && wordStyleId(styleId) ? ` data-word-style="${wordEscape(styleId)}"` : '';
    const outlineAttrs = (style || explicitLevel !== undefined || level > 6 ? ` data-word-outline="${level}"` : '')
      + (explicitLevel === undefined ? '' : ` data-word-outline-explicit="${explicitLevel}"`);
    const tabs = format.tabs?.length ? ` data-word-tabs="${wordEscape(JSON.stringify(format.tabs))}"` : '';
    const line = format.lineRule === 'atLeast' ? ' data-word-line-rule="atLeast"' : '';
    const snapshot = direct(props, 'pPrChange');
    let revisions = '';
    if (snapshot) {
      const previous = direct(snapshot, 'pPr');
      const before = {
        style: attr(direct(previous, 'pStyle'), 'val') || (tag !== 'p' ? 'Normal' : undefined),
        outline: outlineLevel(previous),
        pageBreak: isOn(direct(previous, 'pageBreakBefore')) || undefined,
        format: readWordParagraphFormat(previous),
      };
      revisions += ` ${wordParagraphChange}="${wordEscape(JSON.stringify({ ...author(snapshot), before }))}"`;
    }
    if (boundary) revisions += ` ${whole ? wordBlockChange : wordBreakChange}="${wordEscape(JSON.stringify({ ...author(boundary), kind: boundary.localName }))}"`;
    return `<${tag} ${wordParagraphSource}="${paragraphIds.get(el)}"${style}${outlineAttrs}${tabs}${line}${revisions}${pStyleValues.length ? ` style="${pStyleValues.join(';')}"` : ''}>${content || '<br>'}</${tag}>`;
  }
  const numRel = Array.from(rels?.getElementsByTagName('Relationship') || [])
    .find(rel => rel.getAttribute('Type') === R + '/numbering');
  const numPath = numRel?.getAttribute('Target') || 'numbering.xml';
  const numXml = await zip.file(numPath.startsWith('/') ? numPath.slice(1) : 'word/' + numPath)?.async('string');
  const numbering = numXml ? readNumbering(numXml, styles) : undefined;
  async function readBlocks(parent: Element, nodes = Array.from(parent.children)): Promise<string> {
    const container = document.createElement('div');
    const stack: { level: number; id: string; list: HTMLElement }[] = [];
    for (const child of nodes) {
      if (child.localName === 'commentRangeStart' || child.localName === 'commentRangeEnd') {
        container.insertAdjacentHTML('beforeend', annotation(child));
      } else if (child.localName === 'bookmarkStart' || child.localName === 'bookmarkEnd') {
        container.insertAdjacentHTML('beforeend', bookmarkMarker(child));
      } else if (child.localName === 'p') {
        const html = await paragraph(child);
        const num = numbering?.(child);
        if (num) {
          while (stack.length && stack[stack.length - 1].level > num.level) stack.pop();
          let top = stack[stack.length - 1];
          if (top?.level === num.level && top.id !== num.id) {
            stack.pop();
            top = stack[stack.length - 1];
          }
          if (!top || top.level !== num.level) {
            const list = document.createElement(num.type ? 'ol' : 'ul');
            list.dataset.wordNum = num.id;
            const gap = num.level - (top ? top.level + 1 : 0);
            if (gap > 0) list.dataset.wordLevelGap = String(gap);
            if (num.type && num.type !== '1') list.setAttribute('type', num.type);
            if (num.type && num.index !== 1) list.setAttribute('start', String(num.index));
            (top?.list.lastElementChild || container).append(list);
            top = { level: num.level, id: num.id, list };
            stack.push(top);
          }
          const item = document.createElement('li');
          item.innerHTML = html;
          top.list.append(item);
          continue;
        }
        stack.length = 0;
        container.insertAdjacentHTML('beforeend', html);
      } else if (isWordEquation(child)) {
        stack.length = 0;
        container.insertAdjacentHTML('beforeend', '<p>' + equationHtml(child) + '</p>');
      } else if (child.localName === 'sdt') {
        stack.length = 0;
        const content = direct(child, 'sdtContent');
        const properties = direct(child, 'sdtPr');
        const gallery = attr(direct(direct(properties, 'docPartObj'), 'docPartGallery'), 'val');
        if (attr(get(child, 'docPartGallery'), 'val') === 'Table of Contents') {
          container.insertAdjacentHTML('beforeend', tocMarker);
        } else if (content && (gallery === 'Bibliographies' || direct(properties, 'bibliography'))) {
          const nested = gallery === 'Bibliographies' ? direct(content, 'sdt') : undefined;
          const heading = nested && direct(content, 'p');
          const title = heading ? Array.from(heading.getElementsByTagNameNS(W, 't'), node => node.textContent).join('') : '';
          const marker = createWordBibliographyBlock(title);
          if (title) {
            const label = document.createElement('p');
            label.dataset.wordBibliographyHeading = '';
            label.textContent = title;
            marker.append(label);
          }
          const rendered = document.createElement('div');
          rendered.innerHTML = await readBlocks(direct(nested, 'sdtContent') || content);
          for (const block of Array.from(rendered.children)) {
            if (block.tagName === 'P') {
              if (!block.textContent?.trim() && block.childNodes.length === 1 && block.firstElementChild?.tagName === 'BR') continue;
              (block as HTMLElement).dataset.wordBibliographyEntry = '';
            }
            block.removeAttribute(wordParagraphSource);
            block.removeAttribute(wordTableSource);
            block.querySelectorAll(`[${wordParagraphSource}],[${wordTableSource}]`).forEach(node => {
              node.removeAttribute(wordParagraphSource);
              node.removeAttribute(wordTableSource);
            });
            marker.append(block);
          }
          container.append(marker);
        } else if (content) container.insertAdjacentHTML('beforeend', await readBlocks(content));
      } else if (child.localName === 'tbl') {
        stack.length = 0;
        container.insertAdjacentHTML('beforeend', await readTable(child));
      }
    }
    return container.innerHTML;
  }
  async function readTable(source: Element): Promise<string> {
    const table = document.createElement('table');
    table.setAttribute(wordTableSource, String(tableIds.get(source)));
    table.style.width = '100%';
    const grid = direct(source, 'tblGrid');
    const widths = Array.from(grid?.children || [], col => Number(attr(col, 'w')));
    if (widths.length && widths.every(width => width > 0)) setWordTableWidths(table, widths);
    const width = direct(direct(source, 'tblPr'), 'tblW');
    const widthValue = Number(attr(width, 'w'));
    if (widthValue > 0 && attr(width, 'type') === 'pct') table.style.width = Math.min(100, widthValue / 50) + '%';
    else if (widthValue > 0 && attr(width, 'type') === 'dxa') {
      table.style.width = widthValue / 20 + 'pt';
      table.style.maxWidth = '100%';
    }
    const body = table.createTBody();
    let readingHead = true;
    let previous = new Map<number, HTMLTableCellElement>();
    for (const row of Array.from(source.children).filter((node) => node.localName === 'tr')) {
      const rowProps = Array.from(row.children).find((node) => node.localName === 'trPr');
      readingHead = readingHead && isOn(direct(rowProps, 'tblHeader'));
      const tr = (readingHead ? table.createTHead() : body).insertRow();
      const revision = direct(rowProps, 'ins') || direct(rowProps, 'del');
      if (revision) tr.setAttribute(wordBlockChange, JSON.stringify({ ...author(revision), kind: revision.localName }));
      const continuing = new Map<number, HTMLTableCellElement>();
      let column = rowProps ? Math.max(0, Number(attr(get(rowProps, 'gridBefore'), 'val')) || 0) : 0;
      if (column) tr.insertCell().colSpan = column;
      for (const cell of Array.from(row.children).filter((node) => node.localName === 'tc')) {
        const props = Array.from(cell.children).find((node) => node.localName === 'tcPr');
        const span = Math.max(1, Number(props && attr(get(props, 'gridSpan'), 'val')) || 1);
        const merge = props && get(props, 'vMerge');
        const origin = previous.get(column);
        if (merge && attr(merge, 'val') !== 'restart' && origin && origin.colSpan === span) {
          origin.rowSpan++;
          continuing.set(column, origin);
        } else {
          const td = tr.insertCell();
          if (span > 1) td.colSpan = span;
          td.innerHTML = await readBlocks(cell);
          if (merge) continuing.set(column, td);
        }
        column += span;
      }
      previous = continuing;
    }
    return table.outerHTML;
  }
  const body = doc.getElementsByTagNameNS(W, 'body')[0];
  if (!body) throw new Error('无法读取文档内容');
  async function readLayout(section?: Element, previous?: WordPageLayout) {
    const size = direct(section, 'pgSz');
    const pgMar = direct(section, 'pgMar');
    const width = Number(attr(size, 'w'));
    const height = Number(attr(size, 'h'));
    const orient = attr(size, 'orient');
    const layout = wordPageLayout({
      sectionStart: attr(direct(section, 'type'), 'val') as WordPageLayout['sectionStart'],
      width,
      height,
      orientation: orient === 'landscape' || (!orient && width > height && height > 0) ? 'landscape' : 'portrait',
      margins: Object.fromEntries(wordMarginSides.map(side => [side, Number(attr(pgMar, side) || NaN)])) as WordMargins,
      differentFirstPage: isOn(direct(section, 'titlePg')),
      differentOddEven,
    });
    for (const variant of pageTextVariants) {
      const pair = pageTextPair(layout, variant);
      for (const kind of pageTextKinds) {
        const ref = Array.from(section?.children || []).find(node =>
          node.localName === kind + 'Reference' && attr(node, 'type') === variant);
        const target = map.get(ref?.getAttributeNS(R, 'id') || '');
        const distance = Number(attr(pgMar, kind) || 720);
        pair[kind].distance = distance;
        if (!target) {
          if (previous) {
            pair.linked[kind] = true;
            pair[kind] = { ...pageTextPair(previous, variant)[kind], distance };
          }
          continue;
        }
        const part = await zip.file(target.startsWith('/') ? target.slice(1) : 'word/' + target)?.async('string');
        if (part) pair[kind] = readPageText(new DOMParser().parseFromString(part, 'application/xml'), W, distance, pair[kind].align);
      }
    }
    return layout;
  }
  const groups: { nodes: Element[]; layout: WordPageLayout }[] = [];
  let nodes: Element[] = [];
  for (const node of Array.from(body.children)) {
    if (node.localName === 'sectPr') continue;
    nodes.push(node);
    const end = node.localName === 'p' ? direct(direct(node, 'pPr'), 'sectPr') : undefined;
    if (end) {
      groups.push({ nodes, layout: await readLayout(end, groups[groups.length - 1]?.layout) });
      nodes = [];
    }
  }
  const layout = await readLayout(direct(body, 'sectPr'), groups[groups.length - 1]?.layout);
  function imported(html: string): WordDocument {
    const safe = new DOMParser().parseFromString(wordSanitize(html, true) || '<p><br></p>', 'text/html').body;
    if (refreshWordBibliography(safe, bibliography)) refreshWordFields(safe);
    const sanitized = safe.innerHTML;
    return {
      html: sanitized,
      layout,
      tracking,
      styles: paragraphStyles,
      bibliography,
      source: { data, document: doc, html: sanitized, layout, tracking, styles: paragraphStyles, bibliography },
    };
  }
  if (!groups.length) return imported(await readBlocks(body, nodes));
  groups.push({ nodes, layout });
  const container = document.createElement('div');
  for (const group of groups) {
    const wrapper = document.createElement('div');
    wrapper.dataset.wordSection = JSON.stringify(group.layout);
    wrapper.innerHTML = await readBlocks(body, group.nodes) || '<p><br></p>';
    container.append(wrapper);
  }
  return imported(container.innerHTML);
}

export async function wordWriteDocx(
  html: string, layout: WordPageLayout, tracking = false, headingPages: readonly number[] = [],
  styles: readonly WordParagraphStyle[] = [], bibliography = defaultWordBibliography()
) {
  const zip = new JSZip();
  const body = new DOMParser().parseFromString(wordSanitize(html), 'text/html').body;
  if (refreshWordBibliography(body, bibliography)) refreshWordFields(body);
  const citationOrder = wordCitationOrder(wordCitationNodes(body), bibliography.sources.map(source => wordSourceKey(source.tag)));
  const pictureSizes = new Map<HTMLElement, WordPicture>();
  for (const node of Array.from(body.querySelectorAll<HTMLElement>(wordPictureSelector))) {
    const picture = readWordPicture(node);
    if (picture.width && picture.height) continue;
    const image = node.querySelector('img');
    if (!image) continue;
    const size = await wordPictureSize(image.src).catch(() => ({ width: 6000, height: 3900 }));
    const page = node.closest<HTMLElement>('div[data-word-section]');
    const geometry = page ? sectionLayout(page) : layout;
    pictureSizes.set(node, fitWordPicture(picture, size,
      Math.max(1, geometry.width - geometry.margins.left - geometry.margins.right),
      Math.max(1, geometry.height - Math.abs(geometry.margins.top) - Math.abs(geometry.margins.bottom))));
  }
  const comments = rekeyComments(body, String);
  const bookmarks = wordBookmarks(body, true);
  const bookmarkMarks = new Map<HTMLElement, string>();
  let bookmarkId = 0;
  for (const { name, start, end } of bookmarks.values()) {
    const id = bookmarkId++;
    bookmarkMarks.set(start, `<w:bookmarkStart w:id="${id}" w:name="${wordEscape(name)}"/>`);
    bookmarkMarks.set(end, `<w:bookmarkEnd w:id="${id}"/>`);
  }
  const relationships: string[] = [];
  const types = new Set<string>();
  const notes: Record<'footnote' | 'endnote', string[]> = { footnote: [], endnote: [] };
  let counter = 0;
  let changeId = 0;
  function revisionAttrs(entry: WordRevisionAuthor) {
    return ` w:id="${changeId++}" w:author="${wordEscape(entry.author)}"${entry.date ? ' w:date="' + wordEscape(entry.date) + '"' : ''}`;
  }
  function runProps(format: WordRunFormat, revision?: WordRunChange) {
    const before = revision ? `<w:rPrChange${revisionAttrs(revision)}><w:rPr>${wordRunPropertiesXml(revision.before, wordEscape)}</w:rPr></w:rPrChange>` : '';
    return '<w:rPr>' + wordRunPropertiesXml(format, wordEscape) + before + '</w:rPr>';
  }
  function runs(node: Node, inherited: WordRunFormat = {}, deleted = false, revision?: WordRunChange): string {
    if (node.nodeType === Node.TEXT_NODE) {
      const tag = deleted ? 'delText' : 't';
      return `<w:r>${runProps(inherited, revision)}<w:${tag} xml:space="preserve">${wordEscape(node.textContent || '')}</w:${tag}></w:r>`;
    }
    if (!(node instanceof HTMLElement)) return '';
    if (node.matches(wordEquationSelector)) return wordEquationAtomXml(node);
    if (node.matches(wordBookmarkSelector)) return bookmarkMarks.get(node) || '';
    const field = readWordField(node);
    if (field) return wordFieldXml(field, node.textContent || '', runProps(domWordRunFormat(node, inherited), revision), wordEscape, deleted);
    const citation = readWordCitation(node);
    if (citation) return wordCitationXml(citation, node.textContent || '', runProps(domWordRunFormat(node, inherited), revision), wordEscape, deleted);
    if (node.matches(commentSelector)) {
      const id = node.dataset.wordComment ?? node.dataset.wordCommentEnd!;
      const ref = `<w:r><w:commentReference w:id="${id}"/></w:r>`;
      if (node.dataset.wordComment === undefined) return `<w:commentRangeEnd w:id="${id}"/>${ref}`;
      return comments[Number(id)]?.end ? `<w:commentRangeStart w:id="${id}"/>` : ref;
    }
    if (node.matches('ins[data-word-change],del[data-word-change]')) {
      const tag = node.localName;
      const attrs = revisionAttrs({ author: node.dataset.author || '', date: node.getAttribute('datetime') || '' });
      const content = Array.from(node.childNodes).map(n => runs(n, inherited, deleted || tag === 'del', revision)).join('');
      return `<w:${tag}${attrs}>${content}</w:${tag}>`;
    }
    const noteKind = node.dataset.wordNote;
    if (node.tagName === 'SUP' && (noteKind === 'footnote' || noteKind === 'endnote')) {
      const id = notes[noteKind].push(node.title);
      return `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:${noteKind}Reference w:id="${id}"/></w:r>`;
    }
    if (node.hasAttribute('data-word-page-break')) return '<w:r><w:br w:type="page"/></w:r>';
    if (node.hasAttribute('data-word-tab')) return '<w:r>' + runProps(inherited, revision) + '<w:tab/></w:r>';
    if (node.tagName === 'BR') return '<w:r>' + runProps(inherited, revision) + '<w:br/></w:r>';
    if (node.matches(wordPictureSelector)) {
      const image = node.querySelector('img');
      if (!image) return '';
      const asset = wordImageAsset(image.getAttribute('src') || '');
      if (!asset) return '';
      const id = ++counter;
      const target = `media/image${id}.${asset.ext}`;
      zip.file(`word/${target}`, asset.data, { base64: true });
      types.add(asset.ext);
      relationships.push(`<Relationship Id="rId${id}" Type="${R}/image" Target="${target}"/>`);
      const model = pictureSizes.get(node) || readWordPicture(node);
      return '<w:r>' + wordDrawingXml(model, id, 'rId' + id, image.alt, wordEscape) + '</w:r>';
    }
    if (node.tagName === 'A') {
      const href = node.getAttribute('href') || '';
      if (wordSafeUrl(href)) {
        const id = ++counter;
        relationships.push(
          `<Relationship Id="rId${id}" Type="${R}/hyperlink" Target="${wordEscape(href)}" TargetMode="External"/>`
        );
        return `<w:hyperlink r:id="rId${id}">${Array.from(node.childNodes)
          .map((n) => runs(n, domWordRunFormat(node, inherited), deleted, revision))
          .join('')}</w:hyperlink>`;
      }
    }
    const props = domWordRunFormat(node, inherited);
    const change = readWordRunChange(node) || revision;
    return Array.from(node.childNodes)
      .map((n) => runs(n, props, deleted, change))
      .join('');
  }
  const lists = createListWriter();
  const headings = body.querySelector('[data-word-toc]') ? wordHeadings(body, 3) : [];
  const headingBookmarks = new Map<HTMLElement, { name: string; id: number }>();
  const headingNames = new Map<HTMLElement, string>();
  for (const entry of bookmarks.values()) {
    const heading = entry.start.parentElement;
    if (heading && entry.end.parentElement === heading && /^_VtronHeading\d+$/.test(entry.name))
      headingNames.set(heading, entry.name);
  }
  let headingIndex = 0;
  for (const heading of headings) {
    if (headingNames.has(heading)) continue;
    let name: string;
    do name = '_VtronHeading' + headingIndex++;
    while (bookmarks.has(name.toLowerCase()));
    headingNames.set(heading, name);
    headingBookmarks.set(heading, { name, id: bookmarkId++ });
  }
  function paragraphProperties(appearance: WordParagraphAppearance, numbering: string, styleId = appearance.style) {
    const style = styleId && `<w:pStyle w:val="${wordEscape(styleId)}"/>`;
    const pageBreak = appearance.pageBreak ? '<w:pageBreakBefore/>' : '';
    const outline = appearance.outline === undefined ? '' : `<w:outlineLvl w:val="${appearance.outline === 0 ? 9 : appearance.outline - 1}"/>`;
    return (style || '') + pageBreak + numbering + wordParagraphXml(appearance.format) + outline;
  }
  function paragraph(node: HTMLElement, numbering = ''): string {
    const idStyle = wordStyleOf(node);
    const properties = paragraphProperties(wordParagraphAppearance(node), numbering,
      idStyle !== 'Normal' || node.hasAttribute('data-word-style') ? idStyle : undefined);
    const revision = readWordParagraphChange(node);
    const previous = revision ? `<w:pPrChange${revisionAttrs(revision)}><w:pPr>${paragraphProperties(revision.before, numbering)}</w:pPr></w:pPrChange>` : '';
    const whole = readWordBlockChange(node);
    const mark = whole || readWordBreakChange(node);
    const boundary = mark ? `<w:rPr><w:${mark.kind}${revisionAttrs(mark)}/></w:rPr>` : '';
    const bookmark = headingBookmarks.get(node);
    const start = bookmark ? `<w:bookmarkStart w:id="${bookmark.id}" w:name="${bookmark.name}"/>` : '';
    const end = bookmark ? `<w:bookmarkEnd w:id="${bookmark.id}"/>` : '';
    const empty = node.childNodes.length === 1 && node.firstElementChild?.tagName === 'BR';
    const visible = empty ? '' : runs(node, {}, whole?.kind === 'del');
    const content = whole ? `<w:${whole.kind}${revisionAttrs(whole)}>${visible || '<w:r><w:' + (whole.kind === 'ins' ? 't' : 'delText') + '/></w:r>'}</w:${whole.kind}>` : visible;
    return `<w:p><w:pPr>${properties}${boundary}${previous}</w:pPr>${start}${content}${end}</w:p>`;
  }

  function table(node: HTMLTableElement, availableWidth: number): string {
    const { rows, grid, columnCount } = readWordTable(node);
    if (!rows.length) return '<w:p/>';
    const count = Math.max(1, columnCount);
    const cssWidth = node.style.width;
    const value = Number.parseFloat(cssWidth);
    const desired = cssWidth.endsWith('pt') ? value * 20 : cssWidth.endsWith('px') ? value * 15
      : cssWidth.endsWith('%') ? availableWidth * value / 100 : availableWidth;
    const tableWidth = Math.max(count, Math.round(Math.min(availableWidth, desired || availableWidth)));
    const widths = wordColumnTwips(wordTableWidths(node, count), tableWidth);
    const gridXml = `<w:tblGrid>${widths.map((width) => `<w:gridCol w:w="${width}"/>`).join('')}</w:tblGrid>`;
    const rowsXml = grid
      .map((row, rowIndex) => {
        const cells: string[] = [];
        for (let column = 0; column < count; ) {
          const placement = row[column];
          if (placement && column !== placement.column) {
            column++;
            continue;
          }
          const span = placement?.columnSpan || 1;
          const width = widths.slice(column, column + span).reduce((sum, value) => sum + value, 0);
          const continued = placement && placement.row !== rowIndex;
          const merge = placement && placement.rowSpan > 1 ? `<w:vMerge w:val="${continued ? 'continue' : 'restart'}"/>` : '';
          const cellContent = placement && !continued ? blocks(placement.cell, width) : '';
          // OOXML requires each cell to end in a paragraph, including cells ending in a nested table.
          const content = cellContent
            ? cellContent + (cellContent.endsWith('</w:tbl>') ? '<w:p/>' : '')
            : '<w:p/>';
          cells.push(
            `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}${merge}</w:tcPr>${content}</w:tc>`
          );
          column += span;
        }
        const rowElement = rows[rowIndex];
        const header = node.tHead && rowElement.parentElement === node.tHead ? '<w:tblHeader/>' : '';
        const mark = readWordBlockChange(rowElement);
        const revision = mark ? `<w:${mark.kind}${revisionAttrs(mark)}/>` : '';
        const props = header || revision ? '<w:trPr>' + header + revision + '</w:trPr>' : '';
        return `<w:tr>${props}${cells.join('')}</w:tr>`;
      })
      .join('');
    return `<w:tbl><w:tblPr><w:tblW w:w="${tableWidth}" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((side) => `<w:${side} w:val="single" w:sz="4" w:color="B7C9E2"/>`).join('')}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr>${gridXml}${rowsXml}</w:tbl>`;
  }
  function writeList(list: HTMLElement, depth: number, width: number): string {
    const level = Math.min(depth + Number(list.dataset.wordLevelGap || 0), 8);
    let id = lists.register(list, level, Number(list.getAttribute('start') || 1));
    const output: string[] = [];
    for (const item of Array.from(list.children)) {
      if (item.matches('ol,ul')) {
        output.push(writeList(item as HTMLElement, level + 1, width));
        continue;
      }
      if (!(item instanceof HTMLElement) || item.tagName !== 'LI') continue;
      if (item.hasAttribute('value'))
        id = lists.register(list, level, Number(item.getAttribute('value')), true);
      let numbering = `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${id}"/></w:numPr>`;
      const inline = item.cloneNode(false) as HTMLElement;
      function emitParagraph(block: HTMLElement) {
        output.push(paragraph(block, numbering));
        numbering = '';
      }
      for (const child of Array.from(item.childNodes)) {
        if (child instanceof HTMLElement && child.matches('ol,ul,table,p,div,h1,h2,h3,h4,h5,h6')) {
          if (inline.hasChildNodes()) {
            emitParagraph(inline);
            inline.replaceChildren();
          }
          if (child.matches('ol,ul,table')) {
            if (numbering) emitParagraph(inline);
            output.push(child instanceof HTMLTableElement ? table(child, width) : writeList(child, level + 1, width));
          } else emitParagraph(child);
        } else if (child.nodeType !== Node.TEXT_NODE || child.textContent?.trim() || inline.hasChildNodes()) {
          inline.append(child.cloneNode(true));
        }
      }
      if (inline.hasChildNodes() || numbering) emitParagraph(inline);
    }
    return output.join('');
  }
  function blocks(parent: HTMLElement, availableWidth: number): string {
    return Array.from(parent.childNodes)
      .map((node) => {
        if (node instanceof HTMLElement) {
          if (node.hasAttribute('data-word-toc')) return tocXml(headings, wordEscape, headingPages, availableWidth, headingNames);
          if (node.matches(wordBibliographySelector)) return bibliographyXml(node, availableWidth);
          if (node.matches(wordBookmarkSelector)) return bookmarkMarks.get(node) || '';
          if (node instanceof HTMLTableElement) return table(node, availableWidth);
          if (['UL', 'OL'].includes(node.tagName)) return writeList(node, 0, availableWidth);
          if (node.tagName === 'DIV' && node.querySelector('p,div,h1,h2,h3,h4,h5,h6,table')) {
            const pageBreak =
              node.style.breakBefore === 'page' || node.style.pageBreakBefore === 'always'
                ? '<w:p><w:pPr><w:pageBreakBefore/></w:pPr></w:p>'
                : '';
            return pageBreak + blocks(node, availableWidth);
          }
          return paragraph(node);
        }
        return node.textContent?.trim() ? `<w:p>${runs(node)}</w:p>` : '';
      })
      .join('');
  }
  function bibliographyXml(node: HTMLElement, width: number) {
    const title = wordBibliographyTitle(node);
    const list = '<w:sdt><w:sdtPr><w:bibliography/></w:sdtPr><w:sdtContent>' +
      wordBibliographyContentXml(node, runs, wordEscape, current => table(current, width)) + '</w:sdtContent></w:sdt>';
    if (!title) return list;
    return '<w:sdt><w:sdtPr><w:docPartObj><w:docPartGallery w:val="Bibliographies"/><w:docPartUnique/></w:docPartObj></w:sdtPr>' +
      '<w:sdtContent><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t xml:space="preserve">' +
      wordEscape(title) + '</w:t></w:r></w:p>' + list + '</w:sdtContent></w:sdt>';
  }
  const wrappers = documentSections(body);
  // Keep loose content from pasted HTML or a browser edit at a section boundary.
  const sections: { content: string; layout: WordPageLayout }[] = [];
  let loose = document.createElement('div');
  function addSection(element: HTMLElement, page: WordPageLayout) {
    const width = Math.max(1, page.width - page.margins.left - page.margins.right);
    sections.push({ content: blocks(element, width), layout: page });
  }
  if (wrappers.length) {
    for (const node of Array.from(body.childNodes)) {
      if (node instanceof HTMLElement && node.matches('div[data-word-section]')) {
        if (loose.hasChildNodes()) { addSection(loose, layout); loose = document.createElement('div'); }
        addSection(node, sectionLayout(node));
      } else if (node instanceof Element || node.textContent?.trim()) loose.append(node);
    }
    if (loose.hasChildNodes()) addSection(loose, layout);
  } else addSection(body, layout);
  const numberingXml = lists.xml();
  if (numberingXml) {
    zip.file('word/numbering.xml', XML + numberingXml);
    relationships.push(`<Relationship Id="rIdNumbering" Type="${R}/numbering" Target="numbering.xml"/>`);
  }
  let pageOverrides = '';
  const threadedComments = comments.some(entry => entry.resolved || entry.replies.length);
  if (tracking || layout.differentOddEven || threadedComments) {
    const settings = (tracking ? '<w:trackRevisions/>' : '') +
      (layout.differentOddEven ? '<w:evenAndOddHeaders/>' : '') +
      (threadedComments ? '<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat>' : '');
    zip.file('word/settings.xml', XML + `<w:settings xmlns:w="${W}">${settings}</w:settings>`);
    relationships.push(`<Relationship Id="rIdSettings" Type="${R}/settings" Target="settings.xml"/>`);
    pageOverrides += '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>';
  }
  const commentsParts = writeWordDocxComments(zip, comments, relationships);
  pageOverrides += commentsParts.overrides;
  let noteProperties = '';
  for (const kind of noteKinds) {
    if (!notes[kind].length) continue;
    const part = kind + 's';
    zip.file('word/' + part + '.xml', XML + notePartXml(kind, notes[kind], W, wordEscape));
    relationships.push(`<Relationship Id="rId${part}" Type="${R}/${part}" Target="${part}.xml"/>`);
    pageOverrides += `<Override PartName="/word/${part}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${part}+xml"/>`;
    noteProperties += `<w:${kind}Pr><w:numFmt w:val="decimal"/></w:${kind}Pr>`;
  }
  const documentXml = sections.map(({ content, layout: page }, index) => {
    let refs = '';
    for (const kind of pageTextKinds) {
      for (const variant of pageTextVariants) {
        const pair = pageTextPair(page, variant);
        if (index && pair.linked[kind]) continue;
        if (!index && !pair[kind].text) continue;
        const part = kind + (index + 1) + (variant === 'default' ? '' : '_' + variant);
        const tag = kind === 'header' ? 'hdr' : 'ftr';
        zip.file(`word/${part}.xml`, `${XML}<w:${tag} xmlns:w="${W}">${pageTextXml(pair[kind], wordEscape)}</w:${tag}>`);
        relationships.push(`<Relationship Id="rId${part}" Type="${R}/${kind}" Target="${part}.xml"/>`);
        refs += `<w:${kind}Reference w:type="${variant}" r:id="rId${part}"/>`;
        pageOverrides += `<Override PartName="/word/${part}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${kind}+xml"/>`;
      }
    }
    const margins = wordMarginSides.map(side => `w:${side}="${page.margins[side]}"`).join(' ');
    const section = `<w:sectPr>${refs}${noteProperties}<w:type w:val="${page.sectionStart}"/><w:pgSz w:w="${page.width}" w:h="${page.height}" w:orient="${page.orientation}"/><w:pgMar ${margins} w:header="${page.header.distance}" w:footer="${page.footer.distance}" w:gutter="0"/>${page.differentFirstPage ? '<w:titlePg/>' : ''}</w:sectPr>`;
    if (index === sections.length - 1) return content + section;
    if (content.endsWith('</w:p>')) {
      const i = content.lastIndexOf('<w:p>');
      const last = content.slice(i);
      const propsEnd = last.search(/<w:pPrChange\b|<\/w:pPr>/);
      return content.slice(0, i) + (last.startsWith('<w:p><w:pPr>') && propsEnd >= 0 ?
        last.slice(0, propsEnd) + section + last.slice(propsEnd) :
        '<w:p><w:pPr>' + section + '</w:pPr>' + last.slice(5));
    }
    return content + '<w:p><w:pPr>' + section + '</w:pPr></w:p>';
  }).join('');
  zip.file('word/document.xml', commentsParts.anchorReplies(
    `${XML}<w:document xmlns:w="${W}" xmlns:r="${R}"><w:body>${documentXml}</w:body></w:document>`));
  relationships.push(`<Relationship Id="rIdStyles" Type="${R}/styles" Target="styles.xml"/>`);
  zip.file('word/styles.xml', `${XML}<w:styles xmlns:w="${W}">${normalizeWordStyles(styles).map(style => wordStyleXml(style, wordEscape)).join('')}</w:styles>`);
  zip.file(
    'word/_rels/document.xml.rels',
    `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relationships.join('')}</Relationships>`
  );
  zip.file(
    '_rels/.rels',
    `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`
  );
  zip.file(
    '[Content_Types].xml',
    `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${Array.from(
      types
    )
      .map((ext) => `<Default Extension="${ext}" ContentType="image/${ext === 'jpg' ? 'jpeg' : ext}"/>`)
      .join(
        ''
      )}${pageOverrides}${numberingXml ? '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' : ''}<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`
  );
  if (!await patchWordDocxBibliography(zip, bibliography, citationOrder)) throw new Error('无法写入 DOCX 文献源');
  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    compression: 'DEFLATE',
  });
}
