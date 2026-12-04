<template>
  <svg
    class="ribbon-icon"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.65"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <path :d="paths[name]" />
    <path v-if="accents[name]" class="ribbon-icon-accent" :d="accents[name]" />
    <path v-if="name === 'fill-color' || name === 'font-color'" class="ribbon-icon-swatch" d="M4 21h16" />
  </svg>
</template>

<script setup lang="ts">
defineProps<{ name: string }>();

const grid = 'M3 4h18v16H3z';
const rows = 'M3 9.5h18M3 14.5h18';
const columns = 'M9 4v16m6-16v16';
const smallGrid = 'M3 5h12v14H3zm4 0v14m4-14v14M3 10h12m-12 4h12';
const sheet = 'M5 3h10l4 4v14H5zm9 0v5h5';
const funnel = 'M3 4h18v2l-7 7v6l-4 2v-8L3 6z';
const plus = 'M20 8v8M17 12h6';
const minus = 'M16 12h7';

const paths: Record<string, string> = {
  save: 'M4 3h13l3 3v15H4zm3 0v6h9V3M7 21v-8h10v8',
  undo: 'M8 5 3 10l5 5m-5-5h11a5 5 0 0 1 5 5v3',
  redo: 'm16 5 5 5-5 5m5-5H10a5 5 0 0 0-5 5v3',
  paste: 'M8 5H5v16h14V5h-3M8 3h8v5H8z',
  cut: 'M8 15 19 4M9.2 9 19 19M7 10a3 3 0 1 1 0-6 3 3 0 0 1 0 6m0 10a3 3 0 1 1 0-6 3 3 0 0 1 0 6',
  copy: 'M8 8h12v13H8zM16 8V3H4v13h4',
  'paste-values': 'M8 5H5v16h14V5h-3M8 3h8v5H8zM8 12l2-1v6m3-5c2-2 4 0 2 2l-2 3h3',
  clear: 'm4 13 9-9 7 7-9 9H8l-4-4zm4-4 7 7m-4 4h9',
  bold: 'M7 5h6a4 4 0 0 1 0 8H7zm0 8h7a3 3 0 0 1 0 6H7z',
  italic: 'M11 5h8M5 19h8m-4 0 6-14',
  underline: 'M6 5v7a6 6 0 0 0 12 0V5M5 21h14',
  'fill-color': 'M7 4l8 8m2-5 3 3-8 8-6-6 8-8zM3 11h16',
  'font-color': 'M6 17 11 4h2l5 13m-9.8-5h7.6',
  border: grid + rows + columns,
  'align-left': 'M4 5h16M4 10h10M4 15h16M4 20h10',
  'align-center': 'M4 5h16M7 10h10M4 15h16M7 20h10',
  'align-right': 'M4 5h16m-10 5h10M4 15h16m-10 5h10',
  wrap: 'M4 5h16M4 10h12a4 4 0 0 1 0 8h-4m3-3-3 3 3 3M4 15h4',
  merge: 'M3 5h18v14H3zM3 9h4m10 0h4M3 15h4m10 0h4M7 5v4m10-4v4M7 15v4m10-4v4',
  currency: 'm6 5 6 7 6-7M12 12v8M7 13h10M7 16h10',
  percent: 'M5 19 19 5M8 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0m12 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  thousands: 'M12 9c2-2 3-1 3 1 0 3-2 6-4 7',
  'decimals-increase': 'M4 20h.01M8 17a2.5 3 0 1 1 5 0 2.5 3 0 1 1-5 0m8 0a2.5 3 0 1 1 5 0 2.5 3 0 1 1-5 0',
  'decimals-decrease': 'M6 20h.01M10 17a2.5 3 0 1 1 5 0 2.5 3 0 1 1-5 0',
  sum: 'M18 4H6l7 8-7 8h12',
  search: 'M11 17a6 6 0 1 1 0-12 6 6 0 0 1 0 12m4.2-1.8 4.8 4.8',
  'sort-asc': 'M3 11 6 4l3 7M4 9h4M3 16h6l-6 5h6',
  'sort-desc': 'M3 4h6l-6 7h6m-6 10 3-7 3 7m-5-2h4',
  sort: 'M3 5h4m-4 5h6m-6 5h8m-8 5h10',
  'conditional-format': 'M3 4h18v16H3zm0 5h18M10 9v11M3 14.5h7',
  'fill-down': smallGrid,
  'fill-right': 'M4 3h16v12H4zm5 0v12m6-12v12M4 7h16M4 11h16',
  'hide-sheet': sheet + 'M8 11h8m-8 4h5',
  'show-sheet': sheet + 'M8 11h8m-8 4h5',
  'insert-row': 'M3 5h11v14H3zm0 5h11m-11 4h11M8 5v5m0 4v5',
  'insert-column': 'M3 5h11v14H3zm5 0v14M3 10h5m-5 4h5',
  'delete-row': 'M3 5h11v14H3zm0 5h11m-11 4h11M8 5v5m0 4v5',
  'delete-column': 'M3 5h11v14H3zm5 0v14M3 10h5m-5 4h5',
  table: grid + rows + 'M9 9.5V20m6-10.5V20',
  'new-sheet': 'M5 3h10l4 4v6m-5-10v5h5m-7 13H5V3',
  'duplicate-sheet': 'M9 6h9l3 3v12H9zM16 6V3H4v14h5m8-11v4h4M12 13h6m-6 4h6',
  link: 'M10 8l3-3a4 4 0 0 1 6 6l-3 3m-2 2-3 3a4 4 0 0 1-6-6l3-3m1 5 6-6',
  unlink: 'M13 5a4 4 0 0 1 6 6l-2 2m-6 6a4 4 0 0 1-6-6l2-2',
  chart: 'M3 4v16h18',
  pivot: 'M3 4h18v16H3zM3 9h18M9 4v16',
  'select-table': grid + rows + columns,
  'convert-range': 'M3 4h18v16H3zM3 9h18m-18 6h18M9 4v16m6-16v16',
  average: 'M3 19h18M6 16v-5m6 5V6m6 10V9',
  count: 'M8 4 6 20m12-16-2 16M4 9h16m-16 6h16',
  min: 'M3 19h18M6 16V8m6 8v-3m6 3V5',
  max: 'M3 19h18M6 16v-5m6 5v-4m6 4V5',
  if: 'M12 3 6 9l6 6 6-6zm0 12v3H5v3m7-3h7v3',
  formula: 'M4 20c3 0 2-3 3-7l1-5c.5-2.5 2-4 5-3M5 11h7m2 2 6 7m0-7-6 7',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M9.5 9a2.5 2.5 0 1 1 3.9 2.1c-1.2.7-1.4 1.2-1.4 2.4M12 17h.01',
  filter: funnel,
  'clear-filter': 'M3 4h18v2l-5 5m-4 3v5l-3 2v-8L3 6z',
  'remove-duplicates': 'M3 4h11v16H3zm3 5h5m-5 4h5m-5 4h5m6-11h3v6',
  validation: 'M4 5h16v14H4zm0 7h6',
  import: 'M4 13v7h16v-7m-13 0H4m16 0h-3',
  export: 'M4 13v7h16v-7m-13 0H4m16 0h-3',
  freeze: grid + 'M3 9h18M9 4v16',
  'freeze-row': grid + 'M3 9h18M9 9v11m6-11v11',
  'freeze-column': grid + 'M9 4v16m0-10h12m-12 5h12',
  unfreeze: 'M3 4h18v5M3 4v16h7m-7-9h11M10 4v10',
  zoom: 'M11 17a6 6 0 1 1 0-12 6 6 0 0 1 0 12m4.2-1.8 4.8 4.8M8 11h6m-3-3v6',
  'column-width': 'M4 4v16M20 4v16',
  'row-height': 'M4 4h16M4 20h16',
  'page-settings': sheet + 'M8 11h8v6H8z',
  print: 'M7 8V3h10v5M7 17H4V8h16v9h-3M7 14h10v7H7zm9-3h1',
  cancel: 'M6 6l12 12m0-12L6 18',
  confirm: 'm5 12 5 5L19 7',
};

const accents: Record<string, string> = {
  paste: 'M8 12h8m-8 4h6',
  merge: 'M5.5 12H11m-2-2 2 2-2 2M18.5 12H13m2-2-2 2 2 2',
  'decimals-increase': 'M18 6H7m4-4L7 6l4 4',
  'decimals-decrease': 'M7 6h11m-4-4 4 4-4 4',
  'sort-asc': 'M17 4v16m-4-4 4 4 4-4',
  'sort-desc': 'M17 4v16m-4-4 4 4 4-4',
  sort: 'M18 20V5m-4 4 4-4 4 4',
  'conditional-format': 'M13 15h2v2h-2zm4-3h2v5h-2z',
  'fill-down': 'M19 6v11m-3-3 3 3 3-3',
  'fill-right': 'M6 19h12m-3-3 3 3-3 3',
  'hide-sheet': 'M8 20l9-11',
  'show-sheet': 'M8 18s2-3.5 5-3.5 5 3.5 5 3.5-2 3.5-5 3.5S8 18 8 18zm5 0h.01',
  'insert-row': 'M3 12h11' + plus,
  'insert-column': 'M10.5 5v14' + plus,
  'delete-row': 'M3 12h11' + minus,
  'delete-column': 'M10.5 5v14' + minus,
  'new-sheet': 'M18 13v8m-4-4h8',
  unlink: 'm5 4 2 3m-3 1 3 1m12 11-2-3m3-1-3-1',
  chart: 'M7 17v-5m5 5V7m5 10v-7',
  pivot: 'm11 17 5-5m-1 0h2v3',
  'select-table': 'M9 9.5h6v5H9z',
  'convert-range': 'm16 13 4 2-4 2',
  average: 'M4 10h16',
  min: 'm10 9 2 2 2-2',
  max: 'm16 8 2-3 2 3',
  'clear-filter': 'm16 15 5 5m0-5-5 5',
  'remove-duplicates': 'm17 16 4 4m0-4-4 4',
  validation: 'm12 12 2 2 3-4',
  import: 'M12 3v11m-4-4 4 4 4-4',
  export: 'M12 14V3M8 7l4-4 4 4',
  freeze: 'M3 9h18M9 4v16',
  'freeze-row': 'M3 9h18',
  'freeze-column': 'M9 4v16',
  unfreeze: 'm15 15 5 5m0-5-5 5',
  'column-width': 'M6 12h12m-9-3-3 3 3 3m6-6 3 3-3 3',
  'row-height': 'M12 6v12m-3-9 3-3 3 3m-6 6 3 3 3-3',
};
</script>

<style scoped>
.ribbon-icon {
  width: var(--ribbon-icon-size, 16px);
  height: var(--ribbon-icon-size, 16px);
  display: inline-block;
  flex: none;
  vertical-align: middle;
  pointer-events: none;
}
.ribbon-icon-accent {
  stroke: var(--ribbon-icon-accent, currentColor);
}
.ribbon-icon-swatch {
  stroke: var(--ribbon-icon-swatch, currentColor);
  stroke-width: 2.5;
}
</style>
