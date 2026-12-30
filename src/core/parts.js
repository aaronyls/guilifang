/* =============================================================
 * 板件模型：cabinet → Part[]（开料单 / BOM 的唯一数据源）
 *
 * 设计参考 Manwe-777/furniture-designer 的做法：
 *   3D 视图、开料单、报价、排料，都只是 Part[] 的「视图」，
 *   几何与尺寸只算一次，三者天然一致、可单测。
 *
 * 尺寸口径（板式家具通用做法）：
 *   - 侧板夹顶底板：侧板全高 = 柜身净高 oh，顶/底板长 = ow − 2T
 *   - 背板：外盖贴背 → 柜身板深 = D − 背板厚，背板 = (ow−2T) × (oh−2T)
 *           四边进槽 → 柜身板深 = D，背板 = 内空 + 四周各 6mm 入槽量
 *   - 层板/中竖板：深度再减前缩 inset（活动层板比柜浅 10–20mm）
 *   - 门板/抽面/翻门：按扇拆分，四周各减门缝 DOOR_GAP_MM
 *
 * 封边扣减（参考 rbm13s/QuadFurn 的「净锯尺寸」）：
 *   成品尺寸 − 该方向两条边的封边厚度 = 开料净锯尺寸
 *   边命名：l1/l2 = 长 L 方向的两端（边长 W）
 *           w1/w2 = 宽 W 方向的两条长边（边长 L）
 * ============================================================= */

import { bodyOf, plinthOf, cabinetDividerSegments, shelfTypeOf, railsOf, panelAsCell, spanInset, cabinetPlanFrame } from './cabinet.js';
import { outlineUnionArea } from './geometry.js';
import { floorplanSegments, planOutlineWorld } from './planGeom.js';
import { doorLeaves, DOOR_GAP_MM } from './handles.js';
import { MATERIALS } from '../data/materials.js';
/* M19：柜体非破坏性适配（读时派生，不改 cells/panels） */
import { fixtureDrops, fixtureCutouts, counterRuns, counterReference } from './fixtures.js';
import {
  MATERIAL_PRICE, BAND_PRICE_PER_M, HARDWARE_PRICE, SHEET_AREA, thickFactor, LABOR_FACTOR,
  BOARD_TYPES, BOARD_BODY_DEFAULT, BOARD_DOOR_DEFAULT, SPECIAL_PANEL_MATS, boardUnitPrice,
  PROJECTION_BOARD_COEF, PROJECTION_BODY_SHARE, PROJECTION_DOOR_SHARE,
} from '../data/prices.js';

export const PART_ROLE_NAMES = {
  sideL: '左侧板',
  sideR: '右侧板',
  top: '顶板',
  bottom: '底板',
  back: '背板',
  shelf: '层板',
  divider: '中竖板',
  door: '门板',
  drawer: '抽面',
  flip: '翻门',
  kick: '踢脚板',
  bottomSide: '底部侧板',
  support: '支撑板',
  railH: '横拉条',
  railV: '竖拉条',
  topFill: '顶封板',
  topFillL: '顶封板左侧板',
  topFillR: '顶封板右侧板',
  fillL: '左侧收口板',
  fillR: '右侧收口板',
};

/* 板件归组（用于开料单分组显示） */
export const PART_GROUPS = {
  柜身: ['sideL', 'sideR', 'top', 'bottom', 'back'],
  底座: ['bottomSide', 'support', 'kick'],
  内部分隔: ['shelf', 'divider'],
  结构加强: ['railH', 'railV'],
  门板: ['door', 'drawer', 'flip'],
  收口封板: ['kick', 'topFill', 'topFillL', 'topFillR', 'fillL', 'fillR'],
};

/* 背板安装方式（影响开料尺寸与装配） */
export const BACK_MODE_NAMES = { overlay: '外盖贴背', groove: '四边进槽' };
const GROOVE_DEEP = 8;  // 进槽：背板前表面距柜背（槽深）
const GROOVE_IN = 6;    // 进槽：背板四边各伸入 6mm

const r2 = (v) => Math.round(v * 100) / 100;
/* M19：分格线段是否被功能位扣掉（BOM 板件与五金共用同一判据） */
const segDropped = (list, s) => list.some((d) => Math.abs(d.pos - s.pos) < 1 && Math.abs(d.a - s.a) < 1 && Math.abs(d.b - s.b) < 1);

/* 背板厚度：按 specs.back 文案解析 */
export function backThickness(spec = {}) {
  const name = spec.back || '9mm 背板';
  if (name === '无背板') return 0;
  if (name.startsWith('5')) return 5;
  if (name.startsWith('18')) return 18;
  return 9;
}

/* 柜身板材材质：优先取柜体板材设定，否则跟随第一块非开放格面板 */
function bodyMatOf(cb) {
  const sp = cb.specs || {};
  if (sp.bodyMat) return sp.bodyMat;
  const solid = (cb.cells || []).find((c) => c.type !== 'open');
  return (solid && solid.mat) || ((cb.cells || [])[0] || {}).mat || 'cream';
}

/**
 * 生成一个柜体的板件清单
 * @param {object} cb 柜体
 * @param {{skip?: string[], wall?: object}} [opts]
 *   opts.wall = 功能位所在的墙段（带 fixtures / counter）。**不传则行为与 M18 完全一致**。
 * @returns {Array<object>} Part[]
 */
export function buildParts(cb, opts = {}) {
  const sp = cb.specs || {};
  const skip = new Set(opts.skip || []);
  const drops = opts.wall && Array.isArray(opts.wall.fixtures) ? fixtureDrops(cb, opts.wall) : null;
  if (drops) {
    if (drops.hideParts.back) skip.add('back');
    if (drops.hideParts.bottom) skip.add('bottom');
    if (drops.hideParts.top) skip.add('top');
    if (drops.hideParts.kick) skip.add('kick');
  }
  const body = bodyOf(cb);
  const t = Math.max(9, Math.round(Number(sp.thick) || 18));
  const D = Math.max(100, Math.round(Number(cb.d) || 600));
  const band = Math.max(0, Number(sp.band == null ? 1 : sp.band) || 0);
  const bt = backThickness(sp);
  const inset = Math.max(0, Math.round(Number(sp.inset) || 0));
  const ow = Math.round(body.ow);
  const oh = Math.round(body.oh);
  const hp = sp.hideParts || {};
  const mat = bodyMatOf(cb);
  const backMat = sp.backMat || mat;
  /* 背板安装方式（v1.6）：
   *   overlay 外盖贴背 → 背板盖在柜身背面，柜身板深 = D − 背板厚
   *   groove  四边进槽 → 柜身板通深 D，背板嵌进距背 8mm 的槽内，四边各入槽 6mm
   */
  const backMode = sp.backMode === 'groove' ? 'groove' : 'overlay';
  const partDepth = Math.max(60, D - (backMode === 'overlay' ? bt : 0));
  const innerZ = backMode === 'overlay' ? bt : GROOVE_DEEP + bt;
  const innerDepth = Math.max(60, D - innerZ - inset);

  const rows = [];
  const seen = new Map();

  /** 添加一块板（同规格自动合并数量） */
  function add(role, L, W, T, banding, extra = {}) {
    if (skip.has(role)) return null;
    const Lv = Math.max(1, Math.round(L));
    const Wv = Math.max(1, Math.round(W));
    const Tv = Math.max(1, Math.round(T));
    const m = extra.mat || mat;
    /* variant：同尺寸但工艺不同的板件不能并成一行（活动/固定层板、进槽/外盖背板） */
    const key = [role, Lv, Wv, Tv, m, banding.l1, banding.l2, banding.w1, banding.w2, extra.variant || ''].join('|');
    const hit = seen.get(key);
    if (hit) { hit.qty += 1; return hit; }
    const row = {
      role,
      label: extra.label || PART_ROLE_NAMES[role] || role,
      L: Lv,
      W: Wv,
      T: Tv,
      mat: m,
      banding: { ...banding },
      grain: extra.grain || (Lv >= Wv ? 'L' : 'W'),
      qty: 1,
      note: extra.note || '',
    };
    seen.set(key, row);
    rows.push(row);
    return row;
  }

  /* ---- 1. 柜身：侧板 / 顶底板 / 背板 ----
   * 顶板工艺：
   *   topStyle='side' 侧盖顶 → 侧板通到顶，顶板长 = 柜宽 − 2 板厚（夹在两侧板之间）
   *   topStyle='top'  顶盖侧 → 顶板通长 = 柜宽，侧板高 = 柜身高 − 板厚（压在顶板下）
   * 底板固定侧盖底（侧板到底，底板夹中间）。
   */
  const topOver = (sp.topStyle || 'side') === 'top';
  const sideH = topOver ? Math.max(1, oh - t) : oh;
  const sideNote = topOver ? '前沿封边，顶盖侧：侧板压顶板下' : '前沿封边，侧盖顶：侧板通到顶';
  if (!hp.left) add('sideL', sideH, partDepth, t, { l1: 0, l2: 0, w1: 0, w2: band }, { note: sideNote });
  if (!hp.right) add('sideR', sideH, partDepth, t, { l1: 0, l2: 0, w1: 0, w2: band }, { note: sideNote });
  if (!hp.top) {
    add('top', topOver ? ow : ow - 2 * t, partDepth, t,
      { l1: topOver ? band : 0, l2: topOver ? band : 0, w1: 0, w2: band },
      { note: topOver ? '顶盖侧：顶板通长，两端封边' : '侧盖顶：夹在两侧板之间' });
  }
  if (!hp.bottom) add('bottom', ow - 2 * t, partDepth, t, { l1: 0, l2: 0, w1: 0, w2: band }, { note: '夹在两侧板之间' });
  if (!hp.back && bt > 0) {
    const gIn = backMode === 'groove' ? 2 * GROOVE_IN : 0;
    add('back', ow - 2 * t + gIn, oh - 2 * t + gIn, bt, { l1: 0, l2: 0, w1: 0, w2: 0 }, {
      mat: backMat,
      variant: backMode,
      note: backMode === 'groove'
        ? `四边进槽：槽深 ${GROOVE_DEEP}，四周各入槽 ${GROOVE_IN}（尺寸已含入槽量），不封边`
        : '外盖贴背：盖住柜身背面，按内空尺寸，不封边',
    });
  }

  /* ---- 2. 层板 / 中竖板（按实际分格线段，局部层板也正确）----
   * 端点让位：贴柜身外框的一端让出一块板厚（被侧板/顶底板夹住），
   * 接层板的一端让半个板厚（层板中心线压在分格线上）。
   */
  const seg = cabinetDividerSegments(cb);
  seg.h.forEach((s) => {
    if (drops && segDropped(drops.shelves, s)) return;
    const L = spanInset(cb, 'h', s.a, s.b).len;
    if (L < 20) return;
    const st = shelfTypeOf(cb, s.pos);
    const row = add('shelf', L, innerDepth, t, { l1: band, l2: band, w1: 0, w2: band }, {
      variant: st,
      label: st === 'fixed' ? '固定层板' : '活动层板',
      note: st === 'fixed'
        ? '固定层板：两端固定（三合一 / 木销），不打排钻'
        : '活动层板：两端 + 前沿封边，两侧 32mm 排钻（4 个层板销）',
    });
    if (row) row.shelfType = st;
  });
  seg.v.forEach((s) => {
    if (drops && segDropped(drops.dividers, s)) return;
    const L = spanInset(cb, 'v', s.a, s.b).len;
    if (L < 20) return;
    add('divider', L, innerDepth, t, { l1: band, l2: band, w1: 0, w2: band }, { note: '竖板：两端 + 前沿封边' });
  });

  /* ---- 2.5 拉条（结构加强件，跨度大时防止层板下垂）---- */
  if (!hp.rails) {
    railsOf(cb).forEach((r) => {
      add(r.dir === 'h' ? 'railH' : 'railV', r.span, r.width, t, { l1: 0, l2: 0, w1: 0, w2: 0 }, {
        variant: r.dir,
        note: `${r.name} ${r.width}×${t}，长 ${r.span}；位于柜身${r.dir === 'h' ? '顶下' : '左起'} ${r.pos}mm`,
      });
    });
  }

  /* ---- 3. 门板 / 抽面 / 翻门（四边封边，四周减门缝）---- */
  const dT = Math.max(9, t);
  (cb.cells || []).forEach((c, ci) => {
    if (c.hidden || c.type === 'open') return;
    if (drops && drops.cells.includes(ci)) return;
    const leaves = c.type === 'door' ? doorLeaves(c) : [{ w: c.w }];
    const dh = Math.max(20, c.h - DOOR_GAP_MM * 2);
    const role = c.type === 'drawer' ? 'drawer' : (c.type === 'door' ? 'door' : 'flip');
    leaves.forEach((lf) => {
      const dw = Math.max(20, lf.w - DOOR_GAP_MM * 2);
      const note = role === 'door' ? '四边封边，四周减 3mm 门缝' : '四边封边';
      add(role, dw, dh, dT, { l1: band, l2: band, w1: band, w2: band }, { mat: c.mat || mat, note });
    });
  });

  /* ---- 3b. 跨格门板：两个开放格共用一块门板，按合并后的包围盒出料 ---- */
  (cb.panels || []).forEach((p) => {
    if (drops && drops.panels.includes(p.pid)) return;
    const synth = panelAsCell(p);
    const leaves = doorLeaves(synth);
    const dh = Math.max(20, p.h - DOOR_GAP_MM * 2);
    leaves.forEach((lf) => {
      const dw = Math.max(20, lf.w - DOOR_GAP_MM * 2);
      add('door', dw, dh, dT, { l1: band, l2: band, w1: band, w2: band }, {
        mat: p.mat || mat,
        variant: 'span',
        note: '跨格门板（覆盖两个开放格），四边封边，四周减 3mm 门缝',
      });
    });
  });

  /* ---- 3c. M19：功能位同饰面装饰门（front:'panel'，覆盖区原门被扣后补一块） ---- */
  if (drops) {
    drops.decorDoors.forEach((dd) => {
      add('door', Math.max(20, dd.w - DOOR_GAP_MM * 2), Math.max(20, dd.h - DOOR_GAP_MM * 2), dT,
        { l1: band, l2: band, w1: band, w2: band }, {
          mat: dd.mat || mat,
          variant: 'fixtureDoor',
          note: `${dd.label}；四周减 3mm 门缝，需配电磁/反弹器或按电器面板开连接件`,
        });
    });
  }

  /* ---- 4. 底座：底部侧板 / 支撑板 / 踢脚板 ----
   * 柜身离地（bottom>0）且设了脚线高度（plinthH>0）时，底部由三件组成：
   *   底部侧板 ×2 —— 托住柜身，与柜身侧板同一垂直面
   *   支撑板   —— 中竖板向下延伸，前后让开背板与踢脚板
   *   踢脚板   —— 前脸横板，深度方向后退 plinthBack
   */
  const plinth = plinthOf(cb, body.bottom);
  /* 柜身离地就必须有底座结构；踢脚板只是「装不装」的选择 */
  if (plinth.hasBase && !(drops && drops.hideParts.plinth)) {
    if (!hp.left) add('bottomSide', body.bottom, partDepth, t, { l1: band, l2: 0, w1: 0, w2: 0 },
      { note: '底座左侧板，托住柜身' });
    if (!hp.right) add('bottomSide', body.bottom, partDepth, t, { l1: band, l2: 0, w1: 0, w2: 0 },
      { note: '底座右侧板，托住柜身' });
    const supDepth = Math.max(50, partDepth - plinth.plinthBack);
    seg.v.forEach((s) => {
      const L = Math.min(body.bottom, s.b - s.a);
      if (L < 50) return;
      add('support', L, supDepth, t, { l1: 0, l2: 0, w1: 0, w2: 0 },
        { note: '支撑板：中竖板向下延伸，避让踢脚板' });
    });
    if (plinth.hasKick) {
      add('kick', ow - 2 * t, Math.min(body.bottom, plinth.plinthH), t,
        { l1: band, l2: band, w1: 0, w2: band },
        { note: `踢脚板，高 ${plinth.plinthH}，深度后退 ${plinth.plinthBack}` });
    }
  }

  const topFill = sp.topFill || 'none';
  if (body.top > 0 && topFill !== 'none') {
    const h = topFill === 'shadow' ? Math.min(18, body.top) : body.top;
    /* 顶封板工艺（M2.1，用户确认 A 方案）：前 + 左 + 右三面竖板围合、内部中空，
     * 靠墙一面不封 —— 开料单从「一块整板」拆成「前板 + 左右侧板」三块：
     *   前板   role 仍是 topFill（r4 / 2D 立面 / 三视图按它断言满柜宽 × 留空高）
     *          成品 = 柜身宽 ow × 顶留空高 body.top × 板厚 t
     *   左右侧板 role topFillL / topFillR
     *          成品 = 柜身深 partDepth（= 柜深 D − 背板厚 bt，与柜身侧板同深）
     *                 × 顶留空高 body.top × 板厚 t
     * 前板与侧板在柜角有 t×t 的工艺搭接（正常碰角做法），不另扣面积。
     * 暗影线（shadow）只是前脸一条暗缝，不产生三块板。 */
    add('topFill', ow, h, t, { l1: band, l2: band, w1: 0, w2: band },
      { note: topFill === 'shadow'
        ? '暗影线（内缩 20mm）'
        : '顶封板前板：满柜宽 × 顶留空高；三面围合（前 + 左 + 右），靠墙一侧不封' });
    if (topFill === 'board') {
      const sideNote = `顶封板侧板（三面围合，靠墙一侧不封），深 = 柜身深 ${partDepth}`
        + `（柜深 ${D} − 背板厚 ${bt}），前沿竖边 + 底边封边`;
      add('topFillL', partDepth, h, t, { l1: 0, l2: band, w1: 0, w2: band }, { note: sideNote });
      add('topFillR', partDepth, h, t, { l1: 0, l2: band, w1: 0, w2: band }, { note: sideNote });
    }
  }

  const fillL = Math.max(0, Math.round(Number(sp.fillL) || 0));
  const fillR = Math.max(0, Math.round(Number(sp.fillR) || 0));
  if (fillL > 0) {
    add('fillL', Math.round(cb.h), fillL, t, { l1: 0, l2: 0, w1: 0, w2: band },
      { note: '现场按实测缝裁切，写单时留 5mm 余量' });
  }
  if (fillR > 0) {
    add('fillR', Math.round(cb.h), fillR, t, { l1: 0, l2: 0, w1: 0, w2: band },
      { note: '现场按实测缝裁切，写单时留 5mm 余量' });
  }

  /* ---- 5. 净锯尺寸 / 封边米数 / 面积 ---- */
  rows.forEach((p, i) => {
    p.id = 'p' + (i + 1);
    p.code = (opts.code || '') + 'P' + String(i + 1).padStart(2, '0');
    p.cabId = cb.id;
    p.cabName = cb.name;
    const b = p.banding;
    p.netL = Math.max(1, r2(p.L - b.l1 - b.l2));
    p.netW = Math.max(1, r2(p.W - b.w1 - b.w2));
    const one = (b.l1 > 0 ? p.W : 0) + (b.l2 > 0 ? p.W : 0) + (b.w1 > 0 ? p.L : 0) + (b.w2 > 0 ? p.L : 0);
    p.bandM = r2((one * p.qty) / 1000);
    p.area = r2((p.netL * p.netW * p.qty) / 1000000);
    p.banded = b.l1 + b.l2 + b.w1 + b.w2 > 0;
  });

  return rows;
}

/* ---------- 五金统计 ---------- */
export function cabinetHardware(cb, opts = {}) {
  const hw = { hinge: 0, bar: 0, dot: 0, slide: 0, pin: 0 };
  const drops = opts.wall && Array.isArray(opts.wall.fixtures) ? fixtureDrops(cb, opts.wall) : null;
  (cb.cells || []).forEach((c, i) => {
    if (c.hidden) return;
    if (drops && drops.cells.includes(i)) return;
    if (c.type === 'door') {
      const n = doorLeaves(c).length;
      const per = c.h > 1600 ? 4 : (c.h > 1000 ? 3 : 2);
      hw.hinge += n * per;
    }
    if (c.type === 'drawer') hw.slide += 1;
    const leaves = c.type === 'door' ? doorLeaves(c).length : 1;
    if (c.handle === 'bar') hw.bar += leaves;
    else if (c.handle === 'dot') hw.dot += leaves;
  });
  const seg = cabinetDividerSegments(cb);
  /* 层板销只配活动层板：每层两侧各 2 个 = 4 个；固定层板走三合一 / 木销 */
  seg.h.forEach((s) => {
    if (drops && segDropped(drops.shelves, s)) return;
    if (shelfTypeOf(cb, s.pos) !== 'fixed') hw.pin += 4;
  });
  return hw;
}

/* ---------- 投影面积（M9/T4.3：轮廓并集口径） ----------
 * 定义：柜体投影到**所在墙面**所占的面积 —— 同一面墙上重叠的柜体按并集只算一次。
 *
 * 两个入口，口径各自唯一：
 *   wallProjectionArea(wallView) 单面墙的投影并集（立面 x-y 平面）
 *   roomProjectionArea(room)     整个空间 = 各面墙分别并集后相加（不同墙的投影面不同，
 *                                **不能**跨墙合并区间，否则 L 型转角处会互相吃掉）
 *   roomPlanFootprintArea(room)  平面轮廓并集面积（占地口径，走 outlineUnionArea）
 *
 * 旋转柜（cabinet.rotation）的沿墙跨度不是 cb.w，而是 footprint 的 u 跨度
 * （90° 时沿墙 = 进深 d）—— 统一由 cabinetPlanFrame 给出，别在这里另写一套。
 */
export function cabinetFacadeRect(cb) {
  const fr = cabinetPlanFrame(cb);
  const x = Number(cb.x) || 0;
  const y = Number(cb.y) || 0;
  return { x1: x, y1: y, x2: x + fr.extent.u1, y2: y + Math.max(0, Number(cb.h) || 0) };
}

/* 矩形并集面积（Y 轴扫线 + X 区间合并），单位 ㎡ */
function unionRectArea(rects) {
  if (!rects.length) return 0;
  const ys = [...new Set(rects.flatMap((r) => [r.y1, r.y2]))].sort((a, b) => a - b);
  let area = 0;
  for (let i = 0; i < ys.length - 1; i++) {
    const y1 = ys[i], y2 = ys[i + 1];
    const bandH = y2 - y1;
    if (bandH <= 0) continue;
    const iv = rects
      .filter((r) => r.y1 <= y1 && r.y2 >= y2)
      .map((r) => [r.x1, r.x2])
      .sort((a, b) => a[0] - b[0]);
    let cov = 0, cur = null;
    for (const [a, b] of iv) {
      if (!cur) { cur = [a, b]; continue; }
      if (a <= cur[1]) { cur[1] = Math.max(cur[1], b); }
      else { cov += cur[1] - cur[0]; cur = [a, b]; }
    }
    if (cur) cov += cur[1] - cur[0];
    area += (cov / 1000) * (bandH / 1000);
  }
  return Math.round(area * 100) / 100;
}

/** 单面墙的柜体投影面积（㎡）：重叠柜体取并集 */
export function wallProjectionArea(wallView) {
  const rects = ((wallView && wallView.cabinets) || [])
    .filter((c) => !c.hidden && c.w > 0 && c.h > 0)
    .map(cabinetFacadeRect)
    .filter((r) => r.x2 > r.x1 && r.y2 > r.y1);
  return unionRectArea(rects);
}

/**
 * 柜体投影面积（㎡）—— 兼容旧入口 `cabinetFootprintArea(wall)`。
 * 传入 room（带 walls[]）时按墙分组：每面墙各自并集后相加；
 * 传入单墙视图（只有 cabinets）时等价于 wallProjectionArea。
 */
export function cabinetFootprintArea(wall) {
  if (!wall) return 0;
  const walls = Array.isArray(wall.walls) ? wall.walls : null;
  const cabs = wall.cabinets || [];
  if (!walls || walls.length <= 1) return wallProjectionArea(wall);
  const keys = walls.map((w) => w.id);
  const first = keys[0] || '';
  const buckets = new Map(keys.map((k) => [k, []]));
  cabs.forEach((c) => {
    /* 归属缺失/失效的柜子归到第一面墙，避免「看不见的面积」 */
    const k = keys.includes(c.wallId) ? c.wallId : first;
    buckets.get(k).push(c);
  });
  let total = 0;
  keys.forEach((k) => { total += wallProjectionArea({ cabinets: buckets.get(k) }); });
  return Math.round(total * 100) / 100;
}

/** 整个空间的投影面积（㎡）= 各墙并集之和 */
export function roomProjectionArea(room) {
  return cabinetFootprintArea(room);
}

/**
 * 平面轮廓并集面积（㎡）—— 占地口径。
 * 用每柜的**平面 footprint**（含圆角圆弧采样）在平面世界坐标里求并集，
 * 转角处两柜交叠只算一次；与墙面投影面积是两个不同口径，别混用。
 */
export function roomPlanFootprintArea(room) {
  const walls = (room && room.walls) || [];
  if (!walls.length) return 0;
  const segs = floorplanSegments(room);
  const byId = new Map(segs.map((sg) => [sg.id, sg]));
  const fallback = segs[Number((room && room.activeWallIdx) || 0)] || segs[0];
  const poly = [];
  ((room && room.cabinets) || []).forEach((cb) => {
    if (cb.hidden || !(cb.w > 0) || !(cb.d > 0)) return;
    const sg = byId.get(cb.wallId) || fallback;
    if (!sg) return;
    const pts = planOutlineWorld(sg, cb);
    if (pts && pts.length >= 3) poly.push(pts);
  });
  if (!poly.length) return 0;
  return Math.round((outlineUnionArea(poly) / 1000000) * 100) / 100;
}

/* ---------- 整墙 BOM ---------- */
/**
 * @param {object} wall
 * @param {{boardBody?:string, boardDoor?:string, boardPrices?:object}} [opts] 板材类型 + 自定义单价覆盖
 * @returns {{parts:Array, byCab:Array, hardware:object, summary:object}}
 */
export function buildBOM(wall, opts = {}) {
  const parts = [];
  const byCab = [];
  const extras = [];
  const hardware = { hinge: 0, bar: 0, dot: 0, slide: 0, pin: 0 };
  const cabs = wall.cabinets || [];
  /* M19：w 可能是 room（带 walls[]）或单墙视图；按柜体所属墙段找功能位 */
  const segs = Array.isArray(wall.walls) ? wall.walls : (Array.isArray(wall.fixtures) ? [wall] : []);
  const segOf = (cb) => segs.find((w) => w.id === cb.wallId) || (segs.length === 1 ? segs[0] : null);

  cabs.forEach((cb, i) => {
    if (cb.hidden) return;
    const seg = segOf(cb);
    const rows = buildParts(cb, { code: 'G' + (i + 1) + '-', wall: seg });
    rows.forEach((p) => parts.push(p));
    const dp = seg && Array.isArray(seg.fixtures) ? fixtureDrops(cb, seg) : null;
    if (dp) dp.extras.forEach((e) => extras.push({ ...e, cabId: cb.id, cabName: cb.name }));
    const hw = cabinetHardware(cb, { wall: seg });
    Object.keys(hardware).forEach((k) => { hardware[k] += hw[k]; });
    byCab.push({ id: cb.id, name: cb.name, index: i, count: rows.length, pieces: rows.reduce((a, p) => a + p.qty, 0) });
  });

  /* M19：台面开孔图数据 + 参考项（报价单「参考项」单独列，不进板材 total 公式） */
  const cutouts = segs.flatMap((w) => fixtureCutouts(w, cabs));
  const counter = segs.map((w) => counterReference(w, cabs)).reduce((a, r) => {
    a.items.push(...r.items);
    a.total += r.total;
    a.on = a.on || r.on;
    return a;
  }, { on: false, items: [], total: 0, mat: 'quartz', matName: '石英石' });

  return {
    parts, byCab, hardware, extras, cutouts, counter,
    summary: summarizeParts(parts, {
      hardware, boardBody: opts.boardBody, boardDoor: opts.boardDoor, boardPrices: opts.boardPrices,
      projectionArea: cabinetFootprintArea(wall),
    }),
  };
}

/* ---------- 汇总 ---------- */
/* 门板类板件（按「柜门板材」计价），其余按「柜体板材」计价 */
const DOOR_ROLES = new Set(['door', 'drawer', 'flip']);
export const COST_CAT_NAMES = { body: '柜体板材', door: '柜门板材', special: '特殊面板' };

/* ---------- M27：投影面积计价（整包综合单价） ----------
 * 投影面积由调用方给出（buildBOM 里用 cabinetFootprintArea(wall) 的并集口径）。
 * 综合单价从当前所选板材单价折算：柜体 / 柜门板价按 70% / 30% 加权 × 展开系数 3.6 × 综合系数 2.2。
 * 纯函数、无 store 依赖，unit 单测可直接跑。 */
export const PRICING_MODE_NAMES = { net: '按板件净面积', projection: '按投影面积' };

export function projectionPricing(opts = {}) {
  const bodyKey = BOARD_TYPES[opts.boardBody] ? opts.boardBody : BOARD_BODY_DEFAULT;
  const doorKey = BOARD_TYPES[opts.boardDoor] ? opts.boardDoor : BOARD_DOOR_DEFAULT;
  const bodyUnit = boardUnitPrice(bodyKey, opts.boardPrices);
  const doorUnit = boardUnitPrice(doorKey, opts.boardPrices);
  const area = Math.max(0, Number(opts.area) || 0);
  const blended = bodyUnit * PROJECTION_BODY_SHARE + doorUnit * PROJECTION_DOOR_SHARE;
  const unitRaw = blended * PROJECTION_BOARD_COEF * LABOR_FACTOR;
  const unit = Math.round(unitRaw);
  const total = Math.round(area * unit);
  return {
    area: r2(area),
    bodyKey, doorKey, bodyName: BOARD_TYPES[bodyKey].name, doorName: BOARD_TYPES[doorKey].name,
    bodyUnit, doorUnit,
    bodyShare: PROJECTION_BODY_SHARE, doorShare: PROJECTION_DOOR_SHARE,
    coef: PROJECTION_BOARD_COEF, factor: LABOR_FACTOR,
    blended: r2(blended), unitRaw: r2(unitRaw), unit, total,
  };
}

/**
 * @param {Array} parts
 * @param {{hardware?:object, boardBody?:string, boardDoor?:string, boardPrices?:object, projectionArea?:number}} opts
 *   boardBody / boardDoor：柜体 / 柜门板材类型 key（颗粒板 particle / 多层板 plywood /
 *   大芯板 blockboard / 实木板 solid）。boardPrices：工程级自定义单价覆盖表（缺省用默认价）。
 *   projectionArea：投影面积（㎡，并集口径）；不给则 projection.area = 0 / total = 0。
 *   面板花色（贴皮饰面）只影响外观不计价；玻璃 / 镜面 / 金属等特殊面材仍按饰面单价。
 */
export function summarizeParts(parts, opts = {}) {
  const bodyKey = BOARD_TYPES[opts.boardBody] ? opts.boardBody : BOARD_BODY_DEFAULT;
  const doorKey = BOARD_TYPES[opts.boardDoor] ? opts.boardDoor : BOARD_DOOR_DEFAULT;
  const bodyUnitBase = boardUnitPrice(bodyKey, opts.boardPrices);
  const doorUnitBase = boardUnitPrice(doorKey, opts.boardPrices);

  const map = new Map();
  let pieces = 0;
  let area = 0;
  let bandM = 0;
  let boardCost = 0;
  let boardBodyCost = 0;
  let boardDoorCost = 0;
  let specialCost = 0;
  let areaBody = 0;
  let areaDoor = 0;
  let areaSpecial = 0;
  let shelfFixed = 0;
  let shelfAdjustable = 0;
  let rails = 0;

  parts.forEach((p) => {
    pieces += p.qty;
    if (p.role === 'shelf') {
      if (p.shelfType === 'fixed') shelfFixed += p.qty; else shelfAdjustable += p.qty;
    }
    if (p.role === 'railH' || p.role === 'railV') rails += p.qty;
    area += (p.netL * p.netW * p.qty) / 1000000;
    bandM += p.bandM;
    /* 计价分类：柜体板材 / 柜门板材 / 特殊面板（玻璃·镜面·金属按饰面价） */
    const special = SPECIAL_PANEL_MATS.includes(p.mat);
    const cat = special ? 'special' : (DOOR_ROLES.has(p.role) ? 'door' : 'body');
    const key = cat + '|' + p.mat + '@' + p.T;
    let g = map.get(key);
    if (!g) { g = { cat, mat: p.mat, T: p.T, area: 0, pieces: 0, rows: 0 }; map.set(key, g); }
    g.area += (p.netL * p.netW * p.qty) / 1000000;
    g.pieces += p.qty;
    g.rows += 1;
  });

  const groups = [...map.values()].map((g) => {
    const unit = (g.cat === 'special'
      ? (MATERIAL_PRICE[g.mat] || 168)
      : (g.cat === 'door' ? doorUnitBase : bodyUnitBase)) * thickFactor(g.T);
    const cost = g.area * unit;
    boardCost += cost;
    if (g.cat === 'special') { specialCost += cost; areaSpecial += g.area; }
    else if (g.cat === 'door') { boardDoorCost += cost; areaDoor += g.area; }
    else { boardBodyCost += cost; areaBody += g.area; }
    return {
      cat: g.cat,
      mat: g.mat,
      T: g.T,
      rows: g.rows,
      pieces: g.pieces,
      area: r2(g.area),
      sheets: Math.max(1, Math.ceil(g.area / SHEET_AREA)),
      unit: Math.round(unit),
      cost: Math.round(cost),
    };
  }).sort((a, b) => b.area - a.area);

  const hw = opts.hardware || { hinge: 0, bar: 0, dot: 0, slide: 0, pin: 0 };
  const hardwareCost = Object.keys(HARDWARE_PRICE).reduce((a, k) => a + (hw[k] || 0) * HARDWARE_PRICE[k], 0);
  const bandCost = bandM * BAND_PRICE_PER_M;
  /* 各分项先取整再相加，保证界面上「柜体 + 柜门 + 特殊 = 板材」「板材 + 封边 + 五金 = 材料」逐级算术自洽 */
  const boardBodyR = Math.round(boardBodyCost);
  const boardDoorR = Math.round(boardDoorCost);
  const specialR = Math.round(specialCost);
  const boardR = boardBodyR + boardDoorR + specialR;
  const bandR = Math.round(bandCost);
  const hwR = Math.round(hardwareCost);
  const materialR = boardR + bandR + hwR;
  /* M27：投影面积计价（整包综合单价；与净面积明细并列返回，由报价弹窗按计价方式选用） */
  const projection = projectionPricing({
    area: opts.projectionArea, boardBody: opts.boardBody, boardDoor: opts.boardDoor, boardPrices: opts.boardPrices,
  });

  return {
    rows: parts.length,
    pieces,
    area: r2(area),
    areaBody: r2(areaBody),
    areaDoor: r2(areaDoor),
    areaSpecial: r2(areaSpecial),
    boardTypes: {
      body: bodyKey, bodyName: BOARD_TYPES[bodyKey].name, bodyUnit: bodyUnitBase,
      door: doorKey, doorName: BOARD_TYPES[doorKey].name, doorUnit: doorUnitBase,
    },
    sheets: groups.reduce((a, g) => a + g.sheets, 0),
    bandM: r2(bandM),
    groups,
    hardware: hw,
    shelves: { fixed: shelfFixed, adjustable: shelfAdjustable, total: shelfFixed + shelfAdjustable },
    rails,
    cost: {
      board: boardR,
      boardBody: boardBodyR,
      boardDoor: boardDoorR,
      special: specialR,
      band: bandR,
      hardware: hwR,
      material: materialR,
      factor: LABOR_FACTOR,
      total: Math.round(materialR * LABOR_FACTOR),
    },
    projection,
  };
}

/* ---------- 开料单 CSV ---------- */
const csvCell = (v) => {
  const s = String(v == null ? '' : v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

/**
 * @param {Array} parts
 * @param {{wallName?:string, summary?:object}} meta
 */
export function partsToCSV(parts, meta = {}) {
  const head = [
    '编号', '柜体', '板件', '材质', '厚', '成品长', '成品宽',
    '净锯长', '净锯宽', '封-端1', '封-端2', '封-长1', '封-长2',
    '封边(m)', '纹理', '数量', '面积(㎡)', '备注',
  ];
  const lines = [head.join(',')];
  parts.forEach((p) => {
    const b = p.banding;
    const matName = (MATERIALS[p.mat] || {}).name || p.mat;
    lines.push([
      p.code, p.cabName, p.label, matName, p.T, p.L, p.W,
      p.netL, p.netW, b.l1, b.l2, b.w1, b.w2,
      p.bandM, p.grain === 'L' ? '长纹' : '横纹', p.qty, p.area, p.note,
    ].map(csvCell).join(','));
  });

  const s = meta.summary;
  if (s) {
    lines.push('');
    lines.push(['汇总', meta.wallName || '', '', '', '', '', '', '', '', '', '', '', '', s.bandM, '', s.pieces, s.area, ''].map(csvCell).join(','));
    const bt = s.boardTypes || {};
    lines.push(['计价板材', bt.bodyName ? '柜体 ' + bt.bodyName : '', bt.doorName ? '柜门 ' + bt.doorName : '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''].map(csvCell).join(','));
    lines.push(['板材张数', s.sheets, '柜体板材费', s.cost.boardBody, '柜门板材费', s.cost.boardDoor, '特殊面板费', s.cost.special, '封边费', s.cost.band, '五金费', s.cost.hardware, '合计', s.cost.total].map(csvCell).join(','));
  }
  return lines.join('\r\n');
}
