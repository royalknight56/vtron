import { createWordField, wordBookmarkName, wordNumberFormats, wordSequenceName, type WordField, type WordNumberFormat } from './wordFields';
import { createWordCitation, type WordCitation } from './wordBibliography';
import { parseWordCitationInstruction, wordCitationInstruction } from './wordDocxBibliography';

const w = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const isWord = (el: Element, tag: string) => el.namespaceURI === w && el.localName === tag;
const attr = (el: Element, name: string) => el.getAttributeNS(w, name) || '';

function parseInstruction(instruction: string): WordField | undefined {
  const match = /^\s*(SEQ|REF|PAGEREF)\s+(?:"([^"]+)"|([^\s\\]+))(.*)$/is.exec(instruction.trim());
  if (!match) return;
  const tag = match[1].toUpperCase(), name = match[2] || match[3], switches = match[4].trim();
  if (tag === 'SEQ') {
    if (!wordSequenceName(name) ||
        !/^(?:\s*\\(?:[crs](?:\s+-?\d+)?|\*\s+[a-z]+)\s*)*$/i.test(switches)) return;
    const format = Array.from(switches.matchAll(/\\\*\s+([a-z]+)/gi), item => item[1])
      .find(value => Object.hasOwn(wordNumberFormats, value)) as WordNumberFormat | undefined;
    const chapter = Number(/\\s\s+([1-9])\b/i.exec(switches)?.[1]) || undefined;
    const resetMatch = /\\r\s+(-?\d+)/i.exec(switches);
    const resetNumber = resetMatch ? Number(resetMatch[1]) : undefined;
    const reset = resetNumber !== undefined && Number.isSafeInteger(resetNumber) && Math.abs(resetNumber) <= 9999999 ? resetNumber : undefined;
    return { kind: 'seq', name, format: format || 'ARABIC', reset, chapter, repeat: /\\c\b/i.test(switches) || undefined };
  }
  if (!wordBookmarkName(name) || !/^(?:\s*\\(?:h\b|\*\s+(?:mergeformat|charformat))\s*)*$/i.test(switches)) return;
  return { kind: tag === 'REF' ? 'ref' : 'page', name, link: /\\h\b/i.test(switches) };
}

function fieldFromXml(instruction: string, result: string) {
  const field = parseInstruction(instruction);
  const citation = !field && parseWordCitationInstruction(instruction);
  if (!field && !citation) return result;
  const body = new DOMParser().parseFromString(result, 'text/html').body;
  const text = body.textContent || '';
  const node = field ? createWordField(field, text) : createWordCitation(citation as WordCitation, text);
  if (body.childNodes.length === 1 && body.firstElementChild?.tagName === 'SPAN') {
    const style = body.firstElementChild.getAttribute('style');
    if (style) node.setAttribute('style', style);
  }
  return node.outerHTML;
}

type InlinePart =
  | { kind: 'content'; node: Element }
  | { kind: 'begin' | 'separate' | 'end' }
  | { kind: 'instruction'; text: string };

function childParts(node: Element): InlinePart[] {
  if (!isWord(node, 'r')) return [{ kind: 'content', node }];
  const isCode = (part: Element) => ['fldChar', 'instrText', 'delInstrText'].some(name => isWord(part, name));
  if (!Array.from(node.children).some(isCode)) return [{ kind: 'content', node }];
  const output: InlinePart[] = [];
  const properties = Array.from(node.children).find(child => isWord(child, 'rPr'));
  let run = node.cloneNode(false) as Element;
  function flush() {
    if (!run.hasChildNodes()) return;
    if (properties) run.prepend(properties.cloneNode(true));
    output.push({ kind: 'content', node: run });
    run = node.cloneNode(false) as Element;
  }
  for (const part of Array.from(node.children)) {
    if (part === properties) continue;
    if (!isCode(part)) {
      run.append(part.cloneNode(true));
      continue;
    }
    flush();
    if (isWord(part, 'fldChar')) {
      const kind = attr(part, 'fldCharType');
      if (kind === 'begin' || kind === 'separate' || kind === 'end') output.push({ kind });
    } else output.push({ kind: 'instruction', text: part.textContent || '' });
  }
  flush();
  return output;
}

/** A complex field can span several runs and split its instruction into pieces. */
export async function readWordInlineFields(parent: Element, render: (node: Element) => Promise<string>) {
  const fields: { instruction: string; result: string[]; separated: boolean }[] = [];
  const output: string[] = [];
  function append(text: string) {
    const current = fields.at(-1);
    (current ? current.result : output).push(text);
  }
  for (const node of Array.from(parent.children)) {
    for (const part of childParts(node)) {
      const current = fields.at(-1);
      if (part.kind === 'begin') fields.push({ instruction: '', result: [], separated: false });
      else if (part.kind === 'separate' && current) current.separated = true;
      else if (part.kind === 'instruction' && current && !current.separated) current.instruction += part.text;
      else if (part.kind === 'end' && current) {
        fields.pop();
        if (!fields.length || fields.at(-1)!.separated)
          append(fieldFromXml(current.instruction, current.result.join('')));
      } else if (part.kind === 'content' && (!current || current.separated)) {
        if (isWord(part.node, 'fldSimple'))
          append(fieldFromXml(attr(part.node, 'instr'), await readWordInlineFields(part.node, render)));
        else append(await render(part.node));
      }
    }
  }
  // Retain the displayable part of an unsupported field that extends beyond
  // this paragraph. TOCs are handled separately as document blocks.
  output.push(...fields.flatMap(field => field.result));
  return output.join('');
}

export function wordFieldStart(code: string, escape: (value: string) => string, deleted = false) {
  const instruction = deleted ? 'delInstrText' : 'instrText';
  return '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
    `<w:r><w:${instruction} xml:space="preserve"> ${escape(code)} </w:${instruction}></w:r>` +
    '<w:r><w:fldChar w:fldCharType="separate"/></w:r>';
}
export const wordFieldEnd = '<w:r><w:fldChar w:fldCharType="end"/></w:r>';
function wordFieldResult(cached: string, props: string, escape: (value: string) => string, deleted: boolean) {
  const text = deleted ? 'delText' : 't';
  return `<w:r>${props}<w:${text} xml:space="preserve">${escape(cached)}</w:${text}></w:r>`;
}

export function wordFieldXml(field: WordField, cached: string, props: string,
    escape: (value: string) => string, deleted: boolean) {
  let code = field.kind === 'seq' ? 'SEQ ' + field.name + ' \\* ' + field.format
    : (field.kind === 'page' ? 'PAGEREF ' : 'REF ') + field.name + (field.link ? ' \\h' : '');
  if (field.kind === 'seq') {
    if (field.chapter) code += ' \\s ' + field.chapter;
    if (field.reset !== undefined) code += ' \\r ' + field.reset;
    if (field.repeat) code += ' \\c';
  }
  return wordFieldStart(code, escape, deleted) + wordFieldResult(cached, props, escape, deleted) + wordFieldEnd;
}

export function wordCitationRunsXml(citation: WordCitation, cached: string, props: string, escape: (value: string) => string, deleted = false) {
  return wordFieldStart(wordCitationInstruction(citation), escape, deleted) +
    wordFieldResult(cached, props, escape, deleted) + wordFieldEnd;
}

export function wordCitationXml(citation: WordCitation, cached: string, props: string, escape: (value: string) => string, deleted: boolean) {
  const field = wordCitationRunsXml(citation, cached, props, escape, deleted);
  return deleted ? field : '<w:sdt><w:sdtPr><w:citation/></w:sdtPr><w:sdtContent>' + field + '</w:sdtContent></w:sdt>';
}

export function wordBibliographyContentXml(block: HTMLElement, render: (node: HTMLElement) => string,
    escape: (value: string) => string, renderTable?: (node: HTMLTableElement) => string) {
  const start = wordFieldStart('BIBLIOGRAPHY', escape);
  const indent = '<w:ind w:left="720" w:hanging="720"/>';
  let opened = false;
  const entries = Array.from(block.children).flatMap(child => {
    if (!(child instanceof HTMLElement) || child.hasAttribute('data-word-bibliography-heading')) return [];
    const prefix = opened ? '' : start;
    opened = true;
    if (child instanceof HTMLTableElement && renderTable) return [prefix ? '<w:p>' + prefix + '</w:p>' : '', renderTable(child)];
    return ['<w:p><w:pPr>' + indent + '</w:pPr>' + prefix + render(child) + '</w:p>'];
  }).join('');
  return opened ? entries + '<w:p>' + wordFieldEnd + '</w:p>' : '<w:p>' + start + wordFieldEnd + '</w:p>';
}
