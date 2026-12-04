import { isFilterOperator, type AutoFilter, type FilterRule } from './excelFilter';
import { address, colName } from './excelModel';
import { decodeCellText, encodeCellText } from './excelXmlText';

const children = (el: Element, name: string) => Array.from(el.children).filter(child => child.localName === name);
const first = (el: Element, name: string) => children(el, name)[0];

export function readFilterColumns(auto: Element, startColumn: number): AutoFilter['columns'] {
  const columns: AutoFilter['columns'] = {};
  for (const field of children(auto, 'filterColumn')) {
    const id = field.getAttribute('colId'), index = Number(id);
    if (id == null || !Number.isInteger(index) || index < 0) continue;
    const col = startColumn + index;
    const custom = first(field, 'customFilters');
    if (custom) {
      const rules: FilterRule[] = [];
      for (const item of children(custom, 'customFilter')) {
        const operator = item.getAttribute('operator') || 'equal';
        if (isFilterOperator(operator) && item.hasAttribute('val'))
          rules.push({ operator, value: decodeCellText(item.getAttribute('val')!) });
      }
      columns[col] = { and: ['true', '1'].includes(custom.getAttribute('and') || ''), rules };
      continue;
    }
    const filters = first(field, 'filters');
    if (!filters || children(filters, 'dateGroupItem').length) continue;
    const values = children(filters, 'filter').map(el => decodeCellText(el.getAttribute('val') || ''));
    if (['1', 'true'].includes(filters.getAttribute('blank') || '')) values.push('');
    columns[col] = values;
  }
  return columns;
}

export function filterRef(filter: AutoFilter, absolute = false) {
  const cell = (r: number, c: number) => absolute ? '$' + colName(c) + '$' + (r + 1) : address(r, c);
  return cell(filter.r, filter.c) + ':' + cell(filter.er, filter.ec);
}
export function filterXml(filter?: AutoFilter) {
  if (!filter) return '';
  const attribute = (value: string) => encodeCellText(value).replace(/\n/g, '_x000a_').replace(/\t/g, '_x0009_');
  const columns = Object.entries(filter.columns).map(([col, condition]) => {
    let content: string;
    if (Array.isArray(condition)) {
      const items = condition.filter(v => v !== '').map(v => `<filter val="${attribute(v)}"/>`).join('');
      content = `<filters${condition.includes('') ? ' blank="1"' : ''}>${items}</filters>`;
    } else {
      const rules = condition.rules.map(rule => `<customFilter operator="${rule.operator}" val="${attribute(rule.value)}"/>`).join('');
      content = `<customFilters${condition.and && condition.rules.length === 2 ? ' and="1"' : ''}>${rules}</customFilters>`;
    }
    return `<filterColumn colId="${+col - filter.c}">${content}</filterColumn>`;
  });
  return `<autoFilter ref="${filterRef(filter)}">${columns.join('')}</autoFilter>`;
}
