<template>
  <dialog ref="dialog" class="print-dialog" aria-label="页面设置" @close="emit('close')" @keydown.stop>
    <form @submit.prevent="submit">
      <strong>页面设置</strong>
      <label>打印区域 <input v-model="area" placeholder="A1:F20" /></label>
      <button v-if="selectedArea" type="button" @click="area = selectedArea">使用当前选区</button>
      <label>重复标题行 <input v-model="titleRows" placeholder="1:2" /></label>
      <label>方向 <select v-model="landscape"><option :value="false">纵向</option><option :value="true">横向</option></select></label>
      <label class="check"><input v-model="fitWidth" type="checkbox" />缩放到一页宽</label>
      <p v-if="error" role="alert">{{ error }}</p>
      <footer><button type="button" @click="dialog?.close()">取消</button><button type="submit">确定</button></footer>
    </form>
  </dialog>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { address } from './excelModel';
import { printArea, printTitleRows, type PrintSettings } from './excelPrintXml';

const props = defineProps<{ settings?: PrintSettings; selectedArea?: string }>();
const emit = defineEmits<{ (e: 'close'): void; (e: 'apply', settings: PrintSettings): void }>();
const dialog = ref<HTMLDialogElement>();
const saved = props.settings;
const area = ref(saved?.area ? address(saved.area.r, saved.area.c) + ':' + address(saved.area.er, saved.area.ec) : '');
const titleRows = ref(saved?.titleRows ? saved.titleRows.map(row => row + 1).join(':') : '');
const landscape = ref(!!saved?.landscape), fitWidth = ref(!!saved?.fitWidth), error = ref('');
function submit() {
  const region = printArea(area.value.trim());
  const repeat = printTitleRows(titleRows.value);
  if (area.value.trim() && !region) { error.value = '请输入有效的打印区域，例如 A1:F20。'; return; }
  if (titleRows.value.trim() && !repeat) { error.value = '请输入有效的行号范围，例如 1:2。'; return; }
  emit('apply', { area: region, titleRows: repeat, landscape: landscape.value || undefined, fitWidth: fitWidth.value || undefined });
}
onMounted(() => dialog.value?.showModal());
</script>

<style scoped>
.print-dialog { width: min(340px, 90vw); border: 1px solid #b5bcb7; padding: 16px; }
.print-dialog::backdrop { background: #0003; }
form { display: grid; gap: 10px; }
label { display: grid; gap: 4px; }
label.check, footer { display: flex; align-items: center; gap: 8px; }
footer { justify-content: end; }
input, select, button { padding: 4px 6px; font: inherit; }
p { margin: 0; color: #a62229; }
</style>
