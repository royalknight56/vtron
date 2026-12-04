<template>
  <div class="container">
    <div class="nav">
      <h2>更新和安全</h2>
      <button
        v-for="(item, index) in items"
        :key="item"
        type="button"
        :aria-current="index === activeIndex ? 'page' : undefined"
        @click="activeIndex = index"
      >
        {{ item }}
      </button>
    </div>
    <div class="setting">
      <div v-if="activeIndex === 0">
        <h1 class="setting-title">版本</h1>
        <p>当前版本 Vtron {{ sys.version }}</p>
        <p>Vtron 随站点更新，刷新页面后加载。</p>
      </div>
      <div v-else-if="activeIndex === 1">
        <div class="setting-item">
          <h1 class="setting-title">备份与恢复</h1>
        </div>
        <div class="setting-item">
          <label> 备份 </label>
          <div>
            <WinButtonVue @click="exportBackup">导出备份</WinButtonVue>
          </div>
        </div>
        <div class="setting-item">
          <label>恢复 </label>
          <div>
            <FileUploader :accept="'.zip'" @change="changeZipFile"></FileUploader>
            <br />
            <span class="tip"> {{ fileName }}</span>
          </div>
        </div>
        <div class="setting-item">
          <label> </label>
          <div>
            <WinButtonVue v-if="fileName" @click="importBackup('')">恢复备份</WinButtonVue>
          </div>
        </div>
      </div>
      <div v-else class="zip-import" :data-phase="zipImport.phase">
        <h1 class="setting-title">ZIP 导入</h1>
        <label class="zip-target">
          目标目录
          <input v-model="targetPath" type="text" placeholder="/" :disabled="zipBusy" @input="resetZipProgress" />
        </label>
        <input ref="zipInput" type="file" accept=".zip" hidden @change="selectZipFromInput" />
        <div
          class="zip-card"
          :class="{ 'is-dragging': zipDrag?.phase === 'moving', 'is-clearing': clearingZip }"
          :style="{ '--zip-progress': `${zipProgress}%` }"
          @dragenter.stop.prevent="moveZipDrag"
          @dragover.stop.prevent="moveZipDrag"
          @dragleave="leaveZipCard"
          @drop.stop.prevent="dropZip"
        >
          <button
            v-if="!selectedZip || zipDrag?.phase === 'moving' || clearingZip"
            ref="zipDropArea"
            type="button"
            class="zip-dropzone"
            :class="{ 'over-file': selectedZip && !clearingZip }"
            :disabled="clearingZip"
            @click="zipInput?.click()"
          >
            <ZipImportPixels variant="drop" :point="zipDrag?.phase === 'moving' ? zipDrag.point : undefined" />
            <span class="zip-drop-label">
              <span class="zip-upload-icon" aria-hidden="true">↑</span>
              <span>拖入 ZIP 或选择文件</span>
            </span>
          </button>
          <div v-if="selectedZip" :key="zipCardVersion" class="zip-file-card">
            <div class="zip-preview" aria-hidden="true">
              <ZipImportPixels variant="archive" :progress="zipProgress / 100" :dissolving="clearingZip" @resolved="zipArtResolved = true" />
            </div>
            <div class="zip-details">
              <div class="zip-file-line">
                <strong :title="selectedZip.name">{{ selectedZip.name }}</strong>
                <span>{{ zipSize }}</span>
                <button type="button" class="zip-remove" aria-label="移除文件" title="移除文件" :disabled="zipBusy || clearingZip" @click="removeZip">×</button>
              </div>
              <p class="zip-status" role="status" :class="{ 'is-complete': showZipComplete }">
                <span v-if="showZipComplete" aria-hidden="true">✓</span>
                {{ zipStatus }}
              </p>
              <div
                class="zip-progress"
                role="progressbar"
                aria-label="ZIP 导入进度"
                :aria-valuenow="zipImport.phase === 'reading' ? undefined : zipProgress"
              >
                <span></span>
              </div>
            </div>
          </div>
        </div>
        <div class="zip-actions">
          <p class="zip-error" role="status">{{ zipImport.message }}</p>
          <button ref="zipSubmit" type="button" class="zip-submit" :disabled="!selectedZip || zipBusy || clearingZip" @click="importZipFile">
            导入
          </button>
        </div>
        <Teleport to="body">
          <div
            v-if="zipDrag"
            class="zip-drag-chip"
            :class="{ 'is-landing': zipDrag.phase === 'landing' }"
            :style="{ '--chip-x': `${zipDrag.x}px`, '--chip-y': `${zipDrag.y}px` }"
            aria-hidden="true"
          >
            <span class="zip-chip-icon">ZIP</span>
            <span class="zip-chip-label">{{ zipDrag.label }}</span>
          </div>
        </Teleport>
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue';
import { Dialog, WinButtonVue, join, System } from 'vtron';
import JSZip from 'jszip';
import FileSaver from 'file-saver';
import FileUploader from '../components/FileUploader.vue';
import ZipImportPixels from './ZipImportPixels.vue';

const activeIndex = ref(0);
const items = ['版本', '备份与恢复', 'ZIP 导入'];

const sys = inject<System>('system')!;
async function exportBackup() {
  const { setProgress } = Dialog.showProcessDialog({
    message: `正在打包`,
  });
  try {
    const zip = new JSZip();
    await dfsPackage('/', zip, setProgress);
    zip.generateAsync({ type: 'blob' }).then(function (content) {
      FileSaver.saveAs(content, 'backup.zip');
      setProgress(100);
    });
  } catch (error) {
    console.log(error);
    Dialog.showMessageBox({
      message: '打包失败',
      type: 'error',
    }).finally(() => {
      zipFile = undefined;
      fileName.value = '';
      setProgress(100);
    });
  }
}
async function dfsPackage(path: string, zip: JSZip, setProgress: any) {
  const dir = await sys.fs.readdir(path);

  for (let i = 0; i < dir.length; i++) {
    const item = dir[i];
    const stat = await sys.fs.stat(item.path);
    setProgress(Math.max((i / dir.length) * 100 - 0.1, 0.1));
    if (stat) {
      if (stat.isDirectory) {
        await dfsPackage(item.path, zip, setProgress);
      } else {
        const content = await sys.fs.readFile(item.path);
        try {
          atob(content || '');
          zip.file(item.path, content || '', {
            base64: true,
          });
        } catch (error) {
          zip.file(item.path, content || '');
        }
      }
    }
  }
}

let zipFile: File | undefined = undefined;
const fileName = ref('');
async function changeZipFile(ev: Event) {
  const tar = ev.target as HTMLInputElement;
  if (tar.files?.[0]) {
    zipFile = tar.files[0];
    fileName.value = zipFile?.name;
  } else {
    zipFile = undefined;
    fileName.value = '';
  }
}
async function importBackup(path = '') {
  if (!zipFile) {
    return;
  }
  const { setProgress } = Dialog.showProcessDialog({
    message: '正在恢复备份',
  });
  try {
    const unziped = await JSZip.loadAsync(zipFile);
    const unzipArray: Array<JSZip.JSZipObject> = [];
    unziped.forEach((relativePath, zipEntry) => {
      unzipArray.push(zipEntry);
    });
    for (let i = 0; i < unzipArray.length; i++) {
      const zipEntry = unzipArray[i];
      setProgress((i / unzipArray.length) * 100);
      await writeZipEntry(zipEntry, join(path, zipEntry.name));
    }
    setProgress(100);
  } catch (e) {
    console.log(e);
    setTimeout(() => {
      Dialog.showMessageBox({
        message: '恢复失败',
        type: 'error',
      }).finally(() => {
        zipFile = undefined;
        fileName.value = '';
        setProgress(100);
      });
    }, 100);
  }
}

const targetPath = ref('');
const zipInput = ref<HTMLInputElement>();
const zipDropArea = ref<HTMLButtonElement>();
const zipSubmit = ref<HTMLButtonElement>();
const selectedZip = shallowRef<File>();
const zipCardVersion = ref(0);
const clearingZip = ref(false);
const zipArtResolved = ref(false);
const zipDrag = shallowRef<{
  phase: 'moving' | 'landing';
  x: number;
  y: number;
  point: { x: number; y: number };
  label: string;
}>();
let landingTimer: ReturnType<typeof setTimeout> | undefined;
let clearingTimer: ReturnType<typeof setTimeout> | undefined;
let leaveTimer: ReturnType<typeof setTimeout> | undefined;
watch(activeIndex, () => { zipDrag.value = undefined; });
onBeforeUnmount(() => {
  clearTimeout(landingTimer);
  clearTimeout(clearingTimer);
  clearTimeout(leaveTimer);
});
const zipImport = reactive({
  phase: 'ready' as 'ready' | 'reading' | 'writing' | 'done' | 'error',
  written: 0,
  total: 0,
  message: '',
});
const zipBusy = computed(() => zipImport.phase === 'reading' || zipImport.phase === 'writing');
const showZipComplete = computed(() => zipImport.phase === 'done' && zipArtResolved.value && !zipImport.message);
const zipProgress = computed(() => {
  if (zipImport.phase === 'done') return 100;
  return zipImport.total ? Math.floor((zipImport.written / zipImport.total) * 100) : 0;
});
const zipSize = computed(() => {
  const bytes = selectedZip.value?.size ?? 0;
  if (bytes < 1024) return `${bytes} B`;
  const megabyte = 1024 ** 2;
  return bytes < megabyte ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / megabyte).toFixed(1)} MB`;
});
const zipStatus = computed(() => {
  if (zipImport.message) return '';
  switch (zipImport.phase) {
    case 'reading':
      return '正在读取 ZIP';
    case 'writing':
      return `已导入 ${zipImport.written} / ${zipImport.total} 项`;
    case 'done':
      return showZipComplete.value ? `导入完成，共 ${zipImport.total} 项` : `已导入 ${zipImport.total} 项`;
    default:
      return '';
  }
});

function chooseZip(files: FileList | null | undefined) {
  if (zipBusy.value || clearingZip.value || !files?.length) return false;
  const file = files[0];
  if (files.length !== 1 || !/\.zip$/i.test(file.name)) {
    zipImport.message = '请选择一个 ZIP 文件';
    return false;
  }
  selectedZip.value = file;
  zipCardVersion.value++;
  resetZipProgress();
  return true;
}

function selectZipFromInput(event: Event) {
  const input = event.currentTarget as HTMLInputElement;
  if (chooseZip(input.files)) void nextTick(() => zipSubmit.value?.focus({ preventScroll: true }));
  input.value = '';
}

function moveZipDrag(event: DragEvent) {
  const transfer = event.dataTransfer;
  if (!transfer) return;
  if (zipBusy.value || clearingZip.value || !transfer.types.includes('Files')) {
    transfer.dropEffect = 'none';
    return;
  }
  transfer.dropEffect = 'copy';
  clearTimeout(leaveTimer);
  const card = event.currentTarget as HTMLElement;
  const bounds = (zipDropArea.value ?? card).getBoundingClientRect();
  const x = Math.max(8, Math.min(event.clientX + 10, window.innerWidth - 146));
  const y = Math.max(8, Math.min(event.clientY + 11, window.innerHeight - 50));
  const point = { x: (event.clientX - bounds.left) / bounds.width, y: (event.clientY - bounds.top) / bounds.height };
  if (zipDrag.value?.phase === 'moving' && zipDrag.value.point.x === point.x && zipDrag.value.point.y === point.y) return;
  clearTimeout(landingTimer);
  zipDrag.value = { phase: 'moving', x, y, point, label: 'ZIP 文件' };
}

function leaveZipCard(event: DragEvent) {
  const card = event.currentTarget as HTMLElement;
  if (zipDrag.value?.phase !== 'moving'
    || (event.relatedTarget instanceof Node && card.contains(event.relatedTarget))) return;
  const bounds = card.getBoundingClientRect();
  const stillInside = event.clientX > bounds.left && event.clientX < bounds.right
    && event.clientY > bounds.top && event.clientY < bounds.bottom;
  if (stillInside && !event.relatedTarget) {
    // A native drag can leave a child or be canceled without a related target.
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => { zipDrag.value = undefined; }, 90);
  } else {
    zipDrag.value = undefined;
  }
}

function dropZip(event: DragEvent) {
  clearTimeout(leaveTimer);
  const motion = zipDrag.value;
  const files = event.dataTransfer?.files;
  if (!chooseZip(files) || !motion || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    zipDrag.value = undefined;
    return;
  }
  const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
  zipDrag.value = {
    ...motion,
    phase: 'landing',
    x: bounds.left + bounds.width / 2 - 67,
    y: bounds.top + bounds.height / 2 - 20,
    label: files?.[0]?.name || 'ZIP 文件',
  };
  clearTimeout(landingTimer);
  landingTimer = setTimeout(() => { zipDrag.value = undefined; }, 240);
}

function removeZip() {
  if (zipBusy.value || clearingZip.value) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    finishZipRemoval();
    return;
  }
  clearingZip.value = true;
  clearingTimer = setTimeout(finishZipRemoval, 300);
}

function finishZipRemoval() {
  selectedZip.value = undefined;
  clearingZip.value = false;
  resetZipProgress();
  void nextTick(() => zipDropArea.value?.focus({ preventScroll: true }));
}

function resetZipProgress() {
  zipArtResolved.value = false;
  Object.assign(zipImport, { phase: 'ready', written: 0, total: 0, message: '' });
}

async function writeZipEntry(entry: JSZip.JSZipObject, path: string) {
  if (entry.dir) {
    const existing = await sys.fs.stat(path);
    if (!existing) await sys.fs.mkdir(path);
    else if (!existing.isDirectory) throw new Error(`目录与现有文件重名：${path}`);
    return;
  }
  await sys.fs.writeFile(path, await entry.async('text'));
}

async function importZipFile() {
  const file = selectedZip.value;
  if (!file || zipBusy.value || clearingZip.value) return;
  zipArtResolved.value = false;
  Object.assign(zipImport, { phase: 'reading', written: 0, total: 0, message: '' });

  const path = join('/', targetPath.value.trim()).replace(/\/$/, '') || '/';
  let failure = '无法打开目标目录';
  try {
    if (!(await sys.fs.stat(path))?.isDirectory) {
      zipImport.phase = 'error';
      zipImport.message = '目标目录不存在';
      return;
    }

    failure = '无法读取 ZIP，请检查文件是否损坏或加密';
    const zip = await JSZip.loadAsync(file, { createFolders: true });
    const entries = Object.values(zip.files)
      .map((entry) => ({ entry, destination: join(path, entry.name).replace(/\/$/, '') || '/' }))
      .filter(({ entry, destination }) => !entry.dir || destination !== path);
    const prefix = path === '/' ? path : `${path}/`;
    if (entries.some(({ destination }) => destination === path || !destination.startsWith(prefix))) {
      throw new Error('ZIP 条目超出目标目录');
    }
    zipImport.total = entries.length;
    zipImport.phase = 'writing';

    for (const { entry, destination } of entries) {
      failure = `无法写入「${entry.name}」`;
      await writeZipEntry(entry, destination);
      zipImport.written++;
    }

    zipImport.phase = 'done';
  } catch {
    zipImport.phase = 'error';
    zipImport.message = zipImport.written ? `${failure}，已导入 ${zipImport.written} 项` : failure;
  } finally {
    if (zipImport.written) sys.emitEvent('file.props.edit');
  }
}
</script>
<style scoped>
.container {
  display: flex;
  flex-direction: row;
  height: calc(100% - 40px);
  user-select: none;
}

.nav {
  width: var(--settings-sidebar-width, 200px);
  flex-shrink: 0;
  overflow: auto;
  background: #f0f0f0;
}
.nav h2 {
  margin: 22px 16px 14px;
  font-size: 15px;
  font-weight: 600;
}
.nav button {
  position: relative;
  display: block;
  width: 100%;
  min-height: 44px;
  padding: 8px 16px;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 14px;
  text-align: left;
}
.nav button:hover,
.nav button:focus-visible {
  background: #e1e1e1;
}
.nav button[aria-current]::before {
  content: '';
  position: absolute;
  inset: 11px auto 11px 0;
  width: 3px;
  background: #0078d7;
}

.setting {
  /* flex: 1; */
  min-width: 0;
  padding: 18px 28px 30px;
  width: 100%;
  background-color: white;
  overflow-y: auto;
}

.setting-title {
  margin: 0 0 22px;
  font-size: 28px;
  font-weight: 400;
  line-height: 1.3;
  display: flex;
  justify-content: flex-start;
  width: 100%;
}

.setting-item {
  display: flex;
  flex-direction: row;
  justify-content: flex-start;
  align-items: flex-start;
  margin-bottom: 20px;
  gap: 20px;
}
.tip {
  font-size: 12px;
  color: #999;
}
.setting-item label {
  display: block;
  width: 130px;
  flex-shrink: 0;
  text-align: right;
}

.zip-import {
  max-width: 410px;
  --zip-accent: #0078d7;
  --zip-muted: #526477;
}

.zip-target {
  display: grid;
  gap: 6px;
  margin-bottom: 16px;
  font-size: 14px;
}

.zip-target input {
  min-width: 0;
  height: 34px;
  padding: 0 9px;
  border: 1px solid #a5b0ba;
  color: inherit;
  font: inherit;
}

.zip-card {
  --zip-preview-height: clamp(145px, 30vh, 208px);
  display: grid;
  min-height: calc(var(--zip-preview-height) + 86px);
  box-sizing: border-box;
  padding: 8px;
  border: 1px solid #d4dee7;
  border-radius: 10px;
  background: #fff;
  box-shadow: 0 5px 14px #243d5614;
  transition: border-color 150ms, box-shadow 150ms;
}

.zip-card.is-dragging {
  border-color: #557c9a;
  box-shadow: 0 9px 20px #243d5624;
}

.zip-dropzone,
.zip-file-card {
  grid-area: 1 / 1;
  min-width: 0;
  position: relative;
}

.zip-dropzone {
  display: grid;
  place-items: center;
  overflow: hidden;
  border: 1px dashed #9daebc;
  border-radius: 7px;
  background-color: #f5f7f9;
  color: #1e3c55;
  font: inherit;
  cursor: pointer;
}

.zip-dropzone.over-file {
  z-index: 2;
}

.zip-dropzone:hover,
.is-dragging .zip-dropzone {
  border-color: #365975;
}

.zip-drop-label {
  position: relative;
  display: grid;
  justify-items: center;
  gap: 11px;
  padding: 10px 14px;
  pointer-events: none;
}

.zip-upload-icon {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 10px;
  background: white;
  box-shadow: 0 1px 3px #20395125;
  font-size: 26px;
  line-height: 1;
}

.zip-file-card {
  z-index: 1;
  display: grid;
  grid-template-rows: var(--zip-preview-height) auto;
  gap: 8px;
  background: #fff;
  animation: zip-file-in 240ms cubic-bezier(.16, 1, .3, 1) both;
}

@keyframes zip-file-in {
  from { opacity: .46; transform: scale(.965); }
}

.is-clearing .zip-file-card {
  pointer-events: none;
  animation: zip-file-out 300ms ease-in both;
}

@keyframes zip-file-out {
  55% { opacity: 1; transform: scale(1); }
  to { opacity: 0; transform: scale(.94); }
}

.zip-preview {
  position: relative;
  overflow: hidden;
  border-radius: 7px;
  background: #e9eff5;
}

.zip-details {
  display: grid;
  align-content: start;
  gap: 5px;
  min-width: 0;
  padding: 0 3px;
}

.zip-file-line {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--zip-muted);
  white-space: nowrap;
}

.zip-file-line strong {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  color: #18344c;
}

.zip-remove {
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 20px;
  line-height: 1.2;
  cursor: pointer;
}

.zip-progress {
  height: 5px;
  border-radius: 1px;
  overflow: hidden;
  background: #dbe5ee;
}

.zip-progress span {
  display: block;
  height: 100%;
  width: var(--zip-progress);
  background: var(--zip-accent);
  position: relative;
  transition: width 160ms linear;
}

.zip-import[data-phase='done'] .zip-progress span {
  transition: none;
}

.zip-import[data-phase='writing'] .zip-progress span::after {
  content: '';
  position: absolute;
  inset: 0 0 0 auto;
  width: min(15px, 100%);
  background: repeating-conic-gradient(#dbe5ee 0% 25%, transparent 0% 50%) 0 0 / 4px 4px;
  mask-image: linear-gradient(90deg, transparent, #000);
}

.zip-import[data-phase='reading'] .zip-progress span {
  width: 22%;
  animation: zip-reading 1s ease-in-out infinite alternate;
}

@keyframes zip-reading {
  to { transform: translateX(355%); }
}

.zip-actions {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  margin-top: 10px;
}

.zip-status {
  min-height: 16px;
  margin: 0;
  color: var(--zip-muted);
  font-size: 12px;
  line-height: 16px;
}

.zip-status.is-complete { color: #187543; }

.zip-error {
  flex: 1;
  min-height: 36px;
  margin: 0;
  padding-top: 6px;
  color: #a52621;
  font-size: 13px;
  overflow-wrap: anywhere;
}

.zip-drag-chip {
  position: fixed;
  z-index: 10000;
  top: 0;
  left: 0;
  display: flex;
  align-items: center;
  gap: 7px;
  width: 132px;
  padding: 5px 8px 5px 5px;
  border: 1px solid #c4ced7;
  border-radius: 7px;
  background: #fff;
  color: #17334a;
  box-shadow: 0 4px 12px #1a314840;
  font: 600 12px/1.25 system-ui, sans-serif;
  pointer-events: none;
  transform: translate3d(var(--chip-x), var(--chip-y), 0) rotate(-5deg);
  transition: transform 75ms ease-out;
}

.zip-drag-chip.is-landing {
  opacity: 0;
  transform: translate3d(var(--chip-x), var(--chip-y), 0) scale(.68);
  transition: transform 220ms cubic-bezier(.2, .75, .36, 1), opacity 190ms ease 20ms;
}

.zip-chip-icon {
  display: grid;
  place-items: center;
  width: 31px;
  height: 27px;
  flex: 0 0 auto;
  border-radius: 4px;
  background: #e0edf9;
  color: #1b5c92;
  font-size: 9px;
}

.zip-chip-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.zip-submit {
  min-width: 72px;
  min-height: 32px;
  border: 1px solid transparent;
  background: var(--zip-accent);
  color: white;
  font: inherit;
  cursor: pointer;
}

.zip-submit:hover:not(:disabled) { background: #005fae; }
.zip-submit:disabled { background: #e5eaf0; color: var(--zip-muted); }
.zip-import button:disabled { cursor: default; }
.zip-remove:disabled { opacity: .45; }

.zip-import :focus-visible {
  outline: 2px solid var(--zip-accent);
  outline-offset: 2px;
}

@media (prefers-reduced-motion: reduce) {
  .zip-card,
  .zip-drag-chip,
  .zip-progress span { transition: none; }
  .zip-file-card,
  .is-clearing .zip-file-card,
  .zip-import[data-phase='reading'] .zip-progress span { animation: none; }
}
</style>
