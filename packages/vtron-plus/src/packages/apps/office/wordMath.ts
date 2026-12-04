export const wordMathNamespace = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
const wordNamespace = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const xmlNamespace = 'http://www.w3.org/XML/1998/namespace';
const mathMlNamespace = 'http://www.w3.org/1998/Math/MathML';

export const wordEquationSelector = 'span[data-word-equation]';
export const wordEquationSource = 'data-word-equation-source';
export const wordEquationLimit = 4000;
const nativeEquationLimit = 120000;
const allowedWordNodes = new Set([
  'r', 'rPr', 't', 'rFonts', 'rStyle', 'sz', 'szCs', 'b', 'bCs', 'i', 'iCs', 'color', 'lang',
  'u', 'strike', 'dstrike', 'spacing', 'vertAlign', 'smallCaps', 'noProof', 'rtl', 'shd',
]);

export function isWordEquation(node: Element) {
  return node.namespaceURI === wordMathNamespace && (node.localName === 'oMath' || node.localName === 'oMathPara');
}
const mathChildren = (parent?: Element, tag?: string) => Array.from(parent?.children || [])
  .filter(node => node.namespaceURI === wordMathNamespace && (!tag || node.localName === tag));
const child = (parent: Element | undefined, tag: string) => mathChildren(parent, tag)[0];
const value = (parent: Element | undefined, tag: string, fallback = '') =>
  child(parent, tag)?.getAttributeNS(wordMathNamespace, 'val') ?? fallback;
const flag = (parent: Element | undefined, tag: string) =>
  !!child(parent, tag) && !['0', 'off', 'false'].includes(value(parent, tag));
export function nativeWordEquations(root: XMLDocument) {
  return Array.from(root.getElementsByTagNameNS(wordMathNamespace, '*')).filter(node =>
    isWordEquation(node) && (!node.parentElement || !isWordEquation(node.parentElement)));
}

/** Use only math and known run-format nodes when accepting XML from the editor or clipboard. */
function cleanWordEquation(source: Element) {
  if (!isWordEquation(source)) return;
  const output = document.implementation.createDocument(null, '');
  let nodes = 0;
  let length = 0;
  function copy(node: Element, depth: number): Element | undefined {
    const ns = node.namespaceURI;
    const prefix = ns === wordMathNamespace ? 'm:' : ns === wordNamespace && allowedWordNodes.has(node.localName) ? 'w:' : '';
    if (!prefix || !/^[A-Za-z][A-Za-z0-9]*$/.test(node.localName)) return;
    if (++nodes > 6000 || depth > 64) throw new RangeError('公式结构过大');
    const result = output.createElementNS(ns, prefix + node.localName);
    for (const attr of Array.from(node.attributes)) {
      if (attr.namespaceURI === ns && /^[A-Za-z][A-Za-z0-9]*$/.test(attr.localName) && attr.value.length <= 300)
        result.setAttributeNS(ns, prefix + attr.localName, attr.value);
      if (attr.namespaceURI === xmlNamespace && attr.localName === 'space' && attr.value === 'preserve')
        result.setAttributeNS(xmlNamespace, 'xml:space', 'preserve');
      length += attr.value.length;
    }
    if (node.localName === 't') {
      result.textContent = node.textContent;
      length += node.textContent?.length || 0;
    } else for (const part of Array.from(node.children)) {
      const element = copy(part, depth + 1);
      if (element) result.append(element);
    }
    if (length > nativeEquationLimit) throw new RangeError('公式内容过长');
    return result;
  }
  try { return copy(source, 0); }
  catch { return; }
}

function parseWordEquation(raw: string) {
  if (!raw || raw.length > nativeEquationLimit || /<!DOCTYPE/i.test(raw)) return;
  const root = new DOMParser().parseFromString(raw, 'application/xml').documentElement;
  return cleanWordEquation(root);
}

function mathNode(tag: string, content?: string) {
  const node = document.createElementNS(mathMlNamespace, tag);
  if (content) node.textContent = content;
  return node;
}
interface MathPart { node: Element; latex?: string }
const latexOf = (parts: readonly MathPart[], separator = '') =>
  parts.every(part => part.latex !== undefined) ? parts.map(part => part.latex!).join(separator) : undefined;
const inBraces = (latex: string) => '{' + latex + '}';
function mathPart(tag: string, parts: readonly MathPart[], latex = latexOf(parts)): MathPart {
  const node = mathNode(tag);
  node.append(...parts.map(part => part.node));
  return { node, latex };
}
function textPart(tag: string, text: string, latex: string): MathPart {
  return { node: mathNode(tag, text), latex };
}
const texEscape = (text: string) => text.replace(/[\\{}%#$&_]/g, c => c === '\\' ? '\\backslash ' : '\\' + c)
  .replace(/\^/g, '\\text{^}').replace(/~/g, '\\sim ');
const texSpaces = (text: string) => text.replace(/\u2009/g, '\\,').replace(/\u2002/g, '\\:').replace(/\u2003/g, '\\quad ');
const texText = (text: string) => '\\text' + inBraces(texEscape(text));
const script = (operator: '_' | '^', part?: MathPart) =>
  part?.latex ? operator + inBraces(part.latex) : '';
const missingLatex = (parts: readonly (MathPart | undefined)[]) =>
  parts.some(part => part && part.latex === undefined);

const accents: Record<string, [display: string, command: string]> = {
  '\u0302': ['ˆ', 'hat'], '\u0303': ['˜', 'tilde'], '\u0304': ['¯', 'bar'], '\u0306': ['˘', 'breve'],
  '\u0307': ['˙', 'dot'], '\u0308': ['¨', 'ddot'], '\u030C': ['ˇ', 'check'], '\u0301': ['´', 'acute'],
  '\u0300': ['`', 'grave'], '\u20D7': ['→', 'vec'], '\u20D6': ['←', 'overleftarrow'],
};
const operators: Record<string, string> = {
  '∑': 'sum', '∏': 'prod', '∐': 'coprod', '∫': 'int', '∬': 'iint', '∭': 'iiint', '∮': 'oint',
  '⋃': 'bigcup', '⋂': 'bigcap', '⋁': 'bigvee', '⋀': 'bigwedge', '⨁': 'bigoplus', '⨂': 'bigotimes',
};
const fonts: Record<string, string> = {
  script: 'mathcal', 'double-struck': 'mathbb', fraktur: 'mathfrak', 'sans-serif': 'mathsf',
  monospace: 'mathtt',
};
const specialFontLetters: Record<string, string> = {
  'double-struck': 'CℂHℍNℕPℙQℚRℝZℤ', script: 'BℬEℰFℱHℋIℐLℒMℳRℛeℯgℊoℴ',
  fraktur: 'CℭHℌIℑRℜZℨ',
};
const mathFontStarts: Record<string, [number, number, number?]> = {
  'double-struck': [0x1d538, 0x1d552, 0x1d7d8], script: [0x1d49c, 0x1d4b6], fraktur: [0x1d504, 0x1d51e],
  'sans-serif': [0x1d5a0, 0x1d5ba, 0x1d7e2], monospace: [0x1d670, 0x1d68a, 0x1d7f6],
  b: [0x1d400, 0x1d41a, 0x1d7ce], bi: [0x1d468, 0x1d482],
};
function fontLetter(char: string, variant: string) {
  const range = mathFontStarts[variant];
  if (!range) return char;
  const exceptional = specialFontLetters[variant] || '';
  for (let i = 0; i < exceptional.length; i += 2)
    if (exceptional[i] === char) return exceptional[i + 1];
  const code = char.codePointAt(0) || 0;
  if (code >= 65 && code <= 90) return String.fromCodePoint(range[0] + code - 65);
  if (code >= 97 && code <= 122) return String.fromCodePoint(range[1] + code - 97);
  if (code >= 48 && code <= 57 && range[2]) return String.fromCodePoint(range[2] + code - 48);
  return char;
}

function renderRun(node: Element): MathPart {
  const props = child(node, 'rPr');
  const text = Array.from(node.children).filter(part => part.localName === 't').map(part => part.textContent || '').join('');
  if (node.namespaceURI === wordNamespace || flag(props, 'nor')) return textPart('mtext', text, texText(text));
  const font = value(props, 'scr');
  const style = value(props, 'sty', 'i');
  const types = text.match(/\p{N}+(?:\.\p{N}+)?|\s+|\p{L}\p{M}*|./gu) || [];
  const rendered = types.map(item => {
    if (/^\s+$/u.test(item)) {
      const space = mathNode('mspace');
      space.setAttribute('width', Array.from(item).reduce((sum, char) =>
        sum + (char === '\u2003' ? 1 : char === '\u2002' ? .5 : char === '\u2009' ? .17 : .25), 0) + 'em');
      return { node: space, latex: '' };
    }
    const tag = /^\p{L}/u.test(item) ? 'mi' : /^\p{N}/u.test(item) ? 'mn' : 'mo';
    const variant = Object.hasOwn(mathFontStarts, font) ? font : style;
    const shown = Array.from(item, char => fontLetter(char, variant)).join('');
    const part = textPart(tag, shown, '');
    if (shown !== item || style === 'p') part.node.setAttribute('mathvariant', 'normal');
    return part;
  });
  const command = fonts[font] || ({ p: 'mathrm', b: 'mathbf', bi: 'boldsymbol' } as Record<string, string>)[style];
  const latex = texSpaces(texEscape(text));
  return mathPart('mrow', rendered, command ? '\\' + command + inBraces(latex) : latex);
}

function renderEquationPart(node: Element): MathPart {
  const tag = node.localName;
  if (tag === 'r') return renderRun(node);
  const render = (name: string) => {
    const part = child(node, name);
    return part && (mathChildren(part).length || part.textContent?.trim()) ? renderEquationPart(part) : undefined;
  };
  const blank = (): MathPart => textPart('mrow', '', '');
  const base = () => render('e') ?? blank();
  const build = (name: string, parts: MathPart[], format: () => string) =>
    ({ node: mathPart(name, parts).node, latex: missingLatex(parts) ? undefined : format() });
  if (tag === 'f') {
    const num = render('num') ?? blank(), den = render('den') ?? blank();
    const type = value(child(node, 'fPr'), 'type', 'bar');
    const fraction = build('mfrac', [num, den], () => '\\frac' + inBraces(num.latex!) + inBraces(den.latex!));
    if (type === 'noBar') {
      fraction.node.setAttribute('linethickness', '0');
      fraction.latex = missingLatex([num, den]) ? undefined : inBraces(num.latex! + '\\atop ' + den.latex!);
    } else if (type !== 'bar') fraction.latex = undefined;
    return fraction;
  }
  if (tag === 'rad') {
    const body = base(), degree = flag(child(node, 'radPr'), 'degHide') ? undefined : render('deg');
    return build(degree ? 'mroot' : 'msqrt', degree ? [body, degree] : [body], () =>
      '\\sqrt' + (degree ? '[' + degree.latex + ']' : '') + inBraces(body.latex!));
  }
  if (['sSub', 'sSup', 'sSubSup', 'sPre'].includes(tag)) {
    const body = base(), sub = render('sub'), sup = render('sup');
    if (tag === 'sPre') {
      const parts = [body, { node: mathNode('mprescripts'), latex: '' },
        sub ?? { node: mathNode('none'), latex: '' }, sup ?? { node: mathNode('none'), latex: '' }];
      return build('mmultiscripts', parts, () => '{}' + script('_', sub) + script('^', sup) + inBraces(body.latex!));
    }
    const parts = [body, sub, sup].filter((candidate): candidate is MathPart => !!candidate);
    const name = sub && sup ? 'msubsup' : sub ? 'msub' : sup ? 'msup' : 'mrow';
    return build(name, parts, () => inBraces(body.latex!) + script('_', sub) + script('^', sup));
  }
  if (tag === 'd') {
    const props = child(node, 'dPr');
    const begin = value(props, 'begChr', '('), end = value(props, 'endChr', ')'), sep = value(props, 'sepChr', '|');
    const parts = mathChildren(node, 'e').map(renderEquationPart);
    const fence = (text: string) => {
      const part = textPart('mo', text, '');
      part.node.setAttribute('stretchy', value(props, 'grow') === '0' ? 'false' : 'true');
      part.node.setAttribute('fence', 'true');
      return part;
    };
    const nodes = [fence(begin), ...parts.flatMap((part, index) => index ? [fence(sep), part] : [part]), fence(end)];
    const texFence = (char: string) => ({
      '{': '\\{', '}': '\\}', '⟨': '\\langle ', '⟩': '\\rangle ', '‖': '\\Vert ',
      '⌊': '\\lfloor ', '⌋': '\\rfloor ', '⌈': '\\lceil ', '⌉': '\\rceil ',
    })[char] ?? (char || '.');
    const body = latexOf(parts, '\\middle' + texFence(sep));
    const output = mathPart('mrow', nodes);
    output.latex = body === undefined ? undefined : '\\left' + texFence(begin) + body + '\\right' + texFence(end);
    return output;
  }
  if (tag === 'nary') {
    const props = child(node, 'naryPr');
    const glyph = value(props, 'chr', '∫');
    const lower = flag(props, 'subHide') ? undefined : render('sub');
    const upper = flag(props, 'supHide') ? undefined : render('sup');
    const under = value(props, 'limLoc', glyph.startsWith('∫') ? 'subSup' : 'undOvr') === 'undOvr';
    const operator = textPart('mo', glyph, '');
    operator.node.setAttribute('largeop', 'true');
    operator.node.setAttribute('movablelimits', 'false');
    const bound = lower && upper ? (under ? 'munderover' : 'msubsup')
      : lower ? (under ? 'munder' : 'msub') : upper ? (under ? 'mover' : 'msup') : 'mrow';
    const limits = mathPart(bound, [operator, ...[lower, upper].filter((candidate): candidate is MathPart => !!candidate)]);
    const body = base();
    const output = mathPart('mrow', [limits, body]);
    const command = operators[glyph];
    output.latex = !command || missingLatex([lower, upper, body]) ? undefined : '\\' + command +
      (lower || upper ? (under ? '\\limits' : '\\nolimits') : ' ') + script('_', lower) + script('^', upper) + inBraces(body.latex!);
    return output;
  }
  if (tag === 'limLow' || tag === 'limUpp') {
    const body = base(), limit = render('lim') ?? blank();
    const above = tag === 'limUpp';
    return build(above ? 'mover' : 'munder', [body, limit], () =>
      (above ? '\\overset' : '\\underset') + inBraces(limit.latex!) + inBraces(body.latex!));
  }
  if (tag === 'func') {
    const func = render('fName') ?? blank(), body = base();
    const application = textPart('mo', '\u2061', '');
    const name = child(node, 'fName')?.textContent?.trim() || '';
    const output = mathPart('mrow', [func, application, body]);
    if (/^(sin|cos|tan|cot|sec|csc|ln|log|lg|exp|sinh|cosh|tanh)$/.test(name) && body.latex !== undefined)
      output.latex = '\\' + name + inBraces(body.latex);
    return output;
  }
  if (tag === 'acc' || tag === 'bar' || tag === 'groupChr') {
    const props = child(node, tag + 'Pr');
    const body = base();
    const bar = tag === 'bar', brace = tag === 'groupChr';
    const above = value(props, 'pos', brace ? 'bot' : 'top') !== 'bot';
    const symbol = bar ? '¯' : brace ? value(props, 'chr', above ? '⏞' : '⏟') : value(props, 'chr', '\u0302');
    const accent = accents[symbol];
    const mark = textPart('mo', accent?.[0] || symbol, '');
    mark.node.setAttribute('stretchy', bar || brace || symbol === '\u20D7' ? 'true' : 'false');
    const output = mathPart(above ? 'mover' : 'munder', [body, mark]);
    output.node.setAttribute(above ? 'accent' : 'accentunder', 'true');
    const command = bar ? (above ? 'overline' : 'underline') :
      brace ? (symbol === '⏞' ? 'overbrace' : symbol === '⏟' ? 'underbrace' : '') : accent?.[1];
    output.latex = command && body.latex !== undefined ? '\\' + command + inBraces(body.latex) : undefined;
    return output;
  }
  if (tag === 'm' || tag === 'eqArr') {
    const isMatrix = tag === 'm';
    const rows = (isMatrix ? mathChildren(node, 'mr') : mathChildren(node, 'e')).map(row => {
      if (isMatrix) return { cells: mathChildren(row, 'e').map(renderEquationPart), label: '' };
      const cells: MathPart[][] = [[]];
      let label = '';
      const content = Array.from(row.children).filter(part => !part.localName.endsWith('Pr'));
      for (const [index, part] of content.entries()) {
        if (part.localName === 'r' && part.textContent === '#') {
          label = content.slice(index + 1).map(part => part.textContent).join('').replace(/^\((.*)\)$/, '$1');
          break;
        }
        if (part.localName === 'r' && part.textContent === '&') cells.push([]);
        else cells.at(-1)!.push(renderEquationPart(part));
      }
      return { cells: cells.map(parts => mathPart('mrow', parts)), label };
    });
    const table = mathPart('mtable', rows.map(({ cells, label }) =>
      mathPart('mtr', [...cells, ...(label ? [textPart('mtext', '(' + label + ')', '')] : [])].map(cell => mathPart('mtd', [cell])))));
    const name = isMatrix ? 'matrix' : 'aligned';
    const lines = rows.map(({ cells, label }) => {
      const line = latexOf(cells, ' & ');
      return line === undefined ? undefined : line + (label ? '\\tag' + inBraces(texEscape(label)) : '');
    });
    table.latex = lines.includes(undefined) ? undefined : '\\begin' + inBraces(name) +
      lines.join(' \\\\ ') + '\\end' + inBraces(name);
    return table;
  }
  if (tag === 'phant' || tag === 'borderBox' || tag === 'box') {
    const body = base();
    if (tag === 'box') return body;
    const phantom = tag === 'phant';
    const result = build(phantom ? 'mphantom' : 'menclose', [body], () =>
      (phantom ? '\\phantom' : '\\boxed') + inBraces(body.latex!));
    if (!phantom) result.node.setAttribute('notation', 'box');
    return result;
  }
  const parts = Array.from(node.children).filter(part => !part.localName.endsWith('Pr')).map(renderEquationPart);
  const row = mathPart('mrow', parts);
  if (!['oMath', 'num', 'den', 'e', 'deg', 'sub', 'sup', 'lim', 'fName'].includes(tag)) row.latex = undefined;
  return row;
}

export function describeWordEquation(native: Element) {
  const display = native.localName === 'oMathPara';
  const candidates = display ? mathChildren(native, 'oMath') : [native];
  const parts = candidates.map(renderEquationPart);
  const math = mathNode('math');
  if (display) math.setAttribute('display', 'block');
  if (parts.length === 1) math.append(parts[0].node);
  else math.append(mathPart('mtable', parts.map(part => mathPart('mtr', [mathPart('mtd', [part])]))).node);
  const latex = parts.length === 1 ? parts[0].latex : undefined;
  return { math, latex, display };
}

export function wordEquationMarker(source: Element, latex?: string, id?: string) {
  const native = cleanWordEquation(source);
  if (!native) return;
  const raw = new XMLSerializer().serializeToString(native);
  if (raw.length > nativeEquationLimit) return;
  const { math, display } = describeWordEquation(native);
  const node = document.createElement('span');
  node.dataset.wordEquation = raw;
  node.contentEditable = 'false';
  node.tabIndex = 0;
  node.title = '双击编辑公式';
  if (latex && latex.length <= wordEquationLimit) node.dataset.wordEquationLatex = latex;
  if (id && /^\d{1,8}$/.test(id)) node.setAttribute(wordEquationSource, id);
  if (display) {
    const align = value(child(native, 'oMathParaPr'), 'jc', 'centerGroup');
    node.dataset.wordEquationDisplay = ['left', 'center', 'right', 'centerGroup'].includes(align) ? align : 'centerGroup';
  }
  node.append(math);
  return node;
}

export function readWordEquation(node: Element) {
  return parseWordEquation(node.getAttribute('data-word-equation') || '');
}

export function wordEquationAtomXml(node: Element) {
  const native = readWordEquation(node);
  return native ? new XMLSerializer().serializeToString(native) : '';
}

export function wordEquationDisplay(native: Element, display: boolean) {
  if (!isWordEquation(native)) return;
  if ((native.localName === 'oMathPara') === display) return native;
  if (!display) return child(native, 'oMath');
  const paragraph = native.ownerDocument.createElementNS(wordMathNamespace, 'm:oMathPara');
  const props = native.ownerDocument.createElementNS(wordMathNamespace, 'm:oMathParaPr');
  const align = native.ownerDocument.createElementNS(wordMathNamespace, 'm:jc');
  align.setAttributeNS(wordMathNamespace, 'm:val', 'center');
  props.append(align);
  paragraph.append(props, native.cloneNode(true));
  return paragraph;
}
