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
