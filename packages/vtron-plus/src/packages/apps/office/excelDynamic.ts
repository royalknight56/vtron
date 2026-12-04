import { wildcardMatch } from './excelCriteria';

export type Scalar = string | number | boolean;
export class FormulaError extends Error {}
export type CellValue = Scalar | undefined;
type ArrayValue = CellValue | FormulaError;
export interface FormulaArray {
  width: number;
  values: ArrayValue[];
}

export function isArrayValue(value: unknown): value is FormulaArray {
  return typeof value === 'object' && value !== null && 'width' in value;
}
export function unwrapValue(value: ArrayValue): CellValue {
  if (value instanceof FormulaError) throw value;
  return value;
}

const functions: Record<string, string> = {
  FILTER: '_xlfn._xlws.FILTER',
  SORT: '_xlfn._xlws.SORT',
  UNIQUE: '_xlfn.UNIQUE',
  XLOOKUP: '_xlfn.XLOOKUP',
  LET: '_xlfn.LET',
  ANCHORARRAY: '_xlfn.ANCHORARRAY',
  SINGLE: '_xlfn.SINGLE',
};
const formulaSyntax = /"(?:[^"]|"")*"|((?:(?:'(?:[^']|'')+'|[\w.\u0080-\uffff]+)!)?\$?[a-z]{1,3}\$?[1-9]\d*)\s*#|'(?:[^']|'')+'|\[[^\]]*\]|(?<![\w.])([a-z_][\w.]*)\s*(?=\()/gi;

export function formulaFunctionName(name: string) {
  return name.toUpperCase().replace(/^_XLFN\.(?:_XLWS\.)?/, '');
}

export function isDynamicFormula(value: string) {
  for (const [, spill, name] of value.matchAll(formulaSyntax)) {
    if (spill || (name && Object.prototype.hasOwnProperty.call(functions, formulaFunctionName(name)))) return true;
  }
  return false;
}

export function prefixFutureFunctions(value: string) {
  return value.replace(/^=/, '').replace(formulaSyntax, (match, spill: string | undefined, name: string | undefined) => {
    if (spill) return '_xlfn.ANCHORARRAY(' + spill + ')';
    if (!name) return match;
    const prefix = Object.getOwnPropertyDescriptor(functions, formulaFunctionName(name))?.value as string | undefined;
    return prefix ? prefix + match.slice(name.length) : match;
  });
}

export function mapArray(value: FormulaArray, map: (item: CellValue) => CellValue): FormulaArray {
  return {
    width: value.width,
    values: value.values.map(item => formulaResult(() => map(unwrapValue(item)))),
  };
}
function formulaResult(evaluate: () => CellValue): ArrayValue {
  try {
    return evaluate();
  } catch (error) {
    if (error instanceof FormulaError) return error;
    throw error;
  }
}

export function combineArrays(
  left: FormulaArray,
  right: FormulaArray,
  combine: (a: CellValue, b: CellValue) => CellValue,
  consume: (amount: number) => void,
): FormulaArray {
  const leftHeight = left.values.length / left.width;
  const rightHeight = right.values.length / right.width;
  const width = Math.max(left.width, right.width), height = Math.max(leftHeight, rightHeight);
  consume(width * height);
  const item = (value: FormulaArray, valueHeight: number, r: number, c: number) => {
    const y = valueHeight === 1 ? 0 : r, x = value.width === 1 ? 0 : c;
    if (y >= valueHeight || x >= value.width) throw new FormulaError('#N/A');
    return unwrapValue(value.values[y * value.width + x]);
  };
  const values: ArrayValue[] = [];
  for (let r = 0; r < height; r++)
    for (let c = 0; c < width; c++)
      values.push(formulaResult(() => combine(item(left, leftHeight, r, c), item(right, rightHeight, r, c))));
  return { width, values };
}

// Excel compares text without case, orders numbers before text, and puts empty cells last.
function compare(a: ArrayValue, b: ArrayValue): number {
  if (a === b) return 0;
  if (a === undefined) return 1;
  if (b === undefined) return -1;
  if (a instanceof FormulaError && b instanceof FormulaError) return a.message.localeCompare(b.message);
  if (a instanceof FormulaError) return 1;
  if (b instanceof FormulaError) return -1;
  const rank = (value: Scalar) => typeof value === 'number' ? 0 : typeof value === 'string' ? 1 : 2;
  if (typeof a !== typeof b) return rank(a) - rank(b);
  if (typeof a === 'string' && typeof b === 'string')
    return a.toLowerCase().localeCompare(b.toLowerCase());
  return a < b ? -1 : 1;
}

function axisItems(array: FormulaArray, byColumn: boolean) {
  const { width, values } = array;
  const height = values.length / width;
  return {
    length: byColumn ? width : height,
    size: byColumn ? height : width,
    item: (i: number, k: number) => byColumn ? values[k * width + i] : values[i * width + k],
    select(indexes: number[]) {
      return byColumn
        ? { width: indexes.length, values: Array.from({ length: height }, (_, r) => indexes.map(c => values[r * width + c])).flat() }
        : { width, values: indexes.flatMap(r => values.slice(r * width, (r + 1) * width)) };
    },
  };
}

export function filterArray(source: FormulaArray, include: FormulaArray): FormulaArray | undefined {
  const byRow = include.width === 1 && include.values.length === source.values.length / source.width;
  const byColumn = include.width === source.width && include.values.length === include.width;
  if (!byRow && !byColumn) throw new FormulaError('#VALUE!');
  const indexes: number[] = [];
  for (const [index, item] of include.values.entries()) {
    const value = unwrapValue(item);
    if (typeof value === 'string') throw new FormulaError('#VALUE!');
    if (value) indexes.push(index);
  }
  return indexes.length ? axisItems(source, !byRow).select(indexes) : undefined;
}

export function uniqueArray(source: FormulaArray, byColumn: boolean, exactlyOnce: boolean): FormulaArray {
  const axis = axisItems(source, byColumn);
  const entries = new Map<string, { index: number; count: number }>();
  for (let index = 0; index < axis.length; index++) {
    const key = JSON.stringify(Array.from({ length: axis.size }, (_, i) => {
      const item = axis.item(index, i);
      if (item instanceof FormulaError) return [item.message];
      return typeof item === 'string' ? item.toLowerCase() : item ?? 0;
    }));
    const current = entries.get(key);
    if (current) current.count++;
    else entries.set(key, { index, count: 1 });
  }
  const indexes = [...entries.values()].filter(({ count }) => !exactlyOnce || count === 1).map(({ index }) => index);
  if (!indexes.length) throw new FormulaError('#CALC!');
  return axis.select(indexes);
}

export function sortArray(source: FormulaArray, index: number, order: number, byColumn: boolean): FormulaArray {
  const axis = axisItems(source, byColumn);
  if (!Number.isInteger(index) || index < 1 || index > axis.size || (order !== 1 && order !== -1))
    throw new FormulaError('#VALUE!');
  const indexes = Array.from({ length: axis.length }, (_, i) => i).sort((a, b) => {
    const first = axis.item(a, index - 1), second = axis.item(b, index - 1);
    if (first === undefined || second === undefined) return compare(first, second);
    return order * compare(first, second);
  });
  return axis.select(indexes);
}

export function lookupArray(
  needle: CellValue,
  search: FormulaArray,
  output: FormulaArray,
  matchMode: number,
  searchMode: number,
): FormulaArray | undefined {
  const vertical = search.width === 1;
  const length = search.values.length;
  const expected = vertical ? output.values.length / output.width : output.width;
  if ((!vertical && length !== search.width) || expected !== length ||
      ![-1, 0, 1, 2].includes(matchMode) || ![-2, -1, 1, 2].includes(searchMode) ||
      (matchMode === 2 && Math.abs(searchMode) === 2)) throw new FormulaError('#VALUE!');
  const wildcard = matchMode === 2 && typeof needle === 'string' ? needle.toLowerCase().match(/~[?*~]|[\s\S]/g) ?? [] : null;
  let found = -1;
  if (Math.abs(searchMode) === 2) {
    let low = 0, high = length - 1;
    while (low <= high) {
      const mid = (low + high) >>> 1, item = unwrapValue(search.values[mid]);
      const comparison = compare(item, needle);
      if (comparison === 0) { found = mid; break; }
      if (comparison * searchMode < 0) low = mid + 1;
      else high = mid - 1;
    }
    if (found < 0 && matchMode) {
      const candidate = matchMode * searchMode > 0 ? low : high;
      if (candidate >= 0 && candidate < length && typeof search.values[candidate] === typeof needle) found = candidate;
    }
  } else {
    for (let i = 0; i < length; i++) {
      const index = searchMode < 0 ? length - 1 - i : i;
      const item = unwrapValue(search.values[index]);
      if (typeof item !== typeof needle) continue;
      const difference = compare(item, needle);
      const match = wildcard ? typeof item === 'string' && wildcardMatch(wildcard, item.toLowerCase()) : difference === 0;
      if (match) { found = index; break; }
      if ((matchMode === -1 || matchMode === 1) && difference * matchMode > 0 &&
          (found < 0 || compare(item, search.values[found]) * matchMode < 0)) found = index;
    }
  }
  if (found < 0) return;
  return axisItems(output, !vertical).select([found]);
}
