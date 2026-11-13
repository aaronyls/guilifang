<script setup>
import { computed, ref, onMounted, onBeforeUnmount, watch, nextTick } from 'vue';
import { useDesignStore } from '../store/design.js';
import { S, PAD } from '../core/constants.js';
/* M2.1 取景器（Lead 并行落地）：命名空间导入 + 存在性兜底，接口未就绪时不阻塞页面 */
import * as render2dNS from '../core/render2d.js';
import Canvas2D from './Canvas2D.vue';
import Canvas3D from './Canvas3D.vue';
import CtxToolbar from './CtxToolbar.vue';
import MiniPlan from './MiniPlan.vue';

const store = useDesignStore();
const scrollEl = ref(null);

const is2d = computed(() => store.viewMode === '2d');
/* M2.3：顶部 Tab 直接切换「平面图 / 2D 立面 / 3D」，不再依赖双击墙或 Esc 退出平面图
 * v3.6：顺序改为「平面图」在最左（平面图是主要上手视图） */
function switchViewTab(mode) {
  store.viewMode = '2d';
  if (store.canvasMode !== mode) store.setCanvasMode(mode);
}

/* ---------- 3D 画布按需挂载 ----------
 * 以前用 v-show：Canvas3D 组件一直挂着，onMounted 里就把 three.min.js
 * （670KB）拉下来 —— 用户只想在 2D 里建柜体，却先等 3D 引擎下载完。
 * 改成 v-if：只有切到 3D 才挂载 → three.js / GLTFLoader / 模型全部推迟，
 * 首屏只剩业务代码，操作页面秒开。 */
const show3d = ref(false);
watch(() => store.viewMode, (v) => {
  if (v === '3d') show3d.value = true;
}, { immediate: true });

/* ---------- 自适应缩放：画布永远完整落在可视区（平板必需） ---------- */
let userScale = 1;    // 用户相对"最佳适配"的缩放倍数
let lastFit = 1;
let ro = null;

function fitScale() {
  const el = scrollEl.value;
  if (!el) return 1;
  const cw = Math.max(200, el.clientWidth - 28);
  const ch = Math.max(200, el.clientHeight - 28);
  /* M2 平面图：取景按「所有墙段包围盒 + 墙厚 + padding」，viewBox 单位=mm，
   * 不能再按活动墙的 w/h 算（会切掉别的墙）。 */
  if (store.canvasMode === 'floorplan') {
    const vp = typeof render2dNS.floorplanViewport === 'function' ? render2dNS.floorplanViewport(store.room) : null;
    if (vp && vp.vbW > 0 && vp.vbH > 0) return Math.min(cw / vp.vbW, ch / vp.vbH);
  }
  const vbW = store.wall.w * S + PAD * 2;
  const vbH = store.wall.h * S + PAD * 2;
  return Math.min(1, cw / vbW, ch / vbH);
}

function applyFit() {
  lastFit = fitScale();
  /* 用户 #5：大平面图要能整体缩到 30% 以下查看 */
  const z = Math.max(0.05, Math.min(4, lastFit * userScale));
  store.zoom = +z.toFixed(3);
}

/* 用户 #5：缩放范围放开到 8%–400%，滚轮/± 按比例缩放 */
const ZOOM_MIN = 0.08;
const ZOOM_MAX = 4;
const ZOOM_STEP = 1.1;
function setZoom(z) {
  const next = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z));
  userScale = next / (lastFit || 1);
  applyFit();
}
function zoomBy(factor) { setZoom(store.zoom * factor); }
function onWheel(e) {
  if (!is2d.value) return;
  e.preventDefault();
  zoomBy(e.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP);
}

onMounted(() => {
  nextTick(applyFit);
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => applyFit());
    if (scrollEl.value) ro.observe(scrollEl.value);
  }
  window.addEventListener('resize', applyFit);
});
onBeforeUnmount(() => {
  if (ro) ro.disconnect();
  window.removeEventListener('resize', applyFit);
});
/* 视图切换 / 墙数 / 空间 / 活动墙变化 → 重新适配取景（top 视图跟随当前墙） */
watch(
  () => [store.canvasMode, store.wallCount, store.currentCanvas, store.room.activeWallIdx],
  () => nextTick(applyFit),
);
/* 墙面尺寸变化 → 立面重新适配。
 * 平面图里不能跟：拖端点会连续改墙长，重算 zoom 会让「屏幕 → mm」比例
 * 在拖拽中反复变化，形成缩放正反馈（墙长会直接冲上 20000 上限）。 */
watch(
  () => [store.wall.w, store.wall.h],
  () => {
    if (store.canvasMode === 'floorplan' || store.drag) return;
    nextTick(applyFit);
  },
);
/* 平面图/顶视图拖拽结束后再按新取景适配一次 */
watch(
  () => store.drag,
  (d) => { if (!d && store.canvasMode !== 'elevation') nextTick(applyFit); },
);

</script>

<template>
  <main class="canvas-area">
    <!-- M2.2 用户 #4：画布左上角半透明迷你平面图（2D 下始终显示，含单墙），点击进入平面图 -->
    <MiniPlan v-if="is2d && store.canvasMode !== 'floorplan'" />

    <!-- 用户实测（v3.6）：平面图是主要上手视图，排到最左 -->
    <div class="view-tabs">
      <button :class="{ active: is2d && store.canvasMode === 'floorplan' }"
        data-role="tab-floorplan" @click="switchViewTab('floorplan')">平面图</button>
      <button :class="{ active: is2d && store.canvasMode === 'elevation' }"
        data-role="tab-elevation" @click="switchViewTab('elevation')">2D 立面</button>
      <button :class="{ active: !is2d }" data-role="tab-3d"
        @click="store.viewMode = '3d'">3D 效果</button>
    </div>

    <div ref="scrollEl" class="canvas-scroll" :class="{ 'is-3d': !is2d }" @wheel="onWheel">
      <Canvas2D v-show="is2d" />
      <Canvas3D v-if="show3d" v-show="!is2d" />
    </div>

    <CtxToolbar />

    <div v-if="is2d" class="zoom">
      <button title="缩小" @click="zoomBy(1 / ZOOM_STEP)">−</button>
      <span class="pct">{{ Math.round(store.zoom * 100) }}%</span>
      <button title="放大" @click="zoomBy(ZOOM_STEP)">＋</button>
    </div>
  </main>
</template>

<style scoped>
.canvas-area {
  flex: 1;
  position: relative;
  display: flex;
  flex-direction: column;
  background: var(--canvas);
  min-width: 0;
  transition: background 0.25s;
}
.view-tabs {
  position: absolute;
  top: 10px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 10;
  display: flex;
  background: var(--panel);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius);
  padding: 2px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.06);
}
.view-tabs button {
  height: 26px;
  padding: 0 18px;
  border: none;
  background: transparent;
  border-radius: var(--radius-sm);
  cursor: pointer;
  font-size: 12px;
  color: var(--text-2);
  transition: 0.15s;
}
.view-tabs button.active { background: var(--primary); color: var(--on-primary); }
.canvas-scroll { flex: 1; overflow: hidden; position: relative; display: flex; align-items: center; justify-content: center; }
.canvas-scroll.is-3d { overflow: hidden; }
.zoom {
  position: absolute;
  right: 14px;
  bottom: 14px;
  background: var(--panel);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius);
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.06);
  z-index: 10;
}
.zoom button {
  width: 26px;
  height: 26px;
  border: none;
  background: transparent;
  cursor: pointer;
  font-size: 14px;
  color: var(--text-2);
  border-radius: 5px;
}
.zoom button:hover { background: var(--hover-bg); }
.zoom .pct { font-size: 12px; color: var(--text-2); min-width: 42px; text-align: center; }
</style>
