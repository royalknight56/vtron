<template>
  <figure class="sheet-chart" :aria-label="chart.title">
    <figcaption><strong>{{ chart.title }}</strong>
      <button v-if="editable" type="button" :aria-label="'删除图表 ' + chart.title" @click="emit('remove')">×</button>
    </figcaption>
    <svg viewBox="0 0 490 180" role="img" :aria-label="chart.title + '，' + chartTypes[chart.type]">
      <g v-for="tick in ticks" :key="tick">
        <line v-if="horizontal" :x1="x(tick)" :x2="x(tick)" y1="5" y2="151" />
        <line v-else x1="42" x2="482" :y1="y(tick)" :y2="y(tick)" />
        <text v-if="horizontal" :x="x(tick)" y="166" text-anchor="middle">{{ format(tick) }}</text>
        <text v-else x="39" :y="y(tick) + 4" text-anchor="end">{{ format(tick) }}</text>
      </g>
      <g v-for="(label, index) in labels" v-show="label" :key="index">
        <text v-if="horizontal" :y="5 + (index + 0.5) * span + 4" x="88" text-anchor="end">{{ label }}</text>
        <text v-else :x="42 + (index + 0.5) * span" y="166" text-anchor="middle">{{ label }}</text>
      </g>
      <template v-for="(item, order) in data.series" :key="order">
        <g :fill="color(order)">
          <path v-if="chart.type === 'line'" :d="path(item.values)" fill="none" :stroke="color(order)" stroke-width="2" />
          <template v-for="(value, index) in item.values" :key="index">
            <template v-if="value !== null">
              <circle v-if="chart.type === 'line'" :cx="42 + span * (index + 0.5)" :cy="y(value)" r="2.6">
                <title>{{ tooltip(item.title, index, value) }}</title>
              </circle>
              <rect v-else v-bind="bar(index, order, value)">
                <title>{{ tooltip(item.title, index, value) }}</title>
              </rect>
            </template>
          </template>
        </g>
      </template>
    </svg>
    <p v-if="data.previewLimit">预览每个系列的前 {{ data.previewLimit }} 个数据点</p>
    <ul aria-label="图例">
      <li v-for="(item, order) in data.series" :key="order"><i :style="{ background: color(order) }"></i>{{ item.title }}</li>
    </ul>
  </figure>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { chartTypes, type ExcelChart, type chartData } from './excelCharts';

const props = defineProps<{ chart: ExcelChart; data: ReturnType<typeof chartData>; editable: boolean }>();
const emit = defineEmits<{ (e: 'remove'): void }>();
const horizontal = computed(() => props.chart.type === 'bar');
const colors = ['#217346', '#2166a5', '#a95b25', '#7956a5', '#b94461', '#526b29', '#387d89'];
const color = (index: number) => colors[index % colors.length];
const format = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 2 }).format;
const domain = computed(() => {
  let min = 0, max = 0;
  for (const series of props.data.series)
    for (const value of series.values) if (value !== null) { min = Math.min(min, value); max = Math.max(max, value); }
  if (max === min) max = 1;
  return { min, max };
});
const ticks = computed(() => Array.from({ length: 5 }, (_, i) => domain.value.min + (domain.value.max - domain.value.min) * i / 4));
const ratio = (value: number) => (value - domain.value.min) / (domain.value.max - domain.value.min);
const x = (value: number) => 92 + ratio(value) * 388;
const y = (value: number) => 151 - ratio(value) * 146;
const span = computed(() => (horizontal.value ? 146 : 440) / Math.max(1, props.data.categories.length));
const labels = computed(() => {
  const step = Math.ceil(props.data.categories.length / 7);
  return props.data.categories.map((label, index) => index % step ? '' : label.length > 9 ? label.slice(0, 8) + '…' : label);
});
const tooltip = (name: string, index: number, value: number) => props.data.categories[index] + ' · ' + name + ' · ' + value;
function path(values: (number | null)[]) {
  return values.map((value, index) => value === null ? '' :
    (index && values[index - 1] !== null ? 'L' : 'M') + (42 + span.value * (index + 0.5)) + ' ' + y(value)).join(' ');
}
function bar(index: number, order: number, value: number) {
  const width = span.value * 0.78 / props.data.series.length;
  const offset = span.value * (index + 0.11) + width * order;
  if (horizontal.value) return { x: Math.min(x(0), x(value)), y: 5 + offset, width: Math.abs(x(value) - x(0)), height: width };
  return { x: 42 + offset, y: Math.min(y(0), y(value)), width, height: Math.abs(y(0) - y(value)) };
}
</script>

<style scoped>
.sheet-chart { width: 490px; max-width: calc(100vw - 42px); margin: 0; flex: none; background: white; border: 1px solid #ccd4ce; padding: 8px; }
figcaption, ul { display: flex; gap: 6px; align-items: center; }
figcaption { justify-content: space-between; min-height: 24px; }
figcaption button { font-size: 16px; background: transparent; border: 0; cursor: pointer; }
svg { display: block; width: 100%; height: auto; }
line { stroke: #dbe2dd; }
text { font-size: 10px; fill: #4a514d; }
p { margin: 0 0 4px; color: #505650; font-size: 12px; }
ul { list-style: none; flex-wrap: wrap; margin: 0; padding: 0; }
li { display: flex; align-items: center; gap: 4px; }
i { width: 9px; height: 9px; border-radius: 2px; }
</style>
