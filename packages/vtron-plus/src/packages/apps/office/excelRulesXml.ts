import { address, parseAddress, type Merge, type Sheet } from './excelModel';
import { comparisonLabels, type CellComparison } from './excelRules';
import { numericInput } from './excelCriteria';

const all = (root: Element, name: string) => Array.from(root.getElementsByTagNameNS('*', name));
const child = (root: Element, name: string) => Array.from(root.children).find(el => el.localName === name);
const flag = (root: Element, name: string) => ['1', 'true'].includes(root.getAttribute(name) || '');
const rangeRef = ({ r, c, er, ec }: Merge) => address(r, c) + (r === er && c === ec ? '' : ':' + address(er, ec));
function ranges(ref: string) {
  return ref.trim().split(/\s+/).flatMap(part => {
    const [left, right] = part.split(':');
    const start = parseAddress(left), end = parseAddress(right ?? left);
    return start && end && end.r >= start.r && end.c >= start.c ? [{ ...start, er: end.r, ec: end.c }] : [];
  });
}
function escapeXml(text: string) {
  return text.replace(/[&<>]/g, ch => ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : '&gt;');
}

export function readSheetRules(sheet: Sheet, root: Element, styles?: Element) {
  const validations = child(root, 'dataValidations');
  if (validations) for (const item of all(validations, 'dataValidation')) {
    const kind = item.getAttribute('type'), operator = item.getAttribute('operator') || 'between';
    const source = child(item, 'formula1')?.textContent;
    const max = child(item, 'formula2')?.textContent;
    if (source == null || (kind !== 'list' && !((kind === 'whole' || kind === 'decimal') && operator === 'between' &&
      numericInput.test(source) && max && numericInput.test(max)))) continue;
    for (const area of ranges(item.getAttribute('sqref') || ''))
      (sheet.validations ??= []).push({ ...area, kind, source, max: kind === 'list' ? undefined : max!,
        allowBlank: flag(item, 'allowBlank'), showDropdown: !flag(item, 'showDropDown'),
        warningOnly: item.getAttribute('errorStyle') === 'warning' || item.getAttribute('errorStyle') === 'information' });
  }
  const dxfs = styles && child(styles, 'dxfs')?.children;
  if (!dxfs) return;
  const rules = Array.from(root.children).filter(el => el.localName === 'conditionalFormatting')
    .flatMap(group => all(group, 'cfRule').map(rule => ({ group, rule })))
    .sort((a, b) => Number(a.rule.getAttribute('priority')) - Number(b.rule.getAttribute('priority')));
  for (const { group, rule } of rules) {
    const comparison = rule.getAttribute('operator') as CellComparison;
    if (rule.getAttribute('type') !== 'cellIs' || !Object.prototype.hasOwnProperty.call(comparisonLabels, comparison)) continue;
    const dxfId = rule.getAttribute('dxfId');
    const dxf = dxfId != null ? dxfs[Number(dxfId)] : undefined;
    if (!dxf) continue;
    const pattern = all(dxf, 'patternFill')[0];
    const fill = pattern && (child(pattern, 'bgColor')?.getAttribute('rgb') || child(pattern, 'fgColor')?.getAttribute('rgb'));
    const [first, second] = all(rule, 'formula').map(el => el.textContent || '');
    if (!fill || !/^[0-9a-f]{8}$/i.test(fill) || !numericInput.test(first || '') ||
        (comparison === 'between' && !numericInput.test(second || ''))) continue;
    for (const area of ranges(group.getAttribute('sqref') || ''))
      (sheet.conditionalRules ??= []).push({ ...area, comparison, value: Number(first),
        max: comparison === 'between' ? Number(second) : undefined, fill: '#' + fill.slice(2) });
  }
}

export function writeSheetRules(sheet: Sheet, styles: string[]) {
  const rules = sheet.conditionalRules || [];
  const conditional = rules.map((rule, i) => {
    const dxf = `<dxf><fill><patternFill><bgColor rgb="FF${rule.fill.slice(1).toUpperCase()}"/></patternFill></fill></dxf>`;
    let id = styles.indexOf(dxf);
    if (id < 0) id = styles.push(dxf) - 1;
    return `<conditionalFormatting sqref="${rangeRef(rule)}"><cfRule type="cellIs" dxfId="${id}" priority="${i + 1}" operator="${rule.comparison}"><formula>${rule.value}</formula>${rule.comparison === 'between' ? `<formula>${rule.max}</formula>` : ''}</cfRule></conditionalFormatting>`;
  }).join('');
  const list = sheet.validations || [];
  const validations = list.length ? `<dataValidations count="${list.length}">` + list.map(rule => {
    const dropdown = rule.kind === 'list' && rule.showDropdown === false ? ' showDropDown="1"' : '';
    const bounds = rule.kind === 'list' ? '' : ' operator="between"';
    const error = rule.warningOnly ? ' errorStyle="warning"' : '';
    return `<dataValidation type="${rule.kind}" sqref="${rangeRef(rule)}"${bounds}${dropdown}${error} allowBlank="${rule.allowBlank === false ? '0' : '1'}" showErrorMessage="1"><formula1>${escapeXml(rule.source)}</formula1>${rule.max != null ? `<formula2>${escapeXml(rule.max)}</formula2>` : ''}</dataValidation>`;
  }).join('') + '</dataValidations>' : '';
  return { conditional, validations };
}
