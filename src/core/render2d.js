import { S, PAD } from './constants.js';
import { buildDefs, matFill, matStroke, shade, SELECT_COLOR, SELECT_SOFT, ACCENT_COLOR, HOVER_COLOR } from '../utils/color.js';
import { cabinetDividerSegments, bodyOf, plinthOf, shelfTypeOf, railsOf, cellIndexAt, panelAt, panelAsCell } from './cabinet.js';
import { handleList, doorLeaves, DOOR_GAP_MM } from './handles.js';
import { MATERIALS, STYLES, DOOR_STYLE_IDS } from '../data/index.js';
import { DECOR_BY_ID } from '../data/decor.js';
/* M2.1：异形轮廓改为「平面 footprint」，立面不再按轮廓裁切；这里只用几何采样画平面图/顶视图 */
import { findClosedLoops, wallTJoints } from './geometry.js';
/* M9：平面几何唯一实现（2D 渲染 / 投影面积 / 方案包平面图共用） */
import {
  floorplanSegments, planLocalToWorld, cabPlanWorld, planOutlineWorld, planRectWorld, planFootprint,
} from './planGeom.js';
/* M19：台面带 / 开孔 / 功能位符号（与 3D、方案包同源派生） */
import { normalizeCounter, counterRuns, fixtureCutouts, fixtureDrops } from './fixtures.js';
import { fixtureSpec, fixtureName } from '../data/fixtures.js';
/* P1 / M25：水电点位图例（平面图符号） */
import { POINT_TYPES } from '../data/points.js';

const r2 = (v) => Math.round(v * 100) / 100;

/* ---------- 命中区域 ---------- */

/* 块手柄坐标 */
export function blockHandles(b) {
  const bx = PAD + b.x * S, by = PAD + b.y * S, W = b.w * S, H = b.h * S;
  return [
    ['nw', bx, by], ['n', bx + W / 2, by], ['ne', bx + W, by],
    ['w', bx, by + H / 2], ['e', bx + W, by + H / 2],
    ['sw', bx, by + H], ['s', bx + W / 2, by + H], ['se', bx + W, by + H],
  ];
}

/* 块「生成柜子」按钮区域 */
export function genBtnRect(b) {
  const bx = PAD + b.x * S, by = PAD + b.y * S, W = b.w * S;
  return { x: bx + W / 2 - 52, y: by - 30, w: 104, h: 24 };
}

/* 柜子移动把手区域（位于柜体顶部上方 bbox 之外） */
export function cabMoveHandle(cb) {
  const bx = PAD + cb.x * S, by = PAD + cb.y * S, W = cb.w * S;
  return { x: bx + W / 2 - 18, y: by - 17, w: 36, h: 17 };
}

/* 柜体安装轮廓 → 画布坐标 */
export function cabOrigin(cb) {
  return { bx: PAD + cb.x * S, by: PAD + cb.y * S, W: cb.w * S, H: cb.h * S };
}

/* 柜身（去掉顶底留空）→ 画布坐标；单元格坐标以此为原点 */
export function bodyOrigin(cb) {
  const body = bodyOf(cb);
  const { bx, by, W } = cabOrigin(cb);
  return { x: bx, y: by + body.top * S, w: W, h: body.oh * S, top: body.top, bottom: body.bottom, oh: body.oh };
}

/* 单元格四条边的中点手柄 */
export function cellEdgeHandles(cb, cell) {
  const bo = bodyOrigin(cb);
  const x = bo.x + cell.x * S, y = bo.y + cell.y * S, w = cell.w * S, h = cell.h * S;
  return [
    ['n', x + w / 2, y],
    ['s', x + w / 2, y + h],
    ['w', x, y + h / 2],
    ['e', x + w, y + h / 2],
  ];
}

/* 分格线是否被用户在图层里隐藏 */
function divHidden(cb, dir, pos) {
  const list = (cb.specs && cb.specs.hideDividers) || [];
  return list.includes(dir + ':' + Math.round(pos));
}

/* 命中层板 / 中竖板（按线段，支持局部层板；已隐藏的不参与命中） */
export function hitDivider(cb, mx, my, tol = 4.5) {
  const bo = bodyOrigin(cb);
  const seg = cabinetDividerSegments(cb);
  const TH = tol;
  for (const s of seg.h) {
    if (divHidden(cb, 'h', s.pos)) continue;
    const py = bo.y + s.pos * S;
    if (Math.abs(my - py) <= TH && mx >= bo.x + s.a * S - 3 && mx <= bo.x + s.b * S + 3) {
      return { type: 'divider', id: cb.id, dir: 'h', pos: s.pos };
    }
  }
  for (const s of seg.v) {
    if (divHidden(cb, 'v', s.pos)) continue;
    const px = bo.x + s.pos * S;
    if (Math.abs(mx - px) <= TH && my >= bo.y + s.a * S - 3 && my <= bo.y + s.b * S + 3) {
      return { type: 'divider', id: cb.id, dir: 'v', pos: s.pos };
    }
  }
  return null;
}

/* 命中单元格边缘手柄 */
export function hitCellHandle(cb, cell, mx, my) {
  const R = 7;
  for (const [edge, hx, hy] of cellEdgeHandles(cb, cell)) {
    if (Math.abs(mx - hx) <= R && Math.abs(my - hy) <= R) return edge;
  }
  return null;
}

/* ---------- 柜内陈设 ---------- */

/* 装饰品 → 画布矩形（px） */
export function decorRect(cb, d) {
  const bo = bodyOrigin(cb);
  return { x: bo.x + d.x * S, y: bo.y + d.y * S, w: d.w * S, h: d.h * S };
}

/* 陈设是否在 2D 立面里绘制。
 * v2.1 起陈设可以挂在门板正面、柜顶、柜侧、地面与墙面，这些位置现实里都看得见，
 * 所以一律绘制；「柜内」也只在开放格里成立（有门板覆盖的位置会被判定成 face）。
 */
export function decorVisibleIn2D() {
  return true;
}

/* 命中装饰品（从上往下找，后放的在上层） */
export function hitDecor(cb, mx, my) {
  if (!cb || !Array.isArray(cb.decos)) return null;
  for (let k = cb.decos.length - 1; k >= 0; k--) {
    const d = cb.decos[k];
    if (!decorVisibleIn2D(cb, d)) continue;
    const r = decorRect(cb, d);
    /* 容差 6px：插座这类 86mm 的小件在画布上只有 3–4px 宽，
     * 3px 容差基本点不中，用户会觉得「拖不动」 */
    const T = 6;
    if (mx >= r.x - T && mx <= r.x + r.w + T && my >= r.y - T && my <= r.y + r.h + T) {
      return d;
    }
  }
  return null;
}

/**
 * 全局命中装饰品 —— 不限定在某个柜体的轮廓内。
 *
 * 修复（v2.3）：以前 hitDecor 只在「点击点落在柜体安装轮廓内」时才会被调用，
 * 于是挂在墙面、地面、柜顶、柜侧的物品（正好在柜体 bbox 之外或跨越边界）
 * 永远点不中 —— 用户反馈「2D 模式下有些物品无法被选中」就是这个。
 * 现在改成遍历全部柜体、全部物品，按「后画的在上面」的顺序找。
 *
 * @returns {{cb:object,d:object}|null}
 */
export function hitDecorAnywhere(wall, mx, my) {
  if (!wall) return null;
  const list = wall.cabinets || [];
  for (let k = list.length - 1; k >= 0; k--) {
    const cb = list[k];
    if (cb.hidden) continue;
    const d = hitDecor(cb, mx, my);
    if (d) return { cb, d };
  }
  return null;
}

/**
 * 按「实际绘制层级」做一次全局拾取（2D 模式专用）。
 *
 * 绘制顺序（后画的压在上面）：
 *   预留块 → 柜体 → 单元格 → 拉条 → 分格线 → 跨格门板 → 陈设
 * 所以拾取要反着来：先找陈设，再找跨格门板，再找分格线，再找单元格，
 * 最后才是柜体与预留块。
 *
 * 另外要考虑遮挡：靠后的柜体会盖住靠前柜体的陈设 —— 这时应该命中柜体，
 * 而不是「穿墙」选中被挡住的东西。
 *
 * @returns {{type:string,id?:string,decorId?:string,boardIndex?:number,pid?:string,dir?:string,pos?:number}|null}
 */
export function pickAt2D(wall, mx, my) {
  if (!wall) return null;
  const cabs = wall.cabinets || [];

  /* ---- 1. 陈设（最上层） ---- */
  for (let k = cabs.length - 1; k >= 0; k--) {
    const cb = cabs[k];
    if (cb.hidden) continue;
    /* 被更靠后的柜体挡住就不算命中（那一层柜体才是用户看到的） */
    let covered = false;
    for (let j = k + 1; j < cabs.length; j++) {
      const c2 = cabs[j];
      if (c2.hidden) continue;
      const bo2 = bodyOrigin(c2);
      if (mx >= bo2.x && mx <= bo2.x + bo2.w && my >= bo2.y && my <= bo2.y + bo2.h) { covered = true; break; }
    }
    if (covered) continue;
    const d = hitDecor(cb, mx, my);
    if (d) {
      /* 摆件与层板线重叠时，层板优先（用户想拖层板）——
       * 但只有当点击点确实压在层板线上、且该柜体是当前选中的柜体时才让层板赢，
       * 否则摆在层板上的花瓶就永远选不中。 */
      const dv = hitDivider(cb, mx, my, 2.5);
      if (dv) return dv;
      return { type: 'decor', id: cb.id, decorId: d.did };
    }
  }

  /* ---- 2. 柜体层：跨格门板 → 分格线 → 单元格 ---- */
  for (let k = cabs.length - 1; k >= 0; k--) {
    const cb = cabs[k];
    if (cb.hidden) continue;
    const bo = bodyOrigin(cb);
    if (mx < bo.x || mx > bo.x + bo.w || my < bo.y || my > bo.y + bo.h) continue;

    const pn = panelAt(cb, (mx - bo.x) / S, (my - bo.y) / S);
    if (pn) return { type: 'panel', id: cb.id, pid: pn.pid };

    const dv = hitDivider(cb, mx, my);
    if (dv) return dv;

    const ci = cellIndexAt(cb, (mx - bo.x) / S, (my - bo.y) / S);
    if (ci >= 0) return { type: 'board', id: cb.id, boardIndex: ci };
  }

  /* ---- 3. 柜体轮廓 ---- */
  for (let k = cabs.length - 1; k >= 0; k--) {
    const cb = cabs[k];
    if (cb.hidden) continue;
    const { bx, by, W, H } = cabOrigin(cb);
    if (mx < bx || mx > bx + W || my < by || my > by + H) continue;
    return { type: 'cabinet', id: cb.id };
  }

  /* ---- 4. 预留块 ---- */
  const blocks = wall.blocks || [];
  for (let k = blocks.length - 1; k >= 0; k--) {
    const b = blocks[k];
    if (b.hidden) continue;
    const bx = PAD + b.x * S, by = PAD + b.y * S, W = b.w * S, H = b.h * S;
    if (mx >= bx && mx <= bx + W && my >= by && my <= by + H) return { type: 'block', id: b.id };
  }
  return null;
}

/* 单个装饰品：按真实包围盒把 100×100 的剪影图标拉满 */
function drawDecor(cb, d, selection, hover) {
  const item = DECOR_BY_ID[d.kind];
  const r = decorRect(cb, d);
  const sel = selection && selection.type === 'decor' && selection.decorId === d.did;
  const hov = hover && hover.type === 'decor' && hover.decorId === d.did;
  let s = '';
  /* 落在柜面上的淡阴影，让陈设有「坐着」的感觉 */
  s += `<ellipse cx="${r2(r.x + r.w / 2)}" cy="${r2(r.y + r.h)}" rx="${r2(r.w * 0.42)}" ry="${r2(Math.max(1.2, r.h * 0.06))}" fill="rgba(0,0,0,.13)"/>`;
  if (item) {
    s += `<g data-decor="${d.did}" transform="translate(${r2(r.x)} ${r2(r.y)}) scale(${r2(r.w / 100)} ${r2(r.h / 100)})">${item.icon}</g>`;
  } else {
    s += `<rect x="${r2(r.x)}" y="${r2(r.y)}" width="${r2(r.w)}" height="${r2(r.h)}" rx="2" fill="#cfd6df" stroke="#a9b3bf" stroke-width="1"/>`;
  }
  /* 悬停：浅色外轮廓（比选中浅一档，先画，选中态压在上面） */
  if (hov && !sel) {
    s += `<rect x="${r2(r.x - 2)}" y="${r2(r.y - 2)}" width="${r2(r.w + 4)}" height="${r2(r.h + 4)}" rx="3" fill="none" stroke="${HOVER_COLOR}" stroke-width="1.4" stroke-dasharray="3 2"/>`;
  }
  if (sel) {
    s += `<rect x="${r2(r.x - 2)}" y="${r2(r.y - 2)}" width="${r2(r.w + 4)}" height="${r2(r.h + 4)}" rx="3" fill="none" stroke="${SELECT_COLOR}" stroke-width="1.6" stroke-dasharray="4 2"/>`;
    s += `<text x="${r2(r.x + r.w / 2)}" y="${r2(r.y - 6)}" text-anchor="middle" font-size="10" fill="${SELECT_COLOR}">${d.name || ''} ${d.w}×${d.h}</text>`;
  }
  /* 朝向角标：2D 是立面图，不表现绕 Y 轴的透视变化，用一个小徽标告知角度。
     bbox / 拾取 / data-decor 一律不动，避免影响快捷条定位与导出三视图。 */
  const rot = ((Math.round(Number(d.rotY) || 0) % 360) + 360) % 360;
  if (rot) {
    const bw = 30, bh = 13;
    const bx = r.x + Math.max(0, r.w - bw - 2);
    const by = r.y + 2;
    s += `<g data-rot="${d.did}" pointer-events="none">`;
    s += `<rect x="${r2(bx)}" y="${r2(by)}" width="${bw}" height="${bh}" rx="6.5" fill="${ACCENT_COLOR}" opacity="0.92"/>`;
    s += `<text x="${r2(bx + bw / 2)}" y="${r2(by + 9.5)}" text-anchor="middle" font-size="9" fill="#fff">${rot}°</text>`;
    s += `</g>`;
  }
  return s;
}

/* ---------- 绘制 ---------- */

/* 把手：按真实五金尺寸换算，长度 128–1200mm、杆径 12mm、圆点 30mm */
function drawHandle2d(cell, x, y, color) {
  let s = '';
  handleList(cell).forEach((g) => {
    const px = x + g.x * S;
    const py = y + g.y * S;
    if (g.kind === 'dot') {
      const r = Math.max(2.8, (g.dia * S) / 2);
      s += `<circle cx="${r2(px)}" cy="${r2(py)}" r="${r2(r)}" fill="${color}" stroke="rgba(0,0,0,.42)" stroke-width="0.7"/>`;
      s += `<circle cx="${r2(px - r * 0.25)}" cy="${r2(py - r * 0.25)}" r="${r2(r * 0.3)}" fill="rgba(255,255,255,.5)"/>`;
      return;
    }
    const th = Math.max(3.6, g.dia * S);
    const L = Math.max(12, g.len * S);
    if (g.vertical) {
      s += `<rect x="${r2(px - th / 2)}" y="${r2(py - L / 2)}" width="${r2(th)}" height="${r2(L)}" rx="${r2(th / 2)}" fill="${color}" stroke="rgba(0,0,0,.42)" stroke-width="0.7"/>`;
      s += `<rect x="${r2(px - th / 2 + th * 0.22)}" y="${r2(py - L / 2 + th * 0.6)}" width="${r2(th * 0.22)}" height="${r2(L - th * 1.2)}" rx="1" fill="rgba(255,255,255,.45)"/>`;
    } else {
      s += `<rect x="${r2(px - L / 2)}" y="${r2(py - th / 2)}" width="${r2(L)}" height="${r2(th)}" rx="${r2(th / 2)}" fill="${color}" stroke="rgba(0,0,0,.42)" stroke-width="0.7"/>`;
      s += `<rect x="${r2(px - L / 2 + th * 0.6)}" y="${r2(py - th / 2 + th * 0.22)}" width="${r2(L - th * 1.2)}" height="${r2(th * 0.22)}" rx="1" fill="rgba(255,255,255,.45)"/>`;
    }
  });
  return s;
}

/* 合页侧标记：在门扇的合页边画两段短刻度 */
function drawHinge(x, y, w, h, side, color) {
  const len = Math.min(10, h * 0.14);
  const top = y + h * 0.22;
  const bot = y + h * 0.78 - len;
  const px = side === 'left' ? x + 2 : x + w - 2;
  const dir = side === 'left' ? 1 : -1;
  let s = '';
  [top, bot].forEach((yy) => {
    s += `<path d="M${r2(px)} ${r2(yy)} L${r2(px + dir * 7)} ${r2(yy)} M${r2(px)} ${r2(yy + len)} L${r2(px + dir * 7)} ${r2(yy + len)}" stroke="${color}" stroke-width="1.1" opacity="0.75" fill="none"/>`;
  });
  return s;
}

function drawBlock(b, cText, selection, hover) {
  if (b.hidden) return '';
  const bx = PAD + b.x * S, by = PAD + b.y * S, W = b.w * S, H = b.h * S;
  const inMulti = selection && selection.type === 'multi' && Array.isArray(selection.ids) && selection.ids.includes(b.id);
  const sel = inMulti || (selection && selection.type === 'block' && selection.id === b.id);
  const hov = !sel && hover && hover.type === 'block' && hover.id === b.id;
  let s = `<rect x="${bx}" y="${by}" width="${W}" height="${H}" rx="2" fill="${sel ? 'rgba(37,99,235,0.08)' : 'rgba(37,99,235,0.04)'}" stroke="${sel ? SELECT_COLOR : (hov ? HOVER_COLOR : SELECT_SOFT)}" stroke-width="${sel ? 2.5 : (hov ? 2 : 1.5)}" stroke-dasharray="6 4"/>`;
  s += `<text x="${bx + W / 2}" y="${by + H / 2 - 2}" text-anchor="middle" font-size="13" fill="${SELECT_COLOR}">预留位</text>`;
  s += `<text x="${bx + W / 2}" y="${by + H / 2 + 16}" text-anchor="middle" font-size="11" fill="${cText}">${b.w} × ${b.h} mm</text>`;
  if (sel) {
    blockHandles(b).forEach(([, hx, hy]) => {
      s += `<rect x="${hx - 5}" y="${hy - 5}" width="10" height="10" rx="1.5" fill="#fff" stroke="${SELECT_COLOR}" stroke-width="1.5"/>`;
    });
    const gb = genBtnRect(b);
    s += `<rect x="${gb.x}" y="${gb.y}" width="${gb.w}" height="${gb.h}" rx="12" fill="${SELECT_COLOR}"/>`;
    s += `<text x="${gb.x + gb.w / 2}" y="${gb.y + 16}" text-anchor="middle" font-size="12" fill="#fff">＋ 生成柜子</text>`;
  }
  return s;
}

/* 留空带（顶部留空 / 底板离地）：斜纹填充 + 虚线边 + 标注 */
function drawGapBand(x, y, w, h, label, colors) {
  if (h < 1) return '';
  const { cGap, cText, cGapLine } = colors;
  let s = `<rect x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" fill="url(#p-hatch)" stroke="${cGapLine}" stroke-width="0.8" stroke-dasharray="4 3" opacity="0.95"/>`;
  s += `<line x1="${r2(x)}" y1="${r2(y + h)}" x2="${r2(x + w)}" y2="${r2(y + h)}" stroke="${cGapLine}" stroke-width="1" stroke-dasharray="5 3"/>`;
  if (h >= 13) {
    s += `<text x="${r2(x + w / 2)}" y="${r2(y + h / 2 + 3.5)}" text-anchor="middle" font-size="${Math.min(11, Math.max(8, h * 0.62))}" fill="${cGap}">${label}</text>`;
  } else if (w > 90) {
    s += `<text x="${r2(x + 6)}" y="${r2(y - 4)}" text-anchor="start" font-size="9" fill="${cGap}">${label}</text>`;
  }
  return s;
}

/* 收口件（顶封板 / 踢脚板 / 侧封板）：实板，替代该段留空的斜纹 */
function drawSealBoard(x, y, w, h, label, colors, opts = {}) {
  if (h < 1 || w < 1) return '';
  const { cFrame, cBody, cText } = colors;
  const fill = opts.shadow ? 'rgba(0,0,0,0.28)' : (colors.cSeal || shade(cBody, -26));
  const stroke = opts.shadow ? 'none' : cFrame;
  let s = `<rect x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" fill="${fill}" stroke="${stroke}" stroke-width="1"/>`;
  if (!opts.shadow) {
    // 板材断面感：上下各一道细线
    s += `<line x1="${r2(x)}" y1="${r2(y) + 0.5}" x2="${r2(x + w)}" y2="${r2(y) + 0.5}" stroke="rgba(255,255,255,.55)" stroke-width="0.8"/>`;
  }
  const fs = Math.min(10.5, Math.max(8, h * 0.6));
  if (h >= 13) {
    s += `<text x="${r2(x + w / 2)}" y="${r2(y + h / 2 + 3.5)}" text-anchor="middle" font-size="${fs}" fill="${opts.shadow ? '#fff' : cText}">${label}</text>`;
  } else if (w > 78) {
    s += `<text x="${r2(x + w + 5)}" y="${r2(y + h / 2 + 3)}" text-anchor="start" font-size="9" fill="${cText}">${label}</text>`;
  }
  return s;
}

/* M15：门板造型叠加层（画在门板底色之上、把手之下）
 * 每扇门单独调用一次：双开门左右各有一套自己的回字框 / 玻璃框。
 * x/y/w/h 是屏幕坐标（px），stroke 是该材质对应的描边色。 */
function drawDoorStyle2d(styleId, x, y, w, h, stroke) {
  if (!styleId || styleId === 'flat' || !DOOR_STYLE_IDS.includes(styleId)) return '';
  const line = `fill="none" stroke="${stroke}"`;
  let s = '';
  const minSide = Math.min(w, h);
  if (styleId === 'frame') {
    /* 回字框：外框 50mm，内嵌一道细线，肉眼即知是造型门 */
    const fr = Math.max(3.5, Math.min(50 * S, w * 0.2, h * 0.16));
    s += `<rect x="${r2(x + fr)}" y="${r2(y + fr)}" width="${r2(Math.max(1, w - fr * 2))}" height="${r2(Math.max(1, h - fr * 2))}" ${line} stroke-width="1.3" opacity="0.92"/>`;
    s += `<rect x="${r2(x + fr * 0.55)}" y="${r2(y + fr * 0.55)}" width="${r2(Math.max(1, w - fr * 1.1))}" height="${r2(Math.max(1, h - fr * 1.1))}" ${line} stroke-width="0.8" opacity="0.55"/>`;
  } else if (styleId === 'glass') {
    const f = Math.max(3, Math.min(36 * S, w * 0.22, h * 0.16));
    const iw = Math.max(1, w - f * 2), ih = Math.max(1, h - f * 2);
    s += `<rect x="${r2(x + f)}" y="${r2(y + f)}" width="${r2(iw)}" height="${r2(ih)}" fill="rgba(190,214,232,0.42)" stroke="${stroke}" stroke-width="1"/>`;
    s += `<path d="M${r2(x + f + Math.min(6, iw * 0.2))} ${r2(y + h - f - 5)} L${r2(x + w - f - Math.min(6, iw * 0.2))} ${r2(y + f + 5)}" stroke="rgba(255,255,255,0.82)" stroke-width="1.8"/>`;
  } else if (styleId === 'flute') {
    const step = Math.max(4.5, 24 * S);
    for (let gx = x + step * 0.5; gx < x + w - 2; gx += step) {
      s += `<line x1="${r2(gx)}" y1="${r2(y + 3.5)}" x2="${r2(gx)}" y2="${r2(y + h - 3.5)}" ${line} stroke-width="1" opacity="0.5"/>`;
    }
  } else if (styleId === 'louver') {
    const step = Math.max(5.5, 32 * S);
    for (let gy = y + step * 0.6; gy < y + h - 3; gy += step) {
      s += `<line x1="${r2(x + 3.5)}" y1="${r2(gy)}" x2="${r2(x + w - 3.5)}" y2="${r2(gy)}" ${line} stroke-width="1.2" opacity="0.58"/>`;
    }
  } else if (styleId === 'grille') {
    const step = Math.max(6.5, 64 * S);
    for (let gx = x + step * 0.5; gx < x + w - 3; gx += step) {
      s += `<line x1="${r2(gx)}" y1="${r2(y + 3.5)}" x2="${r2(gx)}" y2="${r2(y + h - 3.5)}" ${line} stroke-width="2.2" opacity="0.66"/>`;
    }
  }
  return s;
}

function drawCell(c, i, cb, bo, colors, selection, styleIdx, opts = {}) {
  const { cFrame, cText } = colors;
  /* 顶栏「门板」关掉时，门/抽屉/翻门按开放格画（虚线示意有面板），
   * 让用户直接看到内部格局 —— 与 3D 同一个开关 */
  const asOpen = opts.doors === false && c.type !== 'open';
  const st = STYLES[styleIdx] || STYLES[0];
  const x = bo.x + c.x * S, y = bo.y + c.y * S, w = c.w * S, h = c.h * S;
  const sel = selection && selection.type === 'board' && selection.id === cb.id && selection.boardIndex === i;
  const hov = !sel && opts.hover && opts.hover.type === 'board'
    && opts.hover.id === cb.id && opts.hover.boardIndex === i;
  let s = '';
  let fill = matFill(c.mat);
  const stroke = matStroke(c.mat);
  const t = ((cb.specs && cb.specs.thick) || 18) * S;

  if (c.type === 'open' || asOpen) {
    const mm = MATERIALS[c.mat] || MATERIALS.cream;
    fill = shade(mm.base || mm.color || '#cccccc', -10);
    s += `<rect x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>`;
    // 柜内板厚线（侧板 / 顶底板断面）
    s += `<rect x="${r2(x + t)}" y="${r2(y + t)}" width="${r2(Math.max(1, w - t * 2))}" height="${r2(Math.max(1, h - t * 2))}" fill="none" stroke="${shade(mm.base || mm.color || '#cccccc', -30)}" stroke-width="0.9" opacity="0.75"/>`;
    // 上部投影，表现进深感
    s += `<rect x="${r2(x + 1)}" y="${r2(y + 1)}" width="${r2(w - 2)}" height="${r2(Math.min(h * 0.16, 16))}" fill="rgba(0,0,0,0.10)"/>`;
    if (asOpen) {
      s += `<rect x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" fill="none" stroke="${cFrame}" stroke-width="1" stroke-dasharray="5 3"/>`;
    }
  } else {
    s += `<rect x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" rx="1.2" fill="${fill}" stroke="${stroke}" stroke-width="1.4"/>`;
    if (c.mat === 'glass' || c.mat === 'mirror') {
      s += `<path d="M${r2(x + 5)} ${r2(y + h - 7)} L${r2(x + w - 7)} ${r2(y + 5)}" stroke="rgba(255,255,255,0.75)" stroke-width="2.5"/>`;
    } else if (c.mat === 'grille') {
      let gx = x + 9;
      while (gx < x + w - 7) {
        s += `<line x1="${r2(gx)}" y1="${r2(y + 4)}" x2="${r2(gx)}" y2="${r2(y + Math.max(6, h - 4))}" stroke="${shade(MATERIALS.grille.base, -24)}" stroke-width="3" stroke-linecap="round"/>`;
        gx += 13;
      }
    }

    if (c.type === 'door') {
      const leaves = doorLeaves(c);
      const ds = c.doorStyle && c.doorStyle !== 'flat' ? c.doorStyle : '';
      leaves.forEach((lf) => {
        const lx = x + lf.x * S, lw = lf.w * S;
        if (ds) s += drawDoorStyle2d(ds, lx, y, lw, h, stroke);
      });
      if (leaves.length === 2) {
        // 中缝
        const seam = x + leaves[0].w * S - (DOOR_GAP_MM / 2) * S;
        s += `<line x1="${r2(seam)}" y1="${r2(y + 2)}" x2="${r2(seam)}" y2="${r2(y + h - 2)}" stroke="${stroke}" stroke-width="1.4"/>`;
      }
      leaves.forEach((lf) => {
        const lx = x + lf.x * S, lw = lf.w * S;
        if (lf.hinge !== 'center') s += drawHinge(lx, y, lw, h, lf.hinge, st.handle);
      });
    } else if (c.type === 'drawer') {
      s += `<line x1="${r2(x + 7)}" y1="${r2(y + 9)}" x2="${r2(x + w - 7)}" y2="${r2(y + 9)}" stroke="${stroke}" stroke-width="1" opacity="0.55"/>`;
    } else if (c.type === 'flapUp') {
      s += `<line x1="${r2(x + 7)}" y1="${r2(y + h - 10)}" x2="${r2(x + w - 7)}" y2="${r2(y + h - 10)}" stroke="${stroke}" stroke-width="1" opacity="0.55"/>`;
    } else if (c.type === 'flapDown') {
      s += `<line x1="${r2(x + 7)}" y1="${r2(y + 10)}" x2="${r2(x + w - 7)}" y2="${r2(y + 10)}" stroke="${stroke}" stroke-width="1" opacity="0.55"/>`;
    }
    s += drawHandle2d(c, x, y, shade(st.handle, -32));
  }

  if (hov) {
    s += `<rect x="${r2(x + 0.5)}" y="${r2(y + 0.5)}" width="${r2(w - 1)}" height="${r2(h - 1)}" fill="none" stroke="${HOVER_COLOR}" stroke-width="2" stroke-dasharray="5 3"/>`;
  }
  if (sel) {
    s += `<rect x="${r2(x + 0.5)}" y="${r2(y + 0.5)}" width="${r2(w - 1)}" height="${r2(h - 1)}" fill="none" stroke="${SELECT_COLOR}" stroke-width="2.5"/>`;
    if (c.type === 'door') {
      const leaves = doorLeaves(c);
      const txt = leaves.length === 2 ? '双开' : (c.hinge === 'right' ? '右开' : '左开');
      if (w > 52 && h > 30) {
        s += `<text x="${r2(x + w / 2)}" y="${r2(y + h - 8)}" text-anchor="middle" font-size="10" fill="${SELECT_COLOR}">${txt}</text>`;
      }
    }
  }
  return s;
}

/* 跨格门板：一块门板盖住两个开放格（上下或左右）。
 * 画法与会话内的单元格门板一致（底色 + 中缝 + 合页 + 把手），
 * 只是包围盒取自 cb.panels —— 门缝/把手算法复用同一套 handles.js。 */
function drawSpanPanel(cb, p, bo, colors, selection, styleIdx, hover) {
  const st = STYLES[styleIdx] || STYLES[0];
  const synth = panelAsCell(p);
  const x = bo.x + p.x * S, y = bo.y + p.y * S, w = p.w * S, h = p.h * S;
  const fill = matFill(p.mat);
  const stroke = matStroke(p.mat);
  const sel = selection && selection.type === 'panel' && selection.id === cb.id && selection.pid === p.pid;
  const hov = !sel && hover && hover.type === 'panel' && hover.id === cb.id && hover.pid === p.pid;

  let s = `<rect data-panel="${cb.id}:${p.pid}" x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" rx="1.2" fill="${fill}" stroke="${stroke}" stroke-width="1.4"/>`;
  const leaves = doorLeaves(synth);
  const dsP = p.doorStyle && p.doorStyle !== 'flat' ? p.doorStyle : '';
  leaves.forEach((lf) => {
    const lx = x + lf.x * S, lw = lf.w * S;
    if (dsP) s += drawDoorStyle2d(dsP, lx, y, lw, h, stroke);
  });
  if (leaves.length === 2) {
    const seam = x + leaves[0].w * S - (DOOR_GAP_MM / 2) * S;
    s += `<line x1="${r2(seam)}" y1="${r2(y + 2)}" x2="${r2(seam)}" y2="${r2(y + h - 2)}" stroke="${stroke}" stroke-width="1.4"/>`;
  }
  leaves.forEach((lf) => {
    const lx = x + lf.x * S, lw = lf.w * S;
    if (lf.hinge !== 'center') s += drawHinge(lx, y, lw, h, lf.hinge, st.handle);
  });
  s += drawHandle2d(synth, x, y, shade(st.handle, -32));

  if (hov) {
    s += `<rect x="${r2(x + 0.5)}" y="${r2(y + 0.5)}" width="${r2(w - 1)}" height="${r2(h - 1)}" fill="none" stroke="${HOVER_COLOR}" stroke-width="2" stroke-dasharray="5 3"/>`;
  }
  if (sel) {
    s += `<rect x="${r2(x + 0.5)}" y="${r2(y + 0.5)}" width="${r2(w - 1)}" height="${r2(h - 1)}" fill="none" stroke="${SELECT_COLOR}" stroke-width="2.5"/>`;
    if (w > 62 && h > 30) {
      const t = leaves.length === 2 ? '双开' : (p.hinge === 'right' ? '右开' : '左开');
      s += `<text x="${r2(x + w / 2)}" y="${r2(y + h - 8)}" text-anchor="middle" font-size="10" fill="${SELECT_COLOR}">合并门板 · ${t}</text>`;
    }
  }
  return s;
}

function drawCabinet(cb, colors, selection, styleIdx, opts = {}) {
  if (cb.hidden) return '';
  const { cFrame, cBody, cText } = colors;
  const { bx, by, W, H } = cabOrigin(cb);
  const bo = bodyOrigin(cb);
  const spec = cb.specs || {};
  const t = (spec.thick || 18) * S;
  const hp = spec.hideParts || {};
  const hover = opts.hover || null;
  /* M19：功能位覆盖层（读时派生，不改 cells）；不传 opts.wall 时与旧版逐像素一致 */
  const drops = opts.wall && Array.isArray(opts.wall.fixtures) ? fixtureDrops(cb, opts.wall) : null;
  const segGone = (list, s) => list.some((d) => Math.abs(d.pos - s.pos) < 1 && Math.abs(d.a - s.a) < 1 && Math.abs(d.b - s.b) < 1);
  const inMulti = selection && selection.type === 'multi' && Array.isArray(selection.ids) && selection.ids.includes(cb.id);
  const frameSel = inMulti || (selection && (selection.type === 'cabinet' || ((selection.type === 'board' || selection.type === 'divider') && selection.id === cb.id)));
  /* 柜体悬停：只在「没选中任何东西」或「悬停的是柜体本身」时描浅色边 */
  const cabHov = hover && hover.type === 'cabinet' && hover.id === cb.id && !frameSel;
  const bodyFill = shade(cBody, -6);

  let s = '';

  /* 安装轮廓（有留空时才需要，用来表达「柜体占位」与柜身的关系） */
  if (bo.top > 0 || bo.bottom > 0) {
    s += `<rect x="${r2(bx)}" y="${r2(by)}" width="${r2(W)}" height="${r2(H)}" fill="none" stroke="${cFrame}" stroke-width="1" stroke-dasharray="5 4" opacity="0.7"/>`;
  }

  /* 侧封板：贴在安装轮廓左右外沿，填柜体与墙/相邻柜之间的缝 */
  const fillL = Math.max(0, Number(spec.fillL) || 0);
  const fillR = Math.max(0, Number(spec.fillR) || 0);
  if (fillL > 0) s += drawSealBoard(bx, by, fillL * S, H, `左收口 ${fillL}`, colors);
  if (fillR > 0) s += drawSealBoard(bx + W - fillR * S, by, fillR * S, H, `右收口 ${fillR}`, colors);

  /* 顶部留空 → 空着（斜纹）或由顶封板 / 暗影线填实 */
  const topFill = spec.topFill || 'none';
  if (bo.top > 0) {
    if (topFill === 'board') {
      s += drawSealBoard(bx, by, W, bo.top * S, `顶封板 ${bo.top}`, colors);
    } else if (topFill === 'shadow') {
      const hh = Math.min(18, bo.top) * S;
      s += drawSealBoard(bx + 3, by + (bo.top * S - hh) / 2, W - 6, hh, '', colors, { shadow: true });
      if (W > 76) s += `<text x="${r2(bx + 8)}" y="${r2(by + bo.top * S / 2 + 3)}" font-size="9" fill="#fff">暗影线</text>`;
    } else {
      s += drawGapBand(bx, by, W, bo.top * S, `顶部留空 ${bo.top}`, colors);
    }
  }

  /* 底板离地 → 底座结构（底部侧板 + 踢脚板 + 支撑板），或纯悬空（斜纹） */
  const pl = plinthOf(cb, bo.bottom);
  if (bo.bottom > 0) {
    const gapY = bo.y + bo.h;          // 柜身底
    const gapH = bo.bottom * S;
    if (pl.hasBase) {
      /* 底座空腔底色 */
      s += `<rect x="${r2(bo.x)}" y="${r2(gapY)}" width="${r2(bo.w)}" height="${r2(gapH)}" fill="${shade(cBody, -30)}" stroke="none"/>`;
      /* 底部侧板：左右各一块，托住柜身 */
      if (!hp.left) s += drawSealBoard(bo.x, gapY, t, gapH, '', colors);
      if (!hp.right) s += drawSealBoard(bo.x + bo.w - t, gapY, t, gapH, '', colors);
      /* 踢脚板：夹在两块底部侧板之间，内退 plinthBack */
      const ph = Math.min(bo.bottom, pl.plinthH) * S;
      if (ph > 1) {
        s += drawSealBoard(bo.x + t, gapY + gapH - ph, bo.w - 2 * t, ph,
          `踢脚板 ${Math.round(pl.plinthH)}${pl.plinthBack ? ` · 退 ${Math.round(pl.plinthBack)}` : ''}`, colors);
      }
      /* 支撑板：中竖板向下延伸；被踢脚板挡住时用虚线示意「后方有板」 */
      const segV = cabinetDividerSegments(cb).v;
      segV.forEach((sg) => {
        if (divHidden(cb, 'v', sg.pos)) return;
        const px = bo.x + sg.pos * S;
        const visH = gapH - ph;
        if (visH > 3) {
          s += `<rect x="${r2(px - t / 2)}" y="${r2(gapY)}" width="${r2(t)}" height="${r2(visH)}" fill="${shade(cBody, -20)}" stroke="${cFrame}" stroke-width="0.6"/>`;
        } else if (ph > 3) {
          s += `<line x1="${r2(px)}" y1="${r2(gapY + 1.5)}" x2="${r2(px)}" y2="${r2(gapY + gapH - 1.5)}" stroke="${cFrame}" stroke-width="0.8" stroke-dasharray="3 3" opacity="0.75"/>`;
        }
      });
    } else {
      s += drawGapBand(bo.x, gapY, bo.w, gapH, `底板离地 ${bo.bottom}`, colors);
    }
  }

  /* 柜身外框 */
  s += `<rect x="${r2(bo.x)}" y="${r2(bo.y)}" width="${r2(bo.w)}" height="${r2(bo.h)}" fill="${cBody}" stroke="${frameSel ? SELECT_COLOR : (cabHov ? HOVER_COLOR : cFrame)}" stroke-width="${frameSel ? 2.5 : (cabHov ? 2.2 : 2)}"/>`;

  /* 板件断面：左右侧板 / 顶底板
   * topStyle='side' 侧盖顶 → 侧板通到顶，顶板夹在两侧板之间
   * topStyle='top'  顶盖侧 → 顶板通长，侧板高 = 柜身高 − 板厚
   * 底板默认侧盖底（侧板到底，底板夹中间） */
  const partFill = shade(cBody, -24);
  const topOver = (spec.topStyle || 'side') === 'top';
  const sideTop = topOver ? bo.y + t : bo.y;
  const sideH = topOver ? Math.max(1, bo.h - t) : bo.h;
  if (!hp.left) s += `<rect x="${r2(bo.x)}" y="${r2(sideTop)}" width="${r2(t)}" height="${r2(sideH)}" fill="${partFill}" stroke="${cFrame}" stroke-width="0.7"/>`;
  if (!hp.right) s += `<rect x="${r2(bo.x + bo.w - t)}" y="${r2(sideTop)}" width="${r2(t)}" height="${r2(sideH)}" fill="${partFill}" stroke="${cFrame}" stroke-width="0.7"/>`;
  if (!hp.top) s += `<rect x="${r2(topOver ? bo.x : bo.x + t)}" y="${r2(bo.y)}" width="${r2(topOver ? bo.w : bo.w - 2 * t)}" height="${r2(t)}" fill="${partFill}" stroke="${cFrame}" stroke-width="0.7"/>`;
  if (!hp.bottom) s += `<rect x="${r2(bo.x + t)}" y="${r2(bo.y + bo.h - t)}" width="${r2(bo.w - 2 * t)}" height="${r2(t)}" fill="${partFill}" stroke="${cFrame}" stroke-width="0.7"/>`;

  /* 单元格 */
  cb.cells.forEach((c, i) => {
    if (c.hidden) return;
    if (drops && drops.cells.includes(i)) return;   // 功能位占位：原门/抽面不画
    s += `<g data-cell="${cb.id}:${i}">${drawCell(c, i, cb, bo, colors, selection, styleIdx, opts)}</g>`;
  });
  /* 功能位同饰面装饰门（front:'panel'） */
  if (drops) {
    drops.decorDoors.forEach((dd) => {
      const x = bo.x + dd.x * S;
      const y = bo.y + dd.y * S;
      const w = dd.w * S;
      const h = dd.h * S;
      s += `<g data-fixture-door="${escXml(dd.fid)}" style="pointer-events:none">`;
      s += `<rect x="${r2(x + 1)}" y="${r2(y + 1)}" width="${r2(Math.max(1, w - 2))}" height="${r2(Math.max(1, h - 2))}" fill="${cBody}" stroke="${cFrame}" stroke-width="1.4"/>`;
      s += `<text x="${r2(x + w / 2)}" y="${r2(y + h / 2 + 3)}" text-anchor="middle" font-size="10" fill="${cText}">${escXml(dd.label)}</text></g>`;
    });
  }

  /* 拉条：结构加强件，只画「透过开放格能看见」的那一段。
   * 门板/抽面是实体面，把拉条整条画在门板上会变成「门上有斜纹」，客户会误读；
   * 画在单元格之下又会被开放格的内饰面盖住 —— 所以按开放格做矩形求交。 */
  if (!hp.rails) {
    const openCells = cb.cells.filter((c) => !c.hidden && c.type === 'open');
    /* 单元格坐标是 mm，t 是 px —— 求交必须统一到 mm，否则边界会错到几十毫米 */
    const tmm = Math.max(9, Math.round(Number(spec.thick) || 18));
    const innerX1 = tmm, innerX2 = cb.w - tmm;
    const innerY1 = tmm, innerY2 = bo.oh - tmm;
    const railStyle = `fill="url(#p-rail)" stroke="${colors.cRail || '#8fa3bb'}" stroke-width="0.8" stroke-dasharray="3 2" opacity="0.95"`;
    railsOf(cb).forEach((r) => {
      openCells.forEach((c) => {
        if (r.dir === 'h') {
          const y1 = Math.max(r.pos, c.y);
          const y2 = Math.min(r.pos + r.width, c.y + c.h);
          if (y2 - y1 < 0.5) return;
          const x1 = Math.max(c.x, innerX1);
          const x2 = Math.min(c.x + c.w, innerX2);
          if (x2 - x1 < 0.5) return;
          s += `<rect x="${r2(bo.x + x1 * S)}" y="${r2(bo.y + y1 * S)}" width="${r2((x2 - x1) * S)}" height="${r2((y2 - y1) * S)}" ${railStyle}/>`;
        } else {
          const x1 = Math.max(r.pos, c.x);
          const x2 = Math.min(r.pos + r.width, c.x + c.w);
          if (x2 - x1 < 0.5) return;
          const y1 = Math.max(c.y, innerY1);
          const y2 = Math.min(c.y + c.h, innerY2);
          if (y2 - y1 < 0.5) return;
          s += `<rect x="${r2(bo.x + x1 * S)}" y="${r2(bo.y + y1 * S)}" width="${r2((x2 - x1) * S)}" height="${r2((y2 - y1) * S)}" ${railStyle}/>`;
        }
      });
    });
  }

  /* 分格线（层板 / 中竖板，可选中、可拖拽）
   * 固定层板 → 实线；活动层板 → 虚线（行业立面图习惯，一眼看出能不能挪） */
  const seg = cabinetDividerSegments(cb);
  seg.h.forEach((sg) => {
    if (divHidden(cb, 'h', sg.pos)) return;
    if (drops && segGone(drops.shelves, sg)) return;
    const py = bo.y + sg.pos * S;
    const divSel = selection && selection.type === 'divider' && selection.id === cb.id && selection.dir === 'h' && Math.abs(selection.pos - sg.pos) < 0.5;
    const divHov = !divSel && hover && hover.type === 'divider' && hover.id === cb.id && hover.dir === 'h' && Math.abs(hover.pos - sg.pos) < 0.5;
    const fixed = shelfTypeOf(cb, sg.pos) === 'fixed';
    s += `<line data-div="${cb.id}:h:${Math.round(sg.pos)}" x1="${r2(bo.x + sg.a * S)}" y1="${r2(py)}" x2="${r2(bo.x + sg.b * S)}" y2="${r2(py)}" stroke="${divSel ? SELECT_COLOR : (divHov ? HOVER_COLOR : (fixed ? '#8b9099' : '#b6bac2'))}" stroke-width="${divSel ? 4 : (divHov ? 3 : (fixed ? 2.4 : 2))}" stroke-dasharray="${!divSel && !divHov && !fixed ? '5 3' : ''}" stroke-linecap="round"/>`;
    if (divSel) s += `<text x="${r2(bo.x + (sg.a + (sg.b - sg.a) / 2) * S)}" y="${r2(py - 6)}" text-anchor="middle" font-size="10" fill="${SELECT_COLOR}">${Math.round(sg.pos)} mm ↕ ${fixed ? '固定' : '活动'}</text>`;
  });
  seg.v.forEach((sg) => {
    if (divHidden(cb, 'v', sg.pos)) return;
    if (drops && segGone(drops.dividers, sg)) return;
    const px = bo.x + sg.pos * S;
    const divSel = selection && selection.type === 'divider' && selection.id === cb.id && selection.dir === 'v' && Math.abs(selection.pos - sg.pos) < 0.5;
    const divHov = !divSel && hover && hover.type === 'divider' && hover.id === cb.id && hover.dir === 'v' && Math.abs(hover.pos - sg.pos) < 0.5;
    s += `<line data-div="${cb.id}:v:${Math.round(sg.pos)}" x1="${r2(px)}" y1="${r2(bo.y + sg.a * S)}" x2="${r2(px)}" y2="${r2(bo.y + sg.b * S)}" stroke="${divSel ? SELECT_COLOR : (divHov ? HOVER_COLOR : '#b6bac2')}" stroke-width="${divSel ? 4 : (divHov ? 3 : 2)}" stroke-dasharray="${divSel || divHov ? '' : '5 3'}" stroke-linecap="round"/>`;
    if (divSel) s += `<text x="${r2(px + 4)}" y="${r2(bo.y + (sg.a + (sg.b - sg.a) / 2) * S)}" text-anchor="start" font-size="10" fill="${SELECT_COLOR}">${Math.round(sg.pos)} ↔</text>`;
  });

  /* 跨格门板：盖在两块开放格外侧，必须画在分格线之后、陈设之前
   * （否则层板线会「透过」门板显示出来）。 */
  if (!hp.spanPanels && Array.isArray(cb.panels)) {
    cb.panels.forEach((p) => { s += drawSpanPanel(cb, p, bo, colors, selection, styleIdx, hover); });
  }

  /* 柜内陈设：只画开放格里的（门板/抽面后的不画，见 decorVisibleIn2D 注释）。
   * opts.hideDecor：交付类导出（设计师方案包立面图等）置 true —— 工程沟通图里
   * 不该出现墙面 / 地面 / 柜顶上的陈设，它们只在 3D 效果图里表达。 */
  if (!hp.decor && !opts.hideDecor && Array.isArray(cb.decos)) {
    cb.decos.forEach((d) => {
      if (decorVisibleIn2D(cb, d)) s += drawDecor(cb, d, selection, hover);
    });
  }

  /* 选中态装饰 */
  if (selection && selection.type === 'cabinet' && selection.id === cb.id) {
    const mh = cabMoveHandle(cb);
    s += `<rect x="${mh.x}" y="${mh.y}" width="${mh.w}" height="${mh.h}" rx="8" fill="${SELECT_COLOR}"/>`;
    s += `<text x="${mh.x + mh.w / 2}" y="${mh.y + 13}" text-anchor="middle" font-size="12" fill="#fff">✥</text>`;
  }
  if (selection && selection.type === 'board' && selection.id === cb.id) {
    const c = cb.cells[selection.boardIndex];
    if (c && !c.hidden) {
      cellEdgeHandles(cb, c).forEach(([, hx, hy]) => {
        s += `<rect x="${r2(hx - 5)}" y="${r2(hy - 5)}" width="10" height="10" rx="2" fill="#fff" stroke="${SELECT_COLOR}" stroke-width="1.5"/>`;
      });
      s += `<text x="${r2(bo.x + (c.x + c.w / 2) * S)}" y="${r2(bo.y + (c.y + c.h / 2) * S + 3)}" text-anchor="middle" font-size="10" fill="${SELECT_COLOR}" opacity="0.9">${Math.round(c.w)}×${Math.round(c.h)}</text>`;
    }
  }

  /* 尺寸标注 */
  s += `<line x1="${r2(bx)}" y1="${r2(by + H + 16)}" x2="${r2(bx + W)}" y2="${r2(by + H + 16)}" stroke="${cText}" stroke-width="1"/>`;
  s += `<text x="${r2(bx + W / 2)}" y="${r2(by + H + 30)}" text-anchor="middle" font-size="11" fill="${cText}">${Math.round(cb.w)} mm</text>`;
  if (bo.top || bo.bottom) {
    s += `<text x="${r2(bx + W + 6)}" y="${r2(bo.y + bo.h / 2)}" text-anchor="start" font-size="10" fill="${cText}">柜身 ${Math.round(bo.oh)}</text>`;
  }
  return s;
}

/* M19：墙立面的台面横带 + 功能位符号（与平面图 / 3D / 方案包同一份派生数据）。
 * 坐标与 renderWallSVG 一致：ox=oy=PAD、S=0.16 px/mm，y 从墙顶向下。 */
export function drawElevationFixtures(wall, colors = {}, opts = {}) {
  const conf = normalizeCounter(wall && wall.counter);
  const fxs = Array.isArray(wall && wall.fixtures) ? wall.fixtures : [];
  if (!conf.on && !fxs.length) return '';
  const cabs = opts.cabinets || (wall && wall.cabinets) || [];
  const cText = colors.cText || '#909399';
  const cFx = '#2563EB';
  const cCounter = '#d6cbb4';
  let s = '';
  if (conf.on) {
    counterRuns(wall, cabs, 1).forEach((run) => {
      const h = Math.max(1.5, conf.thick * S);
      s += `<rect data-counter-elev="1" x="${r2(PAD + run.x1 * S)}" y="${r2(PAD + run.topY * S)}" width="${r2((run.x2 - run.x1) * S)}" height="${r2(h)}" fill="${cCounter}" stroke="${cText}" stroke-width="0.8"/>`;
      if (conf.back > 0) {
        s += `<rect x="${r2(PAD + run.x1 * S)}" y="${r2(PAD + (run.topY - conf.back) * S)}" width="${r2((run.x2 - run.x1) * S)}" height="${r2(Math.max(1, conf.back * S))}" fill="${cCounter}" opacity="0.75" style="pointer-events:none"/>`;
      }
    });
  }
  fxs.forEach((fx) => {
    const sp = fixtureSpec(fx);
    const h = sp.install === 'counter' ? Math.max(60, sp.panel.h) : fx.h;
    const y = sp.install === 'counter' ? fx.y - h : fx.y;
    const x = PAD + fx.x * S;
    const yy = PAD + y * S;
    const w = fx.w * S;
    const hh = Math.max(4, h * S);
    s += `<g data-fixture="${escXml(fx.id)}" style="pointer-events:none">`;
    s += `<rect x="${r2(x)}" y="${r2(yy)}" width="${r2(w)}" height="${r2(hh)}" fill="rgba(37,99,235,0.08)" stroke="${cFx}" stroke-width="1" stroke-dasharray="4 3"/>`;
    if (w > 34) s += `<text x="${r2(x + w / 2)}" y="${r2(yy + hh / 2 + 3)}" text-anchor="middle" font-size="10" fill="${cFx}">${escXml(fixtureName(fx))}</text>`;
    if (sp.cutout && opts.showCut !== false) {
      s += `<text x="${r2(x + w / 2)}" y="${r2(yy + hh + 11)}" text-anchor="middle" font-size="9" fill="${cText}">孔 ${Math.round(sp.cutout.w)}×${Math.round(sp.cutout.h)}</text>`;
    }
    s += '</g>';
  });
  return s;
}

/* 生成完整墙面 SVG */
export function renderWallSVG(wall, theme, selection, styleIdx, opts = {}) {
  const dark = theme === 'dark';
  const cGrid = dark ? '#3a3d45' : '#d8dbe1';
  const cWall = dark ? '#5a5f6a' : '#c2c7cf';
  const cFrame = dark ? '#6b6e76' : '#909399';
  const cBody = dark ? '#2a2c31' : '#ffffff';
  const cText = dark ? '#8a8e96' : '#909399';
  const cGap = dark ? '#7c8290' : '#8a8f98';
  const cGapLine = dark ? '#4a4f58' : '#b9bec7';
  const cHatch = dark ? '#33363c' : '#eef0f3';
  const cSeal = dark ? '#3d404a' : '#d5dae2';

  const wallW = wall.w * S, wallH = wall.h * S;
  const vbW = wallW + PAD * 2, vbH = wallH + PAD * 2;
  const ox = PAD, oy = PAD;

  const colors = { cFrame, cBody, cText, cGap, cGapLine, cSeal, cRail: dark ? '#6f7d8f' : '#8fa3bb' };
  /* M19：功能位数据挂在墙段上；单墙 room 本体没有 → 从 walls[0] 取（只读） */
  const fxWall = opts.wall || ((wall.walls && wall.walls[0]) || (Array.isArray(wall.fixtures) ? wall : null));
  const drawOpts = fxWall ? { ...opts, wall: fxWall } : opts;

  let s = `<svg width="${vbW}" height="${vbH}" viewBox="0 0 ${vbW} ${vbH}" xmlns="http://www.w3.org/2000/svg">`;
  s += buildDefs(cGrid);
  s += `<defs><pattern id="p-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" fill="${cHatch}"/><line x1="0" y1="0" x2="0" y2="8" stroke="${cGapLine}" stroke-width="1" opacity="0.55"/></pattern>`;
  /* 拉条斜纹：与留空带的 45° 斜纹区分开，用反方向 + 更密，避免读错 */
  s += `<pattern id="p-rail" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><rect width="6" height="6" fill="${dark ? '#2f3237' : '#eef2f7'}"/><line x1="0" y1="0" x2="0" y2="6" stroke="${dark ? '#5a626e' : '#b9c5d3'}" stroke-width="1.4" opacity="0.9"/></pattern></defs>`;
  if (opts.grid !== false) {
    s += `<rect x="0" y="0" width="${vbW}" height="${vbH}" fill="url(#p-grid)"/>`;
  } else if (opts.background) {
    s += `<rect x="0" y="0" width="${vbW}" height="${vbH}" fill="${opts.background}"/>`;
  }
  s += `<rect x="${ox}" y="${oy}" width="${wallW}" height="${wallH}" fill="none" stroke="${cWall}" stroke-width="1" stroke-dasharray="4 3"/>`;
  s += `<line x1="${ox}" y1="${oy + wallH + 20}" x2="${ox + wallW}" y2="${oy + wallH + 20}" stroke="${cText}" stroke-width="1"/>`;
  s += `<text x="${ox + wallW / 2}" y="${oy + wallH + 36}" text-anchor="middle" font-size="12" fill="${cText}">墙宽 ${wall.w} mm</text>`;
  s += `<text x="${ox - 10}" y="${oy + wallH / 2}" text-anchor="middle" font-size="12" fill="${cText}" transform="rotate(-90 ${ox - 10} ${oy + wallH / 2})">墙高 ${wall.h} mm</text>`;

  /* M18：门窗洞口（立面：门从地面起，窗按窗台高；外框虚线表示洞口） */
  const elevOps = Array.isArray(wall.openings)
    ? wall.openings
    : ((wall.walls && wall.walls[0] && wall.walls[0].openings) || []);
  if (elevOps.length) {
    const cDoor = dark ? '#c9a36b' : '#8a6a3a';
    const cWin = dark ? '#7fb0e0' : '#4f86b8';
    const cWinFill = dark ? 'rgba(90,140,190,0.22)' : '#eaf4fb';
    elevOps.forEach((op) => {
      const kind = op && op.kind === 'window' ? 'window' : 'door';
      const ow = Math.max(1, Number(op.w) || 0) * S;
      const oh = Math.max(1, Number(op.h) || 0) * S;
      const x0 = ox + (Number(op.x) || 0) * S;
      const yTop = oy + (wall.h - ((Number(op.sill) || 0) + (Number(op.h) || 0))) * S;
      if (kind === 'window') {
        s += `<g data-opening="${escXml(op.id || '')}" style="pointer-events:none">`;
        s += `<rect x="${r2(x0)}" y="${r2(yTop)}" width="${r2(ow)}" height="${r2(oh)}" fill="${cWinFill}" stroke="${cWin}" stroke-width="1"/>`;
        s += `<line x1="${r2(x0 + ow / 2)}" y1="${r2(yTop)}" x2="${r2(x0 + ow / 2)}" y2="${r2(yTop + oh)}" stroke="${cWin}" stroke-width="0.8"/>`;
        s += `<text x="${r2(x0 + ow / 2)}" y="${r2(yTop + oh / 2 + 4)}" text-anchor="middle" font-size="10" fill="${cWin}">窗 ${Math.round(Number(op.w) || 0)}×${Math.round(Number(op.h) || 0)}</text></g>`;
      } else {
        s += `<g data-opening="${escXml(op.id || '')}" style="pointer-events:none">`;
        s += `<rect x="${r2(x0)}" y="${r2(yTop)}" width="${r2(ow)}" height="${r2(oh)}" fill="${dark ? '#24211c' : '#fbf7ef'}" stroke="${cDoor}" stroke-width="1" stroke-dasharray="4 3"/>`;
        s += `<text x="${r2(x0 + ow / 2)}" y="${r2(yTop + oh / 2 + 4)}" text-anchor="middle" font-size="10" fill="${cDoor}">门 ${Math.round(Number(op.w) || 0)}×${Math.round(Number(op.h) || 0)}</text></g>`;
      }
    });
  }

  if (wall.blocks.length === 0 && wall.cabinets.length === 0 && elevOps.length === 0) {
    s += `<text x="${vbW / 2}" y="${vbH / 2 - 8}" text-anchor="middle" font-size="15" fill="${cText}">画布为空</text>`;
    s += `<text x="${vbW / 2}" y="${vbH / 2 + 16}" text-anchor="middle" font-size="12" fill="${cText}">点右上角「＋ 添加柜体块」开始，或从右侧选一个预置柜子</text>`;
  }

  /* data-* 供画布上「选中对象右上角」的快捷工具条定位用：
   * 直接量 DOM 的 bbox 比按 mm×缩放反算可靠（缩放/居中都不用管）。 */
  wall.blocks.forEach((b) => { s += `<g data-block="${b.id}">${drawBlock(b, cText, selection, opts.hover)}</g>`; });
  wall.cabinets.forEach((cb) => { s += `<g data-cab="${cb.id}">${drawCabinet(cb, colors, selection, styleIdx, drawOpts)}</g>`; });
  if (fxWall) s += drawElevationFixtures(fxWall, colors, { cabinets: wall.cabinets });

  /* v3.6：旋转过的柜体在立面上打个角度角标。
   * 立面画的一直是「柜体自己的正视图」（否则旋转 90° 后没法编辑内部），
   * 角标避免用户以为「转了但立面没变」是 bug。画在 data-cab 之外，
   * 免得影响快捷条量包围盒。 */
  wall.cabinets.forEach((cb) => {
    const deg = ((Math.round(Number(cb.rotation) || 0) % 360) + 360) % 360;
    if (!deg || cb.hidden) return;
    const bx = (Number(cb.x) || 0) * S;
    const by = (Number(cb.y) || 0) * S;
    const label = `↻ ${deg}°`;
    const bw = label.length * 7.2 + 10;
    s += `<g data-cab-rot="${escXml(cb.id)}" style="pointer-events:none">`
      + `<rect x="${r2(bx + 3)}" y="${r2(by + 3)}" width="${r2(bw)}" height="15" rx="7" fill="${SELECT_COLOR}" opacity="0.92"/>`
      + `<text x="${r2(bx + 8)}" y="${r2(by + 13.5)}" font-size="10" fill="#ffffff">${escXml(label)}</text>`
      + `</g>`;
  });

  /* 拖动吸附参考线（画在最上层，贯穿整面墙） */
  if (Array.isArray(opts.snapLines) && opts.snapLines.length) {
    const cSnap = '#ff3d7f';
    opts.snapLines.forEach((l) => {
      if (l.axis === 'x') {
        const px = ox + l.v * S;
        s += `<line x1="${r2(px)}" y1="${r2(oy - 24)}" x2="${r2(px)}" y2="${r2(oy + wallH + 24)}" stroke="${cSnap}" stroke-width="1" stroke-dasharray="5 3" opacity="0.95"/>`;
        s += `<circle cx="${r2(px)}" cy="${r2(oy - 24)}" r="2.6" fill="${cSnap}"/>`;
      } else {
        const py = oy + l.v * S;
        s += `<line x1="${r2(ox - 24)}" y1="${r2(py)}" x2="${r2(ox + wallW + 24)}" y2="${r2(py)}" stroke="${cSnap}" stroke-width="1" stroke-dasharray="5 3" opacity="0.95"/>`;
        s += `<circle cx="${r2(ox - 24)}" cy="${r2(py)}" r="2.6" fill="${cSnap}"/>`;
      }
    });
  }
  s += `</svg>`;
  return s;
}

/* 只渲染柜体立面（导出三视图用） */
export function renderCabinetSVG(cb, styleIdx) {
  return drawCabinet(cb, { cFrame: '#909399', cBody: '#ffffff', cText: '#909399', cGap: '#8a8f98', cGapLine: '#b9bec7', cSeal: '#d5dae2', cRail: '#8fa3bb' }, null, styleIdx);
}

/* 导出：柜体立面（不含选中态与标注；opts.hideDecor=true 时连陈设一起隐掉） */
export function drawCabinetPlain(cb, styleIdx, colors, opts = {}) {
  return drawCabinet(cb, colors, null, styleIdx, opts);
}

/* =================================================================
 * M2：平面图（俯视）
 *  - viewBox 直接用 mm（1 用户单位 = 1 mm），组件层用 getScreenCTM().inverse()
 *    反算指针坐标，因此这里不需要第二套屏幕坐标映射。
 *  - 交互靠 data-* 属性：墙 <g data-wall>、端点 <circle data-wall-end>、柜体 <g data-cab>。
 *  - 墙段几何：起点 (x,y) + 朝向 angle + 长度 length；内法线 = (-dy, dx)，角度 0 时指向 +Y（房间内侧）。
 * ================================================================= */
const escXml = (v) => String(v == null ? '' : v)
  .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* M9：floorplanSegments / planLocalToWorld / cabPlanWorld / planOutlineWorld /
 * planRectWorld / planFootprint 全部抽到 core/planGeom.js（2D、面积、方案包三处同源）。
 * 这里保留 re-export，组件层与 QA 的 `render2d.floorplanSegments` 用法不变。 */
export { floorplanSegments } from './planGeom.js';

/* 平面图取景（mm）：所有墙段端点 ± 墙厚/2 + padding */
export function floorplanViewport(room, opts = {}) {
  const segs = floorplanSegments(room);
  const pad = opts.pad != null ? opts.pad : 450;
  if (!segs.length) return { minX: 0, minY: 0, vbW: 4200, vbH: 2800, segs };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  segs.forEach((sg) => {
    const r = sg.t / 2;
    [[sg.x, sg.y], [sg.ex, sg.ey]].forEach(([px, py]) => {
      minX = Math.min(minX, px - r); maxX = Math.max(maxX, px + r);
      minY = Math.min(minY, py - r); maxY = Math.max(maxY, py + r);
    });
  });
  /* M2.1：柜体可能越出墙面（阳角转角柜），取景必须把它包进来，否则会被裁掉。
   * M2.2：先展开柜体/块，再加 padding —— 否则 pad 不覆盖柜体前缘，选中角手柄会被裁掉一半。 */
  const byId = new Map(segs.map((sg) => [sg.id, sg]));
  const fallback = segs[Number((room && room.activeWallIdx) || 0)] || segs[0];
  const expand = (worldPts) => worldPts.forEach((p) => {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  });
  ((room && room.cabinets) || []).forEach((cb) => {
    const sg = byId.get(cb.wallId) || fallback;
    if (sg) expand(planOutlineWorld(sg, cb));
  });
  ((room && room.blocks) || []).forEach((b) => {
    const sg = byId.get(b.wallId) || fallback;
    if (sg) expand(planRectWorld(sg, b));
  });
  minX -= pad; minY -= pad; maxX += pad; maxY += pad;
  return { minX, minY, vbW: Math.max(800, maxX - minX), vbH: Math.max(800, maxY - minY), segs };
}

/* T 型接头标注（v3.8）：接头刻度 + 「到两边」两个距离。
 * m = { x, y, hostAngle, t（宿主墙厚）, d1（到宿主起点）, d2（到宿主终点） }
 * row：同一面墙上多个接头时错行，避免尺寸线与数字叠在一起。
 * 旋转到宿主墙方向，尺寸线画在墙带外侧（与墙名同侧，但墙名会被推到更外侧）。 */
function tMarkSvg(m, cAccent, cText, strong = false, row = 0) {
  const t = Math.max(40, Number(m.t) || 120);
  const d1 = Math.max(0, Number(m.d1) || 0);
  const d2 = Math.max(0, Number(m.d2) || 0);
  const off = t / 2 + 60;
  const dim = off + 90 + row * 200;
  const fs = strong ? 116 : 104;
  let s = `<g data-tmark="1" data-d1="${Math.round(d1)}" data-d2="${Math.round(d2)}" transform="translate(${r2(m.x)} ${r2(m.y)}) rotate(${r2(Number(m.hostAngle) || 0)})">`;
  /* 接头刻度：一根穿过墙带的短线，标出「接在这里」 */
  s += `<line x1="0" y1="${r2(-off - 40)}" x2="0" y2="${r2(off + 40)}" stroke="${cAccent}" stroke-width="${strong ? 26 : 18}" opacity="0.9"/>`;
  const seg = (x1, x2) => {
    if (Math.abs(x2 - x1) < 30) return '';
    let o = `<line x1="${r2(x1)}" y1="${r2(-dim)}" x2="${r2(x2)}" y2="${r2(-dim)}" stroke="${cAccent}" stroke-width="14" stroke-dasharray="56 40" opacity="0.75"/>`;
    o += `<line x1="${r2(x1)}" y1="${r2(-dim - 44)}" x2="${r2(x1)}" y2="${r2(-dim + 44)}" stroke="${cAccent}" stroke-width="14" opacity="0.75"/>`;
    o += `<line x1="${r2(x2)}" y1="${r2(-dim - 44)}" x2="${r2(x2)}" y2="${r2(-dim + 44)}" stroke="${cAccent}" stroke-width="14" opacity="0.75"/>`;
    return o;
  };
  s += seg(0, -d1);
  s += seg(0, d2);
  const label = (cx, val) => (Math.abs(val) >= 30
    ? `<text x="${r2(cx)}" y="${r2(-dim - 70)}" text-anchor="middle" font-size="${fs}" fill="${cAccent}">${Math.round(val)}</text>`
    : '');
  s += label(-d1 / 2, d1);
  s += label(d2 / 2, d2);
  s += '</g>';
  return s;
}

/* =============================================================
 * M18：平面图门窗洞口
 *   墙带画完后叠加：先用背景色盖掉洞口段的墙带（洞口贯穿墙厚），再画符号：
 *   - 门洞：两侧门垛线 + 门扇（合页在 hinge 侧、向 swing 侧开 90°）+ 虚线开启弧
 *   - 窗洞：窗框（浅蓝玻璃底）+ 中线（三线窗）
 *   data-opening / data-opening-wall 供 Canvas2D 点选与沿墙拖动。
 * ============================================================= */
function drawPlanOpenings(sg, wall, c) {
  const ops = (wall && wall.openings) || [];
  if (!ops.length) return '';
  const t = Math.max(40, Number(sg.t) || 120);
  const sel = c.selOpening && c.selOpening.id ? c.selOpening : null;
  let out = '';
  ops.forEach((op) => {
    const kind = op && op.kind === 'window' ? 'window' : 'door';
    const w = Math.max(10, Number(op.w) || 0);
    const h = Math.max(10, Number(op.h) || 0);
    const opx = Math.max(0, Number(op.x) || 0);
    const cx = sg.x + sg.dx * opx;
    const cy = sg.y + sg.dy * opx;
    const isSel = !!sel && sel.id === op.id && (!sel.wallId || sel.wallId === sg.id);
    const stroke = isSel ? c.cSel : (kind === 'window' ? c.cWin : c.cDoor);
    out += `<g data-opening="${escXml(op.id)}" data-opening-wall="${escXml(sg.id)}" transform="translate(${r2(cx)} ${r2(cy)}) rotate(${r2(sg.angle)})" style="cursor:ew-resize">`;
    /* 挖掉洞口段的墙带 */
    out += `<rect x="0" y="${r2(-t / 2)}" width="${r2(w)}" height="${r2(t)}" fill="${c.cBg}"/>`;
    if (kind === 'door') {
      const sgn = Number(op.swing) < 0 ? -1 : 1;
      const hingeRight = op.hinge === 'right';
      const hx = hingeRight ? w : 0;
      const hy = sgn * (t / 2);
      /* 门垛：洞口两侧的墙端线 */
      out += `<line x1="0" y1="${r2(-t / 2)}" x2="0" y2="${r2(t / 2)}" stroke="${stroke}" stroke-width="14"/>`;
      out += `<line x1="${r2(w)}" y1="${r2(-t / 2)}" x2="${r2(w)}" y2="${r2(t / 2)}" stroke="${stroke}" stroke-width="14"/>`;
      /* 门扇（开启 90° 的直线）+ 开启弧 */
      const tipY = sgn * (t / 2 + w);
      out += `<line x1="${r2(hx)}" y1="${r2(hy)}" x2="${r2(hx)}" y2="${r2(tipY)}" stroke="${stroke}" stroke-width="18" stroke-linecap="round"/>`;
      const sweep = ((!hingeRight) === (sgn > 0)) ? 0 : 1;
      const ex = hingeRight ? 0 : w;
      out += `<path d="M ${r2(hx)} ${r2(tipY)} A ${r2(w)} ${r2(w)} 0 0 ${sweep} ${r2(ex)} ${r2(hy)}" fill="none" stroke="${stroke}" stroke-width="9" stroke-dasharray="46 32" opacity="0.75"/>`;
    } else {
      /* 窗：浅色玻璃 + 窗框 + 中线（三线窗） */
      out += `<rect x="0" y="${r2(-t / 2)}" width="${r2(w)}" height="${r2(t)}" fill="${c.cWinFill}" stroke="${stroke}" stroke-width="12"/>`;
      out += `<line x1="0" y1="0" x2="${r2(w)}" y2="0" stroke="${stroke}" stroke-width="10"/>`;
    }
    /* 加宽命中区（好点、好拖） */
    out += `<rect x="0" y="${r2(-t / 2 - 90)}" width="${r2(w)}" height="${r2(t + 180)}" fill="transparent"/>`;
    /* 标签：门 900×2100 / 窗 1200×1500（贴在墙外侧） */
    out += `<text x="${r2(w / 2)}" y="${r2(-t / 2 - 130)}" text-anchor="middle" font-size="88" fill="${isSel ? c.cSel : c.cText}" style="pointer-events:none">${kind === 'door' ? '门' : '窗'} ${Math.round(w)}×${Math.round(h)}</text>`;
    out += '</g>';
  });
  return out;
}

/* =============================================================
 * M19：平面图的台面带 / 开孔虚线 / 功能位符号
 * 与 3D、导出、报价同一份派生数据（counterRuns / fixtureCutouts）。
 * ============================================================= */
function planPoly(sg, pts, side) {
  return pts.map(([u, v]) => `${r2(planLocalToWorld(sg, 0, u, v, side).x)},${r2(planLocalToWorld(sg, 0, u, v, side).y)}`).join(' ');
}

export function drawPlanFixtures(sg, wall, room, c) {
  if (!wall) return '';
  const conf = normalizeCounter(wall.counter);
  const fxs = Array.isArray(wall.fixtures) ? wall.fixtures : [];
  const wpts = Array.isArray(wall.points) ? wall.points : [];
  if (!conf.on && !fxs.length && !wpts.length) return '';
  const cabinets = (room && room.cabinets) || [];
  const cuts = fixtureCutouts(wall, cabinets);
  const sides = [...new Set([1,
    ...fxs.map((f) => (Number(f.side) < 0 ? -1 : 1)),
    ...wpts.map((p) => (Number(p.side) < 0 ? -1 : 1)),
  ])];
  const sel = c.selFixture && c.selFixture.id ? c.selFixture : null;
  const selPt = c.selPoint && c.selPoint.id ? c.selPoint : null;
  const cCounter = c.dark ? 'rgba(220,214,200,0.30)' : 'rgba(214,203,180,0.46)';
  const cCut = c.dark ? '#F3B36A' : '#B45309';
  const cFx = c.dark ? '#7EA6DC' : '#2563EB';
  let out = '';
  sides.forEach((side) => {
    const runs = conf.on ? counterRuns(wall, cabinets, side) : [];
    runs.forEach((run) => {
      const pts = planPoly(sg, [[run.x1, 0], [run.x2, 0], [run.x2, run.depth], [run.x1, run.depth]], side);
      out += `<polygon data-counter="1" points="${pts}" fill="${cCounter}" stroke="${c.cText}" stroke-width="12" style="pointer-events:none"/>`;
    });
    cuts.filter((k) => k.side === side).forEach((cut) => {
      if (cut.shape === 'circle') {
        const mid = planLocalToWorld(sg, 0, cut.x + cut.w / 2, cut.y + cut.h / 2, side);
        out += `<circle data-cutout="${escXml(cut.id)}" data-cut-shape="circle" cx="${r2(mid.x)}" cy="${r2(mid.y)}" r="${r2(Math.min(cut.w, cut.h) / 2)}" fill="none" stroke="${cCut}" stroke-width="16" stroke-dasharray="60 40" style="pointer-events:none"/>`;
        return;
      }
      const pts = planPoly(sg, [[cut.x, cut.y], [cut.x + cut.w, cut.y], [cut.x + cut.w, cut.y + cut.h], [cut.x, cut.y + cut.h]], side);
      out += `<polygon data-cutout="${escXml(cut.id)}" points="${pts}" fill="none" stroke="${cCut}" stroke-width="16" stroke-dasharray="60 40" style="pointer-events:none"/>`;
    });
    fxs.filter((f) => (Number(f.side) < 0 ? -1 : 1) === side).forEach((fx) => {
      const sp = fixtureSpec(fx);
      const d = Math.min(sp.body ? sp.body.d : 550, 700);
      const isSel = !!sel && sel.id === fx.id && (!sel.wallId || sel.wallId === sg.id);
      const pts = planPoly(sg, [[fx.x, 0], [fx.x + fx.w, 0], [fx.x + fx.w, d], [fx.x, d]], side);
      const mid = planLocalToWorld(sg, 0, fx.x + fx.w / 2, d / 2, side);
      out += `<g data-fixture="${escXml(fx.id)}" data-fixture-wall="${escXml(sg.id)}" style="cursor:pointer">`;
      out += `<polygon points="${pts}" fill="${isSel ? 'rgba(37,99,235,0.20)' : 'rgba(37,99,235,0.08)'}" stroke="${isSel ? c.cSel : cFx}" stroke-width="${isSel ? 26 : 14}" stroke-dasharray="70 44"/>`;
      out += `<text x="${r2(mid.x)}" y="${r2(mid.y + 30)}" text-anchor="middle" font-size="86" fill="${isSel ? c.cSel : cFx}" style="pointer-events:none">${escXml(fixtureName(fx))}</text>`;
      out += '</g>';
    });
  });
  /* P1：水电点位符号（画在墙内表面线上：小圆 + 类型字） */
  wpts.forEach((pt) => {
    const side = Number(pt.side) < 0 ? -1 : 1;
    const mid = planLocalToWorld(sg, 0, Number(pt.x) || 0, 0, side);
    const ty = POINT_TYPES[pt.type] || POINT_TYPES.socket10;
    const isSel = !!selPt && selPt.id === pt.id && (!selPt.wallId || selPt.wallId === sg.id);
    out += `<g data-point="${escXml(pt.id)}" data-point-wall="${escXml(sg.id)}" style="cursor:ew-resize">`;
    out += `<circle cx="${r2(mid.x)}" cy="${r2(mid.y)}" r="${isSel ? 140 : 110}" fill="${isSel ? c.cSel : ty.color}" stroke="#ffffff" stroke-width="${isSel ? 34 : 18}"/>`;
    out += `<text x="${r2(mid.x)}" y="${r2(mid.y + 36)}" text-anchor="middle" font-size="${ty.short.length > 2 ? 78 : 100}" fill="#ffffff" font-weight="700" style="pointer-events:none">${escXml(ty.short)}</text>`;
    out += '</g>';
  });
  return out;
}

export function renderFloorplanSVG(room, theme, selection, styleIdx, opts = {}) {
  const dark = theme === 'dark';
  const cBg = dark ? '#1f2126' : '#f6f7f9';
  const cGrid = dark ? '#2c2f36' : '#e7e9ee';
  const cWall = dark ? '#8b9099' : '#b4b9c2';
  const cWallActive = dark ? '#5b6270' : '#8b9099';
  const cCab = dark ? '#2a2c31' : '#ffffff';
  const cCabLine = dark ? '#6b6e76' : '#909399';
  const cText = dark ? '#9aa0a8' : '#6b7280';
  const cSel = SELECT_COLOR;
  const planRoom = room || {};
  /* M3/M4：opts.vp = 冻结的取景（拖墙/拖柜期间由 Canvas2D 传入）。
   * 拖拽时**只冻结视口尺寸**（缩放不跳），几何/墙段永远取实时数据 ——
   * 否则墙在拖拽中不会跟着变长（M3 首版把 segs 一起冻住，实测看不到伸缩）。 */
  const live = floorplanViewport(planRoom, opts);
  const view = opts.vp && opts.vp.vbW > 0 ? opts.vp : live;
  const { minX, minY, vbW, vbH } = view;
  const segs = live.segs;
  const byId = new Map(segs.map((sg) => [sg.id, sg]));
  const wallById = new Map(((planRoom && planRoom.walls) || []).map((w) => [w.id, w]));
  const openingColors = {
    cBg,
    cText,
    cSel,
    dark,
    selFixture: selection && selection.type === 'fixture' ? { id: selection.id, wallId: selection.wallId } : null,
    selPoint: selection && selection.type === 'point' ? { id: selection.id, wallId: selection.wallId } : null,
    cWin: dark ? '#7FB0E0' : '#4F86B8',
    cWinFill: dark ? 'rgba(90,140,190,0.26)' : 'rgba(150,190,225,0.34)',
    cDoor: dark ? '#C9A36B' : '#8A6A3A',
    selOpening: selection && selection.type === 'opening' ? { id: selection.id, wallId: selection.wallId } : null,
  };
  const activeSeg = segs[planRoom.activeWallIdx || 0] || segs[0];
  const activeId = activeSeg ? activeSeg.id : null;
  const selWallId = selection && selection.type === 'wall' ? selection.wallId : null;
  const selCabId = selection && selection.type === 'cabinet' ? selection.id : null;
  /* M2.3：手柄大小随缩放走（组件按 1/zoom 传入），保证不同缩放下屏幕尺寸一致 */
  const handleR = Math.max(30, Math.min(170, Math.round(Number(opts.handleR) || 120)));
  const handleStroke = Math.max(10, Math.round(handleR / 4.5));

  let s = `<svg width="${r2(vbW)}" height="${r2(vbH)}" viewBox="${r2(minX)} ${r2(minY)} ${r2(vbW)} ${r2(vbH)}" xmlns="http://www.w3.org/2000/svg">`;
  s += `<defs><pattern id="p-plan-grid" width="1000" height="1000" patternUnits="userSpaceOnUse" x="${r2(minX)}" y="${r2(minY)}"><path d="M 1000 0 L 0 0 0 1000" fill="none" stroke="${cGrid}" stroke-width="8"/></pattern></defs>`;
  s += `<rect x="${r2(minX)}" y="${r2(minY)}" width="${r2(vbW)}" height="${r2(vbH)}" fill="${cBg}"/>`;
  if (opts.grid !== false) s += `<rect x="${r2(minX)}" y="${r2(minY)}" width="${r2(vbW)}" height="${r2(vbH)}" fill="url(#p-plan-grid)"/>`;

  /* ---- 闭合区域：墙段首尾相接成环 → 填充浅色地面（表示空间已闭合） ---- */
  let loops = [];
  try {
    loops = findClosedLoops(segs);
  } catch (e) {
    loops = [];
  }
  loops.forEach((lp) => {
    const pts = lp.points.map((p) => `${r2(p.x)},${r2(p.y)}`).join(' ');
    s += `<polygon data-loop="1" points="${pts}" fill="${dark ? 'rgba(37,99,235,0.10)' : 'rgba(37,99,235,0.06)'}" stroke="${dark ? 'rgba(126,166,220,0.55)' : 'rgba(37,99,235,0.25)'}" stroke-width="14" stroke-dasharray="60 40"/>`;
  });

  /* ---- 柜体（平面 footprint 轮廓）/ 预留块俯视 ---- */
  (planRoom.cabinets || []).forEach((cb) => {
    const sg = byId.get(cb.wallId) || activeSeg;
    if (!sg) return;
    const world = planOutlineWorld(sg, cb);
    const pts = world.map((p) => `${r2(p.x)},${r2(p.y)}`).join(' ');
    const xs = world.map((p) => p.x);
    const ys = world.map((p) => p.y);
    const sel = selCabId === cb.id;
    s += `<g data-cab="${escXml(cb.id)}">`;
    s += `<polygon points="${pts}" fill="${cCab}" fill-opacity="${cb.hidden ? 0.35 : 0.95}" stroke="${sel ? cSel : cCabLine}" stroke-width="${sel ? 60 : 18}"/>`;
    const rotDeg = ((Math.round(Number(cb.rotation) || 0) % 360) + 360) % 360;
    const cabLabel = rotDeg ? `${cb.name || ''} ↻${rotDeg}°` : (cb.name || '');
    s += `<text x="${r2((Math.min(...xs) + Math.max(...xs)) / 2)}" y="${r2((Math.min(...ys) + Math.max(...ys)) / 2 + 34)}" text-anchor="middle" font-size="96" fill="${sel ? cSel : cText}" style="pointer-events:none">${escXml(cabLabel)}</text>`;
    /* M2.2：选中柜体 → 平面图里直接拖「前侧两角」做圆角（贴墙侧 tl/tr 由 store 拒绝） */
    if (sel) {
      const along0 = Number(cb.x) || 0;
      const cw = Number(cb.w) || 0;
      const cd = Number(cb.d) || 0;
      const cornerWorld = (u, v) => cabPlanWorld(sg, cb, along0, u, v);
      const cr = (cb.cornerR && typeof cb.cornerR === 'object') ? cb.cornerR : {};
      [['br', cw, cd], ['bl', 0, cd]].forEach(([id, u, v]) => {
        const cp = cornerWorld(u, v);
        s += `<circle data-cab="${escXml(cb.id)}" data-cab-corner="${id}" cx="${r2(cp.x)}" cy="${r2(cp.y)}" r="${Math.round(handleR * 0.85)}" fill="${cr[id] > 0 ? cSel : '#ffffff'}" stroke="${cSel}" stroke-width="${Math.max(8, Math.round(handleR / 5))}" style="cursor:grab"/>`;
      });
    }
    s += `</g>`;
  });
  (planRoom.blocks || []).forEach((b) => {
    const sg = byId.get(b.wallId) || activeSeg;
    if (!sg) return;
    const bSide = Number(b.side) < 0 ? -1 : 1;
    const pts = planFootprint(sg, Number(b.x) || 0, Math.max(1, Number(b.w) || 0), Math.max(1, Number(b.d) || 600), 0, bSide);
    s += `<g data-cab="${escXml(b.id)}"><polygon points="${pts}" fill="none" stroke="${cCabLine}" stroke-width="18" stroke-dasharray="90 60" opacity="${b.hidden ? 0.35 : 0.8}"/>`;
    const bOff = 300 * bSide;
    const cx = sg.x + sg.dx * ((Number(b.x) || 0) + (Number(b.w) || 0) / 2) - sg.dy * (sg.t / 2 + bOff);
    const cy = sg.y + sg.dy * ((Number(b.x) || 0) + (Number(b.w) || 0) / 2) + sg.dx * (sg.t / 2 + bOff);
    s += `<text x="${r2(cx)}" y="${r2(cy + 34)}" text-anchor="middle" font-size="88" fill="${cText}" style="pointer-events:none">预留</text></g>`;
  });

  /* ---- 墙段（线宽 = 墙厚；选中蓝 / 活动墙深色；端点手柄只给活动/选中墙） ---- */
  /* v3.8：T 型接头（端点落在别的墙中段）→ 标出「端点到两边的距离」。
   * 先按宿主墙分组，同一面墙上的多个接头「错行」，墙名再被推到更外侧，三者不打架。 */
  const tmarks = Array.isArray(opts.tMarks) ? opts.tMarks : wallTJoints(planRoom.walls || []);
  const trowOf = new Map();          /* `${wallId}#${k}` → row 序号 */
  const tcountOf = new Map();        /* hostId → 该墙上的接头数 */
  tmarks.forEach((m) => {
    const k = tcountOf.get(m.hostId) || 0;
    tcountOf.set(m.hostId, k + 1);
    trowOf.set(m, k);
  });
  const labelLift = (hostId) => (tcountOf.get(hostId) || 0) * 200;

  segs.forEach((sg) => {
    const isActive = sg.id === activeId;
    const isSel = sg.id === selWallId;
    const stroke = isSel ? cSel : (isActive ? cWallActive : cWall);
    s += `<g data-wall="${escXml(sg.id)}">`;
    /* 可见墙带 = 中心线真长裁掉两端接头（对方墙厚/2）→ 首尾贴合、不交叉 */
    s += `<line x1="${r2(sg.sx)}" y1="${r2(sg.sy)}" x2="${r2(sg.vx)}" y2="${r2(sg.vy)}" stroke="${stroke}" stroke-width="${r2(sg.t)}" stroke-linecap="butt" opacity="${isActive || isSel ? 1 : 0.85}"/>`;
    /* 透明加宽命中层：让墙好点（视觉不失真；保持全长以便在角部附近抓墙） */
    s += `<line x1="${r2(sg.x)}" y1="${r2(sg.y)}" x2="${r2(sg.ex)}" y2="${r2(sg.ey)}" stroke="transparent" stroke-width="${r2(sg.t + 260)}" style="cursor:pointer"/>`;
    /* 墙名 + 长度（沿墙方向排，放在墙外侧；位置取可见段中点）
     * 正在拖拽的那面墙不画这条 —— 它有自己的实时尺寸线 + 气泡，两条叠在一起会打架 */
    const draggingThis = opts.dragWall && opts.dragWall.id === sg.id;
    if (!draggingThis) {
      const mx = (sg.sx + sg.vx) / 2;
      const my = (sg.sy + sg.vy) / 2;
      /* M18：墙上有洞口时再抬高 240，避免和洞口标签（-t/2-130）叠字 */
      const rawWall = wallById.get(sg.id);
      const opLift = ((rawWall && rawWall.openings) || []).length ? 240 : 0;
      s += `<text transform="translate(${r2(mx)} ${r2(my)}) rotate(${r2(sg.angle)})" x="0" y="${r2(-sg.t / 2 - 90 - labelLift(sg.id) - opLift)}" text-anchor="middle" font-size="112" fill="${isSel ? cSel : cText}" style="pointer-events:none">${escXml(sg.name)} · ${Math.round(sg.len)}</text>`;
    }
    if (isActive || isSel) {
      s += `<circle data-wall="${escXml(sg.id)}" data-wall-end="start" cx="${r2(sg.x)}" cy="${r2(sg.y)}" r="${handleR}" fill="${cSel}" stroke="#ffffff" stroke-width="${handleStroke}" style="cursor:grab"/>`;
      s += `<circle data-wall="${escXml(sg.id)}" data-wall-end="end" cx="${r2(sg.ex)}" cy="${r2(sg.ey)}" r="${handleR}" fill="${cSel}" stroke="#ffffff" stroke-width="${handleStroke}" style="cursor:grab"/>`;
    }
    s += `</g>`;
  });

  /* M18：门窗洞口画在墙带之上（透明加宽命中线已被洞口组盖住） */
  segs.forEach((sg) => {
    const raw = wallById.get(sg.id);
    if (raw) s += drawPlanOpenings(sg, raw, openingColors);
  });
  /* M19：台面带 + 开孔虚线 + 功能位符号（画在最上层，功能位可点选） */
  segs.forEach((sg) => {
    const raw = wallById.get(sg.id);
    if (raw) s += drawPlanFixtures(sg, raw, planRoom, openingColors);
  });

  if (tmarks.length) {
    s += '<g data-tjoint="1" style="pointer-events:none">';
    tmarks.forEach((m) => { s += tMarkSvg(m, cSel, cText, false, trowOf.get(m) || 0); });
    s += '</g>';
  }

  /* 拖拽中的墙体：实时尺寸线 + 长度气泡（让「伸缩」在拖动过程中就看得见） */
  const dw = opts.dragWall;
  if (dw && dw.id) {
    const sg = segs.find((k) => k.id === dw.id);
    if (sg && sg.vlen > 0) {
      const h = sg.vlen / 2;
      const my = -sg.t / 2 - 150;
      const cx = (sg.sx + sg.vx) / 2;
      const cy = (sg.sy + sg.vy) / 2;
      const tx = String(Math.round(sg.len));
      s += `<g transform="translate(${r2(cx)} ${r2(cy)}) rotate(${r2(sg.angle)})" style="pointer-events:none">`;
      s += `<line x1="${r2(-h)}" y1="${r2(my)}" x2="${r2(h)}" y2="${r2(my)}" stroke="${cSel}" stroke-width="16" stroke-dasharray="70 50"/>`;
      s += `<line x1="${r2(-h)}" y1="${r2(my - 70)}" x2="${r2(-h)}" y2="${r2(my + 70)}" stroke="${cSel}" stroke-width="16"/>`;
      s += `<line x1="${r2(h)}" y1="${r2(my - 70)}" x2="${r2(h)}" y2="${r2(my + 70)}" stroke="${cSel}" stroke-width="16"/>`;
      const bw = Math.max(360, tx.length * 78 + 90);
      s += `<rect x="${r2(-bw / 2)}" y="${r2(my - 210)}" width="${r2(bw)}" height="170" rx="26" fill="${cSel}" opacity="0.96"/>`;
      s += `<text x="0" y="${r2(my - 88)}" text-anchor="middle" font-size="128" fill="#ffffff" style="pointer-events:none">${tx}</text>`;
      s += `</g>`;
    }
  }

  /* 画墙草稿（v3.8）：从起点拖到当前指针 —— 虚线墙带 + 长度/角度气泡。
   * opts.draftWall = { x1,y1,x2,y2, t, snap1, snap2 }
   *   snap1/snap2：起点/终点吸附到的宿主墙（用于画「到两边的距离」） */
  const df = opts.draftWall;
  if (df && Number.isFinite(df.x1) && Number.isFinite(df.x2)) {
    const ddx = df.x2 - df.x1;
    const ddy = df.y2 - df.y1;
    const L = Math.hypot(ddx, ddy);
    const ang = (Math.atan2(ddy, ddx) * 180) / Math.PI;
    const t = Math.max(40, Number(df.t) || 120);
    s += '<g data-wall-draft="1" style="pointer-events:none">';
    if (L > 1) {
      s += `<line x1="${r2(df.x1)}" y1="${r2(df.y1)}" x2="${r2(df.x2)}" y2="${r2(df.y2)}" stroke="${cSel}" stroke-width="${r2(t)}" stroke-linecap="butt" opacity="0.32"/>`;
      s += `<line x1="${r2(df.x1)}" y1="${r2(df.y1)}" x2="${r2(df.x2)}" y2="${r2(df.y2)}" stroke="${cSel}" stroke-width="${r2(t)}" stroke-dasharray="90 70" fill="none" opacity="0.9"/>`;
      const cx = (df.x1 + df.x2) / 2;
      const cy = (df.y1 + df.y2) / 2;
      const tx = `${Math.round(L)}`;
      const bw = Math.max(300, tx.length * 78 + 90);
      const off = -t / 2 - 190;
      s += `<g transform="translate(${r2(cx)} ${r2(cy)}) rotate(${r2(ang)})">`;
      s += `<rect x="${r2(-bw / 2)}" y="${r2(off - 20)}" width="${r2(bw)}" height="170" rx="26" fill="${cSel}" opacity="0.96"/>`;
      s += `<text x="${r2(0)}" y="${r2(off + 102)}" text-anchor="middle" font-size="128" fill="#ffffff">${tx}</text>`;
      s += '</g>';
    }
    [[df.x1, df.y1], [df.x2, df.y2]].forEach(([px, py]) => {
      s += `<circle cx="${r2(px)}" cy="${r2(py)}" r="${r2(handleR * 0.8)}" fill="${cSel}" stroke="#ffffff" stroke-width="${handleStroke}"/>`;
    });
    /* 端点落在宿主墙中段 → 立刻显示「到两边的距离」（错一行，避开墙名） */
    [df.snap1, df.snap2].forEach((sn) => {
      if (!sn || sn.kind !== 'line' || !sn.mid) return;
      s += tMarkSvg({
        x: sn.x, y: sn.y, hostAngle: sn.hostAngle != null ? sn.hostAngle : 0,
        t: sn.t || t, d1: sn.d1, d2: sn.d2,
      }, cSel, cText, true, 1);
    });
    s += '</g>';
  }

  s += `</svg>`;
  return s;
}

/* 迷你平面图（画布左上角 HUD）：只画墙线，活动/选中墙用功能蓝高亮 */
export function renderMiniPlanSVG(room, opts = {}) {
  const vp = floorplanViewport(room, { pad: 260 });
  const { minX, minY, vbW, vbH, segs } = vp;
  const activeId = opts.activeWallId || null;
  const selId = opts.selectedWallId || null;
  const hi = '#2563EB';
  const lo = '#6b7280';
  const stroke = (sg) => ({ color: (sg.id === selId || sg.id === activeId) ? hi : lo, w: Math.max(sg.t, vbW / 90) });
  let s = `<svg width="100%" height="100%" viewBox="${r2(minX)} ${r2(minY)} ${r2(vbW)} ${r2(vbH)}" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">`;
  segs.forEach((sg) => {
    const st = stroke(sg);
    s += `<line x1="${r2(sg.x)}" y1="${r2(sg.y)}" x2="${r2(sg.ex)}" y2="${r2(sg.ey)}" stroke="${st.color}" stroke-width="${r2(st.w)}" stroke-linecap="round" opacity="${st.color === hi ? 1 : 0.7}"/>`;
    /* 转角补圆，避免 L 角缺口 */
  });
  segs.forEach((a) => {
    segs.forEach((b) => {
      if (a === b) return;
      if (Math.hypot(a.ex - b.x, a.ey - b.y) <= 2) {
        s += `<circle cx="${r2(a.ex)}" cy="${r2(a.ey)}" r="${r2(a.t / 2)}" fill="${(a.id === activeId || b.id === activeId || a.id === selId || b.id === selId) ? hi : lo}"/>`;
      }
    });
  });
  s += `</svg>`;
  return s;
}
