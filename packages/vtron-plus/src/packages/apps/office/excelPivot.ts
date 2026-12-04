import { MAX_ROWS, MAX_COLUMNS, MAX_OPERATION_CELLS, rangeSize } from './excelLimits';
import { cellKey, colName } from './excelModel';
import type { CellData, makeEvaluator, Merge, Workbook } from './excelModel';
import type { Scalar } from './excelDynamic';

export const pivotAggregates = { sum: '求和', count: '计数', average: '平均值' } as const;

export interface PivotFields {
  rowField: number;
  columnField?: number;
  valueField: number;
  aggregate: keyof typeof pivotAggregates;
  slicerField?: number;
}
export interface PivotTable extends PivotFields {
  sourceSheet: string;
  source: Merge;
  selected?: string[];
}
interface PivotChoice {
  key: string;
  label: string;
}
export interface PivotView {
  headings: string[];
  rows: Array<Array<string | number>>;
  slicer?: { label: string; choices: PivotChoice[] };
  hasTotals: boolean;
  axisKeys?: { rows: string[]; columns: string[] };
  error?: string;
}

export function validatePivot(input: unknown): PivotTable | undefined {
  if (!input || typeof input !== 'object') return;
  const { source, sourceSheet, rowField, columnField, valueField, aggregate, slicerField, selected } = input as PivotTable;
  if (!source || ![source.r, source.c, source.er, source.ec].every(Number.isInteger) ||
      source.r < 0 || source.c < 0 || source.er <= source.r || source.ec < source.c ||
      source.er >= MAX_ROWS || source.ec >= MAX_COLUMNS || typeof sourceSheet !== 'string' || !sourceSheet ||
      !(aggregate && Object.prototype.hasOwnProperty.call(pivotAggregates, aggregate))) return;
  const field = (index: number | undefined) => index !== undefined && Number.isInteger(index) && index >= 0 && index <= source.ec - source.c;
  if (!field(rowField) || !field(valueField)) return;
  const pivot: PivotTable = { source: { r: source.r, c: source.c, er: source.er, ec: source.ec }, sourceSheet, rowField, valueField, aggregate };
  if (field(columnField) && columnField !== rowField) pivot.columnField = columnField;
  if (field(slicerField)) pivot.slicerField = slicerField;
  if (pivot.slicerField !== undefined && Array.isArray(selected))
    pivot.selected = [...new Set(selected.filter(key => typeof key === 'string'))];
  return pivot;
}

export function pivotFieldNames(read: ReturnType<typeof makeEvaluator>, sheet: number, source: Merge) {
  return Array.from({ length: source.ec - source.c + 1 }, (_, index) => {
    const c = source.c + index;
    return read.formatted(sheet, source.r, c) || colName(c);
  });
}

export function pivotItemKey(value: Scalar, isError: boolean) {
  return JSON.stringify([typeof value, typeof value === 'string' ? value.toLowerCase() : value, isError]);
}

interface Stat { sum: number; count: number; numeric: number }
const newStat = (): Stat => ({ sum: 0, count: 0, numeric: 0 });

export function calculatePivot(workbook: Workbook, pivot: PivotTable, read: ReturnType<typeof makeEvaluator>): PivotView {
  const sheet = workbook.sheets.findIndex(s => s.name.toLowerCase() === pivot.sourceSheet.toLowerCase());
  if (sheet < 0 || workbook.sheets[sheet].pivot) {
    return { headings: [], rows: [], hasTotals: false, error: '找不到透视表的源工作表' };
  }
  if (rangeSize(pivot.source) > MAX_OPERATION_CELLS) {
    return { headings: [], rows: [], hasTotals: false, error: '透视表的数据源过大，请缩小范围' };
  }
  const names = pivotFieldNames(read, sheet, pivot.source);
  const { source, rowField, columnField, valueField, slicerField } = pivot;
  const selected = pivot.selected ? new Set(pivot.selected) : undefined;
  const groups = new Map<string, { label: string; cells: Map<string, Stat>; total: Stat }>();
  const columns = new Map<string, string>(), choices = new Map<string, string>();
  const columnTotals = new Map<string, Stat>(), all = newStat();
  const measure = pivotAggregates[pivot.aggregate] + ' · ' + names[valueField];
  const choice = (row: number, field: number): PivotChoice => {
    const col = source.c + field, value = read(sheet, row, col);
    const key = pivotItemKey(value, read.isError(sheet, row, col));
    return { key, label: read.formatted(sheet, row, col) || '（空白）' };
  };
  const add = (stat: Stat, value: Scalar, isError: boolean) => {
    if (value !== '' && !isError) stat.count++;
    if (typeof value === 'number' && Number.isFinite(value)) {
      stat.sum += value;
      stat.numeric++;
    }
  };
  for (let r = source.r + 1; r <= source.er; r++) {
    if (slicerField !== undefined) {
      const item = choice(r, slicerField);
      if (!choices.has(item.key)) choices.set(item.key, item.label);
      if (selected && !selected.has(item.key)) continue;
    }
    const row = choice(r, rowField);
    const column = columnField === undefined ? { key: '', label: measure } : choice(r, columnField);
    if (!columns.has(column.key)) columns.set(column.key, column.label);
    let group = groups.get(row.key);
    if (!group) {
      group = { label: row.label, cells: new Map(), total: newStat() };
      groups.set(row.key, group);
    }
    let stat = group.cells.get(column.key);
    if (!stat) {
      stat = newStat();
      group.cells.set(column.key, stat);
    }
    if (!columnTotals.has(column.key)) columnTotals.set(column.key, newStat());
    const col = source.c + valueField;
    const value = read(sheet, r, col), error = read.isError(sheet, r, col);
    for (const bucket of [stat, group.total, columnTotals.get(column.key)!, all]) add(bucket, value, error);
  }

  const ordered = (items: Map<string, string>) => [...items].sort(([, a], [, b]) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  const slicer = slicerField === undefined ? undefined : {
    label: names[slicerField],
    choices: ordered(choices).map(([key, label]) => ({ key, label })),
  };
  const columnKeys = ordered(columns);
  const hasColumns = columnField !== undefined && columnKeys.length > 0;
  const width = hasColumns ? columnKeys.length + 2 : 2;
  if (width > MAX_COLUMNS || groups.size + 2 > MAX_ROWS || (groups.size + 2) * width > MAX_OPERATION_CELLS) {
    return { headings: [], rows: [], slicer, hasTotals: false, error: '汇总结果超出工作表范围，请缩小数据源或简化字段' };
  }
  const result = (stat?: Stat) => {
    if (!stat) return '';
    if (pivot.aggregate === 'count') return stat.count;
    if (pivot.aggregate === 'average') return stat.numeric ? stat.sum / stat.numeric : '';
    return stat.sum;
  };
  const headings = hasColumns
    ? [names[rowField], ...columnKeys.map(([, label]) => label), '总计']
    : [names[rowField], measure];
  const rowGroups = [...groups].sort(([, a], [, b]) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' }));
  const rows = rowGroups.map(([, group]) => hasColumns
      ? [group.label, ...columnKeys.map(([key]) => result(group.cells.get(key))), result(group.total)]
      : [group.label, result(group.total)]);
  if (rows.length) rows.push(hasColumns
    ? ['总计', ...columnKeys.map(([key]) => result(columnTotals.get(key))), result(all)]
    : ['总计', result(all)]);
  return { headings, rows, slicer, hasTotals: rows.length > 0,
    axisKeys: { rows: rowGroups.map(([key]) => key), columns: columnKeys.map(([key]) => key) } };
}

export function pivotCells(view: PivotView, leadingRows: Array<Array<string | number>> = []): Record<string, CellData> {
  const cells: Record<string, CellData> = {};
  const matrix = [...leadingRows, view.headings, ...view.rows];
  for (const [r, row] of matrix.entries()) for (const [c, value] of row.entries()) {
    const highlight = r <= leadingRows.length || (view.hasTotals && r === matrix.length - 1);
    cells[cellKey(r, c)] = { v: String(value), type: typeof value === 'string' ? 'text' : undefined,
      b: highlight || undefined, bg: highlight ? '#e2efe7' : undefined };
  }
  return cells;
}
