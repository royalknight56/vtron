import { MAX_COLUMNS, MAX_ROWS } from './excelLimits';
import { cellKey, colName, copyCell, isBlankCell, isFormulaCell, parseAddress } from './excelModel';
import type { Merge, Sheet, Workbook } from './excelModel';
import { tableFilter, validFilter, type AutoFilter } from './excelFilter';
import { resizeSpan, type DimensionEdit } from './excelStructure';

export interface TableField {
  name: string;
  formula?: string;
  total?: 'sum' | 'average' | 'count';
  totalLabel?: string;
}

export interface ExcelTable extends Merge {
  name: string;
  fields: TableField[];
  filterColumns?: AutoFilter['columns'];
  headerRow?: false;
  totalsRow?: true;
  style?: string;
  rowStripes?: boolean;
}

export function rangesOverlap(a: Merge, b: Merge) {
  return a.r <= b.er && a.er >= b.r && a.c <= b.ec && a.ec >= b.c;
}

export function tableAt(sheet: Sheet, r: number, c: number) {
  return sheet.tables?.find(table => r >= table.r && r <= table.er && c >= table.c && c <= table.ec);
}

export function tableNameValid(name: string, workbook: Workbook, except?: ExcelTable) {
  return name.length <= 255 && /^[\p{L}_\\][\p{L}\p{N}_.\\]*$/u.test(name) &&
    !/^(?:[A-Z]{1,3}[1-9][0-9]*|R[1-9][0-9]*C[1-9][0-9]*|[RC])$/i.test(name) &&
    !workbook.sheets.some(sheet => sheet.tables?.some(table =>
      table !== except && table.name.toLowerCase() === name.toLowerCase()));
}

export function nextTableName(workbook: Workbook) {
  let index = 1;
  while (!tableNameValid('Table' + index, workbook)) index++;
  return 'Table' + index;
}

export function validTables(input: unknown, usedNames: Set<string>, merges: Merge[]) {
  if (!Array.isArray(input)) return;
  const tables: ExcelTable[] = [];
  for (const table of input as ExcelTable[]) {
    if (!table || ![table.r, table.c, table.er, table.ec].every(Number.isInteger) ||
        table.r < 0 || table.c < 0 || table.er < table.r || table.ec < table.c ||
        table.er >= MAX_ROWS || table.ec >= MAX_COLUMNS || !Array.isArray(table.fields) ||
        table.fields.length !== table.ec - table.c + 1 || typeof table.name !== 'string' || !table.name ||
        usedNames.has(table.name.toLowerCase()) || merges.some(merge => rangesOverlap(table, merge)) ||
        tables.some(other => rangesOverlap(table, other))) continue;
    const fields: TableField[] = [];
    for (const field of table.fields) {
      if (!field || typeof field.name !== 'string' || !field.name) break;
      const parsed: TableField = { name: field.name };
      if (typeof field.formula === 'string' && field.formula.startsWith('=')) parsed.formula = field.formula;
      if (field.total === 'sum' || field.total === 'average' || field.total === 'count') parsed.total = field.total;
      if (typeof field.totalLabel === 'string') parsed.totalLabel = field.totalLabel;
      fields.push(parsed);
    }
    if (fields.length !== table.fields.length) continue;
    const parsed: ExcelTable = { r: table.r, c: table.c, er: table.er, ec: table.ec, name: table.name, fields };
    if (table.headerRow === false) parsed.headerRow = false;
    if (table.totalsRow === true && table.er > table.r) parsed.totalsRow = true;
    const filter = table.filterColumns && validFilter(tableFilter({ ...parsed, filterColumns: table.filterColumns }));
    if (filter && Object.keys(filter.columns).length) parsed.filterColumns = filter.columns;
    if (typeof table.style === 'string') parsed.style = table.style;
    if (typeof table.rowStripes === 'boolean') parsed.rowStripes = table.rowStripes;
    usedNames.add(table.name.toLowerCase());
    tables.push(parsed);
  }
  return tables.length ? tables : undefined;
}

function uniqueFieldName(proposed: string, used: Set<string>) {
  let name = proposed, suffix = 2;
  while (used.has(name.toLowerCase())) name = proposed + suffix++;
  return name;
}

function headerText(field: TableField, cell?: Sheet['cells'][string]) {
  if (isBlankCell(cell) || !cell || isFormulaCell(cell)) return field.name;
  return cell.v.trim() || field.name;
}

export function refreshTableHeaders(sheet: Sheet, table: ExcelTable, changedFrom: number, changedTo: number) {
  const renamed = new Map<string, string>();
  if (table.headerRow === false) return renamed;
  const used = new Set(table.fields.flatMap((field, index) => {
    const col = table.c + index;
    return field.name && (col < changedFrom || col > changedTo) ? [field.name.toLowerCase()] : [];
  }));
  for (let col = Math.max(table.c, changedFrom); col <= Math.min(table.ec, changedTo); col++) {
    const index = col - table.c, field = table.fields[index];
    const key = cellKey(table.r, col), cell = sheet.cells[key];
    const oldName = field.name, proposed = headerText(field, cell).slice(0, 255) || 'Column' + (index + 1);
    field.name = uniqueFieldName(proposed, used);
    if (oldName && oldName !== field.name) renamed.set(oldName.toLowerCase(), field.name);
    used.add(field.name.toLowerCase());
    sheet.cells[key] = { ...cell, v: field.name, type: 'text' };
  }
  return renamed;
}

export function tableDataStart(table: ExcelTable) {
  return table.r + (table.headerRow === false ? 0 : 1);
}
export function tableDataEnd(table: ExcelTable) {
  return table.er - Number(!!table.totalsRow);
}

export function fillTableColumn(sheet: Sheet, table: ExcelTable, col: number, origin: number, from: number, to: number) {
  const field = table.fields[col - table.c];
  if (!field?.formula) return;
  for (let r = from; r <= to; r++) {
    const key = cellKey(r, col), existing = sheet.cells[key];
    if (isBlankCell(existing)) sheet.cells[key] = copyCell({ ...existing, v: field.formula }, r - origin, 0);
  }
}

export function resizeTables(sheet: Sheet, edit: DimensionEdit) {
  if (!sheet.tables) return;
  const vertical = edit.axis === 'row', lo = vertical ? 'r' : 'c', hi = vertical ? 'er' : 'ec';
  sheet.tables = sheet.tables.flatMap(table => {
    if (vertical && edit.remove && table.headerRow !== false && edit.start <= table.r && edit.end >= table.r) return [];
    const span = resizeSpan(table[lo], table[hi], edit);
    if (!span) return [];
    const previous = { ...table };
    [table[lo], table[hi]] = span;
    if (vertical) {
      if (edit.remove && edit.start <= previous.er && edit.end >= previous.er) delete table.totalsRow;
      if (!edit.remove && edit.start > previous.r && edit.start <= previous.er)
        for (let c = table.c; c <= table.ec; c++)
          fillTableColumn(sheet, table, c, tableDataStart(table), edit.start, Math.min(edit.end, tableDataEnd(table)));
    } else {
      const fields: TableField[] = Array.from({ length: table.ec - table.c + 1 }, () => ({ name: '' }));
      for (const [index, field] of previous.fields.entries()) {
        const col = previous.c + index;
        const newCol = resizeSpan(col, col, edit)?.[0];
        if (newCol !== undefined) fields[newCol - table.c] = field;
      }
      table.fields = fields;
      if (!edit.remove) {
        if (table.headerRow === false) {
          const used = new Set(fields.map(field => field.name.toLowerCase()));
          fields.forEach((field, index) => {
            if (field.name) return;
            field.name = uniqueFieldName('Column' + (index + 1), used);
            used.add(field.name.toLowerCase());
          });
        } else refreshTableHeaders(sheet, table, edit.start, edit.end);
      }
      if (table.filterColumns) {
        const columns: AutoFilter['columns'] = {};
        for (const [key, values] of Object.entries(table.filterColumns)) {
          const newCol = resizeSpan(+key, +key, edit)?.[0];
          if (newCol !== undefined) columns[newCol] = values;
        }
        table.filterColumns = columns;
      }
    }
    return [table];
  });
  if (!sheet.tables.length) delete sheet.tables;
}

// Read balanced bracket groups, ignoring a bracket escaped with a single quote.
export function tableSelectorEnd(text: string, start: number) {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    if (text[i] === "'" && /['\[\]#@]/.test(text[i + 1] || '')) i++;
    else if (text[i] === '[') depth++;
    else if (text[i] === ']' && --depth === 0) return i + 1;
  }
  return -1;
}

function structuredItems(selector: string) {
  const inner = selector.slice(1, -1);
  if (!inner.includes('[') || inner[0] === "'") return [inner];
  const items: string[] = [];
  let index = 0;
  if (inner.startsWith('@')) { items.push('@'); index++; }
  while (index < inner.length) {
    if (/[\s,:]/.test(inner[index])) { index++; continue; }
    if (inner[index] !== '[') return [];
    const end = tableSelectorEnd(inner, index);
    if (end === -1) return [];
    items.push(inner.slice(index + 1, end - 1));
    index = end;
  }
  return items;
}

export function tableFieldReference(name: string) {
  return name.replace(/['\[\]#@]/g, "'$&");
}

function rewriteTableName(formula: string, from: string, to: string) {
  const names = /"(?:[^"]|"")*"|'(?:[^']|'')+'!|[\p{L}_\\][\p{L}\p{N}_.\\]*|\[/gu;
  let result = '', previous = 0;
  for (let match = names.exec(formula); match; match = names.exec(formula)) {
    const token = match[0], start = match.index, after = names.lastIndex;
    if (token === '[') {
      const end = tableSelectorEnd(formula, start);
      if (end > 0) names.lastIndex = end;
      continue;
    }
    if (token.toLowerCase() !== from || /^[!(]/.test(formula.slice(after).trimStart())) continue;
    result += formula.slice(previous, start) + to;
    previous = after;
  }
  return result + formula.slice(previous);
}

function mapTableExpression(
  formula: string, inside: boolean, tableName: string,
  map: (selector: string, token: string) => string
) {
  const tokens = /"(?:[^"]|"")*"|'(?:[^']|'')+'!|([\p{L}_\\][\p{L}\p{N}_.\\]*)?(\[)|[\p{L}_\\][\p{L}\p{N}_.\\]*/gu;
  let result = '', previous = 0;
  for (let match = tokens.exec(formula); match; match = tokens.exec(formula)) {
    const [token, name = '', bracket] = match;
    const start = match.index, bracketStart = tokens.lastIndex - 1;
    if (bracket) {
      const end = tableSelectorEnd(formula, bracketStart);
      if (end < 0) continue;
      tokens.lastIndex = end;
      if (name ? name.toLowerCase() !== tableName : !inside) continue;
    } else if (token.toLowerCase() !== tableName || /^[!(]/.test(formula.slice(tokens.lastIndex).trimStart())) continue;
    const selector = bracket ? formula.slice(bracketStart, tokens.lastIndex) : '';
    result += formula.slice(previous, start) + map(selector, formula.slice(start, tokens.lastIndex));
    previous = tokens.lastIndex;
  }
  return result + formula.slice(previous);
}

function mapWorkbookTableReferences(
  workbook: Workbook, ownerIndex: number, table: ExcelTable,
  map: (sheet: number, row: number, col: number, selector: string, token: string) => string
) {
  const name = table.name.toLowerCase();
  workbook.sheets.forEach((sheet, sheetIndex) => {
    const change = (formula: string, row: number, col: number, inside: boolean) =>
      mapTableExpression(formula, inside, name, (selector, token) => map(sheetIndex, row, col, selector, token));
    for (const [key, cell] of Object.entries(sheet.cells)) {
      if (!isFormulaCell(cell)) continue;
      const [row, col] = key.split(',').map(Number);
      cell.v = change(cell.v, row, col, sheetIndex === ownerIndex && tableAt(sheet, row, col) === table);
    }
    for (const item of sheet.tables || [])
      item.fields.forEach((field, index) => {
        if (field.formula) field.formula = change(field.formula, tableDataStart(item), item.c + index, item === table);
      });
  });
}

export function renameTableFields(workbook: Workbook, ownerIndex: number, table: ExcelTable, renamed: Map<string, string>) {
  if (!renamed.size) return;
  mapWorkbookTableReferences(workbook, ownerIndex, table, (_sheet, _row, _col, selector, token) => {
    if (!selector) return token;
    const renamedSelector = selector.replace(/\[(@?)((?:'['\[\]#@]|[^\[\]])*)\]/g, (full, at, field) => {
      const name = renamed.get(field.replace(/'(['\[\]#@])/g, '$1').toLowerCase());
      return name ? '[' + at + tableFieldReference(name) + ']' : full;
    });
    return token.slice(0, token.length - selector.length) + renamedSelector;
  });
}

export function replaceTableReferences(workbook: Workbook, ownerIndex: number, table: ExcelTable) {
  mapWorkbookTableReferences(workbook, ownerIndex, table, (sheet, row, col, selector) => {
    const range = resolveTableReference(workbook, sheet, row, table.name, selector, col);
    if (!range) return '#REF!';
    const prefix = ownerIndex === sheet ? '' : "'" + workbook.sheets[ownerIndex].name.replace(/'/g, "''") + "'!";
    const address = (r: number, c: number) => '$' + colName(c) + (/@|#this row/i.test(selector) ? '' : '$') + (r + 1);
    let ref = prefix + address(range.r, range.c);
    if (range.er !== range.r || range.ec !== range.c) ref += ':' + address(range.er, range.ec);
    return ref;
  });
}

export function renameTable(workbook: Workbook, table: ExcelTable, name: string) {
  const from = table.name.toLowerCase();
  for (const sheet of workbook.sheets) {
    for (const cell of Object.values(sheet.cells))
      if (isFormulaCell(cell)) cell.v = rewriteTableName(cell.v, from, name);
    for (const item of sheet.tables || [])
      for (const field of item.fields)
        if (field.formula) field.formula = rewriteTableName(field.formula, from, name);
  }
  table.name = name;
}

export function resolveTableReference(
  workbook: Workbook, contextSheet: number, contextRow: number | undefined, tableName: string,
  selector: string, contextCol?: number
) {
  let sheet = contextSheet;
  let table: ExcelTable | undefined;
  if (tableName) {
    sheet = workbook.sheets.findIndex(owner =>
      (table = owner.tables?.find(candidate => candidate.name.toLowerCase() === tableName.toLowerCase())) !== undefined);
  } else if (contextRow !== undefined && contextCol !== undefined) {
    table = tableAt(workbook.sheets[sheet], contextRow, contextCol);
  }
  if (!table || sheet < 0) return;
  let r = tableDataStart(table), er = tableDataEnd(table);
  let c = table.c, ec = table.ec;
  if (selector) {
    const items = structuredItems(selector);
    if (!items.length) return;
    const parts: Array<[number, number]> = [], columns: number[] = [];
    for (let item of items) {
      if (item.startsWith('@')) {
        if (contextRow === undefined || contextRow < r || contextRow > er) return;
        parts.push([contextRow, contextRow]);
        item = item.slice(1);
        if (!item) continue;
      }
      switch (item.toLowerCase()) {
        case '#all': parts.push([table.r, table.er]); break;
        case '#data': parts.push([r, er]); break;
        case '#headers':
          if (table.headerRow === false) return;
          parts.push([table.r, table.r]);
          break;
        case '#totals':
          if (!table.totalsRow) return;
          parts.push([table.er, table.er]);
          break;
        case '#this row':
          if (contextRow === undefined || contextRow < r || contextRow > er) return;
          parts.push([contextRow, contextRow]);
          break;
        default: {
          const name = item.replace(/'(['\[\]#@])/g, '$1').toLowerCase();
          const index = table.fields.findIndex(field => field.name.toLowerCase() === name);
          if (index < 0) return;
          columns.push(table.c + index);
        }
      }
    }
    if (parts.length) {
      r = Math.min(...parts.map(part => part[0]));
      er = Math.max(...parts.map(part => part[1]));
    }
    if (columns.length) {
      c = Math.min(...columns);
      ec = Math.max(...columns);
    }
  }
  if (er >= r) return { sheet, r, c, er, ec };
}

export function parseTableArea(text: string): Merge | undefined {
  const [from, to = from, extra] = text.split(':');
  const first = parseAddress(from), last = parseAddress(to);
  if (!first || !last || extra !== undefined) return;
  return { r: Math.min(first.r, last.r), er: Math.max(first.r, last.r),
    c: Math.min(first.c, last.c), ec: Math.max(first.c, last.c) };
}

export const tableColumnLabel = (table: ExcelTable, col: number) => table.fields[col - table.c]?.name || colName(col);
