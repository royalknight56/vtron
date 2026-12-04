import { MAX_COLUMNS, MAX_ROWS } from './excelLimits';
import { canEvaluateFilter, tableFilter } from './excelFilter';
import JSZip from 'jszip';
import { dynamicMetadataIndexes, arrayMetadataPath } from './excelArrayXml';
import { isDynamicFormula } from './excelDynamic';
import { decodeCellText } from './excelXmlText';
import { address, canRefreshFormulaCache, cellKey, isFormulaCell, makeEvaluator, numericInput, parseAddress, type CellData, type Sheet, type Workbook } from './excelModel';

const workbookPath = 'xl/workbook.xml';
const workbookRelations = 'xl/_rels/workbook.xml.rels';
const typesPath = '[Content_Types].xml';
const stylesPath = 'xl/styles.xml';
const mainNamespace = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relationshipNamespace = 'http://schemas.openxmlformats.org/package/2006/relationships';
const stylesRelationship = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles';
const styleFields = ['b', 'i', 'u', 'a', 'bg', 'fc', 'ff', 'fs', 'wrap', 'border', 'fmt', 'decimals', 'grouping', 'xlsxFormat'] as const;
const unsupported = '这份工作簿含有需要保留的 Excel 对象，暂时无法保存此次';

export function parseXlsxXml(text: string) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('工作簿 XML 损坏');
  return doc;
}
export function resolveXlsxPart(base: string, target: string) {
  const parts: string[] = [];
  for (const part of (target.startsWith('/') ? target : base.slice(0, base.lastIndexOf('/') + 1) + target).split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
}

export function requireWorkbookCell(reference: string, sheetName: string) {
  const cell = parseAddress(reference);
  if (!cell) {
    if (/^\$?[A-Z]{1,3}\$?[1-9]\d*$/i.test(reference))
      throw new Error(`工作表「${sheetName}」的 ${reference} 超出当前支持的 ${MAX_ROWS.toLocaleString('en-US')} 行、${MAX_COLUMNS.toLocaleString('en-US')} 列范围，文件未打开。`);
    throw new Error(`工作表「${sheetName}」包含无法识别的单元格地址。`);
  }
  return cell;
}

export interface XlsxSource {
  readonly preserveStructure: boolean;
  readonly generated: boolean;
  readonly raw: ArrayBuffer | string;
  readonly sheetPaths: readonly string[];
  readonly baseline: Workbook;
}
const sources = new WeakMap<Workbook, XlsxSource>();

export function getXlsxSource(workbook: Workbook) {
  return sources.get(workbook);
}

const elements = (root: Element, name: string) => Array.from(root.children).filter(el => el.localName === name);
const child = (root: Element, name: string) => elements(root, name)[0];
const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
const trueFlag = (element: Element, key: string) => ['1', 'true'].includes(element.getAttribute(key) || '');

const attrsKnown = (el: Element, known: string[]) => Array.from(el.attributes).every(attr => known.includes(attr.localName));
const onlyChildren = (el: Element, names: string[]) => Array.from(el.children).every(item => names.includes(item.localName));

function safeDataValidations(node: Element, sheet: Sheet) {
  const items = elements(node, 'dataValidation');
  const areaCount = items.reduce((n, item) => n + (item.getAttribute('sqref') || '').trim().split(/\s+/).length, 0);
  if (areaCount !== (sheet.validations?.length || 0)) return false;
  return attrsKnown(node, ['count']) && onlyChildren(node, ['dataValidation']) && items.every(item =>
    attrsKnown(item, ['type', 'sqref', 'operator', 'allowBlank', 'showDropDown', 'showInputMessage', 'showErrorMessage', 'errorStyle']) &&
    onlyChildren(item, ['formula1', 'formula2']) && trueFlag(item, 'showErrorMessage') &&
    [null, 'stop', 'warning'].includes(item.getAttribute('errorStyle')));
}

function safeConditionalFormats(root: Element, sheet: Sheet, styles?: Element) {
  const groups = elements(root, 'conditionalFormatting');
  const dxfs = styles && child(styles, 'dxfs');
  let count = 0;
  return groups.every(group => {
    count += (group.getAttribute('sqref') || '').trim().split(/\s+/).length * elements(group, 'cfRule').length;
    return attrsKnown(group, ['sqref']) && onlyChildren(group, ['cfRule']) && elements(group, 'cfRule').every(rule => {
      if (!attrsKnown(rule, ['type', 'dxfId', 'priority', 'operator']) || !onlyChildren(rule, ['formula'])) return false;
      const dxf = dxfs?.children[Number(rule.getAttribute('dxfId'))];
      const fill = dxf && child(dxf, 'fill');
      const pattern = fill && child(fill, 'patternFill');
      return rule.getAttribute('type') === 'cellIs' && !!pattern && pattern.children.length === 1 &&
        onlyChildren(pattern, ['bgColor', 'fgColor']) && onlyChildren(fill, ['patternFill']) && onlyChildren(dxf, ['fill']);
    });
  }) && count === (sheet.conditionalRules?.length || 0);
}

function safeAutoFilter(auto: Element, sheet: Sheet) {
  const columns = elements(auto, 'filterColumn');
  return !!sheet.autoFilter && (!columns.length || canEvaluateFilter(sheet.autoFilter)) && attrsKnown(auto, ['ref']) && onlyChildren(auto, ['filterColumn']) &&
    columns.length === Object.keys(sheet.autoFilter.columns).length &&
    columns.every(col => attrsKnown(col, ['colId']) && Array.from(col.children).every(filter => {
      if (filter.localName === 'customFilters') return attrsKnown(filter, ['and']) && onlyChildren(filter, ['customFilter']);
      return filter.localName === 'filters' && attrsKnown(filter, ['blank']) && onlyChildren(filter, ['filter']);
    }));
}

function safeArrays(sheet: Element, indexes: ReadonlySet<number>) {
  return Array.from(sheet.getElementsByTagNameNS('*', 'f')).every(el => {
    const type = el.getAttribute('t');
    if (type === 'dataTable') return false;
    if (type !== 'array') return true;
    return indexes.has(Number(el.parentElement?.getAttribute('cm'))) && isDynamicFormula(el.textContent || '');
  }) && Array.from(sheet.getElementsByTagNameNS('*', 'c')).every(el =>
    !el.hasAttribute('vm') && (!el.hasAttribute('cm') || indexes.has(Number(el.getAttribute('cm')))));
}

export function registerXlsxSource(book: Workbook, raw: ArrayBuffer | string, zip: JSZip, workbook: Element, sheets: Element[],
    sheetPaths: string[], styles?: Element, metadata?: Element, nativePivots = 0) {
  const marker = child(workbook, 'fileVersion')?.getAttribute('appName') === 'Vtron';
  const indexes = metadata ? dynamicMetadataIndexes(metadata) : new Set<number>();
  const knownMetadata = !!indexes.size && !!metadata && !child(metadata, 'valueMetadata') &&
    elements(metadata, 'futureMetadata').every(el => el.getAttribute('name') === 'XLDAPR');
  const supportedPaths = new Set([typesPath, '_rels/.rels', workbookPath, workbookRelations, stylesPath, 'xl/sharedStrings.xml', 'xl/calcChain.xml']);
  if (marker && knownMetadata) supportedPaths.add(arrayMetadataPath);
  for (const path of sheetPaths) {
    supportedPaths.add(path);
    supportedPaths.add(path.slice(0, path.lastIndexOf('/') + 1) + '_rels/' + path.split('/').pop()! + '.rels');
  }
  const tableFile = /^xl\/tables\/table\d+\.xml$/;
  const chartFile = /^xl\/charts\/chart\d+\.xml$/;
  const drawingFile = /^xl\/drawings\/(?:drawing\d+\.xml|_rels\/drawing\d+\.xml\.rels)$/;
  const paths = Object.values(zip.files).filter(file => !file.dir).map(file => file.name);
  const knownParts = (pattern: RegExp, modelCount: number) => marker && modelCount > 0 && paths.filter(path => pattern.test(path)).length === modelCount;
  const knownTables = knownParts(tableFile, book.sheets.reduce((sum, sheet) => sum + (sheet.tables?.length || 0), 0));
  const knownCharts = knownParts(chartFile, book.sheets.reduce((sum, sheet) => sum + (sheet.charts?.length || 0), 0));
  const pivotFile = /^xl\/pivotTables\/pivotTable\d+\.xml$/;
  const pivotPart = /^xl\/(?:pivotTables\/_rels\/pivotTable\d+\.xml\.rels|pivotCache\/(?:pivotCache(?:Definition|Records)\d+\.xml|_rels\/pivotCacheDefinition\d+\.xml\.rels))$/;
  const pivotCaches = child(workbook, 'pivotCaches');
  const knownPivots = knownParts(pivotFile, nativePivots) && !!pivotCaches && pivotCaches.children.length === nativePivots;

  const workbookNames = child(workbook, 'definedNames');
  const core = ['fileVersion', 'workbookPr', 'bookViews', 'sheets', 'definedNames', 'calcPr', 'extLst', ...(knownPivots ? ['pivotCaches'] : [])];
  const knownWorkbookExtensions = !child(workbook, 'extLst') ||
    elements(child(workbook, 'extLst')!, 'ext').every(el => Array.from(el.children).every(item =>
      item.namespaceURI === 'http://schemas.microsoft.com/office/spreadsheetml/2024/workbookCompatibilityVersion' &&
      item.localName === 'version' && !!book.compatibility));
  const safeNodes = ['sheetPr', 'dimension', 'sheetViews', 'sheetFormatPr', 'cols', 'sheetData', 'autoFilter', 'mergeCells',
    'hyperlinks', 'dataValidations', 'conditionalFormatting', 'pageMargins', 'pageSetup', 'extLst'];
  const preserveStructure = paths.some(path => !supportedPaths.has(path) &&
    !path.startsWith('docProps/') && !/^xl\/theme\/theme\d+\.xml$/.test(path) &&
    !(knownTables && tableFile.test(path)) && !(knownCharts && (chartFile.test(path) || drawingFile.test(path))) &&
    !(knownPivots && (pivotFile.test(path) || pivotPart.test(path)))) ||
    !onlyChildren(workbook, core) || !knownWorkbookExtensions ||
    (workbookNames && elements(workbookNames, 'definedName').some(el => {
      const local = el.getAttribute('localSheetId');
      const sheet = local == null ? undefined : book.sheets[Number(local)];
      switch (el.getAttribute('name')) {
        case '_xlnm._FilterDatabase': return !sheet?.autoFilter;
        case '_xlnm.Print_Area': return !sheet?.print?.area;
        case '_xlnm.Print_Titles': return !sheet?.print?.titleRows;
        default: return true;
      }
    })) ||
    sheets.some((sheet, index) => {
      const validations = child(sheet, 'dataValidations');
      const auto = child(sheet, 'autoFilter');
      const model = book.sheets[index];
      const oversizedTableFilter = model.tables?.some(table => {
        const filter = tableFilter(table);
        return filter && Object.keys(filter.columns).length && !canEvaluateFilter(filter);
      });
      const allowed = [...safeNodes, ...(knownTables ? ['tableParts'] : []), ...(knownCharts ? ['drawing'] : [])];
      const columns = child(sheet, 'cols'), properties = child(sheet, 'sheetPr'), setup = child(sheet, 'pageSetup');
      const rows = child(sheet, 'sheetData');
      const margins = child(sheet, 'pageMargins');
      const extension = child(sheet, 'extLst');
      const extensionsKnown = !extension || elements(extension, 'ext').every(el => Array.from(el.children).every(item =>
        (item.namespaceURI === 'urn:vtron:spreadsheet:row-visibility:1' && item.localName === 'manualRows') ||
        (item.namespaceURI === 'urn:vtron:spreadsheet:pivot:1' && item.localName === 'pivot' && !!book.sheets[index].pivot)));
      const supportedMargins = !margins || Object.entries({ left: 0.7, right: 0.7, top: 0.75,
        bottom: 0.75, header: 0.3, footer: 0.3 }).every(([attr, val]) => Number(margins.getAttribute(attr)) === val);
      return sheet.namespaceURI !== mainNamespace || !onlyChildren(sheet, allowed) || !extensionsKnown || !supportedMargins || oversizedTableFilter ||
        (columns && elements(columns, 'col').some(col => !attrsKnown(col, ['min', 'max', 'width', 'customWidth', 'bestFit']))) ||
        (rows && elements(rows, 'row').some(row => !attrsKnown(row, ['r', 'spans', 'ht', 'hidden', 'customHeight', 'dyDescent']))) ||
        (properties && !(attrsKnown(properties, ['filterMode']) && onlyChildren(properties, ['pageSetUpPr']))) ||
        (setup && !attrsKnown(setup, ['orientation', 'fitToHeight', 'fitToWidth'])) ||
        (validations && !safeDataValidations(validations, book.sheets[index])) ||
        !safeConditionalFormats(sheet, book.sheets[index], styles) || (auto && !safeAutoFilter(auto, book.sheets[index])) ||
        !safeArrays(sheet, marker ? indexes : new Set<number>());
    });
  sources.set(book, {
    preserveStructure: !!preserveStructure,
    generated: marker && !preserveStructure,
    raw,
    sheetPaths,
    baseline: structuredClone(book),
  });
}

function sheetStructure(sheet: Sheet) {
  const { cells, selection, state, autoFilter, validations, conditionalRules, print, ...structure } = sheet;
  return structure;
}

const cellStyle = (cell?: CellData) => styleFields.map(field => cell?.[field] || undefined);
const workbookStylesPath = (rels: Element) => {
  const rel = elements(rels, 'Relationship').find(el => el.getAttribute('Type')?.endsWith('/styles'));
  const target = rel?.getAttribute('Target');
  return target ? resolveXlsxPart(workbookPath, target) : undefined;
};

async function readRoot(zip: JSZip, path: string) {
  const entry = zip.file(path);
  if (!entry) throw new Error(`缺少工作簿文件：${path}`);
  return parseXlsxXml(await entry.async('string')).documentElement;
}

function writeRoot(zip: JSZip, path: string, root: Element) {
  zip.file(path, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + new XMLSerializer().serializeToString(root));
}

function styleSection(original: Element, name: string) {
  const present = child(original, name);
  if (present) return present;
  const sectionOrder = ['numFmts', 'fonts', 'fills', 'borders', 'cellStyleXfs', 'cellXfs', 'cellStyles', 'dxfs',
    'tableStyles', 'colors', 'extLst'];
  const target = original.ownerDocument.createElementNS(original.namespaceURI, name);
  const next = Array.from(original.children).find(el => sectionOrder.indexOf(el.localName) > sectionOrder.indexOf(name));
  original.insertBefore(target, next ?? null);
  return target;
}

function appendDifferentialStyles(original: Element, generated: Element) {
  const source = child(generated, 'dxfs'), current = child(original, 'dxfs');
  const offset = current?.children.length || 0;
  if (source) {
    const target = styleSection(original, 'dxfs');
    for (const item of Array.from(source.children)) target.appendChild(original.ownerDocument.importNode(item, true));
    target.setAttribute('count', String(target.children.length));
  }
  return offset;
}

function appendStyles(original: Element, generated: Element) {
  const section = (name: string) => styleSection(original, name);
  const copy = (el: Element, section: Element) => section.appendChild(original.ownerDocument.importNode(el, true));
  const count = (root: Element) => root.setAttribute('count', String(root.children.length));
  const numFmts = section('numFmts');
  const formats = new Map(elements(numFmts, 'numFmt').map(el => [el.getAttribute('formatCode'), Number(el.getAttribute('numFmtId'))]));
  let formatId = Array.from(formats.values()).reduce((max, id) => Math.max(max, id), 163) + 1;
  const formatIds = new Map<string, number>();
  for (const src of elements(child(generated, 'numFmts')!, 'numFmt')) {
    const code = src.getAttribute('formatCode');
    let id = formats.get(code);
    if (id === undefined) {
      id = formatId++;
      formats.set(code, id);
      copy(src, numFmts).setAttribute('numFmtId', String(id));
    }
    formatIds.set(src.getAttribute('numFmtId')!, id);
  }
  count(numFmts);
  const offsets = new Map<string, number>();
  for (const [name, key] of [['fonts', 'fontId'], ['fills', 'fillId'], ['borders', 'borderId']]) {
    const target = section(name);
    offsets.set(key, target.children.length);
    for (const item of Array.from(child(generated, name)!.children)) copy(item, target);
    count(target);
  }
  const xfs = section('cellXfs');
  const offset = xfs.children.length;
  for (const src of elements(child(generated, 'cellXfs')!, 'xf')) {
    const xf = copy(src, xfs);
    for (const [key, first] of offsets) xf.setAttribute(key, String(first + Number(src.getAttribute(key))));
    const format = formatIds.get(src.getAttribute('numFmtId')!);
    if (format !== undefined) xf.setAttribute('numFmtId', String(format));
  }
  count(xfs);
  return offset;
}

function addStylesRelationship(rels: Element, types: Element) {
  const rel = rels.ownerDocument.createElementNS(relationshipNamespace, 'Relationship');
  const ids = new Set(elements(rels, 'Relationship').map(item => item.getAttribute('Id')));
  let id = 1;
  while (ids.has('rIdStyles' + id)) id++;
  rel.setAttribute('Id', 'rIdStyles' + id);
  rel.setAttribute('Type', stylesRelationship);
  rel.setAttribute('Target', 'styles.xml');
  rels.appendChild(rel);
  const override = types.ownerDocument.createElementNS(types.namespaceURI, 'Override');
  override.setAttribute('PartName', '/' + stylesPath);
  override.setAttribute('ContentType', 'application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml');
  types.appendChild(override);
}

function arrayRanges(sheet: Element) {
  return Array.from(sheet.getElementsByTagNameNS('*', 'f')).flatMap(formula => {
    if (!['array', 'dataTable'].includes(formula.getAttribute('t') || '')) return [];
    const [left, right = left] = (formula.getAttribute('ref') || '').split(':');
    const start = parseAddress(left), end = parseAddress(right);
    return start && end ? [{ ...start, er: end.r, ec: end.c }] : [];
  });
}

function rowMap(sheet: Element) {
  const data = child(sheet, 'sheetData')!;
  return new Map(elements(data, 'row').map(row => [Number(row.getAttribute('r')) - 1, row]));
}

function scalarFormulaCache(cell: Element) {
  const formula = child(cell, 'f'), value = child(cell, 'v'), type = cell.getAttribute('t');
  if (!formula || !value || !attrsKnown(formula, ['t', 'ca']) || ![null, 'normal'].includes(formula.getAttribute('t')) ||
      cell.hasAttribute('cm') || cell.hasAttribute('vm')) return;
  const text = value.textContent || '';
  if (type === 'str') return { value, result: decodeCellText(text), type };
  if (type === 'b' && /^(0|1|true|false)$/.test(text)) return { value, result: /^(1|true)$/.test(text), type };
  if ((type === null || type === 'n') && numericInput.test(text) && Number.isFinite(Number(text)))
    return { value, result: Number(text), type };
}

function refreshFormulaCaches(original: Element, generated: Element, before: Sheet, after: Sheet, sheet: number,
    read: ReturnType<typeof makeEvaluator>) {
  const actual = child(original, 'sheetData'), templates = child(generated, 'sheetData');
  if (!actual || !templates) return false;
  const candidates = new Map<string, NonNullable<ReturnType<typeof scalarFormulaCache>>>();
  for (const row of elements(templates, 'row')) for (const cell of elements(row, 'c')) {
    const addressText = cell.getAttribute('r');
    const pos = addressText && parseAddress(addressText);
    if (!addressText || !pos) continue;
    const key = cellKey(pos.r, pos.c), prior = before.cells[key], next = after.cells[key];
    if (!prior || !next || prior.v !== next.v || prior.type !== next.type || !isFormulaCell(prior)) continue;
    const template = scalarFormulaCache(cell);
    if (template) candidates.set(addressText, template);
  }
  if (!candidates.size) return false;
  let changed = false;
  for (const row of elements(actual, 'row')) for (const cell of elements(row, 'c')) {
    const addressText = cell.getAttribute('r') || '';
    const template = candidates.get(addressText);
    if (!template) continue;
    const cached = scalarFormulaCache(cell);
    if (!cached || cached.result === template.result) continue;
    const pos = parseAddress(addressText)!;
    const formula = before.cells[cellKey(pos.r, pos.c)].v;
    if (!canRefreshFormulaCache(formula) || read.isError(sheet, pos.r, pos.c) ||
        read(sheet, pos.r, pos.c) !== cached.result) continue;
    cached.value.textContent = template.value.textContent;
    if (typeof cached.result !== typeof template.result) {
      if (template.type) cell.setAttribute('t', template.type);
      else cell.removeAttribute('t');
    }
    changed = true;
  }
  return changed;
}

function patchCells(original: Element, generated: Element, baseline: Sheet, current: Sheet, changes: string[], styleOffset: number) {
  const doc = original.ownerDocument, data = child(original, 'sheetData');
  const protection = child(original, 'sheetProtection');
  if (!data || original.namespaceURI !== mainNamespace || (protection && trueFlag(protection, 'sheet')))
    throw new Error(unsupported + '修改。工作表使用了当前编辑器未支持的格式或保护设置。');
  const originalRows = rowMap(original), newRows = rowMap(generated);
  const currentCells = new Map<number, Map<string, Element>>(), templates = new Map<number, Map<string, Element>>();
  const rowCells = (rows: Map<number, Element>, maps: Map<number, Map<string, Element>>, row: number) => {
    let cells = maps.get(row);
    if (!cells) {
      const element = rows.get(row);
      cells = new Map((element ? elements(element, 'c') : []).map(cell => [cell.getAttribute('r')!, cell]));
      maps.set(row, cells);
    }
    return cells;
  };
  const grouped = new Set<string>();
  const ranges = arrayRanges(original);
  let oldRows = false;
  for (const key of changes) {
    const [r, c] = key.split(',').map(Number), ref = address(r, c);
    const cell = rowCells(originalRows, currentCells, r).get(ref);
    const generatedCell = rowCells(newRows, templates, r).get(ref);
    const before = baseline.cells[key], after = current.cells[key];
    const contentChanged = before?.v !== after?.v || before?.type !== after?.type;
    if (contentChanged && (ranges.some(range => r >= range.r && r <= range.er && c >= range.c && c <= range.ec) ||
        cell?.hasAttribute('cm') || cell?.hasAttribute('vm')))
      throw new Error(unsupported + `修改。单元格 ${ref} 属于数组公式或含有额外数据。`);
    const id = cell && child(cell, 'f')?.getAttribute('si');
    if (contentChanged && id != null) grouped.add(id);
    if (contentChanged && generatedCell?.getAttribute('cm'))
      throw new Error(unsupported + '修改。导入文件还不能保存新建的溢出数组公式。');
    if (!cell && !generatedCell) continue;
    let row = originalRows.get(r);
    if (!row) {
      row = doc.createElementNS(original.namespaceURI, 'row');
      row.setAttribute('r', String(r + 1));
      originalRows.set(r, row);
      data.appendChild(row);
      oldRows = true;
    }
    const destination = cell || doc.createElementNS(original.namespaceURI, 'c');
    if (!cell) {
      destination.setAttribute('r', ref);
      const next = elements(row, 'c').find(item => {
        const pos = parseAddress(item.getAttribute('r') || '');
        return pos && pos.c > c;
      });
      row.insertBefore(destination, next ?? null);
    }
    if (!same(cellStyle(before), cellStyle(after))) {
      if (generatedCell) destination.setAttribute('s', String(styleOffset + Number(generatedCell.getAttribute('s'))));
      else destination.removeAttribute('s');
    }
    if (!contentChanged) continue;
    const type = generatedCell?.getAttribute('t');
    if (type) destination.setAttribute('t', type);
    else destination.removeAttribute('t');
    for (const item of Array.from(destination.children))
      if (['f', 'v', 'is'].includes(item.localName)) item.remove();
    const extension = child(destination, 'extLst');
    for (const item of Array.from(generatedCell?.children || []))
      if (['f', 'v', 'is'].includes(item.localName)) destination.insertBefore(doc.importNode(item, true), extension ?? null);
  }
  if (oldRows)
    for (const [, row] of [...originalRows].sort(([a], [b]) => a - b)) data.appendChild(row);

  // Editing a member of a shared group must not leave dependent formulas pointing at a missing master.
  if (grouped.size) for (const formula of Array.from(data.getElementsByTagNameNS('*', 'f'))) {
    if (formula.getAttribute('t') !== 'shared' || !grouped.has(formula.getAttribute('si') || '')) continue;
    const coord = parseAddress(formula.parentElement?.getAttribute('r') || '');
    const value = coord && baseline.cells[coord.r + ',' + coord.c]?.v;
    if (!value?.startsWith('=')) throw new Error('无法保留共享公式');
    formula.textContent = value.slice(1);
    for (const attribute of ['t', 'si', 'ref']) formula.removeAttribute(attribute);
  }

  const dimension = child(original, 'dimension'), newDimension = child(generated, 'dimension');
  if (dimension && newDimension) {
    const bounds = [dimension, newDimension].flatMap(el => (el.getAttribute('ref') || '').split(':').map(parseAddress));
    if (bounds.every(pos => pos !== null)) {
      const points = bounds as { r: number; c: number }[];
      dimension.setAttribute('ref', address(Math.min(...points.map(p => p.r)), Math.min(...points.map(p => p.c))) + ':' +
        address(Math.max(...points.map(p => p.r)), Math.max(...points.map(p => p.c))));
    }
  }
}

const sheetOrder = ['sheetPr', 'dimension', 'sheetViews', 'sheetFormatPr', 'cols', 'sheetData', 'sheetCalcPr',
  'sheetProtection', 'protectedRanges', 'scenarios', 'autoFilter', 'sortState', 'dataConsolidate', 'customSheetViews',
  'mergeCells', 'phoneticPr', 'conditionalFormatting', 'dataValidations', 'hyperlinks', 'printOptions', 'pageMargins',
  'pageSetup', 'headerFooter', 'rowBreaks', 'colBreaks', 'customProperties', 'cellWatches', 'ignoredErrors',
  'smartTags', 'drawing', 'legacyDrawing', 'legacyDrawingHF', 'picture', 'oleObjects', 'controls', 'webPublishItems',
  'tableParts', 'extLst'];

function replaceSheetChildren(sheet: Element, name: string, items: Element[]) {
  for (const element of elements(sheet, name)) element.remove();
  const next = Array.from(sheet.children).find(el => sheetOrder.indexOf(el.localName) > sheetOrder.indexOf(name));
  for (const item of items) sheet.insertBefore(sheet.ownerDocument.importNode(item, true), next ?? null);
}

function patchDefinedName(book: Element, renderedBook: Element, index: number, name: string, replacingKnown: boolean) {
  const onSheet = (element: Element) => element.getAttribute('localSheetId') === String(index) && element.getAttribute('name') === name;
  const names = child(book, 'definedNames'), generatedNames = child(renderedBook, 'definedNames');
  const prior = names && elements(names, 'definedName').find(onSheet);
  const next = generatedNames && elements(generatedNames, 'definedName').find(onSheet);
  if (prior && !replacingKnown) throw new Error(unsupported + '名称定义变更。原文件使用了当前编辑器未支持的名称定义。');
  if (prior) prior.remove();
  if (next) {
    let target = names;
    if (!target) {
      target = book.ownerDocument.createElementNS(book.namespaceURI, 'definedNames');
      const following = ['calcPr', 'oleSize', 'customWorkbookViews', 'pivotCaches', 'smartTagPr', 'smartTagTypes',
        'webPublishing', 'fileRecoveryPr', 'webPublishObjects', 'extLst'];
      const sibling = Array.from(book.children).find(el => following.includes(el.localName));
      book.insertBefore(target, sibling || null);
    }
    target.appendChild(book.ownerDocument.importNode(next, true));
  } else if (names && !names.children.length) names.remove();
}

function patchPrintSettings(original: Element, generated: Element, book: Element, renderedBook: Element, index: number,
    before: Sheet['print'], after: Sheet['print']) {
  const doc = original.ownerDocument;
  for (const [name, field] of [['_xlnm.Print_Area', 'area'], ['_xlnm.Print_Titles', 'titleRows']] as const)
    if (!same(before?.[field], after?.[field])) patchDefinedName(book, renderedBook, index, name, !!before?.[field]);
  const fitChanged = before?.fitWidth !== after?.fitWidth;
  if (fitChanged || before?.landscape !== after?.landscape) {
    let pageSetup = child(original, 'pageSetup');
    const nextSetup = child(generated, 'pageSetup');
    if (!pageSetup && nextSetup) {
      replaceSheetChildren(original, 'pageSetup', [nextSetup]);
      pageSetup = child(original, 'pageSetup');
    }
    if (pageSetup) for (const attr of ['orientation', 'fitToWidth', 'fitToHeight']) {
      if (attr === 'orientation' ? before?.landscape === after?.landscape : !fitChanged) continue;
      const value = nextSetup?.getAttribute(attr);
      if (value) pageSetup.setAttribute(attr, value);
      else pageSetup.removeAttribute(attr);
    }
  }
  if (!fitChanged) return;
  let props = child(original, 'sheetPr');
  if (!props && after?.fitWidth) {
    props = doc.createElementNS(original.namespaceURI, 'sheetPr');
    original.prepend(props);
  }
  let setup = props && child(props, 'pageSetUpPr');
  if (after?.fitWidth && !setup) {
    setup = doc.createElementNS(original.namespaceURI, 'pageSetUpPr');
    props!.appendChild(setup);
  }
  if (setup) {
    if (after?.fitWidth) setup.setAttribute('fitToPage', '1');
    else setup.removeAttribute('fitToPage');
  }
}

function patchFilter(original: Element, generated: Element, book: Element, renderedBook: Element, index: number, baseline: Sheet) {
  const prior = child(original, 'autoFilter');
  if (prior && !safeAutoFilter(prior, baseline))
    throw new Error(unsupported + '筛选变更。原文件含有当前编辑器未支持的筛选类型。');
  replaceSheetChildren(original, 'autoFilter', elements(generated, 'autoFilter'));
  patchDefinedName(book, renderedBook, index, '_xlnm._FilterDatabase', !!baseline.autoFilter);
  const sourceProps = child(generated, 'sheetPr');
  let originalProps = child(original, 'sheetPr');
  if (sourceProps && trueFlag(sourceProps, 'filterMode')) {
    if (!originalProps) {
      originalProps = original.ownerDocument.createElementNS(original.namespaceURI, 'sheetPr');
      original.prepend(originalProps);
    }
    originalProps.setAttribute('filterMode', '1');
  } else originalProps?.removeAttribute('filterMode');
  const sourceRows = rowMap(generated), targetRows = rowMap(original);
  const data = child(original, 'sheetData')!;
  let added = false;
  for (const row of new Set([...sourceRows.keys(), ...targetRows.keys()])) {
    const source = sourceRows.get(row);
    const hidden = source ? trueFlag(source, 'hidden') : false;
    let target = targetRows.get(row);
    if (!target && hidden) {
      target = original.ownerDocument.createElementNS(original.namespaceURI, 'row');
      target.setAttribute('r', String(row + 1));
      data.appendChild(target);
      targetRows.set(row, target);
      added = true;
    }
    if (hidden) target?.setAttribute('hidden', '1');
    else target?.removeAttribute('hidden');
  }
  if (added) for (const [, row] of [...targetRows].sort(([left], [right]) => left - right)) data.appendChild(row);

  const uri = '{82C50885-2BC0-43F8-A662-226BD1A54C70}';
  const extension = (root: Element) => {
    const list = child(root, 'extLst');
    return list && elements(list, 'ext').find(item => item.getAttribute('uri') === uri);
  };
  extension(original)?.remove();
  const generatedExtension = extension(generated);
  if (generatedExtension) {
    let list = child(original, 'extLst');
    if (!list) {
      list = original.ownerDocument.createElementNS(original.namespaceURI, 'extLst');
      original.appendChild(list);
    }
    list.appendChild(original.ownerDocument.importNode(generatedExtension, true));
  }
}

export async function preserveXlsx(workbook: Workbook, source: XlsxSource, generate: () => Promise<JSZip>, structurallyEdited: boolean) {
  const { baseline } = source;
  if (source.generated) return generate();
  const structural = structurallyEdited || workbook.sheets.length !== baseline.sheets.length ||
    !same(workbook.compatibility, baseline.compatibility) || workbook.date1904 !== baseline.date1904 ||
    workbook.sheets.some((sheet, i) => !same(sheetStructure(sheet), sheetStructure(baseline.sheets[i])));
  if (structural) {
    if (source.preserveStructure) throw new Error(unsupported + '工作表结构或设置变更。');
    return generate();
  }
  const changes = workbook.sheets.map((sheet, index) => {
    const before = baseline.sheets[index].cells;
    return [...new Set([...Object.keys(before), ...Object.keys(sheet.cells)])].filter(key =>
      before[key]?.v !== sheet.cells[key]?.v || before[key]?.type !== sheet.cells[key]?.type ||
      !same(before[key]?.link, sheet.cells[key]?.link) || !same(cellStyle(before[key]), cellStyle(sheet.cells[key])));
  });
  const options = workbook.sheets.map((sheet, i) => ({
    filter: !same(sheet.autoFilter, baseline.sheets[i].autoFilter),
    validations: !same(sheet.validations, baseline.sheets[i].validations),
    conditional: !same(sheet.conditionalRules, baseline.sheets[i].conditionalRules),
    print: !same(sheet.print, baseline.sheets[i].print),
  }));
  const optionsChanged = options.some(change => change.filter || change.validations || change.conditional || change.print);
  const changed = changes.some(cells => cells.length);
  const original = await JSZip.loadAsync(source.raw, { base64: typeof source.raw === 'string' });
  const activeChanged = workbook.activeTab !== baseline.activeTab;
  const stateChanged = workbook.sheets.some((sheet, i) => sheet.state !== baseline.sheets[i].state);
  if (!(changed || optionsChanged || activeChanged || stateChanged)) return original;
  if (Object.keys(original.files).some(path => path.startsWith('_xmlsignatures/')))
    throw new Error('这份工作簿有数字签名，修改后无法保留签名。');
  const linksChanged = changes.some((cells, index) => cells.some(key =>
    !same(workbook.sheets[index].cells[key]?.link, baseline.sheets[index].cells[key]?.link)));
  if (linksChanged) {
    if (source.preserveStructure) throw new Error(unsupported + '超链接变更。');
    return generate();
  }
  const book = await readRoot(original, workbookPath);
  if (book.namespaceURI !== mainNamespace) throw new Error('当前编辑器还不能以原格式保存 Strict Open XML 工作簿。');
  if (activeChanged) {
    const views = child(book, 'bookViews');
    const view = views && child(views, 'workbookView');
    view?.setAttribute('activeTab', String(workbook.activeTab || 0));
  }
  if (stateChanged) {
    const sheets = child(book, 'sheets')!;
    workbook.sheets.forEach((sheet, i) => {
      const el = sheets.children[i];
      if (sheet.state) el.setAttribute('state', sheet.state);
      else el.removeAttribute('state');
    });
  }
  if (changed || optionsChanged) {
    const generated = await generate();
    const rels = await readRoot(original, workbookRelations);
    const types = await readRoot(original, typesPath);
    let styleOffset = 0, differentialOffset = 0;
    const stylesChanged = changes.some((keys, i) =>
      keys.some(key => !same(cellStyle(baseline.sheets[i].cells[key]), cellStyle(workbook.sheets[i].cells[key]))));
    const differentialChanged = options.some(option => option.conditional);
    const originalStylesPath = workbookStylesPath(rels);
    const originalStyles = originalStylesPath && (stylesChanged || differentialChanged)
      ? await readRoot(original, originalStylesPath) : undefined;
    if (stylesChanged || differentialChanged) {
      const renderedStyles = await readRoot(generated, stylesPath);
      if (originalStyles && originalStylesPath) {
        if (stylesChanged) styleOffset = appendStyles(originalStyles, renderedStyles);
        if (differentialChanged) differentialOffset = appendDifferentialStyles(originalStyles, renderedStyles);
        writeRoot(original, originalStylesPath, originalStyles);
      } else {
        original.file(stylesPath, await generated.file(stylesPath)!.async('uint8array'));
        addStylesRelationship(rels, types);
      }
    }
    const renderedBook = options.some(option => option.filter || option.print) ? await readRoot(generated, workbookPath) : undefined;
    const inputsEdited = changes.some((keys, index) => keys.some(key => {
      const before = baseline.sheets[index].cells[key], after = workbook.sheets[index].cells[key];
      return before?.v !== after?.v || before?.type !== after?.type;
    }));
    const baselineRead = inputsEdited ? makeEvaluator(baseline) : undefined;
    for (const [i, keys] of changes.entries()) {
      const { filter, validations, conditional, print } = options[i];
      const contentChanged = !!keys.length || filter || validations || conditional || print;
      const hasFormulas = baselineRead && Object.values(baseline.sheets[i].cells).some(isFormulaCell);
      if (!contentChanged && !hasFormulas) continue;
      const path = source.sheetPaths[i];
      const sheet = await readRoot(original, path);
      const rendered = await readRoot(generated, `xl/worksheets/sheet${i + 1}.xml`);
      const cacheChanged = baselineRead && hasFormulas &&
        refreshFormulaCaches(sheet, rendered, baseline.sheets[i], workbook.sheets[i], i, baselineRead);
      if (!contentChanged && !cacheChanged) continue;
      if (keys.length) patchCells(sheet, rendered, baseline.sheets[i], workbook.sheets[i], keys, styleOffset);
      if (conditional) {
        if (!safeConditionalFormats(sheet, baseline.sheets[i], originalStyles))
          throw new Error(unsupported + '条件格式变更。原文件包含编辑器外的条件格式。');
        const items = elements(rendered, 'conditionalFormatting');
        for (const item of items) for (const rule of elements(item, 'cfRule'))
          if (rule.hasAttribute('dxfId')) rule.setAttribute('dxfId', String(differentialOffset + Number(rule.getAttribute('dxfId'))));
        replaceSheetChildren(sheet, 'conditionalFormatting', items);
      }
      if (validations) {
        const prior = child(sheet, 'dataValidations');
        if (prior && !safeDataValidations(prior, baseline.sheets[i]))
          throw new Error(unsupported + '数据验证变更。原文件包含编辑器外的数据验证设置。');
        replaceSheetChildren(sheet, 'dataValidations', elements(rendered, 'dataValidations'));
      }
      if (filter) patchFilter(sheet, rendered, book, renderedBook!, i, baseline.sheets[i]);
      if (print) patchPrintSettings(sheet, rendered, book, renderedBook!, i, baseline.sheets[i].print, workbook.sheets[i].print);
      writeRoot(original, path, sheet);
    }
    // The original chain no longer describes dependencies after a formula or input edit.
    for (const rel of elements(rels, 'Relationship')) {
      if (!rel.getAttribute('Type')?.endsWith('/calcChain')) continue;
      const path = resolveXlsxPart(workbookPath, rel.getAttribute('Target') || '');
      original.remove(path);
      rel.remove();
      elements(types, 'Override').find(el => el.getAttribute('PartName') === '/' + path)?.remove();
    }
    let calculation = child(book, 'calcPr');
    if (!calculation) {
      calculation = book.ownerDocument.createElementNS(mainNamespace, 'calcPr');
      const subsequent = ['oleSize', 'customWorkbookViews', 'pivotCaches', 'smartTagPr', 'smartTagTypes',
        'webPublishing', 'fileRecoveryPr', 'webPublishObjects', 'extLst'];
      const next = Array.from(book.children).find(el => subsequent.includes(el.localName));
      book.insertBefore(calculation, next || null);
    }
    calculation.setAttribute('fullCalcOnLoad', '1');
    writeRoot(original, workbookRelations, rels);
    writeRoot(original, typesPath, types);
  }
  writeRoot(original, workbookPath, book);
  return original;
}
