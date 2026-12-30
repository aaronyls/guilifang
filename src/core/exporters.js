/* =============================================================
 * 导出：效果图 / 带标尺三视图 / 2D 立面图 / 工程文件 / 设计师交付图
 * ============================================================= */
import { buildDefs, matFill, matStroke, shade } from '../utils/color.js';
import { MATERIALS } from '../data/index.js';
import { cabinetDividerSegments, bodyOf, plinthOf, shelfTypeOf, railsOf } from './cabinet.js';
import { backThickness } from './parts.js';
import { S, PAD } from './constants.js';
import { drawCabinetPlain, floorplanViewport } from './render2d.js';
/* M9：平面几何唯一实现（与 2D 平面图 / 投影面积同源） */
import { planOutlineWorld, planRectWorld, planWallEdge } from './planGeom.js';
/* M19：台面开孔图与 2D/3D 用同一套台面派生 / 开孔数据 */
import { counterRuns, fixtureCutouts } from './fixtures.js';
/* P1 / M25：水电点位图图例 */
import { POINT_TYPES } from '../data/points.js';
/* 工程文件的 schema 版本只有 persist.js 一个真相源：
 * 导出侧硬编码会导致「导出 schema:2 → 再导入被旧迁移逻辑重建 walls」的数据丢失。 */
import { SCHEMA } from './persist.js';

/* ---------- 下载 ---------- */
export function downloadDataUrl(dataUrl, filename) {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function downloadText(text, filename, mime = 'application/json;charset=utf-8') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  downloadDataUrl(url, filename);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

/* ---------- 工程文件 ---------- */
export function buildProjectJSON(store) {
  return JSON.stringify({
    app: 'guilifang',
    /* schema 引用持久化侧常量（SCHEMA 3 = 多墙体 / 异形柜） */
    schema: SCHEMA,
    /* savedAt 与 persist 的 num() 归一化口径一致（毫秒时间戳；ISO 字符串会被归零） */
    savedAt: Date.now(),
    theme: store.theme,
    styleIdx: store.styleIdx,
    currentCanvas: store.currentCanvas,
    /* 以下三项之前没导出 → 工程文件往返会丢「留空默认值 / 柜体、柜门板材类型」 */
    defaults: store.defaults,
    boardBody: store.boardBody,
    boardDoor: store.boardDoor,
    boardPrices: store.boardPrices || {},
    /* M27：报价计价方式（net 板件净面积 / projection 投影面积） */
    pricingMode: store.pricingMode || 'net',
    canvases: store.canvases,
  }, null, 2);
}

/* ---------- SVG → PNG ---------- */
export function svgToPngDataUrl(svg, scale = 2) {
  return new Promise((resolve, reject) => {
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width || 1000;
        const h = img.naturalHeight || img.height || 700;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(w * scale);
        canvas.height = Math.round(h * scale);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/png'));
      } catch (err) { reject(err); }
    };
    img.onerror = (err) => { URL.revokeObjectURL(url); reject(err); };
    img.src = url;
  });
}

/* ---------- 标注元素 ---------- */
const INK = '#333333';
const INK2 = '#666666';
const SOFT = '#9aa0a8';

/* CAD 式标注：界线（细）+ 尺寸线 + 45° 斜短线 + 文字白描边压住线条 */
const DIM_TICK = (x, y, c) => `<path d="M${(x - 2.2).toFixed(1)} ${(y + 2.2).toFixed(1)}L${(x + 2.2).toFixed(1)} ${(y - 2.2).toFixed(1)}" stroke="${c}" stroke-width="0.9"/>`;
const DIM_TEXT = (x, y, label, rotate = null) =>
  `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" font-size="9.5" fill="${INK}" stroke="#ffffff" stroke-width="2.6" paint-order="stroke"${rotate ? ` transform="rotate(-90 ${x.toFixed(1)} ${y.toFixed(1)})"` : ''}>${label}</text>`;

function dimH(x1, x2, y, label, color = INK2, opt = {}) {
  if (Math.abs(x2 - x1) < 3) return '';
  const wy = opt.witnessFrom != null ? opt.witnessFrom : y - 10;
  return `<g>
    <line x1="${x1.toFixed(1)}" y1="${wy.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${(y + 3).toFixed(1)}" stroke="${SOFT}" stroke-width="0.4"/>
    <line x1="${x2.toFixed(1)}" y1="${wy.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${(y + 3).toFixed(1)}" stroke="${SOFT}" stroke-width="0.4"/>
    <line x1="${x1.toFixed(1)}" y1="${y.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${color}" stroke-width="0.7"/>
    ${DIM_TICK(x1, y, color)}${DIM_TICK(x2, y, color)}
    ${DIM_TEXT((x1 + x2) / 2, y - 4, label)}
  </g>`;
}

function dimV(x, y1, y2, label, color = INK2, opt = {}) {
  if (Math.abs(y2 - y1) < 3) return '';
  const wx = opt.witnessFrom != null ? opt.witnessFrom : x - 10;
  const my = (y1 + y2) / 2;
  return `<g>
    <line x1="${wx.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${(x + 3).toFixed(1)}" y2="${y1.toFixed(1)}" stroke="${SOFT}" stroke-width="0.4"/>
    <line x1="${wx.toFixed(1)}" y1="${y2.toFixed(1)}" x2="${(x + 3).toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${SOFT}" stroke-width="0.4"/>
    <line x1="${x.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${color}" stroke-width="0.7"/>
    ${DIM_TICK(x, y1, color)}${DIM_TICK(x, y2, color)}
    ${DIM_TEXT(x - 5, my, label, true)}
  </g>`;
}

/* 尺寸链：一串分段尺寸，共用一条尺寸线（CAD 立面最常用的标注方式） */
function dimChainH(edges, y, labels, opt = {}) {
  if (!edges || edges.length < 2) return '';
  let s = '';
  const wy = opt.witnessFrom != null ? opt.witnessFrom : y - 8;
  const first = edges[0], last = edges[edges.length - 1];
  s += `<line x1="${first.toFixed(1)}" y1="${wy.toFixed(1)}" x2="${first.toFixed(1)}" y2="${(y + 3).toFixed(1)}" stroke="${SOFT}" stroke-width="0.4"/>`;
  s += `<line x1="${last.toFixed(1)}" y1="${wy.toFixed(1)}" x2="${last.toFixed(1)}" y2="${(y + 3).toFixed(1)}" stroke="${SOFT}" stroke-width="0.4"/>`;
  s += `<line x1="${first.toFixed(1)}" y1="${y.toFixed(1)}" x2="${last.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${INK2}" stroke-width="0.7"/>`;
  edges.forEach((x) => { s += DIM_TICK(x, y, INK2); });
  for (let i = 0; i < edges.length - 1; i++) {
    const a = edges[i], b = edges[i + 1];
    const lab = labels && labels[i] != null ? labels[i] : Math.round(b - a);
    if (b - a < 11 || lab === '') continue;
    s += DIM_TEXT((a + b) / 2, y - 4, lab);
  }
  return s;
}

function dimChainV(x, edges, labels, opt = {}) {
  if (!edges || edges.length < 2) return '';
  const right = opt.side === 'right';
  const dx = right ? -3 : 3;
  const wx = opt.witnessFrom != null ? opt.witnessFrom : x + (right ? 8 : -8);
  const tx = x + (right ? 5 : -5);
  let s = '';
  const first = edges[0], last = edges[edges.length - 1];
  s += `<line x1="${wx.toFixed(1)}" y1="${first.toFixed(1)}" x2="${(x + dx).toFixed(1)}" y2="${first.toFixed(1)}" stroke="${SOFT}" stroke-width="0.4"/>`;
  s += `<line x1="${wx.toFixed(1)}" y1="${last.toFixed(1)}" x2="${(x + dx).toFixed(1)}" y2="${last.toFixed(1)}" stroke="${SOFT}" stroke-width="0.4"/>`;
  s += `<line x1="${x.toFixed(1)}" y1="${first.toFixed(1)}" x2="${x.toFixed(1)}" y2="${last.toFixed(1)}" stroke="${INK2}" stroke-width="0.7"/>`;
  edges.forEach((y) => { s += DIM_TICK(x, y, INK2); });
  for (let i = 0; i < edges.length - 1; i++) {
    const a = edges[i], b = edges[i + 1];
    const lab = labels && labels[i] != null ? labels[i] : Math.round(b - a);
    if (b - a < 11 || lab === '') continue;
    s += DIM_TEXT(tx, (a + b) / 2, lab, true);
  }
  return s;
}

/* 标尺：刻度尺 + 数字（每 step mm 一格，每 5 格加长） */
function rulerH(x0, y, pxPerMm, mmLen, step) {
  let s = `<line x1="${x0}" y1="${y}" x2="${x0 + mmLen * pxPerMm}" y2="${y}" stroke="${SOFT}" stroke-width="0.8"/>`;
  for (let mm = 0; mm <= mmLen; mm += step) {
    const x = x0 + mm * pxPerMm;
    const big = Math.round(mm / step) % 2 === 0;
    s += `<line x1="${x}" y1="${y}" x2="${x}" y2="${y + (big ? 7 : 4)}" stroke="${SOFT}" stroke-width="0.8"/>`;
    if (big) s += `<text x="${x}" y="${y + 18}" text-anchor="middle" font-size="9" fill="${SOFT}">${mm}</text>`;
  }
  return s;
}

function rulerV(x, y0, pxPerMm, mmLen, step) {
  let s = `<line x1="${x}" y1="${y0}" x2="${x}" y2="${y0 + mmLen * pxPerMm}" stroke="${SOFT}" stroke-width="0.8"/>`;
  for (let mm = 0; mm <= mmLen; mm += step) {
    const y = y0 + mm * pxPerMm;
    const big = Math.round(mm / step) % 2 === 0;
    s += `<line x1="${x}" y1="${y}" x2="${x - (big ? 7 : 4)}" y2="${y}" stroke="${SOFT}" stroke-width="0.8"/>`;
    if (big) s += `<text x="${x - 10}" y="${y + 3}" text-anchor="end" font-size="9" fill="${SOFT}">${mm}</text>`;
  }
  return s;
}

function cellFill(c) {
  if (c.type === 'open') {
    const mm = MATERIALS[c.mat] || MATERIALS.cream;
    return shade(mm.base || mm.color || '#dddddd', 4);
  }
  return matFill(c.mat);
}

/* ---------- 带标尺三视图 ---------- */
const GAP_FILL = '#f2f3f5';
const GAP_LINE = '#b3b8c0';

/* 留空带（斜纹 + 文字），用于正视图与侧视图 */
function gapBand(x, y, w, h, label) {
  if (h < 0.6) return '';
  let s = `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="${GAP_FILL}" stroke="${GAP_LINE}" stroke-width="0.6" stroke-dasharray="3 2"/>`;
  const fs = 8;
  if (h >= 9) {
    s += `<text x="${(x + w / 2).toFixed(1)}" y="${(y + h / 2 + 3).toFixed(1)}" text-anchor="middle" font-size="${fs}" fill="${INK2}">${label}</text>`;
  } else if (w > 46) {
    s += `<text x="${(x + 4).toFixed(1)}" y="${(y - 2).toFixed(1)}" font-size="${fs}" fill="${SOFT}">${label}</text>`;
  }
  return s;
}

/* 收口件（顶封板 / 踢脚板 / 侧封板）：实板，替代该段留空 */
function sealRect(x, y, w, h, label, fill = '#dfe3e8') {
  if (h < 0.5 || w < 0.5) return '';
  let s = `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="${fill}" stroke="${INK2}" stroke-width="0.5"/>`;
  if (h >= 8) {
    s += `<text x="${(x + w / 2).toFixed(1)}" y="${(y + h / 2 + 3).toFixed(1)}" text-anchor="middle" font-size="8" fill="${INK}">${label}</text>`;
  }
  return s;
}

/* 按留空 + 收口方式画「顶留空」或「底留空」那一段 */
function gapOrSeal(x, y, w, h, label, mode) {
  if (mode === 'board' || mode === 'kick') return sealRect(x, y, w, h, label);
  if (mode === 'shadow') return `<rect x="${(x + 2).toFixed(1)}" y="${y.toFixed(1)}" width="${(w - 4).toFixed(1)}" height="${Math.min(7, h).toFixed(1)}" fill="#3a3d44"/>`;
  return gapBand(x, y, w, h, label);
}

/**
 * 带标尺施工三视图
 * @param {object} wall
 * @param {number} styleIdx
 * @param {{showDoors?:boolean, cellDims?:boolean}} [opts]
 *   showDoors=true（默认）：立面含柜门（门板填充 + 开向对角线）；
 *   showDoors=false：无柜门版 —— 门板 / 抽面位置画成浅色空位，直接暴露内部格局，
 *   与含门版配套交付，方便设计师同时核对门板排布与内部结构。
 *   cellDims=true（默认）：正视图每格中心标注「净 宽×高」。
 */
export function buildThreeViewSVG(wall, styleIdx = 0, opts = {}) {
  const showDoors = opts.showDoors !== false;
  const showCellDims = opts.cellDims !== false;
  const variantName = showDoors ? '含柜门' : '无柜门';
  const pad = 36;
  const k = Math.min(0.17, 1180 / Math.max(wall.w, wall.h, 1)); // px per mm
  const FW = wall.w * k;
  const FH = wall.h * k;
  const maxDepth = Math.max(600, ...wall.cabinets.map((c) => c.d || 600));
  const DP = maxDepth * k;

  const fx = pad + 98;
  const fy = pad + 96;
  const tx = fx;
  const ty = fy + FH + 104;
  const sx = fx + FW + 132;
  const sy = fy;

  const W = Math.max(sx + DP + 70, tx + FW + 60) + pad;
  const H = ty + DP + 96 + pad;

  const rulerStep = wall.w > 4000 ? 500 : 250;

  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(W)}" height="${Math.round(H)}" viewBox="0 0 ${Math.round(W)} ${Math.round(H)}">`;
  s += buildDefs('#f0f2f5');
  s += `<style>
    text{font-family:"Microsoft YaHei","PingFang SC",Arial,sans-serif}
    .ttl{font-size:13px;font-weight:700;fill:${INK}}
    .sub{font-size:10px;fill:${SOFT}}
  </style>`;
  s += `<rect x="0" y="0" width="${Math.round(W)}" height="${Math.round(H)}" fill="#ffffff"/>`;
  s += `<rect x="10" y="10" width="${Math.round(W) - 20}" height="${Math.round(H) - 20}" fill="none" stroke="#dcdfe6" stroke-width="1"/>`;
  s += `<text class="ttl" x="${pad}" y="${pad + 14}">柜立方 CabiCube · 施工三视图 · ${variantName}（单位：mm）</text>`;
  s += `<text class="sub" x="${Math.round(W) - pad}" y="${pad + 14}" text-anchor="end">${showDoors ? '' : '无柜门版：门板 / 抽面位置为浅色空位，暴露内部格局 ｜ '}墙宽 ${wall.w} × 墙高 ${wall.h} ｜ 图比 1:${Math.round(1 / k)} ｜ 灰色斜纹 = 留空，实板 = 封板 / 踢脚板</text>`;

  /* ===== 正视图 ===== */
  s += `<text class="ttl" x="${fx}" y="${fy - 46}">正视图（立面 · ${variantName}）</text>`;
  s += `<rect x="${fx}" y="${fy}" width="${FW}" height="${FH}" fill="#fafbfc" stroke="#c2c7cf" stroke-width="1" stroke-dasharray="4 3"/>`;
  wall.cabinets.forEach((cb) => {
    if (cb.hidden) return;
    const body = bodyOf(cb);
    const x = fx + cb.x * k;
    const y = fy + cb.y * k;
    const w = cb.w * k;
    const by = y + body.top * k;
    const bh = body.oh * k;

    if (body.top || body.bottom) {
      s += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${(cb.h * k).toFixed(1)}" fill="none" stroke="${SOFT}" stroke-width="0.6" stroke-dasharray="4 3"/>`;
    }
    /* 侧封板：贴在轮廓左右外沿 */
    const fL = Math.max(0, Number(cb.specs && cb.specs.fillL) || 0) * k;
    const fR = Math.max(0, Number(cb.specs && cb.specs.fillR) || 0) * k;
    if (fL > 0.4) s += sealRect(x, y, fL, cb.h * k, `左${Math.round(fL / k)}`, '#e8ecf1');
    if (fR > 0.4) s += sealRect(x + w - fR, y, fR, cb.h * k, `右${Math.round(fR / k)}`, '#e8ecf1');

    const tf = (cb.specs && cb.specs.topFill) || 'none';
    const pl = plinthOf(cb, body.bottom);
    const th = (Number(cb.specs && cb.specs.thick) || 18) * k;
    if (body.top > 0) s += gapOrSeal(x, y, w, body.top * k, `顶封板 ${body.top}（三面）`, tf === 'board' ? 'board' : tf);
    if (body.bottom > 0) {
      if (pl.hasPlinth) {
        const gapH = body.bottom * k;
        s += `<rect x="${x.toFixed(1)}" y="${(by + bh).toFixed(1)}" width="${w.toFixed(1)}" height="${gapH.toFixed(1)}" fill="#f4f6f9" stroke="none"/>`;
        s += sealRect(x, by + bh, th, gapH, '', '#e3e7ec');
        s += sealRect(x + w - th, by + bh, th, gapH, '', '#e3e7ec');
        const ph = Math.min(body.bottom, pl.plinthH) * k;
        s += sealRect(x + th, by + bh + gapH - ph, w - 2 * th, ph, `踢脚板 ${pl.plinthH}`, '#dfe5ec');
      } else {
        s += gapOrSeal(x, by + bh, w, body.bottom * k, `悬空 ${body.bottom}`, 'none');
      }
    }

    s += `<rect x="${x.toFixed(1)}" y="${by.toFixed(1)}" width="${w.toFixed(1)}" height="${bh.toFixed(1)}" fill="#ffffff" stroke="${INK}" stroke-width="1"/>`;

    cb.cells.forEach((c) => {
      if (c.hidden) return;
      const cx = x + c.x * k, cy = by + c.y * k, cw = c.w * k, ch = c.h * k;
      /* 无柜门版：门板 / 抽面位置画浅色空位（内部格局一目了然），不画开合细节 */
      const isPanel = c.type !== 'open';
      const fill = (showDoors || !isPanel) ? cellFill(c) : '#f7f8fa';
      s += `<rect x="${cx.toFixed(1)}" y="${cy.toFixed(1)}" width="${cw.toFixed(1)}" height="${ch.toFixed(1)}" fill="${fill}" stroke="${matStroke(c.mat)}" stroke-width="0.7"/>`;
      if (showDoors && c.type === 'door') {
        if (c.leaves === 2) {
          s += `<line x1="${(cx + cw / 2).toFixed(1)}" y1="${(cy + 2).toFixed(1)}" x2="${(cx + cw / 2).toFixed(1)}" y2="${(cy + ch - 2).toFixed(1)}" stroke="${matStroke(c.mat)}" stroke-width="0.6"/>`;
        } else {
          const hx = c.hinge === 'right' ? cx + 3 : cx + cw - 3;
          s += `<line x1="${hx.toFixed(1)}" y1="${(cy + 3).toFixed(1)}" x2="${hx.toFixed(1)}" y2="${(cy + ch - 3).toFixed(1)}" stroke="${INK2}" stroke-width="0.5" stroke-dasharray="2 2"/>`;
        }
      }
      if (showDoors && c.type === 'drawer') s += `<line x1="${(cx + 3).toFixed(1)}" y1="${(cy + ch * 0.5).toFixed(1)}" x2="${(cx + cw - 3).toFixed(1)}" y2="${(cy + ch * 0.5).toFixed(1)}" stroke="${matStroke(c.mat)}" stroke-width="0.5"/>`;
    });

    /* 拉条：斜纹带，与留空带区分（施工图里必须能看出这是结构件） */
    const hideRails = !!(cb.specs && cb.specs.hideParts && cb.specs.hideParts.rails);
    if (!hideRails) {
      railsOf(cb).forEach((r) => {
        if (r.dir === 'h') {
          s += `<rect x="${(x + th).toFixed(1)}" y="${(by + r.pos * k).toFixed(1)}" width="${Math.max(0.6, (w - 2 * th)).toFixed(1)}" height="${Math.max(0.8, r.width * k).toFixed(1)}" fill="#e9eef5" stroke="${INK2}" stroke-width="0.4" stroke-dasharray="2 1.5"/>`;
        } else {
          s += `<rect x="${(x + r.pos * k).toFixed(1)}" y="${(by + th).toFixed(1)}" width="${Math.max(0.8, r.width * k).toFixed(1)}" height="${Math.max(0.6, bh - 2 * th).toFixed(1)}" fill="#e9eef5" stroke="${INK2}" stroke-width="0.4" stroke-dasharray="2 1.5"/>`;
        }
      });
    }

    /* ---- 板件双线：柜身四周按板厚画双线，一眼看出是板材不是薄片 ---- */
    s += `<rect x="${x.toFixed(1)}" y="${by.toFixed(1)}" width="${w.toFixed(1)}" height="${bh.toFixed(1)}" fill="none" stroke="${INK}" stroke-width="1.2"/>`;
    s += `<rect x="${(x + th).toFixed(1)}" y="${(by + th).toFixed(1)}" width="${Math.max(0.6, w - 2 * th).toFixed(1)}" height="${Math.max(0.6, bh - 2 * th).toFixed(1)}" fill="none" stroke="${INK2}" stroke-width="0.55"/>`;

    /* ---- 门板开向：对角线（合页角 → 对角），对开两扇成 V 形（无柜门版不画） ---- */
    if (showDoors) cb.cells.forEach((c) => {
      if (c.hidden || c.type !== 'door') return;
      const cx = x + c.x * k, cy = by + c.y * k, cw = c.w * k, ch = c.h * k;
      const gap = 1.5;
      if (c.leaves === 2) {
        const half = cw / 2;
        /* 左扇：合页在左；右扇：合页在右 —— 两条对角线在中缝相交 */
        s += `<line x1="${(cx + gap).toFixed(1)}" y1="${(cy + gap).toFixed(1)}" x2="${(cx + half - gap).toFixed(1)}" y2="${(cy + ch - gap).toFixed(1)}" stroke="${INK2}" stroke-width="0.45"/>`;
        s += `<line x1="${(cx + cw - gap).toFixed(1)}" y1="${(cy + gap).toFixed(1)}" x2="${(cx + half + gap).toFixed(1)}" y2="${(cy + ch - gap).toFixed(1)}" stroke="${INK2}" stroke-width="0.45"/>`;
      } else {
        const hingeLeft = c.hinge !== 'right';
        const x1 = hingeLeft ? cx + gap : cx + cw - gap;
        const x2 = hingeLeft ? cx + cw - gap : cx + gap;
        s += `<line x1="${x1.toFixed(1)}" y1="${(cy + gap).toFixed(1)}" x2="${x2.toFixed(1)}" y2="${(cy + ch - gap).toFixed(1)}" stroke="${INK2}" stroke-width="0.45"/>`;
      }
    });

    /* ---- 32mm 排钻孔：两侧板 / 中竖板在层板高度上下各 2 孔（结构加工信息） ---- */
    /* 排钻孔 Ø5：半径 = 2.5mm × 图比，太小时给 0.7px 下限保证能看见 */
    const holeR = Math.max(0.7, 2.5 * k);
    const holeXs = [x + th / 2, x + w - th / 2, ...cabinetDividerSegments(cb).v.map((g) => x + g.pos * k)];
    cabinetDividerSegments(cb).h.forEach((g) => {
      const fixed = shelfTypeOf(cb, g.pos) === 'fixed';
      if (fixed) return; // 固定层板不打排钻
      holeXs.forEach((hx) => {
        [-48, -16, 16, 48].forEach((dy) => {
          const hy = by + g.pos * k + dy * k;
          if (hy < by + th || hy > by + bh - th) return;
          s += `<circle cx="${hx.toFixed(1)}" cy="${hy.toFixed(1)}" r="${holeR.toFixed(2)}" fill="none" stroke="${INK2}" stroke-width="0.4"/>`;
        });
      });
    });

    /* 层板：固定层板画实线，活动层板画虚线（活动要打 32mm 排钻） */
    const seg = cabinetDividerSegments(cb);
    seg.h.forEach((g) => {
      const fixed = shelfTypeOf(cb, g.pos) === 'fixed';
      s += `<line x1="${(x + g.a * k).toFixed(1)}" y1="${(by + g.pos * k).toFixed(1)}" x2="${(x + g.b * k).toFixed(1)}" y2="${(by + g.pos * k).toFixed(1)}" stroke="${INK}" stroke-width="${fixed ? 1 : 0.7}"${fixed ? '' : ' stroke-dasharray="4 2"'} />`;
    });
    seg.v.forEach((g) => { s += `<line x1="${(x + g.pos * k).toFixed(1)}" y1="${(by + g.a * k).toFixed(1)}" x2="${(x + g.pos * k).toFixed(1)}" y2="${(by + g.b * k).toFixed(1)}" stroke="${INK}" stroke-width="0.9"/>`; });

    /* ---- 每格中心标注「净 宽×高」（净空 = 格包围盒 − 2×板厚；格子太小则跳过） ---- */
    if (showCellDims) {
      const tMM = Math.max(9, Math.round(Number(cb.specs && cb.specs.thick) || 18));
      cb.cells.forEach((c) => {
        if (c.hidden) return;
        const netW = Math.round(c.w - 2 * tMM), netH = Math.round(c.h - 2 * tMM);
        if (netW <= 0 || netH <= 0) return;
        if (c.w * k < 46 || c.h * k < 18) return;
        const cx = x + (c.x + c.w / 2) * k, cy = by + (c.y + c.h / 2) * k;
        s += `<text x="${cx.toFixed(1)}" y="${cy.toFixed(1)}" text-anchor="middle" font-size="7.5" fill="#666666" stroke="#ffffff" stroke-width="2.2" paint-order="stroke">净 ${netW}×${netH}</text>`;
      });
    }

  });

  /* ---- 正视图尺寸链（CAD 式）----
   * 顶部：每个柜子的列宽（各柜 x 区间不重叠，可共用一条 y）
   * 底部：各柜宽度的尺寸链
   * 左侧：首个柜的「顶封 / 柜身 / 踢脚」分段 + 墙高总尺寸
   * 右侧：末个柜的行高分段（明细放这一侧，避免挡住相邻柜） */
  const vis = wall.cabinets.filter((c) => !c.hidden);
  vis.forEach((c) => {
    const body = bodyOf(c);
    const x0 = fx + c.x * k;
    const yTop = fy + c.y * k;
    const xs = [...new Set([0, ...c.cells.filter((e) => !e.hidden).map((e) => e.x), ...c.cells.filter((e) => !e.hidden).map((e) => e.x + e.w)])].sort((a, b) => a - b);
    if (xs.length > 1) {
      s += dimChainH(xs.map((v) => x0 + v * k), yTop - 16,
        xs.slice(0, -1).map((v, i) => Math.round(xs[i + 1] - v)), { witnessFrom: yTop - 2 });
    }
  });
  if (vis.length) {
    const wEdges = [fx, ...vis.map((c) => fx + (c.x + c.w) * k)];
    s += dimChainH(wEdges, fy + FH + 26, vis.map((c) => Math.round(c.w)), { witnessFrom: fy + FH + 2 });
    const c0 = vis[0];
    const b0 = bodyOf(c0);
    const y0 = fy + c0.y * k;
    const hEdges = [0, b0.top, b0.top + b0.oh, b0.top + b0.oh + b0.bottom].map((v) => y0 + v * k);
    const hLabels = [
      b0.top ? Math.round(b0.top) : '',
      Math.round(b0.oh),
      b0.bottom ? Math.round(b0.bottom) : '',
    ];
    s += dimChainV(fx - 34, hEdges, hLabels, { witnessFrom: fx - 3 });
    /* 行高明细：画在最后一个柜的右侧 */
    const cl = vis[vis.length - 1];
    const bl = bodyOf(cl);
    const lx = fx + (cl.x + cl.w) * k;
    const byL = fy + cl.y * k + bl.top * k;
    const ys = [...new Set([0, ...cl.cells.filter((e) => !e.hidden).map((e) => e.y), ...cl.cells.filter((e) => !e.hidden).map((e) => e.y + e.h)])].sort((a, b) => a - b);
    if (ys.length > 1) {
      s += dimChainV(lx + 26, ys.map((v) => byL + v * k),
        ys.slice(0, -1).map((v, i) => Math.round(ys[i + 1] - v)),
        { side: 'right', witnessFrom: lx + 3 });
    }
  }
  s += dimH(fx, fx + FW, fy + FH + 56, `墙宽 ${wall.w}`, INK2, { witnessFrom: fy + FH + 2 });
  s += dimV(fx - 70, fy, fy + FH, `墙高 ${wall.h}`, INK2, { witnessFrom: fx - 3 });
  s += rulerH(fx, fy + FH + 80, k, wall.w, rulerStep);
  s += rulerV(fx - 100, fy, k, wall.h, rulerStep);

  /* ===== 俯视图 ===== */
  s += `<text class="ttl" x="${tx}" y="${ty - 46}">俯视图（平面）</text>`;
  s += `<line x1="${tx}" y1="${ty}" x2="${tx + FW}" y2="${ty}" stroke="${INK}" stroke-width="1.4"/>`;
  s += `<text class="sub" x="${tx + FW + 6}" y="${ty + 4}">墙面</text>`;
  wall.cabinets.forEach((cb) => {
    if (cb.hidden) return;
    const x = tx + cb.x * k, d = (cb.d || 600) * k;
    s += `<rect x="${x.toFixed(1)}" y="${ty}" width="${(cb.w * k).toFixed(1)}" height="${d.toFixed(1)}" fill="#eef3fb" stroke="${INK}" stroke-width="0.9"/>`;
    if (cb.w * k > 54) s += `<text x="${(x + (cb.w * k) / 2).toFixed(1)}" y="${(ty + d / 2 + 3).toFixed(1)}" text-anchor="middle" font-size="9" fill="${INK2}">深 ${Math.round(cb.d)}</text>`;
  });
  s += dimH(tx, tx + FW, ty + DP + 22, `墙宽 ${wall.w}`);
  s += dimV(tx - 22, ty, ty + DP, `最大柜深 ${maxDepth}`);
  s += rulerH(tx, ty + DP + 42, k, wall.w, rulerStep);
  s += rulerV(tx - 46, ty, k, maxDepth, 100);

  /* ===== 侧视图（柜深方向剖面） ===== */
  const secCab = wall.cabinets.filter((c) => !c.hidden)[0];
  s += `<text class="ttl" x="${sx}" y="${sy - 46}">侧视图（柜深方向${secCab ? ' · ' + secCab.name : ''}）</text>`;
  s += `<line x1="${sx}" y1="${sy - 6}" x2="${sx}" y2="${sy + FH + 6}" stroke="${INK}" stroke-width="1.4"/>`;
  wall.cabinets.forEach((cb) => {
    if (cb.hidden || cb !== secCab) return;
    const body = bodyOf(cb);
    const d = (cb.d || 600) * k;
    const y = sy + cb.y * k;
    const by = y + body.top * k;
    const bh = body.oh * k;
    const csp = cb.specs || {};
    const tf2 = csp.topFill || 'none';
    const pl2 = plinthOf(cb, body.bottom);
    const th2 = (Number(csp.thick) || 18) * k;
    if (body.top > 0) {
      /* 顶封板三面围合（M2.1）：正视图画「前板整条」，侧视图则同时体现
       * 侧板（柜深方向通长一条）与前板端头（靠前立面一条窄条）。 */
      const gapH = body.top * k;
      if (tf2 === 'board') {
        s += sealRect(sx, y, d, gapH, `顶封侧板 ${body.top}`, '#dfe3e8');
        const fw = Math.max(1.2, th2);
        s += `<rect x="${(sx + d - fw).toFixed(1)}" y="${y.toFixed(1)}" width="${fw.toFixed(1)}" height="${gapH.toFixed(1)}" fill="#c8d2de" stroke="${INK2}" stroke-width="0.5"/>`;
      } else {
        s += gapOrSeal(sx, y, d, gapH, '顶封', tf2);
      }
    }
    if (body.bottom > 0) {
      if (pl2.hasPlinth) {
        const gapH = body.bottom * k;
        s += `<rect x="${sx.toFixed(1)}" y="${(by + bh).toFixed(1)}" width="${d.toFixed(1)}" height="${gapH.toFixed(1)}" fill="#f4f6f9" stroke="none"/>`;
        /* 底部侧板（剖面看到的是一整块通深板） */
        s += sealRect(sx, by + bh, d, gapH, '', '#eef1f5');
        /* 踢脚板：按后退量落在柜深后方 */
        const px = sx + (Math.max(0, (cb.d || 600) - pl2.plinthBack - (Number(csp.thick) || 18))) * k;
        const ph = Math.min(body.bottom, pl2.plinthH) * k;
        s += `<rect x="${px.toFixed(1)}" y="${(by + bh + gapH - ph).toFixed(1)}" width="${Math.max(1.2, th2).toFixed(1)}" height="${ph.toFixed(1)}" fill="#c8d2de" stroke="${INK2}" stroke-width="0.6"/>`;
        if (pl2.plinthBack > 0) {
          s += `<text x="${(sx + d / 2).toFixed(1)}" y="${(by + bh + gapH / 2 + 3).toFixed(1)}" text-anchor="middle" font-size="7.5" fill="${INK2}">踢脚退 ${pl2.plinthBack}</text>`;
        }
      } else {
        s += gapOrSeal(sx, by + bh, d, body.bottom * k, '悬空', 'none');
      }
    }
    s += `<rect x="${sx}" y="${by.toFixed(1)}" width="${d.toFixed(1)}" height="${bh.toFixed(1)}" fill="#eef3fb" stroke="${INK}" stroke-width="0.9"/>`;
    /* 背板：外盖贴背在最后端，进槽则退 8mm 嵌进槽内 */
    const btMm = backThickness(csp);
    const groove = (csp.backMode || 'overlay') === 'groove';
    if (btMm > 0) {
      const bx0 = sx + (groove ? 8 : 0) * k;
      s += `<rect x="${bx0.toFixed(1)}" y="${by.toFixed(1)}" width="${Math.max(0.8, btMm * k).toFixed(1)}" height="${bh.toFixed(1)}" fill="#dbe2ea" stroke="${INK2}" stroke-width="0.4"/>`;
    }
    if (d > 26 && bh > 14) s += `<text x="${(sx + d / 2).toFixed(1)}" y="${(by + bh / 2 + 3).toFixed(1)}" text-anchor="middle" font-size="9" fill="${INK2}">${Math.round(cb.d)}</text>`;
    if (btMm > 0 && bh > 18) {
      s += `<text x="${(sx + d / 2).toFixed(1)}" y="${(by + bh / 2 + 14).toFixed(1)}" text-anchor="middle" font-size="7.5" fill="${SOFT}">背板${groove ? '进槽' : '外盖'} ${btMm}</text>`;
    }
  });
  const secDepth = secCab ? (secCab.d || 600) : maxDepth;
  s += dimH(sx, sx + secDepth * k, sy + FH + 20, `柜深 ${secDepth}`, INK2, { witnessFrom: sy + FH + 2 });
  s += dimV(sx - 22, sy + (secCab ? bodyOf(secCab).top * k : 0),
    sy + FH - (secCab ? bodyOf(secCab).bottom * k : 0), `柜身 ${secCab ? Math.round(bodyOf(secCab).oh) : ''}`);
  s += rulerH(sx, sy + FH + 44, k, secDepth, 100);

  /* 图例：门开向 / 排钻孔 / 活动层板 / 留空 —— 专业图纸必须有 */
  const lgx = pad + 4;
  const lgy = Math.round(H) - 96;
  const sw = (i, txt, el) => `<g><rect x="${lgx + i * 118}" y="${lgy}" width="16" height="12" fill="none" stroke="${INK2}" stroke-width="0.6"/>${el}<text x="${lgx + i * 118 + 21}" y="${lgy + 10}" font-size="8.5" fill="${INK2}">${txt}</text></g>`;
  s += `<g>
    <text x="${lgx}" y="${lgy - 6}" font-size="9" fill="${INK}">图例</text>
    ${sw(0, '门开向（对角线）', `<line x1="${lgx + 2}" y1="${lgy + 1}" x2="${lgx + 14}" y2="${lgy + 11}" stroke="${INK2}" stroke-width="0.45"/>`)}
    ${sw(1, '32mm 排钻孔', `<circle cx="${lgx + 126}" cy="${lgy + 6}" r="1.6" fill="none" stroke="${INK2}" stroke-width="0.5"/>`)}
    ${sw(2, '活动层板 / 固定层板', `<line x1="${lgx + 238}" y1="${lgy + 4}" x2="${lgx + 252}" y2="${lgy + 4}" stroke="${INK}" stroke-width="0.7" stroke-dasharray="3 1.5"/><line x1="${lgx + 238}" y1="${lgy + 9}" x2="${lgx + 252}" y2="${lgy + 9}" stroke="${INK}" stroke-width="1"/>`)}
    ${sw(3, '留空（斜纹）', `<rect x="${lgx + 354}" y="${lgy + 1}" width="14" height="10" fill="url(#p-hatch)" stroke="${GAP_LINE}" stroke-width="0.4"/>`)}
  </g>`;

  /* 图签：CAD 出图的基本礼貌 —— 图名 / 比例 / 日期 / 柜数 */
  const tbx = Math.round(W) - 250;
  const tby = Math.round(H) - 70;
  s += `<g>
    <rect x="${tbx}" y="${tby}" width="216" height="44" fill="#ffffff" stroke="${INK}" stroke-width="0.8"/>
    <line x1="${tbx}" y1="${tby + 22}" x2="${tbx + 216}" y2="${tby + 22}" stroke="${INK2}" stroke-width="0.5"/>
    <line x1="${tbx + 132}" y1="${tby}" x2="${tbx + 132}" y2="${tby + 44}" stroke="${INK2}" stroke-width="0.5"/>
    <text x="${tbx + 6}" y="${tby + 15}" font-size="9.5" fill="${INK}">柜立方 CabiCube · 定制柜施工三视图</text>
    <text x="${tbx + 6}" y="${tby + 36}" font-size="9" fill="${INK2}">图比 1:${Math.round(1 / k)} ｜ 单位 mm</text>
    <text x="${tbx + 138}" y="${tby + 15}" font-size="9" fill="${INK2}">柜体 ${wall.cabinets.length} · 预留块 ${wall.blocks.length}</text>
    <text x="${tbx + 138}" y="${tby + 36}" font-size="9" fill="${INK2}">${new Date().toLocaleDateString('zh-CN')}</text>
  </g>`;
  s += `<text class="sub" x="${pad}" y="${Math.round(H) - 18}">说明：本图为${variantName}版三视图，尺寸单位 mm；「净 宽×高」= 格内空尺寸（不含板厚）；${showDoors ? '门板对角线为开启方向（交点在合页侧）；' : ''}活动层板两侧打 32mm 排钻、配层板销 4 个/层。</text>`;
  s += `</svg>`;
  return s;
}

/* =============================================================
 * 设计师交付立面图（R1 · 标注强化）
 * 与三视图的分工：三视图面向生产（排钻/断面），这张图面向
 * 「给设计师的沟通参考」——整墙一张图 + 编号牌 + 分格净尺寸。
 * ============================================================= */
const ANN = { L: 118, R: 74, T: 84, B: 104 };   // 四周标注留白（px）

/* 格类型中文名 */
const CELL_TYPE_NAME = { open: '开放格', door: '开门', drawer: '抽屉', flapUp: '上翻门', flapDown: '下翻门' };

/* 柜内分格明细（方案包表格用）：按行(y)再列(x)排序，净空 = 包围盒 - 2×板厚 */
export function cabinetCellRows(cb) {
  const t = Number(cb.specs && cb.specs.thick) || 18;
  const cells = (cb.cells || []).filter((e) => !e.hidden)
    .slice().sort((a, b) => (a.y - b.y) || (a.x - b.x));
  return cells.map((c, i) => {
    const netW = Math.max(0, Math.round(c.w - 2 * t));
    const netH = Math.max(0, Math.round(c.h - 2 * t));
    const mat = MATERIALS[c.mat];
    return {
      no: i + 1,
      type: CELL_TYPE_NAME[c.type] || c.type,
      netW, netH,
      mat: mat ? mat.name : (c.mat || '-'),
    };
  });
}

export function buildDesignSheetSVG(wall, styleIdx = 0, opts = {}) {
  const wallW = wall.w * S, wallH = wall.h * S;
  const vbW = Math.round(wallW + ANN.L + ANN.R);
  /* M9/T4.2：底部多留 44px —— 矮墙（如 2400 高）时「墙宽」总尺寸线会压到图签上，
   * 图签固定在底部右下角，把它的位置往下推一档最省事（不影响三视图口径）。 */
  const vbH = Math.round(wallH + ANN.T + ANN.B) + 44;
  const ox = ANN.L, oy = ANN.T;
  const dx = ox - PAD, dy = oy - PAD;
  const floorY = oy + wallH;
  const vis = wall.cabinets.filter((c) => !c.hidden);
  const colors = { cFrame: '#7d838d', cBody: '#ffffff', cText: '#8a909a', cGap: '#8a8f98', cGapLine: '#b9bec7', cSeal: '#d5dae2', cRail: '#8fa3bb' };
  const showCellDims = opts.cellDims !== false;

  /* zoom：只放大 width/height 属性（viewBox 不变）→ 方案包里图更大更清楚，
   * 矢量信息一点不损失；不影响三视图导出（默认 1）。 */
  const zoom = Math.min(3, Math.max(0.5, Number(opts.zoom) || 1));
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(vbW * zoom)}" height="${Math.round(vbH * zoom)}" viewBox="0 0 ${vbW} ${vbH}">`;
  s += buildDefs('#d8dbe1');
  s += `<defs><pattern id="p-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" fill="#eef0f3"/><line x1="0" y1="0" x2="0" y2="8" stroke="#b9bec7" stroke-width="1" opacity="0.55"/></pattern>`;
  s += `<pattern id="p-rail" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><rect width="6" height="6" fill="#eef2f7"/><line x1="0" y1="0" x2="0" y2="6" stroke="#b9c5d3" stroke-width="1.4" opacity="0.9"/></pattern></defs>`;
  s += `<style>text{font-family:"Microsoft YaHei","PingFang SC",Arial,sans-serif}</style>`;
  s += `<rect x="0" y="0" width="${vbW}" height="${vbH}" fill="#ffffff"/>`;

  /* 墙轮廓 + 地面线 */
  s += `<rect x="${ox}" y="${oy}" width="${wallW.toFixed(1)}" height="${wallH.toFixed(1)}" fill="none" stroke="#c2c7cf" stroke-width="1" stroke-dasharray="4 3"/>`;
  s += `<line x1="${(ox - 16).toFixed(1)}" y1="${(floorY + 1).toFixed(1)}" x2="${(ox + wallW + 16).toFixed(1)}" y2="${(floorY + 1).toFixed(1)}" stroke="#9aa0a8" stroke-width="1.4"/>`;
  s += `<text x="${(ox + wallW + 20).toFixed(1)}" y="${(floorY + 4).toFixed(1)}" font-size="8.5" fill="#9aa0a8">地面</text>`;

  /* M18：门窗洞口（展开立面：门从地面起，窗按窗台高；画在柜体之下，被柜体遮挡即真实遮挡） */
  ((wall.openings) || []).forEach((raw) => {
    const kind = raw.kind === 'window' ? 'window' : 'door';
    const ox0 = ox + (Number(raw.x) || 0) * S;
    const ow = Math.max(1, (Number(raw.w) || 0) * S);
    const oh = Math.max(1, (Number(raw.h) || 0) * S);
    const yTop = oy + (wall.h - ((Number(raw.sill) || 0) + (Number(raw.h) || 0))) * S;
    if (kind === 'window') {
      s += `<rect x="${ox0.toFixed(1)}" y="${yTop.toFixed(1)}" width="${ow.toFixed(1)}" height="${oh.toFixed(1)}" fill="#eaf4fb" stroke="#4f86b8" stroke-width="1"/>`;
      s += `<line x1="${(ox0 + ow / 2).toFixed(1)}" y1="${yTop.toFixed(1)}" x2="${(ox0 + ow / 2).toFixed(1)}" y2="${(yTop + oh).toFixed(1)}" stroke="#4f86b8" stroke-width="0.7"/>`;
      s += `<line x1="${ox0.toFixed(1)}" y1="${(yTop + oh / 2).toFixed(1)}" x2="${(ox0 + ow).toFixed(1)}" y2="${(yTop + oh / 2).toFixed(1)}" stroke="#4f86b8" stroke-width="0.7"/>`;
      s += `<text x="${(ox0 + ow / 2).toFixed(1)}" y="${(yTop + oh / 2 + 3).toFixed(1)}" text-anchor="middle" font-size="8" fill="#3f6f9c">窗 ${Math.round(Number(raw.w) || 0)}×${Math.round(Number(raw.h) || 0)}</text>`;
    } else {
      s += `<rect x="${ox0.toFixed(1)}" y="${yTop.toFixed(1)}" width="${ow.toFixed(1)}" height="${oh.toFixed(1)}" fill="#fbf7ef" stroke="#8a6a3a" stroke-width="1" stroke-dasharray="4 3"/>`;
      s += `<text x="${(ox0 + ow / 2).toFixed(1)}" y="${(yTop + oh / 2 + 3).toFixed(1)}" text-anchor="middle" font-size="8" fill="#8a5a00">门 ${Math.round(Number(raw.w) || 0)}×${Math.round(Number(raw.h) || 0)}</text>`;
    }
  });

  /* 柜体立面（与 2D 画布同源渲染；hideDecor：方案包 2D 图不含柜外陈设，
   * 各类物品只在 3D 效果图里展示 —— 工程沟通图保持干净） */
  s += `<g transform="translate(${dx.toFixed(1)},${dy.toFixed(1)})">`;
  wall.cabinets.forEach((cb) => { if (!cb.hidden) s += drawCabinetPlain(cb, styleIdx, colors, { hideDecor: true }); });
  s += `</g>`;

  /* 柜体编号牌（G1/G2… 放每柜顶上方，左右不超过墙界） */
  vis.forEach((cb, i) => {
    const bx = ox + cb.x * S;
    const bw = cb.w * S;
    const label = typeof opts.tagOf === 'function'
      ? (opts.tagOf(cb) || `G${i + 1}`)
      : `G${i + 1}`;
    const name = (cb.name || '').replace(/[<>&"]/g, '');
    const tw = 6.4 * (label.length + (name ? name.length + 1 : 0)) + 18;
    const tagW = Math.min(Math.max(tw, 34), Math.max(bw, 34));
    const tagX = Math.max(ox, Math.min(bx + bw / 2 - tagW / 2, ox + wallW - tagW));
    const tagY = Math.max(6, oy + cb.y * S - 20);
    s += `<g>
      <rect x="${tagX.toFixed(1)}" y="${tagY.toFixed(1)}" width="${tagW.toFixed(1)}" height="16" rx="3" fill="#3b82f6"/>
      <text x="${(tagX + tagW / 2).toFixed(1)}" y="${(tagY + 11.5).toFixed(1)}" text-anchor="middle" font-size="9" fill="#ffffff" font-weight="700">${label}${name ? ' · ' + name : ''}</text>
    </g>`;
  });

  /* 柜内每格净尺寸（格中心小字；格太小则跳过） */
  if (showCellDims) {
    vis.forEach((cb) => {
      const th = Number(cb.specs && cb.specs.thick) || 18;
      (cb.cells || []).forEach((c) => {
        if (c.hidden) return;
        const bTop = (bodyOf(cb).top || 0);
        const cx = ox + (cb.x + c.x + c.w / 2) * S;
        const cy = oy + (cb.y + bTop + c.y + c.h / 2) * S;
        const netW = Math.round(c.w - 2 * th), netH = Math.round(c.h - 2 * th);
        if (c.w * S < 44 || c.h * S < 20 || netW <= 0 || netH <= 0) return;
        s += `<text x="${cx.toFixed(1)}" y="${cy.toFixed(1)}" text-anchor="middle" font-size="7.5" fill="#666666" stroke="#ffffff" stroke-width="2.4" paint-order="stroke">净 ${netW}×${netH}</text>`;
      });
    });
  }

  /* ---- 尺寸标注 ---- */
  /* 底部内层：各柜宽度尺寸链 */
  if (vis.length) {
    const wEdges = [ox, ...vis.map((c) => ox + (c.x + c.w) * S)];
    s += dimChainH(wEdges, floorY + 30, vis.map((c) => Math.round(c.w)), { witnessFrom: floorY + 2 });
    /* 底部外层：墙宽总尺寸 */
    s += dimH(ox, ox + wallW, floorY + 62, `墙宽 ${wall.w}`, INK, { witnessFrom: floorY + 2 });
    /* 左侧内层：首柜「顶留空 / 柜身 / 底座」分段 */
    const c0 = vis[0], b0 = bodyOf(c0);
    const y0 = oy + c0.y * S;
    const hEdges = [0, b0.top, b0.top + b0.oh, b0.top + b0.oh + b0.bottom].map((v) => y0 + v * S);
    s += dimChainV(ox - 36, hEdges, [
      b0.top ? Math.round(b0.top) : '',
      Math.round(b0.oh),
      b0.bottom ? Math.round(b0.bottom) : '',
    ], { witnessFrom: ox - 3 });
    /* 右侧：末柜行高分段（每格净高） */
    const cl = vis[vis.length - 1];
    const bl = bodyOf(cl);
    const lx = ox + (cl.x + cl.w) * S;
    const byL = oy + cl.y * S + bl.top * S;
    const ys = [...new Set([0, ...cl.cells.filter((e) => !e.hidden).map((e) => e.y), ...cl.cells.filter((e) => !e.hidden).map((e) => e.y + e.h)])].sort((a, b) => a - b);
    if (ys.length > 1) {
      s += dimChainV(lx + 26, ys.map((v) => byL + v * S),
        ys.slice(0, -1).map((v, i) => Math.round(ys[i + 1] - v)),
        { side: 'right', witnessFrom: lx + 3 });
    }
  }
  /* 左侧外层：墙高总尺寸 */
  s += dimV(ox - 78, oy, oy + wallH, `墙高 ${wall.h}`, INK, { witnessFrom: ox - 3 });

  /* 图签 */
  const tbW = 236, tbH = 46;
  const tbx = vbW - tbW - 12, tby = vbH - tbH - 10;
  s += `<g>
    <rect x="${tbx}" y="${tby}" width="${tbW}" height="${tbH}" fill="#ffffff" stroke="${INK}" stroke-width="0.8"/>
    <line x1="${tbx}" y1="${tby + 23}" x2="${tbx + tbW}" y2="${tby + 23}" stroke="${INK2}" stroke-width="0.5"/>
    <text x="${tbx + 8}" y="${tby + 16}" font-size="10" fill="${INK}" font-weight="700">柜立方 CabiCube · 设计方案立面图</text>
    <text x="${tbx + 8}" y="${tby + 38}" font-size="8.5" fill="${INK2}">${(wall.name || '墙面').replace(/[<>&"]/g, '')} ｜ 墙面 ${wall.w}×${wall.h} mm</text>
    <text x="${tbx + tbW - 8}" y="${tby + 38}" text-anchor="end" font-size="8.5" fill="${INK2}">柜体 ${vis.length} · ${new Date().toLocaleDateString('zh-CN')}</text>
  </g>`;
  s += `<text x="14" y="${vbH - 12}" font-size="8.5" fill="#9aa0a8">单位 mm ｜ 编号对应参数清单 ｜ 工程图与报价以设计师深化为准</text>`;
  s += `</svg>`;
  return s;
}

/* =============================================================
 * M9 / T4.2 交付闭环：平面图 + 按「墙面 × 面」拆分的展开立面
 *
 * 多墙体之后，一张「单墙展开立面」已经不足以表达空间：
 *   - 需要一张平面图交代空间关系（墙段 / 柜体占位 / 转角圆弧 R）
 *   - 同一面墙可能两面都有柜（side=±1），必须分开出图，否则会画成互相压盖
 * ============================================================= */

/** 立面出图用的「面」视图列表：每面墙 × 有柜子的那一面 → 一张图 */
export function wallFaceViews(room) {
  const walls = (room && room.walls) || [];
  const cabs = ((room && room.cabinets) || []).filter((c) => !c.hidden);
  const out = [];
  walls.forEach((w) => {
    [1, -1].forEach((side) => {
      const list = cabs.filter((c) => {
        /* 缺 wallId 的只归第一面墙（多墙下不能让同一柜出现在每张图上） */
        const onWall = c.wallId ? c.wallId === w.id : (walls[0] && walls[0].id) === w.id;
        return onWall && (Number(c.side) < 0 ? -1 : 1) === side;
      });
      if (!list.length) return;
      out.push({
        wallId: w.id,
        wallName: w.name || w.id,
        side,
        cabinets: list,
        /* 合成「一面墙」视图给 buildDesignSheetSVG 用（它只认 w/h/cabinets/name） */
        wall: {
          id: w.id,
          name: side < 0 ? `${w.name || w.id} · 背面` : `${w.name || w.id} · 正面`,
          w: Math.round(Number(w.length) || 0),
          h: Math.round(Number(w.height) || 0),
          thickness: Number(w.thickness) || 120,
          /* M18：门窗洞口带进展开立面（门洞从地面起；窗洞按窗台高） */
          openings: Array.isArray(w.openings) ? w.openings : [],
          cabinets: list,
        },
      });
    });
  });
  return out;
}

/** 柜体编号：整个空间统一 G1..Gn（先按墙序，再按沿墙位置），
 *  平面图、各面立面、参数表共用同一份编号，避免「图上 G3 表里 G5」。 */
export function cabinetTagMap(room) {
  const walls = (room && room.walls) || [];
  const order = new Map(walls.map((w, i) => [w.id, i]));
  const list = ((room && room.cabinets) || []).filter((c) => !c.hidden)
    .slice()
    .sort((a, b) => {
      const wa = order.has(a.wallId) ? order.get(a.wallId) : 999;
      const wb = order.has(b.wallId) ? order.get(b.wallId) : 999;
      return wa - wb || (Number(a.x) || 0) - (Number(b.x) || 0) || (Number(a.y) || 0) - (Number(b.y) || 0);
    });
  const map = new Map();
  list.forEach((c, i) => map.set(c.id, 'G' + (i + 1)));
  return map;
}

/** 平面轮廓描述（参数表用）：旋转角 + 前侧圆角半径汇总 */
export function planShapeText(cb) {
  const bits = [];
  const rot = ((Math.round(Number(cb.rotation) || 0) % 360) + 360) % 360;
  if (rot) bits.push(`↻${rot}°`);
  const r = cb.cornerR || {};
  const rr = [['br', '右前'], ['bl', '左前']]
    .filter(([k]) => Number(r[k]) > 0)
    .map(([k, n]) => `${n} R${Math.round(Number(r[k]))}`);
  if (rr.length) bits.push(rr.join(' / '));
  return bits.length ? bits.join('｜') : '矩形';
}

/**
 * 平面图（交付用，矢量）：墙带 + 墙名/墙长 + 柜体 footprint（含圆弧）+ 柜编号 + 外形总尺寸
 * @param {object} room
 * @param {{scale?:number, tags?:Map, showTJoint?:boolean, title?:string}} opts
 */
export function buildFloorplanExportSVG(room, opts = {}) {
  const k = Number(opts.scale) || 0.22;         // mm → px
  const tags = opts.tags || cabinetTagMap(room);
  const vp = floorplanViewport(room, { pad: 700 });
  const ML = 96, MT = 66, MR = 40, MB = 96;
  const vbW = Math.round(vp.vbW * k) + ML + MR;
  const vbH = Math.round(vp.vbH * k) + MT + MB;
  const X = (mm) => ML + (mm - vp.minX) * k;
  const Y = (mm) => MT + (mm - vp.minY) * k;
  const segs = vp.segs;
  const wallById = new Map(((room && room.walls) || []).map((w) => [w.id, w]));

  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${vbW}" height="${vbH}" viewBox="0 0 ${vbW} ${vbH}">`;
  s += `<style>text{font-family:"Microsoft YaHei","PingFang SC",Arial,sans-serif}</style>`;
  s += `<rect x="0" y="0" width="${vbW}" height="${vbH}" fill="#ffffff"/>`;
  s += `<text x="${ML}" y="22" font-size="12" fill="${INK}" font-weight="700">${(opts.title || '平面布置图').replace(/[<>&"]/g, '')}</text>`;
  s += `<text x="${ML}" y="38" font-size="8.5" fill="#9aa0a8">墙段按输入长度 + 接头端贴合绘制 ｜ 柜体为平面 footprint（前侧可带圆弧）｜ 单位 mm</text>`;

  /* ---- 墙带 ---- */
  segs.forEach((sg) => {
    const x = X(sg.sx), y = Y(sg.sy);
    const len = Math.max(1, sg.vlen) * k;
    const th = Math.max(40, sg.t) * k;
    s += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${(Number(sg.angle) || 0).toFixed(2)})">
      <rect x="0" y="${(-th / 2).toFixed(1)}" width="${len.toFixed(1)}" height="${th.toFixed(1)}" fill="#dde1e7" stroke="#a8aeb8" stroke-width="0.8"/>
    </g>`;
    /* 墙名 + 输入长度（沿墙方向排字，竖墙转 -90°；写在墙带**外侧**，不压柜体） */
    const mx = X(sg.x + sg.dx * sg.len / 2), my = Y(sg.y + sg.dy * sg.len / 2);
    const horiz = Math.abs(sg.dy) < Math.abs(sg.dx);
    const lx = mx + sg.dy * (th / 2 + 10);
    const ly = my - sg.dx * (th / 2 + 10);
    const rot = horiz ? 0 : -90;
    s += `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" font-size="9" fill="${INK2}" transform="rotate(${rot} ${lx.toFixed(1)} ${ly.toFixed(1)})">${(sg.name || sg.id).replace(/[<>&"]/g, '')} · ${Math.round(sg.len)}</text>`;
  });

  /* ---- M18：门窗洞口（门 = 门扇 + 开启弧；窗 = 三线窗；与 2D 平面图同口径） ---- */
  segs.forEach((sg) => {
    const raw = wallById.get(sg.id);
    const ops = (raw && raw.openings) || [];
    if (!ops.length) return;
    const th = Math.max(40, sg.t) * k;
    ops.forEach((op) => {
      const kind = op.kind === 'window' ? 'window' : 'door';
      const ow = Math.max(1, Number(op.w) || 0) * k;
      const px = X(sg.x + sg.dx * (Number(op.x) || 0));
      const py = Y(sg.y + sg.dy * (Number(op.x) || 0));
      const rot = (Number(sg.angle) || 0).toFixed(2);
      s += `<g data-opening="${String(op.id || '')}" transform="translate(${px.toFixed(1)} ${py.toFixed(1)}) rotate(${rot})">`;
      if (kind === 'window') {
        s += `<rect x="0" y="${(-th / 2 - 0.4).toFixed(1)}" width="${ow.toFixed(1)}" height="${(th + 0.8).toFixed(1)}" fill="#ffffff"/>`;
        s += `<rect x="0" y="${(-th / 2).toFixed(1)}" width="${ow.toFixed(1)}" height="${th.toFixed(1)}" fill="#eaf4fb" stroke="#4f86b8" stroke-width="0.9"/>`;
        s += `<line x1="0" y1="0" x2="${ow.toFixed(1)}" y2="0" stroke="#4f86b8" stroke-width="0.7"/>`;
      } else {
        const sgn = Number(op.swing) < 0 ? -1 : 1;
        const hingeRight = op.hinge === 'right';
        const hx = hingeRight ? ow : 0;
        const tipY = sgn * (th / 2 + ow);
        s += `<rect x="0" y="${(-th / 2 - 0.4).toFixed(1)}" width="${ow.toFixed(1)}" height="${(th + 0.8).toFixed(1)}" fill="#ffffff"/>`;
        s += `<line x1="0" y1="${(-th / 2).toFixed(1)}" x2="0" y2="${(th / 2).toFixed(1)}" stroke="#8a6a3a" stroke-width="0.9"/>`;
        s += `<line x1="${ow.toFixed(1)}" y1="${(-th / 2).toFixed(1)}" x2="${ow.toFixed(1)}" y2="${(th / 2).toFixed(1)}" stroke="#8a6a3a" stroke-width="0.9"/>`;
        s += `<line x1="${hx.toFixed(1)}" y1="${(sgn * th / 2).toFixed(1)}" x2="${hx.toFixed(1)}" y2="${tipY.toFixed(1)}" stroke="#8a6a3a" stroke-width="1"/>`;
        const sweep = ((!hingeRight) === (sgn > 0)) ? 0 : 1;
        s += `<path d="M ${hx.toFixed(1)} ${tipY.toFixed(1)} A ${ow.toFixed(1)} ${ow.toFixed(1)} 0 0 ${sweep} ${(hingeRight ? 0 : ow).toFixed(1)} ${(sgn * th / 2).toFixed(1)}" fill="none" stroke="#8a6a3a" stroke-width="0.7" stroke-dasharray="${(ow / 3).toFixed(1)} ${(ow / 5).toFixed(1)}"/>`;
      }
      s += `<text x="${(ow / 2).toFixed(1)}" y="${(-th / 2 - 2.6).toFixed(1)}" text-anchor="middle" font-size="7" fill="${kind === 'window' ? '#3f6f9c' : '#8a5a00'}">${kind === 'window' ? '窗' : '门'} ${Math.round(Number(op.w) || 0)}×${Math.round(Number(op.h) || 0)}</text>`;
      s += '</g>';
    });
  });

  /* ---- 柜体 footprint ---- */
  const byId = new Map(segs.map((sg) => [sg.id, sg]));
  const fallback = segs[Number((room && room.activeWallIdx) || 0)] || segs[0];
  ((room && room.cabinets) || []).forEach((cb) => {
    if (cb.hidden) return;
    const sg = byId.get(cb.wallId) || fallback;
    if (!sg) return;
    const pts = planOutlineWorld(sg, cb).map((p) => `${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join(' ');
    s += `<polygon points="${pts}" fill="#ffffff" stroke="#5b6270" stroke-width="1"/>`;
    /* 贴墙那条边描粗一点：一眼看出朝向（旋转柜的最贴墙边不是第 0 条边） */
    const b0 = planOutlineWorld(sg, cb);
    const we = planWallEdge(sg, cb);
    if (we.length === 2) {
      s += `<line x1="${X(we[0].x).toFixed(1)}" y1="${Y(we[0].y).toFixed(1)}" x2="${X(we[1].x).toFixed(1)}" y2="${Y(we[1].y).toFixed(1)}" stroke="#3b82f6" stroke-width="2"/>`;
    }
    /* 编号（不透明底，压在柜体上仍然可读） */
    const cx = b0.reduce((a, p) => a + X(p.x), 0) / Math.max(1, b0.length);
    const cy = b0.reduce((a, p) => a + Y(p.y), 0) / Math.max(1, b0.length);
    const tag = tags.get(cb.id) || 'G';
    s += `<rect x="${(cx - 14).toFixed(1)}" y="${(cy - 8).toFixed(1)}" width="28" height="16" rx="3" fill="#3b82f6" opacity="0.92"/>`;
    s += `<text x="${cx.toFixed(1)}" y="${(cy + 3.6).toFixed(1)}" text-anchor="middle" font-size="9" fill="#ffffff" font-weight="700">${tag}</text>`;
    /* 旋转角 + 圆弧 R：交付图必须能读出这两件事 */
    const r = cb.cornerR || {};
    const notes = [];
    const rot = ((Math.round(Number(cb.rotation) || 0) % 360) + 360) % 360;
    if (rot) notes.push(`↻${rot}°`);
    if (Number(r.br) > 0) notes.push(`R${Math.round(Number(r.br))}`);
    if (Number(r.bl) > 0) notes.push(`R${Math.round(Number(r.bl))}`);
    if (notes.length) {
      const maxY = Math.max(...b0.map((p) => Y(p.y)));
      s += `<text x="${cx.toFixed(1)}" y="${(maxY + 11).toFixed(1)}" text-anchor="middle" font-size="8" fill="#8a5a00">${notes.join(' ')}</text>`;
    }
  });

  /* ---- 预留块（虚线） ---- */
  ((room && room.blocks) || []).forEach((b) => {
    const sg = byId.get(b.wallId) || fallback;
    if (!sg) return;
    const pts = planRectWorld(sg, b).map((p) => `${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join(' ');
    s += `<polygon points="${pts}" fill="#f4f6f9" stroke="#9aa0a8" stroke-width="0.9" stroke-dasharray="5 4"/>`;
  });

  /* ---- 外形总尺寸 ---- */
  const xs = segs.flatMap((sg) => [sg.x, sg.ex]);
  const ys = segs.flatMap((sg) => [sg.y, sg.ey]);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  if (Number.isFinite(minX)) {
    s += dimH(X(minX), X(maxX), MT + vp.vbH * k + 26, `外形宽 ${Math.round(maxX - minX)}`, INK, { witnessFrom: MT + vp.vbH * k - 6 });
    s += dimV(ML - 46, Y(minY), Y(maxY), `外形深 ${Math.round(maxY - minY)}`, INK, { witnessFrom: ML - 8 });
  }

  /* ---- 图签 ---- */
  const tbW = 232, tbH = 44;
  const tbx = vbW - tbW - 10, tby = vbH - tbH - 10;
  s += `<g>
    <rect x="${tbx}" y="${tby}" width="${tbW}" height="${tbH}" fill="#ffffff" stroke="${INK}" stroke-width="0.8"/>
    <line x1="${tbx}" y1="${tby + 22}" x2="${tbx + tbW}" y2="${tby + 22}" stroke="${INK2}" stroke-width="0.5"/>
    <text x="${tbx + 8}" y="${tby + 15}" font-size="9.5" fill="${INK}" font-weight="700">柜立方 CabiCube · 平面布置图</text>
    <text x="${tbx + 8}" y="${tby + 36}" font-size="8" fill="${INK2}">${((room && room.name) || '空间').replace(/[<>&"]/g, '')} ｜ 墙 ${segs.length} 面</text>
  </g>`;
  s += `<text x="12" y="${vbH - 12}" font-size="8" fill="#9aa0a8">蓝色粗边 = 柜体贴墙面 ｜ G 编号对应参数清单 ｜ ↻ = 柜体旋转角，R = 前侧圆弧半径</text>`;
  s += `</svg>`;
  return s;
}

/** 单面墙（某一面）的展开立面：复用 buildDesignSheetSVG，编号走全空间映射 */
export function buildWallFaceSVG(room, view, styleIdx = 0, opts = {}) {
  const tags = opts.tags || cabinetTagMap(room);
  return buildDesignSheetSVG(view.wall, styleIdx, {
    zoom: 1.6, ...opts, tagOf: (cb) => tags.get(cb.id),
  });
}

/* =============================================================
 * M19 / T10：台面开孔图（俯视 · 与台面派生 / 功能位目录同源）
 *   一段台面一行；自动孔（台上器具）与手挖孔（自留盆/自留灶）都按
 *   fixtureCutouts 的台面平面坐标画，标注尺寸、距段左端距离与左右余量。
 *   定位：给设计师 / 台面厂做沟通参考，不是工厂级加工图。
 * ============================================================= */
export function buildCounterCutoutSVG(room, opts = {}) {
  const k = Number(opts.scale) || 0.28;          // mm → px
  const cabs = (room && room.cabinets) || [];
  const walls = (room && room.walls) || [];
  const ML = 108, MT = 76, MR = 44, MB = 60;
  const ROW_GAP = 78;
  const escTxt = (v) => String(v == null ? '' : v).replace(/[<>&"]/g, '');
  const fmt = (v) => (Math.round(v * 10) / 10).toFixed(1);

  /* 每面墙 × 每个安装面 × 每段台面 = 一条带 */
  const bands = [];
  walls.forEach((w) => {
    if (!(w && w.counter && w.counter.on)) return;
    const sides = [...new Set([1, ...((w.fixtures || []).map((f) => (Number(f && f.side) < 0 ? -1 : 1)))])];
    sides.forEach((s) => {
      const runs = counterRuns(w, cabs, s);
      if (!runs.length) return;
      const cuts = fixtureCutouts(w, cabs).filter((c) => (Number(c.side) < 0 ? -1 : 1) === s);
      const minX = Math.min(...runs.map((r) => r.x1));
      const maxX = Math.max(...runs.map((r) => r.x2));
      const maxD = Math.max(...runs.map((r) => r.depth), 620);
      bands.push({ wall: w, side: s, runs, cuts, minX, maxX, maxD });
    });
  });

  const contentW = Math.max(560, ...bands.map((b) => (b.maxX - b.minX) * k + 40));
  const vbW = Math.round(ML + contentW + MR);
  const bandH = (b) => b.maxD * k + 62;
  const vbH = Math.round(MT + bands.reduce((a, b) => a + bandH(b) + ROW_GAP, 0) + MB);
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${vbW}" height="${vbH}" viewBox="0 0 ${vbW} ${vbH}">`;
  s += `<style>text{font-family:"Microsoft YaHei","PingFang SC",Arial,sans-serif}</style>`;
  s += `<rect x="0" y="0" width="${vbW}" height="${vbH}" fill="#ffffff"/>`;
  s += `<text x="${ML}" y="24" font-size="12" fill="${INK}" font-weight="700">${escTxt(opts.title || '台面开孔图')}</text>`;
  s += `<text x="${ML}" y="40" font-size="8.5" fill="#9aa0a8">俯视：上边贴墙，下边为前口 ｜ 自动孔随器具派生、手挖孔为自留盆/自留灶 ｜ 单位 mm ｜ 仅供沟通，最终以现场复尺为准</text>`;

  if (!bands.length) {
    s += `<text x="${ML}" y="${MT + 26}" font-size="11" fill="${INK2}">当前空间没有开启台面（或没有贴地的地柜），无开孔图。</text>`;
    s += `</svg>`;
    return s;
  }

  let cy = MT;
  bands.forEach((b) => {
    const X = (mm) => ML + (mm - b.minX) * k;
    const wname = escTxt(b.wall.name || b.wall.id);
    s += `<text x="${ML}" y="${cy + 12}" font-size="10.5" fill="${INK}" font-weight="700" data-counter-wall="${escTxt(b.wall.id)}">${wname} · ${b.side < 0 ? '背面' : '正面'} · ${b.runs.length} 段台面 · ${b.cuts.length} 个孔</text>`;
    const top = cy + 22;
    s += `<text x="${ML - 8}" y="${top + 8}" font-size="8" fill="#9aa0a8" text-anchor="end">贴墙</text>`;
    b.runs.forEach((r, i) => {
      const x = X(r.x1), y = top, ww = (r.x2 - r.x1) * k, hh = r.depth * k;
      s += `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(ww)}" height="${fmt(hh)}" fill="#f2f5f9" stroke="${INK}" stroke-width="1" data-counter-run="${i + 1}" data-counter-side="${b.side}"/>`;
      /* 段长与完成面离地高标注 */
      s += `<text x="${fmt(x + 4)}" y="${fmt(y + hh + 13)}" font-size="9" fill="${INK2}">段 ${i + 1}：${Math.round(r.x2 - r.x1)} × ${Math.round(r.depth)} ｜ 台面离地 ${Math.round((b.wall.height || 0) - r.topY)}</text>`;
      s += dimH(x, x + ww, y + hh + 26, `${Math.round(r.x2 - r.x1)}`, INK2);
      s += `<line x1="${fmt(x)}" y1="${fmt(y + hh + 3)}" x2="${fmt(x + ww)}" y2="${fmt(y + hh + 3)}" stroke="${SOFT}" stroke-width="0.4" stroke-dasharray="3 3"/>`;
    });
    /* 开孔：实线圆角矩形 / 圆形 + 尺寸 / 距段左 / 左右余量 */
    b.cuts.forEach((c, i) => {
      const run = b.runs.find((r) => c.x + c.w / 2 >= r.x1 - 1 && c.x + c.w / 2 <= r.x2 + 1) || b.runs[0];
      const x = X(c.x), y = top + c.y * k, ww = c.w * k, hh = c.h * k;
      const isCircle = c.shape === 'circle';
      const rr = Math.min(c.r || 0, c.w / 2, c.h / 2) * k;
      if (isCircle) {
        s += `<circle cx="${fmt(x + ww / 2)}" cy="${fmt(y + hh / 2)}" r="${fmt(Math.min(ww, hh) / 2)}" fill="#ffffff" stroke="#c0392b" stroke-width="1.4" data-cutout="${i + 1}" data-cut-src="${escTxt(c.src)}" data-cut-shape="circle"/>`;
      } else {
        s += `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(ww)}" height="${fmt(hh)}" rx="${fmt(rr)}" fill="#ffffff" stroke="#c0392b" stroke-width="1.4" data-cutout="${i + 1}" data-cut-src="${escTxt(c.src)}" data-cut-shape="rect"/>`;
      }
      const sizeTxt = isCircle ? `Ø${Math.round(c.w)}` : `${Math.round(c.w)}×${Math.round(c.h)}`;
      s += `<text x="${fmt(x + ww / 2)}" y="${fmt(y + hh / 2 - 2)}" font-size="8.5" fill="#c0392b" text-anchor="middle" font-weight="700">${sizeTxt}</text>`;
      s += `<text x="${fmt(x + ww / 2)}" y="${fmt(y + hh / 2 + 10)}" font-size="7.5" fill="${INK2}" text-anchor="middle">${escTxt(c.name || c.label || '自留孔')}</text>`;
      const fromLeft = Math.round(c.x - run.x1);
      const margin = c.runX1 != null
        ? Math.round(Math.min(c.x - c.runX1, c.runX2 - c.x - c.w)) : null;
      s += `<text x="${fmt(x + ww / 2)}" y="${fmt(y - 5)}" font-size="8" fill="${INK2}" text-anchor="middle">距段左 ${fromLeft}${margin != null ? ` ｜ 余量 ${margin}` : ''}${(c.r && !isCircle) ? ` ｜ R${Math.round(c.r)}` : ''}</text>`;
    });
    cy += bandH(b) + ROW_GAP;
  });
  s += `<text x="12" y="${vbH - 14}" font-size="8" fill="#9aa0a8">红色实线 = 需开孔（含圆角 R）｜ 灰色虚线 = 台面前口 ｜ 台面段由贴地地柜实时派生</text>`;
  s += `</svg>`;
  return s;
}

/* =============================================================
 * P1 / M25：水电点位图（墙面立面展开 + 点位表）
 *   每面墙 × 每个安装面画一块：墙外框 / 贴地柜与吊柜参考轮廓 / 台面线 /
 *   点位符号（类型色圆标 + 编号 P1…）+ 离地高标注；底部汇总点位表。
 *   定位：与设计师 / 水电工沟通的参考图，最终以现场定位与厂家说明为准。
 * ============================================================= */
export function buildUtilityPointsSVG(room, opts = {}) {
  const k = Number(opts.scale) || 0.14;          // mm → px
  const ML = 64, MT = 78, MR = 40, GAP = 54;
  const escTxt = (v) => String(v == null ? '' : v).replace(/[<>&"]/g, '');
  const fmt = (v) => (Math.round(v * 10) / 10).toFixed(1);
  const walls = (room && room.walls) || [];
  const cabs = (room && room.cabinets) || [];

  const blocks = [];
  const table = [];
  walls.forEach((w) => {
    if (!w) return;
    const pts = Array.isArray(w.points) ? w.points : [];
    if (!pts.length) return;
    const L = Math.max(300, Number(w.length) || 4200);
    const H = Math.max(1000, Number(w.height) || 2800);
    const sides = [...new Set(pts.map((p) => (Number(p.side) < 0 ? -1 : 1)))];
    sides.forEach((side) => {
      const list = pts.filter((p) => (Number(p.side) < 0 ? -1 : 1) === side);
      blocks.push({ wall: w, side, list, L, H });
      list.forEach((p) => {
        const ty = POINT_TYPES[p.type] || POINT_TYPES.socket10;
        table.push({
          no: 'P' + (table.length + 1), wallName: w.name || w.id, side,
          name: ty.name, color: ty.color, short: ty.short,
          x: Math.round(Number(p.x) || 0), h: Math.round(Number(p.h) || 0),
        });
      });
    });
  });

  const maxL = blocks.length ? Math.max(...blocks.map((b) => b.L)) : 0;
  const contentW = Math.max(620, maxL * k + 60, 620);
  const vbW = Math.round(ML + contentW + MR);
  const bodyH = blocks.reduce((a, b) => a + b.H * k + 30 + GAP, 0);
  const tableH = table.length ? 44 + table.length * 20 + 16 : 0;
  const vbH = Math.round(MT + bodyH + tableH + 34);

  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${vbW}" height="${vbH}" viewBox="0 0 ${vbW} ${vbH}">`;
  s += `<style>text{font-family:"Microsoft YaHei","PingFang SC",Arial,sans-serif}</style>`;
  s += `<rect x="0" y="0" width="${vbW}" height="${vbH}" fill="#ffffff"/>`;
  s += `<text x="${ML}" y="26" font-size="13" fill="${INK}" font-weight="700">柜立方 CabiCube · 水电点位图${opts.title ? ' · ' + escTxt(opts.title) : ''}</text>`;
  s += `<text x="${ML}" y="44" font-size="8.5" fill="#9aa0a8">墙面立面展开 ｜ 点位坐标为「沿墙距左 x + 离地高 h」｜ 单位 mm ｜ 仅供与水电工沟通，最终以现场定位为准</text>`;

  if (!blocks.length) {
    s += `<text x="${ML}" y="${MT + 24}" font-size="11" fill="${INK2}">当前空间没有水电点位。</text></svg>`;
    return s;
  }

  let top = MT;
  let idx = 0;
  blocks.forEach((b) => {
    const W = b.L * k, H = b.H * k;
    const x0 = ML, y0 = top;
    const wname = escTxt(b.wall.name || b.wall.id);
    s += `<text x="${x0}" y="${y0 - 8}" font-size="10.5" fill="${INK}" font-weight="700" data-points-wall="${escTxt(b.wall.id)}">${wname} · ${b.side < 0 ? '背面' : '正面'} · ${b.list.length} 个点位 · ${b.L} × ${b.H}</text>`;
    s += `<rect x="${fmt(x0)}" y="${fmt(y0)}" width="${fmt(W)}" height="${fmt(H)}" fill="#fafbfc" stroke="${INK}" stroke-width="1"/>`;
    s += `<line x1="${fmt(x0)}" y1="${fmt(y0 + H)}" x2="${fmt(x0 + W)}" y2="${fmt(y0 + H)}" stroke="${INK}" stroke-width="2"/>`;
    /* 柜体 / 台面参考 */
    cabs.forEach((cb) => {
      if (!cb || cb.hidden) return;
      if (String(cb.wallId || '') !== String(b.wall.id || '')) return;
      if ((Number(cb.side) < 0 ? -1 : 1) !== b.side) return;
      const rx = x0 + (Number(cb.x) || 0) * k, ry = y0 + (Number(cb.y) || 0) * k;
      const rw = (Number(cb.w) || 0) * k, rh = (Number(cb.h) || 0) * k;
      s += `<rect x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(rw)}" height="${fmt(rh)}" fill="none" stroke="#c7ccd4" stroke-width="0.7" stroke-dasharray="3 3"/>`;
    });
    if (b.wall.counter && b.wall.counter.on) {
      counterRuns(b.wall, cabs, b.side).forEach((run) => {
        const rx = x0 + run.x1 * k, ry = y0 + run.topY * k;
        s += `<rect x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt((run.x2 - run.x1) * k)}" height="${fmt(Math.max(2, (b.wall.counter.thick || 20) * k))}" fill="#e9dcc4" stroke="#b98a4d" stroke-width="0.5"/>`;
      });
    }
    /* 点位符号 + 编号 + 离地高 */
    b.list.forEach((p) => {
      idx++;
      const row = table[idx - 1];
      const ty = POINT_TYPES[p.type] || POINT_TYPES.socket10;
      const cx = x0 + (Number(p.x) || 0) * k;
      const cy = y0 + (b.H - (Number(p.h) || 0)) * k;
      s += `<g data-point-no="${row.no}" data-point-type="${escTxt(p.type)}">`;
      s += `<line x1="${fmt(cx)}" y1="${fmt(cy)}" x2="${fmt(cx)}" y2="${fmt(y0 + H)}" stroke="${ty.color}" stroke-width="0.5" stroke-dasharray="2 3" opacity="0.55"/>`;
      s += `<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="8.5" fill="${ty.color}" stroke="#ffffff" stroke-width="1.6"/>`;
      s += `<text x="${fmt(cx)}" y="${fmt(cy + 3.4)}" text-anchor="middle" font-size="${ty.short.length > 2 ? 6.4 : 8}" fill="#ffffff" font-weight="700">${escTxt(ty.short)}</text>`;
      s += `<text x="${fmt(cx)}" y="${fmt(cy - 12)}" text-anchor="middle" font-size="8" fill="${INK}" font-weight="700">${row.no}</text>`;
      s += `<text x="${fmt(cx)}" y="${fmt(cy + 20)}" text-anchor="middle" font-size="7" fill="${INK2}">离地 ${row.h}</text>`;
      s += `</g>`;
    });
    /* 沿墙 x 标注（点位在墙左上角投影） */
    top += H + 30 + GAP;
  });

  /* 点位表 */
  if (table.length) {
    const ty0 = top;
    s += `<text x="${ML}" y="${ty0 + 12}" font-size="10.5" fill="${INK}" font-weight="700">点位表（共 ${table.length} 个）</text>`;
    const cols = [0, 54, 190, 300, 370, 450];
    ['编号', '类型', '所在墙 · 面', '沿墙 x', '离地高', '备注'].forEach((t, i) => {
      s += `<text x="${ML + cols[i]}" y="${ty0 + 32}" font-size="8.5" fill="${INK2}" font-weight="700">${t}</text>`;
    });
    s += `<line x1="${ML}" y1="${ty0 + 38}" x2="${ML + 520}" y2="${ty0 + 38}" stroke="${INK}" stroke-width="0.6"/>`;
    table.forEach((r, i) => {
      const yy = ty0 + 54 + i * 20;
      s += `<circle cx="${ML + 24}" cy="${yy - 3}" r="6.5" fill="${r.color}"/>`;
      s += `<text x="${ML + 24}" y="${yy}" text-anchor="middle" font-size="${r.short.length > 2 ? 4.8 : 6}" fill="#fff" font-weight="700">${escTxt(r.short)}</text>`;
      s += `<text x="${ML + cols[0] + 14}" y="${yy}" font-size="8.5" fill="${INK}" font-weight="700">${r.no}</text>`;
      s += `<text x="${ML + cols[1]}" y="${yy}" font-size="8.5" fill="${INK}">${escTxt(r.name)}</text>`;
      s += `<text x="${ML + cols[2]}" y="${yy}" font-size="8.5" fill="${INK2}">${escTxt(r.wallName)} · ${r.side < 0 ? '背面' : '正面'}</text>`;
      s += `<text x="${ML + cols[3]}" y="${yy}" font-size="8.5" fill="${INK2}">距左 ${r.x}</text>`;
      s += `<text x="${ML + cols[4]}" y="${yy}" font-size="8.5" fill="${INK2}">离地 ${r.h}</text>`;
      s += `<text x="${ML + cols[5]}" y="${yy}" font-size="8" fill="#9aa0a8">插座/角阀避开水槽正后与灶具正上</text>`;
    });
  }
  s += `</svg>`;
  return s;
}
