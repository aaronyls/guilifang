/* =============================================================
 * 工程持久化
 *  - 自动保存到 localStorage（关掉浏览器再打开还在）
 *  - 工程文件（JSON）导入校验，兼容旧版 buildProjectJSON 结构
 *  - ?fresh=1 时既不读也不写，避免自动化测试互相污染
 * ============================================================= */

import { BOARD_TYPES, BOARD_BODY_DEFAULT, BOARD_DOOR_DEFAULT } from '../data/prices.js';

export const STORAGE_KEY = 'guilifang.project.v1';
export const SCHEMA = 2;

const num = (v, d) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};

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
  };
}

function normalizeBlock(b, i, wallW, wallH) {
  return {
    id: typeof b.id === 'string' && b.id ? b.id : 'b' + (i + 1),
    /* v1.9 起图层可改名，预留块的名字也要往返 */
    name: typeof b.name === 'string' ? b.name : '',
    ...normalizeRect(b, { w: 600, h: 700, limitW: wallW, limitH: wallH }),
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
  };
}

function normalizeCabinet(cb, i, wallW, wallH) {
  const specs = cb.specs && typeof cb.specs === 'object' ? { ...cb.specs } : {};
  const out = {
    id: typeof cb.id === 'string' && cb.id ? cb.id : 'cb' + (i + 1),
    name: typeof cb.name === 'string' ? cb.name : '柜子 ' + (i + 1),
    ...normalizeRect(cb, { w: 1200, h: 2400, limitW: wallW, limitH: wallH }),
    d: Math.max(200, Math.round(num(cb.d, num(specs.depth, 600)))),
    hidden: !!cb.hidden,
    specs,
    cells: [],
  };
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
    const wallW = Math.max(600, Math.round(num(w.w, 4200)));
    const wallH = Math.max(600, Math.round(num(w.h, 2800)));
    return {
      id: typeof w.id === 'string' && w.id ? w.id : 'c' + (i + 1),
      name: typeof w.name === 'string' && w.name ? w.name : '画布 ' + (i + 1),
      w: wallW,
      h: wallH,
      blocks: (Array.isArray(w.blocks) ? w.blocks : []).map((b, k) => normalizeBlock(b, k, wallW, wallH)),
      cabinets: (Array.isArray(w.cabinets) ? w.cabinets : []).map((cb, k) => normalizeCabinet(cb, k, wallW, wallH)),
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

/* URL 带 fresh=1 时进入"干净模式"：不读不写，测试用 */
export function isFreshMode() {
  if (typeof location === 'undefined') return false;
  return /[?&]fresh=1\b/.test(location.search);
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
