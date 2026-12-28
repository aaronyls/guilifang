/* =============================================================
 * 门窗洞口（M18）—— 纯数据 / 几何辅助（无 DOM、无 three 依赖）
 *
 * 数据模型：wall.openings = [{ id, kind:'door'|'window', x, w, sill, h, hinge, swing, name? }]
 *   x     = 洞口左边缘距墙段起点（沿墙方向 0..length，mm）
 *   w     = 洞口宽（mm）
 *   sill  = 洞口下沿离地高（mm）；门洞恒为 0，窗洞默认 900
 *   h     = 洞口高（mm）；sill + h ≤ wall.height
 *   hinge = 'left' | 'right'（平面图门扇开启弧的合页侧）
 *   swing = 1 | -1（开启侧：+1 = 墙法线正侧 / 柜体正面侧，-1 = 背面侧）
 *
 * 约定：
 *   - 洞口是「贯穿墙厚」的洞；墙身 2D / 3D / 导出全部读同一份 openings。
 *   - 洞口可以在立面上互相重叠：3D 分块按「x 区间 + 竖向并集」求补集，
 *     重叠区域只挖一次，不会穿帮。
 *   - 平面图坐标：沿墙 u 从墙起点算，法线 +v 与 planGeom.planLocalToWorld 同向。
 * ============================================================= */

export const OPENING_KINDS = ['door', 'window'];
export const OPENING_DEFAULT = {
  door: { w: 900, h: 2100, sill: 0 },
  window: { w: 1200, h: 1500, sill: 900 },
};
export const OPENING_MIN_W = 300;
export const OPENING_MAX_W = 4000;
export const OPENING_MIN_H = 300;

const round10 = (v) => Math.round(v / 10) * 10;
const numOr = (v, d) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** 墙段几何边界（mm） */
function wallBox(wall) {
  const L = Math.max(300, Math.round(Number(wall && wall.length) || 4200));
  const H = Math.max(1000, Math.round(Number(wall && wall.height) || 2800));
  const T = clamp(Math.round(Number(wall && wall.thickness) || 120), 60, 400);
  return { L, H, T };
}

export function openingKind(k) {
  return k === 'window' ? 'window' : 'door';
}

/** 同一面墙里下一个可用的洞口 id（导入/新建都走它，避免撞号） */
export function nextOpeningId(wall) {
  let max = 0;
  ((wall && wall.openings) || []).forEach((o) => {
    const m = /^op(\d+)$/.exec(String((o && o.id) || ''));
    if (m) max = Math.max(max, Number(m[1]));
  });
  return 'op' + (max + 1);
}

/** 把单个洞口夹进墙面范围（不合法/越界一律修正，返回新对象） */
export function clampOpening(wall, op) {
  const { L, H } = wallBox(wall);
  const o = op && typeof op === 'object' ? op : {};
  const kind = openingKind(o.kind);
  const def = OPENING_DEFAULT[kind];
  let w = round10(numOr(o.w, def.w));
  w = clamp(w, Math.min(OPENING_MIN_W, L), Math.min(OPENING_MAX_W, L));
  let sill = kind === 'door' ? 0 : clamp(round10(numOr(o.sill, def.sill)), 0, Math.max(0, H - OPENING_MIN_H));
  let h = round10(numOr(o.h, def.h));
  h = clamp(h, Math.min(OPENING_MIN_H, Math.max(OPENING_MIN_H, H - sill)), Math.max(OPENING_MIN_H, H - sill));
  /* 极端：窗台太高导致放不下最小高度 → 把窗台压回去 */
  if (sill + h > H) sill = Math.max(0, H - h);
  const x = round10(clamp(numOr(o.x, 0), 0, Math.max(0, L - w)));
  const out = {
    id: typeof o.id === 'string' && o.id ? o.id : 'op1',
    name: typeof o.name === 'string' && o.name ? o.name.slice(0, 24) : '',
    kind,
    x,
    w,
    sill,
    h,
    hinge: o.hinge === 'right' ? 'right' : 'left',
    swing: Number(o.swing) < 0 ? -1 : 1,
  };
  return out;
}

/** 规范化整面墙的洞口列表（补 id / 去重 / 逐个夹取）；保证 wall.openings 是数组 */
export function normalizeOpenings(list, wall) {
  const arr = Array.isArray(list) ? list : [];
  const seen = new Set();
  const out = [];
  arr.forEach((raw) => {
    if (!raw || typeof raw !== 'object') return;
    let o = clampOpening(wall, raw);
    let id = o.id;
    if (!id || seen.has(id)) {
      const w2 = { ...wall, openings: out };
      id = nextOpeningId(w2);
    }
    seen.add(id);
    o = { ...o, id };
    out.push(o);
  });
  return out;
}

/** 原地夹取一面墙的全部洞口（墙长/墙高改小后调用，不 commit，由调用方负责） */
export function clampWallOpenings(wall) {
  if (!wall || typeof wall !== 'object') return wall;
  const had = Array.isArray(wall.openings);
  if (!had) { wall.openings = []; return wall; }
  wall.openings = wall.openings.map((o) => clampOpening(wall, o));
  return wall;
}

/** 在墙上找一个能放下 w 宽洞口的 x（避开已有洞口；优先靠近 preferred） */
export function findFreeOpeningX(wall, w, preferred = null) {
  const { L } = wallBox(wall);
  const ww = Math.min(w, L);
  const maxX = Math.max(0, L - ww);
  const ops = ((wall && wall.openings) || []).slice().sort((a, b) => a.x - b.x);
  const gaps = [];
  let cur = 0;
  ops.forEach((op) => {
    if (op.x - cur >= ww) gaps.push([cur, op.x - ww]);
    cur = Math.max(cur, op.x + op.w);
  });
  if (maxX - cur >= ww) gaps.push([cur, maxX]);
  if (!gaps.length) return null;
  const p = Number(preferred);
  if (Number.isFinite(p)) {
    let best = null;
    gaps.forEach(([a, b]) => {
      const c = round10(clamp(p, a, b));
      const d = Math.abs(c - p);
      if (!best || d < best.d) best = { x: c, d };
    });
    return clamp(best.x, 0, maxX);
  }
  return round10(gaps[0][0]);
}

/** 新洞口默认对象（未夹取；store 用 clampOpening 后再入库） */
export function makeOpening(wall, kind, opts = {}) {
  const k = openingKind(kind);
  const def = OPENING_DEFAULT[k];
  const { L, H } = wallBox(wall);
  const w = clamp(round10(numOr(opts.w, def.w)), Math.min(OPENING_MIN_W, L), Math.min(OPENING_MAX_W, L));
  const preferred = opts.x != null ? opts.x : Math.round((L - w) / 2);
  const x = opts.x != null ? opts.x : (findFreeOpeningX(wall, w, preferred) != null ? findFreeOpeningX(wall, w, preferred) : 0);
  const raw = {
    id: opts.id || nextOpeningId(wall),
    name: opts.name,
    kind: k,
    x,
    w,
    sill: k === 'door' ? 0 : Math.max(0, Math.min(numOr(opts.sill, def.sill), Math.max(0, H - OPENING_MIN_H))),
    h: numOr(opts.h, def.h),
    hinge: opts.hinge,
    swing: opts.swing,
  };
  return clampOpening(wall, raw);
}

/** 洞口在「墙立面局部坐标」里的矩形（x 从墙起点，y 从地面向上） */
export function openingRect(op) {
  return { x0: op.x, x1: op.x + op.w, y0: op.sill, y1: op.sill + op.h };
}

/** Sutherland–Hodgman：把平面四边形按 s ≤ c（keepLess）或 s ≥ c 裁剪。
 *  quad 点 = [s, d]（mm）；返回裁剪后的凸多边形点列（可能 3~5 点）。 */
export function clipQuadByS(poly, c, keepLess = true) {
  const src = Array.isArray(poly) ? poly : [];
  if (src.length < 3) return [];
  const out = [];
  const inside = (p) => (keepLess ? p[0] <= c + 1e-6 : p[0] >= c - 1e-6);
  for (let i = 0; i < src.length; i++) {
    const a = src[i];
    const b = src[(i + 1) % src.length];
    const ia = inside(a);
    const ib = inside(b);
    if (ia) out.push([a[0], a[1]]);
    if (ia !== ib) {
      const ds = b[0] - a[0];
      if (Math.abs(ds) > 1e-9) {
        const t = (c - a[0]) / ds;
        out.push([c, a[1] + (b[1] - a[1]) * t]);
      }
    }
  }
  /* 去掉连续重复点与首尾重复 */
  const res = [];
  out.forEach((p) => {
    const l = res[res.length - 1];
    if (!l || Math.hypot(p[0] - l[0], p[1] - l[1]) > 0.5) res.push(p);
  });
  if (res.length > 2) {
    const f = res[0];
    const l = res[res.length - 1];
    if (Math.hypot(f[0] - l[0], f[1] - l[1]) <= 0.5) res.pop();
  }
  return res.length >= 3 ? res : [];
}

/**
 * 墙体开洞后的实体分块（mm 口径；Canvas3D 直接拿它挤出）。
 * 入参 quad = wallJoinSolids 给出的平面四边形（[s,d] 点列，s 以墙中点为 0，可带斜接端头）。
 * 返回 [{ quad: [[s,d]...], y0, y1 }]：
 *   - 没洞口 → 原样一整块（保持 M11/M12 的斜接几何零变化）；
 *   - 有洞口 → 按「x 区间 × 竖向实心带」拆分；靠墙端的整高区间用裁剪后的 quad，
 *     保留斜接端头；洞口所在区间用整厚矩形分段（门楣 / 窗台 / 窗楣）。
 */
export function openingPieces(wall, quad) {
  const { L, H, T } = wallBox(wall);
  const q = (Array.isArray(quad) && quad.length >= 3)
    ? quad.map((p) => [numOr(p[0], 0), numOr(p[1], 0)])
    : [[-L / 2, 0], [L / 2, 0], [L / 2, T], [-L / 2, T]];
  const ops = ((wall && wall.openings) || [])
    .map((o) => clampOpening(wall, o))
    .filter((o) => o.w > 0 && o.h > 0);
  if (!ops.length) return [{ quad: q, y0: 0, y1: H }];

  const bset = new Set([0, L]);
  ops.forEach((o) => {
    bset.add(clamp(o.x, 0, L));
    bset.add(clamp(o.x + o.w, 0, L));
  });
  const bs = [...bset].sort((a, b) => a - b);
  const rectQuad = (sA, sB) => [[sA, 0], [sB, 0], [sB, T], [sA, T]];
  const pieces = [];
  for (let i = 0; i < bs.length - 1; i++) {
    const a = bs[i];
    const b = bs[i + 1];
    if (b - a < 0.5) continue;
    const mid = (a + b) / 2;
    /* 该区间被哪些洞口贯穿 → 竖向开洞并集 */
    const holes = ops
      .filter((o) => mid > o.x && mid < o.x + o.w)
      .map((o) => ({ y0: clamp(o.sill, 0, H), y1: clamp(o.sill + o.h, 0, H) }))
      .filter((h) => h.y1 > h.y0 + 0.5)
      .sort((p, q2) => p.y0 - q2.y0);
    const merged = [];
    holes.forEach((h) => {
      const last = merged[merged.length - 1];
      if (last && h.y0 <= last.y1 + 0.5) last.y1 = Math.max(last.y1, h.y1);
      else merged.push({ ...h });
    });
    /* 补集 = 实心带 */
    const bands = [];
    let cur = 0;
    merged.forEach((h) => {
      if (h.y0 - cur > 0.5) bands.push([cur, h.y0]);
      cur = Math.max(cur, h.y1);
    });
    if (H - cur > 0.5) bands.push([cur, H]);
    if (!bands.length) continue;

    const sA = a - L / 2;
    const sB = b - L / 2;
    const full = bands.length === 1 && bands[0][0] <= 0.5 && bands[0][1] >= H - 0.5;
    bands.forEach(([y0, y1]) => {
      if (!full) {
        pieces.push({ quad: rectQuad(sA, sB), y0, y1 });
        return;
      }
      /* 整高区间：靠墙端的两块用裁剪 quad → 斜接端头照旧闭合 */
      if (a <= 0.5) {
        const cq = clipQuadByS(q, sB, true);
        pieces.push({ quad: cq.length >= 3 ? cq : rectQuad(sA, sB), y0, y1 });
      } else if (b >= L - 0.5) {
        const cq = clipQuadByS(q, sA, false);
        pieces.push({ quad: cq.length >= 3 ? cq : rectQuad(sA, sB), y0, y1 });
      } else {
        pieces.push({ quad: rectQuad(sA, sB), y0, y1 });
      }
    });
  }
  return pieces;
}

/** 洞口中文名（纯展示）：门洞 1 / 窗洞 1；有自定义名优先 */
export function openingName(op, idx = 0) {
  if (op && op.name) return op.name;
  return `${op && op.kind === 'window' ? '窗洞' : '门洞'} ${idx + 1}`;
}

/** 洞口尺寸摘要：「900 × 2100」 */
export function openingSizeText(op) {
  return `${Math.round(Number(op.w) || 0)} × ${Math.round(Number(op.h) || 0)}`;
}
