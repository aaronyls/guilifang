<script setup>
/* =============================================================
 * 画布右上角的「上下文操作条」
 * 不再需要顶部工具栏：选中什么，就给什么操作。
 *   墙面   → 提示 + 添加柜体块
 *   面板   → 横/纵分层（开放格同样可分层）
 *   任意可删元素 → 删除
 * ============================================================= */
import { computed, ref, watch, nextTick, onMounted, onBeforeUnmount } from 'vue';
import { useDesignStore } from '../store/design.js';
import { TYPE_NAMES } from '../data/index.js';
import { getThreeAnchor, threeAnchorVersion } from '../core/sceneBridge.js';

const store = useDesignStore();

const sel = computed(() => store.selection || { type: 'wall' });
const kind = computed(() => sel.value.type);
const cell = computed(() => store.curCell);
const isOpen = computed(() => !!cell.value && cell.value.type === 'open');
const multiCount = computed(() => (kind.value === 'multi' ? store.multiIds.length : 0));
const multiCabCount = computed(() => store.selectedObjects.filter((o) => Array.isArray(o.cells)).length);

const label = computed(() => {
  const k = kind.value;
  if (k === 'multi') return `已选 ${multiCount.value} 个对象`;
  if (k === 'block') return '预留块';
  if (k === 'cabinet') return store.curCabinet ? store.curCabinet.name : '柜体';
  if (k === 'board') {
    const i = sel.value.boardIndex || 0;
    return `${cell.value ? TYPE_NAMES[cell.value.type] : '面板'} ${i + 1}`;
  }
  if (k === 'divider') return sel.value.dir === 'h' ? '层板' : '中竖板';
  if (k === 'decor') {
    const cb = store.curCabinet;
    const d = cb && (cb.decos || []).find((x) => x.did === sel.value.decorId);
    return d ? d.name : '陈设';
  }
  if (k === 'panel') {
    const cb = store.curCabinet;
    const pn = cb && (cb.panels || []).find((x) => x.pid === sel.value.pid);
    const lbl = pn && cb.specs && cb.specs.labels && cb.specs.labels['panel:' + pn.pid];
    return lbl || (pn && pn.name) || '合并门板';
  }
  /* M18：门窗洞口 */
  if (k === 'opening') {
    const walls = (store.room && store.room.walls) || [];
    const w = walls.find((x) => x.id === (sel.value.wallId || store.activeWallId));
    const op = w && (w.openings || []).find((o) => o.id === sel.value.id);
    return op ? `${op.kind === 'window' ? '窗洞' : '门洞'} ${Math.round(op.w)}×${Math.round(op.h)}` : '洞口';
  }
  return '墙面';
});

function addBlock() { store.addBlock(); }
function gen() { if (store.curBlock) store.genTargetId = store.curBlock.id; }
function split(axis) { store.openSplit(axis); }
function del() { store.deleteSelection(); }
/* v3.8：画墙工具（只在平面图里有意义） */
const canDrawWall = computed(() => store.canvasMode === 'floorplan');
function toggleWallDraw() {
  store.setWallDraw(!store.wallDraw);
}

/* 陈设朝向：快捷条上直接 ±90°，角度与属性面板、3D 模型同一个 store 字段 */
const decorRot = computed(() => {
  const cb = store.curCabinet;
  const d = cb && sel.value.decorId
    ? (cb.decos || []).find((x) => x.did === sel.value.decorId) : null;
  return d ? (d.rotY || 0) : 0;
});
function rotate(delta) {
  const cb = store.curCabinet;
  if (!cb || !sel.value.decorId) return;
  store.setDecorRotation(cb, sel.value.decorId, delta, { relative: true });
}

/* 柜体朝向（v3.6）：与属性面板「朝向」同一个 store 字段，绕柜体自身中心转 */
const cabRot = computed(() => (store.curCabinet ? (Number(store.curCabinet.rotation) || 0) : 0));
function rotateCab(delta) {
  const cb = store.curCabinet;
  if (!cb) return;
  store.rotateCabinet(cb.id, delta);
}
/* M13：柜体左右镜像（与属性面板按钮同一入口） */
function mirrorCab() {
  const cb = store.curCabinet;
  if (cb) store.mirrorCabinet(cb.id);
}

/* ---------- 位置：贴在「选中对象的右上角」 ----------
 * 2D：直接量 SVG 里对应 <g data-cab|data-block|data-cell> 的 bbox：
 *     按 mm × 缩放反算会被居中/缩放/离屏影响，量 DOM 最稳。
 * 3D：画布里没有这些 DOM，改用 Canvas3D 投影出来的世界包围盒
 *     （见 core/sceneBridge.js 的 setThreeAnchor）。
 *     —— 以前 3D 下量到的是隐藏的 2D SVG 的 bbox，工具条永远停在画布右上角，
 *        完全不跟对象走。 */
const pos = ref({ top: 10, right: 12 });
let raf = 0;
function schedule() {
  if (raf) return;
  raf = requestAnimationFrame(() => { raf = 0; measure(); });
}
function measure() {
  const area = document.querySelector('.canvas-area');
  if (!area) return;
  const s = store.selection || {};
  const a = area.getBoundingClientRect();

  /* ---- 3D：用投影包围盒 ---- */
  if (store.viewMode === '3d') {
    const anchor = getThreeAnchor();
    if (!anchor) { pos.value = { top: 10, right: 12 }; return; }
    const CW = 70;
    const outerTop = anchor.pageTop - a.top - CW - 6;
    pos.value = {
      top: Math.round(outerTop >= 4 ? outerTop : Math.max(4, anchor.pageTop - a.top + 8)),
      right: Math.round(Math.max(6, a.right - anchor.pageRight - 4)),
    };
    return;
  }

  /* ---- 2D：量 DOM ---- */
  let target = null;
  let union = null;   /* 多选：所有选中对象的联合 bbox */
  const rectOf = (el) => (el ? el.getBoundingClientRect() : null);
  if (s.type === 'board' && s.id) {
    target = document.querySelector(`[data-cell="${s.id}:${s.boardIndex}"]`)
      || document.querySelector(`[data-cab="${s.id}"]`);
  } else if (s.type === 'cabinet' && s.id) {
    target = document.querySelector(`[data-cab="${s.id}"]`);
  } else if (s.type === 'block' && s.id) {
    target = document.querySelector(`[data-block="${s.id}"]`);
  } else if (s.type === 'decor' && s.decorId) {
    /* 陈设：跟着物品本身，而不是宿主柜体（v2.2 之前是柜体 bbox，
     * 物品挂在柜外墙上时工具条还停在柜子那儿） */
    target = document.querySelector(`[data-decor="${s.decorId}"]`)
      || document.querySelector(`[data-cab="${s.id}"]`);
  } else if (s.type === 'panel' && s.pid) {
    target = document.querySelector(`[data-panel="${s.id}:${s.pid}"]`)
      || document.querySelector(`[data-cab="${s.id}"]`);
  } else if (s.type === 'divider' && s.id) {
    /* 层板 / 中竖板：一条线也有 bbox（宽或高只有几个像素，
     * 工具条贴它的右上角 = 贴线右端上方） */
    target = document.querySelector(`[data-div="${s.id}:${s.dir}:${Math.round(s.pos)}"]`)
      || document.querySelector(`[data-cab="${s.id}"]`);
  } else if (s.type === 'opening' && s.id) {
    /* M18：洞口画在墙带之上（不[属] data-wall 组），按 wallId + id 双键定位 */
    target = (s.wallId && document.querySelector(`[data-opening="${s.id}"][data-opening-wall="${s.wallId}"]`))
      || document.querySelector(`[data-opening="${s.id}"]`);
  } else if (s.type === 'multi') {
    /* 多选：所有选中柜体/预留块的联合 bbox */
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    store.multiIds.forEach((id) => {
      const b = rectOf(document.querySelector(`[data-cab="${id}"]`)
        || document.querySelector(`[data-block="${id}"]`));
      if (b) { x1 = Math.min(x1, b.left); y1 = Math.min(y1, b.top); x2 = Math.max(x2, b.right); y2 = Math.max(y2, b.bottom); }
    });
    if (x1 < Infinity) union = { left: x1, top: y1, right: x2, bottom: y2, width: x2 - x1, height: y2 - y1 };
  }
  const b = union || rectOf(target);
  if (!b) { pos.value = { top: 10, right: 12 }; return; }
  /* 层板/中竖板是 <line>：几何 bbox 的宽或高为 0（描边不进 bbox），
   * 一条线的某个维度为 0 是正常的 —— 宽高「同时」为 0 才算点不到 */
  if ((b.width < 1 && b.height < 1) || b.bottom < a.top || b.top > a.bottom) {
    pos.value = { top: 10, right: 12 };
    return;
  }
  /* 工具条整体放到对象「右上角之外」：先按块高（标签 24 + 间距 6 + 按钮 36 ≈ 70）上移；
   * 对象贴到画布顶部放不下时，退回对象内沿，避免被裁掉。 */
  const CW = 70;
  const outerTop = b.top - a.top - CW - 6;
  pos.value = {
    top: Math.round(outerTop >= 4 ? outerTop : Math.max(4, b.top - a.top + 8)),
    right: Math.round(Math.max(6, a.right - b.right - 4)),
  };
}
watch(() => store.selection, () => nextTick(schedule), { deep: true });
watch(() => store.wall, schedule, { deep: true });
watch(() => store.zoom, schedule);
watch(() => store.viewMode, schedule);
/* 3D 里相机一动，对象的屏幕位置就变 → 工具条要持续跟随 */
let anchorTimer = 0;
function pollAnchor() {
  if (store.viewMode !== '3d') return;
  if (threeAnchorVersion() !== pollAnchor.last) {
    pollAnchor.last = threeAnchorVersion();
    schedule();
  }
  anchorTimer = requestAnimationFrame(pollAnchor);
}
pollAnchor.last = -1;
watch(() => store.viewMode, (v) => {
  if (v === '3d') {
    if (!anchorTimer) pollAnchor();
  } else if (anchorTimer) {
    cancelAnimationFrame(anchorTimer);
    anchorTimer = 0;
  }
});
onMounted(() => { window.addEventListener('resize', schedule); nextTick(schedule); });
onBeforeUnmount(() => {
  window.removeEventListener('resize', schedule);
  if (raf) cancelAnimationFrame(raf);
  if (anchorTimer) cancelAnimationFrame(anchorTimer);
});
</script>

<template>
  <div class="ctx" :style="{ top: pos.top + 'px', right: pos.right + 'px' }">
    <div class="ctx-tag">
      <i :class="'dot ' + kind"></i>{{ label }}
    </div>

    <div class="ctx-actions">
      <button v-if="kind === 'wall'" class="act primary" @click="addBlock">＋ 添加柜体块</button>
      <button
        v-if="kind === 'wall' && canDrawWall"
        class="act"
        :class="{ on: store.wallDraw }"
        title="在平面图上按下并拖拽，拉出一面新墙；起点/终点可落在任意墙的中段（T 型接头）"
        @click="toggleWallDraw"
      >{{ store.wallDraw ? '✕ 结束画墙' : '✎ 画墙' }}</button>
      <button v-if="kind === 'wall' && store.wall.cabinets.length === 0 && store.wall.blocks.length === 0" class="act" @click="store.addCanvas()">＋ 新建画布</button>

      <button v-if="kind === 'block'" class="act primary" @click="gen">生成柜子</button>
      <button v-if="kind === 'block'" class="act" @click="addBlock">＋ 再加一块</button>

      <template v-if="kind === 'cabinet' || kind === 'board'">
        <button class="act" @click="split('h')">横分层</button>
        <button class="act" @click="split('v')">纵分层</button>
      </template>
      <button v-if="kind === 'cabinet'" class="act" @click="addBlock">＋ 柜体块</button>

      <template v-if="kind === 'cabinet'">
        <button class="act" title="绕柜体自身中心逆时针旋转 90°" @click="rotateCab(-90)">↶ 90°</button>
        <button class="act" title="绕柜体自身中心顺时针旋转 90°" @click="rotateCab(90)">↷ 90°</button>
        <span class="rot-readout" title="当前朝向（度）">{{ cabRot }}°</span>
        <button class="act" title="左右镜像（门开向 / 抽屉 / 圆角 / 陈设一起翻）" @click="mirrorCab()">⇋ 镜像</button>
      </template>

      <template v-if="kind === 'multi'">
        <button class="act" :disabled="multiCabCount < 3" :title="multiCabCount < 3 ? '至少选中 3 个柜体' : '均分柜间空隙'" @click="store.distribute('x')">横向等分</button>
        <button class="act" :disabled="multiCabCount < 3" :title="multiCabCount < 3 ? '至少选中 3 个柜体' : '均分柜间空隙'" @click="store.distribute('y')">纵向等分</button>
        <button class="act" @click="store.duplicateSelection()">复制一份</button>
      </template>

      <template v-if="kind === 'decor'">
        <button class="act" title="绕 Y 轴逆时针旋转 90°" @click="rotate(-90)">↶ 90°</button>
        <button class="act" title="绕 Y 轴顺时针旋转 90°" @click="rotate(90)">↷ 90°</button>
        <span class="rot-readout" title="当前朝向（度）">{{ decorRot }}°</span>
      </template>

      <button
        v-if="kind !== 'wall'"
        class="act danger"
        :disabled="!store.canDelete"
        :title="store.canDelete ? '删除选中元素' : '开放格不可删除'"
        @click="del"
      >删除</button>
    </div>
  </div>
</template>

<style scoped>
.ctx {
  position: absolute;
  z-index: 12;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
  pointer-events: none;
}
.ctx-tag {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 24px;
  padding: 0 10px;
  border-radius: var(--radius-pill);
  background: var(--glass-strong);
  border: 1px solid var(--border);
  font-size: 11px;
  font-weight: 500;
  color: var(--text-2);
  box-shadow: 0 1px 2px rgba(16, 24, 40, 0.06), 0 6px 16px -10px rgba(16, 24, 40, 0.3);
  pointer-events: auto;
  max-width: 460px;
  white-space: nowrap;
  overflow: hidden;
}
.ctx-tag .dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--text-3);
  box-shadow: 0 0 0 2px rgba(124, 135, 148, 0.18);
  flex-shrink: 0;
}
.ctx-tag .dot.cabinet { background: var(--accent); box-shadow: 0 0 0 2px rgba(156, 101, 8, 0.18); }
.ctx-tag .dot.board { background: var(--select); box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.16); }
.ctx-tag .dot.block { background: var(--ink-300); box-shadow: 0 0 0 2px rgba(157, 167, 179, 0.2); }
.ctx-tag .dot.divider { background: var(--ink-400); box-shadow: 0 0 0 2px rgba(124, 135, 148, 0.18); }
.ctx-tag .dot.multi { background: var(--ink-600); box-shadow: 0 0 0 2px rgba(73, 83, 95, 0.18); }
.ctx-tag .dot.opening { background: var(--select); box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.16); }
.ctx-tag .dot.wall { background: var(--select); box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.16); }
.ctx-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  pointer-events: auto;
  background: var(--glass-strong);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 5px;
  box-shadow: 0 2px 4px rgba(16, 24, 40, 0.06), 0 14px 30px -12px rgba(16, 24, 40, 0.34);
}
.ctx-actions:empty { display: none; }
.act {
  height: 28px;
  padding: 0 9px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--text-2);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: background var(--dur-1) var(--ease), border-color var(--dur-1) var(--ease),
    color var(--dur-1) var(--ease), box-shadow var(--dur-1) var(--ease);
}
.act:hover:not(:disabled) { background: var(--hover-bg); color: var(--text); }
.act.primary {
  background: var(--primary);
  border-color: var(--primary);
  color: var(--on-primary);
  font-weight: 600;
  box-shadow: 0 1px 2px rgba(16, 24, 40, 0.2), var(--shadow-inset);
}
.act.primary:hover:not(:disabled) { background: var(--primary-dark); color: var(--on-primary); }
.act.on {
  background: var(--card-active-bg);
  border-color: var(--accent);
  color: var(--text);
}
.act.danger { color: var(--danger); }
.act.danger:hover:not(:disabled) { background: var(--danger-soft); color: var(--danger); }
.act:disabled { opacity: 0.4; cursor: not-allowed; }
.rot-readout {
  display: inline-flex;
  align-items: center;
  height: 26px;
  padding: 0 7px;
  border-radius: 6px;
  background: var(--surface-2);
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--text-2);
  white-space: nowrap;
}
@media (max-width: 1180px) {
}
</style>
