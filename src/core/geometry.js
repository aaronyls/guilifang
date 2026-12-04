import { SNAP_DIST } from './constants.js';

/* 矩形相交检测 */
export function overlaps(ax, ay, aw, ah, bx, by, bw, bh) {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

/* 精确找空位：候选点对齐到各对象边缘与墙边界，不漏掉任何可行位置
 * opts.preferBottom = true 时优先落地（定制柜默认坐在地面上，而不是吊在天花上） */
export function findFreePosFor(wall, w, h, opts = {}) {
  const objs = [...wall.blocks, ...wall.cabinets];
  const xs = new Set([0, wall.w - w]);
  const ys = new Set([0, wall.h - h]);
  objs.forEach((o) => {
    xs.add(o.x + o.w);
    xs.add(o.x - w);
    ys.add(o.y + o.h);
    ys.add(o.y - h);
  });
  const cx = [...xs].filter((v) => v >= 0 && v <= wall.w - w).sort((a, b) => a - b);
  const cy = [...ys].filter((v) => v >= 0 && v <= wall.h - h).sort((a, b) => a - b);
  if (opts.preferBottom) cy.reverse();
  for (const y of cy) {
    for (const x of cx) {
      if (!objs.some((o) => overlaps(x, y, w, h, o.x, o.y, o.w, o.h))) return { x, y };
    }
  }
  return null;
}

/* 计算墙面最大空白矩形（网格 + 贪心扩展），用于无默认尺寸空位时智能缩放置 */
export function computeFreeRect(wall) {
  const objs = [...wall.blocks, ...wall.cabinets];
  const STEP = 100;
  let best = null;
  for (let gy = 0; gy <= wall.h - 100; gy += STEP) {
    for (let gx = 0; gx <= wall.w - 100; gx += STEP) {
      if (objs.some((o) => overlaps(gx + 2, gy + 2, STEP - 4, STEP - 4, o.x, o.y, o.w, o.h))) continue;
      let maxW = wall.w - gx;
      for (const o of objs) { if (o.y < gy + STEP && gy < o.y + o.h && o.x > gx) maxW = Math.min(maxW, o.x - gx); }
      let maxH = wall.h - gy;
      for (const o of objs) { if (o.x < gx + maxW && gx < o.x + o.w && o.y > gy) maxH = Math.min(maxH, o.y - gy); }
      if (maxW >= 100 && maxH >= 100) {
        const area = maxW * maxH;
        if (!best || area > best.area) best = { x: gx, y: gy, w: maxW, h: maxH, area };
      }
    }
  }
  return best;
}

/* 移动吸附：对象四条边吸到墙边界或其它对象的边
 * 返回 { x, y, lines }，lines 用于画贯穿参考线 */
export function snapMove(wall, obj, nx, ny, threshold = 40) {
  const others = [...wall.blocks, ...wall.cabinets].filter((o) => o.id !== obj.id && !o.hidden);
  const candX = [0, wall.w];
  const candY = [0, wall.h];
  others.forEach((o) => {
    candX.push(o.x, o.x + o.w);
    candY.push(o.y, o.y + o.h);
  });

  const pick = (cands, raw, size) => {
    let best = null;
    for (const v of cands) {
      /* 左/上边贴过去 */
      const d1 = raw - v;
      if (Math.abs(d1) <= threshold && (!best || Math.abs(d1) < Math.abs(best.d))) best = { pos: v, line: v, d: d1 };
      /* 右/下边贴过去 */
      const d2 = raw + size - v;
      if (Math.abs(d2) <= threshold && (!best || Math.abs(d2) < Math.abs(best.d))) best = { pos: v - size, line: v, d: d2 };
    }
    return best;
  };

  const bx = pick(candX, nx, obj.w);
  const by = pick(candY, ny, obj.h);
  const rawX = bx ? bx.pos : nx;
  const rawY = by ? by.pos : ny;
  const x = Math.max(0, Math.min(wall.w - obj.w, rawX));
  const y = Math.max(0, Math.min(wall.h - obj.h, rawY));

  const lines = [];
  if (bx && Math.abs(x - rawX) < 0.5) lines.push({ axis: 'x', v: bx.line });
  if (by && Math.abs(y - rawY) < 0.5) lines.push({ axis: 'y', v: by.line });

  return { x: Math.round(x), y: Math.round(y), lines };
}

/* 移动吸附 + 防重叠（返回 null 表示位置非法） */
export function resolvePosition(wall, obj, nx, ny) {
  let x = Math.max(0, Math.min(wall.w - obj.w, nx));
  let y = Math.max(0, Math.min(wall.h - obj.h, ny));
  const others = [...wall.blocks, ...wall.cabinets].filter((o) => o.id !== obj.id);
  for (let guard = 0; guard < 6; guard++) {
    let moved = false;
    for (const o of others) {
      const yOverlap = y < o.y + o.h && y + obj.h > o.y;
      const xOverlap = x < o.x + o.w && x + obj.w > o.x;
      if (yOverlap) {
        if (Math.abs((x + obj.w) - o.x) <= SNAP_DIST) { x = o.x - obj.w; moved = true; }
        if (Math.abs(x - (o.x + o.w)) <= SNAP_DIST) { x = o.x + o.w; moved = true; }
      }
      if (xOverlap) {
        if (Math.abs((y + obj.h) - o.y) <= SNAP_DIST) { y = o.y - obj.h; moved = true; }
        if (Math.abs(y - (o.y + o.h)) <= SNAP_DIST) { y = o.y + o.h; moved = true; }
      }
    }
    if (!moved) break;
    x = Math.max(0, Math.min(wall.w - obj.w, x));
    y = Math.max(0, Math.min(wall.h - obj.h, y));
  }
  for (const o of others) {
    if (overlaps(x, y, obj.w, obj.h, o.x, o.y, o.w, o.h)) return null;
  }
  return { x: Math.round(x), y: Math.round(y) };
}

/* =============================================================
 * 异形轮廓（outline，M2；SCHEMA 3 已预留 cabinet.outline 数据位）
 *
 * 轮廓 = 柜身局部毫米坐标下的有序顶点列 [{x, y, r?}, ...]，首尾自动闭合：
 *   x/y  = 顶点坐标（原点 = 柜身左上，y 轴向下，与 2D 立面一致）
 *   r    = 该顶点的圆角半径（缺省 / 0 = 直角）
 * 既有 5 个矩形函数保持不变；本段全部是纯函数，不改入参。
 *
 * 圆角是「报价粗估」精度（P0）的近似，不是精确圆弧：
 *   沿两条相邻边各退 d = min(r, 0.45 × 边长A, 0.45 × 边长B)，
 *   中间用二次贝塞尔（控制点 = 顶点）近似 1/4 圆，再按 16 段 de Casteljau 采样。
 *   该二次贝塞尔弧中点比真实圆弧外凸约 6%·r（r=300 时约 18mm）；
 *   切角面积比真实 1/4 圆少约 4.8%·r²（r=300 时约 4.3e3 mm²），
 *   占 1000×2400 整柜面积仅约 0.18%，远小于 1% 报价容差；
 *   M3 需要按真实圆弧开料/建模时再换参数方程。
 * 非法输入一律安全降级：outlinePoints → []、outlineArea → 0、
 *   pointInOutline → false、outlineToSvgPath → ''、outlineBounds → 零矩形。
 * ============================================================= */

const OUTLINE_EPS = 1e-9;
const OUTLINE_SAMPLES = 16;

/* 清洗点列：去非法顶点 / 连续重复点 / 尾部重复首点；有效点 < 3 → null */
function sanitizeOutline(outline) {
  if (!Array.isArray(outline) || outline.length < 3) return null;
  const pts = [];
  for (const p of outline) {
    if (!p || typeof p !== 'object') return null;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
    const q = { x: p.x, y: p.y };
    if (Number.isFinite(p.r) && p.r > 0) q.r = p.r;
    const last = pts[pts.length - 1];
    if (last && Math.abs(last.x - q.x) < OUTLINE_EPS && Math.abs(last.y - q.y) < OUTLINE_EPS) continue;
    pts.push(q);
  }
  while (pts.length >= 2) {
    const a = pts[0];
    const b = pts[pts.length - 1];
    if (Math.abs(a.x - b.x) < OUTLINE_EPS && Math.abs(a.y - b.y) < OUTLINE_EPS) pts.pop();
    else break;
  }
  return pts.length >= 3 ? pts : null;
}

const lerpPoint = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/* 二次贝塞尔按 n 段等参采样：de Casteljau 两次线性插值（与展开式等价） */
function quadSample(p0, c, p2, n) {
  const out = [p0];
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    out.push(lerpPoint(lerpPoint(p0, c, t), lerpPoint(c, p2, t), t));
  }
  return out;
}

/* 单个顶点的圆角：退让起点 p0、终点 p2，控制点 = 顶点本身；直角返回 null */
function cornerArc(v, prev, next, samples) {
  const r = Number.isFinite(v.r) && v.r > 0 ? v.r : 0;
  if (!r) return null;
  const la = Math.hypot(prev.x - v.x, prev.y - v.y);
  const lb = Math.hypot(next.x - v.x, next.y - v.y);
  if (la < OUTLINE_EPS || lb < OUTLINE_EPS) return null;
  /* 0.45 上限：相邻两个圆角之间至少留 10% 的直边，不会互相吃掉 */
  const d = Math.min(r, 0.45 * la, 0.45 * lb);
  if (!(d > OUTLINE_EPS)) return null;
  const p0 = { x: v.x + ((prev.x - v.x) / la) * d, y: v.y + ((prev.y - v.y) / la) * d };
  const p2 = { x: v.x + ((next.x - v.x) / lb) * d, y: v.y + ((next.y - v.y) / lb) * d };
  const n = Math.max(1, Math.min(64, Math.round(Number(samples) || OUTLINE_SAMPLES)));
  return { p0, p2, control: { x: v.x, y: v.y }, pts: quadSample(p0, { x: v.x, y: v.y }, p2, n) };
}

/**
 * 轮廓 → 展开折线（圆角按 samples 段采样；闭合但不重复首点）
 * 直角顶点 1 点；圆角顶点 = 退让起点 + (samples-1) 个弧内点 + 终点。
 * @param {Array<{x:number,y:number,r?:number}>} outline
 * @param {number} samples 每段圆角的贝塞尔采样段数（默认 16）
 * @returns {Array<{x:number,y:number}>}
 */
export function outlinePoints(outline, samples = OUTLINE_SAMPLES) {
  const pts = sanitizeOutline(outline);
  if (!pts) return [];
  const n = pts.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const v = pts[i];
    const arc = cornerArc(v, pts[(i - 1 + n) % n], pts[(i + 1) % n], samples);
    if (!arc) out.push({ x: v.x, y: v.y });
    else for (const p of arc.pts) out.push({ x: p.x, y: p.y });
  }
  return out;
}

/**
 * 轮廓 → SVG path 字符串（圆角输出 Q，其余 L；闭合 Z）
 * @param {Array} outline 顶点列
 * @param {number} ox 平移 x（变换后 = ox + x*k）
 * @param {number} oy 平移 y
 * @param {number} k 缩放系数
 * @param {number} digits 坐标保留小数位（默认 2）
 * @returns {string} 例：'M 0 0 L 900 0 L 900 2400 L 0 2400 Z'
 */
export function outlineToSvgPath(outline, ox = 0, oy = 0, k = 1, digits = 2) {
  const pts = sanitizeOutline(outline);
  if (!pts) return '';
  const dx = Number(ox) || 0;
  const dy = Number(oy) || 0;
  const kk = Number.isFinite(Number(k)) ? Number(k) : 1;
  const dg = Math.max(0, Math.min(6, Math.round(Number.isFinite(Number(digits)) ? Number(digits) : 2)));
  const nf = (v) => {
    const r = Number(v.toFixed(dg));
    return String(Object.is(r, -0) ? 0 : r);
  };
  const xy = (p) => `${nf(dx + p.x * kk)} ${nf(dy + p.y * kk)}`;
  const parts = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const v = pts[i];
    const arc = cornerArc(v, pts[(i - 1 + n) % n], pts[(i + 1) % n], OUTLINE_SAMPLES);
    if (!arc) {
      parts.push((parts.length ? 'L ' : 'M ') + xy(v));
    } else {
      parts.push((parts.length ? 'L ' : 'M ') + xy(arc.p0));
      parts.push('Q ' + xy(arc.control) + ' ' + xy(arc.p2));
    }
  }
  parts.push('Z');
  return parts.join(' ');
}

/* 点是否落在线段上（含端点，容差 1e-6，用于边界命中） */
function onSegment(px, py, a, b) {
  const cross = (b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x);
  if (Math.abs(cross) > 1e-6) return false;
  const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  if (len2 < OUTLINE_EPS) return Math.abs(px - a.x) < 1e-6 && Math.abs(py - a.y) < 1e-6;
  const dot = (px - a.x) * (b.x - a.x) + (py - a.y) * (b.y - a.y);
  return dot >= -1e-6 && dot <= len2 + 1e-6;
}

/**
 * 点是否在轮廓内（射线法 + 边界命中；用展开折线判定）
 * @returns {boolean} 非法轮廓 / 点数 < 3 / 非有限坐标 → false
 */
export function pointInOutline(outline, px, py) {
  const pts = outlinePoints(outline);
  if (!pts || pts.length < 3) return false;
  const x = Number(px);
  const y = Number(py);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    if (onSegment(x, y, pts[j], pts[i])) return true;
  }
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    if ((a.y > y) !== (b.y > y)) {
      const xx = a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y);
      if (x < xx) inside = !inside;
    }
  }
  return inside;
}

/**
 * 轮廓包围盒（含圆角采样点；圆角不会超出原直边，包围盒通常仍是原矩形）
 * @returns {{x:number,y:number,w:number,h:number}} 非法 → 零矩形
 */
export function outlineBounds(outline) {
  const pts = outlinePoints(outline);
  if (!pts || !pts.length) return { x: 0, y: 0, w: 0, h: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/**
 * 轮廓面积（鞋带公式取绝对值；圆角按采样折线计入）
 * @returns {number} 点数 < 3 / 非法 → 0
 */
export function outlineArea(outline) {
  const pts = outlinePoints(outline);
  if (!pts || pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

/**
 * 多个轮廓的并集面积（报价用：重叠柜体不重复计面积）
 * 算法：取所有轮廓 bbox 的并，按 y 以 5mm 步长扫描；
 *   每条扫描线先按轮廓各自求 x 交点、奇数交点兜底后两两配对成区间，
 *   再合并所有轮廓的区间求并集长度 × 该扫描条带高度。
 * 圆角弧段已在 outlinePoints 内按折线采样，这里不再区分。
 * @param {Array<Array>} outlines 轮廓数组
 * @returns {number} 空/非法 → 0
 */
export function outlineUnionArea(outlines) {
  const list = Array.isArray(outlines) ? outlines : [];
  const polys = [];
  for (const o of list) {
    const pts = outlinePoints(o);
    if (pts && pts.length >= 3) polys.push(pts);
  }
  if (!polys.length) return 0;

  let minY = Infinity;
  let maxY = -Infinity;
  for (const poly of polys) {
    for (const p of poly) {
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }
  if (!(maxY - minY > OUTLINE_EPS)) return 0;

  const STEP = 5; // 5mm 扫描步长：远高于「报价粗估」所需精度
  let total = 0;
  for (let y0 = minY; y0 < maxY - OUTLINE_EPS; y0 += STEP) {
    const y1 = Math.min(maxY, y0 + STEP);
    const yc = (y0 + y1) / 2;
    const band = y1 - y0;
    const spans = [];
    for (const poly of polys) {
      const xs = [];
      const n = poly.length;
      for (let i = 0; i < n; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % n];
        /* 半开区间：水平边与「顶点正好落在扫描线」不会重复计数 */
        if ((a.y <= yc && b.y > yc) || (b.y <= yc && a.y > yc)) {
          xs.push(a.x + ((yc - a.y) / (b.y - a.y)) * (b.x - a.x));
        }
      }
      if (xs.length < 2) continue;
      xs.sort((m, q) => m - q);
      if (xs.length % 2) xs.pop(); // 数值退化兜底：奇数交点丢弃末位
      for (let i = 0; i + 1 < xs.length; i += 2) spans.push([xs[i], xs[i + 1]]);
    }
    if (!spans.length) continue;
    spans.sort((a, b) => a[0] - b[0]);
    let len = 0;
    let s0 = spans[0][0];
    let e0 = spans[0][1];
    for (let i = 1; i < spans.length; i++) {
      const s = spans[i][0];
      const e = spans[i][1];
      if (s <= e0 + OUTLINE_EPS) {
        if (e > e0) e0 = e;
      } else {
        len += e0 - s0;
        s0 = s;
        e0 = e;
      }
    }
    len += e0 - s0;
    total += len * band;
  }
  return total;
}

/**
 * 轮廓缩放/平移：返回新点列，绝不改原数组
 *   新顶点 = (ox + x*k, oy + y*k)；圆角半径按 |k| 同比缩放（镜像时仍为正）
 * @returns {Array<{x:number,y:number,r?:number}>}
 */
export function scaleOutline(outline, ox = 0, oy = 0, k = 1) {
  if (!Array.isArray(outline)) return [];
  const dx = Number(ox) || 0;
  const dy = Number(oy) || 0;
  const kk = Number.isFinite(Number(k)) ? Number(k) : 1;
  const out = [];
  for (const p of outline) {
    if (!p || typeof p !== 'object' || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const q = { x: dx + p.x * kk, y: dy + p.y * kk };
    if (Number.isFinite(p.r) && p.r > 0) q.r = p.r * Math.abs(kk);
    out.push(q);
  }
  return out;
}

/* ---------- M2.1：点到线段投影（平面图拖柜体找最近墙 / 沿墙定位） ---------- */
export function projectOnSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 1e-9 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const x = ax + dx * t;
  const y = ay + dy * t;
  return { t, x, y, dist: Math.hypot(px - x, py - y) };
}

/* =============================================================
 * M2.2：闭合区域检测（平面图用）
 * 把墙段端点按 tol(mm) 归并成顶点，找简单环（每条边的「去掉自身后的最短回路」），
 * 用于平面图填充「密闭区域」。返回按面积降序的环：{ points, area }
 * ============================================================= */
export function findClosedLoops(segments, tol = 2) {
  const list = Array.isArray(segments) ? segments : [];
  const snap = (v) => Math.round(v / tol) * tol;
  const nodeOf = new Map();
  const keyOf = (x, y) => `${snap(x)},${snap(y)}`;
  const edges = [];
  const adj = new Map();
  const pushAdj = (from, to, edge) => {
    if (!adj.has(from)) adj.set(from, []);
    adj.get(from).push({ to, edge });
  };
  list.forEach((s) => {
    if (!s) return;
    const ax = Number(s.x) || 0;
    const ay = Number(s.y) || 0;
    const bx = Number(s.ex != null ? s.ex : Number(s.x) + Number(s.length) || 0) || 0;
    const by = Number(s.ey != null ? s.ey : Number(s.y) + Number(s.length) || 0) || 0;
    const a = keyOf(ax, ay);
    const b = keyOf(bx, by);
    if (a === b) return;
    if (!nodeOf.has(a)) nodeOf.set(a, { x: ax, y: ay });
    if (!nodeOf.has(b)) nodeOf.set(b, { x: bx, y: by });
    const id = edges.length;
    edges.push({ a, b, id });
    pushAdj(a, b, id);
    pushAdj(b, a, id);
  });
  const area2 = (pts) => {
    let s = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const q = pts[(i + 1) % pts.length];
      s += p.x * q.y - q.x * p.y;
    }
    return s;
  };
  const loops = [];
  const seen = new Set();
  edges.forEach((e) => {
    /* BFS：找 e.a → e.b 不经过 e 的最短路径 */
    const prev = new Map([[e.a, null]]);
    const q = [e.a];
    let found = false;
    while (q.length && !found) {
      const cur = q.shift();
      const nbs = adj.get(cur) || [];
      for (let k = 0; k < nbs.length; k++) {
        const nb = nbs[k];
        if (nb.edge === e.id || prev.has(nb.to)) continue;
        prev.set(nb.to, { from: cur, edge: nb.edge });
        if (nb.to === e.b) { found = true; break; }
        q.push(nb.to);
      }
    }
    if (!found) return;
    const keys = [];
    let cur = e.b;
    while (prev.get(cur)) {
      keys.push(cur);
      cur = prev.get(cur).from;
    }
    keys.push(e.a);
    keys.reverse(); /* 环 = e.a → … → e.b（闭合边由 e 本身补上） */
    const canon = [...keys].sort().join('|');
    if (seen.has(canon)) return;
    const pts = keys.map((k) => ({ ...nodeOf.get(k) }));
    const area = Math.abs(area2(pts) / 2);
    if (area < 10000) return; /* 忽略 <0.01㎡ 的伪环 */
    seen.add(canon);
    loops.push({ points: pts, area });
  });
  return loops.sort((a, b) => b.area - a.area);
}

/* =============================================================
 * 墙体接头（v3.8 重写：端点「依附」到任意墙的中线，含 T 型接头）
 *
 * 平面图里墙是「以中心线为轴、宽度 = 墙厚」的带子。只要一条墙的**端点**落在
 * 另一条墙的中线上（端点也行、中段也行），两条带子就会在接头处交叉重叠 ——
 * 看起来像两根墙戳在一起，既挡视线也让人没法按真实长度摆柜子。
 *
 * 口径（用户 2026-11-16 确认）：**wall.length 是「含相交位置」的输入长度**
 * （= 中心线长度，转角处量到对方中心线）；**几何上让搭接方延展到宿主墙的外表面**
 * （`wallJointExtends`），于是转角处是「一面墙的端头整个贴在另一面墙的侧面上」，
 * 实体完整、不缺口、不换边。
 *   - 搭接方的端点沿自身方向**向外延展「宿主墙厚 / 2」** → 端面落在宿主外表面；
 *   - 宿主墙**不动**（T 型里那面贯穿墙保持整段）。
 *   - 共线续接（一面长墙被拆成两段）不算接头，不延展。
 *
 * 同时记下「端点落在宿主墙上的位置」：along = 到宿主起点的距离，
 * d1 = along、d2 = 宿主长度 − along，供平面图标注「端点到两边的距离」。
 * ============================================================= */

/** 墙段端点（与 floorplanSegments 同口径，纯几何） */
function wallEndsOf(w) {
  const a = ((Number(w && w.angle) || 0) * Math.PI) / 180;
  const L = Math.max(0, Number(w && w.length) || 0);
  const x = Number(w && w.x) || 0;
  const y = Number(w && w.y) || 0;
  return [
    { x, y },
    { x: x + L * Math.cos(a), y: y + L * Math.sin(a) },
  ];
}

/**
 * 每条墙两个端点的依附关系。
 * @returns {Map<string, {s: Attach|null, e: Attach|null}>}
 *   Attach = { hostId, hostName, hostAngle, along, d1, d2, t, mid }
 *   mid=true 表示落在宿主墙中段（T 型），false = 落在宿主端点上（L 型转角）
 */
export function wallAttachments(walls, opts = {}) {
  const list = (walls || []).filter(Boolean);
  const tol = opts.tol != null ? opts.tol : 3;
  const out = new Map();
  list.forEach((w) => out.set(w.id, { s: null, e: null }));
  list.forEach((A) => {
    const aa = ((Number(A.angle) || 0) * Math.PI) / 180;
    const aLen = Math.max(0, Number(A.length) || 0);
    wallEndsOf(A).forEach((p, pi) => {
      let best = null;
      list.forEach((B) => {
        if (B.id === A.id) return;
        const ba = ((Number(B.angle) || 0) * Math.PI) / 180;
        const bLen = Math.max(0, Number(B.length) || 0);
        if (bLen <= 0) return;
        /* 共线：同一条线上的两段（长墙断开 / 续接）→ 不算接头，不裁 */
        if (Math.abs(Math.sin(aa - ba)) < 0.15) return;
        const bx = Number(B.x) || 0;
        const by = Number(B.y) || 0;
        const pr = projectOnSegment(p.x, p.y, bx, by, bx + bLen * Math.cos(ba), by + bLen * Math.sin(ba));
        if (pr.dist > tol) return;
        const along = pr.t * bLen;
        const t = Math.max(0, Number(B.thickness) || 120);
        const cand = {
          hostId: B.id,
          hostName: B.name || B.id,
          hostAngle: Number(B.angle) || 0,
          along,
          d1: along,
          d2: Math.max(0, bLen - along),
          t,
          /* 落在宿主端点 40mm 内算「转角」，否则算「T 型中段」 */
          mid: along > 40 && bLen - along > 40,
        };
        /* 同一端点被多条墙穿过时，按宿主墙厚取最大（缩回量取最大才不穿插） */
        if (!best || cand.t > best.t || (cand.t === best.t && cand.mid && !best.mid)) best = cand;
      });
      out.get(A.id)[pi === 0 ? 's' : 'e'] = best;
    });
  });
  return out;
}

/** 所有「端点到两边距离」的标注点（只取中段依附 / T 型，转角没意义） */
export function wallTJoints(walls) {
  const atts = wallAttachments(walls);
  const list = [];
  (walls || []).filter(Boolean).forEach((w) => {
    const rec = atts.get(w.id);
    if (!rec) return;
    wallEndsOf(w).forEach((p, pi) => {
      const att = rec[pi === 0 ? 's' : 'e'];
      if (!att || !att.mid) return;
      list.push({ wallId: w.id, end: pi === 0 ? 's' : 'e', x: p.x, y: p.y, ...att });
    });
  });
  return list;
}

/**
 * 每个接头端应该**向外延展**多少（mm）。
 *
 * 墙带以中心线为轴对称（宽 = 墙厚）。搭接方的端点是从宿主墙中线上取的，
 * 所以只要沿自身方向**向外延展「宿主墙厚 / 2」**，它的端面就正好落在宿主墙的
 * 外表面上 —— 视觉上就是「一面墙的端头整个贴在另一面墙的侧面上」（用户 2026-11-16
 * 实测要求的效果），而不是各自退让、在角上换一条边相接。
 *
 * 宿主墙自己不动：T 型里贯穿墙保持整段；L 角里两面墙各自延展对方的半厚，
 * 两条带子的并集是一个完整的 L 形实体（外角被填满，没有缺口）。
 *
 * 共线续接不算接头 → 不延展（否则两段重叠面积大，3D 里会 z-fighting）。
 * @returns {Map<string, {s:number, e:number}>} 正值 = 向外延展
 */
export function wallJointExtends(walls) {
  const list = (walls || []).filter(Boolean);
  const atts = wallAttachments(walls);
  const out = new Map();
  list.forEach((w) => {
    const rec = atts.get(w.id) || { s: null, e: null };
    const L = Math.max(0, Number(w.length) || 0);
    /* 夹取到半墙长：极短墙（<2×延展量）也不会首尾翻折 */
    const cap = L * 0.5;
    const es = rec.s ? Math.min(rec.s.t / 2, cap) : 0;
    const ee = rec.e ? Math.min(rec.e.t / 2, cap) : 0;
    out.set(w.id, { s: es, e: ee });
  });
  return out;
}

/**
 * 3D 墙身端头的**斜接切割**（口径与 2D 的 wallJointExtends 不同，别混用）。
 *
 * 背景：3D 墙身整个压在中心线一侧（d ∈ [0, t]，d 是沿墙法线的进深），
 * 而 2D 墙带以中心线对称。端头没越过宿主中线就会漏一条真实的缝（0 ~ 宿主墙厚），
 * 所以 3D 必须自己算「端面切成什么样」。
 *
 * 这里返回的是**端边在平面上的两个角点**，而不是一个延展长度 —— 因为斜墙用方头端面
 * 永远做不对：延展少了在锐角侧漏缝，延展多了在钝角侧凸出墙外（用户实测：斜墙把相邻
 * 正交墙也拉长了，墙头整体凸出）。正确做法是把端面**沿宿主外表面斜切**：
 * 垂直相交时斜切退化成方头（= 原来的整厚延展，M8/M11 数值不变），斜交时是一条斜边，
 * 既不漏缝也不越出宿主外表面。
 *
 * 局部坐标：s 沿墙（相对墙中心）、d 进深（0 = 靠室内那面，t = 背面）。
 * 宿主墙带：0 ≤ (q − P)·n_H ≤ t_H（n_H = (sinθ_H, −cosθ_H)），外表面是其中离我们更远的那面。
 *
 * @returns {Map<string, {quad: Array<[number,number]>, s: object, e: object}>}
 *   quad = 墙身平面四边形（4 个 [s, d]，顺序：起点 d0 → 终点 d0 → 终点 dt → 起点 dt）
 *   s/e  = 端头切割信息（s0/s1 为两侧的沿墙坐标、cut 表示是否被斜接、ext 为最大外延量）
 */
export function wallJoinSolids(walls, opts = {}) {
  const list = (walls || []).filter(Boolean);
  const tol = opts.tol != null ? opts.tol : 3;
  const out = new Map();
  list.forEach((w) => {
    const L = Math.max(0, Number(w.length) || 0);
    const tw = Math.max(0, Number(w.thickness) || 120);
    const th = ((Number(w.angle) || 0) * Math.PI) / 180;
    const u = { x: Math.cos(th), y: Math.sin(th) };
    const n = { x: Math.sin(th), y: -Math.cos(th) };
    const wx = Number(w.x) || 0;
    const wy = Number(w.y) || 0;
    const C = { x: wx + (L / 2) * u.x, y: wy + (L / 2) * u.y };
    const cap = Math.max(tw, 400) * 2.5;
    const rec = {};
    [
      { key: 's', E: { x: wx, y: wy }, outward: { x: -u.x, y: -u.y }, base: -L / 2 },
      { key: 'e', E: { x: wx + L * u.x, y: wy + L * u.y }, outward: u, base: L / 2 },
    ].forEach((end) => {
      /* 挑宿主：越垂直越优先（斜墙不能去抢正交墙的接头，否则会把正交墙拉长凸出） */
      let best = null;
      list.forEach((h) => {
        if (h.id === w.id) return;
        const hl = Math.max(0, Number(h.length) || 0);
        if (hl <= 0) return;
        const ha = ((Number(h.angle) || 0) * Math.PI) / 180;
        /* a = u·n_H = sin(θ_H − θ_w)：把宿主墙带投影到本墙轴上的系数 */
        const a = Math.sin(ha - th);
        /* 共线 / 近平行：不算接头（两段本就在一条线上，切开反而插进去） */
        if (Math.abs(a) < 0.12) return;
        const ht = Math.max(0, Number(h.thickness) || 120);
        const hx = Number(h.x) || 0;
        const hy = Number(h.y) || 0;
        const hn = { x: Math.sin(ha), y: -Math.cos(ha) };
        const hu = { x: Math.cos(ha), y: Math.sin(ha) };
        const dx = end.E.x - hx;
        const dy = end.E.y - hy;
        const off = dx * hn.x + dy * hn.y;
        if (Math.abs(off) > ht / 2 + tol) return;          // 不在宿主墙带内
        const along = dx * hu.x + dy * hu.y;
        if (along < -tol || along > hl + tol) return;      // 超出宿主长度范围
        const score = Math.abs(a);
        if (!best || score > best.score) best = { score, hn, ht, hx, hy, a };
      });
      if (!best) {
        rec[end.key] = { s0: end.base, s1: end.base, cut: false, ext: 0 };
        return;
      }
      const { hn, ht, hx, hy, a } = best;
      const b = n.x * hn.x + n.y * hn.y;
      /* 端头往里 12mm、墙身中深处的参考点：判断我们从宿主墙带的哪一侧过来 */
      const ref = {
        x: end.E.x - 12 * end.outward.x + (tw / 2) * n.x,
        y: end.E.y - 12 * end.outward.y + (tw / 2) * n.y,
      };
      const v = (ref.x - hx) * hn.x + (ref.y - hy) * hn.y;
      /* 外表面：从墙带这一侧看过去最远的那一面（0 或 t_H） */
      const face = v < ht / 2 ? ht : 0;
      /* 局部直线：sinΔ·s + cosΔ·d = face − (C − P)·n_H */
      const cc = face - ((C.x - hx) * hn.x + (C.y - hy) * hn.y);
      const clampS = (x) => Math.max(end.base - cap, Math.min(end.base + cap, x));
      let s0 = clampS(cc / a);
      let s1 = clampS((cc - tw * b) / a);
      /* **只外延、不回切**：墙面已经埋进宿主墙带里（= 转角本来就被对方盖住）时，
       * 切到「远面」反而会把墙削短一截 —— 那才是用户说的「墙被吃掉/错开」。 */
      const beyond = end.key === 's'
        ? Math.max(s0, s1) <= end.base + 0.5
        : Math.min(s0, s1) >= end.base - 0.5;
      if (!beyond) {
        rec[end.key] = { s0: end.base, s1: end.base, cut: false, ext: 0 };
        return;
      }
      const ext = end.key === 's'
        ? Math.max(0, -Math.min(s0, s1) - L / 2)
        : Math.max(0, Math.max(s0, s1) - L / 2);
      rec[end.key] = { s0, s1, cut: true, ext };
    });
    /* 两端切割不能互相穿过（极短墙 + 斜接才会遇到）：越界就退回方头 */
    if (rec.s.s0 >= rec.e.s0 - 1 || rec.s.s1 >= rec.e.s1 - 1) {
      if (rec.s.cut && rec.e.cut) {
        if (rec.e.s0 - rec.s.s0 < rec.e.s1 - rec.s.s1) rec.s = { s0: -L / 2, s1: -L / 2, cut: false, ext: 0 };
        else rec.e = { s0: L / 2, s1: L / 2, cut: false, ext: 0 };
      } else if (rec.s.cut) rec.s = { s0: -L / 2, s1: -L / 2, cut: false, ext: 0 };
      else rec.e = { s0: L / 2, s1: L / 2, cut: false, ext: 0 };
    }
    rec.quad = [
      [rec.s.s0, 0], [rec.e.s0, 0], [rec.e.s1, tw], [rec.s.s1, tw],
    ];
    out.set(w.id, rec);
  });
  return out;
}

/** 兼容旧调用：只要「每端最多外延多少」（mm）。数值 = 斜接切割的最大外扩量 */
export function wallJoinExtends3d(walls, opts = {}) {
  const out = new Map();
  wallJoinSolids(walls, opts).forEach((r, id) => {
    out.set(id, { s: Math.round(r.s.ext * 100) / 100, e: Math.round(r.e.ext * 100) / 100 });
  });
  return out;
}

/**
 * 指针点 → 吸附到墙体网络（画墙 / 拖端点 / 整墙平移都走这里）。
 * 优先级：别的墙端点（转角） > 任何墙的中线（T 型）。
 * @returns {null | {x,y,kind:'end'|'line',wallId,along,d1,d2,t,mid}}
 */
export function snapToWallNetwork(walls, pt, opts = {}) {
  const list = (walls || []).filter(Boolean);
  if (!list.length || !pt) return null;
  const skip = opts.excludeWallId;
  const tolEnd = opts.tolEnd != null ? opts.tolEnd : 180;
  const tolLine = opts.tolLine != null ? opts.tolLine : 150;
  let endBest = null;
  let lineBest = null;
  list.forEach((w) => {
    if (skip && w.id === skip) return;
    const a = ((Number(w.angle) || 0) * Math.PI) / 180;
    const L = Math.max(0, Number(w.length) || 0);
    const bx = Number(w.x) || 0;
    const by = Number(w.y) || 0;
    const t = Math.max(0, Number(w.thickness) || 120);
    wallEndsOf(w).forEach((p) => {
      const d = Math.hypot(pt.x - p.x, pt.y - p.y);
      if (d <= tolEnd && (!endBest || d < endBest.d)) {
        endBest = {
          x: Math.round(p.x), y: Math.round(p.y), kind: 'end', wallId: w.id, d, t,
          hostAngle: Number(w.angle) || 0, along: 0, d1: 0, d2: L, mid: false,
        };
      }
    });
    if (L <= 0) return;
    const pr = projectOnSegment(pt.x, pt.y, bx, by, bx + L * Math.cos(a), by + L * Math.sin(a));
    if (pr.dist > tolLine) return;
    const along = Math.round(pr.t * L);
    if (!lineBest || pr.dist < lineBest.d) {
      lineBest = {
        x: Math.round(pr.x), y: Math.round(pr.y), kind: 'line', wallId: w.id, d: pr.dist, t,
        hostAngle: Number(w.angle) || 0,
        along, d1: along, d2: Math.max(0, L - along),
        mid: along > 40 && L - along > 40,
      };
    }
  });
  return endBest || lineBest;
}

/**
 * 端点接到宿主墙后「拉直」（v3.9）。
 *
 * 手拖很难精确摆出直角：直接取「吸附点 → 另一端」的方向，得到的往往是 88.4° /
 * 91.7° 这种斜插，视觉上就是「墙永远拉不直」、「接上去是歪的」。
 * 这里在**方向接近与宿主成 0°/90°/180°**（容差 tol 度）时，把角度吸附到那个整角，
 * 并把端点重新算成「从固定端沿该角度射向宿主中线的交点」——
 * 角度是正的直角/平行，端点又仍然落在宿主中线上，接头不会断。
 *
 * @param {Array} walls 全部墙（用来查宿主）
 * @param {string} hostId 宿主墙 id
 * @param {{x:number,y:number}} anchor 固定端（墙的另一头）
 * @param {number} dir 当前方向角（度，从 anchor 指向待求端点）
 * @param {number} tol 容差（度）
 * @returns {null|{ang,x,y,len,d1,d2,along,t,hostAngle,mid}}
 */
export function straightenOntoWall(walls, hostId, anchor, dir, tol = 12) {
  const host = (walls || []).find((w) => w && w.id === hostId);
  if (!host || !anchor || !Number.isFinite(Number(dir))) return null;
  const hostDeg = Number(host.angle) || 0;
  const hostA = (hostDeg * Math.PI) / 180;
  const u = { x: Math.cos(hostA), y: Math.sin(hostA) };
  const bx = Number(host.x) || 0;
  const by = Number(host.y) || 0;
  const hostLen = Math.max(0, Number(host.length) || 0);
  if (hostLen <= 0) return null;
  /* 相对宿主的角度，归一到 [-180, 180) */
  const rel = ((((Number(dir) - hostDeg) % 360) + 540) % 360) - 180;
  const near = Math.round(rel / 90) * 90;
  if (Math.abs(rel - near) > tol) return null;
  const ang = (((hostDeg + near) % 360) + 360) % 360;
  const ar = (ang * Math.PI) / 180;
  const v = { x: Math.cos(ar), y: Math.sin(ar) };
  /* anchor + s·v 与宿主中线求交（den = cross(v, u)） */
  const den = v.x * u.y - v.y * u.x;
  if (Math.abs(den) < 1e-6) {
    /* 方向与宿主平行 = 共线续接：没有交点，只校准角度（端点保持吸附点）。
     * 但要求固定端本来就在宿主中线上，否则永远接不上。 */
    const off = Math.abs((anchor.x - bx) * u.y - (anchor.y - by) * u.x);
    if (off > 5) return null;
    return { ang: Math.round(ang * 100) / 100, x: null, y: null, len: 0, keep: true };
  }
  const s = ((bx - anchor.x) * u.y - (by - anchor.y) * u.x) / den;
  if (!(s >= 50)) return null;
  const x = anchor.x + s * v.x;
  const y = anchor.y + s * v.y;
  const along = (x - bx) * u.x + (y - by) * u.y;
  /* 交点必须落在宿主墙身上（拉到墙的延长线上就是悬空了） */
  if (along < -5 || along > hostLen + 5) return null;
  return {
    ang: Math.round(ang * 100) / 100,
    x: Math.round(x), y: Math.round(y), len: Math.round(s),
    along: Math.round(along), d1: Math.round(along), d2: Math.round(hostLen - along),
    t: Math.max(0, Number(host.thickness) || 120),
    hostAngle: hostDeg,
    mid: along > 40 && hostLen - along > 40,
  };
}
