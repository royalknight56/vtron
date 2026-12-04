<template>
  <label>文献类型
    <select :value="modelValue.type" @change="update({ type: valueOf($event) })">
      <option v-if="!wordSourceType(modelValue.type)" :value="modelValue.type">{{ modelValue.type }}</option>
      <option v-for="(type, key) in wordSourceTypes" :key="key" :value="key">{{ type.label }}</option>
    </select>
  </label>
  <label>标题<input :value="modelValue.title" required maxlength="1000" @input="update({ title: valueOf($event) })" /></label>
  <label>语言
    <select :value="modelValue.locale || ''" @change="update({ locale: Number(valueOf($event)) || undefined })">
      <option value="">默认</option>
      <option v-if="modelValue.locale && !wordSourceLanguages[modelValue.locale]" :value="modelValue.locale">
        原文档语言
      </option>
      <option v-for="(language, id) in wordSourceLanguages" :key="id" :value="id">{{ language }}</option>
    </select>
  </label>
  <label class="organization-toggle">
    <input type="checkbox" :checked="organization" @change="changeAuthorType" />机构作者
  </label>
  <label v-if="organization">机构名称
    <input :value="modelValue.organization" maxlength="350" @input="update({ organization: valueOf($event) })" />
  </label>
  <div v-else class="authors">
    <div v-for="(person, index) in modelValue.people" :key="index" class="author-fields" role="group" :aria-label="'作者 ' + (index + 1)">
      <label>姓<input :value="person.last" maxlength="120" @input="editAuthor(index, 'last', valueOf($event))" /></label>
      <label>名<input :value="person.first" maxlength="120" @input="editAuthor(index, 'first', valueOf($event))" /></label>
      <label>中间名<input :value="person.middle" maxlength="120" @input="editAuthor(index, 'middle', valueOf($event))" /></label>
      <button v-if="modelValue.people.length > 1" type="button" :aria-label="'移除作者 ' + (index + 1)"
        @click="update({ people: modelValue.people.filter((_, row) => row !== index) })">移除</button>
    </div>
    <button type="button" @click="update({ people: [...modelValue.people, blankAuthor()] })">添加作者</button>
  </div>
  <div class="publication-fields">
    <label>年份<input :value="modelValue.year" maxlength="32" @input="update({ year: valueOf($event) })" /></label>
    <label v-for="key in fields" :key="key">
      {{ wordSourceFields[key] }}
      <input :value="modelValue.fields[key]" :maxlength="key === 'url' ? 2000 : 1000"
        @input="update({ fields: { ...modelValue.fields, [key]: valueOf($event) } })" />
    </label>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  wordSourceFields, wordSourceLanguages, wordSourceType, wordSourceTypes,
  type WordBibliographySource, type WordSourceField, type WordSourcePerson,
} from './wordBibliography';

const props = defineProps<{ modelValue: WordBibliographySource }>();
const emit = defineEmits<{ (event: 'update:modelValue', draft: WordBibliographySource): void }>();
const organization = ref(!!props.modelValue.organization);
const blankAuthor = (): WordSourcePerson => ({ last: '', first: '', middle: '' });
const fields = computed(() => wordSourceType(props.modelValue.type)?.fields ?? Object.keys(props.modelValue.fields) as WordSourceField[]);
const valueOf = (event: Event) => (event.target as HTMLInputElement | HTMLSelectElement).value;

function update(values: Partial<WordBibliographySource>) {
  emit('update:modelValue', { ...props.modelValue, ...values });
}
function changeAuthorType(event: Event) {
  organization.value = (event.target as HTMLInputElement).checked;
  if (organization.value) update({ people: [] });
  else update({ organization: '', people: [blankAuthor()] });
}
function editAuthor(index: number, key: keyof WordSourcePerson, value: string) {
  update({ people: props.modelValue.people.map((person, row) => row === index ? { ...person, [key]: value } : person) });
}
</script>

<style scoped>
label { display: flex; flex-direction: column; gap: 7px; margin: 12px 0; color: #535f70; }
input, select {
  width: 100%;
  border: 1px solid #c9d2df;
  border-radius: 4px;
  padding: 8px;
  color: #253448;
  background: #fff;
}
.author-fields, .publication-fields {
  display: grid;
  gap: 0 10px;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.author-fields { grid-template-columns: repeat(3, minmax(0, 1fr)) auto; align-items: end; }
.author-fields button { margin-bottom: 12px; }
.organization-toggle { flex-direction: row; align-items: center; }
.organization-toggle input { width: auto; accent-color: #185abd; }
</style>
