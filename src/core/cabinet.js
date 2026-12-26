/* =============================================================
 * 柜体分格几何：层板 / 中竖板 / 分格单元
 *
 * 坐标约定（重要）：
 *   cb.x / cb.y / cb.w / cb.h  = 柜体「安装轮廓」：贴墙、落地/落顶的那块空间
 *   cb.specs.top               = 顶部留空（顶板到天花/柜顶的距离，走顶封板）
 *   cb.specs.bottom            = 底板离地高度（踢脚 / 悬空高度）
 *
 *   单元格坐标相对「柜身内空」左上角（柜身 = 安装轮廓去掉上下留空），
 *   y 轴向下（与 2D 立面一致）。
 *   渲染 / 命中时需加上 bodyOf(cb).top 的偏移。
 * ============================================================= */

export const MIN_CELL = 100; // 单元格最小边长（mm）

const EPS = 0.5;
const near = (a, b) => Math.abs(a - b) < EPS;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/* ---------- 柜身（去掉顶底留空后的实体部分） ---------- */
/**
 * @returns {{top:number, bottom:number, oh:number, ow:number}}
 *   top 顶部留空、bottom 底板离地、oh 柜身高度、ow 柜身宽度
 */
export function bodyOf(cb) {
  const sp = cb.specs || {};
  let top = Math.max(0, Number(sp.top) || 0);
  let bottom = Math.max(0, Number(sp.bottom) || 0);
  // 上下留空不能吃掉整个柜体，至少给柜身留 MIN_CELL
  if (top + bottom > cb.h - MIN_CELL) {
    const over = top + bottom - (cb.h - MIN_CELL);
    const k = top + bottom > 0 ? over / (top + bottom) : 0;
    top = Math.max(0, Math.round(top - top * k));
    bottom = Math.max(0, Math.round(bottom - bottom * k));
  }
  const oh = Math.max(MIN_CELL, cb.h - top - bottom);
  return { top, bottom, oh, ow: cb.w, ...plinthOf(cb, bottom) };
}

/**
 * 底部脚线结构
 * - plinthH：脚线（踢脚板）高度，从地面往上；0 = 纯悬空，不装脚线
 * - plinthBack：脚线相对柜身前脸的后退量（mm）
 * - hasPlinth：是否真的存在底部结构（有底板 + 有离地 + 有脚线高度）
 * 行业口径：踢脚/脚线 60 / 80 / 100，后退 50～80（避开地脚线与风口）
 */
export function plinthOf(cb, bottomIn) {
  const sp = cb.specs || {};
  const bottom = bottomIn == null ? Math.max(0, Number(sp.bottom) || 0) : bottomIn;
  const hp = sp.hideParts || {};
  const raw = sp.plinthH == null ? bottom : Number(sp.plinthH);
  const h = Math.max(0, Math.min(bottom, Math.round(raw) || 0));
  const depth = cb.d || 600;
  const back = Math.max(0, Math.min(depth - 150, Math.round(Number(sp.plinthBack) || 0)));
  /* 两件事要分开：
   *   hasBase —— 柜身离地，底部一定得有一圈托住它的结构（底部侧板 + 支撑板）
   *   hasKick —— 在这圈结构前面是否装踢脚板
   * 脚线板高填 0 时柜子照样落地（有底座、有背板），只是踢脚位置留空 ——
   * 原来把两者绑在一起，h=0 会连底部侧板一起消失，柜子看起来悬在空中。 */
  const hasBase = bottom > 0 && !hp.bottom;
  const hasKick = hasBase && h > 0;
  return {
    plinthH: h,
    plinthBack: back,
    hasPlinth: hasKick,   // 兼容旧调用：只看「有没有踢脚板」
    hasBase,
    hasKick,
  };
}

/* ---------- 层板类型：固定层板 / 活动层板（v1.6） ----------
 * 活动层板要打 32mm 排钻孔、配层板销；固定层板用三合一或木销固定。
 * 分格线是按位置派生的，所以类型也按位置存：specs.shelfTypes['479'] = 'fixed'
 */
export const SHELF_TYPE_NAMES = { fixed: '固定层板', adjustable: '活动层板' };
export const SHELF_HOLE_STEP = 32; // 32mm 排钻标准孔距

export function shelfTypeOf(cb, pos) {
  const sp = (cb && cb.specs) || {};
  const map = sp.shelfTypes || {};
  const hit = map[String(Math.round(pos))];
  if (hit === 'fixed' || hit === 'adjustable') return hit;
  return sp.shelfType === 'fixed' ? 'fixed' : 'adjustable';
}

/* ---------- 拉条（结构加强件） ----------
 * 横拉条：贴层板下方 / 柜体顶部通长，断面 t × railW（18 × 60）
 * 竖拉条：贴中竖板，同样断面，竖向通长
 * pos 口径：横拉条 = 拉条上沿距柜身顶；竖拉条 = 拉条左沿距柜身左沿
 */
export const RAIL_W_DEFAULT = 60;
export const RAIL_NAMES = { h: '横拉条', v: '竖拉条' };

export function railsOf(cb) {
  const sp = (cb && cb.specs) || {};
  const list = Array.isArray(sp.rails) ? sp.rails : [];
  const t = Math.max(9, Math.round(Number(sp.thick) || 18));
  const { oh, ow } = bodyOf(cb);
  return list.map((r, i) => {
    const dir = r && r.dir === 'v' ? 'v' : 'h';
    const width = clamp(Math.round(Number(r && r.width) || RAIL_W_DEFAULT), 30, 200);
    const span = Math.max(20, (dir === 'h' ? ow : oh) - 2 * t);
    const maxPos = Math.max(0, (dir === 'h' ? oh : ow) - width);
    return {
      id: (r && r.id) || 'r' + (i + 1),
      index: i,
      dir,
      name: RAIL_NAMES[dir],
      width,
      span,
      maxPos,
      pos: clamp(Math.round(Number(r && r.pos) || 0), 0, maxPos),
      thickness: t,
    };
  });
}

/* ---------- 跨格门板：两个相邻开放格共用一块门板 ----------
 * 门板按「包围盒」存（相对柜身，与单元格同一套 mm 坐标），不按下标引用单元格：
 * 分层 / 拖层板会重建 cells 数组，按下标存下次就指到别的格子上去了。
 */
export function ensurePanels(cb) {
  if (!cb) return [];
  if (!Array.isArray(cb.panels)) cb.panels = [];
  cb.panels = cb.panels.filter((p) => p && p.w >= 60 && p.h >= 60);
  cb.panels.forEach((p) => {
    if (!p.pid) p.pid = 'pn' + Math.round(Math.random() * 1e9).toString(36);
    if (p.leaves !== 2) p.leaves = 1;
    if (p.hinge !== 'right') p.hinge = 'left';
    if (!p.handle) p.handle = 'bar';
    if (!p.mat) p.mat = 'cream';
    if (!p.doorStyle) p.doorStyle = 'flat';
  });
  return cb.panels;
}

/** 把一块跨格门板当作「单元格」用：门缝、合页、把手算法全部复用 */
export function panelAsCell(p) {
  return {
    type: 'door', cid: p.pid,
    x: p.x, y: p.y, w: p.w, h: p.h,
    leaves: p.leaves === 2 ? 2 : 1,
    hinge: p.hinge === 'right' ? 'right' : 'left',
    handle: p.handle || 'bar',
    mat: p.mat || 'cream',
    doorStyle: p.doorStyle || 'flat',
  };
}

/** 命中跨格门板（入参是相对柜身的 mm） */
export function panelAt(cb, mmx, mmy) {
  const list = (cb && cb.panels) || [];
  for (let i = list.length - 1; i >= 0; i--) {
    const p = list[i];
    if (mmx >= p.x && mmx <= p.x + p.w && mmy >= p.y && mmy <= p.y + p.h) return p;
  }
  return null;
}

/**
 * 两个单元格能否合并成一块门板 → 返回合并后的包围盒
 * 条件：都是开放格（调用方判）、沿一条完整边贴合、合并后仍是矩形
 */
export function mergeRectOf(a, b) {
  if (!a || !b || a === b) return null;
  const E = 0.6;
  const sameX = Math.abs(a.x - b.x) < E && Math.abs(a.w - b.w) < E;
  const sameY = Math.abs(a.y - b.y) < E && Math.abs(a.h - b.h) < E;
  const touchY = sameX && (Math.abs(a.y + a.h - b.y) < E || Math.abs(b.y + b.h - a.y) < E);
  const touchX = sameY && (Math.abs(a.x + a.w - b.x) < E || Math.abs(b.x + b.w - a.x) < E);
  if (!touchX && !touchY) return null;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x, y,
    w: Math.max(a.x + a.w, b.x + b.w) - x,
    h: Math.max(a.y + a.h, b.y + b.h) - y,
  };
}

/** 某块开放格可与之合并的相邻开放格（供属性面板列出按钮） */
export function mergeCandidates(cb, cellIndex) {
  const cell = cb.cells[cellIndex];
  if (!cell || cell.type !== 'open' || cell.hidden) return [];
  return cb.cells
    .map((c, i) => ({ c, i }))
    .filter(({ c, i }) => i !== cellIndex && !c.hidden && c.type === 'open' && mergeRectOf(cell, c))
    .map(({ c, i }) => ({
      index: i,
      dir: Math.abs(cell.y - c.y) < 0.6 ? 'h' : 'v',
      rect: mergeRectOf(cell, c),
    }));
}

/* ---------- 分格线：按「实际存在的线段」计算 ----------
 * 一条横向层板只在它真正跨越的列范围内存在，
 * 所以按段返回，局部层板也能正确绘制 / 命中 / 拖动。 */
function addSeg(map, pos, a, b) {
  const key = Math.round(pos * 100) / 100;
  let list = map.get(key);
  if (!list) { list = []; map.set(key, list); }
  const s = a <= b ? a : b;
  const e = a <= b ? b : a;
  for (const seg of list) {
    if (s <= seg.x2 + 0.5 && e >= seg.x1 - 0.5) {
      seg.x1 = Math.min(seg.x1, s);
      seg.x2 = Math.max(seg.x2, e);
      return;
    }
  }
  list.push({ x1: s, x2: e });
}

function toList(map) {
  const out = [];
  [...map.keys()].sort((a, b) => a - b).forEach((pos) => {
    const segs = map.get(pos).sort((p, q) => p.x1 - q.x1);
    segs.forEach((s) => out.push({ pos, a: s.x1, b: s.x2 }));
  });
  return out;
}

/**
 * 返回柜内分格线段（坐标相对柜身）
 * @returns {{h: Array<{pos:number,a:number,b:number}>, v: Array<{pos:number,a:number,b:number}>}}
 */
export function cabinetDividerSegments(cb) {
  const { oh, ow } = bodyOf(cb);
  const hMap = new Map();
  const vMap = new Map();
  (cb.cells || []).forEach((c) => {
    if (c.hidden) return;
    if (c.y + c.h < oh - EPS) addSeg(hMap, c.y + c.h, c.x, c.x + c.w);
    if (c.x + c.w < ow - EPS) addSeg(vMap, c.x + c.w, c.y, c.y + c.h);
  });
  return { h: toList(hMap), v: toList(vMap) };
}

/* 兼容旧接口：只返回位置列表 */
export function cabinetDividers(cb) {
  const { h, v } = cabinetDividerSegments(cb);
  return {
    hLines: [...new Set(h.map((s) => s.pos))].sort((a, b) => a - b),
    vLines: [...new Set(v.map((s) => s.pos))].sort((a, b) => a - b),
  };
}

/* ---------- 层板 / 竖板的让位 ----------
 * 分格线是按「单元格边界」派的，边界本身没有厚度；实际板件必须让位：
 *   贴柜身外框（侧板/顶板/底板）的一端让一个板厚 —— 被外框夹住
 *   接另一块层板/竖板的一端让半个板厚 —— 两块板各占一半
 * 开料单与 3D 必须用同一套结果，否则「图纸上对、模型里顶穿」。
 */
export function spanInset(cb, dir, a, b) {
  const sp = (cb && cb.specs) || {};
  const t = Math.max(9, Math.round(Number(sp.thick) || 18));
  const total = dir === 'h' ? cb.w : bodyOf(cb).oh;
  const start = a < 1 ? t : t / 2;
  const end = b > total - 1 ? t : t / 2;
  return {
    from: a + start,
    to: b - end,
    len: Math.max(0, b - a - start - end),
    l1: start,
    l2: end,
  };
}

/* ---------- 分层（N 等分） ---------- */
function cutOne(c, axis, positions, out) {
  const a = axis === 'h' ? c.y : c.x;
  const len = axis === 'h' ? c.h : c.w;
  const end = a + len;
  const cuts = positions
    .filter((p) => p > a + MIN_CELL / 2 && p < end - MIN_CELL / 2)
    .sort((m, n) => m - n);
  let cursor = a;
  const push = (from, to) => {
    const size = Math.round((to - from) * 100) / 100;
    if (size <= 0) return;
    out.push(axis === 'h'
      ? { ...c, y: Math.round(from * 100) / 100, h: size }
      : { ...c, x: Math.round(from * 100) / 100, w: size });
  };
  cuts.forEach((p) => { push(cursor, p); cursor = p; });
  push(cursor, end);
}

/**
 * 分层
 * - 不传 cell：整个柜子按 N 等分切成连续的通层（N-1 条贯通分格线）
 * - 传入 cell：只把该单元格 N 等分，柜体与其他单元格完全不受影响
 */
export function splitCells(cb, axis, n = 2, cell = null) {
  const count = clamp(Math.round(Number(n) || 2), 2, 30);
  const { oh, ow } = bodyOf(cb);

  if (cell) {
    const len = axis === 'h' ? cell.h : cell.w;
    if (len / count < MIN_CELL) return 0;
    const a = axis === 'h' ? cell.y : cell.x;
    const positions = [];
    for (let i = 1; i < count; i++) positions.push(a + (len * i) / count);
    const next = [];
    cb.cells.forEach((c) => {
      if (c !== cell) { next.push(c); return; }
      cutOne(c, axis, positions, next);
    });
    cb.cells = next;
    return count;
  }

  const total = axis === 'h' ? oh : ow;
  if (total / count < MIN_CELL) return 0;
  const positions = [];
  for (let i = 1; i < count; i++) positions.push((total * i) / count);
  const next = [];
  cb.cells.forEach((c) => cutOne(c, axis, positions, next));
  cb.cells = next;
  return count;
}

/* 兼容旧接口 */
export function splitCabinetH(cb, n = 2) { return splitCells(cb, 'h', n, null); }
export function splitCabinetV(cb, n = 2) { return splitCells(cb, 'v', n, null); }
export function splitCellH(cb, cellIndex, n = 2) {
  const c = cb.cells[cellIndex];
  return c ? splitCells(cb, 'h', n, c) : 0;
}
export function splitCellV(cb, cellIndex, n = 2) {
  const c = cb.cells[cellIndex];
  return c ? splitCells(cb, 'v', n, c) : 0;
}

/* ---------- 拖动层板 / 中竖板 ---------- */
function moveLineH(cb, pos, delta) {
  const { oh } = bodyOf(cb);
  const above = cb.cells.filter((c) => near(c.y + c.h, pos));
  const below = cb.cells.filter((c) => near(c.y, pos) && !(c.y < EPS));
  if (!above.length && !below.length) return pos;

  let lo = EPS;
  let hi = oh - EPS;
  above.forEach((c) => { lo = Math.max(lo, c.y + MIN_CELL); });
  below.forEach((c) => { hi = Math.min(hi, c.y + c.h - MIN_CELL); });
  if (lo > hi) return pos;

  const np = Math.round(clamp(pos + delta, lo, hi));
  if (near(np, pos)) return pos;

  above.forEach((c) => { c.h = Math.max(MIN_CELL, np - c.y); });
  below.forEach((c) => {
    const bottom = c.y + c.h;
    c.y = np;
    c.h = Math.max(MIN_CELL, bottom - np);
  });
  return np;
}

function moveLineV(cb, pos, delta) {
  const { ow } = bodyOf(cb);
  const left = cb.cells.filter((c) => near(c.x + c.w, pos));
  const right = cb.cells.filter((c) => near(c.x, pos) && !(c.x < EPS));
  if (!left.length && !right.length) return pos;

  let lo = EPS;
  let hi = ow - EPS;
  left.forEach((c) => { lo = Math.max(lo, c.x + MIN_CELL); });
  right.forEach((c) => { hi = Math.min(hi, c.x + c.w - MIN_CELL); });
  if (lo > hi) return pos;

  const np = Math.round(clamp(pos + delta, lo, hi));
  if (near(np, pos)) return pos;

  left.forEach((c) => { c.w = Math.max(MIN_CELL, np - c.x); });
  right.forEach((c) => {
    const rightEdge = c.x + c.w;
    c.x = np;
    c.w = Math.max(MIN_CELL, rightEdge - np);
  });
  return np;
}

/** 拖动一条层板/竖板，返回移动后的位置（未移动则原样返回） */
export function moveDivider(cb, dir, pos, delta) {
  return dir === 'h' ? moveLineH(cb, pos, delta) : moveLineV(cb, pos, delta);
}

/* ---------- 删除层板 / 中竖板（合并两侧单元格） ---------- */
export function removeHLine(cb, pos) {
  const dead = new Set();
  const above = cb.cells.filter((c) => near(c.y + c.h, pos));
  above.forEach((a) => {
    const b = cb.cells.find((c) => !dead.has(c) && c !== a && near(c.y, pos) && near(c.x, a.x) && near(c.w, a.w));
    if (b) { a.h = Math.round((b.y + b.h - a.y) * 100) / 100; dead.add(b); }
  });
  if (!dead.size) return 0;
  cb.cells = cb.cells.filter((c) => !dead.has(c));
  return dead.size;
}

export function removeVLine(cb, pos) {
  const dead = new Set();
  const left = cb.cells.filter((c) => near(c.x + c.w, pos));
  left.forEach((a) => {
    const b = cb.cells.find((c) => !dead.has(c) && c !== a && near(c.x, pos) && near(c.y, a.y) && near(c.h, a.h));
    if (b) { a.w = Math.round((b.x + b.w - a.x) * 100) / 100; dead.add(b); }
  });
  if (!dead.size) return 0;
  cb.cells = cb.cells.filter((c) => !dead.has(c));
  return dead.size;
}

export function removeDivider(cb, dir, pos) {
  return dir === 'h' ? removeHLine(cb, pos) : removeVLine(cb, pos);
}

/* ---------- 拖拽单元格边缘改变大小 ---------- */
const overlapRange = (a1, a2, b1, b2) => Math.min(a2, b2) - Math.max(a1, b1) > EPS;

/**
 * 拖动单元格某条边（内部边界），返回实际位移；边界落在柜身轮廓上时返回 null
 * @param {object} cb
 * @param {object} cell 目标单元格（引用）
 * @param {'n'|'s'|'w'|'e'} edge
 * @param {number} delta mm
 */
export function moveCellEdge(cb, cell, edge, delta) {
  const cs = cb.cells;
  const { oh, ow } = bodyOf(cb);
  if (edge === 'n' || edge === 's') {
    const pos = edge === 'n' ? cell.y : cell.y + cell.h;
    if (pos <= EPS || pos >= oh - EPS) return null;
    const bottom = cell.y + cell.h;
    let lo = EPS;
    let hi = oh - EPS;
    if (edge === 'n') {
      hi = Math.min(hi, bottom - MIN_CELL);
      cs.filter((c) => c !== cell && near(c.y + c.h, pos) && overlapRange(c.x, c.x + c.w, cell.x, cell.x + cell.w))
        .forEach((c) => { lo = Math.max(lo, c.y + MIN_CELL); });
    } else {
      lo = Math.max(lo, cell.y + MIN_CELL);
      cs.filter((c) => c !== cell && near(c.y, pos) && overlapRange(c.x, c.x + c.w, cell.x, cell.x + cell.w))
        .forEach((c) => { hi = Math.min(hi, c.y + c.h - MIN_CELL); });
    }
    if (lo > hi) return 0;
    const np = Math.round(clamp(pos + delta, lo, hi));
    if (near(np, pos)) return 0;
    if (edge === 'n') {
      cell.y = np;
      cell.h = bottom - np;
      cs.filter((c) => c !== cell && near(c.y + c.h, pos) && overlapRange(c.x, c.x + c.w, cell.x, cell.x + cell.w))
        .forEach((c) => { c.h = np - c.y; });
    } else {
      cell.h = np - cell.y;
      cs.filter((c) => c !== cell && near(c.y, pos) && overlapRange(c.x, c.x + c.w, cell.x, cell.x + cell.w))
        .forEach((c) => { const b = c.y + c.h; c.y = np; c.h = b - np; });
    }
    return np - pos;
  }

  const pos = edge === 'w' ? cell.x : cell.x + cell.w;
  if (pos <= EPS || pos >= ow - EPS) return null;
  const rightEdge = cell.x + cell.w;
  let lo = EPS;
  let hi = ow - EPS;
  if (edge === 'w') {
    hi = Math.min(hi, rightEdge - MIN_CELL);
    cs.filter((c) => c !== cell && near(c.x + c.w, pos) && overlapRange(c.y, c.y + c.h, cell.y, cell.y + cell.h))
      .forEach((c) => { lo = Math.max(lo, c.x + MIN_CELL); });
  } else {
    lo = Math.max(lo, cell.x + MIN_CELL);
    cs.filter((c) => c !== cell && near(c.x, pos) && overlapRange(c.y, c.y + c.h, cell.y, cell.y + cell.h))
      .forEach((c) => { hi = Math.min(hi, c.x + c.w - MIN_CELL); });
  }
  if (lo > hi) return 0;
  const np = Math.round(clamp(pos + delta, lo, hi));
  if (near(np, pos)) return 0;
  if (edge === 'w') {
    cell.x = np;
    cell.w = rightEdge - np;
    cs.filter((c) => c !== cell && near(c.x + c.w, pos) && overlapRange(c.y, c.y + c.h, cell.y, cell.y + c.h))
      .forEach((c) => { c.w = np - c.x; });
  } else {
    cell.w = np - cell.x;
    cs.filter((c) => c !== cell && near(c.x, pos) && overlapRange(c.y, c.y + c.h, cell.y, cell.y + c.h))
      .forEach((c) => { const r = c.x + c.w; c.x = np; c.w = r - np; });
  }
  return np - pos;
}

/* ---------- 柜体安装轮廓被拖拽（顶底留空随之保持） ---------- */
export function resizeCabinetEdge(cb, edge, delta) {
  const { w, h } = cb;
  const { oh } = bodyOf(cb);
  if (edge === 'e' || edge === 'w') {
    let dx = Math.round(delta);
    if (edge === 'e') dx = Math.max(MIN_CELL - w, dx);
    else dx = clamp(dx, -cb.x, w - MIN_CELL);
    if (!dx) return 0;
    const edgeX = edge === 'e' ? w : 0;
    cb.cells.forEach((c) => {
      if (edge === 'e' && near(c.x + c.w, edgeX)) c.w = Math.max(MIN_CELL, c.w + dx);
      if (edge === 'w' && near(c.x, edgeX)) c.w = Math.max(MIN_CELL, c.w - dx);
    });
    if (edge === 'e') cb.w = w + dx;
    else { cb.x += dx; cb.w = w - dx; }
    return dx;
  }
  let dy = Math.round(delta);
  if (edge === 's') dy = Math.max(MIN_CELL - oh, dy);
  else dy = clamp(dy, -cb.y, oh - MIN_CELL);
  if (!dy) return 0;
  const edgeY = edge === 's' ? oh : 0;
  cb.cells.forEach((c) => {
    if (edge === 's' && near(c.y + c.h, edgeY)) c.h = Math.max(MIN_CELL, c.h + dy);
    if (edge === 'n' && near(c.y, edgeY)) c.h = Math.max(MIN_CELL, c.h - dy);
  });
  if (edge === 's') cb.h = h + dy;
  else { cb.y += dy; cb.h = h - dy; }
  return dy;
}

/* ---------- 顶底留空变化时，把单元格等比压回柜身 ---------- */
/**
 * @param {object} cb
 * @param {{top?:number, bottom?:number}} gaps
 */
export function applyBodyGaps(cb, gaps) {
  const old = bodyOf(cb);
  const sp = cb.specs || (cb.specs = {});
  if (gaps.top != null) sp.top = Math.max(0, Math.round(Number(gaps.top) || 0));
  if (gaps.bottom != null) sp.bottom = Math.max(0, Math.round(Number(gaps.bottom) || 0));
  const next = bodyOf(cb);
  if (Math.abs(next.oh - old.oh) < 0.01) return 0;
  const k = next.oh / old.oh;
  cb.cells.forEach((c) => {
    c.y = Math.round(c.y * k * 100) / 100;
    c.h = Math.round(c.h * k * 100) / 100;
  });
  /* 跨格门板跟着柜身一起缩放，否则改顶封/踢脚后门板会露出格子 */
  (cb.panels || []).forEach((p) => {
    p.y = Math.round(p.y * k * 100) / 100;
    p.h = Math.round(p.h * k * 100) / 100;
  });
  // 修正累计误差，保证最后一格贴齐柜身底
  const bottomMost = Math.max(...cb.cells.map((c) => c.y + c.h));
  if (Math.abs(bottomMost - next.oh) < 6 && cb.cells.length) {
    cb.cells.forEach((c) => {
      if (Math.abs(c.y + c.h - bottomMost) < 0.6) c.h = Math.max(MIN_CELL, next.oh - c.y);
    });
  }
  return next.oh - old.oh;
}

/* ---------- 工具 ---------- */
export function cellAt(cb, mx, my) {
  for (let i = cb.cells.length - 1; i >= 0; i--) {
    const c = cb.cells[i];
    if (c.hidden) continue;
    if (mx >= c.x && mx <= c.x + c.w && my >= c.y && my <= c.y + c.h) return cb.cells[i];
  }
  return null;
}

export function cellIndexAt(cb, mx, my) {
  const c = cellAt(cb, mx, my);
  return c ? cb.cells.indexOf(c) : -1;
}

/* 柜内单元格数量统计（供状态栏/报价用） */
export function countOpenCells(cb) {
  return cb.cells.filter((c) => c.type === 'open').length;
}

/* ---------- 异形柜轮廓生成器（M2） ----------
 * 坐标口径与 outline 一致：柜身局部 mm、原点=柜身左上、y 轴向下。
 * 顶点列方向统一为「顺时针（y 向下）：左上 → 右上 → 右下 → 左下」，
 * 与 makeRectOutline 同向，避免 outlineArea 符号翻转 / 拐角圆角偏移。
 */

/** 矩形轮廓：左上 → 右上 → 右下 → 左下（顺时针，y 向下） */
export function makeRectOutline(w, h) {
  const W = Math.max(0, Number(w) || 0);
  const H = Math.max(0, Number(h) || 0);
  return [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }];
}

const OUTLINE_CORNERS = ['tl', 'tr', 'br', 'bl'];

/**
 * 矩形 + 指定角圆角（其它三角保持直角）
 * @param {number} w 宽
 * @param {number} h 高
 * @param {number} r 圆角半径（mm；0/负值 = 纯矩形；实际退让距离由 geometry 按 0.45×边长夹住）
 * @param {'tl'|'tr'|'br'|'bl'} corner 圆角所在角，缺省右上（圆弧转角柜立面）
 */
export function makeRoundCornerOutline(w, h, r, corner = 'tr') {
  const pts = makeRectOutline(w, h);
  const idx = OUTLINE_CORNERS.indexOf(corner);
  if (idx < 0) return pts; // 非法角名按直角处理，别让坏参数把轮廓带崩
  const rr = Math.max(0, Number(r) || 0);
  if (rr > 0) pts[idx].r = rr;
  return pts;
}

/** 圆弧转角柜立面轮廓 = 右上角圆角（柜体靠 cabinet.rotation 摆到墙角） */
export function makeCornerOutline(w, h, r) {
  return makeRoundCornerOutline(w, h, r, 'tr');
}

/** 斜接柜轮廓：立面仍是矩形（斜边由 cabinet.rotation 表达，M2 口径） */
export function makeDiagonalOutline(w, h) {
  return makeRectOutline(w, h);
}

/* ---------- 平面 footprint（M2.1，用户口径变更后） ----------
 * 异形柜的「形状」表达在**平面**上：x = 沿墙方向（柜体起点 0），y = 深度（0=贴墙，向下为正）。
 * 顶视图拖四角产生角半径 → makePlanOutline 生成平面轮廓（多边形 + 顶点圆角 r），
 * 平面图渲染 / 3D 挤出（M3）/ 投影面积（M4）共用同一点列；与内部矩形分格 cells 完全解耦。
 */
const PLAN_CORNERS = ['tl', 'tr', 'br', 'bl'];

/**
 * 平面轮廓：矩形 + 四角可选圆角
 * @param {number} w 沿墙宽度（mm）
 * @param {number} d 进深（mm）
 * @param {{tl?:number,tr?:number,br?:number,bl?:number}} radii 各角半径（mm）
 * @returns {Array<{x:number,y:number,r?:number}>} tl → tr → br → bl（顺时针，y 向下）
 */
export function makePlanOutline(w, d, radii = {}) {
  const W = Math.max(1, Math.round(Number(w) || 0));
  const D = Math.max(1, Math.round(Number(d) || 0));
  /* v3.7：半径上限放到「短边长度」= 四分之一圆弧（原来卡在 min/2−10，用户反馈弧度太小）。
   * 只剩两条几何约束：
   *   ① 单个角半径 ≤ min(W, D)
   *   ② 同一条边两端的半径之和 ≤ 该边长（否则两段弧会互相吃掉）
   * 边的配对：tl-tr = 背边(W) / tr-br = 右边(D) / br-bl = 前边(W) / bl-tl = 左边(D) */
  const r = PLAN_CORNERS.map((k) => {
    const v = Math.max(0, Math.round(Number(radii && radii[k]) || 0));
    return Math.min(v, Math.min(W, D));
  });
  [[0, 1, W], [1, 2, D], [2, 3, W], [3, 0, D]].forEach(([i, j, len]) => {
    const sum = r[i] + r[j];
    if (sum > len && sum > 0) {
      const k = len / sum;
      r[i] = Math.floor(r[i] * k);
      r[j] = Math.floor(r[j] * k);
    }
  });
  const pts = [
    { x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: D }, { x: 0, y: D },
  ];
  PLAN_CORNERS.forEach((k, i) => {
    if (r[i] > 0) pts[i].r = r[i];
  });
  return pts;
}

/** 取柜体的平面轮廓：优先用持久化的 outline，否则按 cornerR + 宽深现算（矩形柜即 4 点矩形） */
export function cabinetPlanOutline(cb) {
  if (!cb) return [];
  if (Array.isArray(cb.outline) && cb.outline.length >= 3) return cb.outline;
  return makePlanOutline(cb.w, cb.d, cb.cornerR || {});
}

/* =============================================================
 * 柜体平面摆放（v3.6 柜体旋转）
 *
 * 柜体本地平面坐标：u = 沿墙（0..w，从 cb.x 起算）、v = 深度（0..d，0 = 墙面）。
 * 摆放 = 绕「轮廓中心」旋转 rotation 度，再平移，使旋转后的 footprint
 * 满足两条不变量（2D / 3D / 拾取全都只认这两条，锚点语义不会随角度漂移）：
 *   u' 的最小值 = 0   →  cb.x 永远是「沿墙左边缘」
 *   v' 的最小值 = 0   →  柜体永远在墙的内侧，不会埋进墙里
 *
 * 于是 90°/270° 的柜子天然表现为「一侧贴墙、向房间深处伸出」（岛柜 / 隔断柜），
 * 180° 表现为「原地掉头（背朝房间）」，0° 与旧行为完全等价（du=dv=0）。
 * ============================================================= */
export function cabinetPlanFrame(cb) {
  const w = Math.max(1, Number(cb && cb.w) || 0);
  const d = Math.max(1, Number(cb && cb.d) || 0);
  const deg = ((Math.round(Number(cb && cb.rotation) || 0) % 360) + 360) % 360;
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const cx = w / 2;
  const cy = d / 2;
  /* 旋转后矩形的半宽（沿墙）/ 半深 */
  const hw = (Math.abs(w * cos) + Math.abs(d * sin)) / 2;
  const hd = (Math.abs(w * sin) + Math.abs(d * cos)) / 2;
  const du = hw - cx;
  const dv = Math.max(0, hd - cy);
  return {
    deg, rad, cos, sin, cx, cy, du, dv, w, d,
    rotated: deg % 360 !== 0,
    /* 本地 (u,v) → 摆放后（仍在同一个「墙局部」平面坐标系里） */
    place(u, v) {
      const a = u - cx;
      const b = v - cy;
      return { u: cx + a * cos - b * sin + du, v: cy + a * sin + b * cos + dv };
    },
    /* 摆放后 → 本地（逆变换：拾取 / 拖圆角手柄要反算回柜体自己的坐标） */
    unplace(u2, v2) {
      const a = u2 - du - cx;
      const b = v2 - dv - cy;
      return { u: cx + a * cos + b * sin, v: cy - a * sin + b * cos };
    },
    /* 旋转后 footprint 的轴对齐范围（本地 mm，沿墙 0..2hw / 深度 0..2hd） */
    get extent() {
      return { u0: 0, u1: 2 * hw, v0: 0, v1: 2 * hd };
    },
  };
}
