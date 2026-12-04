import { MAX_OPERATION_CELLS, rangeSize } from './excelLimits';
import type JSZip from 'jszip';
import { address, type Workbook, type makeEvaluator } from './excelModel';
import { chartValues, chartRangeFromFormula, type ChartRange, type ChartSeries, type ExcelChart } from './excelCharts';
import { parseXlsxXml, resolveXlsxPart } from './excelXlsxSource';
import { xml } from './excelXmlText';

const chartNS = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const artNS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const drawingNS = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';
const relationshipNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageNS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const header = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const content = 'application/vnd.openxmlformats-officedocument.';
const elements = (root: Element | undefined, name: string) => Array.from(root?.children || []).filter(node => node.localName === name);
const child = (root: Element | undefined, name: string) => elements(root, name)[0];
const descendants = (root: Element | undefined, name: string) => Array.from(root?.getElementsByTagNameNS('*', name) || []);

async function relationships(zip: JSZip, base: string, type: string) {
  const slash = base.lastIndexOf('/') + 1;
  const source = await zip.file(base.slice(0, slash) + '_rels/' + base.slice(slash) + '.rels')?.async('string');
  if (!source) return new Map<string, string>();
  const root = parseXlsxXml(source).documentElement, links = new Map<string, string>();
  for (const element of Array.from(root.children)) {
    const id = element.getAttribute('Id'), target = element.getAttribute('Target');
    if (id && target && element.getAttribute('Type')?.endsWith('/' + type) &&
        !/^external$/i.test(element.getAttribute('TargetMode') || '')) links.set(id, resolveXlsxPart(base, target));
  }
  return links;
}

export async function readChartParts(zip: JSZip, sheetDoc: Document, sheetPath: string, sheetName: string) {
  const drawings = elements(sheetDoc.documentElement, 'drawing');
  if (!drawings.length) return [];
  const parts = await relationships(zip, sheetPath, 'drawing');
  const charts: ExcelChart[] = [];
  for (const drawing of drawings) {
    const path = parts.get(drawing.getAttributeNS(relationshipNS, 'id') || drawing.getAttribute('r:id') || '');
    if (!path) continue;
    const data = await zip.file(path)?.async('string');
    if (!data) continue;
    const drawingRoot = parseXlsxXml(data).documentElement;
    const linkedCharts = await relationships(zip, path, 'chart');
    for (const anchor of Array.from(drawingRoot.children)) {
      const chartRef = descendants(anchor, 'chart')[0];
      const ref = chartRef && linkedCharts.get(chartRef.getAttributeNS(relationshipNS, 'id') || chartRef.getAttribute('r:id') || '');
      const chartData = ref && await zip.file(ref)?.async('string');
      if (!chartData) continue;
      const root = child(parseXlsxXml(chartData).documentElement, 'chart'), plot = child(root, 'plotArea');
      const plotType = child(plot, 'barChart') || child(plot, 'lineChart');
      if (!plotType) continue;
      const type = plotType.localName === 'lineChart' ? 'line' : child(plotType, 'barDir')?.getAttribute('val') === 'bar' ? 'bar' : 'column';
      const title = descendants(child(root, 'title'), 't').map(t => t.textContent || '').join('') || '图表';
      const series: ChartSeries[] = [];
      let categories: ChartRange | undefined;
      for (const element of elements(plotType, 'ser')) {
        const formula = (key: string) => descendants(child(element, key), 'f')[0]?.textContent || '';
        const values = chartRangeFromFormula(formula('val'), sheetName);
        if (!values) continue;
        categories ??= chartRangeFromFormula(formula('cat'), sheetName);
        series.push({
          title: descendants(child(element, 'tx'), 'v')[0]?.textContent || '系列 ' + (series.length + 1),
          label: chartRangeFromFormula(formula('tx'), sheetName),
          values,
        });
      }
      const from = child(anchor, 'from');
      if (series.length) charts.push({ type, title, series, categories,
        anchor: { r: Number(child(from, 'row')?.textContent || 0), c: Number(child(from, 'col')?.textContent || 0) } });
    }
  }
  return charts;
}

function rangeFormula(range: ChartRange, owner: string) {
  const quote = (r: number, c: number) => address(r, c).replace(/^([A-Z]+)(\d+)$/, '$$$1$$$2');
  const first = quote(range.r, range.c);
  const last = quote(range.er, range.ec);
  return "'" + (range.sheet || owner).replace(/'/g, "''") + "'!" + first + (first === last ? '' : ':' + last);
}

function dataPoints(values: (string | number | null)[]) {
  return `<c:ptCount val="${values.length}"/>` +
    values.map((value, index) => value === null ? '' : `<c:pt idx="${index}"><c:v>${xml(value)}</c:v></c:pt>`).join('');
}

function nativeChart(chart: ExcelChart, workbook: Workbook, index: number, read: ReturnType<typeof makeEvaluator>) {
  const owner = workbook.sheets[index].name;
  // The cache is optional. Keep the source range in the file even when it is too large to precompute.
  const cacheLimit = Math.floor(MAX_OPERATION_CELLS / (chart.series.length * (chart.categories ? 2 : 1)));
  const categories = chart.categories && rangeSize(chart.categories) <= cacheLimit
    ? chartValues(chart.categories, workbook, index, read, true, cacheLimit).map(String) : undefined;
  const categoryCache = categories?.length ? `<c:strCache>${dataPoints(categories)}</c:strCache>` : '';
  const axisIds = '<c:axId val="48650112"/><c:axId val="48672768"/>';
  const horizontal = chart.type === 'bar';
  const data = chart.series.map((entry, order) => {
    const [label] = chartValues(entry.label, workbook, index, read, true, 1);
    const title = String(label || entry.title);
    const seriesName = entry.label
      ? `<c:strRef><c:f>${xml(rangeFormula(entry.label, owner))}</c:f><c:strCache>${dataPoints([title])}</c:strCache></c:strRef>`
      : `<c:v>${xml(title)}</c:v>`;
    const category = chart.categories
      ? `<c:cat><c:strRef><c:f>${xml(rangeFormula(chart.categories, owner))}</c:f>${categoryCache}</c:strRef></c:cat>`
      : '';
    const values = rangeSize(entry.values) <= cacheLimit
      ? chartValues(entry.values, workbook, index, read, false, cacheLimit)
          .map(value => typeof value === 'number' && Number.isFinite(value) ? value : null)
      : [];
    const valueCache = values.length
      ? `<c:numCache><c:formatCode>General</c:formatCode>${dataPoints(values)}</c:numCache>`
      : '';
    return `<c:ser><c:idx val="${order}"/><c:order val="${order}"/><c:tx>${seriesName}</c:tx>${category}<c:val><c:numRef><c:f>${xml(rangeFormula(entry.values, owner))}</c:f>${valueCache}</c:numRef></c:val></c:ser>`;
  }).join('');
  const plot = chart.type === 'line'
    ? `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${data}${axisIds}</c:lineChart>`
    : `<c:barChart><c:barDir val="${horizontal ? 'bar' : 'col'}"/><c:grouping val="clustered"/><c:varyColors val="0"/>${data}${axisIds}</c:barChart>`;
  const scaling = '<c:scaling><c:orientation val="minMax"/></c:scaling>';
  const categoryAxis = `<c:catAx><c:axId val="48650112"/>${scaling}<c:axPos val="${horizontal ? 'l' : 'b'}"/><c:tickLblPos val="nextTo"/><c:crossAx val="48672768"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/></c:catAx>`;
  const valueAxis = `<c:valAx><c:axId val="48672768"/>${scaling}<c:axPos val="${horizontal ? 'b' : 'l'}"/><c:majorGridlines/><c:tickLblPos val="nextTo"/><c:crossAx val="48650112"/><c:crosses val="autoZero"/><c:crossBetween val="between"/></c:valAx>`;
  const title = `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>${xml(chart.title)}</a:t></a:r></a:p></c:rich></c:tx></c:title>`;
  return header + `<c:chartSpace xmlns:c="${chartNS}" xmlns:a="${artNS}"><c:chart>${title}<c:autoTitleDeleted val="0"/><c:plotArea>${plot}${categoryAxis}${valueAxis}</c:plotArea><c:legend><c:legendPos val="b"/></c:legend><c:plotVisOnly val="0"/><c:dispBlanksAs val="gap"/></c:chart></c:chartSpace>`;
}

export function writeChartParts(zip: JSZip, workbook: Workbook, sheetIndex: number, startingChartId: number, read: ReturnType<typeof makeEvaluator>) {
  const sheet = workbook.sheets[sheetIndex];
  let nextChartId = startingChartId;
  if (!sheet.charts?.length) return { sheetXml: '', relationships: '', contentTypes: '', nextChartId };
  const drawingId = sheetIndex + 1, overrides: string[] = [], links: string[] = [];
  const drawingPath = `xl/drawings/drawing${drawingId}.xml`;
  const marker = (name: string, r: number, c: number) =>
    `<xdr:${name}><xdr:col>${c}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${r}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:${name}>`;
  const anchors = sheet.charts.map(chart => {
    const id = nextChartId++, path = `xl/charts/chart${id}.xml`;
    zip.file(path, nativeChart(chart, workbook, sheetIndex, read));
    overrides.push(`<Override PartName="/${path}" ContentType="${content}drawingml.chart+xml"/>`);
    links.push(`<Relationship Id="rIdChart${id}" Type="${relationshipNS}/chart" Target="../charts/chart${id}.xml"/>`);
    const { r, c } = chart.anchor, name = xml(chart.title);
    return `<xdr:oneCellAnchor>${marker('from', r, c)}<xdr:ext cx="6400800" cy="2381250"/><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${id}" name="${name}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="${chartNS}"><c:chart r:id="rIdChart${id}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:oneCellAnchor>`;
  }).join('');
  zip.file(drawingPath, header + `<xdr:wsDr xmlns:xdr="${drawingNS}" xmlns:a="${artNS}" xmlns:c="${chartNS}" xmlns:r="${relationshipNS}">${anchors}</xdr:wsDr>`);
  zip.file(`xl/drawings/_rels/drawing${drawingId}.xml.rels`, header + `<Relationships xmlns="${packageNS}">${links.join('')}</Relationships>`);
  overrides.push(`<Override PartName="/${drawingPath}" ContentType="${content}drawing+xml"/>`);
  return {
    sheetXml: '<drawing r:id="rIdDrawing"/>',
    relationships: `<Relationship Id="rIdDrawing" Type="${relationshipNS}/drawing" Target="../drawings/drawing${drawingId}.xml"/>`,
    contentTypes: overrides.join(''),
    nextChartId,
  };
}
