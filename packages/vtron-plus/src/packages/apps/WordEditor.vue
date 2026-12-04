<template>
  <section ref="appRef" class="word-app office-window" @keydown="onKeyDown">
    <component :is="'style'">{{ styleSheet }}</component>
    <OfficeTitlebar class="word-titlebar" @close="closeWindow">
      <span class="word-mark" aria-hidden="true">W</span><strong>Word</strong>
      <button class="quick" title="保存 Ctrl+S" aria-label="保存" :disabled="busy" @mousedown.prevent @click="saveFile()">▣</button>
      <button class="quick" title="撤销 Ctrl+Z" aria-label="撤销" @mousedown.prevent @click="exec('undo')">
        ↶
      </button>
      <button class="quick" title="重做 Ctrl+Y" aria-label="重做" @mousedown.prevent @click="exec('redo')">
        ↷
      </button>
      <button class="document-title" title="重命名文档" @click="openModal('rename')">
        {{ documentName }}<span>⌄</span>
      </button>
      <span class="save-state" role="status">{{
        busy ? '正在处理…' : dirty ? '未保存' : filePath ? '已保存' : '本地文档'
      }}</span>
    </OfficeTitlebar>
    <nav class="word-tabs" aria-label="功能区" role="tablist">
      <button
        v-for="tab in visibleTabs"
        :key="tab"
        role="tab"
        :aria-selected="activeTab === tab"
        :class="{ active: activeTab === tab }"
        @click="activeTab = tab"
      >
        {{ tab }}
      </button>
    </nav>
    <div v-if="activeTab === '文件'" class="file-panel">
      <div class="file-actions">
        <button @click="createNew"><span>＋</span>新建空白文档</button>
        <button @click="showOpen"><span>▱</span>{{ office.standalone ? '打开文件' : '打开桌面文档' }}</button>
        <button v-if="!office.standalone" @click="importRef?.click()"><span>↥</span>从电脑导入</button>
        <button :disabled="busy" @click="saveFile()"><span>▣</span>保存</button>
        <button :disabled="busy" @click="showSaveAs()"><span>▣</span>另存为</button>
        <button v-if="!office.standalone" @click="exportDocument('docx')"><span>W</span>下载 DOCX</button>
        <button @click="exportDocument('html')"><span>⤓</span>下载 HTML</button>
        <button @click="exportDocument('txt')"><span>⤓</span>下载纯文本</button>
        <button @click="printDocument"><span>▤</span>打印 / 保存 PDF</button>
      </div>
      <div class="file-info">
        <h2>{{ documentName }}</h2>
        <p>{{ filePath || (office.standalone ? '尚未保存为文件' : '尚未保存到桌面') }}</p>
        <p>{{ charCount }} 字 · {{ paragraphCount }} 段</p>
      </div>
    </div>
    <div v-else class="word-ribbon" @mousedown="rememberSelection">
      <template v-if="activeTab === '开始'">
        <div class="ribbon-group clipboard-group">
          <div class="ribbon-controls">
            <button class="large-tool" @mousedown.prevent @click="pasteText"><b>▣</b>粘贴</button>
            <div class="stack">
              <button @mousedown.prevent @click="exec('cut')">剪切</button
              ><button @mousedown.prevent @click="exec('copy')">复制</button
              ><button @mousedown.prevent @click="exec('removeFormat')">清除格式</button>
            </div>
          </div>
          <span class="group-label">剪贴板</span>
        </div>
        <div class="ribbon-group">
          <div class="stack">
            <div class="tool-row">
              <select v-model="fontFamily" aria-label="字体" @change="exec('fontName', fontFamily)">
                <option>等线</option>
                <option>宋体</option>
                <option>微软雅黑</option>
                <option>Arial</option>
                <option>Calibri</option>
                <option>Times New Roman</option></select
              ><select v-model="fontSize" class="font-size" aria-label="字号" @change="applyFontSize">
                <option
                  v-for="size in [9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72]"
                  :key="size"
                  :value="size"
                >
                  {{ size }}
                </option>
              </select>
            </div>
            <div class="tool-row">
              <button
                :class="{ selected: formats.bold }"
                title="加粗 Ctrl+B"
                aria-label="加粗"
                @mousedown.prevent
                @click="exec('bold')"
              >
                <b>B</b></button
              ><button
                :class="{ selected: formats.italic }"
                title="斜体 Ctrl+I"
                aria-label="斜体"
                @mousedown.prevent
                @click="exec('italic')"
              >
                <i>I</i></button
              ><button
                :class="{ selected: formats.underline }"
                title="下划线 Ctrl+U"
                aria-label="下划线"
                @mousedown.prevent
                @click="exec('underline')"
              >
                <u>U</u></button
              ><button title="删除线" aria-label="删除线" @mousedown.prevent @click="exec('strikeThrough')">
                <s>ab</s></button
              ><button title="上标" aria-label="上标" @mousedown.prevent @click="exec('superscript')">
                x²</button
              ><button title="下标" aria-label="下标" @mousedown.prevent @click="exec('subscript')">x₂</button
              ><label class="color-control" title="文本突出显示颜色"
                ><span :style="{ background: highlightColor }">ab</span
                ><input
                  v-model="highlightColor"
                  type="color"
                  aria-label="文本突出显示颜色"
                  @input="exec('hiliteColor', highlightColor)" /></label
              ><label class="color-control" title="字体颜色"
                ><span :style="{ borderBottom: `3px solid ${textColor}` }">A</span
                ><input
                  v-model="textColor"
                  type="color"
                  aria-label="字体颜色"
                  @input="exec('foreColor', textColor)"
              /></label>
            </div>
          </div>
          <span class="group-label">字体</span>
        </div>
        <div class="ribbon-group">
          <div class="stack">
            <div class="tool-row">
              <button
                title="项目符号"
                aria-label="项目符号"
                @mousedown.prevent
                @click="exec('insertUnorderedList')"
              >
                ☷</button
              ><button title="编号" aria-label="编号" @mousedown.prevent @click="exec('insertOrderedList')">
                1≡</button
              ><button title="减少缩进" aria-label="减少缩进" @mousedown.prevent @click="exec('outdent')">
                ⇤</button
              ><button title="增加缩进" aria-label="增加缩进" @mousedown.prevent @click="exec('indent')">
                ⇥</button
              ><select
                v-model="lineHeight"
                aria-label="行距"
                @change="applyParagraphStyle('lineHeight', lineHeight)"
              >
                <option value="1">1.0</option>
                <option value="1.5">1.5</option>
                <option value="2">2.0</option>
              </select>
            </div>
            <div class="tool-row">
              <button
                v-for="(label, key) in alignments"
                :key="key"
                :title="label"
                :aria-label="label"
                @mousedown.prevent
                @click="exec(key)"
              >
                <span :class="['align-symbol', key]">≡</span></button
              ><button title="删除表格" aria-label="删除所在表格" @mousedown.prevent @click="deleteTable">
                ▦−
              </button>
            </div>
          </div>
          <span class="group-label">段落</span>
        </div>
        <div class="ribbon-group style-group">
          <div class="style-tiles">
            <button
              v-for="style in styles"
              :key="style.tag"
              :class="style.tag"
              @mousedown.prevent
              :aria-pressed="selectedStyle === style.id"
              @click="applyParagraphStyleId(style.id)"
            >
              <span>{{ style.sample }}</span
              >{{ style.name }}
            </button>
            <div class="stack style-actions">
              <select :value="selectedStyle" aria-label="段落样式" :disabled="readOnly" @change="applyParagraphStyleId(($event.target as HTMLSelectElement).value)">
                <option v-for="style in styleDefinitions" :key="style.id" :value="style.id">{{ style.name }}</option>
              </select>
              <div class="tool-row">
                <button :disabled="readOnly" @mousedown.prevent @click="openStyleEditor(false)">新建样式</button>
                <button :disabled="readOnly" @mousedown.prevent @click="openStyleEditor(true)">修改样式</button>
              </div>
            </div>
          </div>
          <span class="group-label">样式</span>
        </div>
        <div class="ribbon-group">
          <div class="stack">
            <button @click="openSearch(false)">⌕ 查找</button>
            <button @click="openSearch(true)">替换</button>
            <button @mousedown.prevent @click="selectAll">全选</button>
          </div>
          <span class="group-label">编辑</span>
        </div>
      </template>
      <template v-else-if="activeTab === '插入'">
        <div class="ribbon-group">
          <div class="ribbon-controls">
            <button
              class="large-tool"
              title="分页符 Ctrl+Enter"
              @mousedown.prevent
              @click="insertPageBreak"
            >
              <b>▤</b>分页符</button
            ><button class="large-tool" @click="openModal('table')"><b>▦</b>表格</button>
          </div>
          <span class="group-label">页面与表格</span>
        </div>
        <div class="ribbon-group">
          <div class="ribbon-controls">
            <button class="large-tool" :disabled="readOnly" @mousedown.prevent @click="insertToc">自动目录</button>
            <button class="large-tool" :disabled="readOnly" @click="openModal('header')">页眉</button>
            <button class="large-tool" :disabled="readOnly" @click="openModal('footer')">页脚</button>
          </div>
          <span class="group-label">文档结构</span>
        </div>
        <div class="ribbon-group">
          <div class="ribbon-controls">
            <button v-for="kind in noteKinds" :key="kind" class="large-tool"
              :disabled="readOnly" @mousedown.prevent @click="openNote(kind)">插入{{ noteLabels[kind] }}</button>
          </div>
          <span class="group-label">注释</span>
        </div>
        <div class="ribbon-group">
          <div class="ribbon-controls">
            <button class="large-tool" @click="imageRef?.click()"><b>▧</b>图片</button
            ><button class="large-tool" @click="openModal('link')"><b>↗</b>链接</button
            ><button class="large-tool" @mousedown.prevent @click="exec('unlink')"><b>⌁</b>取消链接</button>
          </div>
          <span class="group-label">插入内容</span>
        </div>
        <div class="ribbon-group">
          <div class="ribbon-controls">
            <button class="large-tool" @mousedown.prevent @click="exec('insertHorizontalRule')">
              <b>―</b>水平线</button
            ><button
              class="large-tool"
              @mousedown.prevent
              @click="insertHtml(wordEscape(new Date().toLocaleDateString('zh-CN')))"
            >
              <b>▣</b>日期</button
            ><button class="large-tool" @click="openModal('symbol')"><b>Ω</b>符号</button>
            <button class="large-tool" aria-label="公式" title="插入公式 Alt+="
              :disabled="readOnly" @mousedown.prevent @click="openEquation()"><b aria-hidden="true">∑</b>公式</button>
          </div>
          <span class="group-label">文本</span>
        </div>
      </template>
      <template v-else-if="activeTab === '布局'">
        <div class="ribbon-group">
          <div class="ribbon-controls">
            <label class="layout-field">
              页边距
              <select v-model="marginPreset" aria-label="页边距" :disabled="readOnly">
                <option
                  v-for="preset in marginPresets"
                  :key="preset.name"
                  :value="preset.name"
                  :disabled="!marginsFit(layout.width, layout.height, preset.margins)"
                >
                  {{ preset.name }}
                </option>
                <option value="" disabled>自定义</option>
              </select>
            </label>
            <label class="layout-field">
              纸张方向
              <select v-model="orientation" aria-label="纸张方向" :disabled="readOnly">
                <option
                  value="portrait"
                  :disabled="orientation !== 'portrait' && !marginsFit(layout.height, layout.width)"
                >
                  纵向
                </option>
                <option
                  value="landscape"
                  :disabled="orientation !== 'landscape' && !marginsFit(layout.height, layout.width)"
                >
                  横向
                </option>
              </select>
            </label>
            <label class="layout-field">
              纸张大小
              <select v-model="paperSize" aria-label="纸张大小" :disabled="readOnly">
                <option
                  v-for="paper in paperSizes"
                  :key="paper.name"
                  :value="paper.name"
                  :disabled="!marginsFit(...orientedSize(paper.width, paper.height))"
                >
                  {{ paper.name }}
                </option>
                <option value="" disabled>自定义</option>
              </select>
            </label>
            <button :disabled="readOnly" @click="openModal('margins')">自定义页边距</button>
          </div>
          <span class="group-label">{{ sections.length ? '页面设置 · 第 ' + (sectionIndex + 1) + ' 节' : '页面设置' }}</span>
        </div>
        <div class="ribbon-group">
          <div class="stack">
            <div class="tool-row">
              <select v-model="sectionBreakKind" aria-label="分节符类型" :disabled="readOnly">
                <option value="nextPage">下一页</option>
                <option value="continuous">连续</option>
                <option value="oddPage">奇数页</option>
                <option value="evenPage">偶数页</option>
              </select>
              <button :disabled="readOnly" @mousedown.prevent @click="insertSection">插入分节符</button>
            </div>
            <button :disabled="readOnly || sectionIndex < 1" @mousedown.prevent @click="mergeSection">合并上一节</button>
            <select v-if="sections.length" aria-label="当前节" :value="sectionIndex"
              @change="goToSection(sections[Number(($event.target as HTMLSelectElement).value)])">
              <option v-for="(_, index) in sections" :key="index" :value="index">第 {{ index + 1 }} 节</option>
            </select>
          </div>
          <span class="group-label">分节</span>
        </div>
        <div class="ribbon-group">
          <div class="ribbon-controls">
            <button class="large-tool" @mousedown.prevent @click="exec('outdent')"><b>⇤</b>减少缩进</button
            ><button class="large-tool" @mousedown.prevent @click="exec('indent')"><b>⇥</b>增加缩进</button
            ><label class="layout-field"
              >段落间距<select
                v-model="paragraphSpacing"
                @change="applyParagraphStyle('marginBottom', paragraphSpacing)"
              >
                <option value="0px">无</option>
                <option value="8pt">8 磅</option>
                <option value="12pt">12 磅</option>
                <option value="18pt">18 磅</option>
              </select></label
            >
            <button :disabled="readOnly" @mousedown.prevent @click="openModal('paragraph')">段落设置</button>
          </div>
          <span class="group-label">段落</span>
        </div>
      </template>
      <template v-else-if="activeTab === '引用'">
        <div class="ribbon-group">
          <div class="ribbon-controls">
            <button class="large-tool" :disabled="readOnly" @mousedown.prevent @click="insertToc">自动目录</button>
            <button v-for="kind in noteKinds" :key="kind" :disabled="readOnly"
              @mousedown.prevent @click="openNote(kind)">插入{{ noteLabels[kind] }}</button>
          </div>
          <span class="group-label">目录与注释</span>
        </div>
        <div class="ribbon-group">
          <div class="ribbon-controls">
            <button class="large-tool" :disabled="readOnly" @mousedown.prevent @click="openCaption">插入题注</button>
            <button class="large-tool" :disabled="readOnly" @mousedown.prevent @click="openReference">交叉引用</button>
          </div>
          <span class="group-label">题注与引用</span>
        </div>
        <div class="ribbon-group">
          <div class="ribbon-controls">
            <button :disabled="readOnly" @mousedown.prevent @click="openBookmark">书签</button>
            <button title="更新域 F9" @mousedown.prevent @click="updateReferenceFields">更新域</button>
          </div>
        </div>
        <div class="ribbon-group">
          <div class="stack">
            <label class="ribbon-control">样式
              <select aria-label="引文样式" :disabled="readOnly" :value="bibliography.style" @change="selectCitationStyle">
                <option v-if="bibliography.style === 'native'" value="native">{{ bibliography.native?.name || '原文档样式' }}</option>
                <option v-for="(style, key) in wordCitationStyles" :key="key" :value="key">{{ style.label }}</option>
              </select>
            </label>
            <div class="tool-row">
              <button :disabled="readOnly" @mousedown.prevent @click="openCitation()">插入引文</button>
              <button :disabled="readOnly" @mousedown.prevent @click="openWordSources">管理文献源</button>
              <button :disabled="readOnly" @mousedown.prevent @click="openBibliography">插入书目</button>
            </div>
          </div>
          <span class="group-label">引文与书目</span>
        </div>
      </template>
      <template v-else-if="activeTab === '审阅'">
        <div class="ribbon-group">
          <div class="stack">
            <button :disabled="readOnly" @mousedown.prevent @click="openComment()">新建批注</button>
            <button :aria-pressed="showComments" :disabled="!showReviewComments" @click="showComments = !showComments">批注窗格</button>
          </div>
          <span class="group-label">批注</span>
        </div>
        <div class="ribbon-group">
          <div class="ribbon-controls">
            <div class="stack">
              <button :disabled="readingMode" :aria-pressed="tracking" :class="{ pressed: tracking }" @mousedown.prevent @click="toggleTracking">修订</button>
              <button :disabled="readOnly" @mousedown.prevent @click="openModal('suggest')">建议修改</button>
            </div>
            <button :disabled="!changes.length" @mousedown.prevent @click="stepChange(-1)">上一处</button>
            <button :disabled="!changes.length" @mousedown.prevent @click="stepChange(1)">下一处</button>
          </div>
          <span class="group-label">修订</span>
        </div>
        <div class="ribbon-group">
          <select v-model="reviewView" aria-label="显示修订">
            <option v-for="(label, view) in wordReviewLabels" :key="view" :value="view">{{ label }}</option>
          </select>
          <span class="group-label">显示修订</span>
        </div>
        <div class="ribbon-group">
          <div class="ribbon-controls">
            <div class="stack">
              <button :disabled="readingMode || !changes.length" @mousedown.prevent @click="resolveChange(true)">接受</button>
              <button :disabled="readingMode || !changes.length" @mousedown.prevent @click="resolveChange(false)">拒绝</button>
            </div>
            <div class="stack">
              <button :disabled="readingMode || !changes.length" @mousedown.prevent @click="resolveChange(true, true)">全部接受</button>
              <button :disabled="readingMode || !changes.length" @mousedown.prevent @click="resolveChange(false, true)">全部拒绝</button>
            </div>
          </div>
          <span class="group-label">处理修订</span>
        </div>
        <div class="ribbon-group">
          <button class="large-tool" :disabled="busy" @mousedown.prevent @click="openCompare">比较文档</button>
        </div>
        <div v-if="currentChange" class="ribbon-group">
          <span>{{ wordRevisionLabel(currentChange) }} · {{ currentChange.author || '未知作者' }}</span>
          <span class="group-label">{{ changeIndex + 1 }} / {{ changes.length }}</span>
        </div>
      </template>
      <template v-else-if="activeTab === '视图'">
        <div class="ribbon-group">
          <div class="ribbon-controls">
            <label class="layout-field"
              ><span><input v-model="showRuler" type="checkbox" />标尺</span></label
            ><label class="layout-field"
              ><span><input v-model="readingMode" type="checkbox" />阅读模式</span></label
            ><label class="layout-field"><span><input v-model="navigationOpen" type="checkbox" />导航窗格</span></label
            ><label class="layout-field" :title="canPaginate ? undefined : '当前浏览器不支持分页编辑'">
              <span><input v-model="showPages" type="checkbox" :disabled="!canPaginate" />分页视图</span>
            </label>
          </div>
          <span class="group-label">显示</span>
        </div>
        <div class="ribbon-group">
          <div class="ribbon-controls">
            <button class="large-tool" @click="zoom = 100"><b>100%</b>实际大小</button
            ><button class="large-tool" @click="fitWidth"><b>↔</b>适合窗口</button
            ><button class="large-tool" @click="printDocument"><b>▤</b>打印</button>
          </div>
          <span class="group-label">缩放与打印</span>
        </div>
      </template>
      <template v-else-if="activeTab === '表格布局'">
        <div class="ribbon-group">
          <div class="ribbon-controls">
            <div class="stack">
              <button :disabled="readOnly" @mousedown.prevent @click="editTable('rowBefore')">上方插入行</button>
              <button :disabled="readOnly" @mousedown.prevent @click="editTable('rowAfter')">下方插入行</button>
            </div>
            <div class="stack">
              <button :disabled="readOnly" @mousedown.prevent @click="editTable('columnBefore')">左侧插入列</button>
              <button :disabled="readOnly" @mousedown.prevent @click="editTable('columnAfter')">右侧插入列</button>
            </div>
            <div class="stack">
              <button :disabled="readOnly" @mousedown.prevent @click="editTable('deleteRow')">删除行</button>
              <button :disabled="readOnly" @mousedown.prevent @click="editTable('deleteColumn')">删除列</button>
              <button :disabled="readOnly" @mousedown.prevent @click="deleteTable">删除表格</button>
            </div>
          </div>
          <span class="group-label">行与列</span>
        </div>
        <div class="ribbon-group">
          <div class="stack">
            <button :disabled="readOnly || !hasTableSelection" @mousedown.prevent @click="editTable('merge')">合并单元格</button>
            <button :disabled="readOnly" @mousedown.prevent @click="openModal('splitCells')">拆分单元格</button>
          </div>
          <span class="group-label">合并与拆分</span>
        </div>
        <div class="ribbon-group">
          <div class="stack">
            <button :disabled="readOnly" @mousedown.prevent @click="openModal('columnWidth')">设置列宽</button>
            <button :disabled="readOnly" @mousedown.prevent @click="editTable('distribute')">平均分布列</button>
          </div>
          <span class="group-label">单元格大小</span>
        </div>
        <div class="ribbon-group">
          <div class="stack">
            <button :disabled="readOnly" :aria-pressed="tableHasHeader" @mousedown.prevent @click="editTable('header')">重复标题行</button>
          </div>
          <span class="group-label">数据</span>
        </div>
      </template>
      <template v-else-if="activeTab === '图片格式'">
        <div class="ribbon-group">
          <div class="ribbon-controls">
            <button class="large-tool" :disabled="readOnly" @mousedown.prevent @click="openPictureDialog(false)">大小和位置</button>
            <button class="large-tool" :disabled="readOnly" @mousedown.prevent @click="openPictureDialog(true)">裁剪</button>
          </div>
          <span class="group-label">图片设置</span>
        </div>
        <div class="ribbon-group">
          <div class="ribbon-controls">
            <select aria-label="文字环绕" :value="selectedPictureWrap" :disabled="readOnly" @change="setPictureWrap(($event.target as HTMLSelectElement).value)">
              <option v-for="(label, mode) in wordPictureWrapLabels" :key="mode" :value="mode">{{ label }}</option>
            </select>
            <button :disabled="readOnly" @mousedown.prevent @click="deletePicture">删除图片</button>
          </div>
          <span class="group-label">排列</span>
        </div>
      </template>
    </div>
    <div class="word-body">
      <WordNavigation v-if="navigationOpen" ref="navigationRef" :editor="documentSurface" :workspace="workspaceRef"
        :revision="revision" :read-only="readOnly" :page-count="papers.length" :current-page="currentPage"
        @page="goToPage" @close="closeNavigation" @replace="replaceMatches" @report="report" />
    <main ref="workspaceRef" class="word-workspace" @scroll.passive="schedulePageScroll">
      <div class="document-spread"
        :class="{ sectioned: separateSections, continuous: continuousFlow, paginated: showPages }"
        :style="{ width: `${((spreadWidth || pageWidth) * zoom) / 100}px` }">
        <div
          v-if="showRuler"
          class="word-ruler"
          :style="{
            paddingLeft: `${(pagePadding.left * zoom) / 100}px`,
            paddingRight: `${(pagePadding.right * zoom) / 100}px`,
          }"
        >
          <span v-for="n in 16" :key="n">{{ n - 1 }}</span>
        </div>
        <div
          class="page-shell"
          :style="{ width: `${((spreadWidth || pageWidth) * zoom) / 100}px`, minHeight: separateSections ? 0 : `${(pageHeight * zoom) / 100}px` }"
        >
          <article
            ref="pageRef"
            class="word-page"
            :style="{
              ...wordPageFlowStyle(layout),
              '--word-page-gap': wordPageGap + 'px',
              width: `${spreadWidth || pageWidth}px`,
              minHeight: separateSections ? 0 : `${pageHeight}px`,
              padding: separateSections ? 0 : pagePaddingCss,
              zoom: `${zoom}%`,
            }"
          >
            <div v-if="showPages" class="paper-backgrounds">
              <div
                v-for="(paper, index) in papers"
                :key="index"
                class="word-paper"
                :style="{ left: paper.left + 'px', top: paper.top + 'px', width: paper.width + 'px', height: paper.height + 'px' }"
              >
                <template v-for="kind in pageTextKinds" :key="kind">
                  <div
                    v-if="paper.blankBefore === undefined && paper.text[kind].text"
                    class="page-text"
                    :aria-label="kind === 'header' ? '页眉' : '页脚'"
                    :style="{
                      [kind === 'header' ? 'top' : 'bottom']: paper.text[kind].distance / 15 + 'px',
                      left: paper.layout.margins.left / 15 + 'px',
                      right: paper.layout.margins.right / 15 + 'px',
                      textAlign: paper.text[kind].align,
                    }"
                    @dblclick="editPageText(kind, paper.section, paper.variant)"
                  >{{ resolvePageText(paper.text[kind].text, index + 1, papers.length) }}</div>
                </template>
              </div>
            </div>
            <template v-for="kind in pageTextKinds" :key="kind">
              <div v-if="!showPages && !sections.length && firstPageText[kind].text" class="page-text" :aria-label="kind === 'header' ? '页眉' : '页脚'"
                :style="{
                  [kind === 'header' ? 'top' : 'bottom']: layout[kind].distance / 15 + 'px',
                  left: pagePadding.left + 'px', right: pagePadding.right + 'px',
                  textAlign: firstPageText[kind].align,
                }" @dblclick="!readOnly && openModal(kind)">{{ firstPageText[kind].text }}</div>
            </template>
            <div
              v-show="reviewView === 'all'"
              :id="draftKey"
              ref="editorRef"
              class="editor-content word-content"
              :data-word-style-scope="draftKey"
              :class="{ 'selecting-table-cells': hasTableSelection }"
              role="textbox"
              aria-label="文档正文"
              aria-multiline="true"
              :style="{ minHeight: editorMinHeight }"
              :contenteditable="!readOnly"
              spellcheck="false"
              @beforeinput="onBeforeInput"
              @compositionstart="onCompositionStart"
              @compositionend="onCompositionEnd"
              @input="onInput"
              @cut="onEditorCut"
              @paste="onPaste"
              @drop="onDrop"
              @load.capture="schedulePaperMeasure"
              @pointerdown="startEditorPointer"
              @pointermove="moveEditorPointer"
              @pointerup="finishEditorPointer"
              @lostpointercapture="cancelEditorPointer"
              @pointerleave="leaveTableBoundary"
              @mousedown="selectTableRangeWithShift"
              @click="onEditorClick"
              @dblclick="onEditorDoubleClick"
            ></div>
            <div v-if="reviewView !== 'all'" ref="reviewRef"
              class="editor-content word-content"
              :data-word-style-scope="draftKey"
              :aria-label="wordReviewLabels[reviewView]"
              :style="{ minHeight: editorMinHeight }"
              data-word-review-preview
              @click="onEditorClick" @load.capture="schedulePaperMeasure"
              v-html="reviewPreview.body?.innerHTML || ''"></div>
            <aside v-if="displayedNotes.length" class="word-notes" aria-label="注释">
              <template v-for="kind in noteKinds" :key="kind">
                <section v-if="displayedNotes.some(note => note.kind === kind)">
                  <h3>{{ noteLabels[kind] }}</h3>
                  <ol>
                    <li v-for="note in displayedNotes.filter(item => item.kind === kind)" :key="note.number">
                      <button @click="openNote(kind, note.element)">{{ note.text || '（空）' }}</button>
                    </li>
                  </ol>
                </section>
              </template>
            </aside>
          </article>
        </div>
      </div>
    </main>
      <aside v-if="showComments && showReviewComments" class="comment-pane" aria-label="批注窗格">
        <header>
          <strong>批注（{{ visibleComments.length }}）</strong>
          <button aria-label="关闭批注窗格" @click="showComments = false">×</button>
        </header>
        <label class="comment-filter">筛选
          <select v-model="commentFilter">
            <option value="all">全部批注</option>
            <option value="active">待解决</option>
            <option value="resolved">已解决</option>
          </select>
        </label>
        <p v-if="!visibleComments.length">暂无{{ commentFilter === 'active' ? '待解决的' : commentFilter === 'resolved' ? '已解决的' : '' }}批注</p>
        <article v-for="(entry, index) in visibleComments" :key="entry.start.dataset.wordComment"
          :class="{ current: selectedComment === entry.start, resolved: entry.resolved }">
          <button class="comment-link" :aria-label="'定位批注 ' + (index + 1)"
            @click="locateComment(entry)">
            <strong>{{ entry.author || '未知作者' }}</strong>
            <span v-if="entry.resolved" class="comment-state">已解决</span>
            <span>{{ entry.text }}</span>
          </button>
          <ol v-if="entry.replies.length" class="comment-replies" aria-label="回复">
            <li v-for="reply in entry.replies" :key="reply.id">
              <strong>{{ reply.author || '未知作者' }}</strong>
              <p>{{ reply.text }}</p>
              <div v-if="selectedComment === entry.start && !readOnly && !entry.resolved" class="comment-actions">
                <button @click="openCommentReply(entry, reply)">编辑回复</button>
                <button @click="deleteCommentReply(entry, reply)">删除回复</button>
              </div>
            </li>
          </ol>
          <div v-if="selectedComment === entry.start && !readOnly" class="comment-actions">
            <button v-if="!entry.resolved" @click="openCommentReply(entry)">回复</button>
            <button v-if="!entry.resolved" @click="openComment(entry)">编辑批注</button>
            <button @click="setCommentResolved(entry, !entry.resolved)">{{ entry.resolved ? '重新打开' : '解决' }}</button>
            <button @click="deleteComment(entry)">删除批注</button>
          </div>
        </article>
      </aside>
    </div>
    <footer class="word-status">
      <button v-if="papers.length" class="status-pages" title="打开页码导航" @click="openPages">第 {{ currentPage }} 页，共 {{ papers.length }} 页</button>
      <span>{{ charCount }} 字</span><span class="status-paragraphs">{{ paragraphCount }} 段</span
      ><span class="status-message" role="status">{{
        statusMessage || (reviewView !== 'all' ? '修订预览' : readOnly ? '阅读模式' : '编辑模式')
      }}</span
      ><button title="缩小" aria-label="缩小" @click="zoom = Math.max(40, zoom - 10)">−</button
      ><input v-model.number="zoom" type="range" min="40" max="160" step="10" aria-label="缩放比例" /><button
        title="放大"
        aria-label="放大"
        @click="zoom = Math.min(160, zoom + 10)"
      >
        ＋</button
      ><button class="zoom-value" @click="zoom = 100">{{ zoom }}%</button>
    </footer>
    <Teleport to="body">
      <div v-if="tableResizeGuide" class="table-resize-guide" aria-hidden="true"
        :style="{ left: tableResizeGuide.left + 'px', top: tableResizeGuide.top + 'px', height: tableResizeGuide.height + 'px' }"></div>
      <button v-if="pictureHandle && !modal" class="word-picture-resize" aria-label="调整图片大小"
        :style="{ left: pictureHandle.left + 'px', top: pictureHandle.top + 'px' }"
        @pointerdown="startPictureResize" @pointermove="movePicturePointer" @pointerup="finishPicturePointer"
        @lostpointercapture="cancelPicturePointer" @keydown.enter.prevent="openPictureDialog(false)"></button>
      <div v-if="pictureGuide" class="word-picture-guide" aria-hidden="true"
        :style="{ left: pictureGuide.left + 'px', top: pictureGuide.top + 'px', width: pictureGuide.width + 'px', height: pictureGuide.height + 'px' }"></div>
    </Teleport>
    <input
      ref="importRef"
      class="hidden-input"
      type="file"
      :accept="office.standalone ? '.docx,.html,.htm,.txt' : '.vtdoc,.html,.htm,.txt,.docx'"
      @change="importDocument"
    />
    <input
      ref="imageRef"
      class="hidden-input"
      type="file"
      accept="image/png,image/jpeg,image/gif,image/webp"
      @change="insertImage"
    />
    <div v-if="modal" class="word-modal-backdrop" @click.self="closeModal" @keydown.esc.stop="closeModal">
      <form
        class="word-modal"
        :class="{ 'format-modal': ['style', 'paragraph', 'source', 'citation', 'equation'].includes(modal) }"
        role="dialog"
        aria-modal="true"
        :aria-label="modalTitle"
        @submit.prevent="submitModal"
      >
        <header>
          <h2>{{ modalTitle }}</h2>
          <button type="button" aria-label="关闭对话框" :disabled="comparing" @click="closeModal">×</button>
        </header>
        <template v-if="modal === 'rename' || modal === 'save'"
          ><label>文件名<input v-model="modalValue" autofocus maxlength="100" /></label>
          <p v-if="modal === 'save'" class="modal-note">保存到桌面，使用 .vtdoc 格式。</p></template
        >
        <template v-else-if="modal === 'open'"
          ><label
            >文件路径<input v-model="modalValue" autofocus placeholder="/C/Users/Desktop/文档.vtdoc"
          /></label>
          <div class="recent-files">
            <button
              v-for="file in desktopFiles"
              :key="file.path"
              type="button"
              @click="modalValue = file.path"
            >
              ▱ {{ file.name }}
            </button>
            <p v-if="!desktopFiles.length">桌面暂无可编辑文档</p>
          </div>
          <button
            type="button"
            @click="
              closeModal();
              importRef?.click();
            "
          >
            从电脑导入…
          </button></template
        >
        <template v-else-if="modal === 'compare'">
          <template v-for="(label, slot) in compareLabels" :key="slot">
            <label>{{ label }}
              <input type="file" :accept="compareAccept" :disabled="comparing" @change="pickCompareSource(slot, $event)" />
            </label>
            <label v-if="!office.standalone && desktopFiles.length">从桌面选择{{ label }}
              <select :value="compareSources[slot].path" :disabled="comparing"
                @change="pickComparePath(slot, $event)">
                <option value="">选择桌面文件</option>
                <option v-for="file in desktopFiles" :key="file.path" :value="file.path">{{ file.name }}</option>
              </select>
            </label>
          </template>
          <label>修订作者<input v-model="compareOptions.author" :disabled="comparing" maxlength="100" required /></label>
          <label>比较粒度<select v-model="compareOptions.granularity" :disabled="comparing">
            <option value="word">按字词</option>
            <option value="grapheme">按字符</option>
          </select></label>
          <label class="compare-check"><input v-model="compareOptions.formatting" type="checkbox" :disabled="comparing" />比较格式</label>
        </template>
        <template v-else-if="modal === 'sources'">
          <label v-if="bibliography.sources.length">文献源
            <select v-model="selectedSourceTag" size="6">
              <option v-for="source in bibliography.sources" :key="source.tag" :value="source.tag">{{ sourceOption(source) }}</option>
            </select>
          </label>
          <p v-else class="modal-note">此文档暂无文献源</p>
          <div class="tool-row">
            <button type="button" @click="openSourceEditor('sources')">新建文献源</button>
            <button type="button" :disabled="!selectedSource" @click="selectedSource && openSourceEditor('sources', selectedSource)">编辑文献源</button>
            <button type="button" :disabled="!selectedSource || selectedSourceInUse" @click="deleteWordSource">删除文献源</button>
          </div>
          <p v-if="selectedSourceInUse" class="modal-note">请先移除正文中使用此文献源的引文</p>
        </template>
        <WordSourceFields v-else-if="modal === 'source'" v-model="sourceDraft" />
        <template v-else-if="modal === 'citation'">
          <div v-for="(item, index) in citationItems" :key="index" class="citation-item">
            <label>文献源<select v-model="item.tag" required>
              <option value="" disabled>选择文献源</option>
              <option v-for="source in bibliography.sources" :key="source.tag" :value="source.tag">{{ sourceOption(source) }}</option>
            </select></label>
            <div class="citation-locators">
              <label>引用页码<input v-model.trim="item.pages" maxlength="80" /></label>
              <label>卷<input v-model.trim="item.volume" maxlength="80" /></label>
            </div>
            <details class="citation-options">
              <summary>引文选项</summary>
              <div class="citation-locators">
                <label>前缀<input v-model="item.prefix" maxlength="200" /></label>
                <label>后缀<input v-model="item.suffix" maxlength="200" /></label>
              </div>
              <div class="tool-row">
                <label class="compare-check"><input v-model="item.hideAuthor" type="checkbox" />隐藏作者</label>
                <label class="compare-check"><input v-model="item.hideYear" type="checkbox" />隐藏年份</label>
                <label class="compare-check"><input v-model="item.hideTitle" type="checkbox" />隐藏标题</label>
              </div>
            </details>
            <button v-if="citationItems.length > 1" type="button" :aria-label="'移除来源 ' + (index + 1)" @click="citationItems.splice(index, 1)">移除来源</button>
          </div>
          <div class="tool-row">
            <button type="button" @click="openSourceEditor('citation')">新建文献源</button>
            <button type="button" :disabled="citationItems.length >= bibliography.sources.length || citationItems.length >= 30"
              @click="citationItems.push({ tag: '' })">添加另一来源</button>
          </div>
        </template>
        <template v-else-if="modal === 'bibliography'">
          <label>书目标题<select v-model="bibliographyHeading">
            <option>参考文献</option><option>书目</option><option>引用作品</option><option value="">无标题</option>
          </select></label>
        </template>
        <WordEquationControls v-else-if="modal === 'equation'" v-model:latex="equationLatex"
          v-model:display="equationDisplay" :original="originalEquation" @compiled="compiledEquation = $event" />
        <template v-else-if="modal === 'caption'">
          <label>标签<select v-model="captionLabel">
            <option value="图">图</option><option value="表">表</option><option value="公式">公式</option>
            <option value="">自定义标签</option>
          </select></label>
          <label v-if="!captionLabel">自定义标签<input v-model.trim="customCaptionLabel" maxlength="40" required /></label>
          <label>编号格式<select v-model="captionFormat">
            <option v-for="(label, format) in wordNumberFormats" :key="format" :value="format">{{ label }}</option>
          </select></label>
          <label>位置<select v-model="captionPosition">
            <option value="before">所选项上方</option><option value="after">所选项下方</option>
          </select></label>
          <label>题注文字<input v-model="modalValue" /></label>
        </template>
        <template v-else-if="modal === 'reference'">
          <label>引用类型<select v-model="referenceType">
            <option v-for="(label, type) in referenceTypes" :key="type" :value="type">{{ label }}</option>
          </select></label>
          <label>引用内容<select v-model="referencePart">
            <option v-for="(label, part) in referenceParts" :key="part" :value="part">{{ label }}</option>
          </select></label>
          <label>引用目标<select v-model="referenceIndex" size="5" required>
            <option v-for="(target, index) in referenceTargets" :key="index" :value="index">{{ target.label }}</option>
          </select></label>
          <p v-if="!referenceTargets.length" class="modal-note">此类引用暂无可用目标</p>
          <label class="compare-check"><input v-model="referenceLink" type="checkbox" />插入为超链接</label>
        </template>
        <template v-else-if="modal === 'bookmark'">
          <label>书签名<input v-model.trim="modalValue" maxlength="40" required /></label>
          <template v-if="namedBookmarks.length">
            <label>已有书签<select v-model="selectedBookmark">
              <option v-for="bookmark in namedBookmarks" :key="bookmark.name" :value="bookmark.name">{{ bookmark.name }}</option>
            </select></label>
            <div class="tool-row">
              <button type="button" :disabled="!selectedBookmark" @click="goToSelectedBookmark">转到</button>
              <button type="button" :disabled="!selectedBookmark" @click="deleteSelectedBookmark">删除书签</button>
            </div>
          </template>
        </template>
        <template v-else-if="modal === 'table'"
          ><div class="table-fields">
            <label>行数<input v-model.number="tableRows" type="number" min="1" max="30" required /></label
            ><label
              >列数<input v-model.number="tableCols" type="number" min="1" max="12" required
            /></label></div
        ></template>
        <template v-else-if="modal === 'link'"
          ><label>显示文本<input v-model="linkText" /></label
          ><label>链接地址<input v-model="modalValue" placeholder="https://" required /></label
        ></template>
        <template v-else-if="modal === 'comment'">
          <label>批注作者<input v-model="commentAuthor" :readonly="!!editingComment" required /></label>
          <label>批注内容<textarea v-model="modalValue" rows="4" required /></label>
        </template>
        <template v-else-if="modal === 'commentReply'">
          <label>回复作者<input v-model="commentAuthor" :readonly="!!editingReply" required /></label>
          <label>回复内容<textarea v-model="modalValue" rows="4" required
            @keydown.ctrl.enter.prevent="submitModal" @keydown.meta.enter.prevent="submitModal" /></label>
        </template>
        <template v-else-if="modal === 'splitCells'">
          <div class="table-fields">
            <label>拆分行数<input v-model.number="splitRows" type="number" min="1" max="30" required /></label>
            <label>拆分列数<input v-model.number="splitCols" type="number" min="1" max="30" required /></label>
          </div>
        </template>
        <template v-else-if="modal === 'columnWidth'">
          <label>列宽（毫米）<input v-model.number="columnWidthMm" type="number" min="1" step="0.1" required /></label>
        </template>
        <template v-else-if="modal === 'picture'">
          <WordPictureControls :draft="pictureDraft" :crop-mode="pictureCropMode" :src="pictureDraftSrc" :ratio="pictureDraftRatio" />
        </template>
        <template v-else-if="modal === 'paragraph'">
          <WordParagraphControls :draft="paragraphDraft" />
        </template>
        <template v-else-if="modal === 'style'">
          <div class="style-fields">
            <label>样式名称<input v-model.trim="styleDraft.name" maxlength="100" required /></label>
            <label>基于样式
              <select v-model="styleDraft.basedOn" aria-label="基于样式" :disabled="styleDraft.id === 'Normal'">
                <option value="">无</option>
                <option v-for="style in styleDefinitions.filter(item => item.id !== styleDraft.id)" :key="style.id" :value="style.id">{{ style.name }}</option>
              </select>
            </label>
            <label>大纲级别<select v-model.number="styleDraft.outline" aria-label="大纲级别">
              <option :value="0">正文</option><option v-for="level in 9" :key="level" :value="level">级别 {{ level }}</option>
            </select></label>
            <label>后续段落样式<select v-model="styleDraft.next" aria-label="后续段落样式">
              <option value="">相同样式</option>
              <option v-for="style in styleDefinitions" :key="style.id" :value="style.id">{{ style.name }}</option>
            </select></label>
            <label>字体<input v-model.trim="styleDraft.font" maxlength="100" placeholder="继承字体" /></label>
            <label>字号（磅）<input v-model.number="styleDraft.size" type="number" min="1" max="819" step="0.5" required /></label>
            <label>字体颜色<input v-model="styleDraft.color" type="color" /></label>
            <div class="style-font-toggles">
              <label><span><input v-model="styleDraft.bold" type="checkbox" />加粗</span></label>
              <label><span><input v-model="styleDraft.italic" type="checkbox" />斜体</span></label>
            </div>
          </div>
          <WordParagraphControls :draft="paragraphDraft" />
        </template>
        <template v-else-if="modal === 'suggest'">
          <label>作者<input v-model="suggestAuthor" required maxlength="120" /></label>
          <label>修改后文字<textarea v-model="modalValue" rows="4" /></label>
        </template>
        <template v-else-if="modal === 'note'">
          <label>{{ noteLabels[noteKind] }}内容<textarea v-model="modalValue" rows="4" :readonly="readOnly" required /></label>
          <button v-if="editingNote && !readOnly" type="button" @click="removeNote">删除{{ noteLabels[noteKind] }}</button>
        </template>
        <template v-else-if="modal === 'header' || modal === 'footer'">
          <div class="page-text-options">
            <label><span><input type="checkbox" v-model="pageTextSettings.differentFirstPage" />首页不同</span></label>
            <label><span><input type="checkbox" v-model="pageTextSettings.differentOddEven" />奇偶页不同</span></label>
          </div>
          <label v-if="pageTextSettings.differentFirstPage || pageTextSettings.differentOddEven">
            页面类型
            <select v-model="pageTextVariant" aria-label="页面类型">
              <option value="default">{{ pageTextSettings.differentOddEven ? '奇数页' : '常规页' }}</option>
              <option v-if="pageTextSettings.differentFirstPage" value="first">首页</option>
              <option v-if="pageTextSettings.differentOddEven" value="even">偶数页</option>
            </select>
          </label>
          <label v-if="sectionIndex > 0"><span><input type="checkbox" v-model="pageTextLinked" />链接到前一节</span></label>
          <label>{{ modalTitle }}内容<textarea :disabled="pageTextLinked" ref="pageTextInput" v-model="pageTextDraft.text" rows="3" /></label>
          <div class="tool-row">
            <button type="button" :disabled="pageTextLinked" @click="insertPageField('{页码}')">插入页码</button>
            <button type="button" :disabled="pageTextLinked" @click="insertPageField('{总页数}')">插入总页数</button>
          </div>
          <label>对齐方式<select :disabled="pageTextLinked" v-model="pageTextDraft.align" aria-label="对齐方式">
            <option value="left">左对齐</option><option value="center">居中</option><option value="right">右对齐</option>
          </select></label>
        </template>
        <div v-else-if="modal === 'margins'" class="margin-fields">
          <label v-for="side in wordMarginSides" :key="side">
            {{ marginLabels[side] }}（毫米）
            <input
              v-model.number="marginInputs[side]"
              type="number"
              :min="side === 'top' || side === 'bottom' ? undefined : 0"
              step="any"
              required
            />
          </label>
        </div>
        <template v-else-if="modal === 'symbol'"
          ><div class="symbol-grid">
            <button
              v-for="symbol in '©®™€¥℃°±×÷≠≤≥∞√∑αβπΩ→←↑↓✓★'"
              :key="symbol"
              type="button"
              @click="
                insertHtml(wordEscape(symbol));
                closeModal();
              "
            >
              {{ symbol }}
            </button>
          </div></template
        >
        <p v-if="modalError" class="modal-error" role="alert">{{ modalError }}</p>
        <footer v-if="modal === 'sources'">
          <button type="button" @click="closeModal">关闭</button>
        </footer>
        <footer v-else-if="modal !== 'symbol'">
          <button type="button" :disabled="comparing" @click="modal === 'source' ? returnFromSourceEditor() : closeModal()">取消</button
          ><button class="primary" type="submit"
            :disabled="(modal === 'compare' && (!canCompare || comparing)) || (modal === 'reference' && !referenceTargets.length) ||
              (modal === 'citation' && !bibliography.sources.length) || (modal === 'equation' && !compiledEquation)">
            {{
              modal === 'open'
                ? '打开'
                : modal === 'compare'
                  ? comparing ? '正在比较…' : '比较'
                : modal === 'save' || modal === 'source' || (modal === 'citation' && editingCitation) || (modal === 'equation' && editingEquation)
                  ? '保存'
                  : ['table', 'link', 'caption', 'reference', 'citation', 'bibliography', 'equation'].includes(modal)
                    ? '插入'
                    : modal === 'bookmark' ? '添加'
                    : modal === 'commentReply'
                      ? editingReply ? '保存回复' : '发送回复'
                      : '确定'
            }}
          </button>
        </footer>
      </form>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import { compositionRange, editRange, inlineEdit, ownInsertion, recordTextChange, textFragment } from './office/wordTracking';
import { compareWordDocuments, type WordCompareOptions } from './office/wordCompare';
import {
  createWordBibliographyBlock, createWordCitation, defaultWordBibliography, emptyWordSource, normalizeWordBibliography, normalizeWordCitation,
  normalizeWordSource, readWordCitation, refreshWordBibliography, wordBibliographySelector, wordCitationNodes, wordCitationSelector,
  wordCitationStyles, wordSourceKey, type WordBibliography, type WordBibliographySource, type WordCitationItem, type WordCitationStyle,
} from './office/wordBibliography';
import {
  describeWordEquation, readWordEquation, wordEquationDisplay, wordEquationMarker, wordEquationSelector, wordEquationSource,
} from './office/wordMath';
import {
  createWordBookmark, createWordField, readWordField, refreshWordFields, rekeyWordBookmarks, wordBookmarkRange,
  wordBookmarks, wordBookmarkSelector, wordCaptionFields, wordFieldSelector, wordNumberFormats, wordSequenceName, type WordNumberFormat,
} from './office/wordFields';
import {
  recordWordParagraphEdit, recordWordParagraphFormats, recordWordRunFormats, replaceWordBlocks, wordParagraphDeletionRange,
} from './office/wordRevisionEditing';
import {
  projectWordRevisions, readWordBreakChange, resolveAllWordRevisions, resolveWordRevision, wordAdjacentParagraph,
  wordBlockChange, wordReviewAuthor, wordReviewLabels, wordRevisionEntries, wordRevisionLabel, wordRevisionSelector, type WordReviewView, type WordRevision,
} from './office/wordRevisions';
import { wordColorHex, type WordRunFormat } from './office/wordRunFormat';
import { sectionPrintCss, splitWordSection, styleWordSections } from './office/wordSections';
import { commentMarker, rekeyComments, wordComments, type CommentThread, type WordComment, type WordCommentReply } from './office/wordComments';
import { collectWordNotes, noteKinds, noteLabels, noteListHtml, noteMarker, type NoteKind, type WordNote } from './office/wordNotes';
import { refreshWordListStarts } from './office/wordNumbering';
import { refreshWordToc, setWordTocPages, tocMarker, wordHeadings } from './office/wordToc';
import {
  pageTextKinds, pageTextPair, pageTextVariantAt, pageTextVariants, resolvePageText,
  type PageTextKind, type PageTextVariant,
} from './office/wordPageText';
import { findWordPaper, markTerminalPageBreak, measureWordPapers, sharesWordPageFlow, wordPageFlowStyle, wordPageGap, type WordPaper } from './office/wordPagination';
import wordDocumentCss from './office/wordDocument.css?inline';
import WordParagraphControls from './office/WordParagraphControls.vue';
import WordPictureControls from './office/WordPictureControls.vue';
import WordSourceFields from './office/WordSourceFields.vue';
import WordEquationControls from './office/WordEquationControls.vue';
import {
  fitWordPicture, makeWordPicture, normalizeWordPicture, readWordPicture, wordPictureCropSides, wordPictureSelector,
  wordPictureSize, wordPictureSource, wordPictureWrapLabels, wordPictureWraps, type WordPicture, type WordPictureDraft,
} from './office/wordPictures';
import {
  applyDirectWordParagraph, copyWordTabLayout, directWordParagraph, layOutWordTabs, mergeWordTabs, wordParagraphDraft,
  wordParagraphFromDraft, wordParagraphSelector, wordTabMarker, type WordParagraphFormat,
} from './office/wordParagraph';
import {
  defaultWordStyles, normalizeWordStyles, resolveWordStyles, wordStyleOf, wordStyleSheet, type WordParagraphStyle,
} from './office/wordStyles';
import {
  deleteWordTableAxis, insertWordTableAxis, mergeWordTableCells, readWordTable, setWordTableHeaderRows,
  setWordTableWidths, splitWordTableCell, wordSelectedCells, wordTableSelection, wordTableWidths,
} from './office/wordTables';
import OfficeTitlebar from './office/OfficeTitlebar.vue';
import { saveOfficeDownload, useOfficeFiles } from './office/officeFiles';
import { saveWordDocxSource, wordParagraphSource, type WordDocxSource } from './office/wordDocxSource';
import WordNavigation from './office/WordNavigation.vue';
import {
  documentSections,
  sectionLayout,
  wordDefaultLayout,
  wordEscape,
  wordMarginSides,
  wordMmToTwips,
  wordPageBreak,
  wordPageLayout,
  wordReadDocx,
  wordSafeUrl,
  wordSanitize,
  wordTwipsToMm,
  wordWriteDocx,
  type WordDocument,
  type WordMargins,
  type WordPageLayout,
} from './office/wordFormats';

const appRef = ref<HTMLElement>();
const editorRef = ref<HTMLElement>();
const reviewRef = ref<HTMLElement>();
const pageRef = ref<HTMLElement>();
const workspaceRef = ref<HTMLElement>();
const importRef = ref<HTMLInputElement>();
const imageRef = ref<HTMLInputElement>();
const tabs = ['文件', '开始', '插入', '布局', '引用', '审阅', '视图'];
const activeTab = ref('开始');
const tableContext = shallowRef<{ table: HTMLTableElement; anchor: HTMLTableCellElement; focus: HTMLTableCellElement }>();
const hasTableSelection = computed(() => !!tableContext.value && tableContext.value.anchor !== tableContext.value.focus);
const tableHasHeader = computed(() => !!tableContext.value?.table.tHead?.rows.length);
const selectedPicture = shallowRef<HTMLElement>();
const selectedPictureWrap = computed(() => selectedPicture.value ? readWordPicture(selectedPicture.value).wrap : 'inline');
const visibleTabs = computed(() => [
  ...tabs, ...(tableContext.value ? ['表格布局'] : []), ...(selectedPicture.value ? ['图片格式'] : []),
]);
const pictureHandle = shallowRef<{ left: number; top: number }>();
const pictureGuide = shallowRef<{ left: number; top: number; width: number; height: number }>();
const pictureDraft = ref<WordPictureDraft>({ ...normalizeWordPicture(), alt: '' });
const pictureDraftSrc = ref('');
const pictureDraftRatio = ref(1);
const pictureCropMode = ref(false);
let initialPictureDraft: WordPictureDraft | undefined;
let initialPictureModel: WordPicture | undefined;
const documentName = ref('新建文档');
const filePath = ref('');
let docxSource: WordDocxSource | undefined;
const office = useOfficeFiles();
const { win } = office;
const dirty = ref(false);
const busy = ref(false);
const statusMessage = ref('');
const fontFamily = ref('等线');
const fontSize = ref(12);
const textColor = ref('#18212f');
const highlightColor = ref('#fff29a');
const lineHeight = ref('1.5');
const paragraphSpacing = ref('8pt');
const layout = ref(wordPageLayout());
const sections = shallowRef<HTMLElement[]>([]);
const currentSection = shallowRef<HTMLElement>();
const sectionIndex = computed(() => currentSection.value ? sections.value.indexOf(currentSection.value) : -1);
const sectionBreakKind = ref<WordPageLayout['sectionStart']>('nextPage');
const firstPageText = computed(() => pageTextPair(layout.value, pageTextVariantAt(layout.value, 1)));
const spreadWidth = ref(0);
const marginPresets = [
  { name: '普通', margins: wordDefaultLayout.margins },
  { name: '窄', margins: { top: 720, right: 720, bottom: 720, left: 720 } },
  { name: '适中', margins: { top: 1440, right: 1080, bottom: 1440, left: 1080 } },
  { name: '宽', margins: { top: 1440, right: 2880, bottom: 1440, left: 2880 } },
];
const paperSizes = [
  { name: 'A4', width: wordDefaultLayout.width, height: wordDefaultLayout.height },
  { name: 'A5', width: 8391, height: 11906 },
  { name: 'Letter', width: 12240, height: 15840 },
  { name: 'Legal', width: 12240, height: 20160 },
];
const marginLabels = { top: '上', right: '右', bottom: '下', left: '左' };
const marginInputs = reactive({ top: 0, right: 0, bottom: 0, left: 0 });
const marginPreset = computed({
  get: () =>
    marginPresets.find((preset) =>
      wordMarginSides.every((side) => preset.margins[side] === layout.value.margins[side])
    )?.name || '',
  set: (name) => {
    const preset = marginPresets.find((item) => item.name === name);
    if (preset) applyLayout({ ...layout.value, margins: preset.margins });
  },
});
const orientation = computed({
  get: () => layout.value.orientation,
  set: (value: WordPageLayout['orientation']) => {
    if (value === layout.value.orientation) return;
    const { width, height } = layout.value;
    applyLayout({ ...layout.value, orientation: value, width: height, height: width });
  },
});
const paperSize = computed({
  get: () =>
    paperSizes.find(({ width, height }) => {
      const [w, h] = orientedSize(width, height);
      // Word producers round ISO paper sizes slightly differently.
      return Math.abs(w - layout.value.width) <= 2 && Math.abs(h - layout.value.height) <= 2;
    })?.name || '',
  set: (name) => {
    const paper = paperSizes.find((item) => item.name === name);
    if (!paper) return;
    const [width, height] = orientedSize(paper.width, paper.height);
    applyLayout({ ...layout.value, width, height });
  },
});
const zoom = ref(90);
const showRuler = ref(true);
const canPaginate = typeof CSS !== 'undefined' && CSS.supports('column-height', '100px') && CSS.supports('column-wrap', 'wrap');
const showPages = ref(canPaginate);
const continuousFlow = computed(() => showPages.value && sharesWordPageFlow(sections.value));
const separateSections = computed(() => !!sections.value.length && !continuousFlow.value);
const papers = shallowRef<WordPaper[]>([]);
const currentPage = ref(1);
let headingPages: number[] = [];
let paperResize: ResizeObserver | undefined;
let paperFrame = 0;
let scrollFrame = 0;
let targetPageScroll: number | undefined;
const readingMode = ref(false);
const reviewView = ref<WordReviewView>('all');
const readOnly = computed(() => readingMode.value || reviewView.value !== 'all');
const showReviewComments = computed(() => reviewView.value === 'all' || reviewView.value === 'simple');
const documentSurface = computed(() => reviewView.value === 'all' ? editorRef.value : reviewRef.value);
const plainText = ref('');
const charCount = computed(() => plainText.value.replace(/\s+/g, '').length);
const paragraphCount = computed(() =>
  plainText.value.trim() ? plainText.value.trim().split(/\n+/).length : 0
);
const pageWidth = computed(() => layout.value.width / 15);
const pageHeight = computed(() => layout.value.height / 15);
const pagePadding = computed(() => {
  const { top, right, bottom, left } = layout.value.margins;
  return { top: Math.abs(top) / 15, right: right / 15, bottom: Math.abs(bottom) / 15, left: left / 15 };
});
const pagePaddingCss = computed(() =>
  wordMarginSides.map((side) => `${pagePadding.value[side]}px`).join(' ')
);
const formats = reactive({ bold: false, italic: false, underline: false });
const alignments = {
  justifyLeft: '左对齐',
  justifyCenter: '居中',
  justifyRight: '右对齐',
  justifyFull: '两端对齐',
};
const styles = [
  { tag: 'p', id: 'Normal', name: '正文', sample: 'AaBb' },
  { tag: 'h1', id: 'Heading1', name: '标题 1', sample: '标题' },
  { tag: 'h2', id: 'Heading2', name: '标题 2', sample: '标题' },
];
const styleDefinitions = ref(defaultWordStyles());
const effectiveStyles = computed(() => resolveWordStyles(styleDefinitions.value));
const styleSheet = computed(() => wordStyleSheet(draftKey, effectiveStyles.value));
const selectedStyle = ref('Normal');
const paragraphDraft = ref(wordParagraphDraft());
let originalParagraphDraft = wordParagraphDraft();
const styleDraft = reactive({ id: '', name: '', basedOn: '', next: '', outline: 0, font: '', size: 12, color: '#18212f', bold: false, italic: false });
let originalStyleDraft = { ...styleDraft };
let previousStyle: WordParagraphStyle | undefined;
let pendingNextStyle = '';
const navigationOpen = ref(false);
const navigationRef = ref<InstanceType<typeof WordNavigation>>();
const revision = ref(0);
let savedRange: Range | null = null;
let replacing = false;
let draftTimer: ReturnType<typeof setTimeout> | undefined;
let messageTimer: ReturnType<typeof setTimeout> | undefined;
const draftKey = `vtron-word-draft:${Date.now()}:${Math.random().toString(36).slice(2)}`;
type Modal = '' | 'rename' | 'save' | 'open' | 'compare' | 'table' | 'splitCells' | 'columnWidth' | 'paragraph' | 'style' | 'picture' | 'link' | 'symbol' | 'margins' | PageTextKind | 'note' | 'suggest' | 'comment' | 'commentReply' | 'caption' | 'reference' | 'bookmark'
  | 'citation' | 'bibliography' | 'sources' | 'source' | 'equation';
const modal = ref<Modal>('');
const comments = shallowRef<WordComment[]>([]);
const selectedComment = shallowRef<HTMLElement>();
const editingComment = shallowRef<WordComment>();
const editingReply = shallowRef<WordCommentReply>();
const showComments = ref(false);
const commentFilter = ref<'all' | 'active' | 'resolved'>('all');
const visibleComments = computed(() => comments.value.filter(entry =>
  commentFilter.value === 'all' || entry.resolved === (commentFilter.value === 'resolved')));
const commentAuthor = ref('作者');
const changes = shallowRef<WordRevision[]>([]);
const changeIndex = ref(0);
const currentChange = computed(() => changes.value[changeIndex.value]);
const suggestAuthor = ref('作者');
const tracking = ref(false);
let composingOriginal: DocumentFragment | undefined;
const notes = shallowRef<WordNote[]>([]);
const bibliography = shallowRef(defaultWordBibliography());
const reviewPreview = computed(() => {
  // A projected view keeps the editable DOM and the browser's undo history intact.
  const refreshed = revision.value;
  const editor = editorRef.value;
  if (!refreshed || !editor || reviewView.value === 'all') return {};
  const body = editor.cloneNode(true) as HTMLElement;
  projectWordRevisions(body, reviewView.value);
  refreshOutline(body);
  refreshWordBibliography(body, bibliography.value);
  refreshWordFields(body);
  refreshWordListStarts(body);
  refreshWordToc(body);
  return { body, notes: collectWordNotes(body) };
});
const displayedNotes = computed(() => reviewView.value === 'all' ? notes.value : reviewPreview.value.notes || []);
const editorMinHeight = computed(() =>
  (separateSections.value || displayedNotes.value.length ? 0 : Math.max(0, pageHeight.value - pagePadding.value.top - pagePadding.value.bottom)) + 'px');
const noteKind = ref<NoteKind>('footnote');
const editingNote = shallowRef<HTMLElement>();
const pageTextInput = ref<HTMLTextAreaElement>();
const pageTextSettings = ref(wordPageLayout());
const pageTextVariant = ref<PageTextVariant>('default');
const pageTextMode = computed(() => modal.value === 'footer' ? 'footer' : 'header');
const pageTextDraft = computed(() => pageTextPair(pageTextSettings.value, pageTextVariant.value)[pageTextMode.value]);
const pageTextLinked = computed({
  get: () => pageTextPair(pageTextSettings.value, pageTextVariant.value).linked[pageTextMode.value],
  set: (linked: boolean) => {
    const variant = pageTextVariant.value;
    const kind = pageTextMode.value;
    const draft = pageTextPair(pageTextSettings.value, variant);
    draft.linked[kind] = linked;
    const previous = sections.value[sectionIndex.value - 1];
    if (linked && previous)
      draft[kind] = { ...pageTextPair(sectionLayout(previous), variant)[kind], distance: draft[kind].distance };
  },
});
watch(
  () => [pageTextSettings.value.differentFirstPage, pageTextSettings.value.differentOddEven],
  ([first, even]) => {
    if ((pageTextVariant.value === 'first' && !first) || (pageTextVariant.value === 'even' && !even))
      pageTextVariant.value = 'default';
  }
);
const modalValue = ref('');
const modalError = ref('');
const linkText = ref('');
const tableRows = ref(3);
const tableCols = ref(3);
const splitRows = ref(1);
const splitCols = ref(2);
const columnWidthMm = ref(10);
const desktopFiles = ref<{ name: string; path: string }[]>([]);
const compareLabels = { original: '原始文档', revised: '修订后文档' };
type CompareSlot = keyof typeof compareLabels;
type CompareSource = { file?: File; path: string };
const compareSources = reactive<Record<CompareSlot, CompareSource>>({ original: { path: '' }, revised: { path: '' } });
const compareOptions = reactive<WordCompareOptions>({ granularity: 'word', formatting: true, author: '' });
const compareAccept = office.standalone ? '.docx,.txt,.html,.htm' : '.docx,.txt,.html,.htm,.vtdoc';
const comparing = ref(false);
const canCompare = computed(() => Object.values(compareSources).every(source => source.file || source.path));
const selectedSourceTag = ref('');
const selectedSource = computed(() => bibliography.value.sources.find(source => source.tag === selectedSourceTag.value));
const selectedSourceInUse = computed(() => {
  if (modal.value !== 'sources' || !revision.value || !selectedSourceTag.value || !editorRef.value) return false;
  const key = wordSourceKey(selectedSourceTag.value);
  return wordCitationNodes(editorRef.value, true)
    .some(({ citation }) => citation.items.some(item => wordSourceKey(item.tag) === key));
});
const sourceDraft = ref(emptyWordSource());
const sourceReturn = ref<'sources' | 'citation'>('sources');
const citationItems = ref<WordCitationItem[]>([]);
const editingCitation = shallowRef<HTMLElement>();
const citationLocale = ref(1033);
const bibliographyHeading = ref('参考文献');
const equationLatex = ref('');
const equationDisplay = ref(false);
const editingEquation = shallowRef<HTMLElement>();
const originalEquation = shallowRef<Element>();
const compiledEquation = shallowRef<Element>();
let originalEquationLatex = '';
const captionLabel = ref('图');
const customCaptionLabel = ref('');
const captionFormat = ref<WordNumberFormat>('ARABIC');
const captionPosition = ref<'before' | 'after'>('after');
const captionAnchor = shallowRef<HTMLElement>();
const selectedBookmark = ref('');
const referenceTypes = { heading: '标题', caption: '题注', bookmark: '书签' };
const referenceType = ref<keyof typeof referenceTypes>('heading');
const referencePart = ref<'text' | 'number' | 'description' | 'page'>('text');
const referenceLink = ref(true);
const referenceIndex = ref(0);
const referenceParts = computed(() => referenceType.value === 'caption'
  ? { text: '整项题注', number: '标签和编号', description: '仅题注文字', page: '页码' }
  : { text: referenceType.value === 'heading' ? '标题文字' : '书签文字', page: '页码' });
const namedBookmarks = computed(() => {
  if (!revision.value || !editorRef.value || (modal.value !== 'bookmark' && modal.value !== 'reference')) return [];
  return Array.from(wordBookmarks(editorRef.value).values()).filter(bookmark => !bookmark.name.startsWith('_'));
});
type ReferenceChoice = { label: string; name?: string; block?: HTMLElement; seq?: HTMLElement };
const referenceTargets = computed<ReferenceChoice[]>(() => {
  const editor = editorRef.value;
  if (!revision.value || !editor || modal.value !== 'reference') return [];
  if (referenceType.value === 'bookmark')
    return namedBookmarks.value.map(({ name }) => ({ label: name, name }));
  if (referenceType.value === 'caption')
    return wordCaptionFields(editor).map(({ paragraph, field }) => ({ label: paragraph.textContent!.trim(), block: paragraph, seq: field }));
  return wordHeadings(editor).filter(block => !block.closest(`[data-word-block-change*='"kind":"del"']`))
    .map(block => ({ label: block.textContent!.trim(), block }));
});
watch(referenceType, () => {
  referenceIndex.value = 0;
  referencePart.value = 'text';
});
const modalTitle = computed(
  () =>
    ({
      rename: '重命名文档',
      save: '另存为',
      open: '打开文档',
      compare: '比较文档',
      citation: editingCitation.value ? '编辑引文' : '插入引文',
      bibliography: '插入书目',
      equation: editingEquation.value ? '编辑公式' : '插入公式',
      sources: '管理文献源',
      source: sourceDraft.value.tag ? '编辑文献源' : '新建文献源',
      caption: '插入题注',
      reference: '交叉引用',
      bookmark: '书签',
      table: '插入表格',
      splitCells: '拆分单元格',
      columnWidth: '列宽',
      paragraph: '段落',
      style: styleDraft.id ? '修改样式' : '新建样式',
      picture: pictureCropMode.value ? '裁剪图片' : '图片大小和位置',
      link: '插入链接',
      symbol: '插入符号',
      note: noteLabels[noteKind.value],
      suggest: '建议修改',
      comment: editingComment.value ? '编辑批注' : '新建批注',
      commentReply: editingReply.value ? '编辑回复' : '回复批注',
      margins: '自定义页边距',
      header: '页眉',
      footer: '页脚',
      '': '',
    })[modal.value]
);
const desktop = office.desktop;
function removeDraft(key = draftKey) {
  try {
    office.drafts?.removeItem(key);
  } catch {
    /* unavailable storage */
  }
}
function report(message: string) {
  statusMessage.value = message;
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => {
    statusMessage.value = '';
  }, 4500);
}
function currentText() {
  return documentSurface.value?.innerText || '';
}
watch(activeTab, tab => {
  if (tab !== '文件') plainText.value = currentText();
  syncPictureHandle();
}, { flush: 'post' });
function refreshOutline(root: HTMLElement) {
  for (const block of Array.from(root.querySelectorAll<HTMLElement>('[data-word-style],[data-word-outline]'))) {
    const style = effectiveStyles.value.get(wordStyleOf(block));
    block.dataset.wordOutline = block.dataset.wordOutlineExplicit ?? String(style?.outline || 0);
    if (block.dataset.wordOutline !== '0' && !/^H[1-6]$/.test(block.tagName)) {
      block.setAttribute('role', 'heading');
      block.setAttribute('aria-level', block.dataset.wordOutline);
    } else {
      block.removeAttribute('role');
      block.removeAttribute('aria-level');
    }
  }
}
function updateStats() {
  if (editorRef.value) {
    normalizeInsertedWordFields(editorRef.value);
    refreshOutline(editorRef.value);
    const current = documentSections(editorRef.value);
    if (current.length !== sections.value.length || current.some((node, i) => node !== sections.value[i]))
      refreshSections();
    comments.value = wordComments(editorRef.value);
    if (selectedComment.value && !editorRef.value.contains(selectedComment.value)) selectedComment.value = undefined;
    const previous = currentChange.value;
    changes.value = wordRevisionEntries(editorRef.value);
    for (const { node, kind, author } of changes.value) {
      if (kind === 'ins' && tracking.value && author === suggestAuthor.value.trim()) node.removeAttribute('contenteditable');
      else if (kind === 'ins' || kind === 'del') node.contentEditable = 'false';
    }
    const index = previous ? changes.value.findIndex(entry => entry.node === previous.node && entry.kind === previous.kind) : -1;
    changeIndex.value = index < 0 ? Math.max(0, Math.min(changeIndex.value, changes.value.length - 1)) : index;
    notes.value = collectWordNotes(editorRef.value);
    refreshWordBibliography(editorRef.value, bibliography.value);
    refreshWordFields(editorRef.value);
    refreshWordListStarts(editorRef.value);
    refreshWordToc(editorRef.value);
  }
  if (activeTab.value !== '文件') plainText.value = currentText();
  revision.value++;
}
watch([reviewView, revision], () => {
  if (activeTab.value !== '文件') plainText.value = currentText();
}, { flush: 'post' });
function persistDraft() {
  if (!dirty.value) return;
  try {
    office.drafts?.setItem(
      draftKey,
      JSON.stringify({
        path: filePath.value,
        name: documentName.value,
        html: editorRef.value?.innerHTML || '',
        styles: styleDefinitions.value,
        bibliography: bibliography.value,
        layout: layout.value,
        tracking: tracking.value,
        time: Date.now(),
      })
    );
  } catch {
    /* storage can be unavailable */
  }
}
function markDirty() {
  dirty.value = true;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(persistDraft, 500);
}
function orientedSize(width: number, height: number): [number, number] {
  return orientation.value === 'landscape' ? [height, width] : [width, height];
}
function marginsFit(width: number, height: number, margins = layout.value.margins) {
  return margins.left + margins.right < width && Math.abs(margins.top) + Math.abs(margins.bottom) < height;
}
function refreshSections() {
  const editor = editorRef.value;
  if (!editor) return;
  sections.value = documentSections(editor);
  styleWordSections(sections.value);
  spreadWidth.value = sections.value.reduce((width, el) => Math.max(width, sectionLayout(el).width / 15), 0);
  if (!currentSection.value || !sections.value.includes(currentSection.value))
    currentSection.value = sections.value[0];
  if (currentSection.value) layout.value = sectionLayout(currentSection.value);
}
function schedulePaperMeasure() {
  if (paperFrame) return;
  paperFrame = requestAnimationFrame(() => {
    paperFrame = 0;
    syncPictureHandle();
    const article = pageRef.value;
    const editor = documentSurface.value;
    const pageSections = reviewView.value === 'all' ? sections.value : editor ? documentSections(editor) : [];
    if (editor && article?.getClientRects().length)
      layOutWordTabs(editor, zoom.value / 100, paragraph => effectiveStyles.value.get(wordStyleOf(paragraph))?.paragraph.tabs || []);
    if (!showPages.value || !article) {
      for (const section of pageSections) section.style.removeProperty('margin-top');
      papers.value = [];
      headingPages = [];
      if (editor) setWordTocPages(editor, []);
      currentPage.value = 1;
      targetPageScroll = undefined;
      return;
    }
    // The file panel hides the workspace. Save and print still need the last
    // measured page count and the cached locations of the headings.
    if (!article.getClientRects().length) return;
    const pagedSections = separateSections.value ? pageSections : [];
    if (editor) for (const root of pagedSections.length ? pagedSections : [editor]) markTerminalPageBreak(root);
    papers.value = measureWordPapers(article, pagedSections, layout.value, zoom.value / 100);
    if (editor?.querySelector('[data-word-toc]')) {
      const origin = article.getBoundingClientRect().top;
      const scale = zoom.value / 100;
      headingPages = wordHeadings(editor, 3).map(heading => {
        const top = heading.getClientRects()[0]?.top ?? origin;
        return findWordPaper(papers.value, (top - origin) / scale) + 1;
      });
      setWordTocPages(editor, headingPages);
    } else headingPages = [];
    if (editor?.querySelector(wordFieldSelector)) {
      const origin = article.getBoundingClientRect().top;
      const scale = zoom.value / 100;
      refreshWordFields(editor, anchor => {
        const top = anchor.getClientRects()[0]?.top;
        return top === undefined ? undefined : findWordPaper(papers.value, (top - origin) / scale) + 1;
      });
    }
    if (!syncCaretPage()) syncVisiblePage();
  });
}
function pageAtViewportY(y: number) {
  const article = pageRef.value;
  if (!article || !papers.value.length) return 1;
  return findWordPaper(papers.value, (y - article.getBoundingClientRect().top) / (zoom.value / 100)) + 1;
}
function syncCaretPage() {
  if (document.activeElement !== editorRef.value || !papers.value.length) return false;
  const selection = window.getSelection();
  if (!selection?.focusNode || !editorRef.value?.contains(selection.focusNode)) return false;
  const caret = document.createRange();
  caret.setStart(selection.focusNode, selection.focusOffset);
  caret.collapse(true);
  const rect = caret.getClientRects()[0];
  if (!rect) return false;
  currentPage.value = pageAtViewportY(rect.top + rect.height / 2);
  return true;
}
function syncVisiblePage() {
  const viewport = workspaceRef.value;
  if (viewport && papers.value.length)
    currentPage.value = pageAtViewportY(viewport.getBoundingClientRect().top + 24);
}
function schedulePageScroll() {
  if (scrollFrame) return;
  scrollFrame = requestAnimationFrame(() => {
    scrollFrame = 0;
    syncPictureHandle();
    if (!showPages.value) return;
    if (targetPageScroll !== undefined && workspaceRef.value?.scrollTop === targetPageScroll) return;
    targetPageScroll = undefined;
    syncVisiblePage();
  });
}
function goToPage(page: number) {
  const paper = papers.value[page - 1];
  const workspace = workspaceRef.value;
  if (!paper || !workspace || !pageRef.value) return;
  const offset = pageRef.value.getBoundingClientRect().top - workspace.getBoundingClientRect().top;
  workspace.scrollTop += offset + paper.top * zoom.value / 100 - 12;
  targetPageScroll = workspace.scrollTop;
  currentPage.value = page;
}
function openPages() {
  if (activeTab.value === '文件') activeTab.value = '开始';
  navigationOpen.value = true;
  nextTick(() => navigationRef.value?.openPages());
}
function editPageText(kind: PageTextKind, section: HTMLElement | undefined, variant: PageTextVariant) {
  if (readOnly.value) return;
  if (section) {
    currentSection.value = section;
    layout.value = sectionLayout(section);
  }
  openModal(kind);
  pageTextVariant.value = variant;
}
watch([revision, layout, showPages, zoom, sections, reviewView], schedulePaperMeasure, { flush: 'post' });
function goToSection(section: HTMLElement) {
  if (!section) return;
  currentSection.value = section;
  layout.value = sectionLayout(section);
  const range = document.createRange();
  range.selectNodeContents(section.firstElementChild || section);
  range.collapse(true);
  selectEditorRange(range);
  section.scrollIntoView({ block: 'start', inline: 'nearest' });
}
function insertSection() {
  if (readOnly.value || !editorRef.value) return;
  restoreSelection();
  if (!savedRange) return;
  try {
    const next = splitWordSection(editorRef.value, savedRange, layout.value, sectionBreakKind.value);
    refreshSections();
    goToSection(next);
    onInput();
  } catch (error) {
    report(error instanceof Error ? error.message : '无法插入分节符');
  }
}
function mergeSection() {
  const current = currentSection.value;
  const previous = sections.value[sectionIndex.value - 1];
  if (readOnly.value || !current || !previous) return;
  // On removing a section break Word applies the following section's setup.
  const previousPage = sectionLayout(previous);
  const merged = sectionLayout(current);
  merged.sectionStart = previousPage.sectionStart;
  for (const variant of pageTextVariants) {
    const pair = pageTextPair(merged, variant);
    for (const kind of pageTextKinds)
      if (pair.linked[kind]) pair.linked[kind] = pageTextPair(previousPage, variant).linked[kind];
  }
  current.dataset.wordSection = JSON.stringify(merged);
  current.prepend(...Array.from(previous.childNodes));
  previous.remove();
  if (sections.value.length === 2) {
    layout.value = merged;
    current.replaceWith(...Array.from(current.childNodes));
  }
  refreshSections();
  if (currentSection.value) goToSection(currentSection.value);
  onInput();
}
function applyLayout(value: WordPageLayout) {
  layout.value = value;
  if (currentSection.value) {
    currentSection.value.dataset.wordSection = JSON.stringify(value);
    refreshSections();
  }
  markDirty();
}
function onInput(event?: Event) {
  if (replacing) return;
  if (event instanceof InputEvent && event.inputType === 'insertParagraph' && pendingNextStyle) {
    const paragraph = paragraphAt(window.getSelection()?.anchorNode);
    if (paragraph) assignStyle(paragraph, pendingNextStyle);
    pendingNextStyle = '';
    selectedStyle.value = wordStyleOf(paragraph);
  }
  updateStats();
  markDirty();
}
function rememberSelection() {
  const selection = window.getSelection();
  if (
    selection?.rangeCount &&
    editorRef.value?.contains(selection.anchorNode) &&
    editorRef.value.contains(selection.focusNode)
  )
    savedRange = selection.getRangeAt(0).cloneRange();
}
function trackSelection() {
  rememberSelection();
  const selection = window.getSelection();
  if (!savedRange || !editorRef.value?.contains(selection?.anchorNode || null)) return;
  syncTableContext(selection);
  const style = wordStyleOf(paragraphAt(selection?.anchorNode));
  selectedStyle.value = effectiveStyles.value.has(style) ? style : 'Normal';
  const node = savedRange.startContainer;
  const section = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('div[data-word-section]');
  if (section && section !== currentSection.value && sections.value.includes(section)) {
    currentSection.value = section;
    layout.value = sectionLayout(section);
  }
  for (const key of ['bold', 'italic', 'underline'] as const) formats[key] = document.queryCommandState(key);
  syncCaretPage();
}
function restoreSelection() {
  const editor = editorRef.value;
  if (!editor) return;
  editor.focus();
  const selection = window.getSelection();
  if (savedRange && editor.contains(savedRange.startContainer) && editor.contains(savedRange.endContainer)) {
    selection?.removeAllRanges();
    selection?.addRange(savedRange);
  } else {
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    selection?.removeAllRanges();
    selection?.addRange(range);
    savedRange = range;
  }
}
function commitRevision(edit: () => boolean) {
  const previous = replacing;
  replacing = true;
  let changed: boolean;
  try { changed = edit(); }
  finally { replacing = previous; }
  if (changed) {
    onInput();
    rememberSelection();
    trackSelection();
  }
  return changed;
}
function trackRunCommand(command: string, value?: string) {
  const editor = editorRef.value;
  const range = editor && tracking.value && editRange(editor);
  if (!editor || !range || range.collapsed) return false;
  let patch: WordRunFormat;
  if (command === 'bold' || command === 'italic' || command === 'underline' || command === 'strikeThrough') {
    const prop = command === 'strikeThrough' ? 'strike' : command;
    patch = { [prop]: !document.queryCommandState(command) };
  } else if (command === 'superscript' || command === 'subscript') {
    patch = { vertical: document.queryCommandState(command) ? 'baseline' : command === 'superscript' ? 'super' : 'sub' };
  } else if (command === 'fontName' && value) patch = { font: value };
  else if (command === 'fontSize' && value) patch = { halfPoints: Math.round(Number(value) * 2) };
  else if ((command === 'foreColor' || command === 'hiliteColor') && value)
    patch = { [command === 'foreColor' ? 'color' : 'highlight']: wordColorHex(value) };
  else if (command === 'removeFormat') patch = {};
  else return false;
  const updated = commitRevision(() => recordWordRunFormats(editor, range, wordReviewAuthor(suggestAuthor.value.trim()),
    before => command === 'removeFormat' ? {} : { ...before, ...patch }));
  if (!updated) report('请选择正文中可编辑的文字');
  return true;
}
function exec(command: string, value?: string) {
  if (readOnly.value) return;
  rememberSelection();
  restoreSelection();
  if (trackRunCommand(command, value)) return;
  if (tracking.value) {
    const align = { justifyLeft: 'left', justifyCenter: 'center', justifyRight: 'right', justifyFull: 'justify' } as const;
    if (command in align) {
      editParagraphs(paragraph => applyDirectWordParagraph(paragraph, {
        ...directWordParagraph(paragraph), align: align[command as keyof typeof align],
      }));
      return;
    }
    if ((command === 'indent' || command === 'outdent') && !paragraphAt(savedRange?.startContainer)?.closest('li')) {
      editParagraphs(paragraph => {
        const format = directWordParagraph(paragraph);
        const inherited = effectiveStyles.value.get(wordStyleOf(paragraph))?.paragraph.left || 0;
        const next = (format.left ?? inherited) + (command === 'indent' ? 720 : -720);
        applyDirectWordParagraph(paragraph, { ...format, left: Math.max(0, Math.min(31680, next)) });
      });
      return;
    }
  }
  const result = document.execCommand(command, false, value);
  if (!result && ['copy', 'cut'].includes(command)) report('请使用 Ctrl+C / Ctrl+X');
  else if (!['copy'].includes(command)) onInput();
  rememberSelection();
  trackSelection();
}
function applyFontSize() {
  if (readOnly.value) return;
  restoreSelection();
  if (trackRunCommand('fontSize', String(fontSize.value))) return;
  document.execCommand('fontSize', false, '7');
  editorRef.value?.querySelectorAll('font[size="7"]').forEach((font) => {
    (font as HTMLElement).style.fontSize = `${fontSize.value}pt`;
    font.removeAttribute('size');
  });
  onInput();
  rememberSelection();
}
function applyParagraphStyle(property: 'lineHeight' | 'marginBottom', value: string) {
  if (readOnly.value) return;
  editParagraphs(paragraph => {
    paragraph.style[property] = value;
    if (property === 'lineHeight') delete paragraph.dataset.wordLineRule;
  });
}
function paragraphAt(node?: Node | null) {
  const parent = node instanceof Element ? node : node?.parentElement;
  const paragraph = parent?.closest<HTMLElement>(wordParagraphSelector);
  return paragraph && paragraph !== editorRef.value && editorRef.value?.contains(paragraph)
    && !paragraph.closest('[data-word-toc]') ? paragraph : undefined;
}

function selectedParagraphs() {
  rememberSelection();
  restoreSelection();
  const selection = window.getSelection();
  if (!selection?.rangeCount || !editorRef.value) return [];
  if (selection.isCollapsed) {
    let paragraph = paragraphAt(selection.anchorNode);
    if (!paragraph) {
      document.execCommand('formatBlock', false, 'p');
      paragraph = paragraphAt(selection.anchorNode);
    }
    return paragraph ? [paragraph] : [];
  }
  const range = selection.getRangeAt(0);
  return Array.from(editorRef.value.querySelectorAll<HTMLElement>(wordParagraphSelector)).filter(el =>
    range.intersectsNode(el) && !el.closest('[data-word-toc]') && !el.querySelector(wordParagraphSelector));
}

function assignStyle(paragraph: HTMLElement, id: string) {
  paragraph.dataset.wordStyle = id;
  delete paragraph.dataset.wordOutlineExplicit;
}

function editParagraphs(edit: (block: HTMLElement) => void) {
  const paragraphs = selectedParagraphs();
  if (!paragraphs.length) return;
  if (!tracking.value) {
    paragraphs.forEach(edit);
    onInput();
    rememberSelection();
    return;
  }
  const range = editorRef.value && editRange(editorRef.value);
  const author = wordReviewAuthor(suggestAuthor.value.trim());
  if (!commitRevision(() => recordWordParagraphFormats(paragraphs, range, author, edit)))
    report('无法修订此选区的段落格式');
}

function applyParagraphStyleId(id: string) {
  if (readOnly.value || !effectiveStyles.value.has(id)) return;
  editParagraphs(paragraph => assignStyle(paragraph, id));
  selectedStyle.value = id;
}

function paragraphFormatAtSelection() {
  const paragraph = paragraphAt(savedRange?.startContainer);
  const style = effectiveStyles.value.get(wordStyleOf(paragraph));
  const direct = paragraph ? directWordParagraph(paragraph) : {};
  return {
    ...style?.paragraph, ...direct,
    tabs: mergeWordTabs(style?.paragraph.tabs || [], direct.tabs || []),
  };
}

function paragraphDiff() {
  const original = wordParagraphFromDraft(originalParagraphDraft);
  const after = wordParagraphFromDraft(paragraphDraft.value);
  if (!after.line || after.left === undefined || after.right === undefined || after.firstLine === undefined)
    throw new Error('请输入有效的缩进和行距');
  const changed = {} as WordParagraphFormat;
  for (const key of Object.keys(after) as Array<keyof WordParagraphFormat>) {
    if (JSON.stringify(original[key]) !== JSON.stringify(after[key])) Object.assign(changed, { [key]: after[key] });
  }
  return changed;
}

function tabsWithClears(tabs: NonNullable<WordParagraphFormat['tabs']>, inherited: NonNullable<WordParagraphFormat['tabs']>) {
  return [...tabs, ...inherited.filter(tab => !tabs.some(selected => selected.position === tab.position))
    .map(tab => ({ ...tab, align: 'clear' as const }))];
}

function applyParagraphSettings() {
  const changed = paragraphDiff();
  if (!Object.keys(changed).length) return;
  editParagraphs(paragraph => {
    const base = effectiveStyles.value.get(wordStyleOf(paragraph))?.paragraph;
    const direct = directWordParagraph(paragraph);
    const next = { ...direct, ...changed };
    if (changed.tabs) next.tabs = tabsWithClears(changed.tabs, base?.tabs || []);
    if (changed.line !== undefined || changed.lineRule !== undefined) {
      const draft = wordParagraphFromDraft(paragraphDraft.value);
      next.line = draft.line;
      next.lineRule = draft.lineRule;
    }
    applyDirectWordParagraph(paragraph, next);
  });
}

function openStyleEditor(editing: boolean) {
  if (readOnly.value) return;
  rememberSelection();
  previousStyle = editing ? styleDefinitions.value.find(style => style.id === selectedStyle.value) : undefined;
  const base = effectiveStyles.value.get(previousStyle?.id || selectedStyle.value);
  if (!base) return;
  Object.assign(styleDraft, {
    id: previousStyle?.id || '', name: previousStyle?.name || '',
    basedOn: editing ? previousStyle?.basedOn || '' : base.id,
    next: previousStyle?.next || '', outline: base.outline ?? 0,
    font: base.text.font || '', size: (base.text.halfPoints || 24) / 2,
    color: '#' + (base.text.color || '18212F').toLowerCase(),
    bold: base.text.bold === true, italic: base.text.italic === true,
  });
  originalStyleDraft = { ...styleDraft };
  paragraphDraft.value = wordParagraphDraft(editing ? base.paragraph : paragraphFormatAtSelection());
  originalParagraphDraft = JSON.parse(JSON.stringify(paragraphDraft.value));
  openModal('style');
}

function saveStyle() {
  const name = styleDraft.name.trim();
  if (!name || styleDefinitions.value.some(style => style.id !== styleDraft.id && style.name.toLowerCase() === name.toLowerCase()))
    throw new Error('请输入未使用的样式名称');
  let id = styleDraft.id;
  if (!id) {
    let index = 1;
    while (effectiveStyles.value.has('VtronStyle' + index)) index++;
    id = 'VtronStyle' + index;
  }
  const seen = new Set([id]);
  for (let base = styleDraft.basedOn; base; base = effectiveStyles.value.get(base)?.basedOn || '') {
    if (seen.has(base)) throw new Error('样式不能直接或间接继承自身');
    seen.add(base);
  }
  const text = { ...previousStyle?.text };
  if (styleDraft.font !== originalStyleDraft.font) text.font = styleDraft.font || undefined;
  if (styleDraft.size !== originalStyleDraft.size) text.halfPoints = Math.round(styleDraft.size * 2);
  if (styleDraft.color !== originalStyleDraft.color) text.color = styleDraft.color.slice(1);
  if (styleDraft.bold !== originalStyleDraft.bold) text.bold = styleDraft.bold;
  if (styleDraft.italic !== originalStyleDraft.italic) text.italic = styleDraft.italic;
  const changed = paragraphDiff();
  const direct = !previousStyle && paragraphAt(savedRange?.startContainer);
  const paragraph = { ...(previousStyle?.paragraph || (direct ? directWordParagraph(direct) : {})), ...changed };
  if (changed.tabs) paragraph.tabs = tabsWithClears(changed.tabs, effectiveStyles.value.get(styleDraft.basedOn)?.paragraph.tabs || []);
  if (changed.line !== undefined || changed.lineRule !== undefined) {
    const draft = wordParagraphFromDraft(paragraphDraft.value);
    paragraph.line = draft.line;
    paragraph.lineRule = draft.lineRule;
  }
  const definition: WordParagraphStyle = {
    id, name, basedOn: styleDraft.basedOn || undefined, next: styleDraft.next || undefined,
    outline: styleDraft.outline !== originalStyleDraft.outline ? styleDraft.outline : previousStyle?.outline,
    text, paragraph,
  };
  styleDefinitions.value = normalizeWordStyles([...styleDefinitions.value.filter(style => style.id !== id), definition]);
  if (!previousStyle) applyParagraphStyleId(id);
  else onInput();
}
function insertHtml(html: string) {
  exec('insertHTML', wordSanitize(html));
}
function insertToc() {
  restoreSelection();
  const node = window.getSelection()?.anchorNode;
  if ((node instanceof Element ? node : node?.parentElement)?.closest('table,li'))
    return report('请在正文段落插入目录');
  insertHtml(tocMarker + '<p><br></p>');
}
function insertPageBreak() {
  if (readOnly.value) return;
  restoreSelection();
  const selection = window.getSelection();
  if (
    [selection?.anchorNode, selection?.focusNode].some((node) =>
      (node instanceof Element ? node : node?.parentElement)?.closest('table')
    )
  ) {
    report('请在表格外插入分页符');
    return;
  }
  insertHtml(wordPageBreak);
}
function selectAll() {
  restoreSelection();
  const range = document.createRange();
  range.selectNodeContents(editorRef.value!);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  rememberSelection();
}
async function pasteText() {
  if (readOnly.value) return;
  try {
    const text = await navigator.clipboard.readText();
    restoreSelection();
    if (!pasteTrackedText(text)) insertHtml(wordEscape(text).replace(/\r?\n/g, '<br>'));
  } catch {
    report('请在正文中使用 Ctrl+V 粘贴');
  }
}
function toggleTracking() {
  if (readingMode.value) return;
  tracking.value = !tracking.value;
  updateStats();
  markDirty();
}
function onBeforeInput(event: Event) {
  pendingNextStyle = '';
  if (event instanceof InputEvent && event.inputType === 'insertParagraph' && !event.isComposing) {
    const selection = window.getSelection();
    const paragraph = paragraphAt(selection?.anchorNode);
    if (paragraph && selection?.isCollapsed && selection.anchorNode) {
      const rest = document.createRange();
      rest.selectNodeContents(paragraph);
      rest.setStart(selection.anchorNode, selection.anchorOffset);
      const next = effectiveStyles.value.get(wordStyleOf(paragraph))?.next;
      if (next && effectiveStyles.value.has(next) && !rest.toString().trim() && !rest.cloneContents().querySelector('img,[data-word-tab],[data-word-note]'))
        pendingNextStyle = next;
    }
  }
  if (!(event instanceof InputEvent)) return;
  const editor = editorRef.value;
  if (!editor || !tracking.value || readOnly.value || replacing || event.isComposing || !event.cancelable) return;
  const deletion = /^delete(Content|Word|SoftLine|HardLine|EntireSoftLine|ByCut)/.test(event.inputType);
  const paragraph = event.inputType === 'insertParagraph';
  if (!paragraph && !deletion && !['insertText', 'insertReplacementText', 'insertLineBreak'].includes(event.inputType)) return;
  let range = editRange(editor, event);
  if (!range) return;
  const backward = event.inputType.endsWith('Backward');
  if (deletion && range.collapsed) range = wordParagraphDeletionRange(editor, range, backward) || range;
  if (!paragraph && ownInsertion(range, suggestAuthor.value.trim())) return;
  event.preventDefault();
  if (deletion && range.collapsed) return;
  const value = event.inputType === 'insertLineBreak' ? '\n' : event.data ?? event.dataTransfer?.getData('text/plain');
  if (!paragraph && !deletion && !value) return;
  const inserted = paragraph ? [textFragment(''), textFragment('')] : textFragment(!deletion && value ? value : '');
  const nextStyle = pendingNextStyle;
  pendingNextStyle = '';
  if (!applyTrackedEdit(editor, range, inserted, backward, nextStyle))
    report('此选区包含无法合并的段落或待处理的修订');
}
function applyTrackedEdit(editor: HTMLElement, range: Range, inserted: DocumentFragment | DocumentFragment[], backward = false, nextStyle?: string) {
  const author = wordReviewAuthor(suggestAuthor.value.trim());
  const paragraphs = Array.isArray(inserted) ? inserted : [inserted];
  return commitRevision(() => paragraphs.length > 1 || !inlineEdit(range)
    ? recordWordParagraphEdit(editor, range, paragraphs, author, nextStyle)
    : recordTextChange(editor, range, range.cloneContents(), paragraphs[0], author.author, backward));
}
function onCompositionStart() {
  const editor = editorRef.value;
  const range = editor && tracking.value && !readOnly.value && editRange(editor);
  composingOriginal = range && !ownInsertion(range, suggestAuthor.value.trim()) && inlineEdit(range)
    ? range.cloneContents() : undefined;
}
function onCompositionEnd(event: CompositionEvent) {
  const editor = editorRef.value;
  const original = composingOriginal;
  composingOriginal = undefined;
  if (!editor || !original || !event.data) return;
  const range = compositionRange(editor, event.data);
  if (range) {
    commitRevision(() => recordTextChange(editor, range, original, textFragment(event.data), suggestAuthor.value.trim()));
  }
}
function trackedClipboardParagraphs(text: string, html?: HTMLElement) {
  if (html) {
    const copy = html.cloneNode(true) as HTMLElement;
    resolveAllWordRevisions(copy, true);
    const block = 'p,h1,h2,h3,h4,h5,h6,div';
    const children = Array.from(copy.children);
    const supported = !copy.querySelector('table,ol,ul,[data-word-toc],[data-word-section]');
    const onlyParagraphs = children.length && Array.from(copy.childNodes).every(node =>
      node instanceof HTMLElement ? node.matches(block) && !node.querySelector(block) : !node.textContent?.trim());
    if (supported && (onlyParagraphs || !copy.querySelector(block))) {
      return (onlyParagraphs ? children : [copy]).map(node => {
        const fragment = document.createDocumentFragment();
        fragment.append(...Array.from(node.childNodes));
        return fragment;
      });
    }
  }
  return text.split(/\r\n?|\n/).map(textFragment);
}
function pasteTrackedText(text: string, html?: HTMLElement) {
  const editor = editorRef.value;
  if (!editor || !tracking.value) return false;
  const range = editRange(editor);
  if (!range) return false;
  const inserted = trackedClipboardParagraphs(text, html);
  if (inserted.length === 1 && ownInsertion(range, suggestAuthor.value.trim())) return false;
  if ((inserted.length > 1 || inserted[0].hasChildNodes()) && !applyTrackedEdit(editor, range, inserted))
    report('此选区包含无法合并的段落或待处理的修订');
  return true;
}
function onEditorCut(event: ClipboardEvent) {
  const editor = editorRef.value;
  if (!editor || readOnly.value || !tracking.value || !event.clipboardData) return;
  const range = editRange(editor);
  if (!range || range.collapsed || ownInsertion(range, suggestAuthor.value.trim())) return;
  const box = editor.ownerDocument.createElement('div');
  box.append(range.cloneContents());
  const text = window.getSelection()?.toString() || '';
  event.preventDefault();
  if (!applyTrackedEdit(editor, range, document.createDocumentFragment()))
    return report('此选区包含无法合并的段落或待处理的修订');
  event.clipboardData.setData('text/plain', text);
  event.clipboardData.setData('text/html', box.innerHTML);
}
function onPaste(event: ClipboardEvent) {
  if (readOnly.value) return;
  event.preventDefault();
  const html = event.clipboardData?.getData('text/html');
  const text = event.clipboardData?.getData('text/plain') || '';
  rememberSelection();
  const copy = html ? new DOMParser().parseFromString(wordSanitize(html), 'text/html').body : undefined;
  if (copy?.querySelector('[data-word-comment]')) {
    rekeyComments(copy, () => newWordAnchorId());
  }
  if (copy && editorRef.value) rekeyWordBookmarks(copy, editorRef.value);
  if (pasteTrackedText(text, copy)) return;
  exec('insertHTML', copy?.innerHTML || wordEscape(text).replace(/\r?\n/g, '<br>'));
}
function onDrop(event: DragEvent) {
  event.preventDefault();
  report(office.standalone ? '请通过“插入 → 图片”或“文件 → 打开文件”添加文件' : '请通过“插入 → 图片”或“文件 → 从电脑导入”添加文件');
}
function onEditorClick(event: MouseEvent) {
  if (picturePointerClick) {
    picturePointerClick = false;
    event.preventDefault();
    return;
  }
  trackSelection();
  const target = event.target as HTMLElement;
  const fieldNode = target.closest<HTMLElement>(wordFieldSelector);
  const field = fieldNode && readWordField(fieldNode);
  if (field && field.kind !== 'seq' && field.link) {
    event.preventDefault();
    if (readOnly.value || event.ctrlKey || event.metaKey) goToWordBookmark(field.name);
    else report('按住 Ctrl / ⌘ 并单击可跳转到引用目标');
    return;
  }
  const picture = target.closest<HTMLElement>(wordPictureSelector);
  if (picture && !readOnly.value && !(event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    selectPicture(picture);
    return;
  }
  if (selectedPicture.value) selectPicture();
  const marker = target.closest<HTMLElement>('span[data-word-comment]');
  if (marker) {
    const entry = comments.value.find(item => item.start.dataset.wordComment === marker.dataset.wordComment);
    if (entry) locateComment(entry);
    return;
  }
  const change = target.closest<HTMLElement>(wordRevisionSelector);
  if (change) {
    const index = changes.value.findIndex(entry => entry.node === change);
    if (index >= 0) changeIndex.value = index;
    if (change.hasAttribute('data-word-change') && !(tracking.value && change.tagName === 'INS' && change.dataset.author === suggestAuthor.value.trim())) {
      event.preventDefault();
      activeTab.value = '审阅';
      void focusChange(index);
      return;
    }
  }
  const note = target.closest<HTMLElement>('sup[data-word-note]');
  if (note && (note.dataset.wordNote === 'footnote' || note.dataset.wordNote === 'endnote')) {
    event.preventDefault();
    openNote(note.dataset.wordNote, note);
    return;
  }
  const entry = target.closest<HTMLElement>('[data-word-toc] [data-toc-entry]');
  if (entry && documentSurface.value) {
    event.preventDefault();
    wordHeadings(documentSurface.value, 3)[Number(entry.dataset.tocEntry)]?.scrollIntoView({ block: 'start' });
    return;
  }
  const anchor = target.closest('a');
  if (anchor) {
    event.preventDefault();
    if ((event.ctrlKey || event.metaKey) && wordSafeUrl(anchor.href))
      window.open(anchor.href, '_blank', 'noopener,noreferrer');
    else report('按住 Ctrl / ⌘ 并单击可打开链接');
  }
}
function onEditorDoubleClick(event: MouseEvent) {
  const target = (event.target as Element).closest<HTMLElement>(wordCitationSelector + ',' + wordEquationSelector);
  if (!target || readOnly.value) return;
  event.preventDefault();
  if (target.matches(wordEquationSelector)) openEquation(target);
  else openCitation(target);
}
function activePicture() {
  const picture = selectedPicture.value;
  return picture && editorRef.value?.contains(picture) ? picture : undefined;
}

function syncPictureHandle() {
  const picture = activePicture();
  const frame = picture?.querySelector('[data-word-picture-frame]');
  const viewport = workspaceRef.value?.getBoundingClientRect();
  const rect = frame?.getBoundingClientRect();
  pictureHandle.value = !readOnly.value && rect && viewport && rect.width > 0 && rect.height > 0 &&
    rect.right >= viewport.left && rect.right <= viewport.right && rect.bottom >= viewport.top && rect.bottom <= viewport.bottom
    ? { left: rect.right, top: rect.bottom } : undefined;
}

function selectPicture(picture?: HTMLElement) {
  selectedPicture.value?.removeAttribute('data-word-picture-selected');
  selectedPicture.value = picture;
  if (picture) {
    picture.setAttribute('data-word-picture-selected', '');
    activeTab.value = '图片格式';
  } else if (activeTab.value === '图片格式') activeTab.value = '开始';
  nextTick(syncPictureHandle);
}

function pictureModel(picture: HTMLElement) {
  const model = readWordPicture(picture);
  if (model.width && model.height) return model;
  const image = picture.querySelector('img');
  if (image?.naturalWidth && image.naturalHeight) {
    return fitWordPicture(model, { width: image.naturalWidth * 15, height: image.naturalHeight * 15 },
      Math.max(1, layout.value.width - layout.value.margins.left - layout.value.margins.right),
      Math.max(1, layout.value.height - Math.abs(layout.value.margins.top) - Math.abs(layout.value.margins.bottom)));
  }
  return normalizeWordPicture({ ...model, width: 4800, height: 2700 });
}

function replacePicture(picture: HTMLElement, model?: WordPicture, alt?: string) {
  const editor = editorRef.value;
  if (readOnly.value || !editor?.contains(picture)) return;
  const index = Array.from(editor.querySelectorAll(wordPictureSelector)).indexOf(picture);
  const range = document.createRange();
  const image = picture.querySelector('img');
  const updated = model && image ? makeWordPicture(image.src, alt ?? image.alt, model, picture.getAttribute(wordPictureSource)) : undefined;
  let edited: boolean;
  // Select the anchor in the text flow. Chromium cannot replace some
  // selected floats, even though their DOM range is inside the editor.
  const wrap = picture.dataset.wordWrap;
  picture.dataset.wordWrap = 'inline';
  try {
    range.selectNode(picture);
    selectEditorRange(range);
    edited = updated ? document.execCommand('insertHTML', false, updated.outerHTML) : document.execCommand('delete');
  } finally {
    if (wrap) picture.dataset.wordWrap = wrap;
    else delete picture.dataset.wordWrap;
  }
  if (!edited) {
    // Chromium may reject an editing command when its entire selection is a
    // floating, non-editable anchor. Replace the containing paragraph as one edit.
    const paragraph = paragraphAt(picture);
    if (!paragraph) return report('无法调整此图片');
    const sourceIndex = Array.from(paragraph.querySelectorAll(wordPictureSelector)).indexOf(picture);
    const copy = paragraph.cloneNode(true) as HTMLElement;
    const anchor = copy.querySelectorAll(wordPictureSelector)[sourceIndex];
    if (!anchor) return report('无法调整此图片');
    if (updated) anchor.replaceWith(updated);
    else anchor.remove();
    if (!copy.hasChildNodes()) copy.append(document.createElement('br'));
    range.selectNode(paragraph);
    selectEditorRange(range);
    if (!document.execCommand('insertHTML', false, copy.outerHTML)) return report('无法调整此图片');
  }
  selectPicture(updated ? editor.querySelectorAll<HTMLElement>(wordPictureSelector)[index] : undefined);
  onInput();
  rememberSelection();
}

function setPictureWrap(value: string) {
  const picture = activePicture();
  if (!picture || !wordPictureWraps.includes(value as WordPicture['wrap'])) return;
  const wrap = value as WordPicture['wrap'];
  const model = pictureModel(picture);
  if (wrap !== model.wrap) replacePicture(picture, { ...model, wrap, x: 0, y: 0 });
}

function deletePicture() {
  const picture = activePicture();
  if (picture) replacePicture(picture);
}

function openPictureDialog(crop: boolean) {
  const picture = activePicture();
  const image = picture?.querySelector('img');
  if (!picture || !image || readOnly.value) return;
  const model = pictureModel(picture);
  const mm = (value: number) => Math.round(wordTwipsToMm(value) * 100) / 100;
  pictureDraft.value = {
    ...model, alt: image.alt, width: mm(model.width), height: mm(model.height), x: mm(model.x), y: mm(model.y),
    crop: Object.fromEntries(wordPictureCropSides.map(side => [side, model.crop[side] / 1000])) as WordPicture['crop'],
  };
  initialPictureModel = model;
  initialPictureDraft = { ...pictureDraft.value, crop: { ...pictureDraft.value.crop } };
  pictureDraftRatio.value = model.width / model.height;
  pictureDraftSrc.value = image.src;
  pictureCropMode.value = crop;
  openModal('picture');
}

function applyPictureSettings() {
  const picture = activePicture();
  if (!picture || !initialPictureDraft || !initialPictureModel) return;
  const prev = initialPictureModel, draft = pictureDraft.value;
  const crop = Object.fromEntries(wordPictureCropSides.map(side => [side, Math.round(draft.crop[side] * 1000)])) as WordPicture['crop'];
  if (crop.left + crop.right >= 100000 || crop.top + crop.bottom >= 100000) throw new Error('必须保留一部分图片');
  const extent = (key: 'width' | 'height' | 'x' | 'y') =>
    draft[key] === initialPictureDraft![key] ? prev[key] : wordMmToTwips(draft[key]);
  const width = pictureCropMode.value ? prev.width * (100000 - crop.left - crop.right) / (100000 - prev.crop.left - prev.crop.right) : extent('width');
  const height = pictureCropMode.value ? prev.height * (100000 - crop.top - crop.bottom) / (100000 - prev.crop.top - prev.crop.bottom) : extent('height');
  const model = normalizeWordPicture({ ...draft, width, height, crop, x: extent('x'), y: extent('y') });
  if (!model.width || !model.height) throw new Error('请输入有效的图片尺寸');
  if (model.wrap !== 'front' && model.wrap !== 'behind' &&
      model.width > layout.value.width - layout.value.margins.left - layout.value.margins.right)
    throw new Error('图片宽度超过当前页的正文区域');
  replacePicture(picture, model, draft.alt);
}

interface PictureDrag {
  picture: HTMLElement;
  model: WordPicture;
  rect: DOMRect;
  mode: 'move' | 'resize';
  pointer: number;
  x: number;
  y: number;
  scale: number;
  next: WordPicture;
}
let pictureDrag: PictureDrag | undefined;
let picturePointerClick = false;
function startPicturePointer(event: PointerEvent, picture: HTMLElement, mode: PictureDrag['mode']) {
  if (readOnly.value || event.button !== 0) return;
  const rect = picture.querySelector('[data-word-picture-frame]')?.getBoundingClientRect();
  if (!rect?.width || !rect.height) return;
  event.preventDefault();
  const model = pictureModel(picture);
  pictureDrag = { picture, model, next: model, rect, mode, pointer: event.pointerId, x: event.clientX, y: event.clientY,
    scale: zoom.value / 100 };
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
}
function startPictureResize(event: PointerEvent) {
  const picture = activePicture();
  if (picture) startPicturePointer(event, picture, 'resize');
}
function movePicturePointer(event: PointerEvent) {
  const drag = pictureDrag;
  if (!drag || drag.pointer !== event.pointerId) return;
  const { model, rect } = drag;
  const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
  let left = rect.left, top = rect.top, width = rect.width, height = rect.height;
  if (drag.mode === 'move') {
    drag.next = normalizeWordPicture({ ...model, x: model.x + dx * 15 / drag.scale, y: model.y + dy * 15 / drag.scale });
    left += (drag.next.x - model.x) * drag.scale / 15;
    top += (drag.next.y - model.y) * drag.scale / 15;
  } else {
    const locked = model.locked || event.shiftKey;
    const factor = 1 + (dx * rect.width + dy * rect.height) / (rect.width ** 2 + rect.height ** 2);
    const candidateWidth = locked ? rect.width * factor : rect.width + dx;
    const candidateHeight = locked ? rect.height * factor : rect.height + dy;
    const layered = model.wrap === 'front' || model.wrap === 'behind';
    const usableWidth = layout.value.width - layout.value.margins.left - layout.value.margins.right;
    const maxWidth = (layered ? 158400 : Math.min(158400, usableWidth)) * drag.scale / 15;
    width = Math.max(8, Math.min(maxWidth, candidateWidth));
    height = locked ? width * rect.height / rect.width : Math.max(8, candidateHeight);
    drag.next = normalizeWordPicture({ ...model, width: width * 15 / drag.scale, height: height * 15 / drag.scale });
  }
  pictureGuide.value = { left, top, width, height };
}
function cancelPicturePointer() {
  pictureDrag = undefined;
  pictureGuide.value = undefined;
  syncPictureHandle();
}
function finishPicturePointer(event: PointerEvent) {
  const drag = pictureDrag;
  if (!drag || drag.pointer !== event.pointerId) return;
  cancelPicturePointer();
  if (drag.next !== drag.model && drag.next.width && drag.next.height) {
    // Commit after Chromium has released pointer capture and restored its edit selection.
    requestAnimationFrame(() => replacePicture(drag.picture, drag.next));
  }
}
function startEditorPointer(event: PointerEvent) {
  const picture = event.target instanceof Element ? event.target.closest<HTMLElement>(wordPictureSelector) : null;
  if (picture && !readOnly.value && !event.ctrlKey && !event.metaKey) {
    const wrap = readWordPicture(picture).wrap;
    if (wrap === 'front' || wrap === 'behind') {
      selectPicture(picture);
      startPicturePointer(event, picture, 'move');
      picturePointerClick = pictureDrag?.mode === 'move';
    }
    return;
  }
  startTableResize(event);
}
function moveEditorPointer(event: PointerEvent) {
  if (pictureDrag?.mode === 'move') movePicturePointer(event);
  else moveTableResize(event);
}
function finishEditorPointer(event: PointerEvent) {
  if (pictureDrag?.mode === 'move') {
    finishPicturePointer(event);
    setTimeout(() => { picturePointerClick = false; }, 0);
  } else finishTableResize(event);
}
function cancelEditorPointer() {
  if (pictureDrag?.mode === 'move') {
    picturePointerClick = false;
    cancelPicturePointer();
  }
  cancelTableResize();
}
function cellAt(node?: Node | null) {
  const parent = node instanceof Element ? node : node?.parentElement;
  return parent?.closest<HTMLTableCellElement>('td,th');
}
function selectTableRangeWithShift(event: MouseEvent) {
  if (!event.shiftKey || event.button !== 0 || readOnly.value) return;
  const anchor = activeWordTable()?.anchor;
  const focus = cellAt(event.target instanceof Node ? event.target : null);
  if (!anchor || !focus || anchor === focus || anchor.closest('table') !== focus.closest('table')) return;
  const selection = window.getSelection();
  if (!selection) return;
  event.preventDefault();
  selection.setBaseAndExtent(anchor, 0, focus, focus.childNodes.length);
  rememberSelection();
  syncTableContext(selection);
}
let paintedTableCells: HTMLTableCellElement[] = [];
function syncTableContext(selection: Selection | null) {
  for (const cell of paintedTableCells) cell.removeAttribute('data-word-cell-selected');
  paintedTableCells = [];
  const anchor = cellAt(selection?.anchorNode);
  const focus = cellAt(selection?.focusNode);
  const table = anchor?.closest('table');
  if (!anchor || !focus || !table || focus.closest('table') !== table || !editorRef.value?.contains(table)) {
    tableContext.value = undefined;
    if (activeTab.value === '表格布局') activeTab.value = '开始';
    return;
  }
  tableContext.value = { anchor, focus, table };
  if (anchor === focus) return;
  const grid = readWordTable(table);
  const rect = wordTableSelection(grid, anchor, focus);
  if (!rect) return;
  paintedTableCells = wordSelectedCells(grid, rect).map(item => item.cell);
  for (const cell of paintedTableCells) cell.setAttribute('data-word-cell-selected', '');
}
function selectTableCell(cell?: HTMLTableCellElement) {
  if (!cell) return;
  const range = document.createRange();
  range.selectNodeContents(cell.firstElementChild || cell);
  range.collapse(true);
  selectEditorRange(range);
  rememberSelection();
  syncTableContext(window.getSelection());
}
function replaceWordTable(table: HTMLTableElement, next?: HTMLTableElement, row = 0, column = 0) {
  const editor = editorRef.value;
  if (!editor?.contains(table)) return;
  const position = Array.from(editor.querySelectorAll('table')).indexOf(table);
  const range = document.createRange();
  range.selectNode(table);
  selectEditorRange(range);
  if (next) {
    next.querySelectorAll('[data-word-cell-selected]').forEach(cell => cell.removeAttribute('data-word-cell-selected'));
    if (!document.execCommand('insertHTML', false, next.outerHTML)) return;
    const updated = editor.querySelectorAll('table')[position];
    if (updated) {
      const grid = readWordTable(updated);
      const r = Math.min(row, grid.rows.length - 1);
      const c = Math.min(column, grid.columnCount - 1);
      selectTableCell(grid.grid[r]?.[c]?.cell || grid.rows[r]?.cells[0] || grid.cells[0]?.cell);
    }
  } else {
    if (!document.execCommand('delete')) return;
    syncTableContext(window.getSelection());
  }
  onInput();
  rememberSelection();
}
type TableEdit = 'rowBefore' | 'rowAfter' | 'columnBefore' | 'columnAfter'
  | 'deleteRow' | 'deleteColumn' | 'merge' | 'split' | 'resize' | 'distribute' | 'header';
const activeWordTable = () => {
  const context = tableContext.value;
  return context && editorRef.value?.contains(context.table) &&
    context.table.contains(context.anchor) && context.table.contains(context.focus) ? context : undefined;
};
function deleteTable() {
  if (readOnly.value) return;
  const table = activeWordTable()?.table;
  if (table) replaceWordTable(table);
  else report('请先将光标放入表格');
}
function editTable(command: TableEdit) {
  if (readOnly.value) return;
  const active = activeWordTable();
  if (!active) return;
  const copy = active.table.cloneNode(true) as HTMLTableElement;
  const grid = readWordTable(copy);
  const from = (cell: HTMLTableCellElement) => copy.rows[(cell.parentElement as HTMLTableRowElement).rowIndex].cells[cell.cellIndex];
  const anchor = from(active.anchor), focus = from(active.focus);
  const rect = wordTableSelection(grid, anchor, focus);
  if (!rect) return;
  let { top: row, left: column } = rect;
  try {
    switch (command) {
      case 'rowBefore':
      case 'rowAfter':
        row = command === 'rowBefore' ? rect.top : rect.bottom;
        insertWordTableAxis(grid, 'row', row, rect.bottom - rect.top);
        break;
      case 'columnBefore':
      case 'columnAfter':
        column = command === 'columnBefore' ? rect.left : rect.right;
        insertWordTableAxis(grid, 'column', column, rect.right - rect.left);
        break;
      case 'deleteRow':
        if (rect.bottom - rect.top >= grid.rows.length) return replaceWordTable(active.table);
        deleteWordTableAxis(grid, 'row', rect.top, rect.bottom);
        break;
      case 'deleteColumn':
        if (rect.right - rect.left >= grid.columnCount) return replaceWordTable(active.table);
        deleteWordTableAxis(grid, 'column', rect.left, rect.right);
        break;
      case 'merge':
        mergeWordTableCells(grid, rect);
        break;
      case 'split':
        splitWordTableCell(grid, anchor, splitRows.value, splitCols.value);
        break;
      case 'resize': {
        const tableTwips = active.table.getBoundingClientRect().width * 15 / (zoom.value / 100);
        const requested = wordMmToTwips(columnWidthMm.value);
        if (grid.columnCount === 1) {
          copy.style.width = requested / 20 + 'pt';
          copy.style.maxWidth = '100%';
          break;
        }
        const share = requested / tableTwips;
        if (share <= 0 || share >= 1) throw new Error('列宽必须小于表格宽度');
        const widths = wordTableWidths(copy, grid.columnCount);
        const ratio = (1 - share) / (1 - widths[column]);
        setWordTableWidths(copy, widths.map((width, i) => i === column ? share : width * ratio));
        break;
      }
      case 'distribute':
        setWordTableWidths(copy, Array<number>(grid.columnCount).fill(1));
        break;
      case 'header': {
        const current = copy.tHead?.rows.length || 0;
        if (!current && rect.top !== 0) throw new Error('请从表格第一行开始选择标题行');
        setWordTableHeaderRows(grid, current ? 0 : rect.bottom);
        break;
      }
    }
    replaceWordTable(active.table, copy, row, column);
  } catch (error) {
    const message = error instanceof Error ? error.message : '无法调整表格';
    if (modal.value === 'splitCells' || modal.value === 'columnWidth') throw new Error(message);
    report(message);
  }
}
interface TableResize {
  table: HTMLTableElement;
  column: number;
  row: number;
  widths: number[];
  width: number;
  start: number;
  pointer: number;
}
let tableResize: TableResize | undefined;
const tableResizeGuide = ref<{ left: number; top: number; height: number }>();
function tableBoundary(event: PointerEvent) {
  const cell = cellAt(event.target instanceof Node ? event.target : null);
  const table = cell?.closest('table');
  if (!cell || !table || !editorRef.value?.contains(table)) return;
  const edge = Array.from(cell.getClientRects()).find(rect =>
    event.clientY >= rect.top && event.clientY <= rect.bottom && Math.abs(event.clientX - rect.right) <= 4);
  if (!edge) return;
  return { cell, table, edge };
}
function leaveTableBoundary() {
  if (!tableResize) editorRef.value?.style.removeProperty('cursor');
}
function startTableResize(event: PointerEvent) {
  if (event.button !== 0 || event.shiftKey || event.pointerType !== 'mouse' || readOnly.value || tableResize) return;
  const boundary = tableBoundary(event);
  if (!boundary) return;
  const { table, cell, edge } = boundary;
  const grid = readWordTable(table);
  const placement = grid.byCell.get(cell);
  if (!placement) return;
  const column = placement.column + placement.columnSpan - 1;
  if (column >= grid.columnCount - 1) return;
  event.preventDefault();
  tableResize = {
    table, column, row: placement.row, widths: wordTableWidths(table, grid.columnCount),
    width: table.getBoundingClientRect().width, start: event.clientX, pointer: event.pointerId,
  };
  tableResizeGuide.value = { left: edge.right, top: edge.top, height: edge.height };
  editorRef.value?.setPointerCapture(event.pointerId);
}
function clampedResize(x: number, drag: TableResize) {
  const { column, widths, width } = drag;
  const min = Math.min(24 / width, widths[column], widths[column + 1]);
  const delta = (x - drag.start) / width;
  return Math.max(min - widths[column], Math.min(widths[column + 1] - min, delta));
}
function moveTableResize(event: PointerEvent) {
  if (tableResize && tableResizeGuide.value) {
    if (event.pointerId !== tableResize.pointer) return;
    tableResizeGuide.value.left = tableResize.start + clampedResize(event.clientX, tableResize) * tableResize.width;
  } else if (!readOnly.value && event.pointerType === 'mouse') {
    if (tableBoundary(event)) editorRef.value?.style.setProperty('cursor', 'col-resize');
    else leaveTableBoundary();
  }
}
function cancelTableResize() {
  tableResize = undefined;
  tableResizeGuide.value = undefined;
  leaveTableBoundary();
}
function finishTableResize(event: PointerEvent) {
  const resize = tableResize;
  if (!resize || resize.pointer !== event.pointerId) return;
  const delta = clampedResize(event.clientX, resize);
  cancelTableResize();
  if (!readOnly.value && editorRef.value?.contains(resize.table) && Math.abs(delta * resize.width) >= 1) {
    const copy = resize.table.cloneNode(true) as HTMLTableElement;
    resize.widths[resize.column] += delta;
    resize.widths[resize.column + 1] -= delta;
    setWordTableWidths(copy, resize.widths);
    replaceWordTable(resize.table, copy, resize.row, resize.column);
  }
}
async function confirmDiscard() {
  if (!dirty.value) return true;
  const result = await office.showMessageBox({
    title: '文档尚未保存',
    message: '保存当前文档后再继续？',
    type: 'question',
    buttons: ['保存', '不保存', '取消'],
  });
  if (result.response === 0) {
    await saveFile();
    return !dirty.value;
  }
  return result.response === 1;
}
async function closeWindow() {
  if (!busy.value && await confirmDiscard()) win?.close();
}
async function createNew() {
  if (busy.value || !(await confirmDiscard())) return;
  clearTimeout(draftTimer);
  removeDraft();
  filePath.value = '';
  documentName.value = '新建文档';
  docxSource = undefined;
  layout.value = wordPageLayout();
  styleDefinitions.value = defaultWordStyles();
  bibliography.value = defaultWordBibliography();
  tracking.value = false;
  setContent('<p><br></p>');
  dirty.value = false;
  activeTab.value = '开始';
}
function setContent(html: string) {
  selectPicture();
  syncTableContext(null);
  if (editorRef.value) editorRef.value.innerHTML = wordSanitize(html, !!docxSource) || '<p><br></p>';
  savedRange = null;
  reviewView.value = 'all';
  changeIndex.value = 0;
  selectedStyle.value = 'Normal';
  composingOriginal = undefined;
  updateStats();
}
function setDocument(doc: WordDocument) {
  docxSource = doc.source;
  styleDefinitions.value = normalizeWordStyles(doc.styles);
  bibliography.value = normalizeWordBibliography(doc.bibliography);
  tracking.value = !!doc.tracking;
  layout.value = doc.layout;
  setContent(doc.html);
}
function selectEditorRange(range: Range) {
  editorRef.value?.focus();
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  rememberSelection();
}
function newWordAnchorId() {
  return typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : 'c' + Date.now() + Math.random().toString(36).slice(2);
}
async function locateComment(entry: WordComment) {
  await showAllMarkup();
  if (!editorRef.value?.contains(entry.start)) return;
  showComments.value = true;
  if (commentFilter.value !== 'all' && entry.resolved !== (commentFilter.value === 'resolved'))
    commentFilter.value = 'all';
  selectedComment.value = entry.start;
  const range = document.createRange();
  if (entry.end) {
    range.setStartAfter(entry.start);
    range.setEndBefore(entry.end);
  } else range.selectNode(entry.start);
  selectEditorRange(range);
  entry.start.scrollIntoView({ block: 'nearest' });
  nextTick(() => appRef.value?.querySelector('.comment-pane article.current')?.scrollIntoView({ block: 'nearest' }));
}
function openComment(entry?: WordComment) {
  if (readOnly.value) return;
  editingComment.value = entry;
  openModal('comment');
  commentAuthor.value = entry?.author || suggestAuthor.value;
  modalValue.value = entry?.text || '';
}
function openCommentReply(entry: WordComment, reply?: WordCommentReply) {
  if (readOnly.value || entry.resolved) return;
  editingComment.value = entry;
  editingReply.value = reply;
  openModal('commentReply');
  commentAuthor.value = reply?.author || suggestAuthor.value;
  modalValue.value = reply?.text || '';
}
function replaceComment(entry: WordComment, next: CommentThread) {
  if (readOnly.value || !editorRef.value?.contains(entry.start)) return;
  const id = entry.start.dataset.wordComment!;
  const range = document.createRange();
  range.selectNode(entry.start);
  selectEditorRange(range);
  exec('insertHTML', commentMarker(id, next));
  return comments.value.find(item => item.start.dataset.wordComment === id);
}
function setCommentResolved(entry: WordComment, resolved: boolean) {
  const saved = replaceComment(entry, { ...entry, resolved });
  if (saved) selectedComment.value = saved.start;
  report(resolved ? '批注已解决' : '批注已重新打开');
}
function deleteCommentReply(entry: WordComment, reply: WordCommentReply) {
  const replies = entry.replies.filter(item => item.id !== reply.id).map(item =>
    item.parentId === reply.id ? { ...item, parentId: reply.parentId } : item);
  const saved = replaceComment(entry, { ...entry, replies });
  if (saved) selectedComment.value = saved.start;
}
function saveCommentReply() {
  if (readOnly.value) return;
  const entry = editingComment.value;
  if (!entry || !editorRef.value?.contains(entry.start)) throw new Error('批注已删除');
  if (entry.resolved) throw new Error('请先重新打开批注');
  const text = modalValue.value.trim();
  const author = commentAuthor.value.trim();
  if (!text || !author) throw new Error('请输入回复作者和内容');
  const reply = editingReply.value;
  const replies = reply ? entry.replies.map(item => item.id === reply.id ? { ...item, text } : item)
    : [...entry.replies, { id: newWordAnchorId(), date: new Date().toISOString(), text, author, initials: '' }];
  const saved = replaceComment(entry, { ...entry, replies });
  if (saved) locateComment(saved);
}
function deleteComment(entry: WordComment) {
  if (readOnly.value || !editorRef.value?.contains(entry.start)) return;
  const range = document.createRange();
  range.selectNode(entry.start);
  selectEditorRange(range);
  // The inactive end marker makes undo restore the original range in one step.
  exec('delete');
}
function saveComment() {
  if (readOnly.value) return;
  const text = modalValue.value.trim();
  if (!text) throw new Error('请输入批注内容');
  const editor = editorRef.value!;
  const entry = editingComment.value;
  if (entry) {
    if (!editor.contains(entry.start)) throw new Error('批注已删除');
    const saved = replaceComment(entry, { ...entry, text });
    if (saved) locateComment(saved);
    return;
  }
  const author = commentAuthor.value.trim();
  if (!author) throw new Error('请输入批注作者');
  restoreSelection();
  const selection = window.getSelection();
  if (!selection?.rangeCount) throw new Error('请先选择批注位置');
  const range = selection.getRangeAt(0).cloneRange();
  const id = newWordAnchorId();
  for (const node of [range.startContainer, range.endContainer]) {
    const element = node instanceof Element ? node : node.parentElement;
    if (!editor.contains(node) || element?.closest('[contenteditable="false"]')) throw new Error('请选择可编辑的正文');
  }
  if (!range.collapsed) {
    const end = range.cloneRange();
    range.collapse(true);
    end.collapse(false);
    // The live start range still points to the original text after the split.
    end.insertNode(end.createContextualFragment(commentMarker(id)));
  }
  selectEditorRange(range);
  exec('insertHTML', commentMarker(id, { text, author, date: new Date().toISOString(), initials: '', resolved: false, replies: [] }));
  const saved = comments.value.find(item => item.start.dataset.wordComment === id);
  if (saved) locateComment(saved);
}
async function showAllMarkup() {
  if (reviewView.value === 'all') return;
  reviewView.value = 'all';
  await nextTick();
}
async function focusChange(index: number) {
  const entry = changes.value[index];
  if (!entry) return;
  await showAllMarkup();
  if (!editorRef.value?.contains(entry.node)) return;
  changeIndex.value = index;
  const range = document.createRange();
  if (entry.kind === 'break') {
    range.selectNodeContents(entry.node);
    range.collapse(false);
  } else if (entry.kind === 'paragraph') range.selectNodeContents(entry.node);
  else range.selectNode(entry.node);
  selectEditorRange(range);
  entry.node.scrollIntoView({ block: 'nearest' });
}
function stepChange(direction: number) {
  const count = changes.value.length;
  if (count) focusChange((changeIndex.value + direction + count) % count);
}
async function resolveChange(accept: boolean, all = false) {
  const change = currentChange.value;
  const editor = editorRef.value;
  if (readingMode.value || !editor || !change) return;
  await showAllMarkup();
  if (!editor.contains(change.node)) return;
  const resolved = commitRevision(() => {
    const range = document.createRange();
    if (all || change.kind === 'block') {
      const copy = editor.cloneNode(true) as HTMLElement;
      if (all) resolveAllWordRevisions(copy, accept);
      else {
        const entry = wordRevisionEntries(copy)[changes.value.indexOf(change)];
        if (!entry) return false;
        resolveWordRevision(entry, accept);
      }
      const locked = Array.from(editor.querySelectorAll<HTMLElement>(`[${wordBlockChange}][contenteditable="false"]`));
      // Blink clips an edit at a non-editable first or last block. Unlock the
      // original blocks only for the replacement, then restore them for undo.
      locked.forEach(node => node.removeAttribute('contenteditable'));
      let first = editor.firstElementChild as HTMLElement | null;
      while (first?.matches('[data-word-section]')) first = first.firstElementChild as HTMLElement | null;
      const heading = first && /^H[1-6]$/.test(first.tagName) ? first : null;
      const style = heading?.getAttribute('style');
      // An editable selection starting in a heading can paste the remaining
      // blocks into a duplicate heading. Remove that block context for the edit.
      heading?.style.setProperty('display', 'inline');
      try {
        if (!copy.hasChildNodes()) copy.innerHTML = '<p><br></p>';
        range.selectNodeContents(editor);
        selectEditorRange(range);
        if (!document.execCommand('insertHTML', false, copy.innerHTML)) return false;
        const outline = (root: HTMLElement) => Array.from(root.children, node => node.tagName).join(',');
        const text = (root: HTMLElement) => root.textContent?.replace(/\u00a0/g, ' ');
        if (outline(editor) === outline(copy) && text(editor) === text(copy)) return true;
        document.execCommand('undo');
        return false;
      } finally {
        if (heading) {
          if (style == null) heading.removeAttribute('style');
          else heading.setAttribute('style', style);
        }
        locked.forEach(node => node.contentEditable = 'false');
      }
    }
    const { node, kind } = change;
    const box = document.createElement('div');
    const copy = node.cloneNode(true) as HTMLElement;
    box.append(copy);
    if (kind === 'paragraph' || kind === 'break') {
      const boundary = readWordBreakChange(node);
      const next = kind === 'break' && boundary && (boundary.kind === 'del') === accept ? wordAdjacentParagraph(node) : undefined;
      if (next) box.append(next.cloneNode(true));
      resolveWordRevision({ ...change, node: copy }, accept);
      editor.focus({ preventScroll: true });
      return !!replaceWordBlocks(next ? [node, next] : [node], Array.from(box.children) as HTMLElement[]);
    }
    resolveWordRevision({ ...change, node: copy }, accept);
    range.selectNode(node);
    selectEditorRange(range);
    return document.execCommand(box.hasChildNodes() ? 'insertHTML' : 'delete', false, box.innerHTML);
  });
  if (resolved && currentChange.value) void focusChange(changeIndex.value);
  else if (!resolved) report('无法应用此修订');
}
function insertSuggestion() {
  if (readOnly.value) return;
  restoreSelection();
  const editor = editorRef.value;
  const range = editor && editRange(editor);
  if (!editor || !range) throw new Error('请在正文中选择修改位置');
  if (modalValue.value === window.getSelection()?.toString()) throw new Error('请修改文字后再提交');
  if (!applyTrackedEdit(editor, range, trackedClipboardParagraphs(modalValue.value)))
    throw new Error('此选区包含无法合并的段落或待处理的修订');
}
function openNote(kind: NoteKind, marker?: HTMLElement) {
  if (readOnly.value && !marker) return;
  noteKind.value = kind;
  editingNote.value = marker;
  openModal('note');
  modalValue.value = marker?.title || '';
}
function selectNotePosition() {
  restoreSelection();
  const selection = window.getSelection();
  if (!editorRef.value || !selection?.rangeCount) return false;
  const range = selection.getRangeAt(0);
  if (editingNote.value) {
    if (!editorRef.value.contains(editingNote.value)) return false;
    range.selectNode(editingNote.value);
  } else {
    range.collapse(false);
    const container = range.endContainer;
    if ((container instanceof Element ? container : container.parentElement)?.closest('[contenteditable="false"]'))
      return false;
  }
  selection.removeAllRanges();
  selection.addRange(range);
  rememberSelection();
  return true;
}
function removeNote() {
  if (readOnly.value || !editingNote.value || !selectNotePosition()) return;
  exec('delete');
  closeModal();
}
function openModal(type: Modal) {
  rememberSelection();
  modal.value = type;
  modalError.value = '';
  modalValue.value = type === 'rename' || type === 'save' ? documentName.value : '';
  linkText.value = window.getSelection()?.toString() || '';
  if (type === 'suggest') modalValue.value = savedRange?.toString() || '';
  if (type === 'paragraph') {
    paragraphDraft.value = wordParagraphDraft(paragraphFormatAtSelection());
    originalParagraphDraft = JSON.parse(JSON.stringify(paragraphDraft.value));
  }
  if (type === 'header' || type === 'footer') {
    pageTextSettings.value = wordPageLayout(layout.value);
    const paper = papers.value[currentPage.value - 1];
    pageTextVariant.value = paper && paper.section === currentSection.value
      ? paper.variant : pageTextVariantAt(layout.value, 1);
  }
  if (type === 'splitCells') {
    const cell = activeWordTable()?.anchor;
    if (cell) {
      splitRows.value = Math.min(30, cell.rowSpan || 1);
      splitCols.value = Math.min(30, cell.colSpan > 1 || splitRows.value > 1 ? cell.colSpan : 2);
    }
  }
  if (type === 'columnWidth') {
    const active = activeWordTable();
    if (active) {
      const grid = readWordTable(active.table);
      const column = grid.byCell.get(active.anchor)?.column || 0;
      const share = wordTableWidths(active.table, grid.columnCount)[column];
      const twips = active.table.getBoundingClientRect().width * share * 15 / (zoom.value / 100);
      columnWidthMm.value = Math.round(wordTwipsToMm(twips) * 10) / 10;
    }
  }
  if (type === 'margins') {
    for (const side of wordMarginSides)
      marginInputs[side] = wordTwipsToMm(layout.value.margins[side]);
  }
  nextTick(() => appRef.value?.querySelector<HTMLElement>('.word-modal input, .word-modal textarea, .word-modal select')?.focus());
}
function openEquation(node?: HTMLElement) {
  if (readOnly.value) return;
  rememberSelection();
  const native = node && readWordEquation(node);
  const descriptor = native && describeWordEquation(native);
  editingEquation.value = native ? node : undefined;
  originalEquation.value = native;
  originalEquationLatex = node?.dataset.wordEquationLatex || descriptor?.latex || '';
  equationLatex.value = originalEquationLatex;
  equationDisplay.value = descriptor?.display ?? !paragraphAt(savedRange?.startContainer)?.textContent?.trim();
  compiledEquation.value = undefined;
  openModal('equation');
  void nextTick(() => appRef.value?.querySelector<HTMLTextAreaElement>('.word-equation-controls textarea')?.focus());
  if (native && !originalEquationLatex) modalError.value = '此公式暂无法转成 LaTeX，可输入新公式替换';
}

function insertDisplayedEquation(paragraph: HTMLElement, range: Range, atom: HTMLElement) {
  if (paragraph.matches('li') || !paragraph.contains(range.commonAncestorContainer)) return false;
  const prefix = document.createRange();
  prefix.selectNodeContents(paragraph);
  prefix.setEnd(range.startContainer, range.startOffset);
  const suffix = document.createRange();
  suffix.selectNodeContents(paragraph);
  suffix.setStart(range.endContainer, range.endOffset);
  const left = prefix.cloneContents(), right = suffix.cloneContents();
  const substantive = (fragment: DocumentFragment) => !!fragment.textContent?.trim() ||
    !!fragment.querySelector('img,table,hr,[data-word-page-break],[data-word-note],[data-word-tab],[data-word-comment],[data-word-bookmark-start],[data-word-bookmark-end],'
      + wordEquationSelector + ',' + wordCitationSelector + ',' + wordFieldSelector);
  const hasLeft = substantive(left), hasRight = substantive(right);
  const standalone = !hasLeft && !hasRight ? paragraph.cloneNode(false) as HTMLElement : document.createElement('p');
  standalone.append(atom);
  const blocks = [standalone];
  if (hasLeft) {
    const before = paragraph.cloneNode(false) as HTMLElement;
    before.append(left);
    blocks.unshift(before);
  }
  if (hasRight) {
    const after = paragraph.cloneNode(false) as HTMLElement;
    if (hasLeft) after.removeAttribute(wordParagraphSource);
    after.append(right);
    blocks.push(after);
  } else if (!paragraph.nextElementSibling) {
    const after = document.createElement('p');
    after.append(document.createElement('br'));
    blocks.push(after);
  }
  return commitRevision(() => {
    const replaced = replaceWordBlocks([paragraph], blocks);
    if (!replaced) return false;
    const inserted = replaced[hasLeft ? 1 : 0];
    const caret = document.createRange();
    const following = inserted.nextElementSibling;
    if (following?.matches('p,h1,h2,h3,h4,h5,h6') && !(following as HTMLElement).querySelector('[data-word-equation-display]')) {
      caret.selectNodeContents(following);
      caret.collapse(true);
    } else {
      caret.setStartAfter(inserted);
      caret.collapse(true);
    }
    selectEditorRange(caret);
    return true;
  });
}

function saveEquation() {
  const editor = editorRef.value;
  const compiled = compiledEquation.value;
  if (!editor || readOnly.value || !compiled) return;
  const existing = editingEquation.value;
  const displayBefore = originalEquation.value?.localName === 'oMathPara';
  const samePlacement = equationDisplay.value === displayBefore;
  const text = equationLatex.value.trim();
  if (existing && samePlacement && text === originalEquationLatex.trim()) return;
  const originalAlignment = existing?.dataset.wordEquationDisplay;
  const native = wordEquationDisplay(compiled, equationDisplay.value);
  if (native && equationDisplay.value && originalAlignment) {
    const align = native.getElementsByTagNameNS(native.namespaceURI, 'jc')[0];
    if (align) align.setAttributeNS(native.namespaceURI, 'm:val', originalAlignment);
  }
  const atom = native && wordEquationMarker(native, text, existing?.getAttribute(wordEquationSource) || undefined);
  if (!atom) throw new Error('公式内容过长或结构太复杂');
  restoreSelection();
  const range = editRange(editor);
  if (!range) throw new Error('请选择公式位置');
  if (existing) {
    const paragraph = paragraphAt(existing);
    if (!paragraph || paragraph.closest('[contenteditable="false"]')) throw new Error('不可编辑此处的公式');
    range.selectNode(existing);
    if (!displayBefore && equationDisplay.value) {
      if (!insertDisplayedEquation(paragraph, range, atom)) throw new Error('无法在此处插入独立公式');
    } else {
      const index = Array.from(paragraph.querySelectorAll(wordEquationSelector)).indexOf(existing);
      const block = paragraph.cloneNode(true) as HTMLElement;
      block.querySelectorAll(wordEquationSelector)[index].replaceWith(atom);
      if (!commitRevision(() => !!replaceWordBlocks([paragraph], [block]))) throw new Error('无法保存公式');
    }
  } else {
    range.collapse(false);
    if (equationDisplay.value) {
      let paragraph = paragraphAt(range.startContainer);
      if (!paragraph && range.startContainer === editor) {
        paragraph = paragraphAt(editor.childNodes[range.startOffset - 1]);
        if (paragraph) {
          range.selectNodeContents(paragraph);
          range.collapse(false);
        }
      }
      if (!paragraph || paragraph.closest('[contenteditable="false"]') || !insertDisplayedEquation(paragraph, range, atom))
        throw new Error('请在正文段落中插入独立公式');
    } else if (!insertWordInlineNodes(editor, range, [atom])) throw new Error('无法在此处插入行内公式');
  }
  report(existing ? '已更新公式' : '已插入公式');
}
function sourceOption(source: WordBibliographySource) {
  const person = source.people[0];
  const author = source.organization || person?.last || person?.first;
  return [source.title || source.tag, author, source.year].filter(Boolean).join(' · ');
}
function selectCitationStyle(event: Event) {
  const style = (event.target as HTMLSelectElement).value as WordCitationStyle;
  if (readOnly.value || !Object.hasOwn(wordCitationStyles, style) || style === bibliography.value.style) return;
  bibliography.value = { style, sources: bibliography.value.sources };
  onInput();
}
function openWordSources() {
  if (readOnly.value) return;
  selectedSourceTag.value = bibliography.value.sources[0]?.tag || '';
  openModal('sources');
}
function openSourceEditor(back: 'sources' | 'citation', source?: WordBibliographySource) {
  sourceReturn.value = back;
  const draft = source ? normalizeWordSource(source) : emptyWordSource();
  if (!draft.organization && !draft.people.length) draft.people = emptyWordSource().people;
  sourceDraft.value = draft;
  openModal('source');
}
function returnFromSourceEditor(tag?: string) {
  if (tag) {
    if (sourceReturn.value === 'sources') selectedSourceTag.value = tag;
    else {
      const blank = citationItems.value.find(item => !item.tag);
      if (blank) blank.tag = tag;
      else if (citationItems.value.length < 30) citationItems.value.push({ tag });
    }
  }
  openModal(sourceReturn.value);
}
function saveWordSource() {
  if (readOnly.value) return;
  const source = normalizeWordSource(sourceDraft.value);
  if (!source.title) throw new Error('请输入文献标题');
  const sources = bibliography.value.sources.slice();
  const index = sources.findIndex(item => item.tag === source.tag);
  if (index < 0) {
    if (sources.length >= 4000) throw new Error('文献源超过文档容量');
    const used = new Set(sources.map(item => wordSourceKey(item.tag)));
    const editor = editorRef.value;
    if (editor) for (const { citation } of wordCitationNodes(editor, true)) {
      for (const { tag } of citation.items) used.add(wordSourceKey(tag));
    }
    do source.tag = 'Source' + newWordAnchorId().replace(/-/g, '').slice(0, 16);
    while (used.has(wordSourceKey(source.tag)));
    if (!source.locale) {
      const names = source.organization || source.people.map(person => person.last + person.first).join('');
      source.locale = /\p{Script=Han}/u.test(names || source.title) ? 2052 : 1033;
    }
    sources.push(source);
  } else sources[index] = source;
  bibliography.value = { ...bibliography.value, sources };
  onInput();
  returnFromSourceEditor(source.tag);
  report('已保存文献源');
}
function deleteWordSource() {
  if (readOnly.value || !selectedSource.value || selectedSourceInUse.value) return;
  const sources = bibliography.value.sources.filter(source => source.tag !== selectedSourceTag.value);
  bibliography.value = { ...bibliography.value, sources };
  selectedSourceTag.value = sources[0]?.tag || '';
  onInput();
  report('已删除文献源');
}
function openCitation(node?: HTMLElement) {
  if (readOnly.value) return;
  const current = node && readWordCitation(node);
  editingCitation.value = current ? node : undefined;
  citationItems.value = current ? current.items.map(item => ({ ...item })) : [{ tag: bibliography.value.sources[0]?.tag || '' }];
  citationLocale.value = current ? current.locale : 1033;
  openModal('citation');
}
function saveCitation() {
  const editor = editorRef.value;
  if (readOnly.value || !editor) return;
  if (bibliography.value.style === 'native') throw new Error('请选择可编辑的引文样式');
  const citation = normalizeWordCitation({ items: citationItems.value, locale: citationLocale.value });
  const sourceKeys = new Set(bibliography.value.sources.map(source => wordSourceKey(source.tag)));
  if (!citation || citation.items.length !== citationItems.value.length || citation.items.some(item => !sourceKeys.has(wordSourceKey(item.tag))))
    throw new Error('请选择可用的文献源');
  if (new Set(citation.items.map(item => wordSourceKey(item.tag))).size !== citation.items.length)
    throw new Error('同一条引文中的文献源不能重复');
  restoreSelection();
  const range = editRange(editor);
  if (!range) throw new Error('请选择插入引文的位置');
  const original = editingCitation.value;
  const atom = createWordCitation(citation, original?.textContent || '(' + citation.items.map(item => item.tag).join('; ') + ')');
  const style = original?.getAttribute('style');
  if (style) atom.setAttribute('style', style);
  if (original) {
    const paragraph = paragraphAt(original);
    if (!paragraph || paragraph.closest('[contenteditable="false"]')) throw new Error('无法编辑此处的引文');
    const index = Array.from(paragraph.querySelectorAll(wordCitationSelector)).indexOf(original);
    const copy = paragraph.cloneNode(true) as HTMLElement;
    copy.querySelectorAll(wordCitationSelector)[index].replaceWith(atom);
    // Replacing the inline control alone normalizes spaces on either side.
    // Reuse a block edit so the surrounding runs keep their original text.
    if (!commitRevision(() => !!replaceWordBlocks([paragraph], [copy]))) throw new Error('无法保存引文');
  } else {
    range.collapse(false);
    if (!insertWordInlineNodes(editor, range, [atom])) throw new Error('无法在此位置插入引文');
  }
  report(original ? '已更新引文' : '已插入引文');
}
function openBibliography() {
  if (readOnly.value) return;
  if (!bibliography.value.sources.length) {
    openWordSources();
    return;
  }
  bibliographyHeading.value = bibliography.value.style === 'mla' ? '引用作品' : '参考文献';
  openModal('bibliography');
}
function insertBibliography() {
  const editor = editorRef.value;
  if (!editor || readOnly.value) return;
  if (bibliography.value.style === 'native') throw new Error('请选择可编辑的引文样式');
  restoreSelection();
  const range = editRange(editor);
  if (!range) throw new Error('请选择书目位置');
  range.collapse(false);
  const anchor = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
  if (anchor?.closest('table,li,[contenteditable="false"]')) throw new Error('请在表格或列表外插入书目');
  const marker = createWordBibliographyBlock(bibliographyHeading.value);
  marker.append(document.createElement('p'));
  marker.firstElementChild!.append(document.createElement('br'));
  selectEditorRange(range);
  const previous = new Set(Array.from(editor.querySelectorAll(wordBibliographySelector)));
  const inserted = commitRevision(() => {
    if (!document.execCommand('insertHTML', false, marker.outerHTML + '<p><br></p>')) return false;
    if (Array.from(editor.querySelectorAll(wordBibliographySelector)).some(node => !previous.has(node))) return true;
    document.execCommand('undo');
    return false;
  });
  if (!inserted) throw new Error('无法在此位置插入书目');
  report('已插入书目');
}
function openCaption() {
  if (readOnly.value) return;
  rememberSelection();
  const picture = activePicture();
  const table = picture ? undefined : activeWordTable()?.table;
  captionAnchor.value = table ?? paragraphAt(picture ?? savedRange?.startContainer);
  captionLabel.value = table ? '表' : '图';
  captionPosition.value = table ? 'before' : 'after';
  customCaptionLabel.value = '';
  openModal('caption');
}
function insertCaption() {
  const editor = editorRef.value;
  const label = captionLabel.value || customCaptionLabel.value;
  if (!editor || readOnly.value) return;
  if (!wordSequenceName(label)) throw new Error('题注标签须以字母或汉字开头，可包含数字和下划线');
  restoreSelection();
  const selected = captionAnchor.value;
  const fellBackToEnd = savedRange?.collapsed && savedRange.startContainer === editor;
  const anchor = selected && editor.contains(selected) ? selected
    : paragraphAt(savedRange?.startContainer) ?? (fellBackToEnd ? paragraphAt(editor.lastElementChild) : undefined);
  if (!anchor || anchor.closest('[contenteditable="false"]')) throw new Error('请选择可编辑的段落、图片或表格');
  const caption = document.createElement('p');
  caption.dataset.wordStyle = 'Caption';
  caption.append(label + ' ', createWordField({ kind: 'seq', name: label, format: captionFormat.value }, '1'));
  if (modalValue.value.trim()) caption.append(' ' + modalValue.value.trim());
  const before = captionPosition.value === 'before';
  const parent = anchor.parentElement!;
  const index = Array.from(parent.children).indexOf(anchor);
  const copy = anchor.cloneNode(true) as HTMLElement;
  const empty = anchor.childNodes.length === 1 && anchor.firstElementChild?.tagName === 'BR';
  const replacements = empty ? [caption] : before ? [caption, copy] : [copy, caption];
  const inserted = commitRevision(() => {
    if (!(anchor instanceof HTMLTableElement)) return !!replaceWordBlocks([anchor], replacements);
    const range = document.createRange();
    range.selectNode(anchor);
    selectEditorRange(range);
    return document.execCommand('insertHTML', false, replacements.map(node => node.outerHTML).join(''));
  });
  if (!inserted) throw new Error('无法在此位置插入题注');
  const added = parent.children[index + (empty || before ? 0 : 1)] as HTMLElement | undefined;
  if (added?.dataset.wordStyle === 'Caption') {
    const range = document.createRange();
    range.selectNodeContents(added);
    range.collapse(false);
    selectEditorRange(range);
    added.scrollIntoView({ block: 'nearest' });
  }
  report('已插入题注');
}

function openBookmark() {
  if (readOnly.value) return;
  openModal('bookmark');
  selectedBookmark.value = namedBookmarks.value[0]?.name || '';
}
const wordInlineTail = 'data-word-inline-tail';
const wordInlinePlaceholder = '\u200b';
function normalizeInsertedWordFields(editor: HTMLElement) {
  editor.querySelectorAll('[' + wordInlineTail + ']').forEach(node => node.remove());
  editor.querySelectorAll<HTMLElement>(`:is(${wordFieldSelector},${wordBookmarkSelector},${wordCitationSelector},${wordEquationSelector}):not([contenteditable="false"])`).forEach(node => {
    node.contentEditable = 'false';
    if (node.textContent === wordInlinePlaceholder && node.lastChild?.nodeType === Node.TEXT_NODE) node.lastChild.remove();
  });
  for (const node of editor.querySelectorAll<HTMLElement>(wordEquationSelector)) {
    if (node.firstElementChild?.localName === 'math') continue;
    const native = readWordEquation(node);
    if (native) node.replaceChildren(describeWordEquation(native).math);
  }
}
function insertWordInlineNodes(editor: HTMLElement, range: Range, nodes: HTMLElement[]) {
  if (range.collapsed && range.startContainer === editor) {
    const preceding = paragraphAt(editor.childNodes[range.startOffset - 1]);
    if (preceding) {
      range.selectNodeContents(preceding);
      range.collapse(false);
    }
  }
  for (const boundary of [range.startContainer, range.endContainer]) {
    const element = boundary instanceof HTMLElement ? boundary : boundary.parentElement;
    if (element?.closest('[contenteditable="false"]')) return false;
  }
  const block = paragraphAt(range.startContainer);
  // Blink can lift an atomic span out of a paragraph at a text boundary.
  // Insert editable inline spans with a following text position in one edit.
  // The same cleanup on redo restores their non-editable state.
  const prepared = nodes.map(node => {
    const copy = node.cloneNode(true) as HTMLElement;
    copy.removeAttribute('contenteditable');
    copy.setAttribute('data-word-inline-insert', '');
    // Blink treats pasted MathML as an independent editing element. Insert
    // the equation span first and render its MathML after the native edit.
    if (copy.matches(wordEquationSelector)) copy.textContent = wordInlinePlaceholder;
    else if (!copy.textContent) copy.append(wordInlinePlaceholder);
    return copy.outerHTML;
  }).join('');
  selectEditorRange(range);
  return commitRevision(() => {
    const tail = '<span ' + wordInlineTail + '="">' + wordInlinePlaceholder + '</span>';
    if (!document.execCommand('insertHTML', false, prepared + tail)) return false;
    const added = Array.from(editor.querySelectorAll<HTMLElement>('[data-word-inline-insert]'));
    if (added.length !== nodes.length || block && added.some(node => paragraphAt(node) !== block)) {
      document.execCommand('undo');
      return false;
    }
    for (const node of added) node.removeAttribute('data-word-inline-insert');
    normalizeInsertedWordFields(editor);
    const caret = document.createRange();
    caret.setStartAfter(added[added.length - 1]);
    caret.collapse(true);
    selectEditorRange(caret);
    return true;
  });
}
function insertBookmark() {
  const editor = editorRef.value;
  if (!editor) return;
  const name = modalValue.value.trim();
  if (!wordSequenceName(name)) throw new Error('书签名须以字母或汉字开头，可包含数字和下划线');
  if (wordBookmarks(editor, true).has(name.toLowerCase())) throw new Error('书签名已存在');
  restoreSelection();
  const selected = editRange(editor);
  if (!selected) throw new Error('请选择书签位置');
  const key = newWordAnchorId();
  const start = createWordBookmark(name, false, key), end = createWordBookmark(name, true, key);
  const point = selected.collapsed;
  if (!point) {
    const position = selected.cloneRange();
    position.collapse(false);
    position.insertNode(end);
    selected.collapse(true);
  }
  if (!insertWordInlineNodes(editor, selected, point ? [start, end] : [start]) || !wordBookmarks(editor).has(name.toLowerCase())) {
    end.remove();
    throw new Error('无法在此位置插入书签');
  }
  report('已添加书签');
}
function goToWordBookmark(name: string) {
  const surface = documentSurface.value;
  const bookmark = surface && wordBookmarks(surface).get(name.toLowerCase());
  if (!bookmark) return report('未找到引用源');
  if (surface === editorRef.value) selectEditorRange(wordBookmarkRange(bookmark));
  bookmark.start.scrollIntoView({ block: 'center', inline: 'nearest' });
}
function goToSelectedBookmark() {
  closeModal();
  goToWordBookmark(selectedBookmark.value);
}
function deleteSelectedBookmark() {
  const editor = editorRef.value;
  const bookmark = editor && wordBookmarks(editor).get(selectedBookmark.value.toLowerCase());
  if (!bookmark || readOnly.value) return;
  const range = document.createRange();
  range.selectNode(bookmark.start);
  selectEditorRange(range);
  exec('delete');
  // The orphan end stays in the editing DOM so undo can restore the pair.
  selectedBookmark.value = namedBookmarks.value[0]?.name || '';
  report('已删除书签');
}

function openReference() {
  if (readOnly.value) return;
  const editor = editorRef.value;
  referenceType.value = editor && !wordHeadings(editor).length
    ? wordCaptionFields(editor).length ? 'caption' : 'bookmark'
    : 'heading';
  referenceIndex.value = 0;
  referencePart.value = 'text';
  openModal('reference');
}
function referenceTargetRange(block: HTMLElement, seq?: HTMLElement) {
  const range = document.createRange();
  range.selectNodeContents(block);
  if (seq && referencePart.value === 'number') range.setEndAfter(seq);
  else if (seq && referencePart.value === 'description') {
    range.setStartAfter(seq);
    const texts = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      if (!range.intersectsNode(node)) continue;
      const value = node.textContent || '';
      const prefix = /^\s*/.exec(value)![0].length;
      if (prefix < value.length && range.isPointInRange(node, prefix)) {
        range.setStart(node, prefix);
        break;
      }
    }
  }
  return range;
}
function insertReference() {
  const editor = editorRef.value;
  const target = referenceTargets.value[referenceIndex.value];
  if (!editor || !target) throw new Error('请选择引用目标');
  restoreSelection();
  const insertion = editRange(editor);
  if (!insertion) throw new Error('请选择插入引用的位置');
  const bookmarks = wordBookmarks(editor, true);
  let name = target.name;
  let markers: [HTMLElement, HTMLElement] | undefined;
  let text = '';
  if (target.block) {
    const range = referenceTargetRange(target.block, target.seq);
    text = range.toString().trim();
    if (referencePart.value === 'description' && !text) throw new Error('此题注暂无文字');
    if (insertion.intersectsNode(target.block)) throw new Error('请在引用目标之外插入引用');
    const prefix = '_VtronRef' + ({ text: 'T', number: 'N', description: 'D', page: 'T' }[referencePart.value]);
    const block = target.block;
    const existing = Array.from(bookmarks.values()).find(entry => entry.name.startsWith(prefix) &&
      block.contains(entry.start) && block.contains(entry.end) && wordBookmarkRange(entry).toString().trim() === text);
    name = existing?.name;
    if (!name) {
      let id = bookmarks.size + 1;
      do { name = prefix + id++; } while (bookmarks.has(name.toLowerCase()));
      markers = [createWordBookmark(name, false), createWordBookmark(name, true)];
      const end = range.cloneRange();
      end.collapse(false);
      end.insertNode(markers[1]);
      range.collapse(true);
      range.insertNode(markers[0]);
    }
  } else if (name) {
    const bookmark = bookmarks.get(name.toLowerCase());
    if (!bookmark) throw new Error('未找到引用目标');
    const range = wordBookmarkRange(bookmark);
    if (referencePart.value !== 'page' && range.isPointInRange(insertion.startContainer, insertion.startOffset))
      throw new Error('请在书签范围之外插入文字引用');
    text = range.toString().trim();
  }
  if (!name) throw new Error('未找到引用目标');
  const page = referencePart.value === 'page';
  const field = createWordField({ kind: page ? 'page' : 'ref', name, link: referenceLink.value }, page ? '1' : text);
  if (!insertWordInlineNodes(editor, insertion, [field])) {
    markers?.forEach(marker => marker.remove());
    throw new Error('无法在此位置插入引用');
  }
  report('已插入交叉引用');
}
function updateReferenceFields() {
  const editor = documentSurface.value;
  if (editor) {
    const updated = refreshWordBibliography(editor, bibliography.value);
    if ((refreshWordFields(editor) || updated) && editor === editorRef.value) markDirty();
  }
  schedulePaperMeasure();
  report('已更新题注和交叉引用');
}
function insertPageField(field: string) {
  const input = pageTextInput.value;
  if (!input) return;
  input.setRangeText(field, input.selectionStart, input.selectionEnd, 'end');
  pageTextDraft.value.text = input.value;
  input.focus();
}
function closeModal() {
  if (comparing.value) return;
  modal.value = '';
  modalError.value = '';
  captionAnchor.value = undefined;
  editingCitation.value = undefined;
  editingEquation.value = undefined;
  originalEquation.value = undefined;
  compiledEquation.value = undefined;
  editingNote.value = undefined;
  editingComment.value = undefined;
  editingReply.value = undefined;
}
async function showOpen() {
  if (busy.value) return;
  if (office.standalone) return importRef.value?.click();
  openModal('open');
  await refreshDesktopFiles();
}
async function refreshDesktopFiles() {
  try {
    const files = await office.fs.readdir(desktop());
    desktopFiles.value = files
      .filter((file) => /\.(vtdoc|html?|txt|docx)$/i.test(file.name))
      .map((file) => ({ name: file.name, path: file.path }));
  } catch {
    desktopFiles.value = [];
  }
}
function openCompare() {
  if (busy.value) return;
  compareSources.original = { path: '' };
  compareSources.revised = { path: '' };
  compareOptions.author = suggestAuthor.value.trim() || '文档比较';
  openModal('compare');
  if (!office.standalone) void refreshDesktopFiles();
}
function pickCompareSource(slot: CompareSlot, event: Event) {
  compareSources[slot] = { file: (event.target as HTMLInputElement).files?.[0], path: '' };
  modalError.value = '';
}
function pickComparePath(slot: CompareSlot, event: Event) {
  const select = event.target as HTMLSelectElement;
  compareSources[slot] = { path: select.value };
  const input = select.parentElement?.previousElementSibling?.querySelector('input[type="file"]');
  if (input instanceof HTMLInputElement) input.value = '';
  modalError.value = '';
}
async function loadCompareSource(source: CompareSource, label: string) {
  const name = source.file?.name || source.path.split('/').pop() || '';
  const allowed = office.standalone ? /\.(docx|txt|html?)$/i : /\.(docx|txt|html?|vtdoc)$/i;
  if (!allowed.test(name)) throw new Error(`请选择支持的${label}`);
  try {
    if (source.file) return { name, doc: await readLocalWordFile(source.file) };
    const content = await office.fs.readFile(source.path);
    if (content === null || content === undefined) throw new Error('文件不存在');
    return { name, doc: await readContent(content, name) };
  } catch (error) {
    throw new Error(`无法读取${label}「${name}」${error instanceof Error && error.message ? '，' + error.message : ''}`);
  }
}
async function submitCompare() {
  if (!canCompare.value || comparing.value) return false;
  const author = compareOptions.author.trim();
  if (!author) throw new Error('请输入修订作者');
  comparing.value = true;
  try {
    const [original, revised] = await Promise.all([
      loadCompareSource(compareSources.original, compareLabels.original),
      loadCompareSource(compareSources.revised, compareLabels.revised),
    ]);
    const result = compareWordDocuments(original.doc, revised.doc, { ...compareOptions, author });
    if (!result.changes)
      throw new Error(['所选范围内未检测到差异', ...result.limits].join('。'));
    const details = result.hadRevisions ? ['比较以两份文件接受现有修订后的内容为准', ...result.limits] : result.limits;
    if (details.length) {
      const choice = await office.showMessageBox({
        title: '比较范围', message: details.join('。') + '。', type: 'question', buttons: ['继续比较', '取消'],
      });
      if (choice.response !== 0) return false;
    }
    if (!(await confirmDiscard())) return false;
    clearTimeout(draftTimer);
    removeDraft();
    const title = revised.name.replace(/\.[^.]+$/, '').slice(0, 90);
    filePath.value = '';
    documentName.value = (cleanName(title) || '文档') + ' - 比较结果';
    setDocument(result.document);
    markDirty();
    win?.setTitle(`${documentName.value} - Word`);
    report(`比较完成，共 ${result.changes} 处修订`);
    return true;
  } finally {
    comparing.value = false;
  }
}
function cleanName(value: string) {
  const name = value.trim().replace(/\.vtdoc$/i, '');
  return name && !/[\\/:*?"<>|]/.test(name) && name !== '.' && name !== '..' ? name : '';
}
async function submitModal() {
  try {
    if (modal.value === 'compare') {
      modalError.value = '';
      if (await submitCompare()) {
        closeModal();
        void focusChange(0);
      }
      return;
    }
    if (modal.value === 'source') {
      saveWordSource();
      return;
    }
    if (modal.value === 'rename') {
      const name = cleanName(modalValue.value);
      if (!name) throw new Error('请输入有效的文件名');
      documentName.value = name;
      filePath.value = '';
      markDirty();
    }
    if (modal.value === 'save') {
      const name = cleanName(modalValue.value);
      if (!name) throw new Error('请输入有效的文件名');
      const path = desktop(`${name}.vtdoc`);
      const replace = path !== filePath.value && (await office.fs.exists(path));
      if (replace) {
        const answer = await office.showMessageBox({
          title: '替换文件',
          message: `${name}.vtdoc 已存在，是否替换？`,
          buttons: ['替换', '取消'],
          type: 'question',
        });
        if (answer.response !== 0) return;
      }
      await writeFile(path, name);
    }
    if (modal.value === 'open') {
      const path = modalValue.value.trim();
      if (!path) throw new Error('请选择文档');
      if (!(await confirmDiscard())) return;
      await loadFile(path);
    }
    if (modal.value === 'table') {
      const before = new Set(Array.from(editorRef.value?.querySelectorAll('table') || []));
      const rows = Math.min(30, Math.max(1, Math.floor(tableRows.value)));
      const cols = Math.min(12, Math.max(1, Math.floor(tableCols.value)));
      insertHtml(
        `<table style="width:100%"><tbody>${Array.from({ length: rows }, () => `<tr>${Array.from({ length: cols }, () => '<td><p><br></p></td>').join('')}</tr>`).join('')}</tbody></table><p><br></p>`
      );
      const added = Array.from(editorRef.value?.querySelectorAll('table') || []).find(table => !before.has(table));
      selectTableCell(added?.rows[0]?.cells[0]);
    }
    if (modal.value === 'splitCells') editTable('split');
    if (modal.value === 'columnWidth') editTable('resize');
    if (modal.value === 'paragraph') applyParagraphSettings();
    if (modal.value === 'caption') insertCaption();
    if (modal.value === 'bookmark') insertBookmark();
    if (modal.value === 'reference') insertReference();
    if (modal.value === 'citation') saveCitation();
    if (modal.value === 'bibliography') insertBibliography();
    if (modal.value === 'equation') saveEquation();
    if (modal.value === 'style') saveStyle();
    if (modal.value === 'picture') applyPictureSettings();
    if (modal.value === 'link') {
      const url = modalValue.value.trim();
      if (!wordSafeUrl(url)) throw new Error('请输入 http、https、mailto 或 tel 链接');
      insertHtml(`<a href="${wordEscape(url)}">${wordEscape(linkText.value || url)}</a>`);
    }
    if (modal.value === 'comment') saveComment();
    if (modal.value === 'commentReply') saveCommentReply();
    if (modal.value === 'suggest') insertSuggestion();
    if (modal.value === 'note' && !readOnly.value) {
      if (!modalValue.value.trim()) throw new Error('请输入注释内容');
      if (!selectNotePosition()) throw new Error('请先在正文中选择注释位置');
      insertHtml(noteMarker(noteKind.value, modalValue.value));
    }
    if (modal.value === 'header' || modal.value === 'footer') {
      const page = wordPageLayout(pageTextSettings.value);
      if (page.differentOddEven !== layout.value.differentOddEven) {
        for (const section of sections.value) {
          if (section === currentSection.value) continue;
          const other = sectionLayout(section);
          other.differentOddEven = page.differentOddEven;
          section.dataset.wordSection = JSON.stringify(other);
        }
      }
      applyLayout(page);
    }
    if (modal.value === 'margins') {
      const margins = Object.fromEntries(
        wordMarginSides.map((side) => [side, wordMmToTwips(marginInputs[side])])
      ) as WordMargins;
      if (!marginsFit(layout.value.width, layout.value.height, margins))
        throw new Error('页边距之和必须小于纸张对应的尺寸');
      applyLayout({ ...layout.value, margins });
    }
    closeModal();
    if (activeTab.value === '文件') activeTab.value = '开始';
  } catch (error) {
    modalError.value = error instanceof Error ? error.message : '操作失败';
  }
}
function documentLayout() {
  const last = sections.value[sections.value.length - 1];
  return last ? sectionLayout(last) : layout.value;
}
function renderedDocumentBody(view: WordReviewView = 'all') {
  const editor = view === 'all' ? editorRef.value : documentSurface.value;
  if (view !== 'all' && editor) return editor.cloneNode(true) as HTMLElement;
  const body = new DOMParser().parseFromString(wordSanitize(editor?.innerHTML || ''), 'text/html').body;
  if (editor) copyWordTabLayout(editor, body);
  setWordTocPages(body, headingPages);
  return body;
}
function serializeHtml() {
  const references = bibliography.value.sources.length || bibliography.value.style !== 'apa'
    ? `<meta name="vtron-word-bibliography" content="${wordEscape(JSON.stringify(bibliography.value))}">` : '';
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>${wordEscape(documentName.value)}</title><meta name="vtron-word-tracking" content="${tracking.value}"><meta name="vtron-word-layout" content="${wordEscape(JSON.stringify(documentLayout()))}"><meta name="vtron-word-styles" content="${wordEscape(JSON.stringify(styleDefinitions.value))}">${references}<style>${wordDocumentCss}${styleSheet.value}${printLayoutCss()}</style></head><body class="word-content" data-word-style-scope="${draftKey}">${renderedDocumentBody().innerHTML}${noteListHtml(notes.value)}</body></html>`;
}
async function writeFile(path: string, name: string) {
  busy.value = true;
  try {
    const snapshot = serializeHtml();
    await office.fs.writeFile(path, snapshot);
    const editedDuringSave = snapshot !== serializeHtml();
    filePath.value = path;
    documentName.value = name;
    dirty.value = editedDuringSave;
    clearTimeout(draftTimer);
    if (editedDuringSave) persistDraft();
    else removeDraft();
    report('已保存到桌面');
    win?.setTitle(`${name} - Word`);
  } finally {
    busy.value = false;
  }
}
function showSaveAs() {
  if (office.standalone) void saveFile(true);
  else openModal('save');
}
function docxHtml() {
  return wordSanitize(editorRef.value?.innerHTML || '', !!docxSource);
}
async function prepareDocx(html: string, page: WordPageLayout, tracked: boolean, name: string,
    styles = styleDefinitions.value, references = bibliography.value) {
  const pagesForSnapshot = headingPages;
  if (docxSource) {
    const retained = await saveWordDocxSource(docxSource, html, page, tracked, styles, references);
    if (retained) return { blob: retained, name };
    const result = await office.showMessageBox({
      title: '另存为 DOCX 副本',
      message: '当前改动超出原文件格式保留范围。简化副本可能丢失原文件中的部分排版或对象。',
      type: 'question',
      buttons: ['下载简化副本', '返回编辑'],
    });
    if (result.response !== 0) return;
    if (!name.endsWith(' - 副本')) name += ' - 副本';
  }
  return { blob: await wordWriteDocx(html, page, tracked, pagesForSnapshot, styles, references), name };
}
async function saveFile(saveAs = false) {
  if (busy.value) return;
  try {
    if (office.standalone) {
      busy.value = true;
      const html = docxHtml();
      const snapshotLayout = documentLayout();
      const snapshotTracking = tracking.value;
      const snapshotStyles = styleDefinitions.value;
      const snapshotBibliography = bibliography.value;
      const file = await prepareDocx(html, snapshotLayout, snapshotTracking, documentName.value, snapshotStyles, snapshotBibliography);
      if (!file) return;
      const name = await saveOfficeDownload(file.name, 'docx', saveAs, async () => file.blob);
      if (!name) return;
      documentName.value = name;
      filePath.value = name + '.docx';
      dirty.value = snapshotTracking !== tracking.value || html !== docxHtml() || snapshotStyles !== styleDefinitions.value
        || snapshotBibliography !== bibliography.value
        || JSON.stringify(snapshotLayout) !== JSON.stringify(documentLayout());
      report(`已发起下载 ${filePath.value}`);
      return;
    }
    let path = filePath.value;
    if (!path || !/\.vtdoc$/i.test(path)) {
      path = desktop(`${documentName.value}.vtdoc`);
      let count = 1;
      while (await office.fs.exists(path)) path = desktop(`${documentName.value} (${count++}).vtdoc`);
    }
    await writeFile(
      path,
      path
        .split('/')
        .pop()!
        .replace(/\.vtdoc$/i, '')
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : '保存失败，请检查文件路径';
    report(message);
    office.notifySaveError(message);
  } finally {
    busy.value = false;
  }
}
function decodeText(content: string) {
  if (/^data:/i.test(content)) {
    const index = content.indexOf(',');
    const head = content.slice(0, index);
    const value = content.slice(index + 1);
    return /;base64/i.test(head)
      ? new TextDecoder().decode(Uint8Array.from(atob(value), (char) => char.charCodeAt(0)))
      : decodeURIComponent(value);
  }
  return content;
}
function legacyLayout(margin: number, orientation: string | null | undefined) {
  const twips = [12.7, 25.4, 38.1].includes(margin) ? wordMmToTwips(margin) : 1440;
  return wordPageLayout({
    orientation: orientation === 'landscape' ? 'landscape' : 'portrait',
    margins: { top: twips, right: twips, bottom: twips, left: twips },
  });
}
async function readContent(content: string, name: string): Promise<WordDocument> {
  if (/\.docx$/i.test(name))
    return wordReadDocx(content.startsWith('data:') ? content.slice(content.indexOf(',') + 1) : content);
  const text = decodeText(content);
  if (/\.txt$/i.test(name))
    return { html: `<p>${wordEscape(text).replace(/\r?\n/g, '<br>')}</p>`, layout: wordPageLayout() };
  const doc = new DOMParser().parseFromString(text, 'text/html');
  const margin = Number(doc.querySelector('meta[name="vtron-word-margin"]')?.getAttribute('content'));
  const dir = doc.querySelector('meta[name="vtron-word-orientation"]')?.getAttribute('content');
  const metadata = doc.querySelector('meta[name="vtron-word-layout"]')?.getAttribute('content');
  let page = legacyLayout(margin, dir);
  if (metadata) {
    try {
      page = wordPageLayout(JSON.parse(metadata) || undefined);
    } catch {
      // Keep the legacy layout when the new metadata cannot be read.
    }
  }
  let styles: WordParagraphStyle[] | undefined;
  try {
    const metadata = doc.querySelector('meta[name="vtron-word-styles"]')?.getAttribute('content');
    if (metadata) styles = normalizeWordStyles(JSON.parse(metadata));
  } catch { /* invalid style metadata */ }
  let references: WordBibliography | undefined;
  try {
    const metadata = doc.querySelector('meta[name="vtron-word-bibliography"]')?.getAttribute('content');
    if (metadata) references = normalizeWordBibliography(JSON.parse(metadata));
  } catch { /* invalid bibliography metadata */ }
  return { html: doc.body.innerHTML, layout: page, styles, bibliography: references,
    tracking: doc.querySelector('meta[name="vtron-word-tracking"]')?.getAttribute('content') === 'true' };
}
async function loadFile(path: string) {
  if (!/\.(vtdoc|html?|txt|docx)$/i.test(path)) throw new Error('支持 VTDOC、DOCX、HTML 和 TXT 文档');
  busy.value = true;
  try {
    const content = await office.fs.readFile(path);
    if (content === null || content === undefined) throw new Error('文件不存在');
    setDocument(await readContent(content, path));
    filePath.value = /\.vtdoc$/i.test(path) ? path : '';
    documentName.value = path
      .split('/')
      .pop()!
      .replace(/\.[^.]+$/, '');
    dirty.value = false;
    activeTab.value = '开始';
    win?.setTitle(`${documentName.value} - Word`);
  } finally {
    busy.value = false;
  }
}
async function importDocument(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file || busy.value || !(await confirmDiscard())) return;
  busy.value = true;
  try {
    const doc = await readLocalWordFile(file);
    setDocument(doc);
    documentName.value = file.name.replace(/\.[^.]+$/, '');
    filePath.value = office.standalone ? file.name : '';
    if (office.standalone) dirty.value = false;
    else markDirty();
    activeTab.value = '开始';
    report(office.standalone ? `已打开 ${file.name}` : '已导入，保存后可在桌面打开');
  } catch (error) {
    report(error instanceof Error ? error.message : '导入失败');
  } finally {
    busy.value = false;
  }
}
async function readLocalWordFile(file: File) {
  if (file.size > 20 * 1024 * 1024) throw new Error('请选择小于 20 MB 的文档');
  return /\.docx$/i.test(file.name) ? wordReadDocx(await file.arrayBuffer()) : readContent(await file.text(), file.name);
}
async function insertImage(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file || readOnly.value) return;
  if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type) || file.size > 5 * 1024 * 1024)
    return report('请选择小于 5 MB 的 PNG、JPEG、GIF 或 WebP 图片');
  const originalRevision = revision.value;
  try {
    const src = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    const natural = await wordPictureSize(src);
    if (readOnly.value || revision.value !== originalRevision) return report('文档已变更，请重新插入图片');
    const page = layout.value;
    const model = fitWordPicture(normalizeWordPicture(), natural,
      Math.max(1, page.width - page.margins.left - page.margins.right),
      Math.max(1, page.height - Math.abs(page.margins.top) - Math.abs(page.margins.bottom)));
    const editor = editorRef.value;
    if (!editor) return;
    const existing = new Set(Array.from(editor.querySelectorAll(wordPictureSelector)));
    insertHtml(makeWordPicture(src, file.name, model).outerHTML);
    selectPicture(Array.from(editor.querySelectorAll<HTMLElement>(wordPictureSelector)).find(node => !existing.has(node)));
  } catch {
    report('无法读取此图片');
  }
}
async function exportDocument(type: 'docx' | 'html' | 'txt') {
  try {
    const file = type === 'docx'
      ? await prepareDocx(docxHtml(), documentLayout(), tracking.value, documentName.value)
      : {
          name: documentName.value,
          blob: new Blob([type === 'txt' ? [plainText.value, ...notes.value.map(note => noteLabels[note.kind] + ' ' + note.number + '　' + note.text)].join('\n') : serializeHtml()], {
            type: type === 'txt' ? 'text/plain;charset=utf-8' : 'text/html;charset=utf-8',
          }),
        };
    if (!file) return;
    const url = URL.createObjectURL(file.blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${file.name}.${type}`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    report(`已下载 ${type.toUpperCase()}`);
  } catch {
    report('导出失败，请重试');
  }
}
function printLayoutCss(printPapers?: WordPaper[]) {
  // The final empty block keeps a page break at the end of the document printable.
  return `${sectionPrintCss(sections.value, layout.value, printPapers)}
    @media print{body{margin:0}body::after{content:"";display:block}
    body>div[data-word-terminal-break]::after{content:"";display:block;height:1px}
    [data-word-page-break]{display:block;break-after:page}}`;
}
function printDocument() {
  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:fixed;width:0;height:0;opacity:0;pointer-events:none';
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument;
  if (!doc) {
    iframe.remove();
    return;
  }
  doc.open();
  const body = renderedDocumentBody(reviewView.value);
  const printPapers = showPages.value ? papers.value : undefined;
  const blankBefore = printPapers?.flatMap(paper => paper.blankBefore ?? []);
  const printSections = documentSections(body);
  for (const section of printSections) markTerminalPageBreak(section);
  for (const i of blankBefore || []) {
    const blank = body.ownerDocument.createElement('aside');
    blank.dataset.wordBlankBefore = String(i);
    printSections[i]?.before(blank);
  }
  doc.write(
    `<!DOCTYPE html><html lang="zh-CN"><head><title>${wordEscape(documentName.value)}</title><style>${wordDocumentCss}${styleSheet.value}${printLayoutCss(printPapers)}</style></head><body class="word-content" data-word-style-scope="${draftKey}">${body.innerHTML}${noteListHtml(displayedNotes.value)}</body></html>`
  );
  doc.close();
  setTimeout(() => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    setTimeout(() => iframe.remove(), 60000);
  }, 300);
}
function fitWidth() {
  zoom.value = Math.max(
    40,
    Math.min(160, Math.floor((((workspaceRef.value?.clientWidth || 800) - 56) / (spreadWidth.value || pageWidth.value)) * 100))
  );
}
function openSearch(replace: boolean) {
  if (activeTab.value === '文件') activeTab.value = '开始';
  navigationOpen.value = true;
  nextTick(() => navigationRef.value?.openSearch(replace));
}
function closeNavigation() {
  navigationOpen.value = false;
  editorRef.value?.focus({ preventScroll: true });
}
function replaceMatches(ranges: Range[], text: string, all = false) {
  if (readOnly.value || !ranges.length) return;
  const editor = editorRef.value;
  if (editor && tracking.value) {
    let changed = 0;
    for (const range of ranges) {
      if (!editor.contains(range.commonAncestorContainer)) continue;
      selectEditorRange(range);
      if (ownInsertion(range, suggestAuthor.value.trim())) {
        exec(text ? 'insertText' : 'delete', text);
        changed++;
      } else if (applyTrackedEdit(editor, range, textFragment(text))) changed++;
    }
    if (changed !== ranges.length) report(`已替换 ${changed} 处，部分匹配项包含待处理修订`);
    else if (all) report(`已替换 ${changed} 处`);
    return;
  }
  replacing = true;
  try {
    for (const range of ranges) {
      savedRange = range;
      restoreSelection();
      document.execCommand(text ? 'insertText' : 'delete', false, text);
    }
  } finally {
    replacing = false;
    onInput();
    rememberSelection();
  }
  if (all) report(`已替换 ${ranges.length} 处`);
}
function moveInTable(backward: boolean) {
  const selection = window.getSelection();
  const cell = cellAt(selection?.focusNode);
  const table = cell?.closest('table');
  if (!cell || !table || !selection || !editorRef.value?.contains(table)) return false;
  const cells = Array.from(table.rows).flatMap((row) => Array.from(row.cells));
  const index = cells.indexOf(cell);
  const target = cells[index + (backward ? -1 : 1)];
  if (!target && !backward) {
    const copy = table.cloneNode(true) as HTMLTableElement;
    const grid = readWordTable(copy);
    const row = grid.rows.length;
    insertWordTableAxis(grid, 'row', row, 1);
    replaceWordTable(table, copy, row);
  } else if (target) {
    selectTableCell(target);
    target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  return true;
}
function onKeyDown(event: KeyboardEvent) {
  const mod = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  if (!readOnly.value && !modal.value && event.target instanceof HTMLElement) {
    if (key === 'enter' && event.target.matches(wordEquationSelector)) {
      event.preventDefault();
      openEquation(event.target);
      return;
    }
    if (event.code === 'Equal' && !event.shiftKey && !event.metaKey && (event.ctrlKey !== event.altKey)
        && editorRef.value?.contains(event.target)) {
      event.preventDefault();
      openEquation(event.target.matches(wordEquationSelector) ? event.target : undefined);
      return;
    }
  }
  if (key === 'enter' && !readOnly.value && event.target instanceof HTMLElement && event.target.matches(wordCitationSelector)) {
    event.preventDefault();
    openCitation(event.target);
    return;
  }
  if (key === 'enter' && event.target instanceof HTMLElement && event.target.matches(wordFieldSelector)) {
    const field = readWordField(event.target);
    if (field && field.kind !== 'seq' && field.link) {
      event.preventDefault();
      goToWordBookmark(field.name);
      return;
    }
  }
  const shortcut = { b: 'bold', i: 'italic', u: 'underline' }[key];
  if (mod && !event.shiftKey && !event.altKey && shortcut && tracking.value && !readOnly.value &&
      editorRef.value?.contains(event.target as Node)) {
    event.preventDefault();
    exec(shortcut);
    return;
  }
  const marker = event.target instanceof HTMLElement && event.target.matches('span[data-word-comment]');
  if (key === 'f9' && !mod && !event.altKey && !event.shiftKey && !modal.value && documentSurface.value?.contains(event.target as Node)) {
    event.preventDefault();
    updateReferenceFields();
  } else if (marker && (key === 'enter' || key === ' ')) {
    event.preventDefault();
    (event.target as HTMLElement).click();
  } else if (mod && event.altKey && !event.shiftKey && !event.isComposing && (key === 'm' || event.code === 'KeyM')
      && !readOnly.value && editorRef.value?.contains(event.target as Node)) {
    event.preventDefault();
    openComment();
  } else if (
    mod && key === 'enter' && !event.shiftKey && !event.altKey && !event.isComposing &&
    !readOnly.value && editorRef.value?.contains(event.target as Node)
  ) {
    event.preventDefault();
    insertPageBreak();
  } else if (mod && event.altKey && !event.shiftKey && !event.isComposing &&
    (key === 'f' || key === 'd') && !readOnly.value && editorRef.value?.contains(event.target as Node)) {
    event.preventDefault();
    openNote(key === 'f' ? 'footnote' : 'endnote');
  } else if (mod && event.shiftKey && !event.altKey && key === 'e' && !event.isComposing && !modal.value) {
    event.preventDefault();
    toggleTracking();
  } else if (mod && key === 's') {
    event.preventDefault();
    event.shiftKey ? showSaveAs() : saveFile();
  } else if (mod && key === 'f') {
    event.preventDefault();
    openSearch(false);
  } else if (mod && key === 'h') {
    event.preventDefault();
    openSearch(true);
  } else if (mod && key === 'p') {
    event.preventDefault();
    printDocument();
  } else if (mod && key === 'o') {
    event.preventDefault();
    showOpen();
  } else if (event.key === 'Escape') {
    if (modal.value) closeModal();
    else if (selectedPicture.value) selectPicture();
    else if (navigationOpen.value) closeNavigation();
  } else if ((key === 'delete' || key === 'backspace') && !mod && !readOnly.value && activePicture() && editorRef.value?.contains(event.target as Node)) {
    event.preventDefault();
    deletePicture();
  } else if (event.key === 'Tab' && !mod && !event.altKey && !readOnly.value && editorRef.value?.contains(event.target as Node)) {
    event.preventDefault();
    if (!moveInTable(event.shiftKey)) {
      if (event.shiftKey || paragraphAt(window.getSelection()?.anchorNode)?.closest('li')) exec(event.shiftKey ? 'outdent' : 'indent');
      else insertHtml(wordTabMarker);
    }
  }
}
function beforeUnload(event: BeforeUnloadEvent) {
  if (dirty.value) {
    persistDraft();
    event.preventDefault();
    event.returnValue = '';
  }
}
onMounted(async () => {
  document.addEventListener('selectionchange', trackSelection);
  window.addEventListener('beforeunload', beforeUnload);
  await nextTick();
  paperResize = new ResizeObserver(schedulePaperMeasure);
  if (pageRef.value) paperResize.observe(pageRef.value);
  if (workspaceRef.value) paperResize.observe(workspaceRef.value);
  setContent('<p><br></p>');
  const initialPath = office.initialPath;
  if (initialPath) {
    try {
      await loadFile(initialPath);
    } catch {
      report('无法打开文档');
    }
  }
  try {
    const entries = Object.keys(office.drafts || {})
      .filter((key) => key.startsWith('vtron-word-draft:'))
      .map((key) => {
        try {
          return { key, data: JSON.parse(office.drafts?.getItem(key) || '{}') };
        } catch {
          return null;
        }
      })
      .filter((entry) => entry && entry.data.path === initialPath && typeof entry.data.html === 'string')
      .sort((a, b) => b!.data.time - a!.data.time);
    const recovered = entries[0];
    if (recovered) {
      const answer = await office.showMessageBox({
        title: '恢复未保存文档',
        message: `找到“${recovered.data.name || '新建文档'}”的未保存草稿，是否恢复？`,
        buttons: ['恢复', '忽略'],
        type: 'question',
      });
      if (answer.response === 0) {
        setDocument({
          html: recovered.data.html,
          styles: normalizeWordStyles(recovered.data.styles),
          bibliography: normalizeWordBibliography(recovered.data.bibliography),
          tracking: recovered.data.tracking === true,
          layout: recovered.data.layout
            ? wordPageLayout(recovered.data.layout)
            : legacyLayout(recovered.data.margin, recovered.data.orientation),
        });
        documentName.value = recovered.data.name || '新建文档';
        markDirty();
        removeDraft(recovered.key);
      } else if (answer.response === 1) removeDraft(recovered.key);
    }
  } catch {
    /* unavailable storage */
  }
  editorRef.value?.focus();
});
onBeforeUnmount(() => {
  persistDraft();
  clearTimeout(draftTimer);
  clearTimeout(messageTimer);
  paperResize?.disconnect();
  cancelAnimationFrame(paperFrame);
  cancelAnimationFrame(scrollFrame);
  document.removeEventListener('selectionchange', trackSelection);
  window.removeEventListener('beforeunload', beforeUnload);
});
</script>

<style src="./office/wordDocument.css"></style>

<style scoped>
.word-app {
  height: 100%;
  width: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: #f0f2f4;
  color: #252b33;
  font:
    12px/1.4 'Segoe UI',
    'Microsoft YaHei',
    sans-serif;
  position: relative;
  --word-blue: #185abd;
  --word-line: #e1e5eb;
  --word-muted: #667080;
}
.word-app * {
  box-sizing: border-box;
}
.word-app button,
.word-app select,
.word-app input {
  font: inherit;
}
.word-app button {
  border: 1px solid transparent;
  background: transparent;
  color: inherit;
  cursor: pointer;
  border-radius: 4px;
  padding: 5px 8px;
  white-space: nowrap;
}
.word-app button:hover {
  background: #e8edf5;
}
.word-app button:active {
  background: #dce5f3;
}
.word-app button:disabled {
  opacity: 0.5;
  cursor: default;
}
.word-app button:focus-visible,
.word-app select:focus-visible,
.word-app input:focus-visible {
  outline: 2px solid #2c75d6;
  outline-offset: -1px;
}
.word-titlebar {
  height: 42px;
  min-height: 42px;
  background: #185abd;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 0 0 15px;
  color: #fff;
}
.word-mark {
  display: grid;
  place-items: center;
  font-size: 19px;
  font-weight: 700;
  width: 26px;
  height: 27px;
  background: #fff;
  color: #185abd;
  border-radius: 2px;
}
.word-titlebar strong {
  font-size: 14px;
  letter-spacing: 0.1px;
  margin-right: 10px;
}
.word-titlebar .quick {
  font-size: 21px;
  line-height: 1;
  width: 30px;
  padding: 3px;
  color: #fff;
}
.word-titlebar button:hover {
  background: #ffffff24;
}
.document-title {
  font-size: 13px !important;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 280px;
  color: #fff !important;
  text-align: left;
  margin-left: 10px;
}
.document-title > span {
  margin-left: 14px;
  color: #d5e3fa;
}
.save-state {
  font-size: 11px;
  color: #dce8fb;
  white-space: nowrap;
  margin-left: 3px;
}
.word-tabs {
  height: 35px;
  min-height: 35px;
  background: #f9fafc;
  display: flex;
  gap: 8px;
  padding-left: 15px;
  border-bottom: 1px solid var(--word-line);
}
.word-tabs button {
  position: relative;
  min-width: 50px;
  border-radius: 0;
  padding: 6px 10px;
  color: #434a55;
}
.word-tabs button.active {
  font-weight: 600;
  color: #185abd;
}
.word-tabs button.active:after {
  content: '';
  position: absolute;
  height: 3px;
  bottom: 0;
  left: 10px;
  right: 10px;
  background: #185abd;
  border-radius: 3px 3px 0 0;
}
.word-ribbon {
  display: flex;
  background: #fafbfd;
  border-bottom: 1px solid #d7dce4;
  min-height: 104px;
  height: 104px;
  overflow-x: auto;
  overflow-y: hidden;
  padding: 9px 8px 5px;
  gap: 0;
  flex-shrink: 0;
  box-shadow: 0 1px 2px #182b4810;
}
.ribbon-group {
  position: relative;
  flex-shrink: 0;
  padding: 0 11px 17px;
  border-right: 1px solid #dde2ea;
  display: flex;
  align-items: flex-start;
  justify-content: center;
}
.ribbon-group:last-child {
  border-right: 0;
}
.ribbon-controls,
.tool-row {
  display: flex;
  align-items: center;
  gap: 3px;
}
.ribbon-controls {
  height: 65px;
}
.stack {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.stack > button {
  text-align: left;
  padding-block: 1px;
}
.word-ribbon button {
  height: 27px;
  min-width: 26px;
  font-size: 12px;
  padding: 3px 6px;
}
.word-ribbon button.selected {
  background: #dce8fa;
  border-color: #b8d0f5;
}
.word-ribbon select {
  border: 1px solid #d8dfe9;
  border-radius: 3px;
  height: 26px;
  color: #29323e;
  background: #fff;
  max-width: 125px;
  padding: 1px 4px;
}
.word-ribbon .font-size {
  width: 48px;
}
.word-ribbon .large-tool {
  display: flex;
  flex-direction: column;
  gap: 3px;
  height: 64px;
  padding: 5px 10px;
  justify-content: center;
  align-items: center;
}
.large-tool > b {
  font-size: 25px;
  font-weight: 400;
  color: #305d96;
  line-height: 1.2;
}
.group-label {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  text-align: center;
  font-size: 10px;
  color: #707888;
  line-height: 15px;
  pointer-events: none;
}
.color-control {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 27px;
  height: 27px;
  cursor: pointer;
  border-radius: 3px;
}
.color-control:hover {
  background: #e8edf5;
}
.color-control > span {
  font-size: 14px;
  padding: 0 3px;
  line-height: 17px;
}
.color-control input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
}
.align-symbol {
  font-size: 22px;
  line-height: 15px;
  display: block;
}
.justifyRight {
  transform: scaleX(-1);
}
.style-tiles {
  display: flex;
  gap: 5px;
  align-items: center;
  height: 61px;
}
.style-tiles button {
  border: 1px solid #dee4ed;
  border-radius: 2px;
  height: 58px;
  min-width: 64px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  font-size: 10px;
  background: white;
  gap: 3px;
}
.style-tiles button > span {
  font-size: 16px;
}
.style-tiles .h1 > span {
  font-size: 21px;
  font-weight: 500;
  color: #245d9b;
}
.style-tiles .h2 > span {
  font-size: 17px;
  color: #245d9b;
}
.layout-field {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 3px 10px;
  font-size: 12px;
}
.layout-field input {
  vertical-align: middle;
  margin-right: 5px;
  accent-color: #185abd;
}
.word-body {
  display: flex;
  flex: 1;
  min-height: 0;
}
.word-workspace {
  flex: 1;
  min-height: 0;
  overflow: auto;
  background: #edf0f4;
  padding: 12px 28px 40px;
}
.document-spread {
  margin: 0 auto;
  max-width: none;
}
.word-ruler {
  height: 23px;
  display: flex;
  justify-content: space-between;
  border: 1px solid #dce1e8;
  background: #fff;
  color: #7f8893;
  font-size: 9px;
  line-height: 15px;
  margin-bottom: 10px;
  background-image: repeating-linear-gradient(90deg, transparent, transparent 9px, #d4d9df 9px, #d4d9df 10px);
  background-position: 0 17px;
  background-size: 100% 5px;
  background-repeat: no-repeat;
  overflow: hidden;
}
.word-ruler span {
  width: 12px;
  text-align: center;
}
.page-shell {
  background: #fff;
  box-shadow: 0 1px 6px #24355221;
}
.sectioned .word-page, .sectioned .page-shell { background: transparent; box-shadow: none; }
.paginated .word-page,
.paginated .page-shell,
.paginated .editor-content:deep(> div[data-word-section]) {
  background: transparent;
  box-shadow: none;
}
.paginated .word-page { isolation: isolate; }
.paper-backgrounds {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.word-paper { position: absolute; }
.word-paper::before {
  content: '';
  position: absolute;
  z-index: -1;
  inset: 0;
  background: #fff;
  box-shadow: 0 1px 6px #24355221;
}
.word-paper .page-text { z-index: 1; pointer-events: auto; }
.paginated.sectioned .editor-content {
  display: flex;
  flex-direction: column;
  gap: var(--word-page-gap);
}
.paginated:not(.sectioned) .editor-content,
.paginated.sectioned .editor-content:deep(> div[data-word-section]) {
  column-count: 1;
  column-height: var(--word-page-content-height);
  column-fill: auto;
  column-wrap: wrap;
  row-gap: var(--word-page-row-gap);
}
.continuous .editor-content:deep(> div[data-word-section]) {
  width: auto !important;
  min-height: 0 !important;
  padding: 0 !important;
  margin: 0 !important;
}
.paginated .editor-content:deep(> div[data-word-section]) { margin-bottom: 0; }
.paginated .editor-content:deep(> div[data-word-section])::before,
.paginated .editor-content:deep(> div[data-word-section])::after { content: none; }
.paginated:not(.sectioned) .editor-content[data-word-terminal-break]::after,
.paginated .editor-content:deep(> div[data-word-section][data-word-terminal-break])::after {
  content: '';
  display: block;
  position: static;
  height: 1px;
}
.paginated .editor-content:deep([style*="break-before:page"]),
.paginated .editor-content:deep([style*="break-before: page"]),
.paginated .editor-content:deep([style*="page-break-before:always"]),
.paginated .editor-content:deep([style*="page-break-before: always"]) { break-before: column !important; }
.editor-content:deep(> div[data-word-section]) {
  position: relative;
  box-sizing: border-box;
  margin: 0 auto 12px;
  background: white;
  box-shadow: 0 1px 6px #24355221;
}
.editor-content:deep(> div[data-word-section])::before,
.editor-content:deep(> div[data-word-section])::after {
  position: absolute;
  left: var(--section-left);
  right: var(--section-right);
  font: 10pt/1.2 sans-serif;
  color: #505b67;
  white-space: pre-wrap;
  pointer-events: none;
}
.editor-content:deep(> div[data-word-section])::before {
  content: attr(data-header); top: var(--header-distance); text-align: var(--header-align);
}
.editor-content:deep(> div[data-word-section])::after {
  content: attr(data-footer); bottom: var(--footer-distance); text-align: var(--footer-align);
}
.page-text {
  position: absolute;
  white-space: pre-wrap;
  font: 10pt/1.2 sans-serif;
  color: #505b67;
}
.word-page {
  position: relative;
  background: #fff;
  transform-origin: top left;
  box-sizing: border-box;
}
.editor-content {
  position: relative;
  outline: 0;
  cursor: text;
}
.editor-content:deep([data-word-cell-selected]) {
  outline: 1px solid #6b9fda;
  outline-offset: -1px;
  background-color: #e5effd;
}
.editor-content.selecting-table-cells:deep(::selection) { background: transparent; color: inherit; }
.table-resize-guide {
  position: fixed;
  width: 2px;
  z-index: 5000;
  background: #185abd;
  pointer-events: none;
}
.editor-content:deep([data-word-picture-selected] [data-word-picture-frame]) {
  outline: 1px solid #185abd;
  outline-offset: 1px;
}
.word-picture-resize {
  position: fixed;
  z-index: 5001;
  width: 13px;
  height: 13px;
  padding: 0;
  transform: translate(-50%, -50%);
  border: 1px solid #185abd;
  background: white;
  cursor: nwse-resize;
  touch-action: none;
}
.word-picture-resize:focus-visible { outline: 2px solid #185abd; outline-offset: 1px; }
.word-picture-guide {
  position: fixed;
  z-index: 5000;
  border: 1px solid #185abd;
  box-shadow: 0 0 0 1px rgb(255 255 255 / 75%);
  pointer-events: none;
}
.editor-content:deep([data-word-comment]) {
  display: inline-block;
  color: #185abd;
  cursor: pointer;
  font: 10px/1 sans-serif;
  vertical-align: super;
}
.editor-content:deep([data-word-comment])::after { content: '批'; }
.editor-content:deep([data-word-comment-resolved]) { color: #5c6675; }
.editor-content:deep([data-word-comment-end]) { display: inline-block; width: 0; }
.comment-pane {
  width: 280px;
  max-width: 35%;
  overflow: auto;
  padding: 12px;
  box-sizing: border-box;
  background: white;
  border-left: 1px solid #d6dce5;
}
.comment-pane header { display: flex; align-items: center; justify-content: space-between; }
.comment-filter { display: flex; align-items: center; gap: 8px; margin-top: 8px; }
.comment-filter select { border: 1px solid #cbd4e0; border-radius: 4px; padding: 3px 6px; background: white; }
.comment-pane article { margin-top: 8px; border-left: 2px solid transparent; padding: 6px; }
.comment-pane article.current { border-color: #185abd; background: #f4f7fb; }
.comment-pane button { border: 0; background: transparent; cursor: pointer; border-radius: 3px; }
.comment-pane button:hover { background: #e9eff7; }
.comment-link { display: grid; gap: 4px; text-align: left; white-space: pre-wrap; overflow-wrap: anywhere; }
.comment-state { color: #525f71; font-size: 11px; }
.comment-replies { list-style: none; margin: 8px 0 0; padding: 0 0 0 10px; border-left: 1px solid #d6dce5; }
.comment-replies li + li { margin-top: 9px; }
.comment-replies p { margin: 3px 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.comment-actions { display: flex; flex-wrap: wrap; gap: 2px; margin-top: 4px; }
.comment-actions button { color: #244b7c; padding: 3px 5px; font-size: 12px; }
.editor-content:deep(sup[data-word-note]) {
  cursor: pointer;
  color: #185abd;
}
.word-notes {
  border-top: 1px solid #bbb;
  padding-top: 8pt;
  font-size: 10pt;
}
.paginated .word-notes {
  margin-top: var(--word-page-gap);
  padding: 10pt;
  border: 1px solid #dce1e8;
  background: white;
}
.word-notes h3 { margin: 0; font-size: inherit; }
.word-notes ol { padding-left: 20pt; }
.word-notes li button {
  border: 0;
  padding: 0;
  background: none;
  color: inherit;
  font: inherit;
  white-space: pre-wrap;
  text-align: left;
  cursor: pointer;
}
.editor-content:deep([data-word-page-break]) {
  display: block;
  margin: 8pt 0;
  border-bottom: 1px dashed #a2acb8;
  color: #596778;
  font: 11px/1.5 system-ui, sans-serif;
  text-align: center;
}
.editor-content:deep([data-word-page-break])::before {
  content: '分页符';
}
.paginated .editor-content:deep([data-word-page-break]) {
  break-after: column;
  margin: 0;
  border: 0;
  height: 0;
}
.paginated .editor-content:deep([data-word-page-break])::before { content: none; }
.editor-content:deep([data-toc-entry]) {
  cursor: pointer;
}
.editor-content:deep([data-toc-entry]:hover) {
  text-decoration: underline;
}
.word-status {
  height: 29px;
  min-height: 29px;
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 0 14px;
  background: #fbfcfd;
  border-top: 1px solid #dce1e7;
  color: #627083;
  font-size: 11px;
}
.status-message {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.word-status button {
  padding: 0 2px;
  font-size: 14px;
  height: 24px;
  min-width: 20px;
}
.word-status input {
  width: 100px;
  height: 16px;
  accent-color: #185abd;
}
.word-status .status-pages,
.word-status .zoom-value {
  font-size: 11px;
  white-space: nowrap;
}
.word-status .zoom-value {
  min-width: 38px;
}
.hidden-input {
  display: none;
}
.file-panel {
  display: flex;
  gap: 30px;
  flex: 1;
  overflow: auto;
  padding: 28px;
  background: #f7f9fc;
  min-height: 190px;
}
.file-actions {
  display: grid;
  grid-template-columns: repeat(3, minmax(100px, 1fr));
  gap: 12px;
  max-width: 650px;
  flex: 1;
  align-content: start;
}
.file-actions button {
  background: #fff;
  border: 1px solid #e0e5ed;
  padding: 16px 12px;
  display: flex;
  align-items: center;
  gap: 11px;
  min-height: 60px;
  text-align: left;
  box-shadow: 0 1px 2px #182b4805;
}
.file-actions button span {
  color: #185abd;
  font-size: 24px;
  line-height: 1;
}
.file-info {
  max-width: 250px;
  overflow-wrap: anywhere;
  padding: 8px 0;
  color: #697687;
}
.file-info h2 {
  font-size: 19px;
  color: #303c4c;
  font-weight: 500;
  margin: 0 0 14px;
}
.file-info p {
  font-size: 12px;
  margin: 8px 0;
}
.file-panel ~ .word-body {
  display: none;
}
.word-modal-backdrop {
  position: absolute;
  inset: 0;
  background: #16283c5e;
  z-index: 20;
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 20px;
}
.word-modal {
  width: 400px;
  max-width: 100%;
  max-height: 100%;
  overflow: auto;
  background: white;
  border: 1px solid #d3dce9;
  border-radius: 8px;
  box-shadow: 0 14px 54px #15243b45;
  padding: 20px;
}
.format-modal { width: 570px; }
.style-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 16px;
  margin-bottom: 10px;
}
.style-font-toggles { display: flex; gap: 12px; align-items: end; }
.style-actions select { width: 132px; }
.word-modal header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 18px;
}
.word-modal h2 {
  font-size: 17px;
  font-weight: 600;
  margin: 0;
}
.word-modal header button {
  font-size: 23px;
  padding: 0 6px;
  line-height: 22px;
}
.page-text-options {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
}
.word-modal label {
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin: 12px 0;
  color: #535f70;
}
.word-modal input, .word-modal select {
  width: 100%;
  border: 1px solid #c9d2df;
  border-radius: 4px;
  padding: 8px;
  color: #253448;
  background: #fff;
}
.word-modal label.compare-check { display: flex; align-items: center; gap: 6px; }
.word-modal .citation-item + .citation-item { border-top: 1px solid #d3dce9; margin-top: 12px; padding-top: 4px; }
.word-modal .citation-locators { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 10px; }
.word-modal .citation-options summary { cursor: pointer; margin: 0 0 10px; }
.word-modal input[type='checkbox'] {
  width: auto;
  margin: 0 5px 0 0;
  vertical-align: middle;
  accent-color: #185abd;
}
.page-text-options label { margin-bottom: 0; }
.word-modal footer {
  display: flex;
  justify-content: flex-end;
  gap: 7px;
  margin-top: 24px;
}
.word-modal footer button {
  border: 1px solid #cbd4e2;
  min-width: 65px;
}
.word-modal .primary {
  background: #185abd;
  border-color: #185abd;
  color: #fff;
}
.word-modal .primary:hover {
  background: #124b9e;
}
.modal-note {
  font-size: 11px;
  color: #6a7585;
}
.modal-error {
  font-size: 12px;
  color: #bd3030;
}
.table-fields,
.margin-fields {
  display: flex;
  gap: 15px;
}
.table-fields > label,
.margin-fields > label {
  flex: 1;
}
.recent-files {
  display: flex;
  flex-direction: column;
  gap: 3px;
  max-height: 180px;
  overflow: auto;
  margin: 8px 0;
}
.recent-files button {
  text-align: left;
  overflow: hidden;
  text-overflow: ellipsis;
}
.recent-files p {
  color: #7c8591;
  text-align: center;
  font-size: 12px;
}
.symbol-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 4px;
}
.symbol-grid button {
  font-size: 21px;
  height: 38px;
  border: 1px solid #e1e6ed;
}
.word-app button,
.word-app input,
.word-app select {
  transition: background-color 100ms;
}
.word-app input[type='range'] {
  cursor: pointer;
}
@media (max-width: 700px) {
  .word-titlebar {
    gap: 4px;
    padding: 0 0 0 9px;
  }
  .document-title {
    max-width: 170px;
    margin-left: 2px;
  }
  .save-state {
    display: none;
  }
  .word-tabs {
    padding-left: 5px;
    gap: 1px;
  }
  .word-workspace {
    padding: 10px 18px 30px;
  }
  .word-status {
    gap: 10px;
    padding: 0 8px;
  }
  .word-status input {
    width: 65px;
  }
  .file-panel {
    padding: 15px;
    flex-direction: column;
    gap: 15px;
  }
  .file-actions {
    grid-template-columns: repeat(2, minmax(100px, 1fr));
    flex: none;
  }
  .file-info {
    max-width: 100%;
  }
  .word-status .status-paragraphs {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .word-app button,
  .word-app input,
  .word-app select {
    transition: none;
  }
}
</style>
