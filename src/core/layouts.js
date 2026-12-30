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
/* M19：场景附带「台面参数 + 功能位」的唯一生成入口（纯函数） */
import { makeFixture, clampFixture } from './fixtures.js';
import { COUNTER_DEFAULT } from '../data/fixtures.js';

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

/* M19：场景专用布局（不进右栏「柜内布局」按钮，LAYOUTS 恒为 10 个）。
 * 功能位场景各跨按设备净空定宽，宽跨会天然变成对开门、窄跨仍是单开门，
 * 同排把手就乱了；这里显式锁 leaves=1 / 统一把手档位，守住 M14 对齐口径。 */
const SCENE_LAYOUTS = [
  { id: 'kitchen-fx', name: '功能地柜', desc: '双抽屉 + 单开门（功能位场景）',
    rows: [[0.16, 'drawer'], [0.16, 'drawer'], [0.68, 'door', { leaves: 1, handle: 'dot' }]] },
  { id: 'top-fx', name: '功能吊柜', desc: '整格单开门 + 圆点拉手（功能位场景）',
    rows: [[1, 'door', { leaves: 1, handle: 'dot' }]] },
];
const SCENE_LAYOUT_BY_ID = new Map(SCENE_LAYOUTS.map((l) => [l.id, l]));
export function layoutById(id) {
  return LAYOUT_BY_ID.get(id) || SCENE_LAYOUT_BY_ID.get(id) || null;
}
export function isSceneLayout(id) { return SCENE_LAYOUT_BY_ID.has(id); }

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
      if (extra.handle) c.handle = extra.handle;
      if (type === 'door') {
        c.hinge = hinge;
        /* M19 场景专用布局可显式锁扇数与把手档位，避免跨宽不同导致同排混用 */
        if (extra.leaves != null) c.leaves = extra.leaves === 2 ? 2 : 1;
      }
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

/* =============================================================
 * M19 / T9：带台面与功能位的场景方案（纯函数）
 * 返回 { bays, counter, fixtures }：bays 仍走原 applyScene 的柜体生成链，
 * counter / fixtures 由 applyScene 追加到墙段上，实现「一键出整墙」。
 * 功能位坐标与柜体同为墙立面坐标（x 从墙左、y 从墙顶向下），mm。
 * ============================================================= */
const planWall = (W, H) => ({ id: 'scene-wall', name: '场景墙', length: W, height: H });
const planFx = (wall, kind, id, opts = {}) => makeFixture(wall, kind, { id, ...opts });

/** 按配方权重把 W 分摊成若干跨（每跨吃取整误差，首尾贴墙） */
function weightedBays(W, recipe) {
  const total = recipe.reduce((a, r) => a + r.w, 0);
  let acc = 0;
  return recipe.map((r, i) => {
    const x = Math.round((W * acc) / total);
    acc += r.w;
    const x2 = i === recipe.length - 1 ? W : Math.round((W * acc) / total);
    return { x, w: x2 - x, role: r.k, label: r.name };
  });
}

/** 厨房配方（P0 固定版；P1 开放勾选） */
function kitchenRecipe(W) {
  if (W < 2400) return [
    { k: 'fridge', w: 650, name: '冰箱位' },
    { k: 'sink', w: 800, name: '水槽柜' },
    { k: 'hob', w: 900, name: '灶柜' },
  ];
  if (W < 3200) return [
    { k: 'sink', w: 800, name: '水槽柜' },
    { k: 'prep', w: 600, name: '备餐柜' },
    { k: 'hob', w: 900, name: '灶柜' },
    { k: 'dish', w: 600, name: '洗碗机位' },
  ];
  return [
    { k: 'fridge', w: 650, name: '冰箱位' },
    { k: 'sink', w: 900, name: '水槽柜' },
    { k: 'prep', w: 600, name: '备餐柜' },
    { k: 'hob', w: 900, name: '灶柜' },
    { k: 'dish', w: 600, name: '洗碗机位' },
    { k: 'tall', w: 600, name: '电器高柜位' },
  ];
}

const KITCHEN_BASE_H = 820;
const KITCHEN_TOP_H = 700;
const COUNTER_THICK = 20;
/* 台面完成面离地 = 820 + 20 = 840；吊柜底距台面 700 → 吊柜顶 y = H − 2240 */
const KITCHEN_TOP_Y = (H) => H - (KITCHEN_BASE_H + COUNTER_THICK + 700 + KITCHEN_TOP_H);
const KITCHEN_COUNTER_Y = (H) => H - KITCHEN_BASE_H - COUNTER_THICK;

export function buildKitchenScene(W, H, opts = {}) {
  const empty = { bays: null, counter: null, fixtures: [] };
  if (W < 1800 || H < 2240) return empty;
  /* P1：厨房可选件（不传 opts 时 = P0 固定版：洗碗机 + 冰箱，无蒸烤箱） */
  const o = { dishwasher: true, steamOven: false, fridge: true, ...(opts || {}) };
  const recipe = kitchenRecipe(W);
  const spans = weightedBays(W, recipe);
  if (spans.some((s) => s.w < 420)) return empty;
  const wall = planWall(W, H);
  const counterY = KITCHEN_COUNTER_Y(H);
  const topY = KITCHEN_TOP_Y(H);
  const centerOf = (role) => {
    const s = spans.find((b) => b.role === role);
    return s ? s.x + s.w / 2 : null;
  };
  const hobCx = centerOf('hob') != null ? centerOf('hob') : W / 2;
  const hoodX = Math.round(hobCx - 450);

  const bays = [];
  spans.forEach((s, i) => {
    const hinge = i % 2 ? 'right' : 'left';
    bays.push({ x: s.x, w: s.w, name: '地柜', layout: 'kitchen-fx', role: s.role,
      y: H - KITCHEN_BASE_H, h: KITCHEN_BASE_H, d: 600, bottom: 100, top: 0, hinge });
    /* 烟机覆盖区间的吊柜留空（烟机机体进入） */
    const overlap = Math.min(s.x + s.w, hoodX + 900) - Math.max(s.x, hoodX);
    bays.push({ x: s.x, w: s.w, name: '吊柜', layout: overlap > 100 ? 'open' : 'top-fx', role: s.role,
      y: topY, h: KITCHEN_TOP_H, d: 350, bottom: 0, top: 0, hinge });
  });

  const fixtures = [];
  const add = (kind, opts2) => fixtures.push(planFx(wall, kind, 'fx' + (fixtures.length + 1), opts2));
  const sinkSpan = spans.find((s) => s.role === 'sink');
  if (sinkSpan) add('sink', { x: Math.round(sinkSpan.x + (sinkSpan.w - 800) / 2), y: counterY, w: 800, h: 650 });
  add('hob', { x: Math.round(hobCx - 375), y: counterY, w: 750, h: 0 });
  add('hood-wall', { x: hoodX, y: counterY - 700 - 570, w: 900, h: 570 });
  const dishSpan = spans.find((s) => s.role === 'dish');
  if (dishSpan && o.dishwasher !== false) {
    add('dishwasher', { x: Math.round(dishSpan.x + (dishSpan.w - 600) / 2), y: H - 780, w: 600, h: 780 });
  }
  const fridgeSpan = spans.find((s) => s.role === 'fridge');
  if (fridgeSpan && o.fridge !== false) {
    const fw = Math.min(700, fridgeSpan.w);
    add('fridge-free', { x: Math.round(fridgeSpan.x + (fridgeSpan.w - fw) / 2), y: H - 1850, w: fw, h: 1850 });
  }
  /* P1：电器高柜（蒸烤箱）—— 在地柜与吊柜之间补一段中段柜承载，内嵌蒸烤一体机 */
  const tallSpan = spans.find((s) => s.role === 'tall');
  if (o.steamOven && tallSpan) {
    const midY = topY + KITCHEN_TOP_H;                 // = H − 1540
    const midH = (H - KITCHEN_BASE_H) - midY;         // = 720
    if (midH >= 560) {
      bays.push({ x: tallSpan.x, w: tallSpan.w, name: '电器柜', layout: 'kitchen-fx', role: 'tall-mid',
        y: midY, h: midH, d: 600, bottom: 0, top: 0, hinge: 'left' });
      add('steam-oven', {
        x: Math.round(tallSpan.x + (tallSpan.w - 595) / 2),
        y: Math.round(midY + (midH - 455) / 2),
        w: 595, h: 455,
      });
    }
  }
  return { bays, counter: { ...COUNTER_DEFAULT, on: true, thick: COUNTER_THICK }, fixtures };
}

const LAUNDRY_TOP_H = 700;
const LAUNDRY_COUNTER_Y = (H) => H - 900;   // 阳台台面完成面 900
const LAUNDRY_BASE_H = 880;

export function buildLaundryScene(W, H) {
  const empty = { bays: null, counter: null, fixtures: [] };
  if (W < 1200 || H < 2000) return empty;
  const spans = splitBays(W, 600, 420, 4);
  if (!spans) return empty;
  const wall = planWall(W, H);
  const counterY = LAUNDRY_COUNTER_Y(H);
  const baseY = H - LAUNDRY_BASE_H;   // 柜身顶 = 台面底 = counterY + 20
  const bays = [];
  spans.forEach((s, i) => {
    const hinge = i % 2 ? 'right' : 'left';
    const name = i === 0 ? '洗手台柜' : (i === 1 ? '洗衣机位' : '收纳柜');
    bays.push({ x: s.x, w: s.w, name, layout: i === 1 ? 'open' : 'door', role: i === 0 ? 'basin' : (i === 1 ? 'washer' : 'store'),
      y: baseY, h: LAUNDRY_BASE_H, d: 650, bottom: 100, top: 0, hinge });
  });
  if (H >= 2200) {
    const topY = counterY - 650 - LAUNDRY_TOP_H;
    if (topY >= 0) {
      spans.forEach((s, i) => {
        bays.push({ x: s.x, w: s.w, name: '吊柜', layout: 'door', role: 'top',
          y: topY, h: LAUNDRY_TOP_H, d: 350, bottom: 0, top: 0, hinge: i % 2 ? 'right' : 'left' });
      });
    }
  }
  const fixtures = [];
  const add = (kind, opts) => fixtures.push(planFx(wall, kind, 'fx' + (fixtures.length + 1), opts));
  const b0 = spans[0];
  add('basin', { x: Math.round(b0.x + (b0.w - 600) / 2), y: counterY, w: 600, h: 600 });
  if (spans[1]) {
    const b1 = spans[1];
    add('washer', { x: Math.round(b1.x + (b1.w - 650) / 2), y: H - 900, w: 650, h: 900 });
  }
  return { bays, counter: { ...COUNTER_DEFAULT, on: true, thick: COUNTER_THICK, back: 20 }, fixtures };
}

/* ---- P1：餐边水吧（台面 + 小水槽 + 吊柜） ---- */
export function buildDiningBarScene(W, H) {
  const empty = { bays: null, counter: null, fixtures: [] };
  if (W < 1200 || H < 2000) return empty;
  const spans = splitBays(W, 600, 420, 8);
  if (!spans || !spans.length) return empty;
  const baseH = 880;
  const counterY = H - 900;                 // 台面完成面 900（水吧不弯腰）
  const baseY = H - baseH;                  // 柜顶 = 台面底
  const topY = counterY - 600 - 700;        // 吊柜底距台面 600、高 700
  const wall = planWall(W, H);
  const bays = [];
  spans.forEach((s, i) => {
    const hinge = i % 2 ? 'right' : 'left';
    bays.push({ x: s.x, w: s.w, name: i === 0 ? '水吧柜' : '餐边柜', layout: 'kitchen-fx', role: 'base',
      y: baseY, h: baseH, d: 550, bottom: 100, top: 0, hinge });
    if (topY >= 0) {
      bays.push({ x: s.x, w: s.w, name: '吊柜', layout: 'top-fx', role: 'top',
        y: topY, h: 700, d: 350, bottom: 0, top: 0, hinge });
    }
  });
  const fixtures = [];
  const b0 = spans[0];
  const fw = Math.min(500, Math.max(360, b0.w - 60));
  fixtures.push(planFx(wall, 'sink', 'fx1', {
    x: Math.round(b0.x + (b0.w - fw) / 2), y: counterY, w: fw,
    spec: {
      panel: { w: fw, h: 160 }, body: { w: fw - 40, d: 380, h: 180 },
      cutout: { w: fw - 80, h: 280, r: 20 }, niche: { w: fw, h: 560, d: 480 },
    },
  }));
  return { bays, counter: { ...COUNTER_DEFAULT, on: true, thick: 20, back: 20 }, fixtures };
}

/* ---- P1：浴室柜（台盆柜 + 台面 + 台盆 + 镜柜） ---- */
export function buildBathVanityScene(W, H) {
  const empty = { bays: null, counter: null, fixtures: [] };
  if (W < 900 || H < 1600) return empty;
  const spans = splitBays(W, 800, 600, 4);
  if (!spans || !spans.length) return empty;
  const baseH = 800;
  const counterY = H - 820;                 // 台面完成面 820（盆 800–850）
  const baseY = H - baseH;
  const mirrorY = H - 1150 - 700;           // 镜柜底离地 1150、高 700
  const wall = planWall(W, H);
  const bays = [];
  spans.forEach((s, i) => {
    bays.push({ x: s.x, w: s.w, name: '台盆柜', layout: 'kitchen-fx', role: 'base',
      y: baseY, h: baseH, d: 550, bottom: 100, top: 0, hinge: 'left' });
    if (mirrorY >= 0) {
      bays.push({ x: s.x, w: s.w, name: '镜柜', layout: 'top-fx', role: 'mirror',
        y: mirrorY, h: 700, d: 350, bottom: 0, top: 0, hinge: i % 2 ? 'right' : 'left' });
    }
  });
  const s0 = spans[0];
  const fx = planFx(wall, 'basin', 'fx1', {
    x: Math.round(s0.x + Math.max(0, (s0.w - 600) / 2)), y: counterY, w: 600,
    spec: { cutout: { w: 440, h: 300, r: 30 }, panel: { w: 600, h: 160 } },
  });
  return { bays, counter: { ...COUNTER_DEFAULT, on: true, thick: 20, back: 20, overhang: 10 }, fixtures: [fx] };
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
    id: 'kitchen-wall', name: '整面橱柜', desc: '地柜 + 台面 + 水槽/灶/烟机/洗碗机 + 吊柜（M19）', mat: 'oak',
    build(W, H) { return buildKitchenScene(W, H).bays; },
    plan(W, H, opts) { return buildKitchenScene(W, H, opts); },
  },
  {
    id: 'balcony-laundry', name: '阳台洗衣柜', desc: '洗手台 + 洗衣机位 + 连续台面 + 吊柜（M19）', mat: 'cream',
    build(W, H) { return buildLaundryScene(W, H).bays; },
    plan(W, H) { return buildLaundryScene(W, H); },
  },
  {
    id: 'dining-bar', name: '餐边水吧', desc: '餐边台面 + 水吧小水槽 + 吊柜（P1）', mat: 'oak',
    build(W, H) { return buildDiningBarScene(W, H).bays; },
    plan(W, H) { return buildDiningBarScene(W, H); },
  },
  {
    id: 'bath-vanity', name: '浴室柜', desc: '台盆柜 + 台面 + 台盆 + 镜柜（P1）', mat: 'cream',
    build(W, H) { return buildBathVanityScene(W, H).bays; },
    plan(W, H) { return buildBathVanityScene(W, H); },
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

/**
 * 场景完整方案（M19）：柜体 bays + 台面参数 + 功能位。
 * 旧场景（无 plan）返回 { bays, counter:null, fixtures:[] }，行为完全一致。
 */
export function buildScenePlan(sceneId, W, H, opts = null) {
  const sc = sceneById(sceneId);
  const w = Math.round(Number(W) || 0);
  const h = Math.round(Number(H) || 0);
  if (!sc || w <= 0 || h <= 0) return null;
  if (typeof sc.plan === 'function') {
    const p = sc.plan(w, h, opts || undefined);
    if (!p || !Array.isArray(p.bays) || !p.bays.length) return null;
    return { bays: p.bays, counter: p.counter || null, fixtures: Array.isArray(p.fixtures) ? p.fixtures : [] };
  }
  const bays = buildSceneBays(sceneId, w, h);
  return bays ? { bays, counter: null, fixtures: [] } : null;
}
