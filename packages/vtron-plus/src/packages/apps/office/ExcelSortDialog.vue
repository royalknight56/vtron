<template>
  <dialog ref="dialog" class="sort-dialog" aria-label="自定义排序" @keydown.stop @close="emit('close')">
    <form @submit.prevent="emit('apply', levels, headers)">
      <strong>自定义排序</strong>
      <label class="headers"><input v-model="headers" type="checkbox" />数据包含标题</label>
      <div v-for="(level, index) in levels" :key="index" class="sort-level">
        <select v-model="level.col" :aria-label="`排序列 ${index + 1}`">
          <option v-for="col in columns" :key="col.index" :value="col.index"
            :disabled="levels.some((other, i) => i !== index && other.col === col.index)">
            {{ (headers && col.label) || '列 ' + col.letter }}
          </option>
        </select>
        <select v-model="level.desc" :aria-label="`排序顺序 ${index + 1}`">
          <option :value="false">升序</option><option :value="true">降序</option>
        </select>
        <button type="button" :disabled="levels.length === 1" :aria-label="`删除排序条件 ${index + 1}`"
          @click="levels.splice(index, 1)">×</button>
      </div>
      <button type="button" :disabled="levels.length >= columns.length" @click="addLevel">添加条件</button>
      <footer><button type="button" @click="dialog?.close()">取消</button><button type="submit">确定</button></footer>
    </form>
  </dialog>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';

interface Level { col: number; desc: boolean }
const props = defineProps<{
  columns: { index: number; letter: string; label: string }[];
  initiallySelected: number;
  hasHeaders: boolean;
}>();
const emit = defineEmits<{ (e: 'close'): void; (e: 'apply', levels: Level[], headers: boolean): void }>();
const dialog = ref<HTMLDialogElement>(), headers = ref(props.hasHeaders);
const levels = ref<Level[]>([{ col: props.initiallySelected, desc: false }]);
function addLevel() {
  const column = props.columns.find(col => !levels.value.some(level => level.col === col.index));
  if (column) levels.value.push({ col: column.index, desc: false });
}
onMounted(() => dialog.value?.showModal());
</script>

<style scoped>
.sort-dialog { width: min(370px, 90vw); max-height: 85vh; border: 1px solid #b5bcb7; padding: 16px; }
.sort-dialog::backdrop { background: #0003; }
form { display: grid; gap: 10px; }
.sort-level { display: grid; gap: 6px; grid-template-columns: minmax(0, 1fr) auto auto; }
.headers, footer { display: flex; align-items: center; gap: 8px; }
footer { justify-content: end; }
select, button { padding: 4px 6px; font: inherit; }
</style>
