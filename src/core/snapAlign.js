/* =============================================================
 * 吸附与自动对齐（门窗洞口 / 功能位拖拽共用；纯数据、无 DOM / three）
 *
 * 对齐候选 = 墙端 + 柜体边与中线 + 同墙其他洞口 / 功能位边与中线。
 * 命中阈值内取最近的一条（边优先于中心）；未命中则按 10mm 取整。
 * ============================================================= */
import { bodyOf } from './cabinet.js';

const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** 一维吸附：moving 区间 [start, start+len] 与候选点对齐（左/右/中） */
export function snapAxis(rawStart, len, cands, opts = {}) {
  const th = opts.threshold != null ? Number(opts.threshold) : 18;
  const grid = opts.grid !== false ? 10 : 1;
  const raw = num(rawStart, 0);
  let best = null;
  (cands || []).forEach((c) => {
    const v = typeof c === 'object' ? Number(c.v) : Number(c);
    if (!Number.isFinite(v)) return;
    const meta = typeof c === 'object' ? c : { v };
    const tryHit = (target, delta) => {
      const d = Math.abs(target - raw);
      if (d > th + 1e-6) return;
      /* 边对齐优先于中心，距离近者优先 */
      const score = d + (meta.center ? 1.5 : 0);
      if (!best || score < best.score) best = { value: v - delta, snap: { kind: meta.kind || 'edge', value: v, delta: target - raw }, score };
    };
    tryHit(v, 0);              // 左 / 下边对齐
    tryHit(v - len, len);      // 右 / 上边对齐
    if (meta.center) tryHit(v - len / 2, len / 2);
  });
  if (best) {
    return { value: Math.round(best.value), snapped: true, snap: best.snap };
  }
  return { value: Math.round(raw / grid) * grid, snapped: false, snap: null };
}

function cabinetHits(cb) {
  const b = bodyOf(cb);
  return { x: cb.x, w: cb.w, y: cb.y, h: cb.h, top: cb.y, bot: cb.y + cb.h, bodyTop: cb.y + b.top, bodyBot: cb.y + b.top + b.oh };
}

/** 洞口水平拖动吸附：墙端 / 柜体边与中心 / 其他洞口边与中心 */
export function snapOpeningX(wall, op, rawX, cabinets = [], opts = {}) {
  const L = Math.max(300, Math.round(num(wall && wall.length, 4200)));
  const w = num(op && op.w, 900);
  const side = Number(op && op.side) < 0 ? -1 : 1;
  const cands = [
    { v: 0, kind: 'wallStart' }, { v: L, kind: 'wallEnd' },
    { v: L / 2, kind: 'wallCenter', center: true },
  ];
  (cabinets || []).forEach((cb) => {
    if (!cb || cb.hidden) return;
    if (cb.wallId && wall && wall.id && cb.wallId !== wall.id) return;
    if ((cb.side || 1) !== side) return;
    cands.push({ v: cb.x, kind: 'cabEdge' }, { v: cb.x + cb.w, kind: 'cabEdge' }, { v: cb.x + cb.w / 2, kind: 'cabCenter', center: true });
  });
  ((wall && wall.openings) || []).forEach((o) => {
    if (!o || (op && o.id === op.id)) return;
    if ((o.side || 1) !== side) return;
    cands.push({ v: o.x, kind: 'openingEdge' }, { v: o.x + o.w, kind: 'openingEdge' }, { v: o.x + o.w / 2, kind: 'openingCenter', center: true });
  });
  const r = snapAxis(rawX, w, cands, opts);
  return { value: clamp(r.value, 0, Math.max(0, L - w)), snapped: r.snapped, snap: r.snap };
}

/** 窗台高吸附（窗洞竖向拖动）：0 / 可用上限 / 柜体上下沿 / 其他洞口上下沿 */
export function snapOpeningSill(wall, op, rawSill, cabinets = [], opts = {}) {
  const H = Math.max(1000, Math.round(num(wall && wall.height, 2800)));
  const h = num(op && op.h, 1200);
  const maxSill = Math.max(0, H - h);
  const side = Number(op && op.side) < 0 ? -1 : 1;
  const cands = [
    { v: 0, kind: 'floor' }, { v: H, kind: 'ceiling' }, { v: H / 2, kind: 'wallMiddle', center: true },
  ];
  (cabinets || []).forEach((cb) => {
    if (!cb || cb.hidden) return;
    if (cb.wallId && wall && wall.id && cb.wallId !== wall.id) return;
    if ((cb.side || 1) !== side) return;
    const hb = cabinetHits(cb);
    /* 以离地高为基准：柜顶 / 柜底 / 台面高度作为对齐候选 */
    [H - hb.top, H - hb.bot, H - hb.bodyTop, H - hb.bodyBot].forEach((ht) => {
      if (ht < 0 || ht > H) return;
      cands.push({ v: ht, kind: 'cabLevel' });
      cands.push({ v: ht - h, kind: 'cabLevel' });
    });
  });
  ((wall && wall.openings) || []).forEach((o) => {
    if (!o || (op && o.id === op.id)) return;
    if ((o.side || 1) !== side) return;
    cands.push({ v: num(o.sill, 0), kind: 'openingEdge' });
    cands.push({ v: num(o.sill, 0) + num(o.h, 0), kind: 'openingEdge' });
    cands.push({ v: num(o.sill, 0) - h, kind: 'openingEdge' });
    cands.push({ v: num(o.sill, 0) + num(o.h, 0) - h, kind: 'openingEdge' });
  });
  const r = snapAxis(rawSill, 0, cands, opts);
  return { value: clamp(r.value, 0, maxSill), snapped: r.snapped, snap: r.snap };
}

function baseCands(wall, moving, cabinets, extra = {}) {
  const L = Math.max(300, Math.round(num(wall && wall.length, 4200)));
  const side = Number(moving && moving.side) < 0 ? -1 : 1;
  const cands = [
    { v: 0, kind: 'wallStart' }, { v: L, kind: 'wallEnd' },
    { v: L / 2, kind: 'wallCenter', center: true },
  ];
  (cabinets || []).forEach((cb) => {
    if (!cb || cb.hidden) return;
    if (cb.wallId && wall && wall.id && cb.wallId !== wall.id) return;
    if ((cb.side || 1) !== side) return;
    const hb = cabinetHits(cb);
    if (extra.axis === 'y') {
      cands.push({ v: hb.top, kind: 'cabEdge' }, { v: hb.bot, kind: 'cabEdge' },
        { v: hb.bodyTop, kind: 'cabEdge' }, { v: hb.bodyBot, kind: 'cabEdge' },
        { v: (hb.top + hb.bot) / 2, kind: 'cabCenter', center: true });
    } else {
      cands.push({ v: hb.x, kind: 'cabEdge' }, { v: hb.x + hb.w, kind: 'cabEdge' }, { v: hb.x + hb.w / 2, kind: 'cabCenter', center: true });
    }
  });
  ((wall && wall.openings) || []).forEach((o) => {
    if (!o || !o.w) return;
    if ((o.side || 1) !== side) return;
    if (extra.axis === 'y') {
      const top = Math.max(0, (num(wall && wall.height, 2800) - num(o.sill, 0) - num(o.h, 0)));
      const bot = Math.max(0, (num(wall && wall.height, 2800) - num(o.sill, 0)));
      cands.push({ v: top, kind: 'openingEdge' }, { v: bot, kind: 'openingEdge' },
        { v: (top + bot) / 2, kind: 'openingCenter', center: true });
    } else {
      cands.push({ v: o.x, kind: 'openingEdge' }, { v: o.x + o.w, kind: 'openingEdge' },
        { v: o.x + o.w / 2, kind: 'openingCenter', center: true });
    }
  });
  ((wall && wall.fixtures) || []).forEach((f) => {
    if (!f || (moving && f.id === moving.id)) return;
    if ((f.side || 1) !== side) return;
    if (extra.axis === 'y') {
      cands.push({ v: f.y, kind: 'fixtureEdge' }, { v: f.y + f.h, kind: 'fixtureEdge' },
        { v: f.y + f.h / 2, kind: 'fixtureCenter', center: true });
    } else {
      cands.push({ v: f.x, kind: 'fixtureEdge' }, { v: f.x + f.w, kind: 'fixtureEdge' },
        { v: f.x + f.w / 2, kind: 'fixtureCenter', center: true });
    }
  });
  return cands;
}

/** 功能位水平吸附 */
export function snapFixtureX(wall, fx, rawX, cabinets = [], opts = {}) {
  const L = Math.max(300, Math.round(num(wall && wall.length, 4200)));
  const w = num(fx && fx.w, 600);
  const cands = baseCands(wall, fx, cabinets, { axis: 'x' });
  const r = snapAxis(rawX, w, cands, opts);
  return { value: clamp(r.value, 0, Math.max(0, L - w)), snapped: r.snapped, snap: r.snap };
}

/** 功能位竖向吸附（仅非台面类功能位；台面器具 y 由台面派生） */
export function snapFixtureY(wall, fx, rawY, cabinets = [], opts = {}) {
  const H = Math.max(1000, Math.round(num(wall && wall.height, 2800)));
  const h = num(fx && fx.h, 600);
  const cands = baseCands(wall, fx, cabinets, { axis: 'y' });
  const r = snapAxis(rawY, h, cands, opts);
  return { value: clamp(r.value, 0, Math.max(0, H - h)), snapped: r.snapped, snap: r.snap };
}

/** P1：水电点位水平吸附（墙端 / 墙中线 / 柜体边与中心 / 功能位边与中心 / 其他点位） */
export function snapPointX(wall, pt, rawX, cabinets = [], opts = {}) {
  const L = Math.max(300, Math.round(num(wall && wall.length, 4200)));
  const side = Number(pt && pt.side) < 0 ? -1 : 1;
  const cands = baseCands(wall, { id: pt && pt.id, side }, cabinets, { axis: 'x' });
  ((wall && wall.points) || []).forEach((p) => {
    if (!p || (pt && p.id === pt.id)) return;
    if ((Number(p.side) < 0 ? -1 : 1) !== side) return;
    cands.push({ v: num(p.x, 0), kind: 'point' });
  });
  const r = snapAxis(rawX, 0, cands, opts);
  return { value: clamp(r.value, 0, L), snapped: r.snapped, snap: r.snap };
}
