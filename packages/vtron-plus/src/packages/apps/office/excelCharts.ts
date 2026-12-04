import { MAX_COLUMNS, MAX_ROWS, rangeSize } from './excelLimits';
import { parseTableArea } from './excelTables';
import type { Merge, Workbook, makeEvaluator } from './excelModel';

export const chartTypes = { column: '柱形图', bar: '条形图', line: '折线图' } as const;
export type ChartType = keyof typeof chartTypes;
export interface ChartRange extends Merge { sheet?: string }
export interface ChartSeries {
  title: string;
  label?: ChartRange;
  values: ChartRange;
}
export interface ExcelChart {
  title: string;
  type: ChartType;
  categories?: ChartRange;
  series: ChartSeries[];
  anchor: { r: number; c: number };
}

function checkedRange(range?: ChartRange): ChartRange | undefined {
  if (!range || ![range.r, range.c, range.er, range.ec].every(Number.isInteger) ||
      range.r < 0 || range.c < 0 || range.er < range.r || range.ec < range.c ||
      range.er >= MAX_ROWS || range.ec >= MAX_COLUMNS || (range.er > range.r && range.ec > range.c)) return;
  return { r: range.r, c: range.c, er: range.er, ec: range.ec, sheet: typeof range.sheet === 'string' ? range.sheet : undefined };
}

export function validCharts(input: unknown) {
  if (!Array.isArray(input)) return;
  const charts: ExcelChart[] = [];
  for (const chart of input as ExcelChart[]) {
    if (!chart || !Object.prototype.hasOwnProperty.call(chartTypes, chart.type) || typeof chart.title !== 'string' ||
        !Array.isArray(chart.series) || !chart.series.length || chart.series.length > 64 ||
        !chart.anchor || ![chart.anchor.r, chart.anchor.c].every(Number.isInteger) || chart.anchor.r < 0 || chart.anchor.c < 0 ||
        chart.anchor.r >= MAX_ROWS || chart.anchor.c >= MAX_COLUMNS) continue;
    const series: ChartSeries[] = [];
    for (const entry of chart.series) {
      const values = checkedRange(entry?.values);
      if (values && typeof entry.title === 'string') series.push({ values, title: entry.title, label: checkedRange(entry.label) });
    }
    if (series.length) charts.push({
      type: chart.type, title: chart.title, series, categories: checkedRange(chart.categories),
      anchor: { ...chart.anchor },
    });
  }
  return charts.length ? charts : undefined;
}

export function chartFromRange(
  area: Merge, type: ChartType, title: string, headers: boolean, categoryColumn: boolean,
): ExcelChart | undefined {
  const r = area.r + Number(headers), c = area.c + Number(categoryColumn);
  if (r > area.er || c > area.ec || area.ec - c >= 64) return;
  const series = Array.from({ length: area.ec - c + 1 }, (_, index) => {
    const col = c + index;
    return {
      title: '系列 ' + (index + 1),
      label: headers ? { r: area.r, c: col, er: area.r, ec: col } : undefined,
      values: { r, c: col, er: area.er, ec: col },
    };
  });
  return {
    title: title.trim() || chartTypes[type],
    type, series,
    categories: categoryColumn ? { r, c: area.c, er: area.er, ec: area.c } : undefined,
    anchor: { r: area.r, c: Math.min(area.ec + 2, MAX_COLUMNS - 1) },
  };
}

export function chartRangeFromFormula(formula: string, sheet: string): ChartRange | undefined {
  const split = formula.lastIndexOf('!');
  const qualifier = formula.slice(0, split);
  const name = split < 0 ? undefined : qualifier.replace(/^'|'$/g, '').replace(/''/g, "'");
  if (name?.includes('[')) return;
  const area = parseTableArea(formula.slice(split + 1));
  return area && checkedRange({ ...area, sheet: name === sheet ? undefined : name });
}

export function chartValues(
  range: ChartRange | undefined, workbook: Workbook, sheet: number, read: ReturnType<typeof makeEvaluator>, formatted: boolean, limit: number,
) {
  if (!range) return [];
  const index = range.sheet ? workbook.sheets.findIndex(owner => owner.name === range.sheet) : sheet;
  if (index < 0) return [];
  const values: (string | number | boolean)[] = [];
  for (let r = range.r; r <= range.er && values.length < limit; r++)
    for (let c = range.c; c <= range.ec && values.length < limit; c++)
      values.push(formatted ? read.formatted(index, r, c) : read(index, r, c));
  return values;
}

export function chartData(chart: ExcelChart, workbook: Workbook, sheet: number, read: ReturnType<typeof makeEvaluator>) {
  const limit = 200;
  const data = chart.series.map(series => {
    const [title] = chartValues(series.label, workbook, sheet, read, true, 1);
    const values = chartValues(series.values, workbook, sheet, read, false, limit);
    return { title: String(title || series.title), values: values.map(value =>
      typeof value === 'number' && Number.isFinite(value) ? value : null) };
  });
  const length = Math.max(...data.map(series => series.values.length));
  const labels = chartValues(chart.categories, workbook, sheet, read, true, length);
  const categories = Array.from({ length }, (_, index) => String(labels[index] ?? index + 1));
  const previewLimit = chart.series.some(series => rangeSize(series.values) > limit) ? limit : undefined;
  return { categories, series: data, previewLimit };
}
