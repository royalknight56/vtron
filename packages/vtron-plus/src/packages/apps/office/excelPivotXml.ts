import { MAX_ROWS } from './excelLimits';
import type JSZip from 'jszip';
import { address, parseAddress, type Workbook, type makeEvaluator } from './excelModel';
import { calculatePivot, pivotCells, pivotFieldNames, pivotItemKey, validatePivot, type PivotTable } from './excelPivot';
import { encodeCellText, xml } from './excelXmlText';
import { parseXlsxXml, resolveXlsxPart } from './excelXlsxSource';

const extensionNamespace = 'urn:vtron:spreadsheet:pivot:1';
const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const officeRel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageRel = 'http://schemas.openxmlformats.org/package/2006/relationships';
const header = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
const definitionName = /^VtronPivot_\d+$/;

const children = (root: Element, name: string) => Array.from(root.children).filter(el => el.localName === name);
const item = (root: Element, name: string) => children(root, name)[0];
const attr = (value: string) => encodeCellText(value).replace(/\n/g, '_x000a_').replace(/\t/g, '_x0009_');
const fieldNumber = (el: Element | undefined, name: string) => {
  const value = el?.getAttribute(name);
  return value == null ? undefined : Number(value);
};

function extensionData(doc: Document): Partial<PivotTable> | undefined {
  const content = doc.getElementsByTagNameNS(extensionNamespace, 'pivot')[0]?.textContent;
  if (!content) return;
  try {
    const data: unknown = JSON.parse(content);
    return data && typeof data === 'object' ? data : undefined;
  } catch {
    return;
  }
}

function pivotExtension(data: Partial<PivotTable>) {
  return `<ext uri="{649D1D67-7F25-44BD-AC57-76D2160D4125}"><pivot xmlns="${extensionNamespace}">${xml(JSON.stringify(data))}</pivot></ext>`;
}

const relation = (id: string, type: string, target: string) =>
  `<Relationship Id="${id}" Type="${officeRel}/${type}" Target="${target}"/>`;
const relationships = (links: string) => `${header}<Relationships xmlns="${packageRel}">${links}</Relationships>`;
const override = (part: string, type: string) =>
  `<Override PartName="/${part}" ContentType="${mime}${type}+xml"/>`;

function relationshipsPath(base: string) {
  const slash = base.lastIndexOf('/') + 1;
  return base.slice(0, slash) + '_rels/' + base.slice(slash) + '.rels';
}

async function linkedPart(zip: JSZip, base: string, type: string) {
  const source = await zip.file(relationshipsPath(base))?.async('string');
  if (!source) return;
  const rels = parseXlsxXml(source).documentElement;
  const matches = children(rels, 'Relationship').filter(el =>
    el.getAttribute('Type')?.endsWith('/' + type) && el.getAttribute('TargetMode') !== 'External');
  const target = matches.length === 1 ? matches[0].getAttribute('Target') : null;
  if (!target) return;
  const path = resolveXlsxPart(base, target);
  const part = await zip.file(path)?.async('string');
  if (part) return { path, root: parseXlsxXml(part).documentElement };
}

export async function readSheetPivot(zip: JSZip, doc: Document, sheetPath: string, generated: boolean) {
  const extra = extensionData(doc);
  const old = validatePivot(extra);
  if (old) return { pivot: old, native: false };
  if (!generated) return;
  const def = await linkedPart(zip, sheetPath, 'pivotTable');
  if (!def || !definitionName.test(def.root.getAttribute('name') || '')) return;
  const row = item(def.root, 'rowFields'), col = item(def.root, 'colFields'), data = item(def.root, 'dataFields');
  if (!row || row.children.length !== 1 || (col && col.children.length !== 1) || !data || data.children.length !== 1) return;
  const cache = await linkedPart(zip, def.path, 'pivotCacheDefinition');
  const source = cache && item(cache.root, 'cacheSource');
  const worksheet = source && item(source, 'worksheetSource');
  if (!worksheet) return;
  const [first, last = first] = (worksheet.getAttribute('ref') || '').split(':');
  const start = parseAddress(first), end = parseAddress(last);
  const measure = item(data, 'dataField');
  if (!start || !end || !measure) return;
  const pivot = validatePivot({ sourceSheet: worksheet.getAttribute('sheet'), source: { ...start, er: end.r, ec: end.c },
    rowField: fieldNumber(item(row, 'field'), 'x'), columnField: col && fieldNumber(item(col, 'field'), 'x'),
    valueField: fieldNumber(measure, 'fld'), aggregate: measure.getAttribute('subtotal') || 'sum',
    slicerField: extra?.slicerField, selected: extra?.selected });
  if (pivot) return { pivot, native: true };
}

function simpleFields(names: string[]) {
  const used = new Set<string>();
  for (const name of names) {
    const key = name.toLowerCase();
    if (!key.trim() || used.has(key)) return false;
    used.add(key);
  }
  return true;
}

interface CacheItem {
  kind: 'b' | 'n' | 's' | 'e' | 'm';
  value: string;
  label: string;
}
interface CacheField {
  name: string;
  axis?: 'axisRow' | 'axisCol' | 'axisPage';
  items: Map<string, { position: number; item: CacheItem }>;
  kinds: Set<CacheItem['kind']>;
  allInteger: boolean;
  longText: boolean;
  min: number;
  max: number;
}
function cacheItemXml({ kind, value }: CacheItem) {
  return kind === 'm' ? '<m/>' : `<${kind} v="${attr(value)}"/>`;
}
function cacheFieldXml(field: CacheField) {
  const { kinds, items } = field;
  const containsNumber = kinds.has('n'), containsBlank = kinds.has('m');
  const onlyNumeric = containsNumber && Array.from(kinds).every(kind => kind === 'n' || kind === 'm');
  const literalKinds = Array.from(kinds).filter(kind => kind !== 'm').length;
  const attrs = [
    ...(!kinds.has('s') ? ['containsString="0"'] : []),
    ...(onlyNumeric ? ['containsSemiMixedTypes="0"'] : []),
    ...(containsNumber ? ['containsNumber="1"', `minValue="${field.min}"`, `maxValue="${field.max}"`] : []),
    ...(containsNumber && field.allInteger ? ['containsInteger="1"'] : []),
    ...(literalKinds > 1 ? ['containsMixedTypes="1"'] : []),
    ...(containsBlank ? ['containsBlank="1"'] : []),
    ...(field.longText ? ['longText="1"'] : []),
    ...(items.size ? [`count="${items.size}"`] : []),
  ];
  const shared = items.size ? `>${Array.from(items.values()).map(({ item }) => cacheItemXml(item)).join('')}</sharedItems>` : '/>';
  return `<cacheField name="${attr(field.name)}" numFmtId="0"><sharedItems${attrs.length ? ' ' + attrs.join(' ') : ''}${shared}</cacheField>`;
}

interface PivotParts {
  cache: string;
  workbookRelationship: string;
  sheetRelationship: string;
  contentTypes: string;
  extension: string;
  cells: ReturnType<typeof pivotCells>;
}

export function writePivotParts(zip: JSZip, workbook: Workbook, sheetIndex: number, read: ReturnType<typeof makeEvaluator>,
    onWarning?: (message: string) => void): PivotParts | undefined {
  const output = workbook.sheets[sheetIndex];
  const pivot = output.pivot;
  if (!pivot) return;
  const view = calculatePivot(workbook, pivot, read);
  const nativeFallback = (reason: string) => {
    onWarning?.(`工作表「${output.name}」的${reason}，透视表已保存为普通汇总区域。`);
    return { cache: '', workbookRelationship: '', sheetRelationship: '', contentTypes: '',
      extension: pivotExtension(pivot), cells: pivotCells(view) };
  };
  const index = workbook.sheets.findIndex(sheet => sheet.name.toLowerCase() === pivot.sourceSheet.toLowerCase());
  if (index < 0 || !view.axisKeys || view.error) return nativeFallback('数据无法生成原生透视表');
  const { source, rowField, columnField, valueField, aggregate, slicerField } = pivot;
  const names = pivotFieldNames(read, index, source);
  const actualNames = names.map((_, col) => read.formatted(index, source.r, source.c + col));
  if (!simpleFields(actualNames)) return nativeFallback('数据源字段标题为空或重复');
  if (!view.hasTotals) return nativeFallback('筛选结果为空');
  const selected = pivot.selected ? new Set(pivot.selected) : undefined;
  const pageField = slicerField !== undefined && slicerField !== rowField && slicerField !== columnField ? slicerField : undefined;
  const fields: CacheField[] = names.map((name, col) => ({
    name, axis: col === rowField ? 'axisRow' : col === columnField ? 'axisCol' : col === pageField ? 'axisPage' : undefined,
    items: new Map(), kinds: new Set(), allInteger: true, longText: false, min: Infinity, max: -Infinity,
  }));
  const records: string[] = [];
  for (let r = source.r + 1; r <= source.er; r++) {
    const cells: string[] = [];
    for (const [offset, field] of fields.entries()) {
      const c = source.c + offset, value = read(index, r, c), error = read.isError(index, r, c);
      const kind: CacheItem['kind'] = error ? 'e' : typeof value === 'number' ? 'n' : typeof value === 'boolean' ? 'b' : value === '' ? 'm' : 's';
      const data = error && /^#(?:CYCLE!|SPILL!|CALC!)$/.test(String(value)) ? '#REF!' : typeof value === 'boolean' ? String(+value) : String(value);
      const cached = { kind, value: data, label: field.axis ? read.formatted(index, r, c) || '（空白）' : '' };
      field.kinds.add(kind);
      if (kind === 'n' && typeof value === 'number') {
        field.allInteger &&= Number.isInteger(value);
        field.min = Math.min(field.min, value);
        field.max = Math.max(field.max, value);
      }
      if (kind === 's' && data.length > 255) field.longText = true;
      if (field.axis || kind === 's') {
        const key = pivotItemKey(value, error);
        let shared = field.items.get(key);
        if (!shared) {
          shared = { position: field.items.size, item: cached };
          field.items.set(key, shared);
        }
        cells.push(`<x v="${shared.position}"/>`);
      } else cells.push(cacheItemXml(cached));
    }
    records.push(`<r>${cells.join('')}</r>`);
  }

  const selectedPageItems = pageField === undefined || !selected ? [] :
    Array.from(fields[pageField].items).filter(([key]) => selected.has(key)).map(([, shared]) => shared.item.label);
  const dataName = view.slicer?.label || (pageField !== undefined ? names[pageField] : '');
  const pivotStart = pageField === undefined ? 0 : 2;
  const leadingRows: Array<Array<string | number>> = pageField === undefined ? [] :
    [[dataName, selected ? (selectedPageItems.length === 1 ? selectedPageItems[0] : '（多个项目）') : '（全部）'], []];
  const measurePrefix = { sum: '求和', count: '计数', average: '平均值' }[aggregate];
  let measure = measurePrefix + ' · ' + names[valueField];
  while (names.some(name => name.toLowerCase() === measure.toLowerCase())) measure += '_';
  if (columnField !== undefined) leadingRows.push([measure, names[columnField]]);
  const headings = columnField === undefined ? [view.headings[0], measure] : view.headings;
  const visible = { ...view, headings };
  const cellRows = leadingRows.length + 1 + view.rows.length;
  if (cellRows > MAX_ROWS) return nativeFallback('汇总区域超出可用范围');
  const last = address(cellRows - 1, headings.length - 1);
  const firstDataRow = columnField !== undefined ? 2 : 1;
  const location = `<location ref="A${pivotStart + 1}:${last}" firstHeaderRow="1" firstDataRow="${firstDataRow}" firstDataCol="1"${pageField === undefined ? '' : ' rowPageCount="1" colPageCount="1"'}/>`;
  const fieldItems = (field: CacheField, index: number) => {
    const attrs = `${field.axis ? ` axis="${field.axis}"` : ''}${index === valueField ? ' dataField="1"' : ''}${field.axis === 'axisPage' ? ' multipleItemSelectionAllowed="1"' : ''} showAll="0"`;
    if (!field.axis) return `<pivotField${attrs}/>`;
    const entries = Array.from(field.items).map(([key, shared]) =>
      `<item${slicerField === index && selected && !selected.has(key) ? ' h="1"' : ''} x="${shared.position}"/>`);
    entries.push('<item t="default"/>');
    return `<pivotField${attrs}><items count="${entries.length}">${entries.join('')}</items></pivotField>`;
  };
  const axisItems = (axis: 'row' | 'col', field: CacheField, keys: string[]) => {
    const entries = keys.map(key => {
      const position = field.items.get(key)?.position;
      return `<i><x${position ? ` v="${position}"` : ''}/></i>`;
    });
    entries.push('<i t="grand"><x/></i>');
    return `<${axis}Items count="${entries.length}">${entries.join('')}</${axis}Items>`;
  };
  const rowParts = `<rowFields count="1"><field x="${rowField}"/></rowFields>${axisItems('row', fields[rowField], view.axisKeys.rows)}`;
  const colParts = columnField === undefined ? '<colItems count="1"><i/></colItems>' :
    `<colFields count="1"><field x="${columnField}"/></colFields>${axisItems('col', fields[columnField], view.axisKeys.columns)}`;
  const pageParts = pageField === undefined ? '' : `<pageFields count="1"><pageField fld="${pageField}" hier="-1"/></pageFields>`;
  const id = sheetIndex + 1;
  const pivotPath = `xl/pivotTables/pivotTable${id}.xml`, cachePath = `xl/pivotCache/pivotCacheDefinition${id}.xml`,
    recordsPath = `xl/pivotCache/pivotCacheRecords${id}.xml`;
  const root = `<pivotTableDefinition xmlns="${main}" name="VtronPivot_${id}" cacheId="${id}" dataCaption="值" rowHeaderCaption="${attr(names[rowField])}"${columnField === undefined ? '' : ` colHeaderCaption="${attr(names[columnField])}"`} updatedVersion="6" minRefreshableVersion="3" createdVersion="6" useAutoFormatting="1" itemPrintTitles="1" indent="0" outline="1" outlineData="1">`;
  const pivFields = `<pivotFields count="${fields.length}">${fields.map(fieldItems).join('')}</pivotFields>`;
  const dataFields = `<dataFields count="1"><dataField name="${attr(measure)}" fld="${valueField}" subtotal="${aggregate}" baseField="0" baseItem="0"/></dataFields>`;
  const style = '<pivotTableStyleInfo name="PivotStyleLight16" showRowHeaders="1" showColHeaders="1" showRowStripes="0" showColStripes="0" showLastColumn="1"/>';
  zip.file(pivotPath, `${header}${root}${location}${pivFields}${rowParts}${colParts}${pageParts}${dataFields}${style}</pivotTableDefinition>`);
  zip.file(relationshipsPath(pivotPath), relationships(relation('rId1', 'pivotCacheDefinition', `../pivotCache/pivotCacheDefinition${id}.xml`)));
  const sourceRef = address(source.r, source.c) + ':' + address(source.er, source.ec);
  const cacheSource = `<cacheSource type="worksheet"><worksheetSource ref="${sourceRef}" sheet="${attr(workbook.sheets[index].name)}"/></cacheSource>`;
  const cacheFields = `<cacheFields count="${fields.length}">${fields.map(cacheFieldXml).join('')}</cacheFields>`;
  zip.file(cachePath, `${header}<pivotCacheDefinition xmlns="${main}" xmlns:r="${officeRel}" r:id="rId1" createdVersion="6" refreshedVersion="6" minRefreshableVersion="3" recordCount="${records.length}">${cacheSource}${cacheFields}</pivotCacheDefinition>`);
  zip.file(relationshipsPath(cachePath), relationships(relation('rId1', 'pivotCacheRecords', `pivotCacheRecords${id}.xml`)));
  zip.file(recordsPath, `${header}<pivotCacheRecords xmlns="${main}" count="${records.length}">${records.join('')}</pivotCacheRecords>`);
  return {
    cache: `<pivotCache cacheId="${id}" r:id="rIdPivotCache${id}"/>`,
    workbookRelationship: relation(`rIdPivotCache${id}`, 'pivotCacheDefinition', `pivotCache/pivotCacheDefinition${id}.xml`),
    sheetRelationship: relation(`rIdPivotTable${id}`, 'pivotTable', `../pivotTables/pivotTable${id}.xml`),
    contentTypes: override(pivotPath, 'pivotTable') + override(cachePath, 'pivotCacheDefinition') + override(recordsPath, 'pivotCacheRecords'),
    extension: slicerField === undefined ? '' : pivotExtension({ slicerField, selected: pivot.selected }),
    cells: pivotCells(visible, leadingRows),
  };
}
