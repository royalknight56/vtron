import { MAX_COLUMNS, MAX_ROWS } from './excelLimits';
import { numericInput } from './excelCriteria';
import type { Merge } from './excelModel';

export interface CellValidation extends Merge {
  kind: 'list' | 'whole' | 'decimal';
  source: string;
  max?: string;
  allowBlank?: boolean;
  showDropdown?: boolean;
  warningOnly?: boolean;
}

export const comparisonLabels = {
  greaterThan: '大于', greaterThanOrEqual: '大于或等于', lessThan: '小于',
  lessThanOrEqual: '小于或等于', equal: '等于', notEqual: '不等于', between: '介于',
} as const;
export type CellComparison = keyof typeof comparisonLabels;
export interface ConditionalRule extends Merge {
  comparison: CellComparison;
  value: number;
  max?: number;
  fill: string;
}

export function includesCell(area: Merge, row: number, col: number) {
  return area.r <= row && area.er >= row && area.c <= col && area.ec >= col;
}
export function isCellArea(area: Merge) {
  return area && [area.r, area.c, area.er, area.ec].every(Number.isInteger) &&
    area.r >= 0 && area.c >= 0 && area.r <= area.er && area.c <= area.ec && area.er < MAX_ROWS && area.ec < MAX_COLUMNS;
}
export function compareNumber(value: number, comparison: CellComparison, limit: number, max = limit) {
  switch (comparison) {
    case 'greaterThan': return value > limit;
    case 'greaterThanOrEqual': return value >= limit;
    case 'lessThan': return value < limit;
    case 'lessThanOrEqual': return value <= limit;
    case 'equal': return value === limit;
    case 'notEqual': return value !== limit;
    case 'between': return value >= limit && value <= max;
  }
}

export function literalOptions(source: string) {
  return source.startsWith('"') && source.endsWith('"')
    ? source.slice(1, -1).replace(/""/g, '"').split(',') : undefined;
}

export function validatedRules(validations?: CellValidation[], conditionalRules?: ConditionalRule[]) {
  return {
    ...(Array.isArray(validations) && validations.length ? {
      validations: validations.filter(rule => isCellArea(rule) && ['list', 'whole', 'decimal'].includes(rule.kind) &&
        typeof rule.source === 'string' && (rule.kind === 'list' ||
          (numericInput.test(rule.source) && typeof rule.max === 'string' && numericInput.test(rule.max)))),
    } : {}),
    ...(Array.isArray(conditionalRules) && conditionalRules.length ? {
      conditionalRules: conditionalRules.filter(rule => isCellArea(rule) &&
        Object.prototype.hasOwnProperty.call(comparisonLabels, rule.comparison) &&
        Number.isFinite(rule.value) && (rule.comparison !== 'between' || Number.isFinite(rule.max)) &&
        /^#[\da-f]{6}$/i.test(rule.fill)),
    } : {}),
  };
}
