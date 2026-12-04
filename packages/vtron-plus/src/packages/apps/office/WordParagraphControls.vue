<template>
  <div class="paragraph-fields">
    <label>对齐方式
      <select v-model="draft.align" aria-label="对齐方式">
        <option value="left">左对齐</option><option value="center">居中</option>
        <option value="right">右对齐</option><option value="justify">两端对齐</option>
      </select>
    </label>
    <label>左侧缩进（毫米）<input v-model.number="draft.left" type="number" step="0.1" required /></label>
    <label>右侧缩进（毫米）<input v-model.number="draft.right" type="number" step="0.1" required /></label>
    <label>特殊缩进
      <select v-model="draft.special" aria-label="特殊缩进">
        <option value="none">无</option><option value="first">首行</option><option value="hanging">悬挂</option>
      </select>
    </label>
    <label v-if="draft.special !== 'none'">缩进量（毫米）<input v-model.number="draft.indent" type="number" min="0" max="558.8" step="0.1" required /></label>
    <label>段前（磅）<input v-model.number="draft.before" type="number" min="0" max="1584" step="0.05" required /></label>
    <label>段后（磅）<input v-model.number="draft.after" type="number" min="0" max="1584" step="0.05" required /></label>
    <label>行距类型
      <select v-model="draft.lineRule" aria-label="行距类型" @change="draft.line = draft.lineRule === 'auto' ? 1.5 : 18">
        <option value="auto">多倍行距</option><option value="exact">固定值</option><option value="atLeast">最小值</option>
      </select>
    </label>
    <label>{{ draft.lineRule === 'auto' ? '行距倍数' : '行距（磅）' }}
      <input v-model.number="draft.line" type="number" min="0.05" :max="draft.lineRule === 'auto' ? 132 : 1584" step="any" required />
    </label>
  </div>
  <fieldset v-if="!hideTabs">
    <legend>制表位</legend>
    <div v-for="(tab, i) in draft.tabs" :key="i" class="tab-fields">
      <label>位置（毫米）<input v-model.number="tab.position" type="number" min="0.1" max="558.8" step="0.1" required /></label>
      <label>对齐
          <select v-model="tab.align" aria-label="制表位对齐"><option value="left">左对齐</option><option value="center">居中</option>
          <option value="right">右对齐</option><option value="decimal">小数点</option></select>
      </label>
      <label>前导符
        <select v-model="tab.leader" aria-label="前导符"><option value="none">无</option><option value="dot">点线</option>
          <option value="hyphen">虚线</option><option value="underscore">实线</option></select>
      </label>
      <button type="button" :aria-label="'删除制表位 ' + (i + 1)" @click="draft.tabs.splice(i, 1)">删除</button>
    </div>
    <button type="button" :disabled="draft.tabs.length >= 128"
      @click="draft.tabs.push({ position: Math.min(558.8, (draft.tabs.at(-1)?.position || 0) + 12.7), align: 'left', leader: 'none' })">添加制表位</button>
  </fieldset>
</template>

<script setup lang="ts">
import type { WordParagraphDraft } from './wordParagraph';
defineProps<{ draft: WordParagraphDraft; hideTabs?: boolean }>();
</script>

<style scoped>
.paragraph-fields, .tab-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 16px; }
.tab-fields { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr) auto; align-items: end; margin-bottom: 8px; }
label { display: grid; gap: 4px; color: #535f70; }
input, select { width: 100%; min-width: 0; padding: 5px 7px; border: 1px solid #c9d2df; border-radius: 4px; color: #253448; background: white; }
fieldset { margin: 14px 0 0; border: 1px solid #dce1e8; padding: 8px; }
legend { padding: 0 5px; }
</style>
