/* =============================================================
 * P1 / M25：水电点位（wall.points[]）规范化与纯函数
 *
 * 数据：wall.points = [{ id, type, x, h, side }]
 *   x    沿墙距离（墙左端起，mm）
 *   h    离地高（mm，点位中心）
 *   side +1 正面 / -1 背面
 * 挂墙（与 wall.openings / wall.fixtures 同构），SCHEMA 3 保持加法字段、幂等。
 * ============================================================= */
import { POINT_TYPES } from '../data/points.js';

const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const ri = (v, d = 0) => Math.round(num(v, d));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const sign = (s) => (Number(s) < 0 ? -1 : 1);

export function nextPointId(wall) {
  let max = 0;
  ((wall && wall.points) || []).forEach((p) => {
    const m = /^pt(\d+)$/.exec(String((p && p.id) || ''));
    if (m) max = Math.max(max, Number(m[1]));
  });
  return 'pt' + (max + 1);
}

export function pointType(type) {
  return POINT_TYPES[type] || POINT_TYPES.socket10;
}

export function pointName(pt) {
  return pointType(pt && pt.type).name;
}

/** 单个点位夹进墙范围（返回新对象） */
export function clampPoint(wall, raw) {
  const L = Math.max(300, ri(wall && wall.length, 4200));
  const H = Math.max(1000, ri(wall && wall.height, 2800));
  const f = raw && typeof raw === 'object' ? raw : {};
  const type = POINT_TYPES[f.type] ? f.type : 'socket10';
  return {
    id: typeof f.id === 'string' && f.id ? f.id : 'pt1',
    type,
    x: clamp(ri(f.x, Math.round(L / 2)), 0, L),
    h: clamp(ri(f.h, pointType(type).h), 0, H),
    side: sign(f.side),
  };
}

/** 整面墙规范化：补 id / 去重 / 逐个夹取；保证 wall.points 是数组 */
export function normalizePoints(list, wall) {
  const arr = Array.isArray(list) ? list : [];
  const seen = new Set();
  const out = [];
  arr.forEach((raw) => {
    if (!raw || typeof raw !== 'object') return;
    let f = clampPoint(wall, raw);
    if (!f.id || seen.has(f.id)) f = { ...f, id: nextPointId({ ...wall, points: out }) };
    seen.add(f.id);
    out.push(f);
  });
  return out;
}

/** 新点位默认对象（已夹取）；anchor 可给 { x, h, side } 覆盖落位 */
export function makePoint(wall, type, anchor = {}) {
  const t = POINT_TYPES[type] ? type : 'socket10';
  const def = POINT_TYPES[t];
  const L = Math.max(300, ri(wall && wall.length, 4200));
  return clampPoint(wall, {
    id: anchor.id || nextPointId(wall),
    type: t,
    x: anchor.x != null ? anchor.x : Math.round(L / 2),
    h: anchor.h != null ? anchor.h : def.h,
    side: anchor.side == null ? 1 : anchor.side,
  });
}

/** 立面坐标（点位中心）：x 沿墙、y 从墙顶向下 */
export function pointElev(pt, wallHeight) {
  const H = Math.max(1000, ri(wallHeight, 2800));
  return { x: ri(pt && pt.x, 0), y: H - ri(pt && pt.h, 0) };
}
