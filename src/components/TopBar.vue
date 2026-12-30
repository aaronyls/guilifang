<script setup>
import { computed, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { useDesignStore } from '../store/design.js';
import { buildProjectJSON, downloadText, stamp } from '../core/exporters.js';
import { CABICUBE_LOGO_URI as logoUrl } from '../brand/logo.js';
import { fmtLength } from '../core/prefs.js';
import SettingsDrawer from './SettingsDrawer.vue';

const store = useDesignStore();
const fileInput = ref(null);

/* 画布名以画布（空间）为准：多墙时 store.wall.name 是活动墙名，会随切墙变化 */
const canvasName = computed(() => (store.room && store.room.name) || (store.wall && store.wall.name) || '画布');
const sizeText = computed(() => `${fmtLength(store.wall.w)} × ${fmtLength(store.wall.h)}`);
/* 多墙体：顶部只保留墙位小字「墙 N / 共 M 面」。
 * M2.2 起加墙/视图切换等「墙面操作区」全部移除，导航改由画布左上角 MiniPlan 承担。 */
const wallCount = computed(() => store.wallCount);
const wallInfo = computed(() => {
  const n = wallCount.value;
  if (n <= 0) return '';
  const idx = ((store.room && store.room.activeWallIdx) || 0) + 1;
  return `墙 ${idx} / 共 ${n} 面`;
});

const saveText = computed(() => {
  if (store.noPersist) return '本地自动保存已关闭（?fresh=1）';
  if (!store.savedAt) return '尚未自动保存';
  const d = new Date(store.savedAt);
  const p = (n) => String(n).padStart(2, '0');
  return `已自动保存 ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
});

function onQuote() {
  /* 报价按当前画布（整个空间）统计，不因活动墙没有柜体而拦下 */
  if (!(store.room.cabinets || []).length) { ElMessage.info('画布还没有柜体，先添加柜体再报价'); return; }
  store.openQuote();
}

function onBom() { store.openBom(); }

/* M16 / R4：方案体检数量（0 不显示角标；警告数优先上色） */
const checkReport = computed(() => store.checkReport || { summary: { warn: 0, tip: 0, total: 0 } });
const issueTotal = computed(() => checkReport.value.summary.total);
const issueWarn = computed(() => checkReport.value.summary.warn);
function onCheck() { store.openCheck(); }
/* M15 / R3：一键换装 */
function onStyle() { store.openStyle(); }

function onExport() { store.exportVisible = true; }

function onSave() {
  const base = `柜立方-${canvasName.value.replace(/[\\/:*?"<>|\s]/g, '')}-${stamp()}`;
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
    <div class="logo" title="柜立方 CabiCube">
      <span class="mark"><img :src="logoUrl" alt="柜立方 CabiCube" /></span>
      <span class="brand">
        <span class="name">柜立方</span>
        <span class="en">CabiCube</span>
      </span>
    </div>

    <div class="doc" @dblclick="onRename" :title="'双击重命名：' + canvasName">
      <span class="nd">{{ canvasName }}</span>
      <span class="meta" data-role="top-size">{{ sizeText }}</span>
      <span v-if="wallInfo" class="meta wall-info" data-role="wall-info">{{ wallInfo }}</span>
      <span class="save-dot" :class="{ off: store.noPersist }" :title="saveText"></span>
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

    <div class="toggles" role="group" aria-label="显示开关">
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
    </div>
    <div class="vdiv"></div>
    <div class="actions">
      <button class="btn" @click="onStyle">换装</button>
      <button class="btn check-btn" :class="{ warn: issueTotal > 0, hasWarn: issueWarn > 0 }" data-role="btn-check"
        title="方案体检：检查不合理尺寸与摆放问题（只提示，不改方案）" @click="onCheck">
        体检<span v-if="issueTotal" class="ck-badge">{{ issueTotal }}</span>
      </button>
      <button class="btn" @click="onQuote">报价</button>
      <button class="btn" @click="onBom">开料单</button>
      <button class="btn" @click="onOpen">打开</button>
      <button class="btn" @click="onExport">导出</button>
      <button class="btn primary" @click="onSave">保存</button>
    </div>
    <input ref="fileInput" type="file" accept=".json,application/json" class="file-in" @change="onFilePicked" />
    <div class="vdiv"></div>
    <SettingsDrawer />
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
  background-image: linear-gradient(180deg, rgba(255, 255, 255, 0.6), rgba(255, 255, 255, 0));
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  padding: 0 14px;
  gap: 8px;
  flex-shrink: 0;
  position: relative;
  z-index: 20;
  box-shadow: 0 1px 0 rgba(16, 24, 40, 0.02), 0 6px 18px -14px rgba(16, 24, 40, 0.28);
  transition: background var(--dur-2) var(--ease);
}
:global(:root[data-theme='dark']) .topbar {
  background-image: linear-gradient(180deg, rgba(255, 255, 255, 0.035), rgba(255, 255, 255, 0));
}

/* 品牌 */
.logo {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.02em;
  white-space: nowrap;
  padding-right: 12px;
  border-right: 1px solid var(--border);
  color: var(--text);
  flex-shrink: 0;
}
.logo .mark {
  width: 30px;
  height: 30px;
  border-radius: 8px;
  background: #fff;
  overflow: hidden;
  display: block;
  flex-shrink: 0;
  box-shadow: 0 0 0 1px rgba(32, 20, 12, 0.1), 0 3px 8px -4px rgba(32, 20, 12, 0.35);
}
:global(:root[data-theme='dark']) .logo .mark {
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.16), 0 3px 10px -4px rgba(0, 0, 0, 0.6);
}
.logo .mark img { display: block; width: 100%; height: 100%; object-fit: contain; }
.logo .brand {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  line-height: 1.05;
  gap: 2px;
}
.logo .name {
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.03em;
  background: linear-gradient(180deg, var(--text) 0%, var(--text-2) 140%);
  -webkit-background-clip: text;
  background-clip: text;
}
.logo .en {
  font-size: 8.5px;
  font-weight: 600;
  letter-spacing: 1.15px;
  line-height: 1;
  color: var(--text-3);
}

/* 文件（画布）名 + 保存状态 */
.doc {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 5px 10px;
  border-radius: 8px;
  cursor: text;
  min-width: 0;
  max-width: 320px;
  border: 1px solid transparent;
  transition: background var(--dur-1) var(--ease), border-color var(--dur-1) var(--ease);
}
.doc:hover { background: var(--surface-2); border-color: var(--border); }
.doc .nd {
  font-size: 12.5px;
  color: var(--text);
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.doc .meta {
  font-size: 10.5px;
  color: var(--text-3);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  padding-left: 7px;
  border-left: 1px solid var(--border);
  line-height: 1;
}
.doc .wall-info {
  color: var(--text-2);
  padding: 2px 6px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--surface-2);
  line-height: 1.3;
}

.save-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--success);
  box-shadow: 0 0 0 3px rgba(6, 118, 71, 0.14);
  flex-shrink: 0;
  margin-left: 2px;
}
.save-dot.off { background: var(--text-3); box-shadow: none; }
.file-in { display: none; }
.vdiv { width: 1px; height: 18px; background: var(--border); margin: 0 2px; flex-shrink: 0; }
.spacer { flex: 1; }

/* 开关组 */
.toggles { display: flex; align-items: center; gap: 2px; flex-shrink: 0; }
.toggle {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  white-space: nowrap;
  flex-shrink: 0;
  padding: 0 9px;
  border-radius: 8px;
  font-size: 12px;
  color: var(--text-3);
  cursor: pointer;
  user-select: none;
  border: 1px solid transparent;
  transition: color var(--dur-1) var(--ease), background var(--dur-1) var(--ease),
    border-color var(--dur-1) var(--ease);
}
.toggle:hover { color: var(--text-2); background: var(--hover-bg); }
.toggle.on {
  color: var(--text);
  background: var(--surface-2);
  border-color: var(--border);
}
.toggle .sw {
  width: 24px;
  height: 13px;
  border-radius: 999px;
  background: var(--border-strong);
  position: relative;
  transition: background var(--dur-2) var(--ease);
  flex-shrink: 0;
}
.toggle .sw::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--panel);
  transition: transform var(--dur-2) var(--ease);
  box-shadow: 0 1px 2px rgba(16, 24, 40, 0.28);
}
.toggle.on .sw { background: var(--accent); }
.toggle.on .sw::after { transform: translateX(11px); background: #fff; }

/* 动作区 */
.actions { display: flex; align-items: center; gap: 2px; flex-shrink: 0; }

/* 文字按钮：默认无边框，hover 才出底色 —— 顶部不要一圈框 */
.btn {
  height: 30px;
  padding: 0 11px;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  cursor: pointer;
  color: var(--text-2);
  font-size: 12.5px;
  font-weight: 500;
  white-space: nowrap;
  transition: background var(--dur-1) var(--ease), color var(--dur-1) var(--ease),
    border-color var(--dur-1) var(--ease), box-shadow var(--dur-1) var(--ease);
}
.btn:hover:not(:disabled) { background: var(--hover-bg); color: var(--text); }
.btn:active:not(:disabled) { background: var(--active-bg); }
.btn:disabled { opacity: 0.4; cursor: not-allowed; }
.btn.primary {
  background: linear-gradient(180deg, var(--ink-700) 0%, var(--ink-900) 100%);
  border-color: var(--ink-900);
  color: var(--on-primary);
  font-weight: 600;
  padding: 0 16px;
  margin-left: 4px;
  box-shadow: 0 1px 2px rgba(16, 24, 40, 0.25), var(--shadow-inset);
}
.btn.primary:hover {
  background: linear-gradient(180deg, var(--ink-800) 0%, var(--ink-950) 100%);
  border-color: var(--ink-950);
  color: var(--on-primary);
}
:global(:root[data-theme='dark']) .btn.primary {
  background: linear-gradient(180deg, #EEF1F4 0%, #D3D9E0 100%);
  border-color: #D3D9E0;
  color: #12161B;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.4), inset 0 1px 0 rgba(255, 255, 255, 0.8);
}
:global(:root[data-theme='dark']) .btn.primary:hover {
  background: linear-gradient(180deg, #FFFFFF 0%, #E2E7ED 100%);
  border-color: #E2E7ED;
  color: #12161B;
}

/* 图标按钮 */
.ibtn {
  width: 30px;
  height: 30px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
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

@media (max-width: 1180px) {
  .topbar { gap: 4px; padding: 0 8px; }
  .logo { padding-right: 8px; gap: 6px; }
  .doc { padding: 4px 6px; gap: 5px; }
  .doc .meta { display: none; }
  .btn { padding: 0 7px; font-size: 12px; }
  .btn.primary { padding: 0 11px; margin-left: 2px; }
  .toggle { padding: 0 6px; font-size: 11.5px; gap: 4px; }
  .toggle .sw { width: 20px; height: 12px; }
  .toggle .sw::after { width: 8px; height: 8px; }
  .toggle.on .sw::after { transform: translateX(8px); }
  .ibtn { width: 28px; height: 28px; }
}
@media (max-width: 980px) {
  .logo .brand { display: none; }
  .topbar { gap: 2px; }
  .toggle { padding: 0 4px; }
  .actions { gap: 0; }
  .btn { padding: 0 5px; }
}

/* M15/M16：顶部「换装 / 体检」角标 */
.check-btn { position: relative; }
.check-btn.warn { border-color: var(--warning); color: var(--warning); background: var(--warning-soft); }
.check-btn.hasWarn { border-color: var(--warning); color: var(--warning); }
.ck-badge {
  display: inline-block;
  margin-left: 5px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 999px;
  background: linear-gradient(180deg, #e08a15, #c2700c);
  color: #fff;
  font-size: 10px;
  line-height: 16px;
  text-align: center;
  font-weight: 700;
  box-shadow: 0 1px 2px rgba(180, 83, 9, 0.35);
}
</style>
