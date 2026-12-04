<template>
  <section class="pivot-sheet" aria-label="数据透视表" @keydown.stop>
    <header><button type="button" @click="emit('edit')">配置字段</button></header>
    <div class="pivot-body">
      <aside v-if="view.slicer" class="slicer" :aria-label="`${view.slicer.label}切片器`">
        <div class="slicer-heading">
          <strong>{{ view.slicer.label }}</strong>
          <button type="button" :disabled="!selected" @click="emit('filter', undefined)">清除</button>
        </div>
        <div class="slicer-items">
          <button v-for="item in view.slicer.choices" :key="item.key" type="button"
            :aria-pressed="checked(item.key)" @click="toggle(item.key)">
            {{ item.label }}
          </button>
        </div>
      </aside>
      <div class="pivot-data">
        <p v-if="view.error" role="alert">{{ view.error }}</p>
        <template v-else>
          <table>
            <thead><tr><th v-for="(heading, index) in view.headings" :key="index" scope="col">{{ heading }}</th></tr></thead>
            <tbody>
              <tr v-for="(row, index) in view.rows" :key="index"
                :class="{ total: view.hasTotals && index === view.rows.length - 1 }">
                <th scope="row">{{ row[0] }}</th>
                <td v-for="(value, cell) in row.slice(1)" :key="cell">
                  {{ typeof value === 'number' ? format.format(value) : value }}
                </td>
              </tr>
            </tbody>
          </table>
          <p v-if="!view.rows.length">没有匹配的数据</p>
        </template>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import type { PivotView } from './excelPivot';
const props = defineProps<{ view: PivotView; selected?: string[] }>();
const emit = defineEmits<{ (e: 'edit'): void; (e: 'filter', values: string[] | undefined): void }>();
const format = new Intl.NumberFormat(undefined, { maximumFractionDigits: 10 });
const checked = (key: string) => props.selected === undefined || props.selected.includes(key);
function toggle(key: string) {
  const choices = props.view.slicer!.choices;
  // The first click on an unfiltered slicer selects one value. Later clicks add or remove values.
  const selected = new Set(props.selected ?? []);
  if (selected.has(key)) selected.delete(key);
  else selected.add(key);
  emit('filter', choices.every(item => selected.has(item.key)) ? undefined : [...selected]);
}
</script>

<style scoped>
.pivot-sheet { flex: 1; min-height: 0; min-width: 0; display: flex; flex-direction: column; background: #fff; color: #252b27; }
header { display: flex; padding: 5px 10px; background: #f5f7f5; border-bottom: 1px solid #d7ded9; }
button { background: #fff; border: 1px solid #bac7be; color: inherit; border-radius: 3px; padding: 3px 8px; font: inherit; cursor: pointer; }
button:disabled { opacity: 0.55; cursor: default; }
.pivot-body { flex: 1; min-height: 0; min-width: 0; display: flex; }
.pivot-data { flex: 1; min-width: 0; overflow: auto; }
.pivot-data p { padding-inline: 12px; }
.slicer { flex: 0 0 min(170px, 30%); display: flex; flex-direction: column; min-height: 0; border-right: 1px solid #cfdbd2; background: #f8faf8; }
.slicer-heading { display: flex; gap: 6px; padding: 7px; justify-content: space-between; align-items: center; }
.slicer-items { overflow-y: auto; min-height: 0; display: grid; grid-auto-rows: min-content; gap: 4px; padding: 6px; }
.slicer-items button { text-align: left; overflow-wrap: anywhere; }
.slicer-items button[aria-pressed=true] { background: #dbeee2; border-color: #8db69c; }
table { border-collapse: collapse; min-width: 260px; font-variant-numeric: tabular-nums; }
td, th { border: 1px solid #d9e1db; padding: 5px 10px; white-space: nowrap; }
td { min-width: 72px; text-align: right; }
th { text-align: left; }
thead { position: sticky; top: 0; }
thead, .total { background: #e2efe7; }
tbody th { font-weight: inherit; }
.total { font-weight: 600; }
</style>
