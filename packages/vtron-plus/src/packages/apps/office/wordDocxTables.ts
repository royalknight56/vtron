import { readWordTable, setWordTableHeaderRows, wordTableWidths } from './wordTables';
import type { WordPageLayout } from './wordFormats';

export const wordTableSource = 'data-word-source-table';
const ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const named = (el: Element, name: string) => el.namespaceURI === ns && el.localName === name;
const child = (parent: Element | undefined, name: string) => Array.from(parent?.children || []).find(el => named(el, name));
const val = (el: Element | undefined, name: string) => el?.getAttributeNS(ns, name);
const set = (el: Element, name: string, value: string | number) => el.setAttributeNS(ns, 'w:' + name, String(value));
function property(parent: Element, name: string, following: (el: Element) => boolean) {
  return child(parent, name) || parent.insertBefore(
    parent.ownerDocument.createElementNS(ns, 'w:' + name),
    Array.from(parent.children).find(following) || null
  );
}

export function wordColumnTwips(shares: number[], total: number) {
  let taken = 0;
  let cursor = 0;
  return shares.map(share => {
    cursor += Math.max(0, total - shares.length) * share;
    const next = Math.round(cursor);
    const width = 1 + next - taken;
    taken = next;
    return width;
  });
}

function widthForTable(table: HTMLTableElement, available: number, fallback: number) {
  const css = table.style.width;
  const n = Number.parseFloat(css);
  const requested = css.endsWith('%') ? available * n / 100 : css.endsWith('pt') ? n * 20
    : css.endsWith('px') ? n * 15 : fallback;
  return Math.round(Math.min(available, requested || fallback));
}

function patchWidths(source: Element, table: HTMLTableElement, count: number, changedWidth: boolean, available: number) {
  const props = property(source, 'tblPr', () => true);
  const grid = property(source, 'tblGrid', el => !named(el, 'tblPr'));
  const cols = Array.from(grid.children).filter(el => named(el, 'gridCol'));
  const tableWidth = child(props, 'tblW');
  const gridWidth = cols.reduce((n, item) => n + (Number(val(item, 'w')) || 0), 0);
  const currentWidth = gridWidth || (val(tableWidth, 'type') === 'dxa' ? Number(val(tableWidth, 'w')) : 0) || available;
  const total = Math.max(count, changedWidth ? widthForTable(table, available, currentWidth) : currentWidth);
  const widths = wordColumnTwips(wordTableWidths(table, count), total);
  const widthLater = ['jc', 'tblCellSpacing', 'tblInd', 'tblBorders', 'shd', 'tblLayout', 'tblCellMar', 'tblLook', 'tblCaption', 'tblDescription', 'tblPrChange'];
  const width = property(props, 'tblW', el => widthLater.includes(el.localName));
  set(width, 'w', total);
  set(width, 'type', 'dxa');
  const layoutLater = ['tblCellMar', 'tblLook', 'tblCaption', 'tblDescription', 'tblPrChange'];
  set(property(props, 'tblLayout', el => layoutLater.includes(el.localName)), 'type', 'fixed');
  cols.slice(count).forEach(col => col.remove());
  for (const [i, width] of widths.entries()) {
    const col = cols[i] || grid.insertBefore(grid.ownerDocument.createElementNS(ns, 'w:gridCol'), child(grid, 'tblGridChange') || null);
    set(col, 'w', width);
  }
  for (const row of Array.from(source.children).filter(el => named(el, 'tr'))) {
    let col = Number(val(child(child(row, 'trPr'), 'gridBefore'), 'val')) || 0;
    for (const cell of Array.from(row.children).filter(el => named(el, 'tc'))) {
      const props = property(cell, 'tcPr', () => true);
      const span = Number(val(child(props, 'gridSpan'), 'val')) || 1;
      const size = widths.slice(col, col + span).reduce((a, b) => a + b, 0);
      if (!size) return false;
      const width = property(props, 'tcW', el => !named(el, 'cnfStyle'));
      set(width, 'w', size);
      set(width, 'type', 'dxa');
      col += span;
    }
  }
  return true;
}

function tableCols(table: HTMLTableElement) {
  return Array.from(table.querySelectorAll(':scope > colgroup'));
}

export function patchWordDocxTables(doc: XMLDocument, before: HTMLElement, after: HTMLElement, layout: WordPageLayout) {
  const selector = 'table[' + wordTableSource + ']';
  const current = new Map(Array.from(after.querySelectorAll<HTMLTableElement>(selector), el => [el.getAttribute(wordTableSource), el]));
  const sources = Array.from(doc.getElementsByTagNameNS(ns, 'tbl'));
  for (const original of Array.from(before.querySelectorAll<HTMLTableElement>(selector)).reverse()) {
    const id = original.getAttribute(wordTableSource);
    const table = current.get(id);
    const xml = sources[Number(id)];
    if (!table || !xml) continue;
    const headers = original.tHead?.rows.length || 0;
    const headerCount = table.tHead?.rows.length || 0;
    const originalCols = tableCols(original);
    const newCols = tableCols(table);
    const sameCols = originalCols.length === newCols.length && originalCols.every((col, i) => col.isEqualNode(newCols[i]));
    const resized = original.style.width !== table.style.width;
    if (sameCols && !resized && headers === headerCount) continue;
    const model = readWordTable(table);
    const old = readWordTable(original);
    const originalRows = Array.from(xml.children).filter(el => named(el, 'tr'));
    if (model.columnCount !== old.columnCount || model.rows.length !== old.rows.length || originalRows.length !== model.rows.length)
      return false;
    if (headers !== headerCount) {
      originalRows.forEach((row, i) => {
        const props = child(row, 'trPr');
        if (i >= headerCount) child(props, 'tblHeader')?.remove();
        else {
          const trPr = props || property(row, 'trPr', el => !named(el, 'tblPrEx'));
          const header = property(trPr, 'tblHeader', el => ['tblCellSpacing', 'jc', 'hidden', 'ins', 'del', 'trPrChange'].includes(el.localName));
          set(header, 'val', 1);
        }
      });
      setWordTableHeaderRows(model, headers);
    }
    if (!sameCols || resized) {
      const otherStyle = (node: HTMLElement) => {
        const copy = node.cloneNode() as HTMLElement;
        copy.style.removeProperty('width');
        copy.style.removeProperty('max-width');
        return copy.style.cssText;
      };
      if (otherStyle(original) !== otherStyle(table)) return false;
      const section = table.closest<HTMLElement>('div[data-word-section]');
      const page = section ? JSON.parse(section.dataset.wordSection!) as WordPageLayout : layout;
      const available = page.width - page.margins.left - page.margins.right;
      if (!patchWidths(xml, table, model.columnCount, resized, available)) return false;
      newCols.forEach(col => col.remove());
      const first = table.firstChild;
      for (const col of originalCols) table.insertBefore(col.cloneNode(true), first);
      table.style.width = original.style.width;
      table.style.maxWidth = original.style.maxWidth;
      // The sanitizer emits compact declarations, whereas assigning to CSSStyle
      // yields a different whitespace representation. Keep the original attribute.
      if (original.hasAttribute('style')) table.setAttribute('style', original.getAttribute('style')!);
      else table.removeAttribute('style');
    }
  }
  return true;
}
