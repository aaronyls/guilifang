<script setup>
import { computed, ref, onMounted, onBeforeUnmount } from 'vue';
import { useDesignStore } from '../store/design.js';
import {
  renderWallSVG, renderFloorplanSVG, floorplanViewport, floorplanSegments, blockHandles, genBtnRect, cabMoveHandle,
  hitDivider, hitCellHandle, cabOrigin, bodyOrigin, hitDecor, hitDecorAnywhere, pickAt2D,
} from '../core/render2d.js';
import { S, PAD } from '../core/constants.js';
import { overlaps, resolvePosition, snapMove, snapToWallNetwork, straightenOntoWall } from '../core/geometry.js';
import { cellIndexAt, panelAt, cabinetPlanFrame } from '../core/cabinet.js';
import { DECOR_BY_ID } from '../data/decor.js';
import { TYPE_NAMES } from '../data/index.js';
import { ElMessage } from 'element-plus';
import { snapOpeningX, snapFixtureX, snapPointX } from '../core/snapAlign.js';

const store = useDesignStore();
const stageEl = ref(null);
const cursor = ref('default');

/* 2D 画布两种视图（M2.2 起取消顶视图）：
 *   elevation = 单墙立面（原逻辑，一字不动）
 *   floorplan = 平面图（俯视，viewBox 单位 = mm；单墙也允许进入）
 * 组件层只做「按模式取渲染结果 + 指针换算」，绘制细节全在 render2d。 */
const svgString = computed(() => {
  if (store.canvasMode === 'floorplan') {
    /* M2.3：手柄按 1/zoom 传入 → 屏幕尺寸恒定，缩小画布时不再挡住柜体 */
    return renderFloorplanSVG(store.room, store.theme, store.selection, store.styleIdx, {
      grid: store.showGrid,
      handleR: Math.round(12 / Math.max(0.05, store.zoom || 0.2)),
      /* M3：拖拽期间用按下时冻结的取景，避免画面随几何实时重排
       * M4：只冻结视口尺寸，墙段几何仍取实时数据 → 拖动时墙体实时伸缩 */
      vp: (store.drag && store.drag.vp) || null,
      /* M4：拖墙端点时画实时尺寸线 + 长度气泡 */
      dragWall: (store.drag && store.drag.type === 'wallEnd')
        ? { id: store.drag.wallId, end: store.drag.end }
        : null,
      /* v3.8：画墙草稿（虚线墙带 + 长度 + 落到宿主墙上的两点距离） */
      draftWall: store.planDraft || null,
    });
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
  if (!t || typeof t.closest !== 'function') return { wallEl: null, endEl: null, cabEl: null, cornerEl: null, openingEl: null };
  const endEl = t.closest('[data-wall-end]');
  const cornerEl = t.closest('[data-cab-corner]');
  /* M18：门窗洞口（画在墙带之上，有自己的命中层） */
  const openingEl = t.closest('[data-opening]');
  /* M19：功能位符号（最上层） */
  const fixtureEl = t.closest('[data-fixture]');
  /* P1：水电点位符号 */
  const pointEl = t.closest('[data-point]');
  const wallEl = t.closest('[data-wall]');
  const cabEl = t.closest('[data-cab]');
  if (endEl) return { wallEl, endEl, cabEl, cornerEl, openingEl };
  if (cornerEl) return { wallEl, endEl, cabEl, cornerEl, openingEl };
  /* 共享角点处：后画的墙「透明加宽命中线」会盖住前一面墙的端点手柄
   * （渲染顺序决定的），直接看 ev.target 会拖不动转角。这里用 elementsFromPoint
   * 取该点全部元素，手柄优先命中 —— 视觉上手柄就在最上层，交互应与视觉一致。 */
  if (typeof document.elementsFromPoint === 'function') {
    const list = document.elementsFromPoint(ev.clientX, ev.clientY) || [];
    const hit = list.find((el) => el && el.hasAttribute
      && (el.hasAttribute('data-wall-end') || el.hasAttribute('data-cab-corner')));
    if (hit) {
      return {
        wallEl: hit.closest('[data-wall]'),
        endEl: hit.hasAttribute('data-wall-end') ? hit : null,
        cabEl: hit.closest('[data-cab]'),
        cornerEl: hit.hasAttribute('data-cab-corner') ? hit : null,
      };
    }
  }
  return { wallEl, endEl: null, cabEl, cornerEl: null, openingEl, fixtureEl, pointEl };
}

function selectWall(wallId) {
  if (!wallId) return;
  store.selectWall(wallId);
  store.setSelection({ type: 'wall', wallId });
}

/* 单击/拖拽判定阈值（px）：端点按下后位移 ≤4px 视为单击 = 从端点续接新墙 */
const CLICK_SLOP = 4;
const beyondSlop = (drag, ev) => Math.hypot(ev.clientX - drag.startX, ev.clientY - drag.startY) > CLICK_SLOP;

/* ================= v3.8 画墙工具 =================
 * 按下（墙上任意位置 / 空白处都行）→ 拉一条新墙 → 松开落墙。
 * 起止点都吸附到「已有墙的中线上任意位置」（T 型接头）或墙端点（L 型转角）；
 * 终点没吸到墙时再按 45° 倍数吸附角度。落在宿主墙中段时立刻显示「到两边的距离」。 */
const DRAW_MIN = 100;

function draftThickness() {
  const walls = (store.room && store.room.walls) || [];
  return Number(walls[0] && walls[0].thickness) || 120;
}

/* 由「起点 + 指针」算出草稿（含吸附信息），落墙时复用同一份数据 */
function buildDraft(a, pt) {
  const walls = (store.room && store.room.walls) || [];
  const sn2 = snapToWallNetwork(walls, pt, { tolEnd: 200, tolLine: 160 });
  let x2 = sn2 ? sn2.x : pt.x;
  let y2 = sn2 ? sn2.y : pt.y;
  let snap2 = sn2;
  if (sn2) {
    /* v3.9：终点落在墙上时，如果方向接近与宿主成 0/90/180°，直接拉直 ——
     * 手拖很难摆正，88°/92° 的斜插看起来就是「拉不直」。 */
    const raw = (Math.atan2(y2 - a.y, x2 - a.x) * 180) / Math.PI;
    const st = straightenOntoWall(walls, sn2.wallId, { x: a.x, y: a.y }, raw);
    if (st && st.keep) {
      /* 共线续接：只校准角度，长度取到吸附点（起点在中线上，所以终点也在） */
      const L = Math.hypot(sn2.x - a.x, sn2.y - a.y);
      const rr = (st.ang * Math.PI) / 180;
      x2 = a.x + Math.cos(rr) * L;
      y2 = a.y + Math.sin(rr) * L;
    } else if (st) {
      x2 = st.x;
      y2 = st.y;
      snap2 = {
        ...sn2, x: st.x, y: st.y, along: st.along,
        d1: st.d1, d2: st.d2, mid: st.mid, t: st.t, hostAngle: st.hostAngle,
      };
    }
  } else {
    const dx = x2 - a.x;
    const dy = y2 - a.y;
    const L0 = Math.hypot(dx, dy);
    if (L0 > 1) {
      const raw = (Math.atan2(dy, dx) * 180) / Math.PI;
      const near = Math.round(raw / 45) * 45;
      const diff = Math.abs((((raw - near) % 360) + 540) % 360 - 180);
      const L = Math.max(DRAW_MIN, Math.round(L0 / 10) * 10);
      const rr = ((diff <= 10 ? near : raw) * Math.PI) / 180;
      x2 = a.x + Math.cos(rr) * L;
      y2 = a.y + Math.sin(rr) * L;
    }
  }
  return {
    x1: a.x, y1: a.y, x2, y2,
    t: draftThickness(),
    snap1: a.snap || null,
    snap2,
  };
}

function startWallDraw(ev, ctm, vp) {
  const pt = ptFromMatrix(ev, ctm);
  if (!pt) return;
  const walls = (store.room && store.room.walls) || [];
  const sn = snapToWallNetwork(walls, pt, { tolEnd: 200, tolLine: 160 });
  const a = { x: sn ? sn.x : Math.round(pt.x), y: sn ? sn.y : Math.round(pt.y), snap: sn };
  store.drag = { type: 'wallDraw', a, ctm, vp };
  store.planDraft = buildDraft(a, a);
  cursor.value = 'crosshair';
}

/* 平面图 pointerdown（M2.2）：
 *  柜体角手柄 → 拖拽调前侧圆角（br/bl；贴墙侧 tl/tr 由 store 拒绝）
 *  墙端点     → ≤4px 单击 = 从该端点 +90° 续接新墙；>4px = 拖拽改墙长
 *  柜体本体   → 选中并准备「跨墙拖拽」（改归属墙 + 沿墙偏移）
 *  墙体本体   → 选中并准备「整面平移」
 *  空白       → 清回墙面选择 */
function onFloorplanDown(ev) {
  const { wallEl, endEl, cabEl, cornerEl, openingEl, fixtureEl, pointEl } = floorplanTarget(ev);
  const room = store.room || {};
  const ctm = captureCTM(svgEl());
  /* 拖拽期冻结取景（M3）：平面图 viewBox 随墙长/柜体位置变化实时重算会让画面轻微重排 */
  const vp = floorplanViewport(room);
  const withVp = (o) => ({ ...o, vp });

  /* 0) 画墙工具：最优先（此时点击任何位置都是「起笔」） */
  if (store.wallDraw) { startWallDraw(ev, ctm, vp); return; }

  /* 1) 柜体前侧角手柄 → 拖圆角（角点/半径算法见 planCornerRadius） */
  if (cornerEl) {
    const id = cornerEl.getAttribute('data-cab');
    const corner = cornerEl.getAttribute('data-cab-corner');
    const cb = id ? (room.cabinets || []).find((c) => c.id === id) : null;
    if (!cb || (corner !== 'br' && corner !== 'bl')) return;
    store.setSelection({ type: 'cabinet', id });
    store.commit();                                   // 一次拖角只进一条撤销记录
    store.drag = withVp({ type: 'cornerR', id, corner, ctm });
    cursor.value = 'grabbing';
    return;
  }

  /* 1.5) M18 门窗洞口：选中并准备沿墙拖动（松手前阈值内只选中） */
  if (openingEl) {
    const wallId = openingEl.getAttribute('data-opening-wall');
    const id = openingEl.getAttribute('data-opening');
    const seg = (room.walls || []).find((w) => w.id === wallId);
    const op = seg && (seg.openings || []).find((o) => o.id === id);
    if (seg && op) {
      const pt = ptFromMatrix(ev, ctm);
      const ar = ((Number(seg.angle) || 0) * Math.PI) / 180;
      const along = pt
        ? (pt.x - (Number(seg.x) || 0)) * Math.cos(ar) + (pt.y - (Number(seg.y) || 0)) * Math.sin(ar)
        : (Number(op.x) || 0);
      store.setSelection({ type: 'opening', wallId, id });
      store.drag = withVp({
        type: 'openingMove', wallId, id, ctm,
        startX: ev.clientX, startY: ev.clientY, moved: false,
        offset: along - (Number(op.x) || 0),
      });
      cursor.value = 'ew-resize';
      return;
    }
  }

  /* 1.6) M19 功能位：选中并准备沿墙拖动（与洞口同构，松手前阈值内只选中） */
  if (fixtureEl) {
    const wallId = fixtureEl.getAttribute('data-fixture-wall');
    const id = fixtureEl.getAttribute('data-fixture');
    const seg = (room.walls || []).find((w) => w.id === wallId);
    const fx = seg && (seg.fixtures || []).find((f) => f.id === id);
    if (seg && fx) {
      const pt = ptFromMatrix(ev, ctm);
      const ar = ((Number(seg.angle) || 0) * Math.PI) / 180;
      const along = pt
        ? (pt.x - (Number(seg.x) || 0)) * Math.cos(ar) + (pt.y - (Number(seg.y) || 0)) * Math.sin(ar)
        : (Number(fx.x) || 0);
      store.setSelection({ type: 'fixture', wallId, id });
      store.drag = withVp({
        type: 'fixtureMove', wallId, id, ctm,
        startX: ev.clientX, startY: ev.clientY, moved: false,
        offset: along - (Number(fx.x) || 0),
      });
      cursor.value = 'ew-resize';
      return;
    }
  }

  /* 1.7) P1 水电点位：选中并准备沿墙拖动（平面图里只改 x；离地高走右栏） */
  if (pointEl) {
    const wallId = pointEl.getAttribute('data-point-wall');
    const id = pointEl.getAttribute('data-point');
    const seg = (room.walls || []).find((w) => w.id === wallId);
    const pt0 = seg && (seg.points || []).find((p) => p.id === id);
    if (seg && pt0) {
      const m = ptFromMatrix(ev, ctm);
      const ar = ((Number(seg.angle) || 0) * Math.PI) / 180;
      const along = m
        ? (m.x - (Number(seg.x) || 0)) * Math.cos(ar) + (m.y - (Number(seg.y) || 0)) * Math.sin(ar)
        : (Number(pt0.x) || 0);
      store.setSelection({ type: 'point', wallId, id });
      store.drag = withVp({
        type: 'pointMove', wallId, id, ctm,
        startX: ev.clientX, startY: ev.clientY, moved: false,
        offset: along - (Number(pt0.x) || 0),
      });
      cursor.value = 'ew-resize';
      return;
    }
  }

  /* 2) 墙端点：位移 >4px 才是拖拽，否则松手算「单击建墙」 */
  const end = endEl && endEl.getAttribute('data-wall-end');
  if (end && wallEl) {
    const wallId = wallEl.getAttribute('data-wall');
    if (!wallId) return;
    /* 拖拽期间冻结「屏幕 → mm」变换：平面图 viewBox 会随墙长变化重新取景
     * （SVG 宽度=mm 值，flex 居中会平移画布），用实时 CTM 逐帧换算会形成坐标反馈。
     * 快照在首次越过 4px 阈值时才提交 —— 单击建墙由 addWallFromPoint 自己 commit，
     * 这样一次交互只产生一条撤销记录，不会出现「按一次 Ctrl+Z 没反应」。 */
    store.drag = withVp({
      type: 'wallEnd', wallId, end, ctm,
      startX: ev.clientX, startY: ev.clientY, moved: false,
    });
    cursor.value = 'grabbing';
    return;
  }

  /* 3) 柜体本体 → 跨墙拖拽（预留块只选中） */
  if (cabEl) {
    const id = cabEl.getAttribute('data-cab');
    const cb = id ? (room.cabinets || []).find((c) => c.id === id) : null;
    if (cb) {
      store.setSelection({ type: 'cabinet', id });
      store.drag = withVp({
        type: 'cabDrag', id, ctm,
        startX: ev.clientX, startY: ev.clientY, moved: false,
      });
      cursor.value = 'grabbing';
      return;
    }
    if (id) { store.setSelection({ type: 'block', id }); return; }
  }

  /* 4) 墙体本体 → 整面平移：>4px 才移动（单击只是选中，不产生空快照） */
  if (wallEl) {
    const wallId = wallEl.getAttribute('data-wall');
    const seg = (room.walls || []).find((w) => w.id === wallId);
    if (!seg) return;
    selectWall(wallId);
    store.drag = withVp({
      type: 'wallMove', wallId, ctm,
      startX: ev.clientX, startY: ev.clientY, moved: false,
      origX: Number(seg.x) || 0, origY: Number(seg.y) || 0,
      downPt: ptFromMatrix(ev, ctm),
    });
    cursor.value = 'move';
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
    /* 带符号深度：正 = 墙法线正侧（原「室内侧」），负 = 另一面。
     * v3.7 拖柜到哪一面就落到哪一面。 */
    const signed = -vx * sg.dy + vy * sg.dx;
    if (!best || d < best.d) best = { wallId: sg.id, t, d, side: signed >= 0 ? 1 : -1, signed };
  }
  return best;
}

function onFloorplanMove(ev, svg) {
  const drag = store.drag;
  if (drag && drag.type === 'wallDraw') {
    const pt = ptFromMatrix(ev, drag.ctm) || floorplanPt(ev, svg);
    if (pt) store.planDraft = buildDraft(drag.a, pt);
    cursor.value = 'crosshair';
    return;
  }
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
    store.moveCabinetInPlan(drag.id, { wallId: hit.wallId, x, side: hit.side }, { noCommit: true });
    cursor.value = 'grabbing';
    return;
  }
  if (drag && drag.type === 'cornerR') {
    if (typeof store.setCabinetCornerRadius !== 'function') return;
    const pt = ptFromMatrix(ev, drag.ctm) || floorplanPt(ev, svg);
    const cb = (store.room.cabinets || []).find((c) => c.id === drag.id);
    if (!pt || !cb) return;
    store.setCabinetCornerRadius(drag.id, drag.corner, planCornerRadius(cb, drag.corner, pt), { noCommit: true });
    cursor.value = 'grabbing';
    return;
  }
  if (drag && drag.type === 'openingMove') {
    if (!drag.moved) {
      if (!beyondSlop(drag, ev)) return;
      drag.moved = true;
      store.commit();
    }
    const pt = ptFromMatrix(ev, drag.ctm) || floorplanPt(ev, svg);
    if (!pt) return;
    const seg = (store.room.walls || []).find((w) => w.id === drag.wallId);
    if (!seg) return;
    const ar = ((Number(seg.angle) || 0) * Math.PI) / 180;
    const along = (pt.x - (Number(seg.x) || 0)) * Math.cos(ar) + (pt.y - (Number(seg.y) || 0)) * Math.sin(ar);
    const op = (seg.openings || []).find((o) => o.id === drag.id);
    if (!op) return;
    const sn = snapOpeningX(seg, op, along - drag.offset, store.room.cabinets || [],
      { threshold: store.showSnap ? 18 : -1 });
    if (typeof store.updateOpening === 'function') store.updateOpening(drag.wallId, drag.id, { x: sn.value }, { noCommit: true });
    cursor.value = 'ew-resize';
    return;
  }
  if (drag && drag.type === 'fixtureMove') {
    if (!drag.moved) {
      if (!beyondSlop(drag, ev)) return;
      drag.moved = true;
      store.commit();
    }
    const pt = ptFromMatrix(ev, drag.ctm) || floorplanPt(ev, svg);
    if (!pt) return;
    const seg = (store.room.walls || []).find((w) => w.id === drag.wallId);
    if (!seg) return;
    const ar = ((Number(seg.angle) || 0) * Math.PI) / 180;
    const along = (pt.x - (Number(seg.x) || 0)) * Math.cos(ar) + (pt.y - (Number(seg.y) || 0)) * Math.sin(ar);
    const fx = (seg.fixtures || []).find((f) => f.id === drag.id);
    if (!fx) return;
    const sn = snapFixtureX(seg, fx, along - drag.offset, store.room.cabinets || [],
      { threshold: store.showSnap ? 18 : -1 });
    store.updateFixture(drag.wallId, drag.id, { x: sn.value }, { noCommit: true });
    cursor.value = 'ew-resize';
    return;
  }
  /* P1：水电点位沿墙拖动（吸附墙端 / 柜体边 / 功能位边 / 其他点位） */
  if (drag && drag.type === 'pointMove') {
    if (!drag.moved) {
      if (!beyondSlop(drag, ev)) return;
      drag.moved = true;
      store.commit();
    }
    const pt = ptFromMatrix(ev, drag.ctm) || floorplanPt(ev, svg);
    if (!pt) return;
    const seg = (store.room.walls || []).find((w) => w.id === drag.wallId);
    if (!seg) return;
    const ar = ((Number(seg.angle) || 0) * Math.PI) / 180;
    const along = (pt.x - (Number(seg.x) || 0)) * Math.cos(ar) + (pt.y - (Number(seg.y) || 0)) * Math.sin(ar);
    const cur = (seg.points || []).find((p) => p.id === drag.id);
    if (!cur) return;
    const sn = snapPointX(seg, cur, along - drag.offset, store.room.cabinets || [],
      { threshold: store.showSnap ? 18 : -1 });
    store.updatePoint(drag.wallId, drag.id, { x: sn.value }, { noCommit: true });
    cursor.value = 'ew-resize';
    return;
  }
  if (drag && drag.type === 'wallMove') {
    if (!drag.moved) {
      if (!beyondSlop(drag, ev)) return;
      drag.moved = true;
      store.commit();
    }
    if (typeof store.moveWall !== 'function') return;
    const pt = ptFromMatrix(ev, drag.ctm) || floorplanPt(ev, svg);
    if (!pt || !drag.downPt) return;
    const nx = Math.round(drag.origX + (pt.x - drag.downPt.x));
    const ny = Math.round(drag.origY + (pt.y - drag.downPt.y));
    store.moveWall(drag.wallId, { x: nx, y: ny }, { noCommit: true });
    cursor.value = 'move';
    return;
  }
  /* 无拖拽：手柄给抓手，柜体给手型，墙体本体给移动光标 */
  if (store.wallDraw) { cursor.value = 'crosshair'; return; }
  const { wallEl, endEl, cabEl, cornerEl, openingEl, fixtureEl, pointEl } = floorplanTarget(ev);
  if (cornerEl || endEl) cursor.value = 'grab';
  else if (openingEl || fixtureEl || pointEl) cursor.value = 'ew-resize';
  else if (cabEl) cursor.value = 'pointer';
  else if (wallEl) cursor.value = 'move';
  else cursor.value = 'default';
}

/* ================= M2.2 平面图直接拖柜体圆角 =================
 * 渲染层在选中柜体的「前侧两角」画手柄（br/bl；贴墙侧 tl/tr 由 store 拒绝）。
 * 半径算法：把指针换算到柜体 footprint 局部坐标 (u=沿墙, v=深度)，再沿
 * 「角点 → 柜内对角」方向投影，10mm 取整并夹到 [0, min(w,d)/2−10]。
 * 坐标逆变换必须与 render2d 的 planLocalToWorld 完全一致：
 *   世界 = sg.start + dir*(along0 + u·cos − v·sin) + normal*(t/2 + u·sin + v·cos)
 * （u/v 是柜体 footprint 局部坐标；v=0 是墙内表面，不是墙中线） */
const PLAN_CORNER_DIR = {
  br: { sx: -1, sy: -1, cx: (w) => w, cy: (d) => d },
  bl: { sx: 1, sy: -1, cx: () => 0, cy: (d) => d },
};

function planCornerRadius(cb, corner, pt) {
  const def = PLAN_CORNER_DIR[corner];
  const segs = (typeof floorplanSegments === 'function' ? floorplanSegments(store.room) : null) || [];
  const sg = segs.find((s) => s.id === cb.wallId) || segs[0];
  if (!def || !sg) return 0;
  const along0 = Number(cb.x) || 0;
  const halfT = (Number(sg.t) || 0) / 2;
  const rx = pt.x - sg.x;
  const ry = pt.y - sg.y;
  const along = rx * sg.dx + ry * sg.dy;        // 世界：沿墙分量
  const depth = -rx * sg.dy + ry * sg.dx;       // 世界：法线分量（0 = 墙中线，t/2 = 内表面）
  /* v3.6：柜体可旋转 → 必须先过 cabinetPlanFrame 的逆变换，回到柜体本地 (u,v)
   * v3.7：柜体可能贴在墙的另一面 → 先按 side 把「到中心线的带符号距离」还原成
   *       「从所在面往外的深度」，再把沿墙坐标镜像回去。 */
  const frC = cabinetPlanFrame(cb);
  const side = Number(cb.side) < 0 ? -1 : 1;
  const uu = along - along0;
  const qq = { u: side > 0 ? uu : frC.extent.u1 - uu, v: side > 0 ? depth - halfT : -depth - halfT };
  const q = frC.unplace(qq.u, qq.v);
  const u = q.u;                                // 柜体局部 x（0..w）
  const v = q.v;                                // 柜体局部 y（0..d 深度）
  const w = Math.max(1, Number(cb.w) || 1);
  const d = Math.max(1, Number(cb.d) || 600);
  const proj = ((u - def.cx(w)) * def.sx + (v - def.cy(d)) * def.sy) / Math.SQRT2;
  const maxR = Math.max(0, Math.min(w, d) / 2 - 10);
  return Math.max(0, Math.min(maxR, Math.round(proj / 10) * 10));
}


/* 双击墙体 → 选中该墙并切到 3D（v3.7：立面已移除，3D 成为柜体编辑主场） */
function onDblClick(ev) {
  if (store.canvasMode !== 'floorplan') return;
  if (store.wallDraw) return;
  const { wallEl } = floorplanTarget(ev);
  if (!wallEl) return;
  const wallId = wallEl.getAttribute('data-wall');
  if (!wallId) return;
  selectWall(wallId);
  store.viewMode = '3d';
}

/* v3.7：2D 只剩平面图 —— Esc 不再「回立面」，改成清空选择（取消选中/悬停）。 */
function onEscKey(ev) {
  if (ev.key !== 'Escape') return;
  if (store.canvasMode !== 'floorplan') return;
  const t = ev.target;
  const tag = t && t.tagName ? String(t.tagName).toLowerCase() : '';
  if (tag === 'input' || tag === 'select' || tag === 'textarea' || (t && t.isContentEditable)) return;
  ev.preventDefault();
  /* v3.8：画墙模式下 Esc 先退出画墙 */
  if (store.wallDraw) {
    if (store.drag && store.drag.type === 'wallDraw') store.clearDrag();
    store.setWallDraw(false);
    store.planDraft = null;
    cursor.value = 'default';
    return;
  }
  store.setSelection({ type: 'wall' });
  store.hover = null;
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
  /* 平面图分支早退：不进入立面的任何命中/拖拽逻辑 */
  if (store.canvasMode === 'floorplan') { onFloorplanDown(ev); return; }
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
  /* 平面图分支早退：立面的悬停轮廓/吸附/拖拽一律不参与 */
  if (store.canvasMode === 'floorplan') { onFloorplanMove(ev, svg); return; }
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
  /* 画墙：松开即落墙（太短视为误触，什么都不做） */
  if (drag && drag.type === 'wallDraw') {
    const df = store.planDraft;
    store.clearDrag();
    store.planDraft = null;
    cursor.value = store.wallDraw ? 'crosshair' : 'default';
    if (df) {
      const L = Math.hypot(df.x2 - df.x1, df.y2 - df.y1);
      if (L >= DRAW_MIN) {
        const seg = store.addWallDrawn({ x1: df.x1, y1: df.y1, x2: df.x2, y2: df.y2 });
        if (seg) ElMessage.success(`已新建「${seg.name}」 ${Math.round(seg.length)} mm`);
      }
    }
    return;
  }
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
  window.addEventListener('keydown', onEscKey);
});
onBeforeUnmount(() => {
  window.removeEventListener('pointermove', onMouseMove);
  window.removeEventListener('pointerup', onMouseUp);
  window.removeEventListener('pointercancel', onPointerCancel);
  window.removeEventListener('keydown', onEscKey);
});
</script>

<template>
  <div
    ref="stageEl"
    class="canvas-stage"
    :class="{ 'is-floorplan': store.canvasMode === 'floorplan' }"
    :style="{ transform: 'translate(var(--zoom-pan-x, 0px), var(--zoom-pan-y, 0px)) scale(' + store.zoom + ')', cursor }"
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
  /* 缩放中心固定为自身中心；滚轮以光标为中心由 CanvasPanel 写入 --zoom-pan-x/y 平移补偿 */
  transform-origin: center center;
  touch-action: none;
}
.canvas-stage :deep(svg) {
  display: block;
  border-radius: 6px;
  box-shadow: 0 1px 0 rgba(255, 255, 255, 0.7), 0 2px 6px rgba(16, 24, 40, 0.06),
    0 22px 50px -20px rgba(16, 24, 40, 0.26);
}
/* 平面图 SVG 自带 style="max-width:100%;max-height:100%"：它的 width/height 是
 * mm 数值（如 4520px），被 max-* 夹住会压扁 viewport（preserveAspectRatio 再缩一次，
 * 平面图会缩成很窄一条）。缩放统一交给 CanvasPanel 的 fitScale + 根 div 的
 * transform: scale(zoom)，这里必须把这两个响应式上限去掉。 */
.canvas-stage :deep(svg[viewBox]) {
  max-width: none !important;
  max-height: none !important;
}
/* 平面图的 viewBox 取景可能贴着柜体前缘（render2d 的 pad 在柜体扩张前应用），
 * 选中柜体的 br/bl 角手柄圆会有一半落在 viewBox 外。允许根 SVG 溢出绘制，
 * 保证手柄完整可见可拖（只影响平面图，立面不受影响）。 */
.canvas-stage.is-floorplan :deep(svg) {
  overflow: visible;
}
</style>
