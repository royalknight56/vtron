export interface WordRunFormat {
  font?: string;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  color?: string;
  halfPoints?: number;
  highlight?: string;
  underline?: boolean;
  vertical?: 'super' | 'sub' | 'baseline';
}

const w = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const wordHighlights = new Map([
  ['black', '000000'], ['blue', '0000FF'], ['cyan', '00FFFF'], ['green', '00FF00'],
  ['magenta', 'FF00FF'], ['red', 'FF0000'], ['yellow', 'FFFF00'], ['white', 'FFFFFF'],
  ['darkBlue', '000080'], ['darkCyan', '008080'], ['darkGreen', '008000'], ['darkMagenta', '800080'],
  ['darkRed', '800000'], ['darkYellow', '808000'], ['darkGray', '808080'], ['lightGray', 'C0C0C0'],
]);
const highlightNames = new Map(Array.from(wordHighlights, ([name, hex]) => [hex, name]));
const flags = ['bold', 'italic', 'strike', 'underline'] as const;

export function wordColorHex(value: string) {
  const rgb = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(value);
  if (rgb && rgb.slice(1).every(x => Number(x) <= 255))
    return rgb.slice(1).map(x => Number(x).toString(16).padStart(2, '0')).join('').toUpperCase();
  return /^#?[a-f\d]{6}$/i.test(value) ? value.replace('#', '').toUpperCase() : '';
}

export function normalizeWordRunFormat(input: unknown): WordRunFormat {
  if (!input || typeof input !== 'object') return {};
  const run = input as WordRunFormat;
  const result: WordRunFormat = {};
  if (typeof run.font === 'string' && /^[\p{L}\p{N} ._+\-]{1,120}$/u.test(run.font)) result.font = run.font;
  for (const key of flags) if (typeof run[key] === 'boolean') result[key] = run[key];
  if (typeof run.color === 'string' && wordColorHex(run.color)) result.color = wordColorHex(run.color);
  if (typeof run.halfPoints === 'number' && Number.isInteger(run.halfPoints) && run.halfPoints >= 2 && run.halfPoints <= 1000)
    result.halfPoints = run.halfPoints;
  if (typeof run.highlight === 'string') {
    if (run.highlight === 'none') result.highlight = 'none';
    else if (wordColorHex(run.highlight)) result.highlight = wordColorHex(run.highlight);
  }
  if (run.vertical === 'super' || run.vertical === 'sub' || run.vertical === 'baseline') result.vertical = run.vertical;
  return result;
}

export function readWordRunProperties(props?: Element) {
  const children = new Map(Array.from(props?.children || []).filter(el => el.namespaceURI === w).map(el => [el.localName, el]));
  const value = (key: string, attr = 'val') => children.get(key)?.getAttributeNS(w, attr) || '';
  const on = (key: string) => children.has(key) ? !['0', 'off', 'false'].includes(value(key)) : undefined;
  const size = Number(value('sz'));
  const vertical = { superscript: 'super', subscript: 'sub', baseline: 'baseline' }[value('vertAlign')];
  const highlight = value('highlight');
  return normalizeWordRunFormat({
    font: value('rFonts', 'eastAsia') || value('rFonts', 'ascii') || value('rFonts', 'hAnsi'),
    bold: on('b'), italic: on('i'), strike: on('dstrike') === true || on('strike') === true
      ? true : on('strike') ?? on('dstrike'),
    underline: children.has('u') ? value('u') !== 'none' : undefined,
    color: value('color'), halfPoints: size, vertical,
    highlight: highlight === 'none' ? highlight : wordHighlights.get(highlight) || value('shd', 'fill'),
  });
}

export function domWordRunFormat(node: HTMLElement, parent: WordRunFormat = {}) {
  const { style } = node;
  const from = { ...parent };
  const weight = style.fontWeight;
  if (weight === 'normal' || weight === '400') from.bold = false;
  else if (weight === 'bold' || Number(weight) >= 600 || ['B', 'STRONG'].includes(node.tagName)) from.bold = true;
  if (style.fontStyle === 'normal') from.italic = false;
  else if (/^(italic|oblique)/.test(style.fontStyle) || ['I', 'EM'].includes(node.tagName)) from.italic = true;
  const decoration = style.textDecorationLine || style.textDecoration;
  if (decoration === 'none') from.strike = from.underline = false;
  if (decoration.includes('underline') || node.tagName === 'U') from.underline = true;
  if (decoration.includes('line-through') || ['S', 'STRIKE'].includes(node.tagName)) from.strike = true;
  const color = wordColorHex(style.color || node.getAttribute('color') || '');
  if (color) from.color = color;
  const highlight = wordColorHex(style.backgroundColor);
  if (highlight) from.highlight = highlight;
  if (style.backgroundColor === 'transparent') from.highlight = 'none';
  const vertical = style.verticalAlign || (node.tagName === 'SUP' ? 'super' : node.tagName === 'SUB' ? 'sub' : '');
  if (vertical === 'super' || vertical === 'sub' || vertical === 'baseline') from.vertical = vertical;
  const size = parseFloat(style.fontSize);
  if (size && /(?:px|pt)$/.test(style.fontSize)) from.halfPoints = Math.round(size * (style.fontSize.endsWith('px') ? 1.5 : 2));
  const font = (style.fontFamily || node.getAttribute('face'))?.split(',')[0].trim().replace(/^(['"])(.*)\1$/, '$2');
  if (font) from.font = font;
  return normalizeWordRunFormat(from);
}

export function applyWordRunFormat(el: HTMLElement, format: WordRunFormat) {
  const { style } = el;
  const decoration = [format.underline && 'underline', format.strike && 'line-through'].filter(Boolean).join(' ');
  style.fontFamily = format.font ? '"' + format.font + '"' : '';
  style.fontSize = format.halfPoints ? (format.halfPoints / 2) + 'pt' : '';
  style.fontWeight = format.bold === undefined ? '' : format.bold ? 'bold' : 'normal';
  style.fontStyle = format.italic === undefined ? '' : format.italic ? 'italic' : 'normal';
  style.textDecoration = decoration || (format.underline === false || format.strike === false ? 'none' : '');
  style.color = format.color ? '#' + format.color : '';
  style.backgroundColor = format.highlight === 'none' ? 'transparent' : format.highlight ? '#' + format.highlight : '';
  style.verticalAlign = format.vertical || '';
  if (!style.length) el.removeAttribute('style');
}

export function wordRunPropertiesXml(format: WordRunFormat, escape: (value: string) => string) {
  const font = format.font ? escape(format.font) : '';
  const on = (key: string, value: boolean | undefined) =>
    value === undefined ? '' : value ? '<w:' + key + '/>' : '<w:' + key + ' w:val="0"/>';
  const highlight = format.highlight && (highlightNames.get(format.highlight) || (format.highlight === 'none' ? 'none' : ''));
  return [
    font && `<w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:eastAsia="${font}"/>`,
    on('b', format.bold), on('i', format.italic), on('strike', format.strike),
    format.color && `<w:color w:val="${format.color}"/>`,
    format.halfPoints && `<w:sz w:val="${format.halfPoints}"/>`,
    highlight && `<w:highlight w:val="${highlight}"/>`,
    format.underline !== undefined && `<w:u w:val="${format.underline ? 'single' : 'none'}"/>`,
    format.highlight && !highlight && `<w:shd w:val="clear" w:color="auto" w:fill="${format.highlight}"/>`,
    format.vertical && `<w:vertAlign w:val="${format.vertical === 'baseline' ? 'baseline' : format.vertical + 'script'}"/>`,
  ].filter(Boolean).join('');
}
