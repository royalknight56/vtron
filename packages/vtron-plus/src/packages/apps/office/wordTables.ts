export interface WordTableCell {
  cell: HTMLTableCellElement;
  row: number;
  column: number;
  rowSpan: number;
  columnSpan: number;
}

export interface WordTableRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export const wordTableColumnLimit = 100;

export function readWordTable(table: HTMLTableElement) {
  const rows = Array.from(table.rows);
  const grid: (WordTableCell | undefined)[][] = rows.map(() => []);
  const cells: WordTableCell[] = [];
  const byCell = new Map<HTMLTableCellElement, WordTableCell>();
  let columnCount = 0;
  rows.forEach((row, r) => {
    let column = 0;
    for (const cell of Array.from(row.cells)) {
      const columnSpan = Math.min(wordTableColumnLimit, cell.colSpan);
      for (; grid[r].slice(column, column + columnSpan).some(Boolean); column++) { /* skip occupied spans */ }
      const rowSpan = Math.min(rows.length - r, cell.rowSpan || rows.length);
      const item = { cell, row: r, column, rowSpan, columnSpan };
      cells.push(item);
      byCell.set(cell, item);
      for (let i = r; i < r + rowSpan; i++)
        for (let j = column; j < column + columnSpan; j++) grid[i][j] = item;
      column += columnSpan;
      columnCount = Math.max(columnCount, column);
    }
  });
  return { table, rows, grid, cells, byCell, columnCount };
}
type Table = ReturnType<typeof readWordTable>;

export function wordCellRect(cell: WordTableCell): WordTableRect {
  return { top: cell.row, bottom: cell.row + cell.rowSpan, left: cell.column, right: cell.column + cell.columnSpan };
}

export function wordTableSelection(table: Table, anchor: HTMLTableCellElement, focus: HTMLTableCellElement) {
  const a = table.byCell.get(anchor), b = table.byCell.get(focus);
  if (!a || !b) return;
  const first = wordCellRect(a), last = wordCellRect(b);
  return {
    top: Math.min(first.top, last.top), bottom: Math.max(first.bottom, last.bottom),
    left: Math.min(first.left, last.left), right: Math.max(first.right, last.right),
  };
}

export function wordSelectedCells(table: Table, rect: WordTableRect) {
  const selected = new Set<WordTableCell>();
  for (let r = rect.top; r < rect.bottom; r++) {
    for (let c = rect.left; c < rect.right; c++) {
      const cell = table.grid[r]?.[c];
      if (cell) selected.add(cell);
    }
  }
  return Array.from(selected).sort((a, b) => a.row - b.row || a.column - b.column);
}

function blankCell(doc: Document, template?: HTMLTableCellElement) {
  const cell = doc.createElement(template?.tagName === 'TH' ? 'th' : 'td');
  cell.innerHTML = '<p><br></p>';
  if (template) cell.style.cssText = template.style.cssText;
  return cell;
}

function emptyCell(cell: HTMLTableCellElement) {
  return !cell.textContent?.trim() && !cell.querySelector('img,table,[data-word-note],[data-word-comment],[data-word-change]');
}

export function wordTableWidths(table: HTMLTableElement, count: number) {
  const cols = Array.from(table.querySelectorAll<HTMLTableColElement>(':scope > colgroup > col'));
  const widths = cols.flatMap(col => {
    const width = col.style.width.endsWith('%') ? Number.parseFloat(col.style.width) : 0;
    return Array<number>(Math.min(wordTableColumnLimit, col.span)).fill(width);
  });
  if (widths.length === count && widths.every(width => width > 0)) {
    const total = widths.reduce((a, b) => a + b, 0);
    return widths.map(width => width / total);
  }
  return Array.from({ length: count }, () => 1 / count);
}

export function setWordTableWidths(table: HTMLTableElement, widths: number[]) {
  const doc = table.ownerDocument;
  const total = widths.reduce((sum, width) => sum + width, 0);
  if (!widths.length || total <= 0) return;
  table.querySelectorAll(':scope > colgroup').forEach(group => group.remove());
  const group = doc.createElement('colgroup');
  for (const width of widths) {
    const col = doc.createElement('col');
    col.style.width = (width / total * 100).toFixed(5) + '%';
    group.append(col);
  }
  table.insertBefore(group, Array.from(table.children).find(child => child.tagName !== 'CAPTION') || null);
}

function applyGrid(table: Table) {
  // Rebuild only row children. Row groups and the cells themselves keep their
  // content and attributes, even when a vertically merged cell changes origin.
  const rows: WordTableCell[][] = table.rows.map(() => []);
  const occupied: boolean[][] = table.rows.map(() => []);
  for (const item of table.cells) {
    rows[item.row].push(item);
    for (let r = item.row; r < item.row + item.rowSpan; r++)
      for (let c = item.column; c < item.column + item.columnSpan; c++) occupied[r][c] = true;
  }
  for (const [r, row] of table.rows.entries()) {
    for (let c = 0; c < table.columnCount; c++) {
      if (occupied[r][c]) continue;
      const template = table.grid[Math.min(r, table.grid.length - 1)]?.[c]?.cell;
      rows[r].push({ cell: blankCell(row.ownerDocument, template), row: r, column: c, rowSpan: 1, columnSpan: 1 });
    }
    row.replaceChildren(...rows[r].sort((a, b) => a.column - b.column).map(item => {
      if (item.rowSpan > 1) item.cell.rowSpan = item.rowSpan;
      else item.cell.removeAttribute('rowspan');
      if (item.columnSpan > 1) item.cell.colSpan = item.columnSpan;
      else item.cell.removeAttribute('colspan');
      return item.cell;
    }));
  }
}

export function mergeWordTableCells(table: Table, rect: WordTableRect) {
  const selected = wordSelectedCells(table, rect);
  const area = (rect.bottom - rect.top) * (rect.right - rect.left);
  const covered = selected.reduce((n, cell) => n + cell.rowSpan * cell.columnSpan, 0);
  if (selected.length < 2 || covered !== area || selected.some(cell =>
    cell.row < rect.top || cell.column < rect.left || cell.row + cell.rowSpan > rect.bottom || cell.column + cell.columnSpan > rect.right
  )) throw new Error('请选择完整的矩形单元格区域');
  if (table.rows[rect.top].parentElement !== table.rows[rect.bottom - 1].parentElement)
    throw new Error('合并区域不能跨越重复标题行与正文');
  const [first, ...rest] = selected;
  if (emptyCell(first.cell)) first.cell.replaceChildren();
  for (const item of rest) {
    if (!emptyCell(item.cell)) {
      // HTML cells may contain loose text from paste, so give it its own paragraph.
      if (item.cell.querySelector(':scope > :is(p,div,table,h1,h2,h3,h4,h5,h6,ul,ol,blockquote)'))
        first.cell.append(...Array.from(item.cell.childNodes));
      else {
        const paragraph = first.cell.ownerDocument.createElement('p');
        paragraph.append(...Array.from(item.cell.childNodes));
        first.cell.append(paragraph);
      }
    }
  }
  if (!first.cell.hasChildNodes()) first.cell.innerHTML = '<p><br></p>';
  first.rowSpan = rect.bottom - rect.top;
  first.columnSpan = rect.right - rect.left;
  const removed = new Set(rest);
  table.cells = table.cells.filter(cell => !removed.has(cell));
  applyGrid(table);
}

type Axis = 'row' | 'column';

export function insertWordTableAxis(table: Table, axis: Axis, at: number, count: number) {
  const isRow = axis === 'row';
  const length = isRow ? table.rows.length : table.columnCount;
  if (!isRow && length + count > wordTableColumnLimit) throw new Error('表格最多支持 100 列');
  const span = isRow ? 'rowSpan' : 'columnSpan';
  for (const item of table.cells) {
    if (item[axis] >= at) item[axis] += count;
    else if (item[axis] + item[span] > at) item[span] += count;
  }
  if (isRow) {
    const reference = table.rows[at];
    const parent = reference?.parentElement || table.table.tBodies[table.table.tBodies.length - 1] || table.table.createTBody();
    const inserted = Array.from({ length: count }, () => parent.insertBefore(table.table.ownerDocument.createElement('tr'), reference || null));
    table.rows.splice(at, 0, ...inserted);
    if (at === length) {
      // Preserve the last row's horizontal cell layout when appending with Tab.
      const templates = new Set(table.grid[length - 1]?.filter((item): item is WordTableCell => !!item));
      for (let r = at; r < at + count; r++) {
        for (const template of templates) {
          const cell = blankCell(table.table.ownerDocument, template.cell);
          table.cells.push({ cell, row: r, column: template.column, rowSpan: 1, columnSpan: template.columnSpan });
        }
      }
    }
  } else {
    const widths = wordTableWidths(table.table, length);
    const next = widths[Math.min(at, length - 1)] || 1 / length;
    widths.splice(at, 0, ...Array<number>(count).fill(next));
    table.columnCount += count;
    setWordTableWidths(table.table, widths);
  }
  applyGrid(table);
}

export function deleteWordTableAxis(table: Table, axis: Axis, start: number, end: number) {
  const span = axis === 'row' ? 'rowSpan' : 'columnSpan';
  table.cells = table.cells.filter(item => {
    const overlap = Math.max(0, Math.min(end, item[axis] + item[span]) - Math.max(start, item[axis]));
    item[span] -= overlap;
    if (item[axis] >= start) item[axis] = Math.max(start, item[axis] - (end - start));
    return item[span] > 0;
  });
  if (axis === 'row') {
    for (const row of table.rows.splice(start, end - start)) row.remove();
    if (table.table.tHead && !table.table.tHead.rows.length) table.table.tHead.remove();
  } else {
    const widths = wordTableWidths(table.table, table.columnCount);
    widths.splice(start, end - start);
    table.columnCount = widths.length;
    setWordTableWidths(table.table, widths);
  }
  applyGrid(table);
}

function cutAxis(widths: number[], start: number, length: number, segments: number) {
  const ends = [0];
  widths.forEach(width => ends.push(ends[ends.length - 1] + width));
  const size = ends[start + length] - ends[start];
  const points = Array.from({ length: segments + 1 }, (_, i) => ends[start] + i * size / segments);
  const epsilon = Math.max(ends[ends.length - 1], 1) * 1e-7;
  const combined = [...ends];
  for (const point of points)
    if (!ends.some(value => Math.abs(value - point) < epsilon)) combined.push(point);
  combined.sort((a, b) => a - b);
  const index = (value: number) => combined.findIndex(point => Math.abs(point - value) < epsilon);
  return {
    old: ends.map(index), split: points.map(index),
    widths: combined.slice(1).map((value, i) => value - combined[i]),
  };
}

export function splitWordTableCell(table: Table, cell: HTMLTableCellElement, rows: number, columns: number) {
  const item = table.byCell.get(cell);
  if (!item || (rows === 1 && columns === 1 && item.rowSpan === 1 && item.columnSpan === 1)) return;
  const y = cutAxis(Array<number>(table.rows.length).fill(1), item.row, item.rowSpan, rows);
  const x = cutAxis(wordTableWidths(table.table, table.columnCount), item.column, item.columnSpan, columns);
  if (x.widths.length > wordTableColumnLimit) throw new Error('表格最多支持 100 列');
  for (const entry of table.cells) {
    entry.rowSpan = y.old[entry.row + entry.rowSpan] - y.old[entry.row];
    entry.columnSpan = x.old[entry.column + entry.columnSpan] - x.old[entry.column];
    entry.row = y.old[entry.row];
    entry.column = x.old[entry.column];
  }
  table.rows = table.rows.flatMap((row, i) => {
    const added = Array.from({ length: y.old[i + 1] - y.old[i] - 1 }, () => row.ownerDocument.createElement('tr'));
    row.after(...added);
    return [row, ...added];
  });
  table.columnCount = x.widths.length;
  setWordTableWidths(table.table, x.widths);
  table.cells = table.cells.filter(candidate => candidate !== item);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      table.cells.push({
        cell: r === 0 && c === 0 ? cell : blankCell(cell.ownerDocument, cell),
        row: y.split[r], column: x.split[c],
        rowSpan: y.split[r + 1] - y.split[r], columnSpan: x.split[c + 1] - x.split[c],
      });
    }
  }
  applyGrid(table);
}

export function setWordTableHeaderRows(table: Table, count: number) {
  if (table.cells.some(item => item.row < count && item.row + item.rowSpan > count))
    throw new Error('有合并单元格跨过标题行边界，请先拆分或选择更多标题行');
  const body = table.table.tBodies[0] || table.table.createTBody();
  if (count) {
    const head = table.table.tHead || table.table.createTHead();
    head.append(...table.rows.slice(0, count));
  }
  body.prepend(...table.rows.slice(count).filter(row => row.parentElement === table.table.tHead));
  if (!count) table.table.tHead?.remove();
}
