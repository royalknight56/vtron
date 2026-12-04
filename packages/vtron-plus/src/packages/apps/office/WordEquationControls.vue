<template>
  <div class="word-equation-controls">
    <label>显示方式
      <select :value="display ? 'block' : 'inline'" @change="changeDisplay">
        <option value="inline">行内</option>
        <option value="block">独立一行</option>
      </select>
    </label>
    <div class="equation-structures" role="group" aria-label="公式结构">
      <button v-for="snippet in snippets" :key="snippet.label" type="button" @click="insertSnippet(snippet.tex)">
        {{ snippet.label }}
      </button>
    </div>
    <label>LaTeX 公式
      <textarea ref="inputRef" :value="latex" :maxlength="wordEquationLimit" rows="4" spellcheck="false"
        @input="$emit('update:latex', ($event.target as HTMLTextAreaElement).value)" />
    </label>
    <div class="equation-preview" role="region" aria-label="公式预览" :aria-busy="!compile && !loadError">
      <div v-if="result.math" v-html="result.math" />
      <p v-else-if="result.error" class="equation-error" role="alert">{{ result.error }}</p>
      <span v-else-if="!compile">正在加载公式编辑器…</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, shallowRef, watch } from 'vue';
import { describeWordEquation, wordEquationDisplay, wordEquationLimit } from './wordMath';

const props = defineProps<{ latex: string; display: boolean; original?: Element }>();
const emit = defineEmits<{
  (event: 'update:latex', latex: string): void;
  (event: 'update:display', display: boolean): void;
  (event: 'compiled', native: Element | undefined): void;
}>();
const inputRef = ref<HTMLTextAreaElement>();
const compile = shallowRef<typeof import('./wordLatex')['parseWordLatex']>();
const loadError = ref('');
const snippets = [
  { label: '分数', tex: String.raw`\frac{a}{b}` },
  { label: '根号', tex: String.raw`\sqrt{x}` },
  { label: '上下标', tex: String.raw`x_{i}^{2}` },
  { label: '求和', tex: String.raw`\sum_{i=1}^{n}i` },
  { label: '积分', tex: String.raw`\int_0^1 f(x)\,\mathrm{d}x` },
  { label: '矩阵', tex: String.raw`\begin{pmatrix}a&b\\c&d\end{pmatrix}` },
];
const result = computed(() => {
  if (loadError.value) return { error: loadError.value };
  if (!props.latex.trim()) {
    const math = props.original ? new XMLSerializer().serializeToString(describeWordEquation(props.original).math) : '';
    return { math };
  }
  if (!compile.value) return {};
  try {
    const native = compile.value(props.latex);
    const displayed = wordEquationDisplay(native, props.display);
    const math = displayed && new XMLSerializer().serializeToString(describeWordEquation(displayed).math);
    return { native, math };
  } catch (error) {
    const message = error instanceof Error ? error.message : '输入的公式无法解析';
    return { error: message.replace(/^latexToMath:\s*/, '').slice(0, 230) };
  }
});
watch(() => result.value.native, native => emit('compiled', native), { immediate: true });
onMounted(async () => {
  inputRef.value?.focus();
  try { compile.value = (await import('./wordLatex')).parseWordLatex; }
  catch { loadError.value = '公式编辑器未能加载'; }
});
function changeDisplay(event: Event) {
  emit('update:display', (event.target as HTMLSelectElement).value === 'block');
}
function insertSnippet(tex: string) {
  const input = inputRef.value;
  if (!input) return;
  const { selectionStart, selectionEnd } = input;
  const fresh = props.latex.slice(0, selectionStart) + tex + props.latex.slice(selectionEnd);
  if (fresh.length > wordEquationLimit) return;
  emit('update:latex', fresh);
  nextTick(() => {
    input.focus();
    input.setSelectionRange(selectionStart + tex.length, selectionStart + tex.length);
  });
}
</script>

<style scoped>
label { display: grid; gap: 7px; margin: 10px 0; color: #535f70; }
select, textarea {
  width: 100%;
  border: 1px solid #c9d2df;
  border-radius: 4px;
  padding: 8px;
  color: #253448;
  background: #fff;
}
select { width: 135px; }
textarea { font: 13px/1.5 ui-monospace, Menlo, Consolas, monospace; resize: vertical; }
.equation-structures { display: flex; flex-wrap: wrap; gap: 5px; margin: 12px 0; }
.equation-structures button { border: 1px solid #c9d2df; }
.equation-preview {
  min-height: 72px;
  display: grid;
  place-items: center;
  overflow: auto;
  padding: 12px;
  background: #f6f8fb;
  border: 1px solid #e0e5ec;
  color: #18212f;
  border-radius: 4px;
  font: 16px/1.5 Cambria Math, STIX Two Math, serif;
}
.equation-error { color: #8c241e; font-family: system-ui, sans-serif; font-size: 13px; margin: 0; }
</style>
