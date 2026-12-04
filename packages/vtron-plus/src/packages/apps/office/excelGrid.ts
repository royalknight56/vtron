import type { Merge } from './excelModel';

export const rowHeaderWidth = 52;
export const columnHeaderHeight = 26;
// Keep native scroll tracks below browser layout limits, regardless of zoom and custom row heights.
const maxPhysicalScroll = 4_000_000;
const overscan = 64;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function lowerBound(sorted: number[], value: number) {
  let low = 0, high = sorted.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (sorted[middle] < value) low = middle + 1;
    else high = middle;
  }
  return low;
}

// Prefix sums over changed dimensions keep the storage independent of the sheet's default rows and columns.
export function createGridAxis(count: number, defaultSize: number, overrides?: Record<number, number>, hidden = new Set<number>()) {
  const hiddenIndices = Array.from(hidden).filter(index => index >= 0 && index < count).sort((a, b) => a - b);
  const deltas = new Map(hiddenIndices.map(index => [index, -defaultSize]));
  for (const [key, size] of Object.entries(overrides || {})) {
    const index = Number(key);
    if (index >= 0 && index < count && size > 0 && !hidden.has(index)) deltas.set(index, size - defaultSize);
  }
  const points = [...deltas.keys()].sort((a, b) => a - b);
  const prefix = [0];
  for (const index of points) prefix.push(prefix[prefix.length - 1] + deltas.get(index)!);
  const offset = (index: number) => index * defaultSize + prefix[lowerBound(points, index)];
  const rank = (index: number) => index - lowerBound(hiddenIndices, index);
  const visibleCount = rank(count);
  function atRank(index: number) {
    if (index < 0) return -1;
    if (index >= visibleCount) return count;
    if (!hiddenIndices.length) return index;
    let low = index, high = Math.min(count, index + hiddenIndices.length + 1);
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (rank(middle + 1) <= index) low = middle + 1;
      else high = middle;
    }
    return low;
  }
  function atPixel(pixel: number) {
    if (pixel >= offset(count)) return count;
    let low = 0, high = count;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (offset(middle + 1) <= pixel) low = middle + 1;
      else high = middle;
    }
    return low;
  }
  const next = (index: number, direction: number) => atRank(direction > 0 ? rank(index + 1) : rank(index) - 1);
  return { count, offset, atPixel, atRank, rank, visibleCount, next };
}

type GridAxis = ReturnType<typeof createGridAxis>;

export function projectScroll(axis: GridAxis, viewport: number, header: number, zoom: number) {
  const scrollable = Math.max(0, axis.offset(axis.count) - Math.max(0, viewport / zoom - header));
  const physical = Math.min(maxPhysicalScroll, Math.ceil(scrollable * zoom));
  return {
    total: viewport + physical,
    compressed: physical < scrollable * zoom,
    logical: (value: number) => physical ? value * scrollable / physical : 0,
    physical: (value: number) => scrollable ? clamp(value, 0, scrollable) * physical / scrollable : 0,
  };
}

interface Band {
  frozen: boolean;
  start: number;
  length: number;
  contentOffset: number;
  from: number;
  to: number;
  visible: number[];
}

function frozenCount(axis: GridAxis, frozen: number, available: number) {
  // A narrow window must always retain space to reach cells beyond the frozen panes.
  return Math.min(frozen, axis.atPixel(Math.max(0, available * 0.8)));
}

export function gridBands(axis: GridAxis, frozen: number, scroll: number, viewport: number, header: number): Band[] {
  const available = Math.max(0, viewport - header);
  if (!available) return [];
  const split = frozenCount(axis, frozen, available), splitSize = axis.offset(split);
  const bands: Band[] = [];
  function add(frozen: boolean, start: number, length: number, contentOffset: number, first: number, end: number) {
    if (length <= 0 || end <= first) return;
    const from = Math.max(first, axis.atPixel(Math.max(0, contentOffset - overscan)));
    const to = Math.min(end, axis.atPixel(contentOffset + length + overscan) + 1);
    const visible: number[] = [];
    for (let index = axis.atRank(axis.rank(from)); index < to; index = axis.next(index, 1)) visible.push(index);
    bands.push({ frozen, start, length, contentOffset, from, to, visible });
  }
  add(true, header, splitSize, 0, 0, split);
  add(false, header + splitSize, available - splitSize, scroll + splitSize, split, axis.count);
  return bands;
}

export function revealGridIndex(axis: GridAxis, index: number, frozen: number, scroll: number, viewport: number, header: number) {
  const available = Math.max(0, viewport - header), split = frozenCount(axis, frozen, available);
  if (index < split || index >= axis.count) return scroll;
  const splitSize = axis.offset(split), width = available - splitSize;
  const from = axis.offset(index), to = axis.offset(index + 1);
  const start = scroll + splitSize;
  if (from >= start && to <= start + width) return scroll;
  // Center far-away selections so rounding the projected thumb does not clip the active cell.
  if (to < start - width || from > start + width * 2) return from - splitSize - width / 2;
  const edgePadding = Math.min(width / 3, to - from);
  return from < start ? from - splitSize - edgePadding : Math.min(from, to - width + edgePadding) - splitSize;
}

interface GridCell { r: number; c: number; top: number; left: number; width: number; height: number; merge?: Merge }
export function paneRows(rows: GridAxis, cols: GridAxis, y: Band, x: Band, merges: Merge[]) {
  const areas = merges.filter(area => area.r < y.to && area.er >= y.from && area.c < x.to && area.ec >= x.from);
  const groups = new Map<number, GridCell[]>();
  function append(r: number, c: number, top: number, left: number, bottom: number, right: number, merge?: Merge) {
    if (bottom <= top || right <= left) return;
    const row = Math.max(r, y.from);
    const cell = { r, c, top: top - y.contentOffset, left: left - x.contentOffset, height: bottom - top, width: right - left, merge };
    const cells = groups.get(row);
    if (cells) cells.push(cell);
    else groups.set(row, [cell]);
  }
  for (const r of y.visible) for (const c of x.visible) {
    if (areas.some(area => r >= area.r && r <= area.er && c >= area.c && c <= area.ec)) continue;
    append(r, c, rows.offset(r), cols.offset(c), rows.offset(r + 1), cols.offset(c + 1));
  }
  // Render just the piece of each merge this pane can display, even if its anchor is far outside the viewport.
  for (const merge of areas) {
    const top = Math.max(rows.offset(merge.r), y.contentOffset);
    const left = Math.max(cols.offset(merge.c), x.contentOffset);
    const bottom = Math.min(rows.offset(merge.er + 1), y.contentOffset + y.length);
    const right = Math.min(cols.offset(merge.ec + 1), x.contentOffset + x.length);
    append(merge.r, merge.c, top, left, bottom, right, merge);
  }
  return [...groups].sort(([a], [b]) => a - b).map(([row, cells]) => ({
    row, cells: cells.sort((a, b) => a.left - b.left),
  }));
}
