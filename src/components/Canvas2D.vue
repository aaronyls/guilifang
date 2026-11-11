<script setup>
import { computed, ref, onMounted, onBeforeUnmount } from 'vue';
import { useDesignStore } from '../store/design.js';
import {
  renderWallSVG, renderFloorplanSVG, floorplanSegments, blockHandles, genBtnRect, cabMoveHandle,
  hitDivider, hitCellHandle, cabOrigin, bodyOrigin, hitDecor, hitDecorAnywhere, pickAt2D,
} from '../core/render2d.js';
/* M2.1 新渲染器（Lead 并行落地）：用命名空间导入，接口还没落盘时页面不崩，
 * 落地后自动生效（top 视图 / 只在平面图增强里用到）。 */
import * as render2dNS from '../core/render2d.js';
import { S, PAD } from '../core/constants.js';
import { overlaps, resolvePosition, snapMove } from '../core/geometry.js';
import { cellIndexAt, panelAt } from '../core/cabinet.js';
import { DECOR_BY_ID } from '../data/decor.js';
import { TYPE_NAMES } from '../data/index.js';
import { ElMessage } from 'element-plus';

const store = useDesignStore();
const stageEl = ref(null);
const cursor = ref('default');

/* 2D 画布三种视图（M2/M2.1）：
 *   elevation = 单墙立面（原逻辑，一字不动）
 *   floorplan = 多墙平面图（俯视，viewBox 单位 = mm）
 *   top       = 顶视图（当前墙横向带 + 柜体按深度，调异形圆角用）
 * 组件层只做「按模式取渲染结果 + 指针换算」，绘制细节全在 render2d。 */
const svgString = computed(() => {
  const mode = store.canvasMode;
  if (mode === 'floorplan') {
    return renderFloorplanSVG(store.room, store.theme, store.selection, store.styleIdx, { grid: store.showGrid });
  }
  if (mode === 'top') {
    if (typeof render2dNS.renderTopViewSVG === 'function') {
      return render2dNS.renderTopViewSVG(store.room, store.theme, store.selection, store.styleIdx, {
        grid: store.showGrid, wallId: store.activeWallId,
      });
    }
    /* 顶视图渲染器尚未就绪时，临时用平面图兜底（避免白屏） */
    return renderFloorplanSVG(store.room, store.theme, store.selection, store.styleIdx, { grid: store.showGrid });
  }
  return renderWallSVG(
    store.wall, store.theme, store.selection, store.styleIdx,
    { grid: store.showGrid, snapLines: store.snapLines, doors: store.showDoors, hover: store.hover },
  );
});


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

/* 保存屏幕 → SVG 用户坐标的变换（拖拽期间冻结用） */
function captureCTM(svg) {
  try {
    const m = svg && svg.getScreenCTM && svg.getScreenCTM();
    if (m) return { a: m.a, b: m.b, c: m.c, d: m.d, e: m.e, f: m.f };
  } catch (e) { /* 忽略，回退 */ }
  return null;
}

function ptFromMatrix(ev, m) {
  if (!m) return null;
  try {
    const inv = new DOMMatrix([m.a, m.b, m.c, m.d, m.e, m.f]).inverse();
    const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(inv);
    if (Number.isFinite(p.x) && Number.isFinite(p.y)) return { x: p.x, y: p.y };
  } catch (e) { /* 忽略，回退 */ }
  return null;
}

/* ================= M2 平面图交互 =================
 * 平面图 SVG 的 viewBox 单位就是 mm，所以指针换算必须用 CTM 反变换；
 * 立面那套「rect.width / viewBox 宽」的比例换算在这里不成立（vbW 是 mm 不是 px）。
 * 平面图分支一律早退，绝不进入立面的命中/拖拽逻辑。 */
function floorplanPt(ev, svg) {
  const viaCtm = ptFromMatrix(ev, captureCTM(svg));
  if (viaCtm) return viaCtm;
  /* 回退：按 preserveAspectRatio=xMidYMid meet 等比换算（含上下/左右留白） */
  const vb = svg && svg.viewBox && svg.viewBox.baseVal;
  const rect = svg && svg.getBoundingClientRect();
  if (!vb || !rect || !rect.width || !rect.height) return null;
  const scale = Math.min(rect.width / vb.width, rect.height / vb.height);
  if (!scale) return null;
  const ox = rect.left + (rect.width - vb.width * scale) / 2;
  const oy = rect.top + (rect.height - vb.height * scale) / 2;
  return { x: vb.x + (ev.clientX - ox) / scale, y: vb.y + (ev.clientY - oy) / scale };
}

function floorplanTarget(ev) {
  const t = ev && ev.target;
  if (!t || typeof t.closest !== 'function') return { wallEl: null, endEl: null, cabEl: null };
  const endEl = t.closest('[data-wall-end]');
  const wallEl = t.closest('[data-wall]');
  const cabEl = t.closest('[data-cab]');
  if (endEl) return { wallEl, endEl, cabEl };
  /* 共享角点处：后画的墙「透明加宽命中线」会盖住前一面墙的端点手柄
   * （渲染顺序决定的），直接看 ev.target 会拖不动转角。这里用 elementsFromPoint
   * 取该点全部元素，手柄优先命中 —— 视觉上手柄就在最上层，交互应与视觉一致。 */
  if (typeof document.elementsFromPoint === 'function') {
    const list = document.elementsFromPoint(ev.clientX, ev.clientY) || [];
    const hit = list.find((el) => el && el.hasAttribute && el.hasAttribute('data-wall-end'));
    if (hit) return { wallEl: hit.closest('[data-wall]'), endEl: hit, cabEl };
  }
  return { wallEl, endEl: null, cabEl };
}

function selectWall(wallId) {
  if (!wallId) return;
  store.selectWall(wallId);
  store.setSelection({ type: 'wall', wallId });
}

/* 单击/拖拽判定阈值（px）：端点按下后位移 ≤4px 视为单击 = 从端点续接新墙 */
const CLICK_SLOP = 4;
const beyondSlop = (drag, ev) => Math.hypot(ev.clientX - drag.startX, ev.clientY - drag.startY) > CLICK_SLOP;

/* 平面图 pointerdown：
 *  端点手柄 → 记录起点：位移 ≤4px 松手 = 从该端点 +90° 续接新墙；>4px = 拖拽改墙长
 *  柜体     → 选中并准备「跨墙拖拽」（改归属墙 + 沿墙偏移）
 *  墙体/标注 → 选中该墙；预留块 → 只选中；空白 → 清回墙面选择 */
function onFloorplanDown(ev) {
  const { wallEl, endEl, cabEl } = floorplanTarget(ev);
  const end = endEl && endEl.getAttribute('data-wall-end');
  if (end && wallEl) {
    const wallId = wallEl.getAttribute('data-wall');
    if (!wallId) return;
    /* 拖拽期间冻结「屏幕 → mm」变换：平面图 viewBox 会随墙长变化重新取景
     * （SVG 宽度=mm 值，flex 居中会平移画布），用实时 CTM 逐帧换算会形成坐标反馈。
     * 快照在首次越过 4px 阈值时才提交 —— 单击建墙由 addWallFromPoint 自己 commit，
     * 这样一次交互只产生一条撤销记录，不会出现「按一次 Ctrl+Z 没反应」。 */
    store.drag = {
      type: 'wallEnd', wallId, end, ctm: captureCTM(svgEl()),
      startX: ev.clientX, startY: ev.clientY, moved: false,
    };
    cursor.value = 'grabbing';
    return;
  }
  if (cabEl) {
    const id = cabEl.getAttribute('data-cab');
    const room = store.room || {};
    const cb = id ? (room.cabinets || []).find((c) => c.id === id) : null;
    if (cb) {
      store.setSelection({ type: 'cabinet', id });
      store.drag = {
        type: 'cabDrag', id, ctm: captureCTM(svgEl()),
        startX: ev.clientX, startY: ev.clientY, moved: false,
      };
      cursor.value = 'grabbing';
      return;
    }
    /* 预留块不参与拖拽，只选中 */
    if (id) { store.setSelection({ type: 'block', id }); return; }
  }
  if (wallEl) {
    selectWall(wallEl.getAttribute('data-wall'));
    return;
  }
  store.setSelection({ type: 'wall' });
}

/* 平面图上距离指针最近的墙（点到线段距离；t 不夹取，允许柜体拖出墙端） */
function nearestPlanWall(pt) {
  if (typeof floorplanSegments !== 'function') return null;
  const segs = floorplanSegments(store.room) || [];
  let best = null;
  for (let i = 0; i < segs.length; i++) {
    const sg = segs[i];
    const vx = pt.x - sg.x, vy = pt.y - sg.y;
    const t = vx * sg.dx + vy * sg.dy;
    const tc = Math.max(0, Math.min(sg.len, t));
    const px = sg.x + sg.dx * tc, py = sg.y + sg.dy * tc;
    const d = Math.hypot(pt.x - px, pt.y - py);
    if (!best || d < best.d) best = { wallId: sg.id, t, d };
  }
  return best;
}

function onFloorplanMove(ev, svg) {
  const drag = store.drag;
  if (drag && drag.type === 'wallEnd') {
    if (!drag.moved) {
      if (!beyondSlop(drag, ev)) return;   // 还没到拖拽阈值：保持单击语义
      drag.moved = true;
      store.commit();                                            // 拖动开始：唯一一条撤销快照
    }
    const pt = ptFromMatrix(ev, drag.ctm) || floorplanPt(ev, svg);
    if (!pt) return;
    store.moveWallEndpoint(drag.wallId, drag.end, pt, { noCommit: true });
    cursor.value = 'grabbing';
    return;
  }
  if (drag && drag.type === 'cabDrag') {
    if (!drag.moved) {
      if (!beyondSlop(drag, ev)) return;
      drag.moved = true;
      store.commit();
    }
    const pt = ptFromMatrix(ev, drag.ctm) || floorplanPt(ev, svg);
    if (!pt) return;
    const hit = nearestPlanWall(pt);
    if (!hit) return;
    if (typeof store.moveCabinetInPlan !== 'function') return;
    const x = Math.round(hit.t / 10) * 10;
    store.moveCabinetInPlan(drag.id, { wallId: hit.wallId, x }, { noCommit: true });
    cursor.value = 'grabbing';
    return;
  }
  /* 无拖拽：端点给抓手，墙体/柜体给手型 */
  const { wallEl, endEl, cabEl } = floorplanTarget(ev);
  cursor.value = endEl ? 'grab' : ((wallEl || cabEl) ? 'pointer' : 'default');
}

/* ================= M2.1 顶视图交互 =================
 * 点柜体/墙带选中；拖选中柜体的 4 个角手柄调异形圆角（写 outline + cornerR）。
 * 角点是柜体局部坐标：tl=(x,0) tr=(x+w,0) br=(x+w,d) bl=(x,d)（x 沿墙，y 深度向下）。 */
const CORNER_DIRS = {
  tl: { sx: 1, sy: 1 },
  tr: { sx: -1, sy: 1 },
  br: { sx: -1, sy: -1 },
  bl: { sx: 1, sy: -1 },
};

function onTopDown(ev) {
  const t = ev && ev.target;
  if (!t || typeof t.closest !== 'function') return;
  const cornerEl = t.closest('[data-cab-corner]');
  const cabEl = t.closest('[data-cab]');
  const wallEl = t.closest('[data-wall]');
  if (cornerEl) {
    const id = cornerEl.getAttribute('data-cab');
    const corner = cornerEl.getAttribute('data-cab-corner');
    const cb = id ? (store.room.cabinets || []).find((c) => c.id === id) : null;
    if (!cb || !CORNER_DIRS[corner]) return;
    store.setSelection({ type: 'cabinet', id });
    store.commit();                                   // 一次拖角只进一条撤销记录
    store.drag = {
      type: 'cornerR', id, corner, ctm: captureCTM(svgEl()),
      cbx: Number(cb.x) || 0, cbw: Math.max(1, Number(cb.w) || 0), cbd: Math.max(1, Number(cb.d) || 600),
    };
    cursor.value = 'grabbing';
    return;
  }
  if (cabEl) {
    const id = cabEl.getAttribute('data-cab');
    if (id) store.setSelection({ type: 'cabinet', id });
    return;
  }
  if (wallEl) { selectWall(wallEl.getAttribute('data-wall')); return; }
  store.setSelection({ type: 'wall' });
}

/* 从指针位置算圆角半径：沿「角点 → 柜内对角」方向投影，10mm 取整、夹到 [0, min(w,d)/2−10] */
function cornerRadiusAt(drag, pt) {
  const dir = CORNER_DIRS[drag.corner];
  if (!dir) return 0;
  const cornerPos = {
    tl: { x: drag.cbx, y: 0 },
    tr: { x: drag.cbx + drag.cbw, y: 0 },
    br: { x: drag.cbx + drag.cbw, y: drag.cbd },
    bl: { x: drag.cbx, y: drag.cbd },
  }[drag.corner];
  const proj = ((pt.x - cornerPos.x) * dir.sx + (pt.y - cornerPos.y) * dir.sy) / Math.SQRT2;
  const maxR = Math.max(0, Math.min(drag.cbw, drag.cbd) / 2 - 10);
  return Math.max(0, Math.min(maxR, Math.round(proj / 10) * 10));
}

function onTopMove(ev, svg) {
  const drag = store.drag;
  if (drag && drag.type === 'cornerR') {
    if (typeof store.setCabinetCornerRadius !== 'function') return;
    const pt = ptFromMatrix(ev, drag.ctm) || floorplanPt(ev, svg);
    if (!pt) return;
    store.setCabinetCornerRadius(drag.id, drag.corner, cornerRadiusAt(drag, pt), { noCommit: true });
    cursor.value = 'grabbing';
    return;
  }
  const t = ev && ev.target;
  if (!t || typeof t.closest !== 'function') { cursor.value = 'default'; return; }
  if (t.closest('[data-cab-corner]')) cursor.value = 'grab';
  else if (t.closest('[data-cab]') || t.closest('[data-wall]')) cursor.value = 'pointer';
  else cursor.value = 'default';
}


/* 双击墙体 → 选中并回到该墙立面（平板现场快切视图） */
function onDblClick(ev) {
  if (store.canvasMode !== 'floorplan') return;
  const { wallEl } = floorplanTarget(ev);
  if (!wallEl) return;
  const wallId = wallEl.getAttribute('data-wall');
  if (!wallId) return;
  selectWall(wallId);
  store.setCanvasMode('elevation');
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
  /* 平面图/顶视图分支早退：不进入立面的任何命中/拖拽逻辑 */
  if (store.canvasMode === 'floorplan') { onFloorplanDown(ev); return; }
  if (store.canvasMode === 'top') { onTopDown(ev); return; }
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
  /* 平面图/顶视图分支早退：立面的悬停轮廓/吸附/拖拽一律不参与 */
  if (store.canvasMode === 'floorplan') { onFloorplanMove(ev, svg); return; }
  if (store.canvasMode === 'top') { onTopMove(ev, svg); return; }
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
  /* 平面图/顶视图没有「落进柜内陈设」的语义：不接收拖放，避免按立面坐标算错位置 */
  if (store.canvasMode !== 'elevation') { ev.dataTransfer.dropEffect = 'none'; return; }
  ev.dataTransfer.dropEffect = 'copy';
  cursor.value = 'copy';
}

function onDragLeave() {
  if (!store.drag) cursor.value = 'default';
}

function onDrop(ev) {
  ev.preventDefault();
  cursor.value = 'default';
  if (store.canvasMode !== 'elevation') return;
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

/* 平面图端点「单击」（位移 ≤4px）→ 从该端点 +90° 续接一面新墙并切到平面图 */
function addWallFromEnd(drag) {
  if (typeof store.addWallFromPoint !== 'function') return;
  const seg = store.addWallFromPoint(drag.wallId, drag.end);
  if (seg) ElMessage.success(`已从端点续接「${seg.name || '新墙'}」`);
}

function onMouseUp() {
  const drag = store.drag;
  /* 端点单击 → 建墙（拖拽路径在 pointermove 里已经处理过长度，不会走到这里） */
  if (drag && drag.type === 'wallEnd' && !drag.moved) {
    store.clearDrag();
    cursor.value = 'default';
    addWallFromEnd(drag);
    return;
  }
  if (drag) store.clearDrag();
  if (store.snapLines.length) store.setSnapLines([]);
  cursor.value = 'default';
}

/* pointercancel（系统手势/触屏被中断）：只清拖拽，不触发「单击建墙」 */
function onPointerCancel() {
  if (store.drag) store.clearDrag();
  cursor.value = 'default';
}

onMounted(() => {
  /* PointerEvent 同时覆盖鼠标与触屏（iPad 现场量房可直接拖） */
  window.addEventListener('pointermove', onMouseMove, { passive: true });
  window.addEventListener('pointerup', onMouseUp);
  window.addEventListener('pointercancel', onPointerCancel);
});
onBeforeUnmount(() => {
  window.removeEventListener('pointermove', onMouseMove);
  window.removeEventListener('pointerup', onMouseUp);
  window.removeEventListener('pointercancel', onPointerCancel);
});
</script>

<template>
  <div
    ref="stageEl"
    class="canvas-stage"
    :style="{ transform: 'scale(' + store.zoom + ')', cursor }"
    v-html="svgString"
    @pointerdown="onMouseDown"
    @dblclick="onDblClick"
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
/* 平面图 SVG 自带 style="max-width:100%;max-height:100%"：它的 width/height 是
 * mm 数值（如 4520px），被 max-* 夹住会压扁 viewport（preserveAspectRatio 再缩一次，
 * 平面图会缩成很窄一条）。缩放统一交给 CanvasPanel 的 fitScale + 根 div 的
 * transform: scale(zoom)，这里必须把这两个响应式上限去掉。 */
.canvas-stage :deep(svg[viewBox]) {
  max-width: none !important;
  max-height: none !important;
}
</style>
