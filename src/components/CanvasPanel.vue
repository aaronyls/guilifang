<script setup>
import { computed, ref, onMounted, onBeforeUnmount, watch, nextTick } from 'vue';
import { useDesignStore } from '../store/design.js';
import { S, PAD } from '../core/constants.js';
import Canvas2D from './Canvas2D.vue';
import Canvas3D from './Canvas3D.vue';
import CtxToolbar from './CtxToolbar.vue';

const store = useDesignStore();
const scrollEl = ref(null);

const is2d = computed(() => store.viewMode === '2d');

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
  const vbW = store.wall.w * S + PAD * 2;
  const vbH = store.wall.h * S + PAD * 2;
  const cw = Math.max(200, el.clientWidth - 28);
  const ch = Math.max(200, el.clientHeight - 28);
  return Math.min(1, cw / vbW, ch / vbH);
}

function applyFit() {
  lastFit = fitScale();
  const z = Math.max(0.15, Math.min(2.5, lastFit * userScale));
  store.zoom = +z.toFixed(3);
}

function setZoom(z) {
  const next = Math.max(0.3, Math.min(2.5, z));
  userScale = next / (lastFit || 1);
  applyFit();
}
function onWheel(e) {
  if (!is2d.value) return;
  e.preventDefault();
  setZoom(store.zoom + (e.deltaY < 0 ? 0.06 : -0.06));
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
/* 墙面尺寸变了要重新适配 */
watch(() => [store.wall.w, store.wall.h], () => nextTick(applyFit));

</script>

<template>
  <main class="canvas-area">
    <div class="view-tabs">
      <button :class="{ active: is2d }" @click="store.viewMode = '2d'">2D 立面</button>
      <button :class="{ active: !is2d }" @click="store.viewMode = '3d'">3D 效果</button>
    </div>

    <div ref="scrollEl" class="canvas-scroll" :class="{ 'is-3d': !is2d }" @wheel="onWheel">
      <Canvas2D v-show="is2d" />
      <Canvas3D v-if="show3d" v-show="!is2d" />
    </div>

    <CtxToolbar />

    <div v-if="is2d" class="zoom">
      <button @click="setZoom(store.zoom - 0.1)">−</button>
      <span class="pct">{{ Math.round(store.zoom * 100) }}%</span>
      <button @click="setZoom(store.zoom + 0.1)">＋</button>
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
