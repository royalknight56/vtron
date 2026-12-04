<template>
  <div v-if="cropMode" class="picture-preview">
    <span class="preview-canvas" :style="{ aspectRatio: (draft.width || 1) + ' / ' + (draft.height || 1) }">
      <img :src="src" alt="" :style="previewCss" />
    </span>
  </div>
  <div class="picture-fields" v-if="cropMode">
    <label v-for="side in wordPictureCropSides" :key="side">{{ sideNames[side] }}（%）
      <input v-model.number="draft.crop[side]" type="number" min="0" max="99.9" step="any" required />
    </label>
    <button type="button" @click="draft.crop = { left: 0, right: 0, top: 0, bottom: 0 }">重置裁剪</button>
  </div>
  <template v-else>
    <div class="picture-fields">
      <label>宽度（毫米）<input v-model.number="draft.width" @input="resize('width')" type="number" min="0.1" max="2794" step="any" required /></label>
      <label>高度（毫米）<input v-model.number="draft.height" @input="resize('height')" type="number" min="0.1" max="2794" step="any" required /></label>
    </div>
    <label class="lock"><span><input type="checkbox" v-model="draft.locked" />锁定纵横比</span></label>
    <label>文字环绕
      <select v-model="draft.wrap" aria-label="文字环绕">
        <option v-for="(label, wrap) in wordPictureWrapLabels" :key="wrap" :value="wrap">{{ label }}</option>
      </select>
    </label>
    <div v-if="draft.wrap === 'front' || draft.wrap === 'behind'" class="picture-fields">
      <label>水平偏移（毫米）<input v-model.number="draft.x" type="number" min="-2794" max="2794" step="any" required /></label>
      <label>垂直偏移（毫米）<input v-model.number="draft.y" type="number" min="-2794" max="2794" step="any" required /></label>
    </div>
    <label>替代文字<input v-model="draft.alt" maxlength="1000" /></label>
  </template>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { normalizeWordPicture, wordPictureCropCss, wordPictureCropSides, wordPictureWrapLabels, type WordPictureDraft } from './wordPictures';
const props = defineProps<{ draft: WordPictureDraft; cropMode: boolean; src: string; ratio: number }>();
const sideNames = { left: '裁掉左侧', top: '裁掉顶部', right: '裁掉右侧', bottom: '裁掉底部' };
const previewCss = computed(() => wordPictureCropCss(normalizeWordPicture({
  crop: Object.fromEntries(wordPictureCropSides.map(side => [side, Math.round(props.draft.crop[side] * 1000)])) as WordPictureDraft['crop'],
})));
function resize(dimension: 'width' | 'height') {
  if (!props.draft.locked || !props.ratio) return;
  const value = Number(props.draft[dimension]);
  if (value <= 0) return;
  const other = dimension === 'width' ? value / props.ratio : value * props.ratio;
  props.draft[dimension === 'width' ? 'height' : 'width'] = Math.round(other * 100) / 100;
}
</script>

<style scoped>
.picture-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
label { display: grid; gap: 4px; margin-bottom: 10px; }
input:not([type='checkbox']), select { width: 100%; min-width: 0; padding: 6px; border: 1px solid #c9d2df; border-radius: 4px; background: white; color: #253448; }
.lock input { accent-color: #185abd; margin-right: 6px; }
.picture-preview { display: grid; place-items: center; min-height: 150px; padding: 12px; background: #edf0f4; margin-bottom: 14px; }
.preview-canvas { display: block; position: relative; overflow: hidden; width: min(100%, 250px); max-height: 230px; background: white; }
.preview-canvas img { position: absolute; max-width: none; }
</style>
