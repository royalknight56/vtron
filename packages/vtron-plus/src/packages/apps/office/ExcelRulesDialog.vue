<template>
  <dialog ref="dialog" class="rules-dialog" :aria-label="title" @close="emit('close')" @keydown.stop>
    <form @submit.prevent="submit">
      <header><strong>{{ title }}</strong><span>{{ selection }}</span></header>
      <template v-if="kind === 'validation'">
        <label>允许
          <select v-model="validationKind">
            <option value="list">序列（下拉列表）</option>
            <option value="whole">整数</option>
            <option value="decimal">小数</option>
          </select>
        </label>
        <label v-if="validationKind === 'list'">来源
          <input v-model="source" placeholder="待办,进行中,完成 或 =$A$1:$A$3" required />
        </label>
        <template v-else><label>最小值<input v-model="source" type="number" step="any" required /></label>
          <label>最大值<input v-model="upper" type="number" step="any" required /></label></template>
        <label class="check"><input v-model="allowBlank" type="checkbox" />忽略空值</label>
      </template>
      <template v-else>
        <label>条件<select v-model="comparison">
          <option v-for="(label, name) in comparisonLabels" :key="name" :value="name">{{ label }}</option>
        </select></label>
        <label>数值<input v-model="source" type="number" step="any" required /></label>
        <label v-if="comparison === 'between'">最大值<input v-model="upper" type="number" step="any" required /></label>
        <label>填充颜色<input v-model="fill" type="color" /></label>
      </template>
      <p v-if="error" role="alert">{{ error }}</p>
      <footer>
        <button v-if="existing" type="button" @click="emit('remove')">清除</button>
        <button type="button" @click="dialog?.close()">取消</button>
        <button type="submit">确定</button>
      </footer>
    </form>
  </dialog>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { address, type Merge } from './excelModel';
import { comparisonLabels, literalOptions, type CellValidation, type ConditionalRule } from './excelRules';

const props = defineProps<{
  kind: 'validation' | 'conditional';
  area: Merge;
  validation?: CellValidation;
  conditional?: ConditionalRule;
  validSource: (source: string) => boolean;
}>();
const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'remove'): void;
  (e: 'validation', rule: CellValidation): void;
  (e: 'conditional', rule: ConditionalRule): void;
}>();
const dialog = ref<HTMLDialogElement>(), error = ref('');
const existing = props.validation || props.conditional;
const title = props.kind === 'validation' ? '数据验证' : '条件格式';
const { r, c, er, ec } = props.area;
const selection = address(r, c) + (er !== r || ec !== c ? ':' + address(er, ec) : '');
const validationKind = ref(props.validation?.kind ?? 'list');
const allowBlank = ref(props.validation?.allowBlank !== false);
const comparison = ref(props.conditional?.comparison ?? 'greaterThan');
const fill = ref(props.conditional?.fill ?? '#ffc7ce');
const source = ref(props.validation ? literalOptions(props.validation.source)?.join(',') ??
  (props.validation.kind === 'list' ? '=' + props.validation.source.replace(/^=/, '') : props.validation.source) :
  props.conditional ? String(props.conditional.value) : '');
const upper = ref(String(props.validation?.max ?? props.conditional?.max ?? ''));
const minimum = computed(() => Number(source.value));
const maximum = computed(() => Number(upper.value));
function submit() {
  error.value = '';
  const area = props.area;
  if (props.kind === 'validation' && validationKind.value === 'list') {
    const input = source.value.trim();
    const values = input.split(/[,，]/).map(value => value.trim()).filter(Boolean);
    if (!input || (!input.startsWith('=') && (!values.length || values.join(',').length > 255))) {
      error.value = '请输入列表内容，直接输入最多 255 个字符。';
      return;
    }
    const formula = input.startsWith('=') ? input.slice(1) : '"' + values.join(',').replace(/"/g, '""') + '"';
    if (input.startsWith('=') && !props.validSource(formula)) {
      error.value = '请选择一行或一列作为列表来源。';
      return;
    }
    emit('validation', { ...area, kind: 'list', source: formula, allowBlank: allowBlank.value });
    return;
  }
  const between = props.kind === 'validation' || comparison.value === 'between';
  if (between && maximum.value < minimum.value) {
    error.value = '最大值必须大于或等于最小值。';
    return;
  }
  if (props.kind === 'validation') {
    if (validationKind.value === 'whole' && ![minimum.value, maximum.value].every(Number.isInteger)) {
      error.value = '请输入整数范围。';
      return;
    }
    emit('validation', { ...area, kind: validationKind.value, source: String(minimum.value), max: String(maximum.value), allowBlank: allowBlank.value });
  } else emit('conditional', { ...area, comparison: comparison.value, fill: fill.value, value: minimum.value,
    max: between ? maximum.value : undefined });
}
onMounted(() => dialog.value?.showModal());
</script>

<style scoped>
.rules-dialog { width: min(340px, 90vw); border: 1px solid #b5bcb7; color: #222; padding: 16px; }
.rules-dialog::backdrop { background: #0003; }
form { display: grid; gap: 12px; }
header, footer { display: flex; align-items: center; gap: 8px; }
header { justify-content: space-between; }
header span { color: #505650; }
label { display: grid; gap: 4px; }
label.check { display: flex; align-items: center; }
input, select, button { font: inherit; padding: 4px 6px; }
footer { justify-content: end; }
p { margin: 0; color: #a62229; }
</style>
