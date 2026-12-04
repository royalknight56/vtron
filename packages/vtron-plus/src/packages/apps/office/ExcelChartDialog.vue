<template>
  <div class="chart-dialog-backdrop">
    <form class="chart-dialog" role="dialog" aria-modal="true" aria-label="插入图表" @submit.prevent="submit" @keydown.esc.stop="emit('cancel')" @keydown.stop>
      <div class="chart-dialog-title"><h2>插入图表</h2><button type="button" aria-label="关闭" @click="emit('cancel')">×</button></div>
      <label>数据区域<input ref="areaInput" v-model="area" placeholder="A1:C10" required /></label>
      <label>图表类型<select v-model="type">
        <option v-for="(label, key) in chartTypes" :key="key" :value="key">{{ label }}</option>
      </select></label>
      <label>图表标题<input v-model="title" :placeholder="chartTypes[type]" maxlength="160" /></label>
      <label class="chart-choice"><input v-model="headers" type="checkbox" />首行是系列名称</label>
      <label class="chart-choice"><input v-model="categories" type="checkbox" />首列是分类名称</label>
      <p v-if="error" role="alert">{{ error }}</p>
      <footer>
        <button type="button" @click="emit('cancel')">取消</button>
        <button type="submit">插入</button>
      </footer>
    </form>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { chartFromRange, chartTypes, type ChartType, type ExcelChart } from './excelCharts';
import { parseTableArea } from './excelTables';

const props = defineProps<{ range: string }>();
const emit = defineEmits<{ (event: 'insert', chart: ExcelChart): void; (event: 'cancel'): void }>();
const initial = parseTableArea(props.range);
const area = ref(props.range), type = ref<ChartType>('column'), title = ref(''), error = ref('');
const headers = ref(!!initial && initial.r < initial.er), categories = ref(!!initial && initial.c < initial.ec);
const areaInput = ref<HTMLInputElement>();
onMounted(() => { areaInput.value?.focus(); areaInput.value?.select(); });

function submit() {
  const bounds = parseTableArea(area.value);
  const chart = bounds && chartFromRange(bounds, type.value, title.value, headers.value, categories.value);
  if (!chart) {
    error.value = '请选择含有数据的有效区域，最多 64 个系列。';
    return;
  }
  emit('insert', chart);
}
</script>

<style scoped>
.chart-dialog-backdrop { position: absolute; inset: 0; z-index: 40; display: grid; place-items: center; background: #0005; }
.chart-dialog { width: min(350px, 92%); display: grid; gap: 12px; padding: 16px; background: white; border-radius: 4px; box-shadow: 0 10px 25px #0003; }
.chart-dialog-title, footer { display: flex; align-items: center; justify-content: space-between; }
h2 { margin: 0; font-size: 16px; }
label { display: grid; grid-template-columns: 5em minmax(0, 1fr); align-items: center; gap: 6px; }
.chart-choice { display: flex; }
input, select, button { font: inherit; }
input:not([type=checkbox]), select { padding: 5px; min-width: 0; border: 1px solid #aab7ae; }
footer { justify-content: flex-end; gap: 8px; }
button { padding: 5px 12px; border: 1px solid #aab7ae; background: #f7f9f7; }
button[type=submit] { background: #217346; color: white; border-color: #217346; }
p { margin: 0; color: #9d2828; }
</style>
