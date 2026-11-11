<script setup>
import { computed, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { useDesignStore } from '../store/design.js';
import { buildProjectJSON, downloadText, stamp } from '../core/exporters.js';

const store = useDesignStore();
const fileInput = ref(null);

const canvasName = computed(() => store.wall.name);
/* M2 多墙体：顶部显示「墙 N / 共 M 面」，多墙时才有意义 */
const wallCount = computed(() => store.wallCount);
const wallInfo = computed(() => {
  if (wallCount.value <= 1) return '';
  const idx = ((store.room && store.room.activeWallIdx) || 0) + 1;
  return `墙 ${idx} / 共 ${wallCount.value} 面`;
});

/* M2：新增墙面 → 默认接在最后一面墙末端并自动切到平面图 */
function onAddWall() {
  const seg = store.addWall();
  const nm = (seg && seg.name) || '墙面';
  ElMessage.success(store.canvasMode === 'floorplan'
    ? `已新增「${nm}」，已切到平面图`
    : `已新增「${nm}」`);
}

function onSetMode(m) {
  if (typeof store.setCanvasMode === 'function') store.setCanvasMode(m);
}
const saveText = computed(() => {
  if (store.noPersist) return '本地自动保存已关闭（?fresh=1）';
  if (!store.savedAt) return '尚未自动保存';
  const d = new Date(store.savedAt);
  const p = (n) => String(n).padStart(2, '0');
  return `已自动保存 ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
});

function onQuote() {
  if (!store.wall.cabinets.length) { ElMessage.info('画布还没有柜体，先添加柜体再报价'); return; }
  store.openQuote();
}

function onBom() { store.openBom(); }

function onExport() { store.exportVisible = true; }

function onSave() {
  const base = `柜立方-${store.wall.name.replace(/[\\/:*?"<>|\s]/g, '')}-${stamp()}`;
  downloadText(buildProjectJSON(store), `${base}.json`);
  ElMessage.success('工程文件已下载；本地也一直在自动保存');
}

/* ---------- 打开工程文件 ---------- */
function onOpen() {
  if (fileInput.value) fileInput.value.click();
}

async function onFilePicked(ev) {
  const f = ev.target.files && ev.target.files[0];
  ev.target.value = '';
  if (!f) return;
  let text = '';
  try {
    text = await f.text();
  } catch (e) {
    ElMessage.error('读取文件失败');
    return;
  }
  try {
    await ElMessageBox.confirm(
      `将用「${f.name}」替换当前全部画布内容。当前内容已在本地自动保存，但仍建议先导出一次工程文件做备份。`,
      '打开工程',
      { confirmButtonText: '打开并替换', cancelButtonText: '取消', type: 'warning' },
    );
  } catch (e) { return; }

  const res = store.importProjectText(text);
  if (!res.ok) { ElMessage.error('打开失败：' + res.reason); return; }
  ElMessage.success(`已打开：${res.stats.canvases} 张画布 / ${res.stats.cabinets} 个柜体`);
}

/* 画布操作：重命名 / 清空 / 重置 —— 集中在标题右侧，减少顶部栏按钮 */
async function onRename() {
  try {
    const { value } = await ElMessageBox.prompt('给这张画布起个名字', '重命名画布', {
      inputValue: store.wall.name,
      inputPlaceholder: '例如：主卧衣柜墙',
      confirmButtonText: '保存',
      cancelButtonText: '取消',
    });
    store.renameCanvas(store.currentCanvas, value);
  } catch (e) { /* 取消 */ }
}
</script>

<template>
  <header class="topbar">
    <div class="logo">
      <span class="mark">柜</span>
      <span class="name">柜立方</span>
    </div>

    <div class="doc" @dblclick="onRename" :title="'双击重命名：' + canvasName">
      <span class="nd">{{ canvasName }}</span>
      <span class="meta">{{ store.wall.w }} × {{ store.wall.h }} mm</span>
      <span v-if="wallInfo" class="meta wall-info" data-role="wall-info">{{ wallInfo }}</span>
      <span class="save-dot" :class="{ off: store.noPersist }" :title="saveText"></span>
    </div>

    <button class="btn wall-add" data-role="add-wall" title="在当前墙末端按 90° 接续新增一面墙，并切到平面图"
      @click="onAddWall">＋ 墙面</button>
    <!-- M2.1：2D 三视图切换。顶视图单墙也可用（异形柜圆角编辑）；平面图需 ≥2 面墙 -->
    <div class="mode-group" role="group" aria-label="2D 视图切换">
      <button class="mbtn" :class="{ active: store.canvasMode === 'elevation' }"
        :data-active="store.canvasMode === 'elevation' ? 'true' : null"
        data-role="mode-elevation" title="立面视图" @click="onSetMode('elevation')">立面</button>
      <button v-if="store.wallCount > 1" class="mbtn" :class="{ active: store.canvasMode === 'floorplan' }"
        :data-active="store.canvasMode === 'floorplan' ? 'true' : null"
        data-role="mode-floorplan" title="平面图视图" @click="onSetMode('floorplan')">平面图</button>
      <button class="mbtn" :class="{ active: store.canvasMode === 'top' }"
        :data-active="store.canvasMode === 'top' ? 'true' : null"
        data-role="mode-top" title="顶视图：拖柜体四角调圆角（异形柜）" @click="onSetMode('top')">顶视</button>
    </div>

    <div class="vdiv"></div>
    <button class="ibtn" title="撤销 Ctrl+Z" aria-label="撤销" :disabled="!store.canUndo" @click="store.undo()">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
        <path d="M9 7H5v4" /><path d="M5 11a8 8 0 1114 5" />
      </svg>
    </button>
    <button class="ibtn" title="重做 Ctrl+Shift+Z" aria-label="重做" :disabled="!store.canRedo" @click="store.redo()">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
        <path d="M15 7h4v4" /><path d="M19 11A8 8 0 105 16" />
      </svg>
    </button>

    <div class="spacer"></div>

    <div class="toggle" :class="{ on: store.showGrid }" @click="store.showGrid = !store.showGrid">
      <span class="sw"></span>网格
    </div>
    <div class="toggle" :class="{ on: store.showSnap }" @click="store.showSnap = !store.showSnap">
      <span class="sw"></span>吸附
    </div>
    <div class="toggle" :class="{ on: store.showDoors }" title="显示 / 隐藏门板与抽面（关掉直接看内部）"
      @click="store.toggleDoorsVisible()">
      <span class="sw"></span>门板
    </div>
    <div class="toggle" :class="{ on: store.showWall3d }" title="3D 里显示 / 隐藏墙面"
      @click="store.toggleWall3d()">
      <span class="sw"></span>墙体
    </div>
    <div class="vdiv"></div>
    <button class="btn" @click="onQuote">报价</button>
    <button class="btn" @click="onBom">开料单</button>
    <button class="btn" @click="onOpen">打开</button>
    <button class="btn" @click="onExport">导出</button>
    <button class="btn primary" @click="onSave">保存</button>
    <input ref="fileInput" type="file" accept=".json,application/json" class="file-in" @change="onFilePicked" />
    <div class="vdiv"></div>
    <button class="ibtn" title="使用说明" aria-label="使用说明" @click="store.openHelp()">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
        <circle cx="12" cy="12" r="9" /><path d="M9.6 9.2a2.5 2.5 0 114 2c-.9.7-1.6 1.2-1.6 2.4" /><path d="M12 17.2h.01" />
      </svg>
    </button>
    <button class="ibtn" :title="store.theme === 'dark' ? '切换浅色' : '切换深色'"
      :aria-label="store.theme === 'dark' ? '切换浅色' : '切换深色'" @click="store.toggleTheme()">
      <svg v-if="store.theme === 'dark'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M19 5l-1.5 1.5M6.5 17.5L5 19" />
      </svg>
      <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
        <path d="M20 14.5A8.5 8.5 0 019.5 4a8.5 8.5 0 1010.5 10.5z" />
      </svg>
    </button>
  </header>
</template>

<style scoped>
.topbar {
  height: var(--topbar-h);
  background: var(--panel);
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  padding: 0 var(--space-3);
  gap: var(--space-2);
  flex-shrink: 0;
  transition: background var(--dur-2) var(--ease);
}

/* 品牌 */
.logo {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 13.5px;
  font-weight: 600;
  letter-spacing: -0.1px;
  white-space: nowrap;
  padding-right: 10px;
  border-right: 1px solid var(--border);
  color: var(--text);
}
.logo .mark {
  width: 22px;
  height: 22px;
  border-radius: var(--radius-sm);
  background: var(--primary);
  color: var(--on-primary);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 600;
}

/* 文件（画布）名 + 保存状态 */
.doc {
  display: flex;
  align-items: baseline;
  gap: 7px;
  padding: 3px 8px;
  border-radius: var(--radius-sm);
  cursor: text;
  min-width: 0;
  max-width: 320px;
  transition: background var(--dur-1) var(--ease);
}
.doc:hover { background: var(--hover-bg); }
.doc .nd {
  font-size: 12.5px;
  color: var(--text);
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.doc .meta { font-size: 10.5px; color: var(--text-3); white-space: nowrap; font-variant-numeric: tabular-nums; }
.doc .wall-info { color: var(--text-2); }

/* M2 视图切换（分段按钮）*/
.wall-add { color: var(--text-2); }
.mode-group {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--input-bg);
  flex-shrink: 0;
}
.mode-group .mbtn {
  height: 24px;
  padding: 0 9px;
  border: 1px solid transparent;
  border-radius: 3px;
  background: transparent;
  color: var(--text-3);
  font-size: 12px;
  white-space: nowrap;
  cursor: pointer;
  transition: background var(--dur-1) var(--ease), color var(--dur-1) var(--ease);
}
.mode-group .mbtn:hover { color: var(--text); }
.mode-group .mbtn.active {
  background: var(--panel);
  border-color: var(--active-border);
  color: var(--primary);
  font-weight: 500;
  box-shadow: var(--shadow-1);
}
.save-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--success);
  align-self: center;
  box-shadow: 0 0 0 2px rgba(6, 118, 71, 0.16);
}
.save-dot.off { background: var(--text-3); box-shadow: none; }
.file-in { display: none; }
.vdiv { width: 1px; height: 18px; background: var(--border); margin: 0 2px; flex-shrink: 0; }
.spacer { flex: 1; }

/* 文字按钮：默认无边框，hover 才出底色 —— 顶部不要一圈框 */
.btn {
  height: 28px;
  padding: 0 10px;
  border-radius: var(--radius-sm);
  border: 1px solid transparent;
  background: transparent;
  cursor: pointer;
  color: var(--text-2);
  font-size: 12.5px;
  white-space: nowrap;
  transition: background var(--dur-1) var(--ease), color var(--dur-1) var(--ease),
    border-color var(--dur-1) var(--ease);
}
.btn:hover:not(:disabled) { background: var(--hover-bg); color: var(--text); }
.btn:disabled { opacity: 0.4; cursor: not-allowed; }
.btn.primary {
  background: var(--primary);
  border-color: var(--primary);
  color: var(--on-primary);
  font-weight: 500;
}
.btn.primary:hover { background: var(--primary-dark); border-color: var(--primary-dark); color: var(--on-primary); }

/* 图标按钮 */
.ibtn {
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-sm);
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-2);
  cursor: pointer;
  transition: background var(--dur-1) var(--ease), color var(--dur-1) var(--ease);
  flex-shrink: 0;
}
.ibtn svg { width: 15px; height: 15px; }
.ibtn:hover:not(:disabled) { background: var(--hover-bg); color: var(--text); }
.ibtn:disabled { opacity: 0.35; cursor: not-allowed; }

/* 开关 */
.toggle {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-3);
  cursor: pointer;
  user-select: none;
  padding: 4px 2px;
  transition: color var(--dur-1) var(--ease);
}
.toggle:hover { color: var(--text-2); }
.toggle.on { color: var(--text); }
.toggle .sw {
  width: 26px;
  height: 14px;
  border-radius: 7px;
  background: var(--border-strong);
  position: relative;
  transition: background var(--dur-1) var(--ease);
}
.toggle .sw::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--panel);
  transition: transform var(--dur-1) var(--ease);
  box-shadow: var(--shadow-1);
}
.toggle.on .sw { background: var(--accent); }
.toggle.on .sw::after { transform: translateX(12px); }

@media (max-width: 980px) {
  .doc .meta { display: none; }
  .btn { padding: 0 8px; }
}
</style>
