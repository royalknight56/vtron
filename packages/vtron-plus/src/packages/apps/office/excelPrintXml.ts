import { MAX_ROWS } from './excelLimits';
import { colName, parseAddress, type Merge, type Sheet } from './excelModel';

export interface PrintSettings {
  area?: Merge;
  titleRows?: [number, number];
  fitWidth?: boolean;
  landscape?: boolean;
}
export function printArea(text: string) {
  const [first, second = first, extra] = text.split(':');
  const start = parseAddress(first), end = parseAddress(second);
  if (extra !== undefined || !start || !end || start.r > end.r || start.c > end.c) return;
  return { ...start, er: end.r, ec: end.c };
}
export function printTitleRows(text: string): [number, number] | undefined {
  const match = /^\$?([1-9]\d*)(?::\$?([1-9]\d*))?$/.exec(text.trim());
  if (!match) return;
  const start = Number(match[1]), end = Number(match[2] || match[1]);
  if (start <= end && end <= MAX_ROWS) return [start - 1, end - 1];
}

export function readSheetPrint(sheet: Sheet, sheetRoot: Element, workbookRoot: Element, index: number) {
  const settings: PrintSettings = {};
  const tags = (el: Element, name: string) => Array.from(el.getElementsByTagNameNS('*', name));
  for (const name of tags(workbookRoot, 'definedName')) {
    if (name.getAttribute('localSheetId') !== String(index)) continue;
    const ref = (name.textContent || '').split('!').pop()!;
    switch (name.getAttribute('name')) {
      case '_xlnm.Print_Area': settings.area = printArea(ref); break;
      case '_xlnm.Print_Titles': settings.titleRows = printTitleRows(ref); break;
    }
  }
  const pageSetup = tags(sheetRoot, 'pageSetup')[0];
  const pageSetupProperties = tags(sheetRoot, 'pageSetUpPr')[0];
  if (pageSetup?.getAttribute('orientation') === 'landscape') settings.landscape = true;
  if (pageSetup?.getAttribute('fitToWidth') === '1' &&
      ['1', 'true'].includes(pageSetupProperties?.getAttribute('fitToPage') || '')) settings.fitWidth = true;
  if (Object.values(settings).some(Boolean)) sheet.print = settings;
}
export function writeSheetPrint(sheet: Sheet, index: number) {
  const settings = sheet.print;
  if (!settings) return { definedNames: '', sheetPr: '', pageSetup: '' };
  const sheetRef = "'" + sheet.name.replace(/'/g, "''").replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + "'!";
  const definedName = (name: string, range: string) =>
    `<definedName name="_xlnm.${name}" localSheetId="${index}">${sheetRef}${range}</definedName>`;
  let definedNames = '';
  if (settings.area) {
    const { r, c, er, ec } = settings.area;
    definedNames += definedName('Print_Area', `$${colName(c)}$${r + 1}:$${colName(ec)}$${er + 1}`);
  }
  if (settings.titleRows) {
    const [start, end] = settings.titleRows;
    definedNames += definedName('Print_Titles', `$${start + 1}:$${end + 1}`);
  }
  const sheetPr = settings.fitWidth ? '<pageSetUpPr fitToPage="1"/>' : '';
  const pageSetup = settings.fitWidth || settings.landscape
    ? `<pageSetup${settings.landscape ? ' orientation="landscape"' : ''}${settings.fitWidth ? ' fitToWidth="1" fitToHeight="0"' : ''}/>` : '';
  return { definedNames, sheetPr, pageSetup };
}
