import type JSZip from 'jszip';
import { address } from './excelModel';
import { parseTableArea, type ExcelTable, type TableField } from './excelTables';
import { tableFilter } from './excelFilter';
import { filterXml, readFilterColumns } from './excelFilterXml';

const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relationship = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const tableContentType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml';
const xmlHeader = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const decode = (value: string) => value.replace(/_x([0-9a-f]{4})_/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
const escape = (value: string) => value.replace(/_(?=x[0-9a-f]{4}_)|[\u0000-\u001f]/gi,
  ch => '_x' + ch.charCodeAt(0).toString(16).padStart(4, '0') + '_'
).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[ch]!);

function children(root: Element, name: string) {
  return Array.from(root.children).filter(node => node.localName === name);
}

export async function readTableParts(zip: JSZip, sheetDoc: Document, sheetPath: string): Promise<ExcelTable[]> {
  const root = children(sheetDoc.documentElement, 'tableParts')[0];
  if (!root) return [];
  const path = sheetPath.split('/'), filename = path.pop();
  const rel = await zip.file([...path, '_rels', filename + '.rels'].join('/'))?.async('string');
  if (!rel) throw new Error('工作表缺少表格关系文件');
  const parser = new DOMParser();
  const targets = new Map(children(parser.parseFromString(rel, 'application/xml').documentElement, 'Relationship')
    .filter(link => link.getAttribute('Type')?.endsWith('/table') && !/^external$/i.test(link.getAttribute('TargetMode') || ''))
    .map(link => [link.getAttribute('Id'), link.getAttribute('Target')]));
  return Promise.all(children(root, 'tablePart').map(async part => {
    const target = targets.get(part.getAttributeNS(relationship, 'id') || part.getAttribute('r:id'));
    if (!target) throw new Error('找不到工作表的表格定义');
    const resolved = target.startsWith('/') ? [] : [...path];
    for (const component of target.split('/')) {
      if (component === '..') resolved.pop();
      else if (component && component !== '.') resolved.push(component);
    }
    const raw = await zip.file(resolved.join('/'))?.async('string');
    if (!raw) throw new Error('找不到工作表的表格文件');
    const xml = parser.parseFromString(raw, 'application/xml').documentElement;
    const area = parseTableArea(xml.getAttribute('ref') || '');
    const name = xml.getAttribute('displayName') || xml.getAttribute('name');
    const columns = children(xml, 'tableColumns')[0];
    if (!area || !name || !columns) throw new Error('表格定义无效或超出工作表范围');
    const fields = children(columns, 'tableColumn').map(el => {
      const field: TableField = { name: decode(el.getAttribute('name') || '') };
      const formula = children(el, 'calculatedColumnFormula')[0]?.textContent;
      if (formula) field.formula = '=' + formula;
      const total = el.getAttribute('totalsRowFunction');
      if (total === 'sum' || total === 'average' || total === 'count') field.total = total;
      const totalLabel = el.getAttribute('totalsRowLabel');
      if (totalLabel) field.totalLabel = decode(totalLabel);
      return field;
    });
    const table: ExcelTable = { ...area, name: decode(name), fields };
    if (xml.getAttribute('headerRowCount') === '0') table.headerRow = false;
    if (Number(xml.getAttribute('totalsRowCount')) > 0) table.totalsRow = true;
    const filter = children(xml, 'autoFilter')[0];
    if (filter) {
      const columns = readFilterColumns(filter, table.c);
      if (Object.keys(columns).length) table.filterColumns = columns;
    }
    const style = children(xml, 'tableStyleInfo')[0];
    if (style) {
      const name = style.getAttribute('name');
      if (name) table.style = name;
      table.rowStripes = /^(1|true)$/.test(style.getAttribute('showRowStripes') || '');
    }
    return table;
  }));
}

export function writeTableParts(zip: JSZip, tables: ExcelTable[] | undefined, startingTableId: number) {
  let nextTableId = startingTableId;
  const sheetParts: string[] = [], relationships: string[] = [], contentTypes: string[] = [];
  for (const table of tables || []) {
    const id = nextTableId++, name = escape(table.name);
    const range = address(table.r, table.c) + ':' + address(table.er, table.ec);
    const headerRow = table.headerRow === false ? ' headerRowCount="0"' : '';
    const totals = table.totalsRow ? ' totalsRowCount="1"' : ' totalsRowShown="0"';
    const filter = filterXml(tableFilter(table));
    const fields = table.fields.map((field, index) => {
      const total = table.totalsRow && field.total ? ` totalsRowFunction="${field.total}"` : '';
      const label = table.totalsRow && field.totalLabel ? ` totalsRowLabel="${escape(field.totalLabel)}"` : '';
      const formula = field.formula ? `<calculatedColumnFormula>${escape(field.formula.slice(1))}</calculatedColumnFormula>` : '';
      return `<tableColumn id="${index + 1}" name="${escape(field.name)}"${total}${label}>${formula}</tableColumn>`;
    }).join('');
    zip.file(`xl/tables/table${id}.xml`, xmlHeader +
      `<table xmlns="${main}" id="${id}" name="${name}" displayName="${name}" ref="${range}"${headerRow}${totals}>${filter}<tableColumns count="${table.fields.length}">${fields}</tableColumns><tableStyleInfo name="${escape(table.style || 'TableStyleMedium4')}" showFirstColumn="0" showLastColumn="0" showRowStripes="${table.rowStripes === false ? 0 : 1}" showColumnStripes="0"/></table>`);
    sheetParts.push(`<tablePart r:id="rIdTable${id}"/>`);
    relationships.push(`<Relationship Id="rIdTable${id}" Type="${relationship}/table" Target="../tables/table${id}.xml"/>`);
    contentTypes.push(`<Override PartName="/xl/tables/table${id}.xml" ContentType="${tableContentType}"/>`);
  }
  return {
    sheetXml: sheetParts.length ? `<tableParts count="${sheetParts.length}">${sheetParts.join('')}</tableParts>` : '',
    relationships: relationships.join(''),
    contentTypes: contentTypes.join(''),
    nextTableId,
  };
}
