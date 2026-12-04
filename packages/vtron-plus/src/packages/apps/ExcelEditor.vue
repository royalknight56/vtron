<template>
  <div
    ref="appRef"
    class="excel-app office-window"
    tabindex="0"
    @keydown="onKeyDown"
    @copy="writeCopyEvent($event)"
    @cut="writeCopyEvent($event, true)"
    @paste="onPaste"
  >
    <OfficeTitlebar class="office-title" @close="closeWindow">
      <span class="app-icon" aria-hidden="true"><ExcelRibbonIcon name="table" /></span>
      <input v-model="documentName" class="document-name" aria-label="工作簿名称" @change="renameDocument" />
      <span class="save-state" role="status">{{
        dirty ? '未保存' : filePath ? '已保存' : '新建工作簿'
      }}</span>
      <div class="quick-actions">
        <button title="保存 Ctrl+S" aria-label="保存" @click="saveFile()">
          <ExcelRibbonIcon name="save" />
        </button>
        <button title="撤销 Ctrl+Z" aria-label="撤销" :disabled="!undoStack.length" @click="undo"><ExcelRibbonIcon name="undo" /></button>
        <button title="重做 Ctrl+Y" aria-label="重做" :disabled="!redoStack.length" @click="redo"><ExcelRibbonIcon name="redo" /></button>
      </div>
    </OfficeTitlebar>
    <nav class="ribbon-tabs" role="tablist" aria-label="Excel 功能区">
      <button
        v-for="item in visibleTabs"
        :key="item.id"
        :class="{ active: tab === item.id, 'file-tab': item.id === 'file' }"
        role="tab"
        :aria-selected="tab === item.id"
        @click="tab = item.id"
      >
        {{ item.label }}
      </button>
    </nav>
    <section v-if="tab !== 'file'" class="ribbon" aria-label="功能区命令">
      <template v-if="tab === 'home'">
        <div class="ribbon-group clipboard-group">
          <div class="group-controls">
            <button class="large-tool" @click="pasteClipboard()">
              <ExcelRibbonIcon name="paste" /> 粘贴
            </button>
            <div class="stack two-column-tools">
              <button @click="copySelection(true)"><ExcelRibbonIcon name="cut" /> 剪切</button><button @click="copySelection()"><ExcelRibbonIcon name="copy" /> 复制</button
              ><button @click="pasteClipboard(true)"><ExcelRibbonIcon name="paste-values" /> 粘贴值</button><button @click="clearValues"><ExcelRibbonIcon name="clear" /> 清除内容</button>
            </div>
          </div>
          <small>剪贴板</small>
        </div>
        <div class="ribbon-group">
          <div class="group-controls font-controls">
            <select
              :value="currentCell.ff || '等线'"
              aria-label="字体"
              @change="format({ ff: eventValue($event) })"
            >
              <option>等线</option>
              <option>微软雅黑</option>
              <option>宋体</option>
              <option>Arial</option>
              <option>Calibri</option></select
            ><select
              :value="currentCell.fs || 11"
              aria-label="字号"
              @change="format({ fs: +eventValue($event) })"
            >
              <option v-for="size in [9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36]" :key="size">
                {{ size }}
              </option>
            </select>
            <div class="format-row">
              <button
                :class="{ pressed: currentCell.b }"
                :aria-pressed="!!currentCell.b"
                aria-label="加粗"
                title="加粗 Ctrl+B"
                @click="format({ b: !currentCell.b })"
              >
                <ExcelRibbonIcon name="bold" /></button
              ><button
                :class="{ pressed: currentCell.i }"
                :aria-pressed="!!currentCell.i"
                aria-label="斜体"
                title="斜体 Ctrl+I"
                @click="format({ i: !currentCell.i })"
              >
                <ExcelRibbonIcon name="italic" /></button
              ><button
                :class="{ pressed: currentCell.u }"
                :aria-pressed="!!currentCell.u"
                aria-label="下划线"
                title="下划线 Ctrl+U"
                @click="format({ u: !currentCell.u })"
              >
                <ExcelRibbonIcon name="underline" /></button
              ><label class="color-tool" title="填充颜色">
                <ExcelRibbonIcon name="fill-color" :style="{ '--ribbon-icon-swatch': currentCell.bg || '#ffff00' }" />
                <input
                  type="color"
                  aria-label="填充颜色"
                  :value="currentCell.bg || '#ffff00'"
                  @input="format({ bg: eventValue($event) })"
                />
              </label
              ><label class="color-tool" title="字体颜色">
                <ExcelRibbonIcon name="font-color" :style="{ '--ribbon-icon-swatch': currentCell.fc || '#c00000' }" />
                <input
                  type="color"
                  aria-label="字体颜色"
                  :value="currentCell.fc || '#c00000'"
                  @input="format({ fc: eventValue($event) })"
                />
              </label
              ><button
                :class="{ pressed: currentCell.border }"
                :aria-pressed="!!currentCell.border"
                aria-label="所有边框"
                title="所有边框"
                @click="format({ border: !currentCell.border })"
              >
                <ExcelRibbonIcon name="border" />
              </button>
            </div>
          </div>
          <small>字体</small>
        </div>
        <div class="ribbon-group">
          <div class="group-controls stack">
            <div class="format-row">
              <button
                v-for="align in alignments"
                :key="align.id"
                :class="{ pressed: currentCell.a === align.id }"
                :title="align.label" :aria-label="align.label" :aria-pressed="currentCell.a === align.id"
                @click="format({ a: align.id })"
              >
                <ExcelRibbonIcon :name="align.icon" /></button
              ><button :class="{ pressed: currentCell.wrap }" :aria-pressed="!!currentCell.wrap" @click="format({ wrap: !currentCell.wrap })">
                <ExcelRibbonIcon name="wrap" /> 自动换行
              </button>
            </div>
            <button :class="{ pressed: !!currentMerge }" :aria-pressed="!!currentMerge" @click="mergeSelection">
              <ExcelRibbonIcon name="merge" />
              {{ currentMerge ? '取消合并' : '合并居中' }}
            </button>
          </div>
          <small>对齐方式</small>
        </div>
        <div class="ribbon-group">
          <div class="group-controls stack">
            <select
              :value="numberFormatLabel"
              aria-label="数字格式"
              @change="selectNumberFormat($event)"
            >
              <option value="general">常规</option>
              <option value="number">数值</option>
              <option value="currency">货币</option>
              <option value="percent">百分比</option>
              <option value="date">日期</option>
              <option value="time">时间</option>
              <option value="datetime">日期和时间</option>
              <option value="duration">累计时长</option>
              <option value="text">文本</option>
              <option v-if="numberFormatLabel === 'custom'" value="custom" disabled>自定义</option>
              <option value="edit">自定义格式…</option>
            </select>
            <div class="format-row">
              <button title="货币格式" aria-label="货币格式" @click="format({ fmt: 'currency' })"><ExcelRibbonIcon name="currency" /></button
              ><button title="百分比格式" aria-label="百分比格式" @click="format({ fmt: 'percent', decimals: 0 })"><ExcelRibbonIcon name="percent" /></button
              ><button title="千位分隔数值" aria-label="千位分隔数值" @click="format({ fmt: 'number' })"><ExcelRibbonIcon name="thousands" /></button>
              <button title="增加小数位数" aria-label="增加小数位数" @click="changeDecimals(1)"><ExcelRibbonIcon name="decimals-increase" /></button>
              <button title="减少小数位数" aria-label="减少小数位数" @click="changeDecimals(-1)"><ExcelRibbonIcon name="decimals-decrease" /></button>
            </div>
          </div>
          <small>数字</small>
        </div>
        <div class="ribbon-group">
          <div class="group-controls stack two-column-tools">
            <button @click="autoSum"><ExcelRibbonIcon name="sum" /> 自动求和</button><button @click="openFind"><ExcelRibbonIcon name="search" /> 查找与替换</button
            ><button @click="sortSelection(false)"><ExcelRibbonIcon name="sort-asc" /> 升序排列</button>
            <button @click="openRuleDialog('conditional')"><ExcelRibbonIcon name="conditional-format" /> 条件格式</button>
          </div>
          <small>编辑</small>
        </div>
        <div class="ribbon-group">
          <div class="group-controls stack">
            <button title="向下填充 Ctrl+D" @click="fillSelection('down')"><ExcelRibbonIcon name="fill-down" /> 向下填充</button>
            <button title="向右填充 Ctrl+R" @click="fillSelection('right')"><ExcelRibbonIcon name="fill-right" /> 向右填充</button>
          </div>
          <small>填充</small>
        </div>
        <div class="ribbon-group">
          <div class="group-controls stack">
            <button :disabled="visibleSheets.length <= 1" @click="hideSheet"><ExcelRibbonIcon name="hide-sheet" /> 隐藏工作表</button>
            <button :disabled="!hiddenSheets.length" @click="openUnhide"><ExcelRibbonIcon name="show-sheet" /> 取消隐藏</button>
          </div>
          <small>工作表</small>
        </div>
      </template>
      <template v-else-if="tab === 'insert'">
        <div class="ribbon-group">
          <div class="group-controls">
            <button class="large-tool" @click="insertDimension('row', false)">
              <ExcelRibbonIcon name="insert-row" /> 插入行</button
            ><button class="large-tool" @click="insertDimension('col', false)">
              <ExcelRibbonIcon name="insert-column" /> 插入列</button
            ><button class="large-tool" @click="insertDimension('row', true)">
              <ExcelRibbonIcon name="delete-row" /> 删除行</button
            ><button class="large-tool" @click="insertDimension('col', true)">
              <ExcelRibbonIcon name="delete-column" /> 删除列
            </button>
          </div>
          <small>单元格</small>
        </div>
        <div class="ribbon-group">
          <div class="group-controls">
            <button class="large-tool" @click="openCreateTable" title="创建表格 Ctrl+T">
              <ExcelRibbonIcon name="table" /> 创建表格</button
            ><button class="large-tool" @click="mergeSelection">
              <ExcelRibbonIcon name="merge" /> 合并单元格
            </button>
          </div>
          <small>表格</small>
        </div>
        <div class="ribbon-group">
          <div class="group-controls">
            <button class="large-tool" @click="addSheet"><ExcelRibbonIcon name="new-sheet" /> 工作表</button
            ><button class="large-tool" @click="duplicateSheet">
              <ExcelRibbonIcon name="duplicate-sheet" /> 复制工作表
            </button>
          </div>
          <small>工作表</small>
        </div>
        <div class="ribbon-group">
          <div class="group-controls stack">
            <button title="插入或编辑超链接 Ctrl+K" @click="openLinkDialog"><ExcelRibbonIcon name="link" /> 链接</button>
            <button :disabled="!currentCell.link" @click="removeLink"><ExcelRibbonIcon name="unlink" /> 删除链接</button>
          </div>
          <small>链接</small>
        </div>
        <div class="ribbon-group">
          <div class="group-controls">
            <button class="large-tool" @click="openChart"><ExcelRibbonIcon name="chart" /> 插入图表</button>
            <button class="large-tool" :disabled="!!activeSheet.pivot" @click="openPivot()">
              <ExcelRibbonIcon name="pivot" /> 数据透视表
            </button>
          </div>
          <small>图表与汇总</small>
        </div>
      </template>
      <template v-else-if="tab === 'table' && currentTable">
        <div class="ribbon-group">
          <div class="group-controls">
            <label class="table-name">表格名称
              <input aria-label="表格名称" :value="currentTable.name" @change="changeTableName($event)" />
            </label>
            <button @click="setRange(currentTable.r, currentTable.c, currentTable.er, currentTable.ec)"><ExcelRibbonIcon name="select-table" /> 选择表格</button>
            <button @click="removeTable"><ExcelRibbonIcon name="convert-range" /> 转换为区域</button>
          </div>
        </div>
        <div class="ribbon-group">
          <div class="group-controls stack">
            <label><input type="checkbox" :checked="currentTable.rowStripes !== false" @change="toggleTableStripes" />镶边行</label>
            <label><input type="checkbox" :checked="!!currentTable.totalsRow" @change="toggleTableTotals" />汇总行</label>
            <label v-if="currentTable.totalsRow">本列汇总
              <select :value="currentTable.fields[selectedCol - currentTable.c]?.total || ''" @change="changeTableTotal($event)">
                <option value="">无</option>
                <option value="sum">求和</option>
                <option value="average">平均值</option>
                <option value="count">计数</option>
              </select>
            </label>
          </div>
        </div>
      </template>
      <template v-else-if="tab === 'formulas'">
        <div class="ribbon-group">
          <div class="group-controls">
            <button class="large-tool" @click="autoSum"><ExcelRibbonIcon name="sum" /> 自动求和</button>
            <div class="stack">
              <button v-for="tool in functionTools.basic" :key="tool.fn" @click="insertFunction(tool.fn)">
                <ExcelRibbonIcon :name="tool.icon" /> {{ tool.label }}
              </button>
            </div>
            <div class="stack">
              <button v-for="tool in functionTools.other" :key="tool.fn" @click="insertFunction(tool.fn)">
                <ExcelRibbonIcon :name="tool.icon" /> {{ tool.label }}
              </button>
            </div>
          </div>
          <small>函数库</small>
        </div>
        <div class="ribbon-group">
          <div class="group-controls stack">
            <label><input v-model="showFormulas" type="checkbox" />显示公式</label
            ><button :aria-expanded="formulaHelp" @click="formulaHelp = !formulaHelp">
              <ExcelRibbonIcon name="help" /> {{ formulaHelp ? '收起函数说明' : '函数说明' }}
            </button>
          </div>
          <small>公式审核</small>
        </div>
        <p v-if="formulaHelp" class="function-help">
          支持
          SUM、AVERAGE、MIN、MAX、COUNT、COUNTA、COUNTBLANK、COUNTIF、SUMIF、AVERAGEIF、COUNTIFS、SUMIFS、AVERAGEIFS、VLOOKUP、HLOOKUP、XLOOKUP、INDEX、MATCH、FILTER、UNIQUE、SORT、LET、DATE、DATEVALUE、TIME、TIMEVALUE、HOUR、MINUTE、SECOND、YEAR、MONTH、DAY、EDATE、EOMONTH、IF、IFERROR、HYPERLINK、ROUND、ABS、AND、OR、NOT、LEN、TEXT、CONCAT、UPPER、LOWER、TRIM、CLEAN、EXACT、LEFT、RIGHT、MID、FIND、SEARCH、REPLACE、SUBSTITUTE。<br />示例：=SUMIF(A1:A5,"华东",B1:B5)　=IF(B2&gt;=60,"及格","待改进")　='Sheet
          2'!A1
        </p>
      </template>
      <template v-else-if="tab === 'data'">
        <div class="ribbon-group">
          <div class="group-controls">
            <button class="large-tool" @click="sortSelection(false)">
              <ExcelRibbonIcon name="sort-asc" /> 升序</button
            ><button class="large-tool" @click="sortSelection(true)">
              <ExcelRibbonIcon name="sort-desc" /> 降序</button>
            <button class="large-tool" @click="openCustomSort">
              <ExcelRibbonIcon name="sort" /> 自定义排序</button>
            ><button
              class="large-tool"
              :class="{ pressed: activeSheet.autoFilter }"
              :aria-pressed="!!activeSheet.autoFilter"
              @click="toggleFilter"
            >
              <ExcelRibbonIcon name="filter" /> 筛选</button
            ><button class="large-tool" :disabled="!sheetHasFilters" @click="clearFilters">
              <ExcelRibbonIcon name="clear-filter" /> 清除筛选
            </button>
          </div>
          <small>排序与筛选</small>
        </div>
        <div class="ribbon-group">
          <div class="group-controls stack">
            <label><input v-model="hasHeaders" type="checkbox" />首行为标题</label>
          </div>
          <small>数据区域</small>
        </div>
        <div class="ribbon-group">
          <div class="group-controls">
            <button class="large-tool" @click="removeDuplicates">
              <ExcelRibbonIcon name="remove-duplicates" /> 删除重复行</button
            ><button class="large-tool" @click="openFind">
              <ExcelRibbonIcon name="search" /> 查找与替换
            </button>
            <button class="large-tool" @click="openRuleDialog('validation')">
              <ExcelRibbonIcon name="validation" /> 数据验证
            </button>
          </div>
          <small>数据工具</small>
        </div>
        <div class="ribbon-group">
          <div class="group-controls">
            <button class="large-tool" @click="importRef?.click()">
              <ExcelRibbonIcon name="import" /> 导入文件</button
            ><button class="large-tool" @click="download('csv')">
              <ExcelRibbonIcon name="export" /> 导出 CSV
            </button>
          </div>
          <small>导入与导出</small>
        </div>
      </template>
      <template v-else-if="tab === 'view'">
        <div class="ribbon-group">
          <div class="group-controls stack">
            <label><input v-model="gridLines" type="checkbox" />网格线</label
            ><label><input v-model="showFormulas" type="checkbox" />显示公式</label>
          </div>
          <small>显示</small>
        </div>
        <div class="ribbon-group">
          <div class="group-controls stack">
            <button v-if="frozenRows || frozenCols" @click="freezePanes(0, 0)"><ExcelRibbonIcon name="unfreeze" /> 取消冻结窗格</button>
            <button v-else :disabled="!selectedRow && !selectedCol" @click="freezePanes(selectedRow, selectedCol)"><ExcelRibbonIcon name="freeze" /> 冻结窗格</button>
            <button @click="freezePanes(1, 0)"><ExcelRibbonIcon name="freeze-row" /> 冻结首行</button>
            <button @click="freezePanes(0, 1)"><ExcelRibbonIcon name="freeze-column" /> 冻结首列</button>
          </div>
          <small>窗口</small>
        </div>
        <div class="ribbon-group">
          <div class="group-controls stack">
            <button @click="zoom = 100"><ExcelRibbonIcon name="zoom" /> 100%</button><button @click="askSize('width')"><ExcelRibbonIcon name="column-width" /> 设置列宽</button
            ><button @click="askSize('height')"><ExcelRibbonIcon name="row-height" /> 设置行高</button>
          </div>
          <small>单元格大小</small>
        </div>
        <div class="ribbon-group">
          <div class="group-controls stack">
            <button @click="printSettingsOpen = true"><ExcelRibbonIcon name="page-settings" /> 页面设置</button> <button @click="printSheet"><ExcelRibbonIcon name="print" /> 打印</button>
          </div>
          <small>打印</small>
        </div>
      </template>
    </section>
    <section v-if="tab === 'file'" class="file-panel">
      <div class="file-actions">
        <h2>工作簿</h2>
        <button @click="createNew">新建</button><button @click="openVirtual">{{ office.standalone ? '打开文件' : '从桌面打开' }}</button
        ><button v-if="!office.standalone" @click="importRef?.click()">从本机导入</button><button @click="saveFile()">保存</button
        ><button @click="saveFile(true)">另存为</button><button v-if="!office.standalone" @click="download('xlsx')">下载 .xlsx</button
        ><button @click="download('csv')">下载 .csv</button
        ><button v-if="!office.standalone" @click="download('vtxls')">下载 .vtxls</button><button @click="printSettingsOpen = true">页面设置</button> <button @click="printSheet">打印</button>
      </div>
      <div class="file-details">
        <h1>{{ documentName || '新建工作簿' }}</h1>
        <p>{{ filePath || (office.standalone ? '尚未保存为文件' : '尚未保存到桌面') }}</p>
        <p>{{ wb.sheets.length }} 张工作表 · {{ populatedCells }} 个单元格</p>
        <p v-if="importWarning" class="import-warning">{{ importWarning }}</p>
        <button class="primary" @click="tab = 'home'">返回编辑</button>
      </div>
    </section>
    <template v-else>
      <div v-if="!activeSheet.pivot" class="formula-bar">
        <input
          v-model="nameBox"
          class="name-box"
          aria-label="名称框"
          @keydown.enter.prevent="goToAddress"
          @blur="nameBox = selectionAddress"
        /><span class="formula-divider"></span
        ><button title="取消编辑" aria-label="取消编辑" @pointerdown.prevent @click="cancelEdit"><ExcelRibbonIcon name="cancel" /></button
        ><button title="确认输入" aria-label="确认输入" @pointerdown.prevent @click="commitFormula(); focusGrid()"><ExcelRibbonIcon name="confirm" /></button
        ><span class="fx-symbol" aria-hidden="true"><ExcelRibbonIcon name="formula" /></span
        ><input
          ref="formulaRef"
          v-model="formulaValue"
          class="formula-input"
          aria-label="公式栏"
          @focus="formulaFocused = true"
          @blur="commitFormula"
          @keydown.enter.prevent="
            commitFormula();
            focusGrid();
          "
          @keydown.escape.prevent="
            formulaValue = editableValue(currentCell);
            formulaFocused = false;
            focusGrid();
          "
        />
      </div>
      <div v-if="notice" class="inline-notice" role="status">
        {{ notice }}<button aria-label="关闭提示" @click="notice = ''">×</button>
      </div>
      <ExcelPivotSheet v-if="pivotView" :view="pivotView" :selected="activeSheet.pivot?.selected"
        @edit="openPivot(activeSheet.pivot)" @filter="setPivotSelection" />
      <div v-else
        ref="gridContainer"
        class="grid-container"
        :class="{ 'hide-grid': !gridLines }"
        @scroll.passive="readGridScroll"
        @wheel="onGridWheel"
        @pointerup="selecting = false"
        @pointerleave="selecting = false"
      >
        <div class="grid-plane" :style="boxStyle(0, 0, scrollProjection.x.total, scrollProjection.y.total)">
          <div class="grid-window" :style="{ width: viewport.width + 'px', height: viewport.height + 'px' }">
            <div class="grid-table" :style="{ zoom: zoom + '%', width: logicalWidth + 'px', height: logicalHeight + 'px' }"
              aria-label="电子表格" role="grid" :aria-rowcount="rowCount" :aria-colcount="colCount">
              <div class="corner-header" role="button" aria-label="全选" title="全选" @click="selectAll">◢</div>
              <div v-for="band in columnBands" :key="'column-' + band.frozen" class="grid-pane" role="row"
                :style="boxStyle(band.start, 0, band.length, columnHeaderHeight)">
                <div v-for="c in band.visible" :key="c" class="col-header" role="columnheader" :aria-colindex="c + 1"
                  :style="boxStyle(columnAxis.offset(c) - band.contentOffset, 0, columnAxis.offset(c + 1) - columnAxis.offset(c), columnHeaderHeight)"
                  :class="{ highlight: c >= range.c && c <= range.ec }"
                  @click="selectColumn(c, $event.shiftKey)">
                  {{ colName(c) }}<span class="resize-handle" title="拖动调整列宽"
                    @pointerdown.stop.prevent="startResize($event, c)"></span>
                </div>
              </div>
              <div v-for="band in rowBands" :key="'row-' + band.frozen" class="grid-pane"
                :style="boxStyle(0, band.start, rowHeaderWidth, band.length)">
                <div v-for="r in band.visible" :key="r" class="row-header" role="rowheader" :aria-rowindex="r + 1"
                  :style="boxStyle(0, rowAxis.offset(r) - band.contentOffset, rowHeaderWidth, rowAxis.offset(r + 1) - rowAxis.offset(r))"
                  :class="{ highlight: r >= range.r && r <= range.er }"
                  @click="selectRow(r, $event.shiftKey)">{{ r + 1 }}</div>
              </div>
              <div v-for="pane in gridPanes" :key="pane.key" class="grid-pane"
                :class="{ 'frozen-rows': pane.y.frozen, 'frozen-columns': pane.x.frozen }"
                :style="boxStyle(pane.x.start, pane.y.start, pane.x.length, pane.y.length)">
                <div v-for="group in pane.rows" :key="group.row" class="grid-row" role="row" :aria-rowindex="group.row + 1">
                  <div v-for="{ r, c, left, top, width, height, merge, primary } in group.cells" :key="c"
                    :data-address="primary ? address(r, c) : undefined"
                    :data-grid-anchor="primary ? undefined : address(r, c)"
                    class="cell"
                    :class="[tableCellClass(r, c), {
                      selected: selectedRow === r && selectedCol === c,
                      'in-range': inRange(r, c),
                      'error-cell': isError(r, c),
                      'fill-preview': fillPreview && includesCell(fillPreview, r, c),
                    }]"
                    :style="[cellStyle(r, c), boxStyle(left, top, width, height)]"
                    :aria-rowindex="r + 1"
                    :aria-colindex="c + 1"
                    :aria-rowspan="merge ? merge.er - merge.r + 1 : undefined"
                    :aria-colspan="merge ? merge.ec - merge.c + 1 : undefined"
                    :role="primary ? 'gridcell' : 'presentation'"
                    :aria-selected="inRange(r, c)"
                    @pointerdown.prevent="selectCell(r, c, $event.shiftKey)"
                    @pointerenter="extendSelection(r, c)"
                    @dblclick="startEdit(r, c)"
                >
                  <template v-if="primary">
                    <input
                      v-if="editRow === r && editCol === c"
                      v-model="editValue"
                      class="cell-editor"
                      aria-label="编辑单元格"
                      @pointerdown.stop
                      @blur="commitEdit"
                      @keydown="onEditKey"
                    /><span v-else class="cell-display">
                      <a v-if="!showFormulas && cellLink(r, c)" :href="linkHref(r, c)" target="_blank" rel="noopener noreferrer"
                        :title="cellLink(r, c)?.tooltip || linkAddress(cellLink(r, c)!)"
                        @click="followLink($event, r, c)" @keydown.enter.stop>{{ displayValue(r, c) }}</a>
                      <template v-else>{{ displayValue(r, c) }}</template>
                    </span>
                    <select v-if="r === selectedRow && c === selectedCol && currentOptions.length && editRow < 0"
                      class="validation-dropdown" value="" aria-label="选择单元格值" title="选择单元格值"
                      @pointerdown.stop @dblclick.stop @keydown.stop @change="chooseValidationValue">
                      <option value="" disabled>▾</option>
                      <option v-for="(option, index) in currentOptions" :key="option" :value="index + 1">{{ option }}</option>
                    </select>
                    <button v-if="filterMarker(r, c)" type="button" class="filter-arrow" :class="{ active: filterMarker(r, c) === '▼' }"
                      :aria-label="`筛选 ${colName(c)} 列`" aria-haspopup="dialog" @pointerdown.stop @dblclick.stop
                      @keydown.enter.stop @keydown.space.stop
                      @click.stop="openFilter(r, c, $event.currentTarget as HTMLElement)">{{ filterMarker(r, c) }}</button>
                    <button v-if="r === range.er && c === range.ec && editRow < 0" type="button" class="fill-handle"
                      title="拖动填充序列" aria-label="填充柄" tabindex="-1" @pointerdown.stop.prevent="startFillDrag"
                      @dblclick.stop />
                  </template>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <section v-if="chartViews.length" class="sheet-charts" aria-label="工作表图表">
        <ExcelChart v-for="({ chart, data }, index) in chartViews" :key="index" :chart="chart" :data="data"
          :editable="!xlsxSource?.preserveStructure" @remove="removeChart(index)" />
      </section>
      <div class="sheet-bar">
        <button
          title="上一张工作表"
          aria-label="上一张工作表"
          :disabled="previousSheet === undefined"
          @click="switchSheet(previousSheet)"
        >
          ‹</button
        ><button
          title="下一张工作表"
          aria-label="下一张工作表"
          :disabled="nextSheet === undefined"
          @click="switchSheet(nextSheet)"
        >
          ›
        </button>
        <div class="sheet-tabs" role="tablist" aria-label="工作表">
          <button
            v-for="index in visibleSheets"
            :key="index"
            class="sheet-tab"
            :class="{ active: sheetIdx === index }"
            role="tab"
            :aria-selected="sheetIdx === index"
            @click="switchSheet(index)"
            @dblclick="renameSheet(index)"
          >
            {{ wb.sheets[index].name }}
          </button>
        </div>
        <button class="add-sheet" title="新建工作表" aria-label="新建工作表" @click="addSheet">+</button
        ><button title="重命名当前工作表" @click="renameSheet(sheetIdx)">重命名</button
        ><button title="删除当前工作表" :disabled="visibleSheets.length <= 1" @click="removeSheet">删除</button>
      </div>
      <footer class="status-bar">
        <span>{{ editRow >= 0 ? '输入' : '就绪' }}</span
        ><span class="selection-stats">{{ selectionStats }}</span
        ><span class="zoom-controls"
          ><button aria-label="缩小" @click="zoom = Math.max(10, zoom - 10)">−</button
          ><input
            v-model.number="zoom"
            type="range"
            min="10"
            max="400"
            step="1"
            aria-label="缩放比例"
          /><button aria-label="放大" @click="zoom = Math.min(400, zoom + 10)">+</button
          ><button @click="zoom = 100">{{ zoom }}%</button></span
        >
      </footer>
    </template>
    <input
      ref="importRef"
      type="file"
      :accept="office.standalone ? '.xlsx,.csv,.tsv,.txt' : '.vtxls,.json,.xlsx,.csv,.tsv,.txt'"
      hidden
      @change="importFile"
    />
    <ExcelChartDialog v-if="chartDialog" :range="chartDialog" @insert="insertChart" @cancel="closeChart" />
    <ExcelFilterMenu v-if="filterMenu" :title="filterMenu.title" :anchor="filterMenu.anchor" :choices="filterMenu.choices"
      :selected="filterMenu.selected" :numeric-column="filterMenu.numericColumn" @apply="applyFilter" @close="closeFilter" />
    <ExcelPivotDialog v-if="pivotDialog" :source="pivotDialog.label" :fields="pivotDialog.fields"
      :model="pivotDialog.pivot" @apply="applyPivot" @close="closePivot" />
    <ExcelPrintDialog v-if="printSettingsOpen" :settings="activeSheet.print" :selected-area="selectionAddress"
      @apply="setPrintSettings" @close="closePrintSettings" />
    <ExcelSortDialog v-if="sortDialog" :columns="sortDialog.columns" :initially-selected="sortDialog.selected"
      :has-headers="hasHeaders" @apply="applyCustomSort" @close="closeCustomSort" />
    <ExcelRulesDialog v-if="ruleDialog" :kind="ruleDialog.kind" :area="ruleDialog.area"
      :validation="ruleDialog.validation" :conditional="ruleDialog.conditional" :valid-source="source => !!listRange(source)"
      @validation="saveValidation" @conditional="saveConditionalRule" @remove="removeRule" @close="closeRuleDialog" />
    <div v-if="dialog" class="modal-backdrop" @keydown.esc.stop="closeDialog">
      <form
        class="office-dialog"
        role="dialog"
        aria-modal="true"
        :aria-label="dialog.title"
        @submit.prevent="submitDialog"
      >
        <div class="dialog-heading">
          <h2>{{ dialog.title }}</h2>
          <button type="button" aria-label="关闭" @click="closeDialog">×</button>
        </div>
        <template v-if="dialog.kind === 'confirm'"
          ><p>{{ dialog.message }}</p>
          <div class="dialog-actions">
            <button type="button" @click="resolveConfirm('cancel')">取消</button
            ><button type="button" @click="resolveConfirm('discard')">不保存</button
            ><button type="button" class="primary" @click="resolveConfirm('save')">保存</button>
          </div></template
        ><template v-else
          ><label v-if="dialog.kind === 'unhide'">工作表
            <select ref="unhideList" v-model="unhideSelection" multiple :size="Math.min(8, Math.max(2, hiddenSheets.length))">
              <option v-for="sheet in hiddenSheets" :key="sheet.name" :value="sheet.name">{{ sheet.name }}</option>
            </select>
          </label><label v-else
            >{{ dialog.label
            }}<input
              ref="dialogInputRef"
              v-model="dialog.value"
              :type="dialog.kind === 'width' || dialog.kind === 'height' ? 'number' : 'text'"
              :placeholder="dialog.kind === 'link' ? 'https://… 或 #Sheet1!A1' : undefined"
              required /></label
          ><label v-if="dialog.kind === 'find'">替换为<input v-model="replaceValue" /></label>
          <label v-if="dialog.kind === 'table'" class="table-header-choice">
            <input v-model="createTableHasHeaders" type="checkbox" />选区首行为标题
          </label>
          <template v-if="dialog.kind === 'link'">
            <label>显示文字<input v-model="dialog.text" :disabled="!linkTextEditable" /></label>
            <label>屏幕提示<input v-model="dialog.tooltip" /></label>
          </template>
          <p v-if="dialog.kind === 'numberFormat'">示例　<output aria-label="格式示例">{{ formatPreview ?? '格式无效' }}</output></p>
          <div v-if="dialog.kind === 'open'" class="open-file-list">
            <button
              v-for="item in openFiles"
              :key="item.path"
              type="button"
              @click="dialog.value = item.path"
            >
              {{ item.name }}<small>{{ item.path }}</small>
            </button>
            <p v-if="!openFiles.length">可以输入桌面中的完整文件路径。</p>
          </div>
          <p v-if="dialogError" class="dialog-error" role="alert">{{ dialogError }}</p>
          <div class="dialog-actions">
            <button type="button" @click="closeDialog">取消</button
            ><button v-if="dialog.kind === 'find'" type="button" @click="replaceAll">全部替换</button
            ><button class="primary" type="submit" :disabled="dialog.kind === 'unhide' && !unhideSelection.length">
              {{ dialog.kind === 'find' ? '查找下一个' : dialog.kind === 'open' ? '打开' : '确定' }}
            </button>
          </div></template
        >
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import ExcelFilterMenu from './office/ExcelFilterMenu.vue';
import ExcelChart from './office/ExcelChart.vue';
import ExcelChartDialog from './office/ExcelChartDialog.vue';
import { chartData, type ExcelChart as ChartDefinition } from './office/excelCharts';
import ExcelPivotDialog from './office/ExcelPivotDialog.vue';
import ExcelPivotSheet from './office/ExcelPivotSheet.vue';
import { calculatePivot, pivotFieldNames, type PivotFields, type PivotTable } from './office/excelPivot';
import ExcelPrintDialog from './office/ExcelPrintDialog.vue';
import type { PrintSettings } from './office/excelPrintXml';
import { MAX_COLUMNS, MAX_ROWS, MAX_OPERATION_CELLS } from './office/excelLimits';
import ExcelSortDialog from './office/ExcelSortDialog.vue';
import ExcelRulesDialog from './office/ExcelRulesDialog.vue';
import { compareNumber, includesCell, literalOptions, type CellValidation, type ConditionalRule } from './office/excelRules';
import { canEvaluateFilter, filterArea, filterRows, sheetFilterRows, tableFilter, type ColumnFilter } from './office/excelFilter';
import ExcelRibbonIcon from './office/ExcelRibbonIcon.vue';
import OfficeTitlebar from './office/OfficeTitlebar.vue';
import { saveOfficeDownload, useOfficeFiles } from './office/officeFiles';
import {
  address,
  cellKey,
  cellFromInput,
  externalLink,
  linkAddress,
  type CellLink,
  type Merge,
  numericInput,
  CellData,
  colName,
  formatValue,
  makeEvaluator,
  parseAddress,
  parseDelimited,
  copyCell,
  isFormulaCell,
  isBlankCell,
  Sheet,
  toDelimited,
  validateWorkbook,
  updateSheetReferences,
  Workbook,
} from './office/excelModel';
import { temporalEditValue } from './office/excelDates';
import { adjustFormatDecimals, decimalPlaces, maxDecimals, numberFormatCode, numberFormatColor, readNumberStyle, renderFormatCode, scaleDecimal } from './office/excelNumberFormats';
import { fillSeries } from './office/excelFill';
import {
  columnHeaderHeight, createGridAxis, gridBands, paneRows, projectScroll, revealGridIndex, rowHeaderWidth,
} from './office/excelGrid';
import { copyRange, readCopiedRange } from './office/excelClipboard';
import { adjustFormulaForEdit, resizeSpan } from './office/excelStructure';
import {
  fillTableColumn, nextTableName, parseTableArea, rangesOverlap, refreshTableHeaders, renameTable, renameTableFields,
  replaceTableReferences, resizeTables, tableAt,
  tableDataEnd, tableDataStart, tableFieldReference, tableNameValid, type ExcelTable, type TableField,
} from './office/excelTables';
import { decodeDataText, exportXlsx, getXlsxSource, importXlsx, type XlsxSource } from './office/excelWorkbook';

const appRef = ref<HTMLElement>(),
  gridContainer = ref<HTMLElement>(),
  formulaRef = ref<HTMLInputElement>(),
  importRef = ref<HTMLInputElement>(),
  dialogInputRef = ref<HTMLInputElement>();
const tabs = [
  { id: 'file', label: '文件' },
  { id: 'home', label: '开始' },
  { id: 'insert', label: '插入' },
  { id: 'formulas', label: '公式' },
  { id: 'data', label: '数据' },
  { id: 'view', label: '视图' },
];
const alignments = [
  { id: 'left', label: '左对齐', icon: 'align-left' },
  { id: 'center', label: '居中', icon: 'align-center' },
  { id: 'right', label: '右对齐', icon: 'align-right' },
] as const;
const functionTools = {
  basic: [
    { fn: 'SUM', label: '求和', icon: 'sum' },
    { fn: 'AVERAGE', label: '平均值', icon: 'average' },
    { fn: 'COUNT', label: '计数', icon: 'count' },
  ],
  other: [
    { fn: 'MIN', label: '最小值', icon: 'min' },
    { fn: 'MAX', label: '最大值', icon: 'max' },
    { fn: 'IF', label: '条件判断', icon: 'if' },
  ],
} as const;
const tab = ref('home'),
  wb = reactive<Workbook>({ compatibility: { setVersion: 2 }, sheets: [{ name: 'Sheet1', cells: {} }] }),
  sheetIdx = ref(0);
const visibleSheets = computed(() => wb.sheets.flatMap((sheet, index) => sheet.state ? [] : [index]));
const hiddenSheets = computed(() => wb.sheets.filter(sheet => sheet.state === 'hidden'));
const visibleIndex = computed(() => visibleSheets.value.indexOf(sheetIdx.value));
const previousSheet = computed(() => visibleSheets.value[visibleIndex.value - 1]);
const nextSheet = computed(() => visibleSheets.value[visibleIndex.value + 1]);
const unhideList = ref<HTMLSelectElement>();
const unhideSelection = ref<string[]>([]);
const activeSheet = computed(() => wb.sheets[sheetIdx.value]);
const documentName = ref('新建工作簿'),
  filePath = ref(''),
  savedSnapshot = ref(''),
  notice = ref(''),
  importWarning = ref('');
const office = useOfficeFiles();
let xlsxSource: XlsxSource | undefined;
let xlsxStructureEdited = false;
function allowStructureEdit() {
  if (!xlsxSource?.preserveStructure) return true;
  notice.value = '此文件包含需要保留的 Excel 对象，当前可编辑单元格内容和格式。行列或工作表结构请在 Excel 中调整。';
  return false;
}
const { win } = office;
const anchorRow = ref(0),
  anchorCol = ref(0),
  selectedRow = ref(0),
  selectedCol = ref(0),
  endRow = ref(0),
  endCol = ref(0),
  selecting = ref(false);
const rowCount = MAX_ROWS, colCount = MAX_COLUMNS;
const editRow = ref(-1),
  editCol = ref(-1),
  editValue = ref('');
const currentTable = computed(() => tableAt(activeSheet.value, selectedRow.value, selectedCol.value));
const visibleTabs = computed(() => currentTable.value ? [...tabs, { id: 'table', label: '表格设计' }] : tabs);
watch(currentTable, table => { if (!table && tab.value === 'table') tab.value = 'home'; });
const formulaValue = ref(''),
  formulaFocused = ref(false),
  nameBox = ref('A1'),
  formulaHelp = ref(false),
  hasHeaders = ref(true);
const filterMenu = ref<{ col: number; table?: ExcelTable; title: string; anchor: DOMRect; choices: string[]; numericColumn: boolean; selected?: ColumnFilter }>();
const sheetHasFilters = computed(() => Object.keys(activeSheet.value.autoFilter?.columns || {}).length > 0 ||
  activeSheet.value.tables?.some(table => Object.keys(table.filterColumns || {}).length > 0));
const filterValue = (r: number, c: number) => evaluator.value.formatted(sheetIdx.value, r, c);
const gridLines = computed({
  get: () => activeSheet.value.showGridLines !== false,
  set: (visible: boolean) => { activeSheet.value.showGridLines = visible ? undefined : false; },
});
const showFormulas = computed({
  get: () => !!activeSheet.value.showFormulas,
  set: (visible: boolean) => { activeSheet.value.showFormulas = visible || undefined; },
});
const zoom = computed({
  get: () => activeSheet.value.zoom || 100,
  set: (scale: number) => { activeSheet.value.zoom = scale === 100 ? undefined : scale; },
});
const frozenRows = computed(() => activeSheet.value.frozenRows || 0);
const frozenCols = computed(() => activeSheet.value.frozenCols || 0);
function freezePanes(rows: number, cols: number) {
  activeSheet.value.frozenRows = rows || undefined;
  activeSheet.value.frozenCols = cols || undefined;
}
const undoStack = ref<string[]>([]),
  redoStack = ref<string[]>([]);
// Moving the cursor or switching sheets is saved with the file, but does not dirty its contents.
function contentSnapshot(book: Workbook) {
  return JSON.stringify({ sheets: book.sheets.map(({ selection, ...sheet }) => sheet), date1904: book.date1904, compatibility: book.compatibility });
}
const snapshot = computed(() => contentSnapshot(wb));
const dirty = computed(() => snapshot.value !== savedSnapshot.value);
const evaluator = computed(() => {
  // The evaluator caches cell results, so invalidate it for every workbook edit, including other sheets and undo.
  snapshot.value;
  return makeEvaluator(wb);
});
const range = computed(() => ({
  r: Math.min(anchorRow.value, endRow.value),
  c: Math.min(anchorCol.value, endCol.value),
  er: Math.max(anchorRow.value, endRow.value),
  ec: Math.max(anchorCol.value, endCol.value),
}));
const selectionAddress = computed(
  () =>
    address(anchorRow.value, anchorCol.value) +
    (anchorRow.value !== endRow.value || anchorCol.value !== endCol.value
      ? `:${address(endRow.value, endCol.value)}`
      : '')
);
const currentCell = computed(
  () => activeSheet.value.cells[cellKey(selectedRow.value, selectedCol.value)] || { v: '' }
);
const currentMerge = computed(() =>
  (activeSheet.value.merges || []).find((m) => m.r === selectedRow.value && m.c === selectedCol.value)
);
const ruleDialog = ref<{ kind: 'validation' | 'conditional'; area: Merge; validation?: CellValidation; conditional?: ConditionalRule }>();
const currentValidation = computed(() => validationAt(selectedRow.value, selectedCol.value));
const currentOptions = computed(() => {
  const rule = currentValidation.value;
  return rule?.kind === 'list' && rule.showDropdown !== false ? validationOptions(rule) || [] : [];
});
function validationAt(r: number, c: number) {
  return activeSheet.value.validations?.find(rule => includesCell(rule, r, c));
}
function listRange(source: string) {
  const input = source.replace(/^=/, '');
  const split = input.lastIndexOf('!');
  const sheet = split < 0 ? sheetIdx.value : wb.sheets.findIndex(s =>
    s.name.toLowerCase() === input.slice(0, split).replace(/^'|'$/g, '').replace(/''/g, "'").toLowerCase());
  const [left, right = left, extra] = input.slice(split + 1).split(':');
  const start = parseAddress(left), end = parseAddress(right);
  if (sheet < 0 || extra !== undefined || !start || !end || (start.r !== end.r && start.c !== end.c)) return;
  return { sheet, r: Math.min(start.r, end.r), c: Math.min(start.c, end.c), er: Math.max(start.r, end.r), ec: Math.max(start.c, end.c) };
}
function validationOptions(rule: CellValidation, read = evaluator.value) {
  const literal = literalOptions(rule.source);
  if (literal) return [...new Set(literal.filter(Boolean))];
  const ref = listRange(rule.source);
  if (!ref) return;
  const options = new Set<string>();
  const add = (row: number, col: number) => {
    const value = read.formatted(ref.sheet, row, col);
    if (value && !read.isError(ref.sheet, row, col)) options.add(value);
  };
  const size = ref.er - ref.r + ref.ec - ref.c + 1;
  if (size <= MAX_OPERATION_CELLS) {
    for (let row = ref.r; row <= ref.er; row++) for (let col = ref.c; col <= ref.ec; col++) add(row, col);
  } else {
    const coordinates = new Set(Object.keys(wb.sheets[ref.sheet].cells));
    for (const spill of read.spills(ref.sheet).values()) {
      const r = Math.max(spill.r, ref.r), c = Math.max(spill.c, ref.c);
      const er = Math.min(spill.er, ref.er), ec = Math.min(spill.ec, ref.ec);
      for (let row = r; row <= er; row++) for (let col = c; col <= ec; col++) coordinates.add(cellKey(row, col));
    }
    const present = [...coordinates].map(key => key.split(',').map(Number))
      .filter(([r, c]) => includesCell(ref, r, c)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    for (const [r, c] of present) add(r, c);
  }
  return [...options];
}
function allowedInput(rule: CellValidation, value: string | number | boolean, read: ReturnType<typeof makeEvaluator>, formatted: string) {
  if (value === '') return rule.allowBlank !== false || rule.warningOnly;
  if (rule.warningOnly) return true;
  if (rule.kind === 'list') {
    const options = validationOptions(rule, read);
    return !options || options.some(option => [String(value).toLowerCase(), formatted.toLowerCase()].includes(option.toLowerCase()));
  }
  return typeof value === 'number' && (rule.kind !== 'whole' || Number.isInteger(value)) &&
    compareNumber(value, 'between', Number(rule.source), Number(rule.max));
}
function validateInputs(changes: Record<string, CellData | undefined>) {
  const rules = activeSheet.value.validations;
  if (!rules?.length) return true;
  const affected = Object.keys(changes).flatMap(key => {
    const [r, c] = key.split(',').map(Number), rule = validationAt(r, c);
    return rule ? [{ r, c, rule }] : [];
  });
  if (!affected.length) return true;
  const cells = { ...activeSheet.value.cells };
  for (const [key, cell] of Object.entries(changes)) {
    if (cell) cells[key] = cell;
    else delete cells[key];
  }
  const read = makeEvaluator({ ...wb, sheets: wb.sheets.map((sheet, index) => index === sheetIdx.value ? { ...sheet, cells } : sheet) });
  const failure = affected.find(({ r, c, rule }) => !allowedInput(rule, read(sheetIdx.value, r, c), read, read.formatted(sheetIdx.value, r, c)));
  if (!failure) return true;
  const label = address(failure.r, failure.c);
  notice.value = failure.rule.kind === 'list' ? `${label} 必须填写下拉列表中的值。` :
    `${label} 必须填写 ${failure.rule.source} 到 ${failure.rule.max} 之间的${failure.rule.kind === 'whole' ? '整数' : '数值'}。`;
  return false;
}
function canEditTableHeaders(area: Merge) {
  if (!xlsxSource?.preserveStructure) return true;
  if (!activeSheet.value.tables?.some(table => table.headerRow !== false &&
      table.r >= area.r && table.r <= area.er && table.c <= area.ec && table.ec >= area.c)) return true;
  notice.value = '此文件的表格标题需要在 Excel 中修改。';
  return false;
}
function writeInput(r: number, c: number, value: string, listChoice = false) {
  const key = cellKey(r, c);
  const previous = activeSheet.value.cells[key];
  const cell = cellFromInput(previous, value, wb.date1904);
  if (listChoice && (cell.v !== value || isFormulaCell(cell))) {
    cell.v = value;
    cell.type = 'text';
  }
  if (!canEditTableHeaders({ r, c, er: r, ec: c }) || spillChild(r, c) || !validateInputs({ [key]: cell })) return false;
  history();
  activeSheet.value.cells[key] = cell;
  updateTablesAfterEdit({ r, c, er: r, ec: c }, true);
  return true;
}
function chooseValidationValue(event: Event) {
  const select = event.target as HTMLSelectElement;
  const option = currentOptions.value[Number(select.value) - 1];
  if (option !== undefined) writeInput(selectedRow.value, selectedCol.value, option, true);
  select.value = '';
  syncFormula();
  focusGrid();
}
function openRuleDialog(kind: 'validation' | 'conditional') {
  commitEdit();
  const { r, c, er, ec } = range.value;
  const sameArea = (rule: Merge) => r === rule.r && c === rule.c && er === rule.er && ec === rule.ec;
  const validation = kind === 'validation' ? (r === er && c === ec ? validationAt(r, c) :
    activeSheet.value.validations?.find(sameArea)) : undefined;
  const conditional = kind === 'conditional' ? activeSheet.value.conditionalRules?.find(rule =>
    r === er && c === ec ? includesCell(rule, r, c) : sameArea(rule)) : undefined;
  const existing = validation || conditional;
  ruleDialog.value = { kind, area: existing ? { r: existing.r, c: existing.c, er: existing.er, ec: existing.ec } : { r, c, er, ec },
    validation, conditional };
}
function closeRuleDialog() {
  ruleDialog.value = undefined;
  focusGrid();
}
function removeRule() {
  const dialog = ruleDialog.value;
  if (dialog) mutate(() => {
    if (dialog.validation) activeSheet.value.validations = activeSheet.value.validations?.filter(rule => rule !== dialog.validation);
    if (dialog.conditional) activeSheet.value.conditionalRules = activeSheet.value.conditionalRules?.filter(rule => rule !== dialog.conditional);
  });
  closeRuleDialog();
}
function saveValidation(rule: CellValidation) {
  mutate(() => {
    const prior = activeSheet.value.validations || [];
    activeSheet.value.validations = [rule, ...prior.flatMap(existing => cutValidationOverlap(existing, rule))];
  });
  closeRuleDialog();
}
function cutValidationOverlap(old: CellValidation, next: Merge): CellValidation[] {
  const top = Math.max(old.r, next.r), left = Math.max(old.c, next.c);
  const bottom = Math.min(old.er, next.er), right = Math.min(old.ec, next.ec);
  if (top > bottom || left > right) return [old];
  return [
    { ...old, er: top - 1 }, { ...old, r: bottom + 1 },
    { ...old, r: top, er: bottom, ec: left - 1 }, { ...old, r: top, er: bottom, c: right + 1 },
  ].filter(rule => rule.r <= rule.er && rule.c <= rule.ec);
}
function saveConditionalRule(rule: ConditionalRule) {
  mutate(() => {
    const prior = activeSheet.value.conditionalRules || [];
    activeSheet.value.conditionalRules = [rule, ...prior.filter(item => item !== ruleDialog.value?.conditional)];
  });
  closeRuleDialog();
}
const hiddenRows = computed(() => {
  const hidden = sheetFilterRows(activeSheet.value, evaluator.value, sheetIdx.value);
  for (const row of activeSheet.value.hiddenRows || []) hidden.add(row);
  return hidden;
});
const viewport = ref({ width: 0, height: 0 }), gridScroll = ref({ x: 0, y: 0 });
const scale = computed(() => zoom.value / 100);
const logicalWidth = computed(() => viewport.value.width / scale.value);
const logicalHeight = computed(() => viewport.value.height / scale.value);
const rowAxis = computed(() => createGridAxis(rowCount, 27, activeSheet.value.heights, hiddenRows.value));
const columnAxis = computed(() => createGridAxis(colCount, 100, activeSheet.value.widths));
const scrollProjection = computed(() => ({
  x: projectScroll(columnAxis.value, viewport.value.width, rowHeaderWidth, scale.value),
  y: projectScroll(rowAxis.value, viewport.value.height, columnHeaderHeight, scale.value),
}));
const columnBands = computed(() => gridBands(columnAxis.value, frozenCols.value,
  scrollProjection.value.x.logical(gridScroll.value.x), logicalWidth.value, rowHeaderWidth));
const rowBands = computed(() => gridBands(rowAxis.value, frozenRows.value,
  scrollProjection.value.y.logical(gridScroll.value.y), logicalHeight.value, columnHeaderHeight));
const gridPanes = computed(() => {
  const shownMerges = new Set<Merge>();
  return rowBands.value.flatMap(y => columnBands.value.map(x => ({
    key: String(y.frozen) + '/' + x.frozen, y, x,
    rows: paneRows(rowAxis.value, columnAxis.value, y, x, activeSheet.value.merges || []).map(({ row, cells }) => ({
      row, cells: cells.map(cell => {
        const primary = !cell.merge || !shownMerges.has(cell.merge);
        if (cell.merge) shownMerges.add(cell.merge);
        return { ...cell, primary };
      }),
    })),
  })));
});
const boxStyle = (left: number, top: number, width: number, height: number) => ({
  left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px',
});
function readGridScroll() {
  const grid = gridContainer.value;
  if (grid) gridScroll.value = { x: grid.scrollLeft, y: grid.scrollTop };
}
watch(gridContainer, (grid, _, onCleanup) => {
  if (!grid) return;
  const measure = () => {
    viewport.value = { width: grid.clientWidth, height: grid.clientHeight };
    readGridScroll();
  };
  const observer = new ResizeObserver(measure);
  observer.observe(grid);
  measure();
  nextTick(() => revealCell(selectedRow.value, selectedCol.value));
  onCleanup(() => observer.disconnect());
}, { flush: 'post' });
function onGridWheel(event: WheelEvent) {
  const grid = gridContainer.value, { x, y } = scrollProjection.value;
  if (!grid || (!x.compressed && !y.compressed) || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  const horizontal = event.shiftKey && !event.deltaX;
  const deltaX = horizontal ? event.deltaY : event.deltaX, deltaY = horizontal ? 0 : event.deltaY;
  const factorX = event.deltaMode === 2 ? logicalWidth.value : event.deltaMode === 1 ? 40 : 1 / scale.value;
  const factorY = event.deltaMode === 2 ? logicalHeight.value : event.deltaMode === 1 ? 27 : 1 / scale.value;
  // The thumb tracks the whole sheet. Wheel and trackpad input still scroll by actual screen distance.
  grid.scrollLeft = x.physical(x.logical(grid.scrollLeft) + deltaX * factorX);
  grid.scrollTop = y.physical(y.logical(grid.scrollTop) + deltaY * factorY);
  readGridScroll();
}
function revealCell(row: number, col: number) {
  const grid = gridContainer.value;
  if (!grid || !viewport.value.width || !viewport.value.height) return;
  const { x, y } = scrollProjection.value;
  grid.scrollLeft = x.physical(revealGridIndex(columnAxis.value, col, frozenCols.value,
    x.logical(grid.scrollLeft), logicalWidth.value, rowHeaderWidth));
  grid.scrollTop = y.physical(revealGridIndex(rowAxis.value, row, frozenRows.value,
    y.logical(grid.scrollTop), logicalHeight.value, columnHeaderHeight));
  readGridScroll();
}
watch([selectedRow, selectedCol], ([row, col]) => revealCell(row, col), { flush: 'post' });
const populatedCells = computed(() =>
  wb.sheets.reduce((sum, sheet) => sum + Object.keys(sheet.cells).length, 0)
);
const selectionStats = computed(() => {
  const values: (string | number | boolean)[] = [];
  for (const [key, cell] of Object.entries(activeSheet.value.cells)) {
    const [r, c] = key.split(',').map(Number);
    if (inRange(r, c) && !isBlankCell(cell)) values.push(evaluator.value(sheetIdx.value, r, c));
  }
  const nums = values.filter((v) => typeof v === 'number') as number[];
  return values.length > 1
    ? `计数: ${values.length}${nums.length ? `　平均值: ${formatValue(nums.reduce((a, b) => a + b, 0) / nums.length)}　求和: ${formatValue(nums.reduce((a, b) => a + b, 0))}` : ''}`
    : '';
});
const eventValue = (event: Event) => (event.target as HTMLInputElement).value;
const focusGrid = () => nextTick(() => appRef.value?.focus());
const inRange = (r: number, c: number) =>
  r >= range.value.r && r <= range.value.er && c >= range.value.c && c <= range.value.ec;
const columnWidth = (c: number) => activeSheet.value.widths?.[c] || 100;
const mergeAt = (r: number, c: number) =>
  (activeSheet.value.merges || []).find((m) => m.r === r && m.c === c);
const hiddenMerged = (r: number, c: number) =>
  (activeSheet.value.merges || []).some(
    (m) => r >= m.r && r <= m.er && c >= m.c && c <= m.ec && (r !== m.r || c !== m.c)
  );
const isError = (r: number, c: number) => evaluator.value.isError(sheetIdx.value, r, c);
function displayValue(r: number, c: number) {
  const cell = activeSheet.value.cells[cellKey(r, c)];
  return showFormulas.value ? cell?.v || '' : evaluator.value.formatted(sheetIdx.value, r, c);
}
function cellStyle(r: number, c: number): Record<string, string> {
  const cell = activeSheet.value.cells[cellKey(r, c)] || { v: '' };
  const value = evaluator.value(sheetIdx.value, r, c);
  const type = typeof value;
  const conditional = type === 'number' ? activeSheet.value.conditionalRules?.find(rule =>
    includesCell(rule, r, c) && compareNumber(value as number, rule.comparison, rule.value, rule.max)) : undefined;
  return {
    fontFamily: cell.ff || 'Calibri, 等线, sans-serif',
    fontSize: `${cell.fs || 11}pt`,
    fontWeight: cell.b ? '700' : '400',
    fontStyle: cell.i ? 'italic' : 'normal',
    textDecoration: cell.u ? 'underline' : 'none',
    textAlign: cell.a || (type === 'number' ? 'right' : type === 'boolean' ? 'center' : 'left'),
    backgroundColor: conditional?.fill || cell.bg || '',
    color: (!isError(r, c) && numberFormatColor(cell, value)) || cell.fc || '',
    whiteSpace: cell.wrap ? 'pre-wrap' : 'nowrap',
    boxShadow: cell.border ? 'inset 0 0 0 .5px #808080' : '',
    lineHeight: cell.wrap ? '1.4' : '',
  };
}
function editableValue(cell?: CellData) {
  if (cell?.fmt === 'percent' && !cell.type && numericInput.test(cell.v))
    return String(scaleDecimal(cell.v, 2)) + '%';
  if (cell && !cell.type && numericInput.test(cell.v) &&
      (cell.fmt === 'date' || cell.fmt === 'time' || cell.fmt === 'datetime' || cell.fmt === 'duration'))
    return temporalEditValue(Number(cell.v), cell.fmt, wb.date1904);
  return cell?.v ?? '';
}
function syncFormula() {
  if (!formulaFocused.value) formulaValue.value = editableValue(currentCell.value);
  nameBox.value = selectionAddress.value;
}
watch([selectionAddress, () => editableValue(currentCell.value)], syncFormula, { immediate: true });
function historySnapshot() {
  return JSON.stringify({ book: workbookForSave(), xlsxStructureEdited });
}
function history() {
  undoStack.value.push(historySnapshot());
  if (undoStack.value.length > 40) undoStack.value.shift();
  redoStack.value = [];
}
function mutate(fn: () => void) {
  commitEdit();
  history();
  fn();
  syncFormula();
}
function undo() {
  commitEdit();
  const data = undoStack.value.pop();
  if (!data) return;
  redoStack.value.push(historySnapshot());
  restore(data);
}
function redo() {
  const data = redoStack.value.pop();
  if (!data) return;
  undoStack.value.push(historySnapshot());
  restore(data);
}
function restore(data: string) {
  const state: { book: Workbook; xlsxStructureEdited: boolean } = JSON.parse(data);
  const { book } = state;
  xlsxStructureEdited = state.xlsxStructureEdited;
  wb.sheets = book.sheets;
  wb.compatibility = book.compatibility;
  wb.date1904 = book.date1904;
  formulaFocused.value = false;
  activateSheet(book.activeTab ?? 0);
}
function setRange(r: number, c: number, er = r, ec = c, activeR = r, activeC = c) {
  anchorRow.value = r;
  anchorCol.value = c;
  endRow.value = er;
  endCol.value = ec;
  selectedRow.value = activeR;
  selectedCol.value = activeC;
}
function currentSelection() {
  const { r, c, er, ec } = range.value;
  const sqref = address(r, c) + (r === er && c === ec ? '' : ':' + address(er, ec));
  return { activeCell: address(selectedRow.value, selectedCol.value), sqref };
}
function workbookForSave(): Workbook {
  return {
    ...wb,
    activeTab: sheetIdx.value,
    sheets: wb.sheets.map((sheet, index) =>
      index === sheetIdx.value ? { ...sheet, selection: currentSelection() } : sheet
    ),
  };
}
function operationFits(area: Merge, action: string) {
  const cells = (area.er - area.r + 1) * (area.ec - area.c + 1);
  if (cells <= MAX_OPERATION_CELLS) return true;
  notice.value = `${action}一次最多处理 ${MAX_OPERATION_CELLS.toLocaleString('zh-CN')} 个单元格，请缩小区域。`;
  return false;
}
function eachSelected(fn: (r: number, c: number) => void) {
  const { r, c, er, ec } = range.value;
  for (let row = r; row <= er; row++) for (let col = c; col <= ec; col++) fn(row, col);
}
function format(data: Partial<CellData>) {
  if (activeSheet.value.pivot || !operationFits(range.value, '设置格式')) return;
  mutate(() =>
    eachSelected((r, c) => {
      const key = cellKey(r, c);
      const cell = { ...(activeSheet.value.cells[key] || { v: '' }), ...data };
      if (data.fmt) {
        cell.decimals = data.decimals;
        cell.grouping = data.grouping;
        cell.xlsxFormat = data.xlsxFormat;
      }
      activeSheet.value.cells[key] = cell;
    })
  );
  focusGrid();
}
function changeDecimals(delta: number) {
  if (activeSheet.value.pivot || !operationFits(range.value, '调整小数位')) return;
  mutate(() => eachSelected((r, c) => {
    const key = cellKey(r, c);
    const cell = activeSheet.value.cells[key] ?? { v: '' };
    if (cell.fmt && !['general', 'number', 'percent', 'currency'].includes(cell.fmt)) return;
    if (cell.xlsxFormat !== undefined) {
      const code = numberFormatCode(cell);
      const next = adjustFormatDecimals(code, delta);
      if (next !== code) {
        const style = readNumberStyle(0, next);
        activeSheet.value.cells[key] = { ...cell, ...style, xlsxFormat: style.xlsxFormat, decimals: style.decimals, grouping: style.grouping };
      }
      return;
    }
    if (!cell.fmt || cell.fmt === 'general') {
      const value = evaluator.value(sheetIdx.value, r, c);
      cell.decimals = typeof value === 'number' ? decimalPlaces(String(value)) : 0;
      cell.fmt = 'number';
      cell.grouping = false;
    }
    delete cell.xlsxFormat;
    cell.decimals = Math.max(0, Math.min(maxDecimals, (cell.decimals ?? 2) + delta));
    activeSheet.value.cells[key] = cell;
  }));
  focusGrid();
}
function clearValues() {
  if (activeSheet.value.pivot) return;
  if (!canEditTableHeaders(range.value)) return;
  const hidden = hiddenRows.value, sheet = activeSheet.value;
  const selected = { ...range.value };
  const cells = Object.entries(sheet.cells).filter(([key, cell]) => {
    if (!cell.v && !cell.type && !cell.link) return false;
    const [r, c] = key.split(',').map(Number);
    return !hidden.has(r) && includesCell(selected, r, c);
  });
  if (cells.length) mutate(() => {
    for (const [, cell] of cells) {
      cell.v = '';
      delete cell.type;
      delete cell.link;
    }
    updateTablesAfterEdit(selected);
  });
  focusGrid();
}
function selectCell(r: number, c: number, extend = false) {
  commitEdit();
  const merge = (activeSheet.value.merges || []).find((m) => r >= m.r && r <= m.er && c >= m.c && c <= m.ec);
  if (merge) {
    r = merge.r;
    c = merge.c;
  }
  setRange(extend ? selectedRow.value : r, extend ? selectedCol.value : c, r, c);
  selecting.value = true;
  focusGrid();
}
function extendSelection(r: number, c: number) {
  if (selecting.value) {
    endRow.value = r;
    endCol.value = c;
  }
}
function selectRow(r: number, extend = false) {
  commitEdit();
  const start = extend ? selectedRow.value : r;
  setRange(start, 0, r, colCount - 1);
  focusGrid();
}
function selectColumn(c: number, extend = false) {
  commitEdit();
  const start = extend ? selectedCol.value : c;
  setRange(0, start, rowCount - 1, c, Math.min(rowCount - 1, rowAxis.value.atRank(0)), start);
  focusGrid();
}
function selectAll() {
  setRange(0, 0, rowCount - 1, colCount - 1, selectedRow.value, selectedCol.value);
  focusGrid();
}
function mergedAt(row: number, col: number) {
  return activeSheet.value.merges?.find(merge => row >= merge.r && row <= merge.er && col >= merge.c && col <= merge.ec);
}
function move(dr: number, dc: number, extend = false) {
  const currentRow = extend ? endRow.value : selectedRow.value, currentCol = extend ? endCol.value : selectedCol.value;
  const merge = mergedAt(currentRow, currentCol);
  let row = currentRow, col = currentCol;
  if (dr) row = rowAxis.value.next(dr > 0 ? merge?.er ?? row : merge?.r ?? row, dr);
  if (dc) col = (dc > 0 ? merge?.ec ?? col : merge?.c ?? col) + dc;
  if (row < 0 || row >= rowCount || col < 0 || col >= colCount) return;
  moveTo(row, col, extend);
}
function moveTo(row: number, col: number, extend: boolean) {
  if (hiddenRows.value.has(row)) {
    const next = rowAxis.value.next(row, 1);
    row = next < rowCount ? next : Math.max(0, rowAxis.value.next(row, -1));
  }
  const merge = mergedAt(row, col);
  const r = extend ? row : merge?.r ?? row, c = extend ? col : merge?.c ?? col;
  setRange(extend ? selectedRow.value : r, extend ? selectedCol.value : c, r, c);
  if (r !== row || c !== col) nextTick(() => revealCell(row, col));
  else revealCell(row, col);
}
function moveToDataEdge(dr: number, dc: number, extend: boolean) {
  const row = extend ? endRow.value : selectedRow.value, col = extend ? endCol.value : selectedCol.value;
  const axis = dr ? rowAxis.value : columnAxis.value;
  const origin = axis.rank(dr ? row : col), direction = dr || dc, next = origin + direction;
  if (next < 0 || next >= axis.visibleCount) return;
  const occupied = new Set<number>();
  for (const [key, cell] of Object.entries(activeSheet.value.cells)) {
    if (isBlankCell(cell)) continue;
    const [r, c] = key.split(',').map(Number);
    if ((dr ? c !== col : r !== row) || hiddenRows.value.has(r)) continue;
    occupied.add(axis.rank(dr ? r : c));
  }
  let target = next;
  if (occupied.has(origin) && occupied.has(next)) {
    while (occupied.has(target + direction)) target += direction;
  } else {
    target = direction > 0 ? axis.visibleCount - 1 : 0;
    for (const position of occupied) {
      if (direction > 0 && position > origin) target = Math.min(target, position);
      if (direction < 0 && position < origin) target = Math.max(target, position);
    }
  }
  const coordinate = axis.atRank(target);
  moveTo(dr ? coordinate : row, dc ? coordinate : col, extend);
}
function goToAddress() {
  const refs = nameBox.value.split(':').map(parseAddress);
  if (!refs[0] || (refs.length > 1 && !refs[1]) || refs.length > 2) {
    notice.value = '请输入有效地址，例如 A1 或 A1:C10';
    syncFormula();
    return;
  }
  const { r, c } = refs[0];
  const merge = refs.length === 1 ? mergedAt(r, c) : undefined;
  setRange(merge?.r ?? r, merge?.c ?? c, refs[1]?.r, refs[1]?.c);
  focusGrid();
  nextTick(() => revealCell(r, c));
}
function spillChild(r: number, c: number) {
  const owner = evaluator.value.spillOwner(sheetIdx.value, r, c);
  if (!owner || (owner.r === r && owner.c === c)) return false;
  notice.value = `请编辑 ${address(owner.r, owner.c)} 中的数组公式。`;
  return true;
}
function startEdit(r: number, c: number, initial?: string) {
  if (!canEditTableHeaders({ r, c, er: r, ec: c }) || spillChild(r, c)) return;
  if (r !== selectedRow.value || c !== selectedCol.value) selectCell(r, c);
  selecting.value = false;
  editRow.value = r;
  editCol.value = c;
  editValue.value = initial ?? editableValue(activeSheet.value.cells[cellKey(r, c)]);
  revealCell(r, c);
  nextTick(() => {
    const input = gridContainer.value?.querySelector('.cell-editor') as HTMLInputElement;
    input?.focus();
    input?.setSelectionRange(input.value.length, input.value.length);
  });
}
function commitEdit() {
  if (editRow.value < 0) return;
  const key = cellKey(editRow.value, editCol.value);
  if (editableValue(activeSheet.value.cells[key]) !== editValue.value)
    writeInput(editRow.value, editCol.value, editValue.value);
  editRow.value = editCol.value = -1;
  syncFormula();
}
function cancelEdit() {
  editRow.value = editCol.value = -1;
  formulaFocused.value = false;
  syncFormula();
  focusGrid();
}
function commitFormula() {
  if (formulaFocused.value && formulaValue.value !== editableValue(currentCell.value))
    writeInput(selectedRow.value, selectedCol.value, formulaValue.value);
  formulaFocused.value = false;
  syncFormula();
}
function advanceCell(byColumn: boolean, backwards: boolean) {
  const { r, c, er, ec } = range.value;
  const direction = backwards ? -1 : 1;
  if (r === er && c === ec) {
    move(byColumn ? 0 : direction, byColumn ? direction : 0);
    return;
  }
  const axis = rowAxis.value, first = axis.rank(r), height = axis.rank(er + 1) - first;
  const width = ec - c + 1, total = width * height;
  if (!total) return;
  const row = axis.rank(selectedRow.value) - first, col = selectedCol.value - c;
  const current = byColumn ? row * width + col : col * height + row;
  for (let step = 1; step <= total; step++) {
    const index = (current + direction * step + total) % total;
    const nextR = axis.atRank(first + (byColumn ? Math.floor(index / width) : index % height));
    const nextC = c + (byColumn ? index % width : Math.floor(index / height));
    const merge = mergedAt(nextR, nextC);
    if (merge && (merge.r !== nextR || merge.c !== nextC)) {
      if (byColumn) {
        const coversColumns = merge.c <= c && merge.ec >= ec;
        const skippedRows = coversColumns ? (direction > 0
          ? axis.rank(Math.min(er, merge.er) + 1) - axis.rank(nextR + 1)
          : axis.rank(nextR) - axis.rank(Math.max(r, merge.r))) : 0;
        step += skippedRows * width + (direction > 0 ? Math.min(ec, merge.ec) - nextC : nextC - Math.max(c, merge.c));
      } else {
        const coversRows = merge.r <= r && merge.er >= er;
        const skippedCols = coversRows ? (direction > 0 ? Math.min(ec, merge.ec) - nextC : nextC - Math.max(c, merge.c)) : 0;
        step += skippedCols * height + (direction > 0
          ? axis.rank(Math.min(er, merge.er) + 1) - axis.rank(nextR + 1)
          : axis.rank(nextR) - axis.rank(Math.max(r, merge.r)));
      }
      continue;
    }
    selectedRow.value = nextR;
    selectedCol.value = nextC;
    revealCell(nextR, nextC);
    break;
  }
}
function onEditKey(e: KeyboardEvent) {
  if (e.key === 'Enter' || e.key === 'Tab') {
    e.preventDefault();
    e.stopPropagation();
    commitEdit();
    advanceCell(e.key === 'Tab', e.shiftKey);
    focusGrid();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    cancelEdit();
  }
}
function isTextTarget(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)
  );
}
function canCutSelection() {
  if (!allowStructureEdit()) return false;
  if ([...evaluator.value.spills(sheetIdx.value).values()].some(spill => rangesOverlap(spill, range.value))) {
    notice.value = '剪切区域含有数组公式。';
    return false;
  }
  return true;
}
function selectionClipboard(cut: boolean) {
  commitEdit();
  return copyRange(activeSheet.value, sheetIdx.value, range.value, evaluator.value, cut, hiddenRows.value);
}
function writeCopyEvent(e: ClipboardEvent, cut = false) {
  if (isTextTarget(e.target) || !e.clipboardData) return;
  if (!operationFits(range.value, cut ? '剪切' : '复制') || (cut && !canCutSelection())) { e.preventDefault(); return; }
  const { text, html } = selectionClipboard(cut);
  e.clipboardData.setData('text/plain', text);
  e.clipboardData.setData('text/html', html);
  e.preventDefault();
  if (cut) clearValues();
}
function onPaste(e: ClipboardEvent) {
  if (isTextTarget(e.target) || !e.clipboardData) return;
  e.preventDefault();
  pasteCells(e.clipboardData.getData('text/plain'), e.clipboardData.getData('text/html'));
}
async function copySelection(cut = false) {
  if (!operationFits(range.value, cut ? '剪切' : '复制') || (cut && !canCutSelection())) return;
  try {
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
      appRef.value?.focus();
      if (!document.execCommand(cut ? 'cut' : 'copy')) throw new Error();
    } else {
      const { text, html } = selectionClipboard(cut);
      const source = activeSheet.value, selected = selectionAddress.value, before = snapshot.value;
      await navigator.clipboard.write([new ClipboardItem({
        'text/plain': new Blob([text], { type: 'text/plain' }),
        'text/html': new Blob([html], { type: 'text/html' }),
      })]);
      if (cut && (source !== activeSheet.value || selected !== selectionAddress.value || before !== snapshot.value)) {
        notice.value = '选区已变化，已复制原选区';
        return;
      }
      if (cut) clearValues();
    }
    notice.value = cut ? '已剪切选区' : '已复制选区';
  } catch {
    notice.value = '请在网格中使用 Ctrl+C / Ctrl+X 复制或剪切';
  }
  focusGrid();
}
async function pasteClipboard(valuesOnly = false) {
  try {
    if (navigator.clipboard?.read) {
      const items = await navigator.clipboard.read();
      const item = items.find(i => i.types.includes('text/html') || i.types.includes('text/plain'));
      if (!item) return;
      const get = async (type: string) => item.types.includes(type) ? (await item.getType(type)).text() : '';
      const [text, html] = await Promise.all([get('text/plain'), get('text/html')]);
      pasteCells(text, html, valuesOnly);
    } else pasteCells(await navigator.clipboard.readText(), '', valuesOnly);
  } catch {
    notice.value = '请在网格中使用 Ctrl+V 粘贴';
  }
  focusGrid();
}
const fillPreview = ref<Merge>();
let fillCleanup: (() => void) | undefined;
function startFillDrag(event: PointerEvent) {
  if (event.button !== 0) return;
  commitEdit();
  const original = { ...range.value }, sheet = activeSheet.value;
  let vertical = true;
  const moveHandle = (pointer: PointerEvent) => {
    const target = document.elementFromPoint(pointer.clientX, pointer.clientY)?.closest<HTMLElement>('[data-address], [data-grid-anchor]');
    const coord = target && gridContainer.value?.contains(target) && parseAddress(target.dataset.address || target.dataset.gridAnchor || '');
    if (!coord) return;
    const rowDistance = Math.max(original.r - coord.r, coord.r - original.er, 0);
    const colDistance = Math.max(original.c - coord.c, coord.c - original.ec, 0);
    if (!rowDistance && !colDistance) {
      fillPreview.value = undefined;
      return;
    }
    vertical = rowDistance >= colDistance;
    fillPreview.value = vertical
      ? { ...original, r: Math.min(original.r, coord.r), er: Math.max(original.er, coord.r) }
      : { ...original, c: Math.min(original.c, coord.c), ec: Math.max(original.ec, coord.c) };
  };
  const cleanup = () => {
    window.removeEventListener('pointermove', moveHandle);
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', cleanup);
    fillPreview.value = undefined;
    fillCleanup = undefined;
  };
  const finish = () => {
    const area = fillPreview.value;
    cleanup();
    if (!area || sheet !== activeSheet.value || !operationFits(area, '拖动填充') || !canEditTableHeaders(area)) return;
    if (sheet.merges?.some(merge => merge.r <= area.er && merge.er >= area.r && merge.c <= area.ec && merge.ec >= area.c)) {
      notice.value = '填充区域含有合并单元格。';
      return;
    }
    const changes: Record<string, CellData | undefined> = {};
    const length = vertical ? original.er - original.r + 1 : original.ec - original.c + 1;
    const renderer = new Map<number, ReturnType<typeof fillSeries>>();
    for (let row = area.r; row <= area.er; row++) {
      if (hiddenRows.value.has(row)) continue;
      for (let col = area.c; col <= area.ec; col++) {
        if (includesCell(original, row, col)) continue;
        if (spillChild(row, col)) return;
        const line = vertical ? col : row;
        let series = renderer.get(line);
        if (!series) {
          const source = (offset: number) => sheet.cells[cellKey(vertical ? original.r + offset : line, vertical ? line : original.c + offset)];
          series = fillSeries(source, length, vertical);
          renderer.set(line, series);
        }
        changes[cellKey(row, col)] = series(vertical ? row - original.r : col - original.c);
      }
    }
    if (!validateInputs(changes)) return;
    mutate(() => {
      for (const [key, cell] of Object.entries(changes)) {
        if (cell) sheet.cells[key] = cell;
        else delete sheet.cells[key];
      }
      updateTablesAfterEdit(area);
    });
    setRange(area.r, area.c, area.er, area.ec);
    focusGrid();
  };
  fillCleanup = cleanup;
  window.addEventListener('pointermove', moveHandle);
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', cleanup);
}
function fillSelection(direction: 'down' | 'right') {
  if (activeSheet.value.pivot || !operationFits(range.value, '填充') || !canEditTableHeaders(range.value)) return;
  const { r, c, er, ec } = range.value;
  const down = direction === 'down';
  // A one-row or one-column selection takes its source from just outside the selection.
  const sourceRow = down && r === er ? r - 1 : r;
  const sourceCol = !down && c === ec ? c - 1 : c;
  if (sourceRow < 0 || sourceCol < 0) {
    notice.value = down ? '上方没有可填充的单元格' : '左侧没有可填充的单元格';
    return;
  }
  const sheet = activeSheet.value;
  if (sheet.merges?.some((m) => m.r <= er && m.er >= sourceRow && m.c <= ec && m.ec >= sourceCol)) {
    notice.value = '请先取消填充区域中的合并单元格';
    return;
  }
  mutate(() =>
    eachSelected((row, col) => {
      const fromRow = down ? sourceRow : row;
      const fromCol = down ? col : sourceCol;
      if (row === fromRow && col === fromCol) return;
      const source = sheet.cells[cellKey(fromRow, fromCol)];
      const key = cellKey(row, col);
      if (source) sheet.cells[key] = copyCell(source, row - fromRow, col - fromCol);
      else delete sheet.cells[key];
    })
  );
  focusGrid();
}
function pasteCells(text: string, html: string, valuesOnly = false) {
  if (activeSheet.value.pivot) return;
  const clip = readCopiedRange(html);
  if (!clip && !text) return;
  commitEdit();
  const rows = clip ? [] : parseDelimited(text, '\t');
  const height = clip?.height ?? rows.length;
  const width = clip?.width ?? rows.reduce((max, row) => Math.max(max, row.length), 0);
  const { r, c, er, ec } = range.value;
  const single = r === er && c === ec;
  const destHeight = single ? height : er - r + 1, destWidth = single ? width : ec - c + 1;
  if (destHeight % height || destWidth % width || (clip?.cut && (destHeight !== height || destWidth !== width))) {
    notice.value = '请选择一个起始单元格，或与复制区域大小匹配的选区';
    return;
  }
  if (r + destHeight > MAX_ROWS || c + destWidth > MAX_COLUMNS) {
    notice.value = '粘贴内容超出工作表范围（最后一个单元格为 XFD1048576）。';
    return;
  }
  const newArea = { r, c, er: r + destHeight - 1, ec: c + destWidth - 1 };
  if (!operationFits(newArea, '粘贴')) return;
  const cells = activeSheet.value.cells, changes: Record<string, CellData | undefined> = {};
  for (let dy = 0; dy < destHeight; dy++) {
    for (let dx = 0; dx < destWidth; dx++) {
      const y = dy % height, x = dx % width;
      const key = cellKey(r + dy, c + dx);
      const previous = cells[key];
      if (clip) {
        const entry = clip.cells[cellKey(y, x)];
        if (valuesOnly) {
          const value = entry?.result ?? entry?.source;
          if (previous || value) changes[key] = { ...previous, v: value?.v ?? '', type: value?.type };
        } else if (entry) {
          changes[key] = clip.cut ? { ...entry.source } : copyCell(entry.source, r + dy - (clip.sourceRows?.[y] ?? clip.r + y), c + dx - clip.c - x);
        } else changes[key] = undefined;
      } else {
        const value = rows[y][x] ?? '';
        changes[key] = valuesOnly && value.startsWith('=') ? { ...previous, v: value, type: 'text' }
          : cellFromInput(previous, value, wb.date1904);
      }
    }
  }
  if (!canEditTableHeaders(newArea) || Object.keys(changes).some(key => {
    const [row, col] = key.split(',').map(Number);
    return spillChild(row, col);
  }) || !validateInputs(changes)) return;
  mutate(() => {
    for (const [key, cell] of Object.entries(changes)) {
      if (cell) cells[key] = cell;
      else delete cells[key];
    }
    updateTablesAfterEdit(newArea);
  });
  setRange(r, c, r + destHeight - 1, c + destWidth - 1);
  focusGrid();
}
async function mergeSelection() {
  if (activeSheet.value.pivot) return;
  const { r, c, er, ec } = range.value;
  if (activeSheet.value.tables?.some(table => rangesOverlap(table, range.value))) {
    notice.value = '表格区域内不能合并单元格。';
    return;
  }
  if (currentMerge.value) {
    mutate(() => {
      activeSheet.value.merges = (activeSheet.value.merges || []).filter((m) => m !== currentMerge.value);
    });
    return;
  }
  if ((r === er && c === ec) || !operationFits(range.value, '合并')) return;
  const hasData = Object.entries(activeSheet.value.cells).some(([key, cell]) => {
    const [rr, cc] = key.split(',').map(Number);
    return inRange(rr, cc) && (rr !== r || cc !== c) && cell.v !== '';
  });
  if (hasData) {
    const choice = await confirmAction('合并单元格', '合并会仅保留左上角内容。先保存工作簿可保留当前版本。');
    if (choice === 'cancel' || (choice === 'save' && !(await saveFile()))) return;
  }
  mutate(() => {
    activeSheet.value.merges = (activeSheet.value.merges || []).filter(
      (m) => !(r <= m.er && er >= m.r && c <= m.ec && ec >= m.c)
    );
    eachSelected((rr, cc) => {
      if (rr !== r || cc !== c) delete activeSheet.value.cells[cellKey(rr, cc)];
    });
    activeSheet.value.merges.push({ r, c, er, ec });
    activeSheet.value.cells[cellKey(r, c)] = {
      ...(activeSheet.value.cells[cellKey(r, c)] || { v: '' }),
      a: 'center',
    };
  });
  setRange(r, c, er, ec);
}
const createTableHasHeaders = ref(true);
const chartDialog = ref('');
const chartViews = computed(() => (activeSheet.value.charts || []).map(chart => ({
  chart, data: chartData(chart, wb, sheetIdx.value, evaluator.value),
})));
function openChart() {
  if (!allowStructureEdit()) return;
  commitEdit();
  commitFormula();
  const area = filterArea(activeSheet.value, range.value);
  chartDialog.value = address(area.r, area.c) + ':' + address(area.er, area.ec);
}
function closeChart() {
  chartDialog.value = '';
  focusGrid();
}
function insertChart(chart: ChartDefinition) {
  mutate(() => {
    const charts = activeSheet.value.charts ??= [];
    while (charts.some(other => other.anchor.c === chart.anchor.c && other.anchor.r === chart.anchor.r) && chart.anchor.r < MAX_ROWS - 20)
      chart.anchor.r += 10;
    charts.push(chart);
  });
  closeChart();
}
function removeChart(index: number) {
  if (!allowStructureEdit()) return;
  mutate(() => activeSheet.value.charts?.splice(index, 1));
  focusGrid();
}
function tableConflict(area: Merge, except?: ExcelTable) {
  const sheet = activeSheet.value;
  return sheet.tables?.some(table => table !== except && rangesOverlap(table, area)) ||
    sheet.merges?.some(merge => rangesOverlap(merge, area)) ||
    (sheet.autoFilter && rangesOverlap(sheet.autoFilter, area));
}
function openCreateTable() {
  if (!allowStructureEdit()) return;
  const area = filterArea(activeSheet.value, range.value);
  createTableHasHeaders.value = true;
  openDialog({
    kind: 'table', title: '创建表格', label: '表格区域',
    value: address(area.r, area.c) + ':' + address(area.er, area.ec),
  });
}
function createTable(value: string) {
  const area = parseTableArea(value);
  if (!area) { dialogError.value = '请输入有效的单元格区域'; return false; }
  if (!operationFits(area, '创建表格')) { dialogError.value = notice.value; return false; }
  if (tableConflict(area)) { dialogError.value = '区域与现有表格、筛选或合并单元格重叠'; return false; }
  const addHeaders = !createTableHasHeaders.value;
  const addDataRow = !addHeaders && area.r === area.er && area.er < MAX_ROWS - 1 &&
    !tableConflict({ ...area, er: area.er + 1 });
  const table: ExcelTable = {
    ...area,
    er: area.er + Number(addHeaders || addDataRow),
    name: nextTableName(wb),
    fields: Array.from({ length: area.ec - area.c + 1 }, () => ({ name: '' })),
  };
  const setTable = () => {
    const sheet = activeSheet.value;
    (sheet.tables ??= []).push(table);
    refreshTableHeaders(sheet, table, table.c, table.ec);
  };
  if (addHeaders) {
    if (table.er >= MAX_ROWS || !insertDimension('row', false, { start: table.r, end: table.r }, setTable)) {
      dialogError.value = '无法在此处插入标题行';
      return false;
    }
  } else mutate(setTable);
  setRange(table.r, table.c, table.er, table.ec);
  tab.value = 'table';
  return true;
}
function tableCellClass(row: number, col: number) {
  const table = tableAt(activeSheet.value, row, col);
  if (!table) return;
  if (table.headerRow !== false && row === table.r) return 'table-header';
  if (table.totalsRow && row === table.er) return 'table-total';
  if (table.rowStripes !== false && (row - tableDataStart(table)) % 2 === 0) return 'table-row';
}
function changeTableName(event: Event) {
  const input = event.target as HTMLInputElement, table = currentTable.value;
  if (!table) return;
  const name = input.value.trim();
  if (name !== table.name && allowStructureEdit()) {
    if (tableNameValid(name, wb, table)) mutate(() => renameTable(wb, table, name));
    else notice.value = '请输入未使用的表格名称，名称不能包含空格或与单元格地址相同';
  }
  input.value = table.name;
}
function removeTable() {
  const sheet = activeSheet.value, table = currentTable.value;
  if (!table || !allowStructureEdit()) return;
  mutate(() => {
    // Structured formulas need the table while they are being converted to cell references.
    replaceTableReferences(wb, sheetIdx.value, table);
    sheet.tables = sheet.tables?.filter(item => item !== table);
    if (!sheet.tables?.length) delete sheet.tables;
  });
  focusGrid();
}
function toggleTableStripes(event: Event) {
  const table = currentTable.value;
  const input = event.target as HTMLInputElement;
  if (!table) return;
  if (allowStructureEdit()) mutate(() => { table.rowStripes = input.checked; });
  else input.checked = table.rowStripes !== false;
}
const tableTotals: Record<NonNullable<TableField['total']>, number> = { sum: 109, average: 101, count: 103 };
function toggleTableTotals(event: Event) {
  const table = currentTable.value, sheet = activeSheet.value, input = event.target as HTMLInputElement;
  if (!table) return;
  if (!allowStructureEdit()) {
    input.checked = !!table.totalsRow;
    return;
  }
  if (table.totalsRow) {
    mutate(() => {
      for (let col = table.c; col <= table.ec; col++) delete sheet.cells[cellKey(table.er, col)];
      delete table.totalsRow;
      table.er--;
    });
  } else {
    const row = table.er + 1, addition = { ...table, r: row, er: row };
    if (row >= MAX_ROWS || tableConflict(addition, table) || table.fields.some((_, i) => !isBlankCell(sheet.cells[cellKey(row, table.c + i)]))) {
      input.checked = false;
      notice.value = '请先为汇总行留出空白行';
      return;
    }
    mutate(() => {
      table.er = row;
      table.totalsRow = true;
      if (!table.fields.some(field => field.total || field.totalLabel)) table.fields[0].totalLabel = '汇总';
      for (let col = table.c; col <= table.ec; col++) writeTableTotal(table, col);
    });
  }
}
function writeTableTotal(table: ExcelTable, col: number) {
  const field = table.fields[col - table.c], cells = activeSheet.value.cells, key = cellKey(table.er, col);
  if (field.total) cells[key] = { v: `=SUBTOTAL(${tableTotals[field.total]},${table.name}[${tableFieldReference(field.name)}])` };
  else if (field.totalLabel) cells[key] = { v: field.totalLabel, type: 'text' };
  else delete cells[key];
}
function changeTableTotal(event: Event) {
  const table = currentTable.value, col = selectedCol.value;
  if (!table?.totalsRow) return;
  const select = event.target as HTMLSelectElement;
  if (!allowStructureEdit()) {
    select.value = table.fields[col - table.c].total || '';
    return;
  }
  const input = select.value as '' | NonNullable<TableField['total']>;
  mutate(() => {
    const field = table.fields[col - table.c];
    field.total = input || undefined;
    if (input) delete field.totalLabel;
    writeTableTotal(table, col);
  });
}
function updateTablesAfterEdit(area: Merge, calculatedColumn = false) {
  if (xlsxSource?.preserveStructure) return;
  const sheet = activeSheet.value;
  for (const table of sheet.tables || []) {
    const overlapsColumns = area.c <= table.ec && area.ec >= table.c;
    const addRows = !table.totalsRow && overlapsColumns && area.r <= table.er + 1 && area.er > table.er;
    const addCols = area.r <= table.er && area.er >= table.r && area.c <= table.ec + 1 && area.ec > table.ec;
    const expanded = { ...table, er: addRows ? area.er : table.er, ec: addCols ? area.ec : table.ec };
    const previousEnd = table.er, previousCol = table.ec;
    if ((addRows || addCols) && !tableConflict(expanded, table) &&
        (expanded.er - expanded.r + 1) * (expanded.ec - expanded.c + 1) <= MAX_OPERATION_CELLS) {
      table.er = expanded.er;
      for (let col = table.ec + 1; col <= expanded.ec; col++) table.fields.push({ name: '' });
      table.ec = expanded.ec;
    }
    if (table.headerRow !== false && area.r <= table.r && area.er >= table.r) {
      renameTableFields(wb, sheetIdx.value, table, refreshTableHeaders(sheet, table, area.c, area.ec));
    } else if (table.ec > previousCol) refreshTableHeaders(sheet, table, previousCol + 1, table.ec);
    if (table.er > previousEnd) {
      for (let col = table.c; col <= table.ec; col++)
        fillTableColumn(sheet, table, col, tableDataStart(table), previousEnd + 1, tableDataEnd(table));
    }
    if (calculatedColumn && area.r === area.er && area.c === area.ec &&
        area.r >= tableDataStart(table) && area.r <= tableDataEnd(table) && area.c >= table.c && area.c <= table.ec) {
      const cell = sheet.cells[cellKey(area.r, area.c)], field = table.fields[area.c - table.c];
      if (!cell || !isFormulaCell(cell)) continue;
      const start = tableDataStart(table), end = tableDataEnd(table);
      if (Array.from({ length: end - start + 1 }, (_, i) => start + i).some(row =>
        row !== area.r && !isBlankCell(sheet.cells[cellKey(row, area.c)]))) continue;
      field.formula = copyCell(cell, start - area.r, 0).v;
      fillTableColumn(sheet, table, area.c, start, start, end);
    }
  }
}
function toggleFilter() {
  if (activeSheet.value.pivot) return;
  commitFormula();
  const existing = activeSheet.value.autoFilter;
  const area = existing || filterArea(activeSheet.value, range.value);
  if (!editableFilter(area)) return;
  if (!activeSheet.value.autoFilter && activeSheet.value.tables?.some(table => rangesOverlap(area, table))) {
    notice.value = '请使用表格标题上的筛选按钮';
    return;
  }
  mutate(() => {
    const sheet = activeSheet.value;
    if (sheet.autoFilter) delete sheet.autoFilter;
    else sheet.autoFilter = { ...area, columns: {} };
  });
  focusGrid();
}
function editableFilter(area: Merge) {
  if (canEvaluateFilter(area)) return true;
  notice.value = '筛选区域过大。可在较小区域设置筛选，或在桌面 Excel 中调整此区域的筛选条件。';
  return false;
}
function clearFilters() {
  const sheet = activeSheet.value;
  if (sheet.autoFilter && !editableFilter(sheet.autoFilter)) return;
  const tables = (sheet.tables || []).filter(table => table.filterColumns);
  if (!xlsxSource?.preserveStructure && tables.some(table => !editableFilter(table))) return;
  mutate(() => {
    if (sheet.autoFilter) sheet.autoFilter.columns = {};
    if (!xlsxSource?.preserveStructure) for (const table of tables) delete table.filterColumns;
  });
  focusGrid();
}
function headerTable(row: number, col: number) {
  const table = tableAt(activeSheet.value, row, col);
  if (table?.r === row && table.headerRow !== false) return table;
}
function filterMarker(row: number, col: number) {
  const table = headerTable(row, col);
  if (table) return table.filterColumns?.[col] ? '▼' : '▾';
  const filter = activeSheet.value.autoFilter;
  if (filter?.r === row && col >= filter.c && col <= filter.ec) return filter.columns[col] ? '▼' : '▾';
}
function openFilter(row: number, col: number, button: HTMLElement) {
  commitEdit();
  const sheet = activeSheet.value, table = headerTable(row, col);
  const filter = table ? tableFilter(table) : sheet.autoFilter;
  if (!filter || !editableFilter(filter)) return;
  const excluded = filterRows(filter, evaluator.value, sheetIdx.value, col);
  for (const row of sheet.hiddenRows || []) excluded.add(row);
  const values = new Map<string, string>();
  let numbers = 0, other = 0;
  for (let r = filter.r + 1; r <= filter.er; r++) {
    if (excluded.has(r)) continue;
    const value = filterValue(r, col), key = value.toLowerCase();
    if (typeof evaluator.value(sheetIdx.value, r, col) === 'number') numbers++;
    else if (value) other++;
    if (!values.has(key)) values.set(key, value);
  }
  const choices = [...values.values()].sort((a, b) => !a ? 1 : !b ? -1 : a.localeCompare(b, undefined, { numeric: true }));
  const condition = filter.columns[col];
  const selected = Array.isArray(condition) ? condition.map(v => values.get(v.toLowerCase()) ?? v) : condition;
  filterMenu.value = { col, table, choices, selected, numericColumn: numbers > other, anchor: button.getBoundingClientRect(), title: filterValue(filter.r, col) || colName(col) };
}
function closeFilter() {
  filterMenu.value = undefined;
  focusGrid();
}
function applyFilter(values?: ColumnFilter) {
  const menu = filterMenu.value;
  const table = menu?.table, filter = table ? tableFilter(table) : activeSheet.value.autoFilter;
  if (!menu || !filter) return;
  if (table && !allowStructureEdit()) {
    closeFilter();
    return;
  }
  mutate(() => {
    if (values) filter.columns[menu.col] = values;
    else delete filter.columns[menu.col];
    if (table) table.filterColumns = Object.keys(filter.columns).length ? filter.columns : undefined;
  });
  if (hiddenRows.value.has(selectedRow.value)) setRange(filter.r, menu.col);
  closeFilter();
}
function usedBounds(sheet = activeSheet.value) {
  let er = 0,
    ec = 0;
  for (const key of Object.keys(sheet.cells)) {
    const [r, c] = key.split(',').map(Number);
    er = Math.max(er, r);
    ec = Math.max(ec, c);
  }
  for (const table of sheet.tables || []) {
    er = Math.max(er, table.er);
    ec = Math.max(ec, table.ec);
  }
  const sheetIndex = wb.sheets.indexOf(sheet);
  if (sheetIndex >= 0) for (const spill of evaluator.value.spills(sheetIndex).values()) {
    er = Math.max(er, spill.er);
    ec = Math.max(ec, spill.ec);
  }
  return { er: Math.max(er, sheet.autoFilter?.er || 0), ec: Math.max(ec, sheet.autoFilter?.ec || 0) };
}
function dataRange() {
  if (range.value.r !== range.value.er || range.value.c !== range.value.ec) return { ...range.value };
  const bounds = usedBounds();
  return { r: 0, c: 0, ...bounds };
}
interface SortLevel { col: number; desc: boolean }
const sortDialog = ref<{ area: Merge; selected: number; columns: { index: number; letter: string; label: string }[] }>();
function sortArea() {
  const table = currentTable.value;
  const { r, c, er, ec } = range.value;
  if (table && r === er && c === ec)
    return { r: table.r, c: table.c, er: tableDataEnd(table), ec: table.ec };
  return filterArea(activeSheet.value, range.value);
}
function openCustomSort() {
  commitEdit();
  const area = sortArea();
  if (area.er <= area.r || !operationFits(area, '排序')) return;
  const columns = Array.from({ length: area.ec - area.c + 1 }, (_, i) => {
    const index = area.c + i;
    return { index, letter: colName(index), label: evaluator.value.formatted(sheetIdx.value, area.r, index) };
  });
  sortDialog.value = { area, selected: Math.max(area.c, Math.min(area.ec, selectedCol.value)), columns };
}
function closeCustomSort() {
  sortDialog.value = undefined;
  focusGrid();
}
function applyCustomSort(levels: SortLevel[], headers: boolean) {
  const area = sortDialog.value?.area;
  if (area) sortRows(area, levels, headers);
  hasHeaders.value = headers;
  closeCustomSort();
}
function sortSelection(desc: boolean) {
  commitEdit();
  sortRows(sortArea(), [{ col: selectedCol.value, desc }], currentTable.value ? currentTable.value.headerRow !== false : hasHeaders.value);
}
function sortRows(area: Merge, levels: SortLevel[], headers: boolean) {
  const from = area.r + Number(headers);
  if (area.er <= from || !operationFits(area, '排序') || !canEditTableHeaders({ ...area, r: from })) return;
  const sheet = activeSheet.value;
  if ([...evaluator.value.spills(sheetIdx.value).values()].some(spill => rangesOverlap(spill, area))) {
    notice.value = '排序区域含有数组公式。';
    return;
  }
  if (sheet.merges?.some(merge => merge.r <= area.er && merge.er >= from && merge.c <= area.ec && merge.ec >= area.c)) {
    notice.value = '排序区域含有合并单元格，请先取消合并。';
    return;
  }
  const rows = Array.from({ length: area.er - from + 1 }, (_, i) => {
    const row = from + i;
    return {
      row,
      cells: Array.from({ length: area.ec - area.c + 1 }, (_, col) => sheet.cells[cellKey(row, area.c + col)]),
      values: levels.map(({ col }) => evaluator.value(sheetIdx.value, row, col)),
    };
  });
  const compareText = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'accent' });
  rows.sort((a, b) => {
    for (let i = 0; i < levels.length; i++) {
      const left = a.values[i], right = b.values[i];
      if (left === right) continue;
      if (left === '' || right === '') return left === '' ? 1 : -1;
      const order = typeof left === 'number' && typeof right === 'number' ? left - right :
        compareText.compare(String(left), String(right));
      if (order) return levels[i].desc ? -order : order;
    }
    return a.row - b.row;
  });
  mutate(() => {
    rows.forEach((entry, offset) => entry.cells.forEach((cell, col) => {
      const row = from + offset, key = cellKey(row, area.c + col);
      if (cell) sheet.cells[key] = copyCell(cell, row - entry.row, 0);
      else delete sheet.cells[key];
    }));
  });
  notice.value = '已排序';
}
function removeDuplicates() {
  if (activeSheet.value.pivot) return;
  const area = dataRange();
  if (!operationFits(area, '删除重复行')) return;
  const seen = new Set<string>(), rows: CellData[][] = [];
  let removed = 0;
  for (let r = area.r; r <= area.er; r++) {
    const row = Array.from(
      { length: area.ec - area.c + 1 },
      (_, i) => activeSheet.value.cells[cellKey(r, area.c + i)] || { v: '' }
    );
    const key = JSON.stringify(row.map((cell) => cell.v));
    if (seen.has(key)) removed++;
    else {
      seen.add(key);
      rows.push(row);
    }
  }
  if (!removed) {
    notice.value = '未找到重复行';
    return;
  }
  mutate(() => {
    for (let r = area.r; r <= area.er; r++)
      for (let c = area.c; c <= area.ec; c++) delete activeSheet.value.cells[cellKey(r, c)];
    rows.forEach((row, i) =>
      row.forEach((cell, j) => (activeSheet.value.cells[cellKey(area.r + i, area.c + j)] = { ...cell }))
    );
    activeSheet.value.merges = [];
  });
  notice.value = `已删除 ${removed} 个重复行`;
}
function insertFunction(name: string) {
  if (activeSheet.value.pivot) return;
  const selected = range.value;
  const multiple = selected.r !== selected.er || selected.c !== selected.ec;
  if (multiple && selected.er < MAX_ROWS - 1) {
    setRange(selected.er + 1, selected.c);
  }
  formulaValue.value =
    name === 'IF'
      ? '=IF(1>0,"是","否")'
      : multiple
        ? `=${name}(${address(selected.r, selected.c)}:${address(selected.er, selected.ec)})`
        : `=${name}()`;
  formulaFocused.value = true;
  formulaRef.value?.focus();
  if (!multiple && name !== 'IF')
    nextTick(() =>
      formulaRef.value?.setSelectionRange(formulaValue.value.length - 1, formulaValue.value.length - 1)
    );
}
function autoSum() {
  if (activeSheet.value.pivot) return;
  const { r, c, er, ec } = range.value;
  if (r !== er || c !== ec) {
    const target = er + 1;
    if (target >= MAX_ROWS) return;
    const expr = `=SUM(${address(r, c)}:${address(er, c)})`;
    setRange(target, c);
    mutate(() => (activeSheet.value.cells[cellKey(target, c)] = { v: expr }));
    return;
  }
  let start = r - 1;
  while (start >= 0 && activeSheet.value.cells[cellKey(start, c)]?.v) start--;
  if (start < r - 1) {
    const expr = `=SUM(${address(start + 1, c)}:${address(r - 1, c)})`;
    mutate(() => (activeSheet.value.cells[cellKey(r, c)] = { v: expr }));
  } else {
    formulaValue.value = '=SUM()';
    formulaFocused.value = true;
    formulaRef.value?.focus();
    formulaRef.value?.setSelectionRange(5, 5);
  }
}
function insertDimension(axis: 'row' | 'col', remove: boolean, bounds?: { start: number; end: number }, after?: () => void) {
  if (activeSheet.value.pivot || !allowStructureEdit()) return false;
  commitEdit();
  const start = bounds?.start ?? (axis === 'row' ? range.value.r : range.value.c),
    end = bounds?.end ?? (axis === 'row' ? range.value.er : range.value.ec),
    count = end - start + 1,
    limit = axis === 'row' ? MAX_ROWS : MAX_COLUMNS;
  const sheet = activeSheet.value;
  const edit = { axis, start, end, remove };
  const lo = axis === 'row' ? 'r' : 'c';
  const hi = axis === 'row' ? 'er' : 'ec';
  const pivots = wb.sheets.flatMap(owner => owner.pivot?.sourceSheet === sheet.name ? [owner.pivot] : []);
  if (remove && pivots.some(pivot => {
    if (axis === 'row') return start <= pivot.source.r && end >= pivot.source.r;
    return [pivot.rowField, pivot.valueField].some(field => start <= pivot.source.c + field && end >= pivot.source.c + field);
  })) {
    notice.value = '删除前请先调整引用此处的数据透视表字段。';
    return false;
  }
  const sizes = axis === 'row' ? sheet.heights : sheet.widths;
  if (!remove && (
    Object.keys(sheet.cells).some(key => +key.split(',')[axis === 'row' ? 0 : 1] >= limit - count) ||
    sheet.merges?.some(merge => merge[hi] >= limit - count) ||
    sheet.tables?.some(table => table[hi] >= limit - count) ||
    sheet.validations?.some(rule => rule[hi] >= limit - count) ||
    sheet.conditionalRules?.some(rule => rule[hi] >= limit - count) ||
    pivots.some(pivot => pivot.source[hi] >= limit - count) ||
    (sheet.autoFilter && sheet.autoFilter[hi] >= limit - count) ||
    (axis === 'row' && sheet.hiddenRows?.some(row => row >= limit - count)) ||
    Object.keys(sizes || {}).some(key => +key >= limit - count)
  )) {
    notice.value = '插入后将超出工作表范围';
    return false;
  }
  mutate(() => {
    xlsxStructureEdited = true;
    const cells: Record<string, CellData> = {};
    for (const [key, cell] of Object.entries(activeSheet.value.cells)) {
      let [r, c] = key.split(',').map(Number);
      const value = axis === 'row' ? r : c;
      if (remove && value >= start && value <= end) continue;
      const next = value >= start ? (remove ? Math.max(start, value - count) : value + count) : value;
      if (axis === 'row') r = next;
      else c = next;
      cells[cellKey(r, c)] = { ...cell };
    }
    sheet.cells = cells;
    sheet.merges = (sheet.merges || []).flatMap(merge => {
      const span = resizeSpan(merge[lo], merge[hi], edit);
      if (!span) return [];
      const resized = { ...merge, [lo]: span[0], [hi]: span[1] };
      return resized.r === resized.er && resized.c === resized.ec ? [] : [resized];
    });
    const filter = sheet.autoFilter;
    if (filter) {
      const span = resizeSpan(filter[lo], filter[hi], edit);
      if (!span || (axis === 'row' && remove && start <= filter.r && end >= filter.r)) delete sheet.autoFilter;
      else {
        [filter[lo], filter[hi]] = span;
        if (axis === 'col') {
          const columns: typeof filter.columns = {};
          for (const [key, values] of Object.entries(filter.columns)) {
            const shifted = resizeSpan(+key, +key, edit);
            if (shifted) columns[shifted[0]] = values;
          }
          filter.columns = columns;
        }
      }
    }
    if (axis === 'row' && sheet.hiddenRows)
      sheet.hiddenRows = sheet.hiddenRows.flatMap(row => resizeSpan(row, row, edit)?.slice(0, 1) || []);
    if (sizes) {
      const mapped: Record<number, number> = {};
      for (const [key, size] of Object.entries(sizes)) {
        const i = +key;
        if (remove && i >= start && i <= end) continue;
        mapped[i >= start ? i + (remove ? -count : count) : i] = size;
      }
      if (axis === 'row') activeSheet.value.heights = mapped;
      else activeSheet.value.widths = mapped;
    }
    const shiftRule = <T extends Merge>(rule: T) => {
      const span = resizeSpan(rule[lo], rule[hi], edit);
      return span ? [{ ...rule, [lo]: span[0], [hi]: span[1] }] : [];
    };
    if (sheet.validations) sheet.validations = sheet.validations.flatMap(shiftRule);
    if (sheet.conditionalRules) sheet.conditionalRules = sheet.conditionalRules.flatMap(shiftRule);
    if (sheet.print?.area) sheet.print.area = shiftRule(sheet.print.area)[0];
    for (const pivot of pivots) {
      const source = shiftRule(pivot.source)[0];
      if (!source) continue;
      if (axis === 'col') {
        const moveField = (field: number | undefined) => {
          if (field === undefined) return;
          const col = pivot.source.c + field;
          const position = resizeSpan(col, col, edit);
          return position ? position[0] - source.c : undefined;
        };
        const row = moveField(pivot.rowField), value = moveField(pivot.valueField);
        if (row === undefined || value === undefined) continue;
        pivot.rowField = row;
        pivot.valueField = value;
        pivot.columnField = moveField(pivot.columnField);
        const previous = pivot.slicerField;
        pivot.slicerField = moveField(previous);
        if (pivot.slicerField === undefined) delete pivot.selected;
      }
      pivot.source = source;
    }
    if (axis === 'row' && sheet.print?.titleRows)
      sheet.print.titleRows = resizeSpan(...sheet.print.titleRows, edit) || undefined;
    for (const owner of wb.sheets)
      for (const rule of owner.validations || [])
        if (rule.kind === 'list' && !literalOptions(rule.source))
          rule.source = adjustFormulaForEdit('=' + rule.source.replace(/^=/, ''), owner.name, sheet.name, edit).slice(1);
    for (const owner of wb.sheets)
      for (const cell of Object.values(owner.cells)) {
        if (isFormulaCell(cell)) cell.v = adjustFormulaForEdit(cell.v, owner.name, sheet.name, edit);
        if (cell.link?.location && !cell.link.target) {
          cell.link = { ...cell.link, location: adjustFormulaForEdit(cell.link.location, owner.name, sheet.name, edit) };
        }
      }
    resizeTables(sheet, edit);
    after?.();
  });
  notice.value = `已${remove ? '删除' : '插入'} ${count} ${axis === 'row' ? '行' : '列'}`;
  return true;
}
function startResize(event: PointerEvent, c: number) {
  const x = event.clientX,
    width = columnWidth(c);
  let next = width;
  const move = (e: PointerEvent) => {
    next = Math.min(500, Math.max(40, width + ((e.clientX - x) * 100) / zoom.value));
    if (!activeSheet.value.widths) activeSheet.value.widths = {};
    activeSheet.value.widths[c] = next;
  };
  history();
  window.addEventListener('pointermove', move);
  const stop = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', stop);
  };
  window.addEventListener('pointerup', stop);
  resizeCleanup = stop;
}
let resizeCleanup: (() => void) | undefined;
function switchSheet(index: number | undefined) {
  if (index === undefined || !wb.sheets[index] || wb.sheets[index].state) return;
  commitEdit();
  if (index === sheetIdx.value) return;
  activeSheet.value.selection = currentSelection();
  activateSheet(index);
}
function activateSheet(index: number) {
  sheetIdx.value = index;
  const selection = activeSheet.value.selection;
  const [first, last] = (selection?.sqref || 'A1').split(':').map(parseAddress);
  const active = parseAddress(selection?.activeCell || 'A1')!;
  const end = last || first!;
  // Keep the opposite corner as anchor when the selection was made upwards or to the left.
  const reverseR = active.r === end.r, reverseC = active.c === end.c;
  setRange(reverseR ? end.r : first!.r, reverseC ? end.c : first!.c,
    reverseR ? first!.r : end.r, reverseC ? first!.c : end.c, active.r, active.c);
  filterMenu.value = undefined;
  syncFormula();
  focusGrid();
  nextTick(() => {
    const grid = gridContainer.value;
    if (!grid) return;
    grid.scrollTop = grid.scrollLeft = 0;
    revealCell(active.r, active.c);
  });
}
function uniqueSheetName(name = 'Sheet') {
  let n = 1;
  while (wb.sheets.some((s) => s.name.toLowerCase() === `${name}${n}`.toLowerCase())) n++;
  return `${name}${n}`;
}
function addSheet() {
  if (!allowStructureEdit()) return;
  mutate(() => wb.sheets.push({ name: uniqueSheetName(), cells: {} }));
  switchSheet(wb.sheets.length - 1);
}
function duplicateSheet() {
  if (!allowStructureEdit()) return;
  commitEdit();
  const data = JSON.parse(JSON.stringify(activeSheet.value)) as Sheet;
  data.selection = currentSelection();
  data.name = uniqueSheetName(activeSheet.value.name.slice(0, 25) + ' 副本');
  updateSheetReferences([data], activeSheet.value.name, data.name);
  mutate(() => {
    wb.sheets.push(data);
    for (const table of data.tables || []) renameTable({ sheets: [data] }, table, nextTableName(wb));
  });
  switchSheet(wb.sheets.length - 1);
}
function hideSheet() {
  const adjacent = nextSheet.value ?? previousSheet.value;
  if (adjacent === undefined) return;
  mutate(() => {
    activeSheet.value.state = 'hidden';
    switchSheet(adjacent);
  });
}
function openUnhide() {
  if (!hiddenSheets.value.length) return;
  unhideSelection.value = [hiddenSheets.value[0].name];
  openDialog({ kind: 'unhide', title: '取消隐藏工作表' });
  nextTick(() => unhideList.value?.focus());
}
async function removeSheet() {
  if (!allowStructureEdit()) return;
  const adjacent = nextSheet.value ?? previousSheet.value;
  if (adjacent === undefined) return;
  const choice = await confirmAction('删除工作表', `删除“${activeSheet.value.name}”？可用撤销恢复。`);
  if (choice === 'cancel') return;
  if (choice === 'save' && !(await saveFile())) return;
  const index = sheetIdx.value;
  mutate(() => {
    const [deleted] = wb.sheets.splice(index, 1);
    updateSheetReferences(wb.sheets, deleted.name);
    sheetIdx.value = adjacent > index ? adjacent - 1 : adjacent;
  });
  activateSheet(sheetIdx.value);
}
function renameSheet(index: number) {
  if (!allowStructureEdit()) return;
  openDialog({
    kind: 'rename',
    title: '重命名工作表',
    label: '工作表名称',
    value: wb.sheets[index].name,
    index,
  });
}
function renameDocument() {
  documentName.value =
    documentName.value
      .replace(/[\\/:*?"<>|]/g, '')
      .trim()
      .slice(0, 100) || '新建工作簿';
  if (
    filePath.value &&
    filePath.value
      .split('/')
      .pop()!
      .replace(/\.(vtxls|xlsx|csv|tsv|txt)$/i, '') !== documentName.value
  ) {
    filePath.value = '';
    savedSnapshot.value = '';
  }
}

type DialogState = {
  kind: 'open' | 'save' | 'rename' | 'find' | 'width' | 'height' | 'confirm' | 'unhide' | 'numberFormat' | 'link' | 'table';
  title: string;
  label?: string;
  value?: string;
  index?: number;
  message?: string;
  text?: string;
  tooltip?: string;
};
const dialog = ref<DialogState | null>(null),
  dialogError = ref(''),
  replaceValue = ref(''),
  openFiles = ref<Array<{ path: string; name: string }>>([]);
let confirmResolve: ((value: 'cancel' | 'discard' | 'save') => void) | null = null,
  saveResolve: ((value: boolean) => void) | null = null;
function openDialog(value: DialogState) {
  dialog.value = value;
  dialogError.value = '';
  nextTick(() => {
    dialogInputRef.value?.focus();
    dialogInputRef.value?.select();
  });
}
function closeDialog() {
  if (dialog.value?.kind === 'confirm') resolveConfirm('cancel');
  else {
    dialog.value = null;
    saveResolve?.(false);
    saveResolve = null;
    focusGrid();
  }
}
function confirmAction(title: string, message: string) {
  return new Promise<'cancel' | 'discard' | 'save'>((resolve) => {
    confirmResolve = resolve;
    openDialog({ kind: 'confirm', title, message });
  });
}
function resolveConfirm(value: 'cancel' | 'discard' | 'save') {
  dialog.value = null;
  const resolve = confirmResolve;
  confirmResolve = null;
  resolve?.(value);
}
async function mayReplace() {
  commitEdit();
  commitFormula();
  if (!dirty.value) return true;
  const result = await confirmAction('保存工作簿', '当前工作簿有未保存的更改。');
  return result === 'discard' || (result === 'save' && (await saveFile()) && !dirty.value);
}
async function closeWindow() {
  if (await mayReplace()) win?.close();
}
async function createNew() {
  if (!(await mayReplace())) return;
  removeDraft();
  xlsxSource = undefined;
  xlsxStructureEdited = false;
  wb.sheets = [{ name: 'Sheet1', cells: {} }];
  wb.compatibility = { setVersion: 2 };
  wb.date1904 = undefined;
  filePath.value = '';
  draftScope.value = 'new';
  documentName.value = '新建工作簿';
  sheetIdx.value = 0;
  undoStack.value = [];
  redoStack.value = [];
  savedSnapshot.value = snapshot.value;
  activateSheet(0);
  tab.value = 'home';
}
async function openVirtual() {
  if (office.standalone) return importRef.value?.click();
  if (!(await mayReplace())) return;
  openFiles.value = [];
  openDialog({
    kind: 'open',
    title: '打开工作簿',
    label: '文件路径',
    value: office.desktop() + '/',
  });
  try {
    const results = await Promise.all(['.vtxls', '.xlsx', '.csv', '.tsv'].map((ext) => office.fs.search(ext)));
    openFiles.value = results
      .flat()
      .filter((item) => item.isFile)
      .slice(0, 80)
      .map((item) => ({ path: item.path, name: item.name }));
  } catch {}
}
function askSize(kind: 'width' | 'height') {
  openDialog({
    kind,
    title: kind === 'width' ? '列宽' : '行高',
    label: '像素',
    value: String(
      kind === 'width' ? columnWidth(selectedCol.value) : activeSheet.value.heights?.[selectedRow.value] || 27
    ),
  });
}
const cellLink = (r: number, c: number) => evaluator.value.hyperlink(sheetIdx.value, r, c);
const linkTextEditable = computed(() => !isFormulaCell(currentCell.value) &&
  typeof evaluator.value(sheetIdx.value, selectedRow.value, selectedCol.value) === 'string' &&
  !isError(selectedRow.value, selectedCol.value));
function linkHref(r: number, c: number) {
  const link = cellLink(r, c)!;
  return link.target ? externalLink(linkAddress(link)) : '#';
}
function locationInWorkbook(location: string) {
  const split = location.lastIndexOf('!');
  const name = split < 0 ? activeSheet.value.name : location.slice(0, split).replace(/^'|'$/g, '').replace(/''/g, "'");
  const index = wb.sheets.findIndex(s => s.name.toLowerCase() === name.toLowerCase());
  const ref = location.slice(split + 1);
  const parts = ref.split(':');
  if (index < 0 || parts.length > 2 || !parts.every(p => parseAddress(p))) return;
  return { index, ref };
}
function followLink(e: MouseEvent, r: number, c: number) {
  const link = cellLink(r, c)!;
  if (link.target && externalLink(linkAddress(link))) return;
  e.preventDefault();
  if (link.target) { notice.value = '此链接无法在浏览器中打开'; return; }
  const destination = locationInWorkbook(link.location || '');
  if (!destination || wb.sheets[destination.index].state) {
    notice.value = '找不到链接指向的可见工作表或单元格';
    return;
  }
  switchSheet(destination.index);
  nameBox.value = destination.ref;
  goToAddress();
}
function openLinkDialog() {
  commitEdit();
  const cell = currentCell.value, link = cell.link;
  openDialog({ kind: 'link', title: link ? '编辑超链接' : '插入超链接', label: '链接地址',
    value: link ? linkAddress(link) : '', tooltip: link?.tooltip || '',
    text: evaluator.value.formatted(sheetIdx.value, selectedRow.value, selectedCol.value) || link?.display || '' });
}
function removeLink() {
  const cell = currentCell.value;
  if (!cell.link) return;
  const text = cell.link.display || linkAddress(cell.link);
  mutate(() => {
    if (isBlankCell(cell)) { cell.v = text; cell.type = 'text'; }
    delete cell.link;
  });
  focusGrid();
}
const numberFormatLabel = computed(() => typeof currentCell.value.xlsxFormat === 'string' ? 'custom' : currentCell.value.fmt || 'general');
function openNumberFormat() {
  openDialog({ kind: 'numberFormat', title: '自定义数字格式', label: '格式代码', value: numberFormatCode(currentCell.value) });
}
function selectNumberFormat(event: Event) {
  const select = event.target as HTMLSelectElement;
  if (select.value === 'edit') {
    select.value = numberFormatLabel.value;
    openNumberFormat();
  } else format({ fmt: select.value as CellData['fmt'] });
}
const formatPreview = computed(() => {
  if (dialog.value?.kind !== 'numberFormat') return;
  const code = dialog.value.value || '';
  if (!code || code.length > 255) return;
  try {
    // Check all four common sections, even if the selected cell only exercises one.
    for (const sample of [1, -1, 0, 'x']) renderFormatCode(code, sample, wb.date1904);
    const value = isBlankCell(currentCell.value) ? 1234.56 : evaluator.value(sheetIdx.value, selectedRow.value, selectedCol.value);
    if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
    return isError(selectedRow.value, selectedCol.value) ? String(value) : renderFormatCode(code, value, wb.date1904);
  } catch { return; }
});
function openFind() {
  openDialog({ kind: 'find', title: '查找与替换', label: '查找内容', value: '' });
  replaceValue.value = '';
}
async function submitDialog() {
  if (!dialog.value) return;
  const d = { ...dialog.value },
    value = (d.value || '').trim();
  dialogError.value = '';
  if (d.kind === 'table') {
    if (createTable(value)) closeDialog();
    return;
  }
  if (d.kind === 'link') {
    const original = currentCell.value.link;
    let link: CellLink;
    if (original && linkAddress(original) === value) link = { ...original };
    else if (value.startsWith('#') && locationInWorkbook(value.slice(1))) link = { location: value.slice(1) };
    else if (externalLink(value)) link = { target: value };
    else {
      dialogError.value = '请输入网页、邮件地址或有效的工作表位置，例如 #Sheet1!A1';
      return;
    }
    link.tooltip = d.tooltip?.trim() || undefined;
    const key = cellKey(selectedRow.value, selectedCol.value);
    const display = evaluator.value.formatted(sheetIdx.value, selectedRow.value, selectedCol.value);
    const text = d.text || value;
    const changeText = linkTextEditable.value && text !== display;
    mutate(() => {
      const cell = activeSheet.value.cells[key] ??= { v: '' };
      if (changeText) { cell.v = text; cell.type = 'text'; link.display = undefined; }
      cell.link = link;
    });
    closeDialog();
    return;
  }
  if (d.kind === 'numberFormat') {
    if (formatPreview.value === undefined) {
      dialogError.value = '请输入有效的 Excel 数字格式代码，最多 255 个字符';
      return;
    }
    const code = d.value!;
    format(code.toLowerCase() === 'general' ? { fmt: 'general' } : readNumberStyle(0, code));
    dialog.value = null;
    return;
  }
  if (d.kind === 'unhide') {
    const selected = hiddenSheets.value.filter(sheet => unhideSelection.value.includes(sheet.name));
    if (!selected.length) return;
    mutate(() => {
      for (const sheet of selected) delete sheet.state;
      switchSheet(wb.sheets.indexOf(selected[0]));
    });
    dialog.value = null;
    return;
  }
  if (!value) {
    dialogError.value = '请输入内容';
    return;
  }
  if (d.kind === 'open') {
    if (await loadFile(value)) {
      dialog.value = null;
      tab.value = 'home';
    } else dialogError.value = '文件不存在或格式无法读取';
    return;
  }
  if (d.kind === 'save') {
    const path = value.endsWith('.vtxls') ? value : value + '.vtxls';
    if (/[\\:*?"<>|]/.test(path) || !path.startsWith('/')) {
      dialogError.value = '请输入以 / 开头的有效桌面路径';
      return;
    }
    if ((await office.fs.exists(path)) && path !== filePath.value) {
      dialogError.value = '该文件已存在，请修改文件名';
      return;
    }
    const success = await writeNative(path);
    if (success) {
      dialog.value = null;
      const resolve = saveResolve;
      saveResolve = null;
      resolve?.(true);
      tab.value = 'home';
    } else dialogError.value = notice.value;
    return;
  }
  if (d.kind === 'rename') {
    if (
      value.length > 31 ||
      /[\\/?*\[\]:]/.test(value) ||
      wb.sheets.some((s, i) => i !== d.index && s.name.toLowerCase() === value.toLowerCase())
    ) {
      dialogError.value = '名称需唯一，不超过 31 字，且不含 / \\ ? * [ ] :';
      return;
    }
    const previous = wb.sheets[d.index!].name;
    mutate(() => {
      wb.sheets[d.index!].name = value;
      updateSheetReferences(wb.sheets, previous, value);
      for (const sheet of wb.sheets)
        if (sheet.pivot?.sourceSheet.toLowerCase() === previous.toLowerCase()) sheet.pivot.sourceSheet = value;
    });
    dialog.value = null;
    return;
  }
  if (d.kind === 'width' || d.kind === 'height') {
    const size = +value,
      min = d.kind === 'width' ? 40 : 22,
      max = d.kind === 'width' ? 500 : 400;
    if (!Number.isFinite(size) || size < min || size > max) {
      dialogError.value = `请输入 ${min}–${max} 之间的数字`;
      return;
    }
    if (d.kind === 'height' && range.value.er - range.value.r + 1 > MAX_OPERATION_CELLS) {
      dialogError.value = '选中的行过多，请缩小区域。';
      return;
    }
    mutate(() => {
      if (d.kind === 'width') {
        activeSheet.value.widths ||= {};
        for (let c = range.value.c; c <= range.value.ec; c++) activeSheet.value.widths[c] = size;
      } else {
        activeSheet.value.heights ||= {};
        for (let r = range.value.r; r <= range.value.er; r++) activeSheet.value.heights[r] = size;
      }
    });
    dialog.value = null;
    return;
  }
  if (d.kind === 'find') {
    const entries = Object.entries(activeSheet.value.cells)
      .filter(([, cell]) => cell.v.toLowerCase().includes(value.toLowerCase()))
      .map(([key]) => key.split(',').map(Number))
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const next =
      entries.find(([r, c]) => r > selectedRow.value || (r === selectedRow.value && c > selectedCol.value)) ||
      entries[0];
    if (!next) {
      dialogError.value = '未找到匹配内容';
      return;
    }
    setRange(next[0], next[1]);
    notice.value = `找到 ${entries.length} 处匹配`;
    nextTick(() => revealCell(next[0], next[1]));
  }
}
function replaceAll() {
  const query = dialog.value?.value;
  if (!query) return;
  let count = 0;
  mutate(() => {
    for (const [key, cell] of Object.entries(activeSheet.value.cells))
      if (cell.v.includes(query)) {
        count += cell.v.split(query).length - 1;
        const replaced = cell.v.split(query).join(replaceValue.value);
        if (cell.type === 'boolean') activeSheet.value.cells[key] = cellFromInput(cell, replaced, wb.date1904);
        else cell.v = replaced;
      }
  });
  dialogError.value = `已替换 ${count} 处`;
}
function desktopPath(name = documentName.value) {
  return office.desktop(name + '.vtxls');
}
async function nextAvailablePath() {
  let index = 1,
    path = desktopPath();
  while (await office.fs.exists(path)) path = desktopPath(`${documentName.value} (${index++})`);
  return path;
}
async function writeNative(path: string) {
  try {
    const saved = snapshot.value;
    await office.fs.writeFile(path, JSON.stringify(workbookForSave()));
    removeDraft();
    filePath.value = path;
    draftScope.value = path;
    documentName.value = path
      .split('/')
      .pop()!
      .replace(/\.vtxls$/i, '');
    savedSnapshot.value = saved;
    if (dirty.value) persistDraft();
    else removeDraft();
    notice.value = `已保存到 ${path}`;
    return true;
  } catch (error) {
    notice.value = error instanceof Error ? error.message : '保存失败，请检查文件路径';
    return false;
  }
}
function exportWorkbookFile(warnings: string[]) {
  // The editor can accept more edits while the ZIP is being generated.
  const book: Workbook = JSON.parse(JSON.stringify(workbookForSave()));
  return exportXlsx(book, xlsxSource, xlsxStructureEdited, message => warnings.push(message));
}
async function saveFile(as = false): Promise<boolean> {
  commitEdit();
  commitFormula();
  renameDocument();
  if (office.standalone) {
    try {
      const saved = snapshot.value, warnings: string[] = [];
      const name = await saveOfficeDownload(documentName.value, 'xlsx', as, () => exportWorkbookFile(warnings));
      if (!name) return false;
      documentName.value = name;
      filePath.value = name + '.xlsx';
      savedSnapshot.value = saved;
      notice.value = [`已发起下载 ${filePath.value}`, ...warnings].join(' ');
      return true;
    } catch (error) {
      notice.value = error instanceof Error ? error.message : '保存失败';
      return false;
    }
  }
  if (as) {
    const path = await nextAvailablePath();
    return new Promise((resolve) => {
      saveResolve = resolve;
      openDialog({ kind: 'save', title: '另存为', label: '桌面文件路径', value: path });
    });
  }
  const path = filePath.value || (await nextAvailablePath());
  return writeNative(path);
}
function applyWorkbook(data: Workbook, name: string, path = '', sourcePath = '') {
  removeDraft();
  xlsxSource = getXlsxSource(data);
  xlsxStructureEdited = false;
  wb.sheets = data.sheets;
  wb.compatibility = data.compatibility;
  wb.date1904 = data.date1904;
  filePath.value = path;
  draftScope.value = path || sourcePath || 'new';
  documentName.value = name.replace(/\.(xlsx|vtxls|csv|tsv|txt|json)$/i, '') || '新建工作簿';
  sheetIdx.value = 0;
  undoStack.value = [];
  redoStack.value = [];
  savedSnapshot.value = path ? snapshot.value : '';
  activateSheet(data.activeTab ?? 0);
  tab.value = 'home';
}
function decodeText(raw: string) {
  if (raw.startsWith('data:')) return decodeDataText(raw);
  if (!/[\r\n,\t{}]/.test(raw) && /^[A-Za-z0-9+/]+={0,2}$/.test(raw) && raw.length % 4 === 0) {
    try {
      const bytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
      const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (/[\r\n,\t{}]/.test(decoded) || /[^\x20-\x7e]/.test(decoded)) return decoded;
    } catch {}
  }
  return raw;
}
function fromText(text: string, name: string) {
  if (/\.(csv|tsv|txt)$/i.test(name)) {
    const delimiter = /\.(tsv|txt)$/i.test(name) || text.split(/\r?\n/)[0].includes('\t') ? '\t' : ',';
    const rows = parseDelimited(text, delimiter);
    if (rows.length > MAX_ROWS || rows.some((row) => row.length > MAX_COLUMNS)) throw new Error('表格超出支持范围');
    const cells: Record<string, CellData> = {};
    rows.forEach((row, r) =>
      row.forEach((v, c) => {
        if (v !== '') cells[cellKey(r, c)] = cellFromInput(undefined, v);
      })
    );
    return validateWorkbook({ compatibility: { setVersion: 2 }, sheets: [{ name: 'Sheet1', cells }] });
  }
  return validateWorkbook(JSON.parse(text));
}
async function loadFile(path: string) {
  try {
    const raw = await office.fs.readFile(path);
    if (raw === null) throw new Error('文件不存在');
    const xlsx = /\.xlsx$/i.test(path),
      data = xlsx ? await importXlsx(raw) : fromText(decodeText(raw), path);
    applyWorkbook(data, path.split('/').pop()!, /\.vtxls$/i.test(path) ? path : '', path);
    importWarning.value = xlsx
      ? office.standalone
        ? '下载 XLSX 时保留源文件中的其他对象。'
        : '下载 XLSX 可保留源文件中的其他对象，桌面工作簿仅保存编辑器支持的内容。'
      : '';
    if (xlsx) notice.value = importWarning.value;
    return true;
  } catch (error) {
    notice.value = error instanceof Error ? error.message : '无法打开工作簿';
    return false;
  }
}
async function importFile(e: Event) {
  const input = e.target as HTMLInputElement,
    file = input.files?.[0];
  input.value = '';
  if (!file || !(await mayReplace())) return;
  if (file.size > 10 * 1024 * 1024) {
    notice.value = '请选择小于 10 MB 的工作簿';
    return;
  }
  try {
    const xlsx = /\.xlsx$/i.test(file.name),
      data = xlsx ? await importXlsx(await file.arrayBuffer()) : fromText(await file.text(), file.name);
    applyWorkbook(data, file.name, office.standalone ? file.name : '');
    importWarning.value = xlsx
      ? office.standalone
        ? '下载 XLSX 时保留源文件中的其他对象。'
        : '下载 XLSX 可保留源文件中的其他对象，桌面工作簿仅保存编辑器支持的内容。'
      : '';
    notice.value = xlsx ? importWarning.value : office.standalone ? `已打开 ${file.name}` : '已导入，保存后会在桌面创建 .vtxls 副本';
  } catch (error) {
    notice.value = error instanceof Error ? error.message : '文件无法读取';
  }
}
function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob),
    a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function download(type: 'xlsx' | 'csv' | 'vtxls') {
  commitEdit();
  commitFormula();
  try {
    const name = documentName.value || '工作簿', warnings: string[] = [];
    if (type === 'xlsx') downloadBlob(await exportWorkbookFile(warnings), name + '.xlsx');
    else if (type === 'vtxls')
      downloadBlob(new Blob([JSON.stringify(workbookForSave())], { type: 'application/json' }), name + '.vtxls');
    else {
      const { er, ec } = usedBounds();
      const pivot = pivotView.value;
      if (!pivot && !operationFits({ r: 0, c: 0, er, ec }, '导出 CSV')) return;
      const rows = pivot ? [pivot.headings, ...pivot.rows.map(row => row.map(String))] :
        Array.from({ length: er + 1 }, (_, r) => Array.from({ length: ec + 1 }, (_, c) =>
          evaluator.value.formatted(sheetIdx.value, r, c)));
      downloadBlob(
        new Blob(['\uFEFF' + toDelimited(rows)], { type: 'text/csv;charset=utf-8' }),
        name + '.csv'
      );
    }
    notice.value = ['已导出文件', ...warnings].join(' ');
  } catch (error) {
    notice.value = error instanceof Error ? error.message : '导出失败，请重试';
  }
}
const pivotView = computed(() => {
  const pivot = activeSheet.value.pivot;
  return pivot ? calculatePivot(wb, pivot, evaluator.value) : undefined;
});
const pivotDialog = ref<{ source: Merge; sourceSheet: string; label: string; fields: string[]; pivot?: PivotTable }>();
function openPivot(pivot?: PivotTable) {
  if (!allowStructureEdit()) return;
  commitEdit();
  const sourceSheet = pivot?.sourceSheet || activeSheet.value.name;
  const index = wb.sheets.findIndex(sheet => sheet.name.toLowerCase() === sourceSheet.toLowerCase());
  if (index < 0) { notice.value = '找不到透视表的数据源。'; return; }
  const source = pivot?.source || filterArea(activeSheet.value, range.value);
  if (!operationFits(source, '创建数据透视表')) return;
  if (source.er <= source.r) {
    notice.value = '请选择包含标题和数据的区域。';
    return;
  }
  const label = sourceSheet + '!' + address(source.r, source.c) + ':' + address(source.er, source.ec);
  pivotDialog.value = { source, sourceSheet, label, fields: pivotFieldNames(evaluator.value, index, source), pivot };
}
function closePivot() {
  pivotDialog.value = undefined;
  focusGrid();
}
function applyPivot(fields: PivotFields) {
  const dialog = pivotDialog.value;
  if (!dialog) return;
  const { source, sourceSheet, pivot } = dialog;
  const next: PivotTable = { ...fields, source: { ...source }, sourceSheet };
  if (pivot && pivot.slicerField === fields.slicerField) next.selected = pivot.selected;
  mutate(() => {
    if (pivot) activeSheet.value.pivot = next;
    else wb.sheets.push({ name: uniqueSheetName('透视表'), cells: {}, pivot: next });
  });
  if (!pivot) switchSheet(wb.sheets.length - 1);
  closePivot();
}
function setPivotSelection(selected?: string[]) {
  if (!activeSheet.value.pivot) return;
  mutate(() => {
    activeSheet.value.pivot!.selected = selected;
  });
}
const printSettingsOpen = ref(false);
function closePrintSettings() {
  printSettingsOpen.value = false;
  focusGrid();
}
function setPrintSettings(settings: PrintSettings) {
  mutate(() => { activeSheet.value.print = Object.values(settings).some(Boolean) ? settings : undefined; });
  closePrintSettings();
}
function printSheet() {
  if (pivotView.value) {
    const pivot = appRef.value?.querySelector('.pivot-data table');
    if (pivot) {
      const frame = document.createElement('iframe');
      frame.style.cssText = 'position:fixed;width:0;height:0;border:0;';
      document.body.appendChild(frame);
      const table = pivot.cloneNode(true) as HTMLTableElement;
      table.style.cssText = 'border-collapse:collapse;width:100%;font:12pt Calibri,sans-serif;text-align:left';
      frame.contentDocument?.body.append(table);
      frame.contentWindow?.print();
      setTimeout(() => frame.remove(), 1000);
    }
    return;
  }
  const settings = activeSheet.value.print, area = settings?.area || dataRange();
  const titleRows = settings?.titleRows;
  const fullPrintArea = titleRows ? { ...area, r: Math.min(area.r, titleRows[0]), er: Math.max(area.er, titleRows[1]) } : area;
  if (!operationFits(fullPrintArea, '打印')) return;
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;';
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  if (!doc) {
    frame.remove();
    return;
  }
  const table = doc.createElement('table');
  table.style.cssText = 'border-collapse:collapse;font:11pt Calibri,sans-serif';
  const style = doc.createElement('style');
  style.textContent = '@page { size: A4 ' + (settings?.landscape ? 'landscape' : 'portrait') +
    '; margin: 12mm; } thead {display:table-header-group} tr {break-inside:avoid} body {margin:0}';
  doc.head.appendChild(style);
  const columns = doc.createElement('colgroup');
  for (let c = area.c; c <= area.ec; c++) {
    const column = doc.createElement('col');
    if (!settings?.fitWidth) column.style.width = columnWidth(c) + 'px';
    columns.appendChild(column);
  }
  if (settings?.fitWidth) {
    table.style.width = '100%';
    table.style.tableLayout = 'fixed';
  }
  table.appendChild(columns);
  const header = table.createTHead(), body = table.createTBody();
  const [start, end] = settings?.titleRows || [-1, -1];
  const renderRow = (r: number, target: HTMLTableSectionElement) => {
    if (hiddenRows.value.has(r)) return;
    const tr = target.insertRow();
    for (let c = area.c; c <= area.ec; c++) {
      if (hiddenMerged(r, c)) continue;
      const td = doc.createElement('td');
      td.textContent = displayValue(r, c);
      Object.assign(td.style, cellStyle(r, c));
      td.style.border = '1px solid #aaa';
      td.style.padding = '4px';
      if (settings?.fitWidth) { td.style.whiteSpace = 'normal'; td.style.overflowWrap = 'anywhere'; }
      const m = mergeAt(r, c);
      if (m) {
        td.rowSpan = m.er - r + 1;
        td.colSpan = m.ec - c + 1;
      }
      tr.appendChild(td);
    }
  };
  for (let r = start; r >= 0 && r <= end; r++) renderRow(r, header);
  for (let r = area.r; r <= area.er; r++) if (r < start || r > end) renderRow(r, body);
  doc.title = documentName.value;
  doc.body.appendChild(table);
  frame.contentWindow?.focus();
  frame.contentWindow?.print();
  setTimeout(() => frame.remove(), 1000);
}
function onKeyDown(e: KeyboardEvent) {
  const mod = e.ctrlKey || e.metaKey,
    key = e.key.toLowerCase();
  if (mod && key === 's') {
    e.preventDefault();
    e.stopPropagation();
    saveFile(e.shiftKey);
    return;
  }
  if (mod && key === 'o' && office.standalone && !dialog.value) {
    e.preventDefault();
    void openVirtual();
    return;
  }
  if (isTextTarget(e.target) || dialog.value || filterMenu.value || ruleDialog.value || sortDialog.value || printSettingsOpen.value || pivotDialog.value) return;
  if (mod && !e.shiftKey && !e.altKey && key === 't') {
    e.preventDefault();
    openCreateTable();
    return;
  }
  if (activeSheet.value.pivot && !(mod && ['z', 'y', 'pageup', 'pagedown'].includes(key))) return;
  if (mod && e.shiftKey && key === 'l') {
    e.preventDefault();
    toggleFilter();
    return;
  }
  if (mod && !e.shiftKey && !e.altKey && key === 'k') {
    e.preventDefault();
    openLinkDialog();
    return;
  }
  if (mod && !e.shiftKey && !e.altKey && key === '1') {
    e.preventDefault();
    openNumberFormat();
    return;
  }
  if (mod && !e.shiftKey && !e.altKey && (key === 'pageup' || key === 'pagedown')) {
    e.preventDefault();
    switchSheet(key === 'pageup' ? previousSheet.value : nextSheet.value);
    return;
  }
  if (e.key === 'Process' || e.keyCode === 229) {
    startEdit(selectedRow.value, selectedCol.value, '');
    return;
  }
  if (mod && key === 'z') {
    e.preventDefault();
    e.shiftKey ? redo() : undo();
    return;
  }
  if (mod && key === 'y') {
    e.preventDefault();
    redo();
    return;
  }
  if (mod && ['b', 'i', 'u'].includes(key)) {
    e.preventDefault();
    const prop = key as 'b' | 'i' | 'u';
    format({ [prop]: !currentCell.value[prop] });
    return;
  }
  if (mod && !e.shiftKey && !e.altKey && (key === 'd' || key === 'r')) {
    e.preventDefault();
    fillSelection(key === 'd' ? 'down' : 'right');
    return;
  }
  if (mod && key === 'a') {
    e.preventDefault();
    selectAll();
    return;
  }
  if (mod && key === 'f') {
    e.preventDefault();
    openFind();
    return;
  }
  const directions: Record<string, [number, number]> = {
    ArrowUp: [-1, 0],
    ArrowDown: [1, 0],
    ArrowLeft: [0, -1],
    ArrowRight: [0, 1],
  };
  if (directions[e.key]) {
    e.preventDefault();
    if (mod) moveToDataEdge(...directions[e.key], e.shiftKey);
    else move(...directions[e.key], e.shiftKey);
    return;
  }
  if (e.key === 'Home' || (mod && e.key === 'End')) {
    e.preventDefault();
    if (e.key === 'End') {
      const { er, ec } = usedBounds();
      moveTo(er, ec, e.shiftKey);
    } else moveTo(mod ? 0 : e.shiftKey ? endRow.value : selectedRow.value, 0, e.shiftKey);
    return;
  }
  if (e.key === 'Tab') {
    e.preventDefault();
    advanceCell(true, e.shiftKey);
  } else if (e.key === 'Enter') {
    e.preventDefault();
    advanceCell(false, e.shiftKey);
  } else if (e.key === 'F2') {
    e.preventDefault();
    startEdit(selectedRow.value, selectedCol.value);
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    clearValues();
  } else if (e.key.length === 1 && !mod && !e.altKey) {
    e.preventDefault();
    startEdit(selectedRow.value, selectedCol.value, e.key);
  }
}
const draftScope = ref(office.initialPath || 'new');
const draftKey = () => `vtron-excel-draft:${draftScope.value}`;
function removeDraft() {
  try {
    office.drafts?.removeItem(draftKey());
  } catch {}
}
function persistDraft() {
  try {
    if (dirty.value)
      office.drafts?.setItem(
        draftKey(),
        JSON.stringify({ workbook: workbookForSave(), name: documentName.value, path: filePath.value, time: Date.now() })
      );
    else removeDraft();
  } catch {}
}
let draftTimer: ReturnType<typeof setTimeout> | undefined;
watch(snapshot, () => {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(persistDraft, 500);
});
watch([documentName, dirty], () =>
  win?.setTitle(`${documentName.value}${dirty.value ? ' *' : ''} - Excel`)
);
function beforeUnload(e: BeforeUnloadEvent) {
  if (dirty.value) {
    persistDraft();
    e.preventDefault();
    e.returnValue = '';
  }
}
onMounted(async () => {
  savedSnapshot.value = snapshot.value;
  let draft: string | null = null;
  try {
    draft = office.drafts?.getItem(draftKey()) ?? null;
  } catch {}
  if (office.initialPath) await loadFile(office.initialPath);
  if (draft) {
    try {
      const data = JSON.parse(draft),
        book = validateWorkbook(data.workbook);
      if (contentSnapshot(book) !== snapshot.value) {
        wb.sheets = book.sheets;
        wb.compatibility = book.compatibility;
        wb.date1904 = book.date1904;
        documentName.value = data.name || documentName.value;
        filePath.value = data.path || filePath.value;
        savedSnapshot.value = '';
        notice.value = '已恢复上次未保存的草稿';
        activateSheet(book.activeTab ?? 0);
      }
    } catch {}
  }
  window.addEventListener('beforeunload', beforeUnload);
  win?.setTitle(`${documentName.value}${dirty.value ? ' *' : ''} - Excel`);
  focusGrid();
});
onBeforeUnmount(() => {
  fillCleanup?.();
  commitEdit();
  persistDraft();
  clearTimeout(draftTimer);
  resizeCleanup?.();
  window.removeEventListener('beforeunload', beforeUnload);
});
</script>

<style scoped>
.excel-app {
  --accent: #217346;
  --line: #d9dedb;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  background: #fff;
  color: #242424;
  font:
    12px 'Segoe UI',
    'Microsoft YaHei',
    sans-serif;
  overflow: hidden;
  outline: 0;
  position: relative;
  user-select: none;
}
.excel-app * {
  box-sizing: border-box;
}
.excel-app button,
.excel-app input,
.excel-app select {
  font: inherit;
}
.excel-app button {
  border: 1px solid transparent;
  border-radius: 3px;
  background: transparent;
  color: inherit;
  cursor: pointer;
  min-height: 26px;
  padding: 3px 8px;
  white-space: nowrap;
}
.excel-app button:hover {
  background: #e5eae7;
}
.excel-app button:active {
  background: #d5e2da;
}
.excel-app button:disabled {
  opacity: 0.35;
  cursor: default;
}
.excel-app button:focus-visible,
.excel-app input:focus-visible,
.excel-app select:focus-visible {
  outline: 2px solid #217346;
  outline-offset: -2px;
}
/* Use a neutral frame and reserve the sheet color for identity and selected commands. */
.office-title {
  height: 42px;
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 10px 0 13px;
  background: #eef4f0;
  color: #26342c;
  border-bottom: 1px solid #dce6df;
}
.app-icon {
  --ribbon-icon-size: 15px;
  display: grid;
  place-items: center;
  flex: 0 0 25px;
  height: 25px;
  border-radius: 6px;
  background: var(--accent);
  color: #fff;
}
.document-name {
  color: #23352b;
  min-width: 76px;
  width: 168px;
  max-width: 38%;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  padding: 4px 6px;
  font-size: 13px !important;
  font-weight: 600 !important;
  outline: 0;
}
.document-name:hover,
.document-name:focus {
  border-color: #afc3b5;
  background: #fff;
}
.save-state {
  font-size: 11px;
  color: #53685b;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.quick-actions {
  display: flex;
  align-items: center;
  flex: none;
  gap: 2px;
  margin-left: auto;
}
.quick-actions button {
  display: grid;
  place-items: center;
  width: 30px;
  height: 29px;
  padding: 0;
  color: #385144;
  border-radius: 5px;
}
.quick-actions button:not(:disabled):hover {
  background: #dceae0;
}
.office-title :deep(.office-window-button) {
  color: #32483b;
}
.office-title :deep(.office-window-button:not(.office-window-close):hover) {
  background: #dceae0;
}
.office-title :deep(.office-window-close:hover) {
  color: #fff;
}
.office-title :deep(.office-window-button:focus-visible) {
  outline-color: var(--accent);
}
.ribbon-tabs {
  display: flex;
  align-items: stretch;
  gap: 4px;
  background: #f7faf8;
  border-bottom: 1px solid #e2e9e4;
  height: 36px;
  flex: none;
  padding: 0 10px;
  overflow-x: auto;
  scrollbar-width: none;
}
.ribbon-tabs button {
  position: relative;
  flex: none;
  padding: 0 15px;
  border-radius: 5px 5px 0 0;
  min-height: 34px;
  color: #3c4941;
}
.ribbon-tabs button:hover {
  background: #eaf0ec;
}
.ribbon-tabs button.active {
  color: var(--accent);
  font-weight: 600;
  background: #fff;
}
.ribbon-tabs button.active::after {
  content: '';
  position: absolute;
  bottom: 2px;
  left: 12px;
  right: 12px;
  height: 2px;
  background: var(--accent);
  border-radius: 2px;
}
.ribbon-tabs .file-tab {
  color: var(--accent);
}
.ribbon {
  --ribbon-icon-accent: #287f55;
  display: flex;
  align-items: stretch;
  flex: none;
  height: 105px;
  padding: 7px 7px 4px;
  background: #fff;
  border-bottom: 1px solid #dce6df;
  overflow-x: auto;
  scrollbar-width: thin;
  scrollbar-color: #b8c7be transparent;
}
.ribbon-group {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  border-inline-end: 1px solid #e2e9e4;
  padding: 0 10px;
  gap: 3px;
  flex: none;
}
.ribbon-group:last-child {
  border-inline-end: 0;
}
.group-controls {
  display: flex;
  align-items: center;
  gap: 5px;
  flex: 1;
  min-height: 0;
}
.ribbon-group small {
  display: block;
  text-align: center;
  color: #56685d;
  font-size: 11px;
  line-height: 14px;
  white-space: nowrap;
}
.ribbon button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border-radius: 5px;
  padding: 3px 6px;
  min-height: 26px;
  line-height: 16px;
  color: #303c34;
}
.ribbon button:enabled:hover, .ribbon .color-tool:hover {
  background: #edf4ef;
  border-color: #e3ece6;
}
.ribbon button:enabled:active {
  background: #dcebe1;
}
.ribbon button:disabled:hover, .quick-actions button:disabled:hover {
  background: transparent;
}
.ribbon .pressed, .ribbon .pressed:enabled:hover {
  color: #164f33;
  background: #e0eee5;
  border-color: #bfd7c7;
}
.ribbon :is(select, .table-name input) {
  height: 27px;
  min-width: 48px;
  border: 1px solid #cbd6ce;
  border-radius: 4px;
  background: #fcfdfc;
  color: #26342c;
  padding: 2px 6px;
}
.ribbon .stack {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  justify-content: center;
  gap: 2px;
}
.ribbon .stack button:not(.format-row button) {
  justify-content: flex-start;
  min-height: 22px;
  padding-block: 2px;
}
.ribbon .two-column-tools {
  display: grid;
  grid-auto-flow: column;
  grid-template-rows: repeat(2, 24px);
  align-content: center;
  gap: 2px 3px;
}
.ribbon .large-tool {
  --ribbon-icon-size: 26px;
  flex-direction: column;
  justify-content: center;
  min-width: 57px;
  min-height: 60px;
  gap: 7px;
  padding: 5px 7px;
}
.font-controls {
  display: grid;
  grid-template-columns: 120px 50px;
  align-content: center;
  gap: 4px;
}
.format-row {
  display: flex;
  align-items: center;
  gap: 2px;
  grid-column: 1 / -1;
}
.format-row button {
  justify-content: center;
  min-width: 26px;
  min-height: 27px;
  padding: 3px 4px;
}
.ribbon label {
  display: flex;
  align-items: center;
  gap: 5px;
  min-height: 22px;
  white-space: nowrap;
}
.ribbon input[type='checkbox'] {
  margin: 0 2px 0 0;
  accent-color: var(--accent);
}
.ribbon .table-name {
  flex-direction: column;
  align-items: flex-start;
  margin-right: 6px;
}
.ribbon .table-name input {
  width: 132px;
}
.ribbon .color-tool {
  position: relative;
  justify-content: center;
  width: 26px;
  height: 27px;
  border: 1px solid transparent;
  border-radius: 5px;
  cursor: pointer;
}
.ribbon .color-tool:focus-within {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
.color-tool input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
}
.function-help {
  margin: 0 15px;
  min-width: 350px;
  font-size: 12px;
  line-height: 1.8;
  color: #526057;
  align-self: center;
  user-select: text;
}
.formula-bar {
  height: 34px;
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
  padding: 3px 8px;
  background: #fff;
  border-bottom: 1px solid var(--line);
}
.name-box {
  width: clamp(82px, 17vw, 108px);
  height: 26px;
  border: 1px solid #d7dcd9;
  border-radius: 2px;
  text-align: center;
  padding: 3px 4px;
  color: #333;
}
.formula-divider {
  width: 1px;
  background: #d5dcd7;
  height: 22px;
  margin: 0 6px;
}
.formula-bar button {
  display: grid;
  place-items: center;
  flex: 0 0 26px;
  color: #53665a;
  padding: 0;
}
.fx-symbol {
  display: grid;
  flex: 0 0 27px;
  place-items: center;
  color: #52665a;
}
.formula-input {
  flex: 1;
  min-width: 0;
  height: 25px;
  border: 1px solid #d7dcd9;
  outline: none;
  padding: 3px 8px;
  user-select: text;
}
.formula-input:focus {
  border-color: #217346;
}
.grid-container {
  flex: 1;
  min-height: 0;
  overflow: auto;
  overflow-anchor: none;
  background: #fff;
  scrollbar-color: #bdc5c0 #f2f4f2;
  scrollbar-width: thin;
}
.grid-plane { position: relative; }
.grid-window { position: sticky; top: 0; left: 0; overflow: hidden; }
.grid-table { position: relative; background: #fff; font-family: Calibri, '等线', sans-serif; }
.grid-pane { position: absolute; overflow: hidden; }
.grid-row { display: contents; }
.grid-table :is(.cell, .col-header, .row-header, .corner-header) {
  position: absolute;
  box-sizing: border-box;
  border-right: 1px solid #e0e4e1;
  border-bottom: 1px solid #e0e4e1;
}
.col-header, .row-header, .corner-header {
  display: flex;
  align-items: center;
  justify-content: center;
  background: #f5f6f5;
  color: #555f59;
  font-size: 11px;
  font-weight: 400;
  user-select: none;
}
.col-header { cursor: s-resize; }
.row-header { cursor: e-resize; }
.corner-header { width: 52px; height: 26px; justify-content: flex-end; padding-right: 5px; color: #a3ada6; cursor: cell; }
.resize-handle {
  position: absolute;
  right: 0;
  top: 0;
  bottom: 0;
  width: 6px;
  cursor: col-resize;
}
.resize-handle:hover { background: #21734677; }
.grid-pane.frozen-rows::after,
.grid-pane.frozen-columns::before { content: ''; position: absolute; z-index: 5; pointer-events: none; }
.grid-pane.frozen-rows::after { inset: auto 0 0; border-bottom: 1px solid #87998d; }
.grid-pane.frozen-columns::before { inset: 0 0 0 auto; border-right: 1px solid #87998d; }
.col-header.highlight,
.row-header.highlight {
  color: #17673b;
  background: #dcece1;
  box-shadow: inset 0 -1px #217346;
}
.cell {
  display: flex;
  align-items: center;
  padding: 0;
  cursor: cell;
  overflow: hidden;
  background: #fff;
}
.cell-display { width: 100%; box-sizing: border-box; }
.cell.in-range {
  background: #e7f0eb;
}
.cell.selected {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
  z-index: 1;
  background: #fff;
}
.cell.selected:after {
  content: '';
  width: 5px;
  height: 5px;
  position: absolute;
  right: 0;
  bottom: 0;
  background: var(--accent);
  border: 1px solid #fff;
}
.cell-display a { color: #0563c1; text-decoration: underline; }
.cell-display {
  display: block;
  min-height: 24px;
  padding: 3px 6px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: inherit;
  user-select: none;
  line-height: 20px;
}
.cell-editor {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border: 2px solid var(--accent);
  background: #fff;
  outline: 0;
  padding: 2px 5px;
  font: inherit !important;
  z-index: 6;
  user-select: text;
}
.error-cell {
  color: #ab2929;
}
.hide-grid .grid-table .cell { border-color: transparent; }
.cell:has(.filter-arrow) .cell-display { padding-right: 20px; }
.grid-table .table-row { background-color: #edf4ef; }
.grid-table .table-header { background-color: #24744a; color: white; }
.grid-table .table-header .cell-display { font-weight: 600; }
.grid-table .table-total { background-color: #edf4ef; border-top: 2px solid #24744a; }
.office-dialog label.table-header-choice { display: flex; flex-direction: row; align-items: center; gap: 6px; }
.filter-arrow { position: absolute; right: 1px; top: 2px; width: 17px; height: 17px; padding: 0;
  border: 1px solid #b4bcb6; background: #f7f8f7; color: #333; font: 12px/14px sans-serif; }
.fill-handle { position: absolute; z-index: 5; width: 8px; height: 8px; right: 0; bottom: 0;
  border: 1px solid #fff; padding: 0; background: var(--accent); cursor: crosshair; }
.cell:has(.filter-arrow) .fill-handle { right: 19px; }
.cell.fill-preview { outline: 1px dashed var(--accent); outline-offset: -1px; }
.validation-dropdown { position: absolute; right: 1px; bottom: 1px; width: 20px; height: 20px; padding: 0;
  color: #23402a; background: #fff; border: 1px solid #b4bcb6; }
.cell:has(.validation-dropdown) .cell-display { padding-right: 22px; }
.filter-arrow.active { color: var(--accent); border-color: var(--accent); }
.sheet-charts { display: flex; flex: none; gap: 8px; max-height: 30vh; padding: 7px; overflow: auto; background: #f3f6f3; }
.sheet-bar {
  height: 36px;
  flex: none;
  display: flex;
  align-items: center;
  padding: 0 8px;
  background: #f5f6f5;
  border-top: 1px solid var(--line);
  gap: 1px;
  min-width: 0;
}
.sheet-bar button {
  font-size: 12px;
  padding: 3px 7px;
  color: #5c6a61;
}
.sheet-bar > button:first-child,
.sheet-bar > button:nth-child(2) {
  font-size: 20px;
  min-width: 24px;
  padding: 0;
}
.sheet-tabs {
  display: flex;
  flex: 1;
  min-width: 0;
  overflow-x: auto;
  height: 100%;
  scrollbar-width: none;
  margin-left: 10px;
  gap: 2px;
  align-items: stretch;
}
.sheet-tabs .sheet-tab {
  border-radius: 0;
  padding: 0 20px;
  font-size: 12px;
  position: relative;
}
.sheet-tabs .sheet-tab.active {
  color: var(--accent);
  font-weight: 600;
  background: white;
  border-bottom: 3px solid var(--accent);
}
.sheet-bar .add-sheet {
  font-size: 21px;
  margin: 0 10px;
  line-height: 26px;
  padding: 0 4px;
}
.status-bar {
  height: 27px;
  flex: none;
  background: #f5f6f5;
  border-top: 1px solid #e1e5e2;
  padding: 0 12px;
  display: flex;
  align-items: center;
  gap: 20px;
  font-size: 11px;
  color: #526057;
}
.selection-stats {
  margin-left: auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.zoom-controls {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
}
.selection-stats:not(:empty) + .zoom-controls {
  margin-left: 0;
}
.zoom-controls input {
  accent-color: var(--accent);
  width: 95px;
  height: 4px;
}
.zoom-controls button {
  min-height: 22px;
  padding: 0 4px;
  font-size: 11px;
}
.zoom-controls button:first-child,
.zoom-controls button:nth-last-child(2) {
  font-size: 17px;
}
.inline-notice {
  min-height: 29px;
  padding: 5px 10px;
  background: #f5f1df;
  color: #6d5c24;
  border-bottom: 1px solid #e4dcb9;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  flex: none;
}
.inline-notice button {
  margin-left: auto;
  min-height: 18px;
  height: 18px;
  padding: 0 4px;
  font-size: 17px;
}
.file-panel {
  display: flex;
  flex: 1;
  min-height: 0;
  overflow: auto;
  background: #fff;
}
.file-actions {
  width: 185px;
  flex: none;
  background: #f2f5f3;
  padding: 20px 12px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.file-actions h2 {
  font-size: 18px;
  font-weight: 500;
  margin: 0 8px 15px;
}
.file-actions button {
  text-align: left;
  padding: 9px 14px;
  min-height: 37px;
  color: #28593b;
}
.file-details {
  padding: 42px;
  max-width: 640px;
  user-select: text;
}
.file-details h1 {
  font-size: 27px;
  font-weight: 500;
  margin: 0 0 18px;
  overflow-wrap: anywhere;
}
.file-details p {
  color: #647168;
  font-size: 13px;
  line-height: 1.7;
  overflow-wrap: anywhere;
}
.file-details .primary {
  margin-top: 20px;
}
.import-warning {
  background: #fff8df;
  padding: 12px;
}
.excel-app .primary {
  background: var(--accent);
  color: #fff;
  border: 1px solid #17643a;
  padding: 6px 20px;
}
.excel-app .primary:hover {
  background: #185d38;
}
.modal-backdrop {
  position: absolute;
  inset: 0;
  z-index: 30;
  background: #0003;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 18px;
}
.office-dialog {
  width: 410px;
  max-width: 100%;
  max-height: 100%;
  overflow: auto;
  background: #fff;
  border: 1px solid #bec9c1;
  box-shadow: 0 12px 40px #0003;
  padding: 20px;
  border-radius: 6px;
  user-select: text;
}
.dialog-heading {
  display: flex;
  align-items: center;
  margin-bottom: 18px;
  gap: 10px;
}
.dialog-heading h2 {
  font-size: 17px;
  font-weight: 600;
  line-height: 1.3;
  margin: 0;
}
.dialog-heading button {
  font-size: 21px;
  margin-left: auto;
  padding: 0;
  min-width: 25px;
}
.office-dialog > label {
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin-bottom: 13px;
  color: #516257;
}
.office-dialog input {
  border: 1px solid #bfcac3;
  background: #fff;
  height: 33px;
  padding: 5px 8px;
  outline: 0;
  user-select: text;
  color: #242424;
}
.dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 7px;
  margin-top: 22px;
}
.dialog-actions button {
  border: 1px solid #cad2cc;
  padding: 5px 14px;
  min-height: 31px;
}
.office-dialog p {
  line-height: 1.7;
}
.dialog-error {
  color: #ae2d2d;
  font-size: 12px;
  margin: 10px 0;
}
.open-file-list {
  max-height: 210px;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.open-file-list button {
  padding: 7px;
  text-align: left;
  white-space: normal;
}
.open-file-list small {
  display: block;
  font-size: 10px;
  color: #76867b;
  overflow-wrap: anywhere;
  margin-top: 3px;
}
.open-file-list p {
  color: #718177;
  font-size: 12px;
}
@media (max-width: 650px) {
  .save-state {
    display: none;
  }
  .office-title {
    padding: 0 10px;
    gap: 9px;
  }
  .document-name {
    max-width: 55%;
    width: 180px;
  }
  .ribbon-tabs {
    padding: 0 3px;
    gap: 0;
  }
  .ribbon-tabs button {
    padding: 0 13px;
  }
  .ribbon {
    height: 102px;
    padding-left: 0;
  }
  .ribbon-group {
    padding: 0 9px;
  }
  .selection-stats {
    max-width: 40%;
  }
  .zoom-controls input {
    width: 60px;
  }
  .status-bar {
    gap: 7px;
    padding: 0 7px;
  }
  .sheet-bar > button:last-child,
  .sheet-bar > button:nth-last-child(2) {
    display: none;
  }
  .file-actions {
    width: 140px;
  }
  .file-details {
    padding: 24px;
  }
  .function-help {
    min-width: 300px;
  }
}
@media (prefers-reduced-motion: reduce) {
  * {
    scroll-behavior: auto !important;
  }
}
</style>
