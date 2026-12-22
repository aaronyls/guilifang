/* =============================================================
 * M13 / R2 搭建效率：柜内布局模板 + 场景模板 + 镜像（纯函数，无 store 依赖）
 *
 * ① LAYOUTS：柜内布局模板 —— 按「柜身净尺寸 ow × oh」生成单元格，
 *    铺满整个柜身、互不重叠、每格 ≥ MIN_CELL。柜宽够大时自动用多列分区（wide）。
 * ② SCENES：场景模板 —— 按活动墙宽高整墙排布多个柜体（每跨带自己的布局模板），
 *    返回 bay 描述数组 [{ x, y, w, h, d, layout, name, bottom, top, hinge }]，
 *    由 store.applyScene 落成真实柜体。
 * ③ mirrorCellsX：左右镜像单元格（x 翻转 + 单开门铰链左右互换）。
 *
 * 约定：单元格坐标相对柜身左上角，y 向下（与 cabinet.js / 2D 立面一致）。
 * ============================================================= */
import { MIN_CELL } from './cabinet.js';

/* ---------- ① 柜内布局模板 ----------
 * def：{ id, name, desc, mat?, rows: [[高度占比, 类型, 可选覆盖], …], wide?: [列…], wideMin? }
 * 占比之和 = 1（最后一行/列吃掉取整误差，保证严丝合缝铺满）。 */
export const LAYOUTS = [
  {
    id: 'wardrobe', name: '衣柜', desc: '顶柜 + 挂衣区 + 双抽屉',
    /* M14：所有带门的布局共用同一套行带（顶柜 0.16 / 主门 0.50 / 底部 0.34）——
     * 同一排门等高同向，相邻跨的把手才能在同一水平线；单开门铰链跨跨交替成对 */
    rows: [[0.16, 'door'], [0.50, 'door'], [0.17, 'drawer'], [0.17, 'drawer']],
    /* 宽柜（≥ 1500）：同样的行带复制成三列（每列都是 顶柜/挂衣/双抽），
     * 左·中列左开、右列右开 —— 中·右两列成对贴中缝，抽屉把手逐列对齐 */
    wideMin: 1500,
    /* 三列等宽（1800 → 600 / 600 / 600）：门宽一致 → 横拉手档位一致 → 成对门离缝相等 */
    wide: [
      { w: 1 / 3, rows: [[0.16, 'door'], [0.50, 'door'], [0.17, 'drawer'], [0.17, 'drawer']] },
      { w: 1 / 3, rows: [[0.16, 'door'], [0.50, 'door'], [0.17, 'drawer'], [0.17, 'drawer']] },
      { w: 1 / 3, rows: [[0.16, 'door'], [0.50, 'door'], [0.17, 'drawer'], [0.17, 'drawer']] },
    ],
  },
  {
    id: 'hanging', name: '挂衣', desc: '顶柜 + 挂衣区 + 底部开放格',
    rows: [[0.16, 'door'], [0.50, 'door'], [0.17, 'open'], [0.17, 'open']],
  },
  {
    id: 'shelves', name: '层板', desc: '顶柜 + 4 层开放层板',
    rows: [[0.16, 'door'], [0.21, 'open'], [0.21, 'open'], [0.21, 'open'], [0.21, 'open']],
  },
  {
    id: 'bookshelf', name: '书柜', desc: '5 层开放层板',
    rows: [[0.2, 'open'], [0.2, 'open'], [0.2, 'open'], [0.2, 'open'], [0.2, 'open']],
  },
  {
    id: 'shoes', name: '鞋柜', desc: '顶柜 + 5 层鞋格',
    rows: [[0.16, 'door'], [0.168, 'open'], [0.168, 'open'], [0.168, 'open'], [0.168, 'open'], [0.168, 'open']],
  },
  {
    id: 'drawers', name: '抽屉', desc: '4 层抽屉',
    rows: [[0.25, 'drawer'], [0.25, 'drawer'], [0.25, 'drawer'], [0.25, 'drawer']],
  },
  { id: 'kitchen', name: '地柜', desc: '双抽屉 + 对开门', rows: [[0.16, 'drawer'], [0.16, 'drawer'], [0.68, 'door']] },
  { id: 'door', name: '门板', desc: '整格门板', rows: [[1, 'door']] },
  { id: 'drawer', name: '单抽', desc: '整格抽屉', rows: [[1, 'drawer']] },
  { id: 'open', name: '开放', desc: '整格开放格', rows: [[1, 'open']] },
];

export const LAYOUT_BY_ID = new Map(LAYOUTS.map((l) => [l.id, l]));
export function layoutById(id) { return LAYOUT_BY_ID.get(id) || null; }

/* 按列定义生成单元格；任一格 < MIN_CELL 直接判失败（返回 null） */
function buildCellsFromCols(ow, oh, cols, opts) {
  const out = [];
  const m = cols.length;
  let acc = 0;
  let x0 = 0;
  for (let ci = 0; ci < m; ci++) {
    const col = cols[ci];
    acc += col.w;
    const x1 = ci === m - 1 ? ow : Math.round(ow * acc);
    const w = x1 - x0;
    if (w < MIN_CELL) return null;
    const rows = col.rows;
    const n = rows.length;
    let rAcc = 0;
    let y0 = 0;
    for (let ri = 0; ri < n; ri++) {
      rAcc += rows[ri][0];
      const y1 = ri === n - 1 ? oh : Math.round(oh * rAcc);
      const h = y1 - y0;
      if (h < MIN_CELL) return null;
      const type = rows[ri][1];
      const extra = rows[ri][2] || {};
      /* 单开门铰链：单列时听 opts.hinge；多列时左列左开、右列右开（把手朝中间） */
      const hinge = m === 1
        ? (opts.hinge === 'right' ? 'right' : 'left')
        : (ci === 0 ? 'left' : ci === m - 1 ? 'right' : 'left');
      const c = { x: x0, y: y0, w, h, type, mat: extra.mat || opts.mat || 'cream' };
      if (type === 'door') c.hinge = hinge;
      out.push(c);
      y0 = y1;
    }
    x0 = x1;
  }
  return out;
}

/**
 * 按布局模板生成柜内单元格
 * @param {number} ow 柜身净宽 mm
 * @param {number} oh 柜身净高 mm
 * @param {string} id 布局模板 id
 * @param {{ mat?: string, hinge?: 'left'|'right' }} [opts]
 * @returns {Array<{x:number,y:number,w:number,h:number,type:string,mat:string,hinge?:string}>|null}
 *   尺寸放不下（某格 < MIN_CELL）时返回 null，调用方给出提示、不改数据
 */
export function buildLayoutCells(ow, oh, id, opts = {}) {
  const L = layoutById(id);
  if (!L) return null;
  const W = Math.round(Number(ow) || 0);
  const H = Math.round(Number(oh) || 0);
  if (W < MIN_CELL || H < MIN_CELL) return null;
  if (Array.isArray(L.wide) && W >= (L.wideMin || 1500)) {
    const wc = buildCellsFromCols(W, H, L.wide, opts);
    if (wc) return wc;
  }
  return buildCellsFromCols(W, H, [{ w: 1, rows: L.rows }], opts);
}

/* ---------- ③ 镜像 ---------- */
/** 单元格左右镜像：x → ow − (x + w)，单开门的左/右开互换 */
export function mirrorCellsX(cells, ow) {
  const W = Math.round(Number(ow) || 0);
  return (cells || []).map((c) => {
    const n = { ...c, x: Math.round(W - (Number(c.x) || 0) - (Number(c.w) || 0)) };
    if (n.hinge === 'left') n.hinge = 'right';
    else if (n.hinge === 'right') n.hinge = 'left';
    return n;
  });
}

/* ---------- ② 场景模板 ---------- */
/** 墙宽 W 能排几跨：目标跨宽 target、最小跨宽 minW、最多 maxN 跨；放不下返回 0 */
function bayCount(W, target, minW, maxN) {
  let n = Math.max(1, Math.min(maxN, Math.round(W / target)));
  while (n > 1 && W / n < minW) n -= 1;
  if (W / n < minW) return 0;
  return n;
}

/** 按跨等分墙宽：[{x, w}]，x 从 0 起、首尾贴墙边（取整误差由每跨吃掉） */
function splitBays(W, target, minW, maxN) {
  const n = bayCount(W, target, minW, maxN);
  if (!n) return null;
  const out = [];
  for (let i = 0; i < n; i++) {
    const x = Math.round((W * i) / n);
    const ex = Math.round((W * (i + 1)) / n);
    out.push({ x, w: ex - x });
  }
  return out;
}

export const SCENES = [
  {
    id: 'wardrobe-wall', name: '整面衣柜墙', desc: '通高衣柜 / 挂衣 / 叠放交替排满', mat: 'cream',
    build(W, H) {
      if (W < 600 || H < 1800) return null;
      const bays = splitBays(W, 600, 420, 8);
      if (!bays) return null;
      const cycle = [
        { layout: 'wardrobe', name: '衣柜' },
        { layout: 'hanging', name: '挂衣区' },
        { layout: 'wardrobe', name: '衣柜' },
        { layout: 'shelves', name: '叠放区' },
      ];
      return bays.map((b, i) => {
        const c = cycle[i % cycle.length];
        return {
          ...b, name: c.name, layout: c.layout, y: 0, h: H, d: 600,
          bottom: 100, top: 0, hinge: i % 2 ? 'right' : 'left',
        };
      });
    },
  },
  {
    id: 'kitchen-wall', name: '整面橱柜', desc: '地柜 + 吊柜，中间留操作台', mat: 'oak',
    build(W, H) {
      if (W < 800 || H < 1800) return null;
      const baseH = 820;
      const topH = 700;
      if (H - baseH - topH < 450) return null;
      const bays = splitBays(W, 600, 420, 8);
      if (!bays) return null;
      const out = [];
      bays.forEach((b, i) => {
        const hinge = i % 2 ? 'right' : 'left';
        out.push({ ...b, name: '地柜', layout: 'kitchen', y: H - baseH, h: baseH, d: 600, bottom: 100, top: 0, hinge });
        out.push({ ...b, name: '吊柜', layout: 'door', y: 0, h: topH, d: 350, bottom: 0, top: 0, hinge });
      });
      return out;
    },
  },
  {
    id: 'tv-wall', name: '满墙电视柜', desc: '上吊柜 + 下地柜，中间留电视位', mat: 'grey',
    build(W, H) {
      if (W < 800 || H < 1600) return null;
      const baseH = 420;
      const topH = 450;
      if (H - baseH - topH < 500) return null;
      const bays = splitBays(W, 600, 420, 8);
      if (!bays) return null;
      const out = [];
      const n = bays.length;
      bays.forEach((b, i) => {
        /* 地柜：两端抽屉（≥3 跨时），中间门板两两成对（左开+右开，把手对称贴中缝）；
         * 只有 1~2 跨时全部用成对门板 */
        const endDrawer = n >= 3 && (i === 0 || i === n - 1);
        const baseLayout = endDrawer ? 'drawer' : 'door';
        const baseHinge = endDrawer ? undefined : ((n >= 3 ? i - 1 : i) % 2 === 0 ? 'left' : 'right');
        out.push({
          ...b, name: '地柜', layout: baseLayout, hinge: baseHinge,
          y: H - baseH, h: baseH, d: 400, bottom: 100, top: 0,
        });
        out.push({
          ...b, name: '吊柜', layout: 'door', y: 0, h: topH, d: 350, bottom: 0, top: 0,
          hinge: i % 2 ? 'right' : 'left',
        });
      });
      return out;
    },
  },
  {
    id: 'bookshelf-wall', name: '整面书柜墙', desc: '开放书柜 / 层板柜交替', mat: 'walnut',
    build(W, H) {
      if (W < 600 || H < 1200) return null;
      const bays = splitBays(W, 600, 420, 8);
      if (!bays) return null;
      const cycle = [
        { layout: 'bookshelf', name: '开放书柜' },
        { layout: 'shelves', name: '层板柜' },
        { layout: 'bookshelf', name: '开放书柜' },
      ];
      return bays.map((b, i) => {
        const c = cycle[i % cycle.length];
        return {
          ...b, name: c.name, layout: c.layout, y: 0, h: H, d: 350,
          bottom: 100, top: 0, hinge: i % 2 ? 'right' : 'left',
        };
      });
    },
  },
  {
    id: 'entry-wall', name: '整面玄关柜', desc: '鞋柜 / 挂衣区交替，直达天花', mat: 'grey',
    build(W, H) {
      if (W < 600 || H < 1800) return null;
      const bays = splitBays(W, 600, 420, 8);
      if (!bays) return null;
      const cycle = [
        { layout: 'shoes', name: '鞋柜' },
        { layout: 'hanging', name: '挂衣区' },
        { layout: 'shoes', name: '鞋柜' },
      ];
      return bays.map((b, i) => {
        const c = cycle[i % cycle.length];
        return {
          ...b, name: c.name, layout: c.layout, y: 0, h: H, d: 350,
          bottom: 100, top: 0, hinge: i % 2 ? 'right' : 'left',
        };
      });
    },
  },
];

export const SCENE_BY_ID = new Map(SCENES.map((s) => [s.id, s]));
export function sceneById(id) { return SCENE_BY_ID.get(id) || null; }

/** 按场景模板 + 墙宽高算出柜体排布（未落库）；墙太小/排不下返回 null */
export function buildSceneBays(sceneId, W, H) {
  const sc = sceneById(sceneId);
  const w = Math.round(Number(W) || 0);
  const h = Math.round(Number(H) || 0);
  if (!sc || w <= 0 || h <= 0) return null;
  const bays = sc.build(w, h);
  return Array.isArray(bays) && bays.length ? bays : null;
}
