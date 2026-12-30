/* =============================================================
 * 工程持久化
 *  - 自动保存到 localStorage（关掉浏览器再打开还在）
 *  - 工程文件（JSON）导入校验，兼容旧版 buildProjectJSON 结构
 *  - ?fresh=1 时既不读也不写，避免自动化测试互相污染
 * ============================================================= */

import { BOARD_TYPES, BOARD_BODY_DEFAULT, BOARD_DOOR_DEFAULT, normalizeBoardPrices, normalizePricingMode } from '../data/prices.js';
/* M2.1：平面轮廓派生（cornerR → outline），持久化时保持一致 */
import { makePlanOutline } from './cabinet.js';
import { doorStyleId } from '../data/doorStyles.js';
/* M18：门窗洞口规范化（唯一口径在 core/openings.js） */
import { normalizeOpenings } from './openings.js';
/* M19：台面参数 / 手工开孔 / 功能位规范化（唯一口径在 core/fixtures.js） */
import { normalizeCounter, normalizeCutouts, normalizeFixtures } from './fixtures.js';
/* P1 / M25：水电点位（wall.points[]）规范化 */
import { normalizePoints } from './points.js';

export const STORAGE_KEY = 'guilifang.project.v1';
export const SCHEMA = 3;

const num = (v, d) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};

/* 角度归一化到 0..359（负角 / 超过一圈的值都折回） */
const normAngle = (v, d = 0) => {
  const n = Math.round(num(v, d));
  return ((n % 360) + 360) % 360;
};

/* 取整 + 夹取到 [lo, hi] */
const clampInt = (v, lo, hi, d) => Math.min(hi, Math.max(lo, Math.round(num(v, d))));

/* ---------------- 墙段规范化（SCHEMA 3 新增） ----------------
 * 墙段是「沿墙长 × 净高」的立面单元：room.w/h 只是活动墙的镜像缓存，
 * walls[activeWallIdx].length/height 才是唯一真相（加载时由这里写回）。
 * 白名单：id/name/length/height/angle/x/y/curve/thickness/openings/counter/cutouts/fixtures
 * —— 其它字段一律丢弃。M19 三个新字段都是加法字段，SCHEMA 保持 3、二次规范化幂等。 */
function normalizeCurve(c) {
  /* 圆弧墙（P2）：只认 { radius, sweep } 两个有限数值，其它一律当直墙（null） */
  if (!c || typeof c !== 'object') return null;
  if (typeof c.radius !== 'number' || !Number.isFinite(c.radius)) return null;
  if (typeof c.sweep !== 'number' || !Number.isFinite(c.sweep)) return null;
  return { radius: c.radius, sweep: c.sweep };
}

/* 导出给 store 复用：undo/redo 恢复旧快照、新建墙段时都走同一套墙段白名单 */
export function normalizeWall(w, i, fallback = {}) {
  const o = w && typeof w === 'object' ? w : {};
  const fb = fallback && typeof fallback === 'object' ? fallback : {};
  const fbName = typeof fb.name === 'string' && fb.name ? fb.name : '';
  const wall = {
    id: typeof o.id === 'string' && o.id ? o.id : 'w' + (i + 1),
    name: typeof o.name === 'string' && o.name ? o.name : (fbName || (i === 0 ? '墙面' : '墙 ' + (i + 1))),
    length: clampInt(o.length, 300, 20000, num(fb.length, 4200)),
    height: clampInt(o.height, 1000, 5000, num(fb.height, 2800)),
    angle: normAngle(o.angle, 0),
    x: Math.round(num(o.x, 0)),
    y: Math.round(num(o.y, 0)),
    curve: normalizeCurve(o.curve),
    thickness: clampInt(o.thickness, 60, 400, 120),
  };
  /* M18：门窗洞口（缺省 []；白名单字段由 openings.js 夹进墙长/墙高范围） */
  wall.openings = normalizeOpenings(o.openings, wall);
  /* M19：台面参数（缺省 on:false，旧工程零变化）、手工开孔、功能位 */
  wall.counter = normalizeCounter(o.counter);
  wall.cutouts = normalizeCutouts(o.cutouts, wall);
  wall.fixtures = normalizeFixtures(o.fixtures, wall);
  /* P1 / M25：水电点位图例（缺省 []，旧工程零变化） */
  wall.points = normalizePoints(o.points, wall);
  return wall;
}

/* ---------------- 基础对象规范化 ---------------- */
function normalizeRect(o, fallback = {}) {
  const w = Math.max(60, Math.round(num(o.w, fallback.w || 600)));
  const h = Math.max(60, Math.round(num(o.h, fallback.h || 600)));
  const maxX = Math.max(0, num(fallback.limitW, 1e9) - w);
  const maxY = Math.max(0, num(fallback.limitH, 1e9) - h);
  return {
    x: Math.min(maxX, Math.max(0, Math.round(num(o.x, 0)))),
    y: Math.min(maxY, Math.max(0, Math.round(num(o.y, 0)))),
    w,
    h,
  };
}

function normalizeCell(c, wallW, wallH) {
  const r = normalizeRect(c, { w: 600, h: 600, limitW: wallW, limitH: wallH });
  return {
    ...r,
    type: typeof c.type === 'string' ? c.type : 'open',
    mat: typeof c.mat === 'string' ? c.mat : 'cream',
    handle: typeof c.handle === 'string' ? c.handle : 'bar',
    hinge: c.hinge === 'right' ? 'right' : 'left',
    leaves: c.leaves === 2 ? 2 : 1,
    hidden: !!c.hidden,
    cid: typeof c.cid === 'string' ? c.cid : '',
    /* M15 / R3：门板造型（平板 / 回字框 / 玻璃框 / 长虹 / 百叶 / 格栅） */
    doorStyle: doorStyleId(c.doorStyle),
  };
}

function normalizeBlock(b, i, wallW, wallH, wallId = '') {
  return {
    id: typeof b.id === 'string' && b.id ? b.id : 'b' + (i + 1),
    /* v1.9 起图层可改名，预留块的名字也要往返 */
    name: typeof b.name === 'string' ? b.name : '',
    ...normalizeRect(b, { w: 600, h: 700, limitW: wallW, limitH: wallH }),
    /* 块进深（generateCabinet 用它回落柜体深度；旧白名单漏了会刷新即丢） */
    d: Math.max(100, Math.round(num(b.d, 600))),
    /* SCHEMA 3：块属于哪面墙（多墙时缺了它，块会被过滤掉） */
    wallId: typeof b.wallId === 'string' && b.wallId ? b.wallId : wallId,
    /* v3.7：块也能放在墙的另一面 */
    side: Number(b.side) < 0 ? -1 : 1,
    hidden: !!b.hidden,
  };
}

/* 陈设：分享工程文件时不能丢（v1.9 导入实测 decos 被清空过） */
function normalizeDecor(d) {
  if (!d || typeof d !== 'object') return null;
  const kind = typeof d.kind === 'string' ? d.kind : '';
  if (!kind) return null;
  return {
    did: typeof d.did === 'string' && d.did ? d.did : '',
    kind,
    name: typeof d.name === 'string' ? d.name : kind,
    w: Math.max(20, Math.round(num(d.w, 300))),
    h: Math.max(20, Math.round(num(d.h, 300))),
    d: Math.max(5, Math.round(num(d.d, 200))),
    x: Math.round(num(d.x, 0)),
    y: Math.round(num(d.y, 0)),
    /* 显式白名单：漏了这两个字段，导出→导入 / 刷新恢复后
     * 用户调过的「离墙距离」和「朝向」会被悄悄丢掉。 */
    dz: d.dz == null ? null : Math.round(num(d.dz, 0)),
    rotY: ((Math.round(num(d.rotY, 0)) % 360) + 360) % 360,
  };
}

/* 跨格门板同理 */
function normalizePanel(p) {
  if (!p || typeof p !== 'object') return null;
  const w = Math.max(60, Math.round(num(p.w, 0)));
  const h = Math.max(60, Math.round(num(p.h, 0)));
  if (!w || !h) return null;
  return {
    pid: typeof p.pid === 'string' && p.pid ? p.pid : '',
    name: typeof p.name === 'string' ? p.name : '',
    x: Math.round(num(p.x, 0)),
    y: Math.round(num(p.y, 0)),
    w, h,
    leaves: p.leaves === 2 ? 2 : 1,
    hinge: p.hinge === 'right' ? 'right' : 'left',
    handle: typeof p.handle === 'string' ? p.handle : 'bar',
    mat: typeof p.mat === 'string' ? p.mat : 'cream',
    doorStyle: doorStyleId(p.doorStyle),
  };
}

/* 柜体轮廓（异形柜，SCHEMA 3 新增）：null = 矩形（现状）；
 * 否则是有序点列 [{x,y}, {x,y,r}, ...]，顶点可选 r（进入该顶点的圆角半径）。
 * 数据不合法一律回 null —— 宁可退回矩形，也不能让坏轮廓把 2D/3D 渲染带崩。 */
function normalizeOutline(outline) {
  if (!Array.isArray(outline) || outline.length < 3 || outline.length > 64) return null;
  const pts = [];
  for (const p of outline) {
    if (!p || typeof p !== 'object') return null;
    if (typeof p.x !== 'number' || !Number.isFinite(p.x)) return null;
    if (typeof p.y !== 'number' || !Number.isFinite(p.y)) return null;
    const q = { x: p.x, y: p.y };
    if (p.r != null) {
      if (typeof p.r !== 'number' || !Number.isFinite(p.r) || p.r < 0) return null;
      q.r = p.r;
    }
    pts.push(q);
  }
  return pts;
}

/* M2.1：柜体平面四角圆角（平面图拖角产生）。缺省全 0 = 矩形 footprint。
 * M2.2：贴墙一侧（tl/tr）强制 0 —— 「贴合墙体的那一面」必须是直边。 */
function normalizeCornerR(cr, w, d) {
  const src = cr && typeof cr === 'object' ? cr : {};
  /* v3.7：上限 = 短边长度（可到四分之一圆弧），并保证同一条边两角之和 ≤ 边长。
   * 之前是 min/2−10，读档时会把用户拉满的 600 又夹回 290。 */
  const W = Math.max(1, num(w, 0));
  const D = Math.max(1, num(d, 0));
  const lim = Math.min(W, D);
  const one = (v) => Math.max(0, Math.min(lim, Math.round(num(v, 0))));
  let br = one(src.br);
  let bl = one(src.bl);
  if (br + bl > W && br + bl > 0) {
    const k = W / (br + bl);
    br = Math.floor(br * k);
    bl = Math.floor(bl * k);
  }
  return { tl: 0, tr: 0, br, bl };
}

function normalizeCabinet(cb, i, wallW, wallH, wallId = '') {
  const specs = cb.specs && typeof cb.specs === 'object' ? { ...cb.specs } : {};
  const out = {
    id: typeof cb.id === 'string' && cb.id ? cb.id : 'cb' + (i + 1),
    name: typeof cb.name === 'string' ? cb.name : '柜子 ' + (i + 1),
    ...normalizeRect(cb, { w: 1200, h: 2400, limitW: wallW, limitH: wallH }),
    d: Math.max(200, Math.round(num(cb.d, num(specs.depth, 600)))),
    hidden: !!cb.hidden,
    /* SCHEMA 3：所属墙段 / 相对墙局部坐标的旋转 / 异形轮廓 */
    wallId: typeof cb.wallId === 'string' && cb.wallId ? cb.wallId : wallId,
    rotation: normAngle(cb.rotation, 0),
    /* v3.7：墙有两个面 —— +1 法线侧 / −1 另一面 */
    side: Number(cb.side) < 0 ? -1 : 1,
    outline: normalizeOutline(cb.outline),
    cornerR: null,
    specs,
    cells: [],
  };
  /* M2.1：允许柜体越出墙面（阳角转角柜等）——x 不再夹回墙内，只做极端范围保护；
   * y 仍受墙高约束（立面里柜子离地/落顶仍要合法）。 */
  out.x = Math.max(-20000, Math.min(40000, Math.round(num(cb.x, out.x))));
  out.cornerR = normalizeCornerR(cb.cornerR, out.w, out.d);
  if (Object.values(out.cornerR).some((v) => v > 0)) {
    out.outline = makePlanOutline(out.w, out.d, out.cornerR);
  } else if (!out.outline) {
    out.outline = null;
  }
  const rawCells = Array.isArray(cb.cells) && cb.cells.length ? cb.cells : [{ x: 0, y: 0, w: out.w, h: out.h, type: 'open' }];
  out.cells = rawCells.map((c) => normalizeCell(c, out.w, out.h));
  out.decos = (Array.isArray(cb.decos) ? cb.decos : []).map(normalizeDecor).filter(Boolean);
  out.panels = (Array.isArray(cb.panels) ? cb.panels : []).map(normalizePanel).filter(Boolean);
  return out;
}

/* ---------------- 工程规范化（导入 / 恢复共用） ---------------- */
export function normalizeProject(raw) {
  if (!raw || typeof raw !== 'object') return { ok: false, reason: '不是有效的工程文件' };
  const list = raw.canvases;
  if (!Array.isArray(list) || !list.length) return { ok: false, reason: '缺少 canvases（画布数据）' };

  const canvases = list.map((w, i) => {
    if (!w || typeof w !== 'object') return null;
    /* 旧工程只有画布尺寸 w/h；新工程里它只是活动墙的镜像缓存 */
    const legacyW = Math.max(600, Math.round(num(w.w, 4200)));
    const legacyH = Math.max(600, Math.round(num(w.h, 2800)));

    /* 迁移判据 = 「walls 是否缺失」，不是 raw.schema：
     * 已有 walls 的工程只补缺失字段，绝不重建 / 覆盖用户改过的墙段（幂等）。
     * 旧工程（无 walls）用 w/h 生成 1 面墙，等价于单墙退化情形。 */
    const hasWalls = Array.isArray(w.walls) && w.walls.length > 0;
    const walls = hasWalls
      ? w.walls.map((seg, k) => normalizeWall(seg, k, { length: legacyW, height: legacyH }))
      : [normalizeWall({
        id: 'w' + (i + 1),
        name: typeof w.name === 'string' && w.name ? w.name : '墙',
        length: legacyW,
        height: legacyH,
      }, 0, { length: legacyW, height: legacyH })];

    let activeWallIdx = Number(w.activeWallIdx);
    if (!Number.isInteger(activeWallIdx) || activeWallIdx < 0 || activeWallIdx >= walls.length) activeWallIdx = 0;
    const activeId = walls[activeWallIdx].id;
    const wallIds = new Set(walls.map((x) => x.id));

    /* 柜体 / 块的矩形夹取范围按「其所属墙段」的 length/height，
     * 而不是统一 room.w/h —— 否则多墙时会把别的墙的柜体夹回活动墙内。 */
    const normOnWall = (arr, fn) => (Array.isArray(arr) ? arr : []).map((o, k) => {
      const src = o && typeof o === 'object' ? o : {};
      /* 缺失或指向不存在的墙段 → 归活动墙（多墙过滤时才不会凭空消失） */
      const wid = typeof src.wallId === 'string' && wallIds.has(src.wallId) ? src.wallId : activeId;
      const seg = walls.find((x) => x.id === wid);
      /* 显式回写解析后的 wallId：悬空引用也在这里被修正 */
      return { ...fn(src, k, seg, wid), wallId: wid };
    });

    return {
      id: typeof w.id === 'string' && w.id ? w.id : 'c' + (i + 1),
      name: typeof w.name === 'string' && w.name ? w.name : '画布 ' + (i + 1),
      /* w/h 是活动墙 length/height 的镜像缓存，真相源是 walls[activeWallIdx] */
      w: walls[activeWallIdx].length,
      h: walls[activeWallIdx].height,
      walls,
      activeWallIdx,
      blocks: normOnWall(w.blocks, (b, k, seg, wid) => normalizeBlock(b, k, seg.length, seg.height, wid)),
      cabinets: normOnWall(w.cabinets, (cb, k, seg, wid) => normalizeCabinet(cb, k, seg.length, seg.height, wid)),
    };
  }).filter(Boolean);

  if (!canvases.length) return { ok: false, reason: '画布数据为空' };

  const totalCabs = canvases.reduce((a, w) => a + w.cabinets.length, 0);
  if (totalCabs === 0 && canvases.every((w) => w.blocks.length === 0)) {
    // 空工程是合法的（用户可能就想清空），但如果是文件导入则提示一下
    if (raw.__fromFile) return { ok: false, reason: '工程里没有任何柜体或预留块' };
  }

  let cur = Number(raw.currentCanvas);
  if (!Number.isInteger(cur) || !canvases[cur]) cur = 0;

  const d = raw.defaults && typeof raw.defaults === 'object' ? raw.defaults : null;
  return {
    ok: true,
    data: {
      theme: raw.theme === 'dark' ? 'dark' : 'light',
      styleIdx: Math.max(0, Math.round(num(raw.styleIdx, 0))),
      currentCanvas: cur,
      canvases,
      defaults: {
        top: Math.max(0, Math.round(num(d && d.top, 0))),
        bottom: Math.max(0, Math.round(num(d && d.bottom, 100))),
      },
      /* R2：板材类型（白名单校验，非法值回落到默认） */
      boardBody: BOARD_TYPES[raw.boardBody] ? raw.boardBody : BOARD_BODY_DEFAULT,
      boardDoor: BOARD_TYPES[raw.boardDoor] ? raw.boardDoor : BOARD_DOOR_DEFAULT,
      /* M20：板材单价自定义覆盖（缺省 {}，旧工程零变化） */
      boardPrices: normalizeBoardPrices(raw.boardPrices),
      /* M27：报价计价方式（缺省 net，旧工程零变化） */
      pricingMode: normalizePricingMode(raw.pricingMode),
      savedAt: num(raw.savedAt, 0),
    },
    stats: { canvases: canvases.length, cabinets: totalCabs },
  };
}

/* 解析工程文件文本 */
export function parseProjectFile(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return { ok: false, reason: '文件不是合法的 JSON' };
  }
  if (raw.app && raw.app !== 'guilifang') {
    return { ok: false, reason: `不是柜立方工程文件（app=${raw.app}）` };
  }
  raw.__fromFile = true;
  return normalizeProject(raw);
}

/* ---------------- 序列化 / 本地存储 ---------------- */
export function snapshot(state) {
  return {
    app: 'guilifang',
    schema: SCHEMA,
    savedAt: Date.now(),
    theme: state.theme,
    styleIdx: state.styleIdx,
    currentCanvas: state.currentCanvas,
    defaults: { top: state.defaults?.top || 0, bottom: state.defaults?.bottom || 0 },
    /* R2：板材类型随工程持久化 */
    boardBody: state.boardBody,
    boardDoor: state.boardDoor,
    boardPrices: normalizeBoardPrices(state.boardPrices),
    /* M27：报价计价方式随工程保存 */
    pricingMode: normalizePricingMode(state.pricingMode),
    canvases: JSON.parse(JSON.stringify(state.canvases)),
  };
}

function storage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch (e) {
    return null;
  }
}

/* URL 带 fresh 参数时进入"干净模式"：不读不写，测试用
 * M16：任何非 0/false 的 fresh 值都算（早期 r15/r16 用 ?fresh=rot、?fresh=p23；
 * 只认 fresh=1 会让首次引导弹窗在这些测试里挡住点击）。 */
export function isFreshMode() {
  if (typeof location === 'undefined') return false;
  return /[?&]fresh=(?!0\b|false\b)/.test(location.search);
}

export function saveLocal(state, force = false) {
  if (!force && isFreshMode()) return false;
  const ls = storage();
  if (!ls) return false;
  try {
    ls.setItem(STORAGE_KEY, JSON.stringify(snapshot(state)));
    return true;
  } catch (e) {
    /* 超出配额或隐私模式：静默失败，不打断设计 */
    return false;
  }
}

export function loadLocal(force = false) {
  if (!force && isFreshMode()) return null;
  const ls = storage();
  if (!ls) return null;
  let text = null;
  try {
    text = ls.getItem(STORAGE_KEY);
  } catch (e) {
    return null;
  }
  if (!text) return null;
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return null;
  }
  const res = normalizeProject(raw);
  return res.ok ? res.data : null;
}

export function clearLocal() {
  const ls = storage();
  if (!ls) return false;
  try {
    ls.removeItem(STORAGE_KEY);
    return true;
  } catch (e) {
    return false;
  }
}

export function localMeta() {
  const ls = storage();
  if (!ls) return null;
  try {
    const text = ls.getItem(STORAGE_KEY);
    if (!text) return null;
    const raw = JSON.parse(text);
    return { savedAt: Number(raw.savedAt) || 0, bytes: text.length };
  } catch (e) {
    return null;
  }
}
