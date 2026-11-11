<script setup>
/* =============================================================
 * M2.1 用户 #4：画布左上角的半透明「迷你平面图」
 *  - 约 176×132，用线条画当前空间全部墙体；活动/选中墙蓝色高亮；
 *  - 整块可点 → 进入平面图视图（floorplan 模式下由 CanvasPanel 隐藏）；
 *  - 半透明底 + 轻阴影，暗色主题跟随 store.theme；
 *  - 3D 模式下 CanvasPanel 不渲染它（is2d 条件在外层）。
 * ============================================================= */
import { computed } from 'vue';
import { useDesignStore } from '../store/design.js';
/* 命名空间导入：renderMiniPlanSVG 由 Lead 并行落地，未就绪时用本组件的线条兜底。 */
import * as render2dNS from '../core/render2d.js';

const store = useDesignStore();

const selectedWallId = computed(() => {
  const sel = store.selection;
  return sel && sel.type === 'wall' ? sel.wallId : null;
});

/* 兜底：Lead 的 renderMiniPlanSVG 未就绪时，用墙段端点画极简线条图 */
function fallbackSvg() {
  const walls = (store.room && store.room.walls) || [];
  if (!walls.length) return '<svg viewBox="0 0 176 120" xmlns="http://www.w3.org/2000/svg"></svg>';
  const segs = walls.map((w) => {
    const a = ((Number(w.angle) || 0) * Math.PI) / 180;
    const x = Number(w.x) || 0;
    const y = Number(w.y) || 0;
    const len = Number(w.length) || 0;
    return { id: w.id, x, y, ex: x + len * Math.cos(a), ey: y + len * Math.sin(a) };
  });
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  segs.forEach((s) => {
    minX = Math.min(minX, s.x, s.ex); maxX = Math.max(maxX, s.x, s.ex);
    minY = Math.min(minY, s.y, s.ey); maxY = Math.max(maxY, s.y, s.ey);
  });
  const span = Math.max(maxX - minX, maxY - minY, 1);
  const pad = Math.max(60, span * 0.08);
  const vbW = Math.max(1, maxX - minX + pad * 2);
  const vbH = Math.max(1, maxY - minY + pad * 2);
  const sw = Math.max(vbW, vbH) / 45;
  const activeId = store.activeWallId;
  const selId = selectedWallId.value;
  const lines = segs.map((s) => {
    const hot = s.id === activeId || s.id === selId;
    return `<line x1="${s.x}" y1="${s.y}" x2="${s.ex}" y2="${s.ey}" stroke="${hot ? '#2563EB' : '#6b7280'}" stroke-width="${sw}" stroke-linecap="round"/>`;
  }).join('');
  return `<svg viewBox="${minX - pad} ${minY - pad} ${vbW} ${vbH}" xmlns="http://www.w3.org/2000/svg">${lines}</svg>`;
}

const miniSvg = computed(() => {
  if (typeof render2dNS.renderMiniPlanSVG === 'function') {
    return render2dNS.renderMiniPlanSVG(store.room, {
      activeWallId: store.activeWallId,
      selectedWallId: selectedWallId.value,
    });
  }
  return fallbackSvg();
});

function openFloorplan() {
  if (typeof store.setCanvasMode === 'function') store.setCanvasMode('floorplan');
}
</script>

<template>
  <div
    class="mini-plan"
    :class="{ dark: store.theme === 'dark' }"
    data-role="mini-plan"
    role="button"
    tabindex="0"
    title="点击进入平面图（查看/编辑全部墙面）"
    @click="openFloorplan"
    @keydown.enter.prevent="openFloorplan"
    @keydown.space.prevent="openFloorplan"
  >
    <div class="mp-canvas" v-html="miniSvg"></div>
    <div class="mp-cap">平面图</div>
  </div>
</template>

<style scoped>
.mini-plan {
  position: absolute;
  top: 10px;
  left: 12px;
  width: 176px;
  height: 132px;
  z-index: 9;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.72);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.08);
  cursor: pointer;
  user-select: none;
  transition: background var(--dur-1) var(--ease), border-color var(--dur-1) var(--ease),
    box-shadow var(--dur-1) var(--ease);
}
.mini-plan.dark { background: rgba(31, 33, 38, 0.72); }
.mini-plan:hover {
  background: rgba(255, 255, 255, 0.9);
  border-color: var(--active-border);
  box-shadow: 0 3px 14px rgba(0, 0, 0, 0.14);
}
.mini-plan.dark:hover { background: rgba(31, 33, 38, 0.9); }
.mini-plan .mp-canvas { flex: 1; min-height: 0; pointer-events: none; }
.mini-plan :deep(svg) { display: block; width: 100%; height: 100%; }
.mini-plan .mp-cap {
  flex-shrink: 0;
  height: 16px;
  line-height: 16px;
  text-align: center;
  font-size: 10.5px;
  color: var(--text-3);
  border-top: 1px solid var(--border);
  background: rgba(255, 255, 255, 0.35);
}
.mini-plan.dark .mp-cap { background: rgba(0, 0, 0, 0.18); }
.mini-plan:hover .mp-cap { color: var(--text-2); }
</style>
