<script setup>
import { computed, ref, onMounted, onBeforeUnmount } from 'vue';
import { useDesignStore } from '../store/design.js';
import {
  renderWallSVG, blockHandles, genBtnRect, cabMoveHandle,
  hitDivider, hitCellHandle, cabOrigin, bodyOrigin, hitDecor, hitDecorAnywhere, pickAt2D,
} from '../core/render2d.js';
import { S, PAD } from '../core/constants.js';
import { overlaps, resolvePosition, snapMove } from '../core/geometry.js';
import { cellIndexAt, panelAt } from '../core/cabinet.js';
import { DECOR_BY_ID } from '../data/decor.js';
import { TYPE_NAMES } from '../data/index.js';
import { ElMessage } from 'element-plus';

const store = useDesignStore();
const stageEl = ref(null);
const cursor = ref('default');

const svgString = computed(() => renderWallSVG(
  store.wall, store.theme, store.selection, store.styleIdx,
  { grid: store.showGrid, snapLines: store.snapLines, doors: store.showDoors, hover: store.hover },
));

/* 统一的选中入口：Shift 点击 = 加入/移出多选 */
function select(sel, ev) {
  if (ev && ev.shiftKey && sel && sel.id && (sel.type === 'cabinet' || sel.type === 'block')) {
    store.toggleMulti(sel.id);
    return;
  }
  store.setSelection(sel);
}

function inRect(mx, my, r) {
  return mx >= r.x && mx <= r.x + r.w && my >= r.y && my <= r.y + r.h;
}

function svgEl() {
  return stageEl.value ? stageEl.value.querySelector('svg') : null;
}

function toCanvas(ev, svg) {
  const wall = store.wall;
  const rect = svg.getBoundingClientRect();
  const vbW = wall.w * S + PAD * 2, vbH = wall.h * S + PAD * 2;
  return { mx: ((ev.clientX - rect.left) * vbW) / rect.width, my: ((ev.clientY - rect.top) * vbH) / rect.height };
}

function resizeBlock(b, drag, dx, dy, wall) {
  const o = drag.orig;
  let x = o.x, y = o.y, w = o.w, h = o.h;
  if (drag.handle.includes('e')) w = o.w + dx;
  if (drag.handle.includes('w')) w = o.w - dx;
  if (drag.handle.includes('s')) h = o.h + dy;
  if (drag.handle.includes('n')) h = o.h - dy;
  const MIN = 100;
  if (w < MIN) w = MIN;
  if (h < MIN) h = MIN;
  if (drag.handle.includes('w')) x = o.x + o.w - w;
  if (drag.handle.includes('n')) y = o.y + o.h - h;
  x = Math.max(0, x);
  y = Math.max(0, y);
  if (x + w > wall.w) w = wall.w - x;
  if (y + h > wall.h) h = wall.h - y;
  b.x = Math.round(x); b.y = Math.round(y); b.w = Math.round(w); b.h = Math.round(h);
}

function onMouseDown(ev) {
  if (ev.button !== 0) return;
  ev.preventDefault();
  const svg = svgEl();
  if (!svg) return;
  const { mx, my } = toCanvas(ev, svg);
  const wall = store.wall;
  const selection = store.selection;

  /* 1. 预留块：生成柜子按钮 + 拉伸手柄 */
  const sb = store.curBlock;
  if (sb) {
    if (inRect(mx, my, genBtnRect(sb))) { store.genTargetId = sb.id; return; }
    for (const [h, hx, hy] of blockHandles(sb)) {
      if (Math.abs(mx - hx) <= 7 && Math.abs(my - hy) <= 7) {
        store.setDrag({ type: 'resize', objType: 'block', id: sb.id, handle: h, startMx: mx, startMy: my, orig: { x: sb.x, y: sb.y, w: sb.w, h: sb.h } });
        return;
      }
    }
  }

  /* 2. 已选柜体：单元格边缘手柄 → 拖拽改变大小 */
  const selCb = store.curCabinet;
  if (selCb && selection.type === 'board') {
    const cell = selCb.cells[selection.boardIndex];
    if (cell) {
      const edge = hitCellHandle(selCb, cell, mx, my);
      if (edge) {
        store.setDrag({ type: 'cellEdge', id: selCb.id, cellIndex: selection.boardIndex, edge, lastMx: mx, lastMy: my });
        cursor.value = (edge === 'n' || edge === 's') ? 'ns-resize' : 'ew-resize';
        return;
      }
    }
  }

  /* 3. 柜体顶部上方的「✥」移动把手（在 bbox 之外，必须先于常规拾取） */
  for (let k = wall.cabinets.length - 1; k >= 0; k--) {
    const cb = wall.cabinets[k];
    if (cb.hidden) continue;
    if (selection && selection.id === cb.id) {
      const mh = cabMoveHandle(cb);
      if (inRect(mx, my, mh)) {
        store.setSelection({ type: 'cabinet', id: cb.id });
        store.setDrag({ type: 'move', objType: 'cabinet', id: cb.id, startMx: mx, startMy: my, orig: { x: cb.x, y: cb.y } });
        return;
      }
    }
  }

  /* 4. 全局拾取：按真实绘制层级（陈设 → 跨格门板 → 分格线 → 单元格 → 柜体 → 预留块）
   *    —— 修复「挂在柜外的物品（墙面 / 地面 / 柜顶）点不中」的问题：
   *    以前装饰品只在「点击点落在柜体轮廓内」时才参与命中。 */
  const hit = pickAt2D(wall, mx, my);

  if (hit) {
    if (hit.type === 'decor') {
      store.setSelection({ type: 'decor', id: hit.id, decorId: hit.decorId });
      const dec = (wall.cabinets.find((c) => c.id === hit.id) || {}).decos;
      const dd = dec && dec.find((x) => x.did === hit.decorId);
      if (dd) {
        store.setDrag({
          type: 'decor', id: hit.id, decorId: hit.decorId,
          startMx: mx, startMy: my, orig: { x: dd.x, y: dd.y },
        });
        cursor.value = 'move';
      }
      return;
    }
    if (hit.type === 'panel') {
      store.setSelection({ type: 'panel', id: hit.id, pid: hit.pid });
      return;
    }
    if (hit.type === 'divider') {
      store.setSelection(hit);
      store.setDrag({ type: 'divider', id: hit.id, dir: hit.dir, pos: hit.pos, lastMx: mx, lastMy: my });
      cursor.value = hit.dir === 'h' ? 'ns-resize' : 'ew-resize';
      return;
    }
    if (hit.type === 'board') {
      store.setSelection({ type: 'board', id: hit.id, boardIndex: hit.boardIndex });
      return;
    }
    if (hit.type === 'cabinet') {
      const cb = wall.cabinets.find((c) => c.id === hit.id);
      if (!cb) { store.setSelection({ type: 'wall' }); return; }
      select({ type: 'cabinet', id: cb.id }, ev);
      if (ev.shiftKey) return;
      /* 边框带 → 拖动柜体；内部 → 只选中 */
      const { bx, by, W, H } = cabOrigin(cb);
      const EDGE = 14;
      const inEdge = mx < bx + EDGE || mx > bx + W - EDGE || my < by + EDGE || my > by + H - EDGE;
      if (inEdge) {
        store.setDrag({ type: 'move', objType: 'cabinet', id: cb.id, startMx: mx, startMy: my, orig: { x: cb.x, y: cb.y } });
      }
      return;
    }
    if (hit.type === 'block') {
      const b = wall.blocks.find((x) => x.id === hit.id);
      select({ type: 'block', id: hit.id }, ev);
      if (ev.shiftKey || !b) return;
      store.setDrag({ type: 'move', objType: 'block', id: b.id, startMx: mx, startMy: my, orig: { x: b.x, y: b.y } });
      return;
    }
  }

  store.setSelection({ type: 'wall' });
}

function onMouseMove(ev) {
  const svg = svgEl();
  if (!svg) return;
  const { mx, my } = toCanvas(ev, svg);
  const drag = store.drag;

  /* 无拖拽时给出光标提示 + 悬停轮廓 */
  if (!drag) {
    let c = 'default';
    const cb = store.curCabinet;
    if (cb) {
      const d = hitDivider(cb, mx, my);
      if (d) c = d.dir === 'h' ? 'ns-resize' : 'ew-resize';
      else if (store.selection.type === 'board') {
        const cell = cb.cells[store.selection.boardIndex];
        const e = cell ? hitCellHandle(cb, cell, mx, my) : null;
        if (e) c = (e === 'n' || e === 's') ? 'ns-resize' : 'ew-resize';
      }
    }
    cursor.value = c;
    /* 悬停：浅色外轮廓。setHover 内部只在对象变化时写 state，
     * 所以这里可以每次 pointermove 都调，不会引起无谓重绘。 */
    const hv = pickAt2D(store.wall, mx, my);
    store.setHover(hv ? { ...hv } : null);
    return;
  }

  const wall = store.wall;

  if (drag.type === 'move') {
    const dx = (mx - drag.startMx) / S;
    const dy = (my - drag.startMy) / S;
    const obj = drag.objType === 'block' ? store.blockById(drag.id) : store.cabinetById(drag.id);
    if (!obj) return;
    const res = resolvePosition(wall, obj, drag.orig.x + dx, drag.orig.y + dy);
    if (!res) return;
    let nx = res.x, ny = res.y;
    let lines = [];
    /* 吸附：把边精确对到墙边界或其它柜体的边 */
    if (store.showSnap) {
      const sn = snapMove(wall, obj, nx, ny);
      if (sn.lines.length) {
        const fixed = resolvePosition(wall, obj, sn.x, sn.y);
        if (fixed) {
          nx = fixed.x; ny = fixed.y;
          lines = sn.lines.filter((l) => (l.axis === 'x' ? Math.abs(nx - sn.x) < 2 : Math.abs(ny - sn.y) < 2));
        }
      }
    }
    obj.x = nx; obj.y = ny;
    store.setSnapLines(lines);
    return;
  }

  if (drag.type === 'resize') {
    const dx = (mx - drag.startMx) / S;
    const dy = (my - drag.startMy) / S;
    const b = store.blockById(drag.id);
    if (!b) return;
    const orig = { x: b.x, y: b.y, w: b.w, h: b.h };
    resizeBlock(b, drag, dx, dy, wall);
    const others = [...wall.blocks, ...wall.cabinets].filter((o) => o.id !== b.id);
    if (others.some((o) => overlaps(b.x, b.y, b.w, b.h, o.x, o.y, o.w, o.h))) {
      b.x = orig.x; b.y = orig.y; b.w = orig.w; b.h = orig.h;
    }
    return;
  }

  if (drag.type === 'divider') {
    const d = drag.dir === 'h' ? (my - drag.lastMy) / S : (mx - drag.lastMx) / S;
    if (!d) return;
    drag.pos = store.dragDivider(drag.id, drag.dir, drag.pos, d);
    drag.lastMx = mx;
    drag.lastMy = my;
    return;
  }

  if (drag.type === 'cellEdge') {
    let d = 0;
    if (drag.edge === 'n' || drag.edge === 's') d = (my - drag.lastMy) / S;
    else d = (mx - drag.lastMx) / S;
    if (!d) return;
    store.dragCellEdge(drag.id, drag.cellIndex, drag.edge, d);
    drag.lastMx = mx;
    drag.lastMy = my;
    return;
  }

  /* 拖动柜内陈设：位置夹在柜身内空里，拖出柜子也不会飘走 */
  if (drag.type === 'decor') {
    const cb = store.cabinetById(drag.id);
    if (!cb) return;
    const dx = (mx - drag.startMx) / S;
    const dy = (my - drag.startMy) / S;
    store.moveDecor(cb, drag.decorId, drag.orig.x + dx, drag.orig.y + dy);
  }
}

/* ---------- 从预置面板拖入装饰品 ---------- */
function onDragOver(ev) {
  ev.preventDefault();
  ev.dataTransfer.dropEffect = 'copy';
  cursor.value = 'copy';
}

function onDragLeave() {
  if (!store.drag) cursor.value = 'default';
}

function onDrop(ev) {
  ev.preventDefault();
  cursor.value = 'default';
  const raw = ev.dataTransfer.getData('application/x-decor') || ev.dataTransfer.getData('text/plain');
  const item = DECOR_BY_ID[raw];
  if (!item) return;
  const svg = svgEl();
  if (!svg) return;
  const { mx, my } = toCanvas(ev, svg);
  const wall = store.wall;
  const list = wall.cabinets.filter((c) => !c.hidden);
  if (!list.length) {
    ElMessage.warning('画布上还没有柜体，先拖一个柜子进来');
    return;
  }

  /* 落点可以在墙面的任何位置：优先用「轮廓包含该点」的柜体作宿主，
   * 否则用离落点最近的那个 —— 陈设坐标是宿主柜身坐标，可以越出柜身。 */
  const host = list.find((cb) => {
    const cab = cabOrigin(cb);
    return mx >= cab.bx && mx <= cab.bx + cab.W && my >= cab.by && my <= cab.by + cab.H;
  }) || list.reduce((best, cb) => {
    const cab = cabOrigin(cb);
    const d2 = (mx - (cab.bx + cab.W / 2)) ** 2 + (my - (cab.by + cab.H / 2)) ** 2;
    return !best || d2 < best.d2 ? { cb, d2 } : best;
  }, null).cb;

  const bo = bodyOrigin(host);
  const bx = (mx - bo.x) / S;
  const by = (my - bo.y) / S;
  store.addDecor(host, item, { x: bx, y: by });
}

function onMouseUp() {
  if (store.drag) store.clearDrag();
  if (store.snapLines.length) store.setSnapLines([]);
  cursor.value = 'default';
}

onMounted(() => {
  /* PointerEvent 同时覆盖鼠标与触屏（iPad 现场量房可直接拖） */
  window.addEventListener('pointermove', onMouseMove, { passive: true });
  window.addEventListener('pointerup', onMouseUp);
  window.addEventListener('pointercancel', onMouseUp);
});
onBeforeUnmount(() => {
  window.removeEventListener('pointermove', onMouseMove);
  window.removeEventListener('pointerup', onMouseUp);
  window.removeEventListener('pointercancel', onMouseUp);
});
</script>

<template>
  <div
    ref="stageEl"
    class="canvas-stage"
    :style="{ transform: 'scale(' + store.zoom + ')', cursor }"
    v-html="svgString"
    @pointerdown="onMouseDown"
    @dragover="onDragOver"
    @dragleave="onDragLeave"
    @drop="onDrop"
  ></div>
</template>

<style scoped>
.canvas-stage {
  position: relative;
  transform-origin: center center;
  touch-action: none;
}
.canvas-stage :deep(svg) {
  display: block;
  box-shadow: 0 3px 18px rgba(0, 0, 0, 0.1);
  border-radius: 2px;
}
</style>
