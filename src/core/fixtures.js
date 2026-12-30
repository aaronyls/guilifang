/* =============================================================
 * M19 / T2：功能位 / 台面 / 开孔 —— 纯几何与纯数据派生（无 DOM / Vue / three）
 *
 * 数据落点（挂在 wall 上，SCHEMA 3 保持加法字段、幂等）：
 *   wall.counter  = { on, thick, overhang, back, front, mat }
 *   wall.cutouts  = [{ id, x, y, w, h, r, src:'manual', label }]   手工开孔（自留盆/自留灶）
 *   wall.fixtures = [{ id, kind, name, x, y, w, h, side, spec, front, note }]
 *
 * 坐标系（与 cabinet / render2d 完全一致，别换系）：
 *   墙立面：x 从墙左端起、y 从墙顶向下，mm；离地高 = wall.height − (y + h)
 *   台面平面：x 沿墙从墙左端，y 沿进深从墙内表面指向观众（0..depth），mm
 *   柜身：相对柜身左上角（cb.x, cb.y + bodyOf(cb).top），y 向下
 *
 * 非破坏性原则：cells / panels / specs 一处不改；所有让位由 fixtureDrops 读时派生。
 * 不传 wall 的旧调用方行为完全不变。
 * ============================================================= */
import { bodyOf, cabinetDividerSegments, cabinetPlanFrame } from './cabinet.js';
import {
  FIXTURES, fixtureById, fixtureSpec, fixtureName, fixtureNicheText,
  COUNTER_DEFAULT, COUNTER_MATS, COUNTER_MAT_DEFAULT,
  COUNTER_CUT_UNIT, COUNTER_SPLASH_UNIT, UTILITY_NAMES,
} from '../data/fixtures.js';

const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const ri = (v, d = 0) => Math.round(num(v, d));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const sign = (s) => (Number(s) < 0 ? -1 : 1);

export const FIXTURE_MIN_W = 200;
export const FIXTURE_MIN_H = 60;
export const CUT_MIN = 40;

/* ---------------- 台面配置 / 手工开孔规范化 ---------------- */
export function normalizeCounter(c) {
  const o = c && typeof c === 'object' ? c : {};
  const mat = COUNTER_MATS[o.mat] ? o.mat : COUNTER_MAT_DEFAULT;
  return {
    on: o.on === undefined ? COUNTER_DEFAULT.on : !!o.on,
    thick: clamp(ri(o.thick, COUNTER_DEFAULT.thick), 10, 60),
    overhang: clamp(ri(o.overhang, COUNTER_DEFAULT.overhang), 0, 80),
    back: clamp(ri(o.back, COUNTER_DEFAULT.back), 0, 200),
    front: clamp(ri(o.front, COUNTER_DEFAULT.front), 0, 100),
    mat,
  };
}
export function counterOf(wall) { return normalizeCounter(wall && wall.counter); }

export function nextCutoutId(wall) {
  let max = 0;
  ((wall && wall.cutouts) || []).forEach((c) => {
    const m = /^cut(\d+)$/.exec(String((c && c.id) || ''));
    if (m) max = Math.max(max, Number(m[1]));
  });
  return 'cut' + (max + 1);
}

/** 手工开孔规范化（x/y 都在台面平面坐标里；不改原对象） */
export function normalizeCutouts(list, wall) {
  const L = Math.max(300, ri(wall && wall.length, 4200));
  const arr = Array.isArray(list) ? list : [];
  const seen = new Set();
  return arr.filter((c) => c && typeof c === 'object').map((c) => {
    const w = clamp(ri(c.w, 600), CUT_MIN, L);
    const h = clamp(ri(c.h, 400), CUT_MIN, 1200);
    let id = typeof c.id === 'string' && c.id ? c.id : 'cut1';
    if (seen.has(id)) id = nextCutoutId({ cutouts: [...arr.filter((x) => x !== c)] });
    seen.add(id);
    return {
      id,
      src: 'manual',
      label: typeof c.label === 'string' ? c.label.slice(0, 24) : '',
      x: clamp(ri(c.x, 0), 0, Math.max(0, L - w)),
      y: Math.max(-h, ri(c.y, 60)),
      w, h,
      r: clamp(ri(c.r, 10), 0, Math.min(w, h) / 2),
    };
  });
}

/* ---------------- 功能位实例规范化 ---------------- */
export function nextFixtureId(wall) {
  let max = 0;
  ((wall && wall.fixtures) || []).forEach((f) => {
    const m = /^fx(\d+)$/.exec(String((f && f.id) || ''));
    if (m) max = Math.max(max, Number(m[1]));
  });
  return 'fx' + (max + 1);
}

function normSpec(ov) {
  const o = ov && typeof ov === 'object' ? ov : {};
  const out = {};
  const box = (v) => {
    if (!v || typeof v !== 'object') return undefined;
    const b = {};
    ['w', 'h', 'd', 'r', 'dx', 'dy'].forEach((k) => { if (Number.isFinite(Number(v[k]))) b[k] = Math.round(Number(v[k])); });
    return Object.keys(b).length ? b : undefined;
  };
  ['panel', 'body', 'niche', 'cutout', 'height'].forEach((k) => { const b = box(o[k]); if (b) out[k] = b; });
  if (Array.isArray(o.utilities)) {
    out.utilities = o.utilities.filter((u) => u && typeof u === 'object').map((u) => ({
      t: typeof u.t === 'string' ? u.t.slice(0, 20) : 'socket',
      h: ri(u.h, 500),
      where: typeof u.where === 'string' ? u.where.slice(0, 20) : 'adjacent',
    }));
  }
  if (typeof o.install === 'string' && ['counter', 'cabinet', 'wall', 'bay'].includes(o.install)) out.install = o.install;
  if (typeof o.front === 'string' && ['panel', 'own', 'none'].includes(o.front)) out.front = o.front;
  return out;
}

/** 单个功能位夹进墙范围（不合法一律修正，返回新对象；persist / store 共用） */
export function clampFixture(wall, raw) {
  const L = Math.max(300, ri(wall && wall.length, 4200));
  const H = Math.max(1000, ri(wall && wall.height, 2800));
  const f = raw && typeof raw === 'object' ? raw : {};
  const def = fixtureById(f.kind) || FIXTURES[0];
  const spec = fixtureSpec({ kind: def.id, spec: normSpec(f.spec) });
  const w = clamp(ri(f.w, spec.panel.w), FIXTURE_MIN_W, Math.max(FIXTURE_MIN_W, L));
  /* counter 类的 h 是台面下让位高度（可为 0），其余为立面高度 */
  const minH = spec.install === 'counter' ? 0 : FIXTURE_MIN_H;
  const h = clamp(ri(f.h, spec.install === 'counter' ? (def.under || 0) : spec.panel.h), minH, Math.max(minH, H));
  return {
    id: typeof f.id === 'string' && f.id ? f.id : 'fx1',
    kind: def.id,
    name: typeof f.name === 'string' && f.name ? f.name.slice(0, 24) : '',
    x: clamp(ri(f.x, 0), 0, Math.max(0, L - w)),
    y: clamp(ri(f.y, 0), 0, Math.max(0, H - h)),
    w, h,
    side: sign(f.side),
    spec: normSpec(f.spec),
    front: ['panel', 'own', 'none'].includes(f.front) ? f.front : spec.front,
    note: typeof f.note === 'string' ? f.note.slice(0, 120) : '',
  };
}

/** 整面墙规范化：补 id / 去重 / 逐个夹取；保证 wall.fixtures 是数组 */
export function normalizeFixtures(list, wall) {
  const arr = Array.isArray(list) ? list : [];
  const seen = new Set();
  const out = [];
  arr.forEach((raw) => {
    if (!raw || typeof raw !== 'object') return;
    let f = clampFixture(wall, raw);
    let id = f.id;
    if (!id || seen.has(id)) id = nextFixtureId({ ...wall, fixtures: out });
    seen.add(id);
    f = { ...f, id };
    out.push(f);
  });
  return out;
}

/** 新功能位默认对象（已夹取）；anchor 可给 {x,y,w,h,side} 覆盖落位 */
export function makeFixture(wall, kind, anchor = {}) {
  const def = fixtureById(kind) || FIXTURES[0];
  const L = Math.max(300, ri(wall && wall.length, 4200));
  const H = Math.max(1000, ri(wall && wall.height, 2800));
  const w = clamp(ri(anchor.w, def.panel.w), FIXTURE_MIN_W, L);
  const h = def.install === 'counter' ? (def.under || 0) : clamp(ri(anchor.h, def.panel.h), FIXTURE_MIN_H, H);
  const x = anchor.x != null ? ri(anchor.x) : Math.round((L - w) / 2);
  let y = anchor.y != null ? ri(anchor.y) : Math.round((H - h) / 2);
  if (def.install === 'bay' || (def.install === 'cabinet' && def.height && def.height.ref === 'floor')) {
    if (anchor.y == null) y = Math.max(0, H - ri(anchor.h, def.panel.h));
  }
  return clampFixture(wall, {
    id: anchor.id || nextFixtureId(wall), kind: def.id,
    x, y, w, h, side: anchor.side == null ? 1 : anchor.side,
    front: def.front, spec: anchor.spec || {}, name: anchor.name || '', note: anchor.note || '',
  });
}

/** 功能位在墙立面的矩形（用于 2D / 3D / 导出 / 体检，统一入口） */
export function fixtureRect(fx) {
  return {
    x1: ri(fx && fx.x, 0), x2: ri(fx && fx.x, 0) + Math.max(0, ri(fx && fx.w, 0)),
    y1: ri(fx && fx.y, 0), y2: ri(fx && fx.y, 0) + Math.max(0, ri(fx && fx.h, 0)),
  };
}

/** 功能位中心 x（沿墙，用于烟机同轴 / 水槽灶间距等规则） */
export function fixtureCenterX(fx) { return ri(fx && fx.x, 0) + ri(fx && fx.w, 0) / 2; }

/** 柜体在墙立面的包围矩形（旋转柜沿墙跨度取 footprint extent.u1，与面积口径同源） */
export function facadeRect(cb) {
  const fr = cabinetPlanFrame(cb || {});
  return {
    x1: ri(cb && cb.x, 0), x2: ri(cb && cb.x, 0) + Math.max(0, ri(fr.extent && fr.extent.u1, (cb && cb.w) || 0)),
    y1: ri(cb && cb.y, 0), y2: ri(cb && cb.y, 0) + Math.max(0, ri(cb && cb.h, 0)),
  };
}

function intersects(a, b, tol = 20) {
  const ix = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1);
  const iy = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
  return ix > tol && iy > tol ? { ix, iy } : null;
}

/* ---------------- L2 · 台面派生（实时，由地柜实时算出） ---------------- */
/**
 * 台面分段：同面、贴地的柜体按 x 排序，顶高相同（±5）、间隙 ≤30 的合并成一段。
 * 顶高不同自然分段 → 天然支持高低台。
 * @param {object} wall 墙段（带 counter / length / height）
 * @param {Array} cabinets 整个空间的柜体（按 wallId / side 过滤）
 * @param {number} side +1 / -1
 * @returns {Array<{x1,x2,topY,baseY,depth,side,cabIds}>}
 *   topY  = 台面**顶面**在墙立面的 y；baseY = topY + thick = 柜身顶（台面底）
 *   完成面离地 = wall.height − topY
 */
export function counterRuns(wall, cabinets = [], side = 1) {
  const c = counterOf(wall);
  if (!c.on || !wall) return [];
  const H = ri(wall.height, 2800);
  const sgn = sign(side);
  const list = (cabinets || []).filter((cb) => {
    if (!cb || cb.hidden) return false;
    if (String(cb.wallId || '') !== String(wall.id || '')) return false;
    if (sign(cb.side) !== sgn) return false;
    if (!(cb.d >= 300)) return false;
    /* 贴地柜：安装轮廓底边落在墙底 ±5 */
    return Math.abs((ri(cb.y, 0) + ri(cb.h, 0)) - H) <= 5;
  }).map((cb) => {
    const b = bodyOf(cb);
    const fr = cabinetPlanFrame(cb);
    return {
      cb, x1: ri(cb.x, 0), x2: ri(cb.x, 0) + ri(fr.extent && fr.extent.u1, cb.w),
      cabTopY: ri(cb.y, 0) + b.top, d: ri(cb.d, 600),
    };
  }).sort((a, b) => a.x1 - b.x1 || a.cabTopY - b.cabTopY);
  if (!list.length) return [];

  const runs = [];
  list.forEach((it) => {
    const last = runs[runs.length - 1];
    if (last && Math.abs(last.baseY - it.cabTopY) <= 5 && it.x1 - last.x2 <= 30) {
      last.x2 = Math.max(last.x2, it.x2);
      last.depth = Math.max(last.depth, it.d);
      last.cabIds.push(it.cb.id);
      return;
    }
    runs.push({
      x1: it.x1, x2: it.x2, baseY: it.cabTopY, topY: it.cabTopY - c.thick,
      depth: it.d, cabIds: [it.cb.id], side: sgn,
    });
  });
  runs.forEach((r) => { r.depth += c.overhang; r.top = r.topY; });
  return runs;
}

/** 找某个沿墙 x 落在哪段台面上 */
export function runAtX(runs, x) {
  return (runs || []).find((r) => x >= r.x1 - 1 && x <= r.x2 + 1) || null;
}

/**
 * 台面开孔全集（自动派生 + 手工开孔），台面平面坐标 {x,y,w,h,r}
 * 自动孔 = install:'counter' 的功能位，随器具移动 / 改尺寸 / 删除而变；
 * 手工孔 = wall.cutouts（自留盆 / 自留灶）。
 */
export function fixtureCutouts(wall, cabinets = []) {
  const out = [];
  const sides = [...new Set(((wall && wall.fixtures) || []).map((f) => sign(f && f.side)))];
  const sidesToUse = sides.length ? sides : [1];
  const bySide = new Map(sidesToUse.map((s) => [s, counterRuns(wall, cabinets, s)]));
  ((wall && wall.fixtures) || []).forEach((fx) => {
    if (!fx) return;
    const sp = fixtureSpec(fx);
    if (!sp.cutout) return;
    const runs = bySide.get(sign(fx.side)) || [];
    const run = runAtX(runs, fixtureCenterX(fx));
    const depth = run ? run.depth : 620;
    const cw = clamp(ri(sp.cutout.w, 600), CUT_MIN, 4000);
    const ch = clamp(ri(sp.cutout.h, 380), CUT_MIN, 1200);
    out.push({
      id: 'cut-' + fx.id, src: 'fixture', fid: fx.id,
      kind: fx.kind, name: fixtureName(fx),
      x: fixtureCenterX(fx) + ri(sp.cutout.dx, 0) - cw / 2,
      y: Math.max(0, (depth - ch) / 2 + ri(sp.cutout.dy, 0)),
      w: cw, h: ch,
      r: clamp(ri(sp.cutout.r, 10), 0, Math.min(cw, ch) / 2),
      side: sign(fx.side), depth,
      runX1: run ? run.x1 : null, runX2: run ? run.x2 : null,
      label: '',
    });
  });
  normalizeCutouts(wall && wall.cutouts, wall).forEach((c) => {
    const run = runAtX(bySide.get(1) || [], c.x + c.w / 2);
    out.push({ ...c, side: 1, depth: run ? run.depth : 620, runX1: run ? run.x1 : null, runX2: run ? run.x2 : null });
  });
  return out;
}

/* ---------------- L4 · 柜体非破坏性适配 ---------------- */
/** 与某柜立面相交的功能位（同面、同墙、交集 > 20mm），返回柜身坐标的交集矩形 */
export function fixturesForCabinet(cb, wall) {
  if (!cb || !wall || !Array.isArray(wall.fixtures)) return [];
  const fr = facadeRect(cb);
  const b = bodyOf(cb);
  const oy = ri(cb.y, 0) + b.top;
  const sg = sign(cb.side);
  const out = [];
  wall.fixtures.forEach((fx) => {
    if (!fx || sign(fx.side) !== sg) return;
    const r = fixtureRect(fx);
    /* counter 类 h=台面下让位高度；h=0（灶位）给 60mm 判定带，
     * 覆盖台面厚 20 + 柜顶接缝，让「台面上器具」仍能命中其正下方柜体 */
    const rr = { ...r, y2: Math.max(r.y2, r.y1 + 60) };
    const hit = intersects(fr, rr);
    if (!hit) return;
    out.push({
      fx, spec: fixtureSpec(fx),
      ix: Math.max(fr.x1, r.x1) - ri(cb.x, 0),
      iy: Math.max(fr.y1, rr.y1) - oy,
      iw: hit.ix, ih: Math.max(30, hit.iy),
    });
  });
  return out;
}

/**
 * 该功能位覆盖区域要「扣/换」什么（读时派生，不改 cb）
 * @returns {{has:boolean, cells:number[], panels:string[], shelves:Array, dividers:Array,
 *            hideParts:object, decorDoors:Array, extras:Array, hits:Array}}
 *   cells = 要跳过的单元格下标（门/抽/翻门格）
 *   decorDoors = front:'panel' 时补的同饰面装饰门（柜身坐标）
 *   extras = 加工项（通风孔 / 过管孔 / 防水 / 散热槽）
 */
export function fixtureDrops(cb, wall) {
  const empty = {
    has: false, cells: [], panels: [], shelves: [], dividers: [],
    hideParts: {}, decorDoors: [], extras: [], hits: [],
  };
  const hits = fixturesForCabinet(cb, wall);
  if (!hits.length) return empty;
  const b = bodyOf(cb);
  const ow = b.ow;
  const oh = b.oh;
  const res = { ...empty, has: true, hits };
  /* 每个 box 带自己的 drops：只有声明了 door/drawer 的功能位才扣门抽格
   * （水槽只去层板，不能顺手把水槽柜的门也扣掉） */
  const boxes = hits.map((h) => ({
    x1: h.ix, x2: h.ix + h.iw, y1: h.iy, y2: h.iy + h.ih, d: h.spec.drops || {},
  }));
  const covered = (rect, test) => boxes.some((b2) => {
    if (!test(b2.d)) return false;
    const ix = Math.min(rect.x + rect.w, b2.x2) - Math.max(rect.x, b2.x1);
    const iy = Math.min(rect.y + rect.h, b2.y2) - Math.max(rect.y, b2.y1);
    return ix > 0 && iy > 0 && (ix * iy) / Math.max(1, rect.w * rect.h) >= 0.45;
  });
  const doorTest = (d) => !!(d.door || d.drawer);

  (cb.cells || []).forEach((c, i) => {
    if (c.hidden || c.type === 'open') return;
    if (covered({ x: ri(c.x, 0), y: ri(c.y, 0), w: ri(c.w, 0), h: ri(c.h, 0) }, doorTest)) res.cells.push(i);
  });
  (cb.panels || []).forEach((p) => {
    if (covered({ x: ri(p.x, 0), y: ri(p.y, 0), w: ri(p.w, 0), h: ri(p.h, 0) }, doorTest)) res.panels.push(p.pid);
  });

  const seg = cabinetDividerSegments(cb);
  seg.h.forEach((s) => {
    const inBox = boxes.some((b2) => b2.d.shelf && s.pos >= b2.y1 - 5 && s.pos <= b2.y2 + 5
      && Math.min(s.b, b2.x2) - Math.max(s.a, b2.x1) > (s.b - s.a) * 0.45);
    if (inBox) res.shelves.push(s);
  });
  seg.v.forEach((s) => {
    const inBox = boxes.some((b2) => b2.d.divider && s.pos >= b2.x1 - 5 && s.pos <= b2.x2 + 5
      && Math.min(s.b, b2.y2) - Math.max(s.a, b2.y1) > (s.b - s.a) * 0.45);
    if (inBox) res.dividers.push(s);
  });

  /* 结构件：功能位基本占满一柜才扣（保守，避免跨柜烟机把地柜底板扣掉） */
  hits.forEach((h) => {
    const sp = h.spec;
    const wRatio = h.iw / Math.max(1, ow);
    const hRatio = h.ih / Math.max(1, oh);
    const full = wRatio >= 0.7 && hRatio >= 0.7;
    const d = sp.drops || {};
    if (full) {
      if (d.back) res.hideParts.back = true;
      if (d.bottom) res.hideParts.bottom = true;
      if (d.plinth) res.hideParts.plinth = true;
      if (d.kick) res.hideParts.kick = true;
      if (d.top) res.hideParts.top = true;
    }
    if ((sp.front === 'panel' || h.fx.front === 'panel') && (d.door === 'replace' || d.door === true)) {
      res.decorDoors.push({
        x: clamp(h.ix, 0, ow),
        y: clamp(h.iy, 0, oh),
        w: clamp(h.iw, 60, ow),
        h: Math.max(60, Math.min(h.ih, oh - clamp(h.iy, 0, oh))),
        mat: (cb.specs && cb.specs.doorMat) || (cb.cells && cb.cells[0] && cb.cells[0].mat) || 'cream',
        label: fixtureName(h.fx) + ' · 同饰面门',
        fid: h.fx.id,
      });
    }
    /* 加工项（只提示不裁剪；图纸/报价/体检消费） */
    if (sp.vent && sp.vent.area) {
      res.extras.push({ type: 'ventHole', label: `灶下通风孔 ≥${Math.round(sp.vent.area / 100)}cm²`, fid: h.fx.id });
    }
    if (d.back === 'vent') res.extras.push({ type: 'ventSlot', label: '背板散热槽', fid: h.fx.id });
    if (d.bottom === 'waterproof') res.extras.push({ type: 'waterproof', label: '柜底板防水（铝箔 / 抬高 50）', fid: h.fx.id });
    if (sp.id === 'dishwasher' || sp.id === 'washer') {
      res.extras.push({ type: 'pipeHole', label: '邻柜 100×100 过管孔', fid: h.fx.id });
    }
  });
  return res;
}

/* ---------------- L5 · 点位表 / 报价参考项 ---------------- */
/** 功能位与水电点位表数据（方案包 / UI 共用） */
export function fixtureSchedule(wall, cabinets = []) {
  const H = ri(wall && wall.height, 2800);
  const cuts = fixtureCutouts(wall, cabinets);
  const runs = counterRuns(wall, cabinets, 1);
  const rows = ((wall && wall.fixtures) || []).map((fx, i) => {
    const sp = fixtureSpec(fx);
    const cut = cuts.find((c) => c.fid === fx.id);
    const run = runAtX(runs, fixtureCenterX(fx));
    const utils = (sp.utilities || []).map((u, k) => ({
      no: `F${i + 1}-${k + 1}`, t: u.t, name: UTILITY_NAMES[u.t] || u.t,
      h: ri(u.h, 0), where: u.where || 'adjacent',
    }));
    return {
      no: `F${i + 1}`, id: fx.id, name: fixtureName(fx), kind: fx.kind,
      wallName: (wall && wall.name) || '墙面',
      x: ri(fx.x, 0), w: ri(fx.w, 0),
      bottom: Math.max(0, H - (ri(fx.y, 0) + ri(fx.h, 0))),
      top: ri(fx.y, 0),
      panel: `${Math.round(sp.panel.w)} × ${Math.round(sp.panel.h)}`,
      body: sp.body ? `${Math.round(sp.body.w)} × ${Math.round(sp.body.h)} × ${Math.round(sp.body.d)}` : '—',
      cut: cut ? `${Math.round(cut.w)} × ${Math.round(cut.h)}${cut.r ? `，R${Math.round(cut.r)}` : ''}` : '—',
      cutMargin: cut && cut.runX1 != null
        ? Math.round(Math.min(cut.x - cut.runX1, cut.runX2 - cut.x - cut.w)) : null,
      niche: fixtureNicheText(fx),
      counterTop: run ? Math.max(0, H - run.topY) : null,
      utilities: utils,
      note: fx.note || sp.tip || '',
    };
  });
  return { rows, cutouts: cuts, runs };
}

/** 台面 / 挡水 / 开孔加工的「参考项」粗估（不进板材 total 公式） */
export function counterReference(wall, cabinets = []) {
  const c = counterOf(wall);
  const out = { on: !!c.on, items: [], total: 0, mat: c.mat, matName: (COUNTER_MATS[c.mat] || {}).name || '石英石' };
  if (!c.on || !wall) return out;
  const sides = [...new Set([1, ...((wall.fixtures || []).map((f) => sign(f && f.side)))])];
  let meters = 0;
  sides.forEach((s) => { counterRuns(wall, cabinets, s).forEach((r) => { meters += (r.x2 - r.x1) / 1000; }); });
  meters = Math.round(meters * 100) / 100;
  const cuts = fixtureCutouts(wall, cabinets);
  const push = (label, qty, unit, price, note) => {
    if (qty <= 0) return;
    const amount = Math.round(qty * price);
    out.items.push({ label, qty, unit, price, amount, note: note || '' });
    out.total += amount;
  };
  push(`台面（${out.matName}）`, meters, '延米', (COUNTER_MATS[c.mat] || {}).price || 580,
    `板厚 ${c.thick}，前伸 ${c.overhang}`);
  if (c.back > 0) push('后挡水', meters, '延米', COUNTER_SPLASH_UNIT, `高 ${c.back}`);
  push('台面开孔加工', cuts.length, '个', COUNTER_CUT_UNIT,
    cuts.filter((x) => x.src === 'manual').length ? '含自留盆/自留灶手挖孔' : '由台上器具派生');
  return out;
}

export { FIXTURES, fixtureById, fixtureSpec, fixtureName, fixtureNicheText, COUNTER_MATS };
