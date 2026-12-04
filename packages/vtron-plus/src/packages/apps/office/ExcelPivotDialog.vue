<template>
  <dialog ref="dialog" aria-label="数据透视表" @cancel.prevent="emit('close')" @keydown.stop>
    <form @submit.prevent="submit">
      <h2>数据透视表</h2>
      <output>{{ source }}</output>
      <label>行字段
        <select v-model="rowField" autofocus>
          <option v-for="(label, index) in fields" :key="index" :value="index">{{ label }}</option>
        </select>
      </label>
      <label>列字段
        <select v-model="columnField">
          <option :value="undefined">无</option>
          <option v-for="(label, index) in fields" :key="index" :value="index" :disabled="index === rowField">{{ label }}</option>
        </select>
      </label>
      <label>值字段
        <select v-model="valueField">
          <option v-for="(label, index) in fields" :key="index" :value="index">{{ label }}</option>
        </select>
      </label>
      <label>汇总方式
        <select v-model="aggregate">
          <option v-for="(label, value) in pivotAggregates" :key="value" :value="value">{{ label }}</option>
        </select>
      </label>
      <label>切片器字段
        <select v-model="slicerField">
          <option :value="undefined">无</option>
          <option v-for="(label, index) in fields" :key="index" :value="index">{{ label }}</option>
        </select>
      </label>
      <footer>
        <button type="button" @click="emit('close')">取消</button>
        <button type="submit" class="primary">确定</button>
      </footer>
    </form>
  </dialog>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { pivotAggregates, type PivotFields } from './excelPivot';

const props = defineProps<{ source: string; fields: string[]; model?: PivotFields }>();
const emit = defineEmits<{ (e: 'close'): void; (e: 'apply', value: PivotFields): void }>();
const dialog = ref<HTMLDialogElement>();
const rowField = ref(props.model?.rowField ?? 0);
const columnField = ref(props.model?.columnField);
const valueField = ref(props.model?.valueField ?? Math.min(props.fields.length - 1, 1));
const aggregate = ref(props.model?.aggregate ?? 'sum');
const slicerField = ref(props.model?.slicerField);
onMounted(() => dialog.value?.showModal());
function submit() {
  emit('apply', {
    rowField: rowField.value,
    columnField: columnField.value === rowField.value ? undefined : columnField.value,
    valueField: valueField.value,
    aggregate: aggregate.value,
    slicerField: slicerField.value,
  });
}
</script>

<style scoped>
dialog {
  box-sizing: border-box;
  width: min(370px, calc(100vw - 24px));
  border: 1px solid #bcc5bf;
  padding: 20px;
  background: #fff;
  color: #252b27;
  font: 14px 'Segoe UI', sans-serif;
}
dialog::backdrop { background: #1d302657; }
form { display: grid; gap: 12px; }
h2 { font-size: 18px; margin: 0; }
output { color: #536159; overflow-wrap: anywhere; }
label { display: grid; grid-template-columns: 92px 1fr; align-items: center; gap: 8px; }
select, button {
  min-width: 0;
  border: 1px solid #c0c9c3;
  border-radius: 3px;
  min-height: 30px;
  background: #fff;
  color: inherit;
  font: inherit;
  padding-inline: 8px;
}
footer { display: flex; justify-content: flex-end; gap: 8px; }
button { cursor: pointer; min-width: 66px; }
button.primary { background: #217346; border-color: #217346; color: #fff; }
</style>
