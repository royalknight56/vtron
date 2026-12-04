import { mergeWordTabs, normalizeWordParagraph, readWordParagraphFormat, wordParagraphCss, wordParagraphXml, type WordParagraphFormat } from './wordParagraph';

const ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const child = (root: Element | undefined, tag: string) =>
  Array.from(root?.children || []).find(el => el.namespaceURI === ns && el.localName === tag);
const attr = (node: Element | undefined, name: string) => node?.getAttributeNS(ns, name) ?? undefined;

export interface WordStyleText {
  font?: string;
  halfPoints?: number;
  color?: string;
  bold?: boolean;
  italic?: boolean;
}

export interface WordParagraphStyle {
  id: string;
  name: string;
  basedOn?: string;
  next?: string;
  outline?: number;
  paragraph: WordParagraphFormat;
  text: WordStyleText;
}

export function wordStyleId(value: unknown): value is string {
  return typeof value === 'string' && /^[^\u0000-\u001f\u007f]{1,120}$/.test(value);
}

const headingSizes = [52, 40, 32, 28, 24, 22, 22, 22, 22];
export function defaultWordStyles(): WordParagraphStyle[] {
  return [
    { id: 'Normal', name: '正文', outline: 0, paragraph: { before: 0, after: 160, align: 'left', line: 360, lineRule: 'auto' },
      text: { halfPoints: 24, bold: false, italic: false, color: '18212F' } },
    { id: 'Caption', name: '题注', outline: 0, basedOn: 'Normal', next: 'Normal',
      paragraph: { before: 120, after: 120 }, text: { halfPoints: 20, color: '45546A' } },
    ...headingSizes.map((halfPoints, index): WordParagraphStyle => ({
      id: 'Heading' + (index + 1), name: '标题 ' + (index + 1), outline: index + 1,
      basedOn: 'Normal', next: 'Normal',
      paragraph: { before: [400, 320, 240][index] || 200, after: [240, 200][index] || 160 },
      text: { halfPoints, bold: index !== 0, color: '245D9B' },
    })),
  ];
}

function normalizeStyle(x: Partial<WordParagraphStyle>, id: string): WordParagraphStyle {
  const text: WordStyleText = {};
  const source = x.text;
  if (wordStyleId(source?.font)) text.font = source.font;
  if (Number.isInteger(source?.halfPoints) && source!.halfPoints! >= 2 && source!.halfPoints! <= 1638)
    text.halfPoints = source!.halfPoints;
  if (typeof source?.color === 'string' && /^[\da-f]{6}$/i.test(source.color)) text.color = source.color.toUpperCase();
  if (typeof source?.bold === 'boolean') text.bold = source.bold;
  if (typeof source?.italic === 'boolean') text.italic = source.italic;
  return {
    id,
    name: typeof x.name === 'string' && x.name.trim() ? x.name.trim().slice(0, 100) : id,
    ...(wordStyleId(x.basedOn) ? { basedOn: x.basedOn } : {}),
    ...(wordStyleId(x.next) ? { next: x.next } : {}),
    ...(Number.isInteger(x.outline) && x.outline! >= 0 && x.outline! <= 9 ? { outline: x.outline } : {}),
    paragraph: normalizeWordParagraph(x.paragraph || {}),
    text,
  };
}

export function normalizeWordStyles(value: unknown) {
  const map = new Map(defaultWordStyles().map(style => [style.id, style]));
  if (Array.isArray(value))
    for (const x of value.slice(0, 1500))
      if (wordStyleId(x?.id)) map.set(x.id, normalizeStyle(x, x.id));
  return Array.from(map.values());
}

export function readWordStyles(nodes: Iterable<Element>) {
  const result: WordParagraphStyle[] = [];
  for (const style of nodes) {
    const id = attr(style, 'styleId');
    if (!wordStyleId(id)) continue;
    const pPr = child(style, 'pPr');
    const rPr = child(style, 'rPr');
    const fonts = child(rPr, 'rFonts');
    const flag = (name: string) => {
      const node = child(rPr, name);
      return node ? !['off', 'false', '0'].includes(attr(node, 'val') || '') : undefined;
    };
    const level = attr(child(pPr, 'outlineLvl'), 'val');
    const outline = level === undefined
      ? Number(/^Heading([1-9])$/i.exec(id)?.[1] || /^(?:heading|标题)\s*([1-9])$/i.exec(attr(child(style, 'name'), 'val') || '')?.[1]) || undefined
      : Number(level) === 9 ? 0 : Number(level) + 1;
    result.push(normalizeStyle({
      name: attr(child(style, 'name'), 'val'),
      basedOn: attr(child(style, 'basedOn'), 'val'),
      next: attr(child(style, 'next'), 'val'),
      outline,
      paragraph: readWordParagraphFormat(pPr),
      text: {
        font: attr(fonts, 'eastAsia') || attr(fonts, 'ascii') || attr(fonts, 'hAnsi'),
        halfPoints: Number(attr(child(rPr, 'sz'), 'val')),
        color: attr(child(rPr, 'color'), 'val'),
        bold: flag('b'), italic: flag('i'),
      },
    }, id));
  }
  return normalizeWordStyles(result);
}

export function resolveWordStyles(styles: readonly WordParagraphStyle[]) {
  const indexed = new Map(styles.map(style => [style.id, style]));
  const resolved = new Map<string, WordParagraphStyle>();
  const visiting = new Set<string>();
  function visit(id: string): WordParagraphStyle | undefined {
    const saved = resolved.get(id);
    if (saved) return saved;
    const style = indexed.get(id);
    if (!style || visiting.has(id)) return;
    visiting.add(id);
    const base = style.basedOn ? visit(style.basedOn) : (id !== 'Normal' ? visit('Normal') : undefined);
    visiting.delete(id);
    const paragraph = { ...base?.paragraph, ...style.paragraph };
    if (base?.paragraph.tabs || style.paragraph.tabs)
      paragraph.tabs = mergeWordTabs(base?.paragraph.tabs || [], style.paragraph.tabs || []);
    const effective = { ...style, outline: style.outline ?? base?.outline ?? 0, paragraph, text: { ...base?.text, ...style.text } };
    resolved.set(id, effective);
    return effective;
  }
  for (const style of styles) visit(style.id);
  return resolved;
}

export function wordStyleOf(element?: HTMLElement | null) {
  return element?.dataset.wordStyle || (element && /^H[1-6]$/.test(element.tagName) ? 'Heading' + element.tagName[1] : 'Normal');
}

export function wordOutlineLevel(el: HTMLElement) {
  return el.dataset.wordOutline !== undefined ? Number(el.dataset.wordOutline) || 0 : Number(/^H([1-6])$/.exec(el.tagName)?.[1]) || 0;
}

function cssString(value: string) {
  return '"' + value.replace(/[^a-zA-Z0-9_-]/gu, char => '\\' + char.codePointAt(0)!.toString(16) + ' ') + '"';
}

export function wordStyleSheet(scope: string, styles: Map<string, WordParagraphStyle>) {
  const root = '.word-content[data-word-style-scope=' + cssString(scope) + ']';
  return Array.from(styles.values(), style => {
    const css = wordParagraphCss(style.paragraph);
    if (style.text.font) css['font-family'] = cssString(style.text.font) + ', sans-serif';
    if (style.text.halfPoints) css['font-size'] = style.text.halfPoints / 2 + 'pt';
    if (style.text.color) css.color = '#' + style.text.color;
    if (style.text.bold !== undefined) css['font-weight'] = style.text.bold ? 'bold' : 'normal';
    if (style.text.italic !== undefined) css['font-style'] = style.text.italic ? 'italic' : 'normal';
    const builtInHeading = /^Heading([1-6])$/.exec(style.id)?.[1];
    const explicit = root + ' [data-word-style=' + cssString(style.id) + ']';
    const implicit = builtInHeading ? ', ' + root + ' h' + builtInHeading + ':not([data-word-style])'
      : style.id === 'Normal' ? ', ' + root + ' p:not([data-word-style],table p,[data-word-toc] p,li p)' : '';
    return explicit + implicit + '{' + Object.entries(css).map(([key, value]) => key + ':' + value).join(';') + '}';
  }).join('\n');
}

export function wordStyleXml(style: WordParagraphStyle, escape: (value: string) => string) {
  const id = escape(style.id);
  const para = wordParagraphXml(style.paragraph);
  const outline = style.outline === undefined ? '' : `<w:outlineLvl w:val="${style.outline === 0 ? 9 : style.outline - 1}"/>`;
  const keep = style.outline ? '<w:keepNext/>' : '';
  const font = style.text.font ? escape(style.text.font) : '';
  const runs = [
    font && `<w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:eastAsia="${font}"/>`,
    style.text.bold !== undefined && `<w:b w:val="${style.text.bold ? 1 : 0}"/>`,
    style.text.italic !== undefined && `<w:i w:val="${style.text.italic ? 1 : 0}"/>`,
    style.text.color && `<w:color w:val="${style.text.color}"/>`,
    style.text.halfPoints && `<w:sz w:val="${style.text.halfPoints}"/>`,
  ].filter(Boolean).join('');
  return `<w:style w:type="paragraph"${style.id === 'Normal' ? ' w:default="1"' : ''} w:styleId="${id}"><w:name w:val="${escape(style.name)}"/>${style.basedOn ? `<w:basedOn w:val="${escape(style.basedOn)}"/>` : ''}${style.next ? `<w:next w:val="${escape(style.next)}"/>` : ''}<w:qFormat/><w:pPr>${keep}${para}${outline}</w:pPr>${runs ? '<w:rPr>' + runs + '</w:rPr>' : ''}</w:style>`;
}
