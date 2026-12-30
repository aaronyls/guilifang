import { defineStore } from 'pinia';
import { ElMessage } from 'element-plus';
import { PRESETS } from '../data/presets.js';
import { STYLES } from '../data/styles.js';
import { doorStyleId } from '../data/doorStyles.js';
import { checkRoom } from '../core/checks.js';
/* M18：门窗洞口（数据夹取 / 分块） */
import {
  clampOpening, clampWallOpenings, makeOpening, normalizeOpenings, openingKind, OPENING_DEFAULT, OPENING_MIN_H,
} from '../core/openings.js';
/* M19：功能位 / 台面 / 开孔（数据规范化唯一口径在 core/fixtures.js + data/fixtures.js） */
import {
  clampFixture, makeFixture, normalizeCounter, normalizeCutouts, nextCutoutId, nextFixtureId,
  fixtureCutouts, counterRuns, fixtureDrops, fixtureSchedule, counterReference, fitFixtureToHost,
} from '../core/fixtures.js';
import { fixtureById as fixtureDefById, fixtureName, FIXTURE_DISCLAIMER } from '../data/fixtures.js';
/* P1 / M25：水电点位图例库 */
import { normalizePoints as normPoints, makePoint, clampPoint, nextPointId, pointName as pointTypeName } from '../core/points.js';
import { DECOR_BY_ID } from '../data/decor.js';
import { findFreePosFor, computeFreeRect, resolvePosition, overlaps, snapToWallNetwork, straightenOntoWall } from '../core/geometry.js';
/* M9/T4.1：平面拖动吸附 + 平面干涉检测（转角对齐 / 穿模提示） */
import { snapPlanX, roomInterferences } from '../core/planGeom.js';
/* M13/R2：柜内布局模板 / 场景模板 / 镜像（纯函数在 core/layouts.js） */
import {
  layoutById, sceneById, buildLayoutCells, buildSceneBays, buildScenePlan, mirrorCellsX,
} from '../core/layouts.js';
import {
  splitCells, removeDivider, moveDivider, moveCellEdge, resizeCabinetEdge,
  cabinetDividerSegments, cellIndexAt, bodyOf, applyBodyGaps, MIN_CELL,
  ensurePanels, mergeRectOf, makePlanOutline,
} from '../core/cabinet.js';
import { buildBOM, buildParts, summarizeParts, cabinetHardware } from '../core/parts.js';
import {
  BOARD_TYPES, BOARD_BODY_DEFAULT, BOARD_DOOR_DEFAULT, normalizeBoardPrices, normalizePricingMode,
} from '../data/prices.js';
import {
  snapshot, loadLocal, saveLocal, clearLocal, normalizeProject, parseProjectFile, isFreshMode,
} from '../core/persist.js';
import {
  mountOf, decorZOf, dzOf, clampDecorZ, snapDecorZ, remapDz, decorDepthInfo,
} from '../core/decorPlace.js';

/* ================= M1 多墙体数据地基 =================
 * 一个 canvas = 一个「空间(room)」：内含多面墙段 + 该空间全部柜体/预留块。
 * 兼容策略：单墙 room 的 `wall` getter 直接返回 room 本体（187 项回归零破坏，
 * 且 QA 有 ~50 处直写 wall.cabinets/blocks/w/h 依赖这一点）；
 * 真相源 = walls[activeWallIdx].length/height，room.w/h 只是活动墙尺寸的兼容镜像。 */
const ROOM_W = 4200;
const ROOM_H = 2800;
const WALL_THICKNESS = 120;              // 默认墙厚 mm（等厚，P0）
const makeWall = (id, length, height, name = '墙面') => ({
  id, name, length, height, angle: 0, x: 0, y: 0, curve: null, thickness: WALL_THICKNESS,
  openings: [],
});
const DEFAULT_ROOM = () => ({
  id: 'c1',
  name: '画布 1 · 墙面',
  w: ROOM_W,
  h: ROOM_H,
  walls: [makeWall('w1', ROOM_W, ROOM_H)],
  activeWallIdx: 0,
  blocks: [],
  cabinets: [],
});
/* 第 n 个空间的初始 room（墙段 id 与画布 id 同步编号） */
const newRoom = (n) => {
  const room = DEFAULT_ROOM();
  room.id = 'c' + n;
  room.name = `画布 ${n} · 墙面`;
  room.walls[0].id = 'w' + n;
  return room;
};

/* 墙段默认字段：只补缺失值，绝不覆盖已有值（导入/撤销旧快照时安全） */
function ensureWall(seg, i) {
  const w = seg && typeof seg === 'object' ? seg : {};
  if (!w.id) w.id = 'w' + (i + 1);
  if (!w.name) w.name = i === 0 ? '墙面' : `墙 ${i + 1}`;
  if (w.length == null) w.length = ROOM_W;
  if (w.height == null) w.height = ROOM_H;
  if (w.angle == null) w.angle = 0;
  if (w.x == null) w.x = 0;
  if (w.y == null) w.y = 0;
  if (w.curve === undefined) w.curve = null;
  if (w.thickness == null) w.thickness = WALL_THICKNESS;
  /* M18：门窗洞口（缺省 []；旧快照/导入数据在这里补齐并夹进墙面范围） */
  if (!Array.isArray(w.openings)) w.openings = [];
  else w.openings = normalizeOpenings(w.openings, w);
  /* M19：台面参数 / 手工开孔 / 功能位（缺省值幂等，旧快照零变化） */
  w.counter = normalizeCounter(w.counter);
  w.cutouts = normalizeCutouts(w.cutouts, w);
  if (!Array.isArray(w.fixtures)) w.fixtures = [];
  /* P1 / M25：水电点位（旧快照补 []） */
  if (!Array.isArray(w.points)) w.points = [];
  else w.points = normPoints(w.points, w);
  return w;
}

/* 补齐 room 的多墙体结构（walls/activeWallIdx/柜体 wallId+outline+rotation）。
 * 幂等：已有值一律保留，只补缺失字段。 */
function ensureRoom(room) {
  if (!room || typeof room !== 'object') return room;
  if (!Array.isArray(room.walls) || !room.walls.length) {
    room.walls = [makeWall('w1', room.w || ROOM_W, room.h || ROOM_H, room.name || '墙面')];
  }
  room.walls = room.walls.map(ensureWall);
  let ai = Number(room.activeWallIdx);
  if (!Number.isInteger(ai) || ai < 0 || ai >= room.walls.length) ai = 0;
  room.activeWallIdx = ai;
  const activeId = room.walls[ai].id;
  (room.cabinets || []).forEach((cb) => {
    if (!cb.wallId) cb.wallId = activeId;
    if (cb.outline === undefined) cb.outline = null;
    if (cb.rotation == null) cb.rotation = 0;
    /* v3.7：墙有两个面 —— side=+1 法线侧（原「室内侧」），-1 另一面 */
    if (cb.side !== 1 && cb.side !== -1) cb.side = 1;
    /* M2.1/M2.2：plan footprint 圆角（平面图拖角产生）；贴墙侧 tl/tr 强制 0（贴合边必须直） */
    if (!cb.cornerR || typeof cb.cornerR !== 'object') cb.cornerR = { tl: 0, tr: 0, br: 0, bl: 0 };
    cb.cornerR.tl = 0;
    cb.cornerR.tr = 0;
    if (Number(cb.cornerR.br) > 0 || Number(cb.cornerR.bl) > 0) {
      cb.outline = makePlanOutline(cb.w, cb.d, cb.cornerR);
    }
  });
  (room.blocks || []).forEach((b) => {
    if (!b.wallId) b.wallId = activeId;
    if (b.side !== 1 && b.side !== -1) b.side = 1;
    if (b.rotation == null) b.rotation = 0;
  });
  /* 镜像同步：room.w/h 跟随活动墙段（墙段为真相源） */
  room.w = room.walls[ai].length;
  room.h = room.walls[ai].height;
  return room;
}

let uid = 0;
const cellId = () => 'cell' + (++uid);
/* 剪贴板与自动保存定时器放在模块作用域，不进入响应式状态（避免被序列化） */
let clipboard = '';
let saveTimer = 0;

/* 导入/恢复后重新对齐自增序号，避免新建对象 id 撞车 */
function reseedSeq(state) {
  let bMax = 0, cbMax = 0, cidMax = 0;
  state.canvases.forEach((w) => {
    (w.blocks || []).forEach((b) => {
      const m = /^b(\d+)$/.exec(b.id || '');
      if (m) bMax = Math.max(bMax, Number(m[1]));
    });
    (w.cabinets || []).forEach((cb) => {
      const m = /^cb(\d+)$/.exec(cb.id || '');
      if (m) cbMax = Math.max(cbMax, Number(m[1]));
      (cb.cells || []).forEach((c) => {
        const n = /^cell(\d+)$/.exec(c.cid || '');
        if (n) cidMax = Math.max(cidMax, Number(n[1]));
      });
      (cb.decos || []).forEach((d) => {
        const n = /^dc(\d+)$/.exec(d.did || '');
        if (n) cidMax = Math.max(cidMax, Number(n[1]));
      });
    });
  });
  state.blockSeq = bMax;
  state.cabinetSeq = cbMax;
  uid = Math.max(uid, cidMax);
}

/* 补齐所有空间/柜体/单元格的默认字段（导入的旧数据也能正常渲染） */
function hydrate(state) {
  state.canvases.forEach((w) => {
    ensureRoom(w);
    (w.cabinets || []).forEach((cb) => {
      ensureSpecs(cb);
      cb.cells = (cb.cells || []).map(ensureCell);
      ensureDecor(cb);
    });
  });
  reseedSeq(state);
}

/* 补齐单元格的默认字段，保证老数据 / 导入数据也能用 */
export function ensureCell(c) {
  if (!c.type) c.type = 'open';
  if (!c.mat) c.mat = 'cream';
  if (!c.cid) c.cid = cellId();
  if (!c.handle) c.handle = c.type === 'open' ? 'none' : 'bar';
  if (!c.hinge) c.hinge = 'left';
  if (c.leaves == null) c.leaves = c.type === 'door' && c.w > 700 ? 2 : 1;
  if (c.hidden == null) c.hidden = false;
  if (!c.doorStyle) c.doorStyle = 'flat';
  return c;
}

/* 柜体规格默认值：底板离地 100（踢脚），顶部留空 0 */
export function ensureSpecs(cb) {
  const d = cb.specs || (cb.specs = {});
  if (!d.thick) d.thick = 18;
  if (!d.back) d.back = '9mm 背板';
  if (d.inset == null) d.inset = 20;
  if (d.depth == null) d.depth = cb.d || 600;
  if (d.bottom == null) d.bottom = 100;
  if (d.top == null) d.top = 0;
  if (d.kick == null) d.kick = 0; // 0 = 留空不装踢脚板（旧字段，等价于 plinthH=0）
  /* 柜体结构工艺（v1.5） */
  if (d.topStyle == null) d.topStyle = 'side';   // side=侧盖顶（顶板夹中间）| top=顶盖侧（顶板通长）
  if (d.plinthH == null) d.plinthH = Math.min(d.bottom, 100);  // 脚线高度 mm，0=纯悬空；常规 60/80/100
  if (d.plinthBack == null) d.plinthBack = 60;                 // 脚线后退 mm
  /* 板件工艺（v1.6） */
  if (d.backMode == null) d.backMode = 'overlay';        // overlay 外盖贴背 | groove 四边进槽
  if (d.shelfType == null) d.shelfType = 'adjustable';   // 新层板默认活动层板
  if (!d.shelfTypes || typeof d.shelfTypes !== 'object' || Array.isArray(d.shelfTypes)) d.shelfTypes = {};
  if (!Array.isArray(d.rails)) d.rails = [];             // 拉条：{ id, dir:'h'|'v', pos, width }
  /* 收口件与封边（v1.3） */
  if (d.topFill == null) d.topFill = 'none';   // none | board | shadow
  if (d.fillL == null) d.fillL = 0;            // 左侧收口板宽 mm
  if (d.fillR == null) d.fillR = 0;            // 右侧收口板宽 mm
  if (d.band == null) d.band = 1;              // 封边厚度 mm（0 = 不封边）
  if (!d.bodyMat) d.bodyMat = (cb.cells && cb.cells[0] && cb.cells[0].mat) || 'cream'; // 柜身板材材质
  if (!d.hideParts) d.hideParts = {};
  if (!Array.isArray(d.hideDividers)) d.hideDividers = [];
  /* 图层自定义名称：板件/层板/单元格是派生出来的，没有自己的 name 字段，
   * 但现场需要给它们起名（「挂衣区」「鞋格」），所以按 key 存一份覆盖值。
   * key 形如 part:top / div:h:1200 / cell:3 / rail:r1 */
  if (!d.labels || typeof d.labels !== 'object' || Array.isArray(d.labels)) d.labels = {};
  ensurePanels(cb);
  return d;
}

/* 柜内陈设：坐标相对「柜身」左上角（与单元格同一套 mm 坐标系），y 向下。
 * d 是进深，只用于 3D；2D 立面只关心包围盒。 */
export function ensureDecor(cb) {
  if (!Array.isArray(cb.decos)) cb.decos = [];
  cb.decos.forEach((d) => {
    if (!d.did) d.did = 'dc' + (++uid);
    if (d.w == null) d.w = 300;
    if (d.h == null) d.h = 300;
    if (d.d == null) d.d = 200;
    /* dz = 相对挂载基准的 Z 偏移（mm）。null = 未手动调整，用挂载方式默认值 */
    if (d.dz == null) d.dz = null;
    /* rotY = 绕 Y 轴（竖直轴）的朝向角（度，0~359）。0 = 正面朝观众（+Z）。
     * 老工程 / 撤销到旧快照时没有这个字段，一律补 0，不改渲染口径。 */
    if (d.rotY == null) d.rotY = 0;
  });
  return cb.decos;
}

/* 找一个空位：把「层板线 + 柜身底板」当作可落座的台面，
 * 从上到下（先挑靠近柜身 55% 高度的那层）逐行向右试摆，
 * 找一个不与已有陈设重叠的位置。找不到就退回居中摆放。 */
export function freeDecorSlot(cb, d) {
  const body = bodyOf(cb);
  const t = Math.max(9, Math.round(Number((cb.specs && cb.specs.thick) || 18)));
  const seg = cabinetDividerSegments(cb);
  const seats = [...new Set([...(seg.h || []).map((s) => Math.round(s.pos)), body.oh - t])];
  const pref = body.oh * 0.55;
  seats.sort((a, b) => Math.abs(a - pref) - Math.abs(b - pref));
  const others = cb.decos || [];
  const GAP = 12;
  const hit = (x, y) => others.some((o) => !(
    x + d.w + GAP <= o.x || o.x + o.w + GAP <= x
    || y + d.h + GAP <= o.y || o.y + o.h + GAP <= y
  ));
  /* 放在门板后面等于白放（2D 立面按遮挡规则不画），所以优先挑开放格；
   * 三个采样点都要落在开放格里，避免大件横跨到门板后面。 */
  const inOpen = (x, y) => {
    const pts = [[x + d.w / 2, y + d.h / 2], [x + 8, y + d.h / 2], [x + d.w - 8, y + d.h / 2]];
    return pts.every(([px, py]) => {
      const ci = cellIndexAt(cb, px, py);
      if (ci < 0) return true;
      const c = cb.cells[ci];
      return !!c && !c.hidden && c.type === 'open';
    });
  };
  for (const onlyOpen of [true, false]) {
    for (const seat of seats) {
      const y = seat - d.h;
      if (y < t + 2) continue;
      for (let x = t + 10; x + d.w <= cb.w - t; x += 40) {
        if (hit(x, y)) continue;
        if (onlyOpen && !inOpen(x, y)) continue;
        return { x: Math.round(x), y: Math.round(y) };
      }
    }
  }
  return null;
}

/* =============================================================
 * 陈设位置：不再限制在柜身里
 *
 * 坐标仍用「宿主柜的柜身坐标」（y 向下，0 = 柜身顶面），但只夹在**墙面**范围内，
 * 因此可以跑出柜子：
 *   y + h ≤ 0        柜顶以上
 *   y ≥ 柜身高        柜身以下 → 落到地面
 *   x 越出柜身左右     柜子旁边 → 贴墙
 * 覆盖在门板/抽面所在的格子上 → 视为挂在门板正面。
 * mount 由几何关系推导，2D/3D 与状态栏共用。
 * ============================================================= */
export const MOUNT_NAMES = { inside: '柜内', top: '柜顶', face: '门板正面', floor: '地面', wall: '墙面' };

/* 挂载判定与 Z 轴几何统一放在 core/decorPlace.js（2D/3D/属性面板共用一份） */
export { mountOf };

/* 兼容旧调用 */
export function decorZoneOf(cb, d) { return mountOf(cb, d); }

/** 把陈设夹在墙面范围内（不再夹进柜身） */
export function clampDecor(cb, d, wall) {
  const body = bodyOf(cb);
  const W = Math.max(600, Number(wall && wall.w) || 4200);
  const H = Math.max(600, Number(wall && wall.h) || 2800);
  d.w = Math.max(40, Math.round(d.w));
  d.h = Math.max(30, Math.round(d.h));
  /* 先换算到墙坐标夹取，再换回柜身坐标 —— 这样「跑出柜子」是合法的，
   * 但永远不会跑到墙面外面去 */
  const wx = cb.x + d.x;
  const wy = cb.y + body.top + d.y;
  const nx = Math.max(0, Math.min(Math.max(0, W - d.w), wx));
  const ny = Math.max(0, Math.min(Math.max(0, H - d.h), wy));
  d.x = Math.round(nx - cb.x);
  d.y = Math.round(ny - cb.y - body.top);
  /* 顶封板那一段是实心板：底边落在（顶封板底面, 柜身顶）之间时，
   * 夹到最近的合法面 —— 柜身顶 0 或 柜顶 −top，不要悬在封板里 */
  if (body.top > 0) {
    const b = d.y + d.h;
    if (b > -body.top && b < 0) {
      d.y = Math.abs(b) < Math.abs(b + body.top) ? -d.h : -body.top - d.h;
    }
  }
  return d;
}

/**
 * 陈设吸附：找最近的可落座面（层板顶面 / 柜身底板 / 柜身顶 / 柜顶 / 地面）
 * 与最近的竖向参照（柜侧板 / 柜边 / 墙边 / 柜中）。
 * 阈值 18mm 内直接贴齐；够不着时，只有「在柜内」才按重力落到本格支撑面 ——
 * 放在墙上/地面的东西不该被吸回柜子里。
 */
export function snapDecor(cb, d, wall) {
  const body = bodyOf(cb);
  const t = Math.max(9, Math.round(Number((cb.specs && cb.specs.thick) || 18)));
  const SNAP = 18;
  const seg = cabinetDividerSegments(cb);
  const W = Math.max(600, Number(wall && wall.w) || 4200);
  const H = Math.max(600, Number(wall && wall.h) || 2800);

  /* 落座面（柜身坐标）：层板顶面 = pos − t/2；格底由层板线覆盖；
   * 再加「地面」——墙面最底，柜子站在地上时它就等于柜体底边 */
  const floorY = H - cb.y - body.top;
  const seats = [body.oh - t, 0, -body.top, floorY];
  (seg.h || []).forEach((s) => seats.push(s.pos - t / 2));

  const bottom = d.y + d.h;
  let best = null;
  seats.forEach((seat) => {
    /* 柜顶/地面这类「大面」给 40mm 容差：拖到上沿附近就该贴上去，
     * 18mm 只适合层板（层板间距密，容差大了会抢吸附） */
    const tol = (seat === 0 || seat === -body.top || seat === floorY) ? 40 : SNAP;
    const dy = Math.abs(seat - bottom);
    if (dy <= tol && (!best || dy < best.dy)) best = { dy, y: seat - d.h };
  });
  if (best) d.y = Math.round(best.y);

  if (!best && mountOf(cb, d) === 'inside') {
    const ci = cellIndexAt(cb, d.x + d.w / 2, d.y + d.h / 2);
    const cell = ci >= 0 ? cb.cells[ci] : null;
    if (cell) {
      const lo = cell.y - t, hi = cell.y + cell.h + 0.5;
      const local = seats.filter((s) => s >= lo && s <= hi);
      let low = null;
      local.forEach((seat) => {
        if (seat >= bottom - 0.5 && seat - d.h >= -0.5 && (low == null || seat < low)) low = seat;
      });
      if (low != null) d.y = Math.round(low - d.h);
    }
  }

  /* 竖向参照：柜身内沿 / 柜边 / 墙边 / 居中 */
  const xs = [
    t, body.ow - t - d.w,           // 柜内左右（让开侧板）
    0, body.ow - d.w,               // 柜身外沿（贴边）
    -cb.x, W - cb.x - d.w,          // 墙面左右
    Math.round((body.ow - d.w) / 2),
  ];
  let bx = null;
  xs.forEach((v) => {
    const dx = Math.abs(v - d.x);
    if (dx <= SNAP && (!bx || dx < bx.dx)) bx = { dx, x: v };
  });
  if (bx) d.x = Math.round(bx.x);
  return d;
}

export const useDesignStore = defineStore('design', {
  state: () => {
    const base = {
      theme: 'light',
      canvases: [DEFAULT_ROOM()],
      currentCanvas: 0,
      blockSeq: 0,
      cabinetSeq: 0,
      styleIdx: 0,
      selection: { type: 'wall' }, // wall | block | cabinet | board | divider | multi
      hover: null,                // 鼠标悬停对象：{ type, id, decorId? }（只做浅色轮廓，不进历史）
      viewMode: '2d',
      /* M2：2D 画布的两种视图 —— elevation=单墙立面（现状）；floorplan=多墙平面图（俯视） */
      /* v3.7：2D 只剩平面图（立面视图已从 UI 移除，渲染器仍保留给导出用） */
      canvasMode: 'floorplan',
      zoom: 1,
      drag: null,
      /* v3.8：画墙工具（平面图）。true 时在画布上按下 → 拉出一条新墙；
       * 起点/终点会吸附到已有墙的中线任意位置（T 型接头） */
      wallDraw: false,
      /* 画墙草稿（不进历史，move 时整对象替换以保证响应式） */
      planDraft: null,
      snapLines: [],           // 拖动时命中的吸附参考线
      genTargetId: null,
      exportVisible: false,
      bomVisible: false,
      quoteVisible: false,
      helpVisible: false,
      checkVisible: false,     // M16 / R4：方案体检弹窗
      styleVisible: false,     // M15 / R3：一键换装弹窗
      guideVisible: false,     // M16 / R4：新手引导（首次启动自动弹）
      doorOpen: 0,             // 3D 门板开合：0 = 全关，1 = 全开
      showWall3d: true,        // 3D 墙体显隐（看内部结构时可关掉）
      showDoors: true,         // 门板 / 抽面 / 翻门显隐（关掉直接看内部格局）
      split: { visible: false, axis: 'h', scope: 'cabinet', cellIndex: -1, count: 2 },
      showGrid: true,
      showSnap: true,
      /* 新柜体默认留空（墙面属性里可改） */
      defaults: { top: 0, bottom: 100 },
      /* 板材类型（R2）：柜体 / 柜门基材分开选，计价按基材不按饰面花色 */
      boardBody: BOARD_BODY_DEFAULT,
      boardDoor: BOARD_DOOR_DEFAULT,
      /* M20：板材单价自定义（按基材 key 覆盖默认价，空对象 = 全用默认价） */
      boardPrices: {},
      /* M27：报价计价方式 —— net = 按板件净面积（默认/现口径）；projection = 按投影面积（整包综合单价） */
      pricingMode: 'net',
      /* 持久化 */
      noPersist: isFreshMode(),
      restored: false,
      savedAt: 0,
      /* M9：最近一次平面吸附命中（状态栏提示用；不进快照） */
      planSnap: null,
      _undo: [],
      _redo: [],
    };
    /* 启动即恢复上次的工程（?fresh=1 时跳过） */
    const auto = loadLocal();
    if (auto) {
      base.theme = auto.theme;
      base.styleIdx = auto.styleIdx;
      base.currentCanvas = auto.currentCanvas;
      base.canvases = auto.canvases;
      base.defaults = auto.defaults;
      if (BOARD_TYPES[auto.boardBody]) base.boardBody = auto.boardBody;
      if (BOARD_TYPES[auto.boardDoor]) base.boardDoor = auto.boardDoor;
      base.boardPrices = normalizeBoardPrices(auto.boardPrices);
      base.pricingMode = normalizePricingMode(auto.pricingMode);
      base.savedAt = auto.savedAt;
      base.restored = true;
      hydrate(base);
    } else if (!base.noPersist) {
      /* M16：首次启动（本地没有任何工程）弹一次三步引导；?fresh=1 自动化模式不弹 */
      base.guideVisible = true;
    }
    return base;
  },

  getters: {
    /* 当前空间（原 canvas 语义升级为「空间 room」） */
    room: (state) => state.canvases[state.currentCanvas],
    /* 当前编辑的活动墙段 */
    activeWall: (state) => {
      const r = state.canvases[state.currentCanvas];
      return r && Array.isArray(r.walls) ? r.walls[r.activeWallIdx || 0] || null : null;
    },
    /* M2 视图状态与墙体辅助 */
    isFloorplan: (state) => state.canvasMode === 'floorplan',
    wallCount: (state) => {
      const r = state.canvases[state.currentCanvas];
      return r && Array.isArray(r.walls) ? r.walls.length : 0;
    },
    activeWallId: (state) => {
      const r = state.canvases[state.currentCanvas];
      const seg = r && Array.isArray(r.walls) ? r.walls[r.activeWallIdx || 0] : null;
      return seg ? seg.id : null;
    },
    /* M2.1 图层树三级：空间 → 墙体 → 该墙下的柜体/预留块 */
    wallsWithObjects: (state) => {
      const r = state.canvases[state.currentCanvas];
      if (!r || !Array.isArray(r.walls)) return [];
      const cabs = r.cabinets || [];
      const blocks = r.blocks || [];
      return r.walls.map((w) => ({
        wallId: w.id,
        wall: w,
        cabinets: cabs.filter((c) => !c.wallId || c.wallId === w.id),
        blocks: blocks.filter((b) => !b.wallId || b.wallId === w.id),
      }));
    },
    /* 兼容 getter（M1 核心决策）：
     * - 单墙 room → 直接返回 room 本体（身份稳定，187 项回归 + QA ~50 处直写零破坏）
     * - 多墙 room → 返回「活动墙」的只读合成视图（过滤副本；所有写操作必须走 actions/room） */
    wall: (state) => {
      const r = state.canvases[state.currentCanvas];
      if (!r) return null;
      if (!Array.isArray(r.walls) || r.walls.length <= 1) return r;
      const seg = r.walls[r.activeWallIdx || 0] || r.walls[0];
      const onSeg = (o) => !o.wallId || o.wallId === seg.id;
      return {
        id: seg.id,
        name: seg.name || r.name,
        w: seg.length,
        h: seg.height,
        blocks: (r.blocks || []).filter(onSeg),
        cabinets: (r.cabinets || []).filter(onSeg),
        /* M19：墙段上的台面/开孔/功能位在合成视图里保留只读引用 */
        counter: seg.counter, cutouts: seg.cutouts, fixtures: seg.fixtures, openings: seg.openings,
      };
    },
    /* 多选：selection.ids 是唯一数据源，type==='multi' 时属性面板显示批量设置 */
    isMulti: (state) => !!(state.selection && state.selection.type === 'multi'),
    multiIds: (state) => {
      const sel = state.selection || {};
      if (Array.isArray(sel.ids) && sel.ids.length) return sel.ids;
      return sel.id ? [sel.id] : [];
    },
    selectedObjects: (state) => {
      const sel = state.selection || {};
      const w = state.canvases[state.currentCanvas];
      const ids = Array.isArray(sel.ids) && sel.ids.length ? sel.ids : (sel.id ? [sel.id] : []);
      if (sel.type === 'multi') return [...w.cabinets, ...w.blocks].filter((o) => ids.includes(o.id));
      if (sel.type === 'cabinet') return w.cabinets.filter((c) => c.id === sel.id);
      if (sel.type === 'block') return w.blocks.filter((b) => b.id === sel.id);
      return [];
    },
    curCabinet: (state) => {
      const sel = state.selection;
      if (!sel || !sel.id || sel.type === 'multi') return null;
      return state.canvases[state.currentCanvas].cabinets.find((c) => c.id === sel.id) || null;
    },
    curBlock: (state) => {
      const sel = state.selection;
      if (!sel || !sel.id || sel.type === 'multi') return null;
      return state.canvases[state.currentCanvas].blocks.find((b) => b.id === sel.id) || null;
    },
    curCell: (state) => {
      const sel = state.selection;
      if (!sel || sel.type !== 'board') return null;
      const cb = state.canvases[state.currentCanvas].cabinets.find((c) => c.id === sel.id);
      return cb ? cb.cells[sel.boardIndex] || null : null;
    },
    /* M18：当前选中的门窗洞口（selection = { type:'opening', wallId, id }） */
    curOpening: (state) => {
      const sel = state.selection;
      if (!sel || sel.type !== 'opening') return null;
      const room = state.canvases[state.currentCanvas];
      const walls = (room && room.walls) || [];
      const wall = walls.find((w) => w.id === sel.wallId) || walls[room.activeWallIdx || 0];
      return wall ? (wall.openings || []).find((o) => o.id === sel.id) || null : null;
    },
    canUndo: (state) => state._undo.length > 0,
    canRedo: (state) => state._redo.length > 0,
    /* 当前选中对象能否分层 */
    splitScope: (state) => {
      const sel = state.selection;
      if (!sel) return null;
      if (sel.type === 'cabinet' || sel.type === 'divider') return { scope: 'cabinet', id: sel.id, cellIndex: -1 };
      if (sel.type === 'board') return { scope: 'cell', id: sel.id, cellIndex: sel.boardIndex };
      return null;
    },
    /* 当前选区是否可删除（开放格不可删） */
    canDelete: (state) => {
      const sel = state.selection;
      if (!sel || sel.type === 'wall') return false;
      if (sel.type === 'board') {
        const cb = state.canvases[state.currentCanvas].cabinets.find((c) => c.id === sel.id);
        const c = cb && cb.cells[sel.boardIndex];
        return !!c && c.type !== 'open';
      }
      return true;
    },
    /* 是否可分层 */
    canSplit: (state) => {
      const sel = state.selection;
      return !!sel && (sel.type === 'cabinet' || sel.type === 'board' || sel.type === 'divider');
    },
    hiddenAll: (state) => {
      const w = state.canvases[state.currentCanvas];
      const all = [...w.blocks, ...w.cabinets];
      return all.length > 0 && all.every((o) => o.hidden);
    },
    /* 整墙开料单：板件模型是报价 / 开料单 / 排料的唯一数据源（按所选板材类型计价） */
    /* M16 / R4：方案体检（不合理尺寸 / 摆放提醒；只提示，不改数据） */
    checkReport: (state) => checkRoom(state.canvases[state.currentCanvas]),
    /* M9/T4.1：柜体平面 footprint 互相侵入清单
     * kind='crossFace' 才是真问题（跨墙/跨面穿模）；同墙同面的「吊柜压立柜」是正常做法 */
    planInterferences: (state) => roomInterferences(state.canvases[state.currentCanvas]),
    bom: (state) => buildBOM(state.canvases[state.currentCanvas], {
      boardBody: state.boardBody, boardDoor: state.boardDoor, boardPrices: state.boardPrices,
    }),
  },

  actions: {
    /* 按 id 查对象：多墙下必须能查到**任意墙**上的柜体/块（3D 里点非活动墙的柜子、
     * 左栏图层树点击都要用）。单墙时 room 就是 wall 本体，行为与旧实现一致。 */
    blockById(id) {
      const r = this.room;
      const list = (r && Array.isArray(r.blocks)) ? r.blocks : this.wall.blocks;
      return list.find((b) => b.id === id) || null;
    },
    cabinetById(id) {
      const r = this.room;
      const list = (r && Array.isArray(r.cabinets)) ? r.cabinets : this.wall.cabinets;
      return list.find((c) => c.id === id) || null;
    },

    /* ---------- 历史记录（撤销 / 重做） ----------
     * M1 起快照从「单墙 canvas」升级为「空间 room」：walls/activeWallIdx/全部墙柜体一起进栈。 */
    commit() {
      /* 兼容兜底：QA/组件可能直接写 room.w/h（镜像），commit 时反推回活动墙段，避免两处漂移 */
      this._syncActiveWallFromMirror();
      /* M2.1：柜体宽/深被改过后，圆角 outline 必须重新派生，否则平面图/3D 形状与世界尺寸不一致 */
      (this.room.cabinets || []).forEach((cb) => {
        const cr = cb.cornerR;
        if (cr) {
          cr.tl = 0;
          cr.tr = 0;
          if (Number(cr.br) > 0 || Number(cr.bl) > 0) cb.outline = makePlanOutline(cb.w, cb.d, cr);
        }
      });
      this._undo.push(this._snap());
      if (this._undo.length > 60) this._undo.shift();
      this._redo = [];
    },
    /* 镜像 → 墙段：room.w/h 是活动墙 length/height 的兼容镜像 */
    _syncActiveWallFromMirror() {
      const r = this.room;
      if (!r || !Array.isArray(r.walls) || !r.walls.length) return;
      const seg = r.walls[r.activeWallIdx || 0];
      if (!seg) return;
      seg.length = Math.round(Number(r.w) || seg.length);
      seg.height = Math.round(Number(r.h) || seg.height);
    },
    /* 墙段 → 镜像：切换/加载后让 room.w/h 跟随活动墙 */
    _applyActiveWall(seg) {
      if (!seg) return;
      this.room.w = seg.length;
      this.room.h = seg.height;
    },
    /* M15：撤销快照 = 房间 + 当前风格序号（一键换装改了两者，必须一起回退） */
    _snap() {
      return JSON.stringify({ styleIdx: this.styleIdx, room: this.room });
    },
    _restore(json) {
      const parsed = JSON.parse(json);
      const room = parsed && parsed.room ? parsed.room : parsed;   // 兼容旧纯 room 快照
      if (parsed && Number.isFinite(Number(parsed.styleIdx))) this.styleIdx = Number(parsed.styleIdx);
      ensureRoom(room);
      Object.assign(this.room, room);
      this.room.cabinets.forEach((cb) => {
        ensureSpecs(cb);
        cb.cells.forEach(ensureCell);
      });
      this.selection = { type: 'wall' };
      this.drag = null;
    },
    undo() {
      if (!this._undo.length) { ElMessage.info('没有可撤销的操作'); return; }
      this._redo.push(this._snap());
      this._restore(this._undo.pop());
    },
    redo() {
      if (!this._redo.length) { ElMessage.info('没有可重做的操作'); return; }
      this._undo.push(this._snap());
      this._restore(this._redo.pop());
    },

    /* ---------- 主题 / 视图 ---------- */
    setTheme(t) { this.theme = t; },
    toggleTheme() { this.theme = this.theme === 'dark' ? 'light' : 'dark'; },

    /* ---------- 画布（空间） ---------- */
    addCanvas() {
      this.commit();
      const n = this.canvases.length + 1;
      this.canvases.push(newRoom(n));
      this.currentCanvas = this.canvases.length - 1;
      /* v3.7：2D 只有平面图 */
      this.canvasMode = 'floorplan';
      this.selection = { type: 'wall' };
      this.drag = null;
    },
    switchCanvas(i) {
      if (!this.canvases[i]) return;
      /* 切走前先把镜像写回旧空间的墙段，避免尺寸漂移 */
      this._syncActiveWallFromMirror();
      this.currentCanvas = i;
      /* v3.7：2D 只有平面图，不再按墙数切换 */
      if (this.wallCount <= 1) this.canvasMode = 'floorplan';
      this.selection = { type: 'wall' };
      this.drag = null;
    },
    renameCanvas(i, name) {
      const n = (name || '').trim();
      if (!n) return;
      const room = this.canvases[i];
      if (!room) return;
      room.name = n.slice(0, 24);
      /* 单墙空间：画布名即墙名，两处保持一致（多墙时墙段有自己的名字） */
      if (Array.isArray(room.walls) && room.walls.length === 1) room.walls[0].name = room.name;
    },
    /* M2.1：删除画布（空间）。至少保留一个；currentCanvas 自动修正 */
    deleteCanvas(i) {
      if (this.canvases.length <= 1) {
        ElMessage.warning('至少保留一个画布');
        return false;
      }
      const idx = Number.isInteger(i) ? i : this.currentCanvas;
      if (!this.canvases[idx]) return false;
      this.commit();
      this.canvases.splice(idx, 1);
      let cur = this.currentCanvas;
      if (cur >= this.canvases.length) cur = this.canvases.length - 1;
      if (idx < cur) cur -= 1;
      this.currentCanvas = cur;
      if (this.wallCount <= 1) this.canvasMode = 'floorplan';
      this.selection = { type: 'wall' };
      this.drag = null;
      return true;
    },

    /* ---------- 多墙体（M1 数据地基；M2 接入平面图） ---------- */
    _activeWallId() {
      return this.activeWallId;
    },
    /* 某面墙的只读视图（w/h + 该墙下的柜体/块）。
     * 装饰夹取、3D 拖动夹取都要按「对象所在的那面墙」算尺寸，
     * 用活动墙的尺寸会把别的墙上的柜子夹到错误范围。单墙返回 this.wall（身份稳定）。 */
    _wallViewOf(wallId) {
      const room = this.room;
      const walls = (room && Array.isArray(room.walls)) ? room.walls : [];
      if (walls.length <= 1) return this.wall;
      const seg = walls.find((w) => w.id === wallId) || walls[room.activeWallIdx || 0] || walls[0];
      const firstId = walls[0].id;
      const onSeg = (o) => (o.wallId || firstId) === seg.id;
      return {
        id: seg.id,
        name: seg.name,
        w: seg.length,
        h: seg.height,
        blocks: (room.blocks || []).filter(onSeg),
        cabinets: (room.cabinets || []).filter(onSeg),
        counter: seg.counter, cutouts: seg.cutouts, fixtures: seg.fixtures, openings: seg.openings,
      };
    },
    /* M2：切换 2D 视图。单墙空间没有平面图（D2），强制回立面；顶视图任意墙数可用 */
    /* M2.2：2D 只有两种视图。平面图是异形柜圆角/墙体布局的唯一入口（单墙也允许进入） */
    setCanvasMode(m) {
      const next = m === 'floorplan' ? 'floorplan' : 'elevation';
      if (next === this.canvasMode) return next;
      this.canvasMode = next;
      this.drag = null;
      this.hover = null;
      if (next === 'elevation') {
        /* 回立面时选中当前活动墙，避免残留平面图里的柜体选中态 */
        this.selection = { type: 'wall', wallId: this.activeWallId };
      }
      return next;
    },
    /* 选中某面墙（平面图 / 左侧栏点选）：切活动墙 + 选中态 */
    selectWall(wallIdOrIdx) {
      const room = this.room;
      if (!Array.isArray(room.walls)) return null;
      const idx = typeof wallIdOrIdx === 'number'
        ? wallIdOrIdx
        : room.walls.findIndex((s) => s.id === wallIdOrIdx);
      if (!Number.isInteger(idx) || idx < 0 || idx >= room.walls.length) return null;
      this.switchActiveWall(idx);
      this.selection = { type: 'wall', wallId: room.walls[idx].id };
      return room.walls[idx];
    },
    /* M2.1：删除墙体 + 级联删除该墙下所有柜体/预留块。至少保留一面墙 */
    deleteWall(wallId) {
      const room = this.room;
      const walls = room.walls || [];
      if (walls.length <= 1) {
        ElMessage.warning('至少保留一面墙');
        return false;
      }
      const idx = walls.findIndex((s) => s.id === wallId);
      if (idx < 0) return false;
      this.commit();
      const wid = walls[idx].id;
      walls.splice(idx, 1);
      room.cabinets = room.cabinets.filter((c) => c.wallId !== wid);
      room.blocks = room.blocks.filter((b) => b.wallId !== wid);
      let ai = room.activeWallIdx || 0;
      if (idx < ai) ai -= 1;
      if (ai >= walls.length) ai = walls.length - 1;
      if (ai < 0) ai = 0;
      room.activeWallIdx = ai;
      this._applyActiveWall(walls[ai]);
      if (walls.length <= 1) this.canvasMode = 'floorplan';
      this.selection = { type: 'wall', wallId: walls[ai].id };
      this.drag = null;
      return true;
    },
    /* v3.8：画墙工具开关（平面图）。打开后画布上按下 = 拉新墙 */
    setWallDraw(on) {
      this.wallDraw = !!on;
      if (!this.wallDraw) this.planDraft = null;
    },
    /* v3.8：按「平面图两点」直接落一面新墙（画墙工具的提交入口）。
     * 端点是否落在别的墙上由调用方（Canvas2D 的吸附）决定，这里只负责建段。 */
    addWallDrawn(seg2, opts = {}) {
      const room = this.room;
      const walls = room.walls || [];
      const x1 = Number(seg2 && seg2.x1) || 0;
      const y1 = Number(seg2 && seg2.y1) || 0;
      const x2 = Number(seg2 && seg2.x2) || 0;
      const y2 = Number(seg2 && seg2.y2) || 0;
      const len = Math.round(Math.hypot(x2 - x1, y2 - y1));
      if (len < 100) return null;
      let maxN = 0;
      walls.forEach((s) => {
        const m = /^w(\d+)$/.exec(s.id || '');
        if (m) maxN = Math.max(maxN, Number(m[1]));
      });
      const ref = walls[0] || {};
      /* 角度保留 2 位小数：整数度在 3m 长的墙上会偏 5mm，端点就落不到墙中线上（v3.8） */
      const angRaw = ((Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI + 360) % 360;
      const ang = Math.round(angRaw * 100) / 100;
      this.commit();
      const seg = {
        ...makeWall(
          'w' + (maxN + 1),
          len,
          seg2.height != null ? seg2.height : (Number(ref.height) || ROOM_H),
          seg2.name || `墙 ${walls.length + 1}`,
        ),
        angle: ang,
        x: Math.round(x1),
        y: Math.round(y1),
        thickness: seg2.thickness != null ? seg2.thickness : (Number(ref.thickness) || WALL_THICKNESS),
      };
      walls.push(seg);
      room.activeWallIdx = walls.length - 1;
      this._applyActiveWall(seg);
      this.canvasMode = 'floorplan';
      this.selection = { type: 'wall', wallId: seg.id };
      this.drag = null;
      if (!opts.keepDraft) this.planDraft = null;
      return seg;
    },
    /* 新增墙段并切为活动墙：默认接在最后一面墙末端、转 90°（形成 L/U 型） */
    addWall(opts = {}) {
      const room = this.room;
      this.commit();
      const last = room.walls[room.walls.length - 1] || room.walls[0];
      let maxN = 0;
      room.walls.forEach((s) => {
        const m = /^w(\d+)$/.exec(s.id || '');
        if (m) maxN = Math.max(maxN, Number(m[1]));
      });
      const lastAngle = Number(last && last.angle) || 0;
      const la = (lastAngle * Math.PI) / 180;
      const lastEnd = {
        x: Math.round((Number(last && last.x) || 0) + (Number(last && last.length) || 0) * Math.cos(la)),
        y: Math.round((Number(last && last.y) || 0) + (Number(last && last.length) || 0) * Math.sin(la)),
      };
      const seg = {
        ...makeWall(
          'w' + (maxN + 1),
          opts.length != null ? opts.length : 3000,
          opts.height != null ? opts.height : ((last && last.height) || ROOM_H),
          opts.name || `墙 ${room.walls.length + 1}`,
        ),
        angle: opts.angle != null ? opts.angle : ((lastAngle + 90) % 360 + 360) % 360,
        x: opts.x != null ? opts.x : lastEnd.x,
        y: opts.y != null ? opts.y : lastEnd.y,
        thickness: opts.thickness != null ? opts.thickness : ((last && last.thickness) || WALL_THICKNESS),
      };
      room.walls.push(seg);
      room.activeWallIdx = room.walls.length - 1;
      this._applyActiveWall(seg);
      this.canvasMode = 'floorplan';
      this.selection = { type: 'wall', wallId: seg.id };
      this.drag = null;
      return seg;
    },
    /* M2.1：从某面墙的端点续接一面新墙（平面图「单击端点建墙」）。
     * M4 修正：不再机械地用「终点 +90° / 起点 -90°」，而是在 4 个候选里选
     * 「室内侧最朝向已有房间」的那个 —— 否则从起点续接出来的墙，室内侧会背对原有房间，
     * 新墙上的柜子就跑到房间外面去了（用户实测反馈 #5）。
     * 室内侧约定：内法线 = (-sinθ, cosθ)，即行进方向的右手侧。
     * 插入位置仍在原墙之后，保持 walls 数组的链式邻接关系。 */
    addWallFromPoint(wallId, end = 'end') {
      const room = this.room;
      const walls = room.walls || [];
      const idx = walls.findIndex((s) => s.id === wallId);
      if (idx < 0) return null;
      this.commit();
      const seg0 = walls[idx];
      const a0 = ((Number(seg0.angle) || 0) * Math.PI) / 180;
      const px = Number(seg0.x) || 0;
      const py = Number(seg0.y) || 0;
      const len0 = Number(seg0.length) || 0;
      const clicked = end === 'start'
        ? { x: px, y: py }
        : { x: px + len0 * Math.cos(a0), y: py + len0 * Math.sin(a0) };
      let maxN = 0;
      walls.forEach((s) => {
        const m = /^w(\d+)$/.exec(s.id || '');
        if (m) maxN = Math.max(maxN, Number(m[1]));
      });
      const L = Math.max(300, Math.min(20000, Math.round(len0) || 3000));
      const thickness = Number(seg0.thickness) || WALL_THICKNESS;
      const norm = (d) => (((d % 360) + 360) % 360);

      /* 房间参考点：优先用「已有柜子的重心」（用户视角里的房间就在柜子那一侧），
       * 没有柜子时退化为活动墙中点朝室内偏移 —— 两者都只用来判方向。 */
      const refPoint = () => {
        const cabs = room.cabinets || [];
        if (cabs.length) {
          let sx = 0;
          let sy = 0;
          cabs.forEach((cb) => {
            const w = walls.find((k) => k.id === cb.wallId) || walls[0];
            if (!w) return;
            const wa = ((Number(w.angle) || 0) * Math.PI) / 180;
            const dx = Math.cos(wa);
            const dy = Math.sin(wa);
            const u = (Number(cb.x) || 0) + (Number(cb.w) || 0) / 2;
            const v = (Number(w.thickness) || 120) / 2 + (Number(cb.d) || 600) / 2;
            sx += Number(w.x || 0) + dx * u - dy * v;
            sy += Number(w.y || 0) + dy * u + dx * v;
          });
          return { x: sx / cabs.length, y: sy / cabs.length };
        }
        const nx = -Math.sin(a0);
        const ny = Math.cos(a0);
        return {
          x: px + Math.cos(a0) * len0 / 2 + nx * (thickness / 2 + 800),
          y: py + Math.sin(a0) * len0 / 2 + ny * (thickness / 2 + 800),
        };
      };
      const R = refPoint();

      /* 只有两条几何线（±90°），每条可正走/反走，共 4 个候选 */
      const cands = [];
      [90, -90].forEach((d) => {
        const angle = norm((Number(seg0.angle) || 0) + d);
        const ar = (angle * Math.PI) / 180;
        const dx = Math.cos(ar);
        const dy = Math.sin(ar);
        const legacyDir = end === 'start' ? -90 : 90;   // 旧口径
        cands.push({ angle, x: clicked.x, y: clicked.y, dx, dy, legacy: d === legacyDir });
        cands.push({ angle, x: clicked.x - dx * L, y: clicked.y - dy * L, dx, dy, legacy: false });
      });
      const scoreOf = (c) => {
        const mx = c.x + c.dx * L / 2;
        const my = c.y + c.dy * L / 2;
        const nx = -c.dy;
        const ny = c.dx;
        const vx = R.x - mx;
        const vy = R.y - my;
        const vl = Math.hypot(vx, vy) || 1;
        return (vx / vl) * nx + (vy / vl) * ny;
      };
      cands.forEach((c) => { c.score = scoreOf(c); });
      let best = cands.reduce((p, c) => (c.score > p.score ? c : p), cands[0]);
      /* 都不明显（比如两面墙近乎共线）→ 回到旧口径，避免奇怪的跳变 */
      if (!best || best.score < 0.2) best = cands.find((c) => c.legacy) || best;

      const seg = {
        ...makeWall(
          'w' + (maxN + 1),
          L,
          Number(seg0.height) || ROOM_H,
          `墙 ${walls.length + 1}`,
        ),
        angle: best.angle,
        x: Math.round(best.x),
        y: Math.round(best.y),
        thickness,
      };
      walls.splice(idx + 1, 0, seg);
      room.activeWallIdx = idx + 1;
      this._applyActiveWall(seg);
      this.canvasMode = 'floorplan';
      this.selection = { type: 'wall', wallId: seg.id };
      this.drag = null;
      return seg;
    },
    /* M2：平面图拖墙端点。
     * - end：方向按 0/90 吸附（偏离 ≤8°），长度沿方向投影取 10mm
     * - start：终点固定，反向求长度与角度；上一面墙的终点跟随（共享角点联动，只改长度）
     * - opts.noCommit：拖拽热路径不逐帧进撤销栈（指针按下时由 UI 调一次 commit） */
    /* M2.2：墙端点拖拽。方向按 0/45/90 吸附；端点会吸附到其它墙的端点
     * （两个端点相交即可拼出闭合区域）。opts.noCommit 供拖拽热路径。 */
    moveWallEndpoint(wallId, end, pt, opts = {}) {
      const room = this.room;
      const walls = room.walls || [];
      const i = walls.findIndex((s) => s.id === wallId);
      if (i < 0 || !pt) return null;
      const seg = walls[i];
      if (!opts.noCommit) this.commit();
      const start = { x: Number(seg.x) || 0, y: Number(seg.y) || 0 };
      const angle = Number(seg.angle) || 0;
      const ar = (angle * Math.PI) / 180;
      const oldEnd = {
        x: start.x + (Number(seg.length) || 0) * Math.cos(ar),
        y: start.y + (Number(seg.length) || 0) * Math.sin(ar),
      };
      const SNAP = 220;
      /* v3.8：不再只吸附「别的墙的端点」，而是吸附整条墙中线 ——
       * 端点落在任何一面墙的中段都能形成 T 型接头（装修里最常见的构造）。 */
      const snapOf = (p) => snapToWallNetwork(walls, p, {
        excludeWallId: seg.id, tolEnd: SNAP, tolLine: 160,
      });
      /* 方向角保留 2 位小数：吸附到墙上时，端点必须**精确**落在墙中线上，
       * 取整到 1° 会在 3m 长的墙上偏 5mm，接头就判不出来了（v3.8）。 */
      const dirAngle = (from, to) => {
        const v = ((Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI + 360) % 360;
        return Math.round(v * 100) / 100;
      };
      const snapAngle = (raw, current) => {
        /* 只在吸附容差内改角度：0/45/90/…；偏离 >10° 时保持原角度、只改长度 */
        const near = Math.round(raw / 45) * 45;
        const diff = Math.abs((((raw - near) % 360) + 540) % 360 - 180);
        const cur = Number(current) || 0;
        return diff <= 10 ? ((near % 360) + 360) % 360 : ((Math.round(cur) % 360) + 360) % 360;
      };
      if (end === 'end') {
        const hit = snapOf(pt);
        const rawAng = hit
          ? dirAngle(start, hit)
          : (Math.atan2(pt.y - start.y, pt.x - start.x) * 180) / Math.PI;
        /* v3.9：接到墙上时把方向拉直到 0/90/180（相对宿主墙）。
         * 手拖得到的 88.4° / 91.7° 会变成斜插，看起来「墙永远拉不直」。 */
        const straight = hit ? straightenOntoWall(walls, hit.wallId, start, rawAng) : null;
        const ang = straight ? straight.ang : (hit ? rawAng : snapAngle(rawAng, angle));
        const nar = (ang * Math.PI) / 180;
        let len;
        if (straight && straight.keep) len = Math.round(Math.hypot(hit.x - start.x, hit.y - start.y));
        else if (straight) len = straight.len;
        else if (hit) len = Math.round(Math.hypot(hit.x - start.x, hit.y - start.y));
        else len = Math.round(((pt.x - start.x) * Math.cos(nar) + (pt.y - start.y) * Math.sin(nar)) / 10) * 10;
        len = Math.max(300, Math.min(20000, len));
        seg.angle = ang;
        seg.length = len;
        const newEnd = { x: start.x + len * Math.cos(nar), y: start.y + len * Math.sin(nar) };
        /* 共享角点：下一面墙原来起点就在旧终点 → 跟着挪（保持它自己的角度） */
        const next = walls[i + 1];
        if (next && Math.hypot((Number(next.x) || 0) - oldEnd.x, (Number(next.y) || 0) - oldEnd.y) <= 2) {
          next.x = Math.round(newEnd.x);
          next.y = Math.round(newEnd.y);
        }
      } else {
        const hit = snapOf(pt);
        const rawAng = hit
          ? dirAngle(hit, oldEnd)
          : (Math.atan2(oldEnd.y - pt.y, oldEnd.x - pt.x) * 180) / Math.PI;
        /* 拉直：以固定终点 oldEnd 为 anchor，方向取「oldEnd → start」= rawAng + 180 */
        const backDir = ((rawAng + 180) % 360 + 360) % 360;
        const straight = hit ? straightenOntoWall(walls, hit.wallId, oldEnd, backDir) : null;
        const ang = straight
          ? ((straight.ang + 180) % 360)
          : (hit ? rawAng : snapAngle(rawAng, angle));
        const nar = (ang * Math.PI) / 180;
        let len;
        if (straight && straight.keep) len = Math.round(Math.hypot(oldEnd.x - hit.x, oldEnd.y - hit.y));
        else if (straight) len = straight.len;
        else if (hit) len = Math.round(Math.hypot(oldEnd.x - hit.x, oldEnd.y - hit.y));
        else len = Math.round(Math.hypot(oldEnd.x - pt.x, oldEnd.y - pt.y) / 10) * 10;
        len = Math.max(300, Math.min(20000, len));
        seg.angle = ang;
        seg.length = len;
        /* 吸附到墙上时起点必须**直接落在吸附点**上：用 oldEnd − len·dir 反算会因长度取整
         * 把起点推离墙中线 1mm，T 型接头就断了（v3.8）。自由拖拽仍按长度反算。 */
        if (straight && !straight.keep) {
          seg.x = straight.x;
          seg.y = straight.y;
        } else if (hit) {
          seg.x = Math.round(hit.x);
          seg.y = Math.round(hit.y);
        } else {
          seg.x = Math.round(oldEnd.x - len * Math.cos(nar));
          seg.y = Math.round(oldEnd.y - len * Math.sin(nar));
        }
        /* 共享角点：上一面墙原来终点就在旧起点 → 只改它的长度（角度不变） */
        const prev = walls[i - 1];
        if (prev) {
          const pa = ((Number(prev.angle) || 0) * Math.PI) / 180;
          const prevEnd = {
            x: (Number(prev.x) || 0) + (Number(prev.length) || 0) * Math.cos(pa),
            y: (Number(prev.y) || 0) + (Number(prev.length) || 0) * Math.sin(pa),
          };
          if (Math.hypot(prevEnd.x - start.x, prevEnd.y - start.y) <= 2) {
            const d = (Number(seg.x) - (Number(prev.x) || 0)) * Math.cos(pa)
              + (Number(seg.y) - (Number(prev.y) || 0)) * Math.sin(pa);
            prev.length = Math.max(300, Math.min(20000, Math.round(d)));
            clampWallOpenings(prev);
          }
        }
      }
      clampWallOpenings(seg);
      if (i === (room.activeWallIdx || 0)) {
        room.w = seg.length;
        room.h = seg.height;
      }
      return seg;
    },
    /* M2.2：整面墙体拖拽。起点/终点双向吸附（v3.8：吸附到别的墙中线任意位置，
     * 两端都吸附时按两点重定角度与长度 → 可拼出闭合区域）。
     * 注意：拖动宿主墙**不会**带着依附在它身上的墙一起走（和 M2 以来「各墙独立」的口径一致）；
     * 接头靠坐标重合判定，所以拖远了接头就自然断开 —— 需要时把端点重新拖回去吸附。 */
    moveWall(wallId, pt, opts = {}) {
      const room = this.room;
      const walls = room.walls || [];
      const i = walls.findIndex((s) => s.id === wallId);
      if (i < 0 || !pt) return null;
      const seg = walls[i];
      if (!opts.noCommit) this.commit();
      const angle = Number(seg.angle) || 0;
      const ar = (angle * Math.PI) / 180;
      const len = Math.max(300, Number(seg.length) || 3000);
      const dir = { x: Math.cos(ar), y: Math.sin(ar) };
      const SNAP = 220;
      const snapOf = (p) => snapToWallNetwork(walls, p, {
        excludeWallId: seg.id, tolEnd: SNAP, tolLine: 160,
      });
      let start = { x: Math.round(Number(pt.x) || 0), y: Math.round(Number(pt.y) || 0) };
      let end = { x: start.x + len * dir.x, y: start.y + len * dir.y };
      const sHit = snapOf(start);
      if (sHit) {
        start = { x: sHit.x, y: sHit.y };
        end = { x: start.x + len * dir.x, y: start.y + len * dir.y };
      }
      const eHit = snapOf(end);
      if (eHit) {
        const d = Math.hypot(eHit.x - start.x, eHit.y - start.y);
        if (d >= 300) {
          seg.angle = ((Math.round((Math.atan2(eHit.y - start.y, eHit.x - start.x) * 180) / Math.PI) % 360) + 360) % 360;
          seg.length = Math.max(300, Math.min(20000, Math.round(d)));
        }
      }
      seg.x = Math.round(start.x);
      seg.y = Math.round(start.y);
      clampWallOpenings(seg);
      if (i === (room.activeWallIdx || 0)) {
        room.w = seg.length;
        room.h = seg.height;
      }
      return seg;
    },
    switchActiveWall(i) {
      const room = this.room;
      if (!Array.isArray(room.walls) || i < 0 || i >= room.walls.length) return null;
      if (i === (room.activeWallIdx || 0)) return room.walls[i];
      this._syncActiveWallFromMirror();
      room.activeWallIdx = i;
      this._applyActiveWall(room.walls[i]);
      this.selection = { type: 'wall' };
      this.drag = null;
      return room.walls[i];
    },
    /* 修改任意墙段属性（白名单；改活动墙尺寸时同步兼容镜像） */
    setWallProp(wallId, key, value, opts = {}) {
      const room = this.room;
      const seg = (room.walls || []).find((s) => s.id === wallId);
      if (!seg) return null;
      const WHITELIST = ['name', 'length', 'height', 'angle', 'x', 'y', 'thickness', 'curve'];
      if (!WHITELIST.includes(key)) return null;
      if (!opts.noCommit) this.commit();
      if (key === 'name') seg.name = String(value || '').replace(/\s+/g, ' ').trim().slice(0, 24) || seg.name;
      else if (key === 'curve') seg.curve = value && typeof value === 'object' ? { ...value } : null;
      else {
        let n = Math.round(Number(value) || 0);
        if (key === 'length') n = Math.max(300, Math.min(20000, n));
        if (key === 'height') n = Math.max(1000, Math.min(5000, n));
        if (key === 'thickness') n = Math.max(60, Math.min(400, n));
        if (key === 'angle') n = ((n % 360) + 360) % 360;
        seg[key] = n;
      }
      /* M18：墙长/墙高缩小时，洞口跟着夹回墙面范围内 */
      if (key === 'length' || key === 'height') clampWallOpenings(seg);
      if (seg === room.walls[room.activeWallIdx || 0]) {
        if (key === 'length') room.w = seg.length;
        if (key === 'height') room.h = seg.height;
        if (key === 'name' && room.walls.length === 1) room.name = seg.name;
      }
      return seg;
    },
    /* ---------- M18：门窗洞口 ----------
     * 洞口挂在墙段上（wall.openings）；3D/2D/导出都从这一份数据派生。
     * 一次增删改 = 一步撤销（noCommit 供平面图拖动热路径用）。 */
    addOpening(kind, opts = {}) {
      const room = this.room;
      const wid = opts.wallId || this.activeWallId;
      const wall = (room.walls || []).find((w) => w.id === wid) || (room.walls || [])[room.activeWallIdx || 0];
      if (!wall) return null;
      if (!Array.isArray(wall.openings)) wall.openings = [];
      if (wall.openings.length >= 12) { ElMessage.warning('单面墙最多 12 个洞口'); return null; }
      if (!opts.noCommit) this.commit();
      const op = makeOpening(wall, kind, opts);
      wall.openings.push(op);
      if (!opts.keepSelection) this.selection = { type: 'opening', wallId: wall.id, id: op.id };
      return op;
    },
    updateOpening(wallId, id, patch = {}, opts = {}) {
      const room = this.room;
      const wid = wallId || this.activeWallId;
      const wall = (room.walls || []).find((w) => w.id === wid) || (room.walls || [])[room.activeWallIdx || 0];
      if (!wall || !id) return null;
      const list = Array.isArray(wall.openings) ? wall.openings : (wall.openings = []);
      const i = list.findIndex((o) => o.id === id);
      if (i < 0) return null;
      if (!opts.noCommit) this.commit();
      const cur = list[i];
      const merged = { ...cur };
      ['x', 'w', 'sill', 'h', 'hinge', 'swing', 'name'].forEach((k) => {
        if (patch && Object.prototype.hasOwnProperty.call(patch, k)) merged[k] = patch[k];
      });
      if (patch && Object.prototype.hasOwnProperty.call(patch, 'kind')) {
        merged.kind = openingKind(patch.kind);
        if (merged.kind === 'door') merged.sill = 0;
        else if (!(Number(cur.sill) > 0)) {
          const H = Math.max(1000, Math.round(Number(wall.height) || 2800));
          merged.sill = Math.max(0, Math.min(OPENING_DEFAULT.window.sill, H - OPENING_MIN_H));
        }
      }
      const next = { ...clampOpening(wall, merged), id: cur.id };
      list[i] = next;
      return next;
    },
    removeOpening(wallId, id) {
      const room = this.room;
      const wid = wallId || this.activeWallId;
      const wall = (room.walls || []).find((w) => w.id === wid) || (room.walls || [])[room.activeWallIdx || 0];
      if (!wall || !Array.isArray(wall.openings)) return false;
      const i = wall.openings.findIndex((o) => o.id === id);
      if (i < 0) return false;
      this.commit();
      wall.openings.splice(i, 1);
      if (this.selection && this.selection.type === 'opening' && this.selection.id === id) {
        this.selection = { type: 'wall', wallId: wall.id };
      }
      return true;
    },
    /* =============================================================
     * M19 / T5：功能位、台面参数、手工开孔
     * 全部挂在墙段（walls[i]）上，与 M18 洞口同构；一次增删改 = 一步撤销。
     * ============================================================= */
    _wallSeg(wallId) {
      const room = this.room;
      const wid = wallId || this.activeWallId;
      return (room && Array.isArray(room.walls) ? room.walls : []).find((w) => w.id === wid)
        || (room && room.walls ? room.walls[room.activeWallIdx || 0] : null);
    },
    /** 功能位定位：{type:'fixture', wallId, id} */
    findFixture(wallId, id) {
      const wall = this._wallSeg(wallId);
      if (!wall || !id) return null;
      return (wall.fixtures || []).find((f) => f.id === id) || null;
    },
    /** 当前选中功能位（属性面板用） */
    curFixture() {
      const sel = this.selection;
      if (!sel || sel.type !== 'fixture') return null;
      return this.findFixture(sel.wallId, sel.id);
    },
    /** 台面 / 开孔 / drops / 点位表 / 参考项的统一读取入口（组件与 QA 都走这里） */
    counterOf(wallId) { return normalizeCounter(this._wallSeg(wallId) && this._wallSeg(wallId).counter); },
    counterRunsOf(wallId, side = 1) {
      const w = this._wallSeg(wallId);
      return w ? counterRuns(w, this.room.cabinets, side) : [];
    },
    cutoutsOf(wallId) {
      const w = this._wallSeg(wallId);
      return w ? fixtureCutouts(w, this.room.cabinets) : [];
    },
    dropsOf(cb) {
      const w = this._wallSeg(cb && cb.wallId);
      return w ? fixtureDrops(cb, w) : null;
    },
    scheduleOf(wallId) {
      const w = this._wallSeg(wallId);
      return w ? fixtureSchedule(w, this.room.cabinets) : { rows: [], cutouts: [], runs: [] };
    },
    counterReferenceOf(wallId) {
      const w = this._wallSeg(wallId);
      return w ? counterReference(w, this.room.cabinets) : { on: false, items: [], total: 0 };
    },
    /** 添加功能位：优先对齐到选中柜体，否则按目录默认落位到活动墙 */
    addFixture(kind, opts = {}) {
      const def = fixtureDefById(kind);
      if (!def) { ElMessage.warning('未知功能件'); return null; }
      const wall = this._wallSeg(opts.wallId);
      if (!wall) return null;
      if (!Array.isArray(wall.fixtures)) wall.fixtures = [];
      if (wall.fixtures.length >= 24) { ElMessage.warning('单面墙最多 24 个功能位'); return null; }
      let anchor = { ...opts };
      /* 未给锚点时，选中柜体 → 按柜体所在位置对齐 */
      const sel = this.selection;
      if (anchor.x == null && sel && (sel.type === 'cabinet' || sel.type === 'board')) {
        const cb = this.cabinetById(sel.id);
        if (cb && (!cb.wallId || cb.wallId === wall.id)) {
          const H = Number(wall.height) || 2800;
          const b = bodyOf(cb);
          const w = Math.min(anchor.w || def.panel.w, cb.w);
          anchor.x = Math.round(cb.x + (cb.w - w) / 2);
          if (def.install === 'counter') {
            const runs = counterRuns(wall, this.room.cabinets, cb.side || 1);
            const run = runs.find((r) => cb.x >= r.x1 - 1 && cb.x + cb.w <= r.x2 + 1);
            anchor.y = run ? run.topY : cb.y + b.top - 20;
          } else if (def.install === 'bay' || (def.height && def.height.ref === 'floor')) {
            anchor.y = Math.max(0, H - (anchor.h || def.panel.h));
          } else {
            anchor.y = Math.round(cb.y + b.top);
          }
          anchor.side = cb.side || 1;
        }
      }
      if (!opts.noCommit) this.commit();
      const fx = makeFixture(wall, kind, anchor);
      wall.fixtures.push(fx);
      if (!opts.keepSelection) this.selection = { type: 'fixture', wallId: wall.id, id: fx.id };
      return fx;
    },
    updateFixture(wallId, id, patch = {}, opts = {}) {
      const wall = this._wallSeg(wallId);
      const list = wall && Array.isArray(wall.fixtures) ? wall.fixtures : null;
      if (!list) return null;
      const i = list.findIndex((f) => f.id === id);
      if (i < 0) return null;
      if (!opts.noCommit) this.commit();
      const cur = list[i];
      if (patch.kind && patch.kind !== cur.kind) {
        /* 换件：尺寸与 front 回到新目录默认，位置尽量保留 */
        const next = makeFixture(wall, patch.kind, {
          id: cur.id, x: cur.x, y: cur.y, side: cur.side, name: '', note: cur.note,
        });
        list[i] = next;
        return next;
      }
      const merged = { ...cur };
      ['x', 'y', 'w', 'h', 'side', 'name', 'front', 'note'].forEach((k) => {
        if (Object.prototype.hasOwnProperty.call(patch, k)) merged[k] = patch[k];
      });
      if (Object.prototype.hasOwnProperty.call(patch, 'spec')) merged.spec = patch.spec;
      list[i] = { ...clampFixture(wall, merged), id: cur.id };
      return list[i];
    },
    removeFixture(wallId, id) {
      const wall = this._wallSeg(wallId);
      if (!wall || !Array.isArray(wall.fixtures)) return false;
      const i = wall.fixtures.findIndex((f) => f.id === id);
      if (i < 0) return false;
      this.commit();
      wall.fixtures.splice(i, 1);
      if (this.selection && this.selection.type === 'fixture' && this.selection.id === id) {
        this.selection = { type: 'wall', wallId: wall.id };
      }
      return true;
    },
    /* P1 / M24：自动模数 —— 把宿主柜宽/高/深放大到能装下该功能位的标准模数（一步撤销）。
     * 返回 { ok, changed, cabId, notes }；没有可改的项时不进撤销栈。 */
    autoFitFixture(wallId, id) {
      const wall = this._wallSeg(wallId);
      const list = wall && Array.isArray(wall.fixtures) ? wall.fixtures : null;
      if (!list) return null;
      const fx = list.find((f) => f.id === id);
      if (!fx) return null;
      const idx = list.indexOf(fx);
      this.commit();
      const res = fitFixtureToHost(wall, fx, this.room.cabinets);
      if (!res.changed) {
        this._undo.pop();
        return res;
      }
      const fixed = clampFixture(wall, fx);
      fixed.id = fx.id;
      list[idx] = fixed;
      if (res.cabId) {
        const cb = this.cabinetById(res.cabId);
        if (cb) ensureSpecs(cb);
      }
      return res;
    },
    setCounter(wallId, patch = {}) {
      const wall = this._wallSeg(wallId);
      if (!wall) return null;
      this.commit();
      wall.counter = normalizeCounter({ ...normalizeCounter(wall.counter), ...patch });
      return wall.counter;
    },
    addCutout(wallId, opts = {}) {
      const wall = this._wallSeg(wallId);
      if (!wall) return null;
      if (!Array.isArray(wall.cutouts)) wall.cutouts = [];
      this.commit();
      const circle = opts.shape === 'circle';
      const raw = {
        id: opts.id || nextCutoutId(wall), label: opts.label || (circle ? '自留圆孔' : '自留孔'),
        shape: circle ? 'circle' : 'rect',
        x: opts.x != null ? opts.x : 200, y: opts.y != null ? opts.y : 100,
        w: opts.w || (circle ? 400 : 650), h: opts.h || (circle ? 400 : 350),
        r: opts.r == null ? (circle ? 200 : 10) : opts.r,
      };
      const c = normalizeCutouts([raw], wall)[0];
      wall.cutouts.push(c);
      return c;
    },
    /* P1：编辑手工开孔（形状 / 尺寸 / 位置 / 圆角半径） */
    updateCutout(wallId, id, patch = {}) {
      const wall = this._wallSeg(wallId);
      if (!wall || !Array.isArray(wall.cutouts)) return null;
      const i = wall.cutouts.findIndex((c) => c.id === id);
      if (i < 0) return null;
      this.commit();
      const merged = { ...wall.cutouts[i], ...patch };
      if (merged.shape === 'circle') { merged.h = merged.w; merged.r = Math.round(Number(merged.w) / 2); }
      wall.cutouts[i] = normalizeCutouts([merged], wall)[0] || wall.cutouts[i];
      return wall.cutouts[i];
    },
    removeCutout(wallId, id) {
      const wall = this._wallSeg(wallId);
      if (!wall || !Array.isArray(wall.cutouts)) return false;
      const i = wall.cutouts.findIndex((c) => c.id === id);
      if (i < 0) return false;
      this.commit();
      wall.cutouts.splice(i, 1);
      return true;
    },
    /* =============================================================
     * P1 / M25：水电点位图例库（wall.points[]）
     * 与 wall.fixtures 同构：增删改各一步撤销；拖动改 x 走 {noCommit:true}。
     * ============================================================= */
    findPoint(wallId, id) {
      const wall = this._wallSeg(wallId);
      if (!wall || !id) return null;
      return (wall.points || []).find((p) => p.id === id) || null;
    },
    curPoint() {
      const sel = this.selection;
      if (!sel || sel.type !== 'point') return null;
      return this.findPoint(sel.wallId, sel.id);
    },
    pointsOf(wallId) {
      const wall = this._wallSeg(wallId);
      return wall ? normPoints(wall.points, wall) : [];
    },
    addPoint(type = 'socket10', opts = {}) {
      const wall = this._wallSeg(opts.wallId);
      if (!wall) return null;
      if (!Array.isArray(wall.points)) wall.points = [];
      if (wall.points.length >= 40) { ElMessage.warning('单面墙最多 40 个点位'); return null; }
      const anchor = { ...opts };
      /* 未给锚点时跟随当前选中功能位 / 柜体中心落位 */
      const sel = this.selection;
      if (anchor.x == null && sel) {
        if (sel.type === 'fixture') {
          const fx = this.findFixture(sel.wallId || wall.id, sel.id);
          if (fx) anchor.x = Math.round(fx.x + fx.w / 2);
        } else if (sel.type === 'cabinet' || sel.type === 'board') {
          const cb = this.cabinetById(sel.id);
          if (cb) anchor.x = Math.round(cb.x + cb.w / 2);
        }
      }
      if (!opts.noCommit) this.commit();
      const pt = makePoint(wall, type, anchor);
      wall.points.push(pt);
      if (!opts.keepSelection) this.selection = { type: 'point', wallId: wall.id, id: pt.id };
      return pt;
    },
    updatePoint(wallId, id, patch = {}, opts = {}) {
      const wall = this._wallSeg(wallId);
      const list = wall && Array.isArray(wall.points) ? wall.points : null;
      if (!list) return null;
      const i = list.findIndex((p) => p.id === id);
      if (i < 0) return null;
      if (!opts.noCommit) this.commit();
      const merged = { ...list[i] };
      ['type', 'x', 'h', 'side'].forEach((k) => {
        if (Object.prototype.hasOwnProperty.call(patch, k)) merged[k] = patch[k];
      });
      list[i] = { ...clampPoint(wall, merged), id: list[i].id };
      return list[i];
    },
    removePoint(wallId, id) {
      const wall = this._wallSeg(wallId);
      if (!wall || !Array.isArray(wall.points)) return false;
      const i = wall.points.findIndex((p) => p.id === id);
      if (i < 0) return false;
      this.commit();
      wall.points.splice(i, 1);
      if (this.selection && this.selection.type === 'point' && this.selection.id === id) {
        this.selection = { type: 'wall', wallId: wall.id };
      }
      return true;
    },
    /* P1：台面高低台快捷 —— 贴地地柜顶面抬高 / 降低 delta（底边仍贴地，单元格贴底跟着伸缩）
     * 台面由 counterRuns 实时派生，顶高不同自动分段 → 天然形成高低台。 */
    bumpCabinetTop(cbId, delta) {
      const cb = this.cabinetById(cbId);
      if (!cb) return false;
      const d = Math.round(Number(delta) || 0);
      if (!d) return false;
      const wall = this._wallSeg(cb.wallId);
      const H = Math.max(1000, Math.round(Number(wall && wall.height) || 2800));
      if (Math.abs(Number(cb.y) + Number(cb.h) - H) > 5) return false;
      const nh = Number(cb.h) + d;
      if (nh < MIN_CELL || Number(cb.y) - d < 0) return false;
      this.commit();
      const b = bodyOf(cb);
      const oh0 = b.oh;
      (cb.cells || []).forEach((c) => {
        if (Math.abs(Number(c.y) + Number(c.h) - oh0) < 0.5) c.h = Math.max(MIN_CELL, Number(c.h) + d);
      });
      (cb.panels || []).forEach((p) => {
        if (Math.abs(Number(p.y) + Number(p.h) - oh0) < 0.5) p.h = Math.max(60, Number(p.h) + d);
      });
      cb.h = nh;
      cb.y = Number(cb.y) - d;
      return true;
    },
    /* 柜体外轮廓（M2 渲染/拾取用；M1 只保证数据可存可取） */
    setCabinetOutline(cbId, outline) {
      const cb = this.cabinetById(cbId);
      if (!cb) return null;
      this.commit();
      cb.outline = Array.isArray(outline) && outline.length ? JSON.parse(JSON.stringify(outline)) : null;
      return cb;
    },
    /* 柜体朝向：绕自身轮廓中心旋转（v3.6 起成为正式功能，斜接柜/岛柜/隔断柜都靠它）。
     * 0 = 背板贴墙（默认）；90/270 = 一侧贴墙、向房间深处伸出；180 = 原地掉头。
     * 锚点口径见 core/cabinet.js 的 cabinetPlanFrame：cb.x 永远是 footprint 沿墙左边缘。 */
    setCabinetRotation(cbId, deg, opts = {}) {
      const cb = this.cabinetById(cbId);
      if (!cb) return null;
      if (!opts.noCommit) this.commit();
      cb.rotation = ((Math.round(Number(deg) || 0) % 360) + 360) % 360;
      return cb;
    },
    /* 相对旋转（快捷条 ↶↷ / Alt+拖拽用）：delta 为正 = 顺时针 */
    rotateCabinet(cbId, delta = 90, opts = {}) {
      const cb = this.cabinetById(cbId);
      if (!cb) return null;
      return this.setCabinetRotation(cbId, (Number(cb.rotation) || 0) + Number(delta || 0), opts);
    },
    /* M2.1：平面图里拖柜体——可跨墙改归属、沿墙改 x；允许越出墙面（阳角转角柜） */
    moveCabinetInPlan(cbId, target, opts = {}) {
      const room = this.room;
      const cb = (room.cabinets || []).find((c) => c.id === cbId);
      if (!cb || !target) return null;
      if (!opts.noCommit) this.commit();
      const wallIds = (room.walls || []).map((w) => w.id);
      if (target.wallId && target.wallId !== cb.wallId && wallIds.includes(target.wallId)) {
        cb.wallId = target.wallId;
      }
      /* v3.7：拖到墙的另一侧 → 自动换面（一个墙有两个面）
       * 必须先换面再算吸附：吸附候选按「同墙同面」筛邻柜。 */
      if (target.side === 1 || target.side === -1) cb.side = target.side;
      if (Number.isFinite(Number(target.x))) {
        /* x 允许负值与超墙宽（阳角柜跨出墙端）；只做极端范围保护 */
        let nx = Number(target.x);
        /* M9/T4.1：拖动吸附 —— 墙两端（转角）/ 同面邻柜边缘，容差 60mm。
         * 「直柜 + 转角柜贴成连续 L 型」靠的就是墙端吸附。
         * opts.noSnap=true 时不吸附（程序化精确落位用）。 */
        if (!opts.noSnap) {
          const g = snapPlanX(room.walls || [], room.cabinets || [], cb, nx, { tol: opts.snapTol });
          if (g.hit) {
            nx = g.x;
            this.planSnap = { id: cb.id, kind: g.hit, x: g.x, delta: Math.round(g.delta) };
          } else {
            this.planSnap = null;
          }
        }
        cb.x = Math.round(Math.max(-20000, Math.min(40000, nx)));
      }
      this.selection = { type: 'cabinet', id: cb.id };
      return cb;
    },
    /* 手动换面（属性面板「所在面」；柜体/预留块通用） */
    setObjectSide(objType, id, side) {
      const obj = objType === 'block' ? this.blockById(id) : this.cabinetById(id);
      if (!obj) return null;
      const next = Number(side) < 0 ? -1 : 1;
      if (obj.side === next) return obj;
      this.commit();
      obj.side = next;
      return obj;
    },
    /* M2.1：顶视图拖柜体四角 → 该角圆角半径；outline 由 makePlanOutline 派生。
     * corner ∈ tl/tr/br/bl；radius 夹到 (min(w,d)/2 - 10)；opts.noCommit 供拖拽热路径 */
    /* M2.2：平面图拖柜体前侧两角做圆角。贴墙一侧（tl/tr）**不允许圆角**，
     * 保证「柜子贴合墙体的那一面始终贴合」。 */
    setCabinetCornerRadius(cbId, corner, radius, opts = {}) {
      const cb = this.cabinetById(cbId);
      if (!cb) return null;
      const ALLOWED = ['br', 'bl'];
      if (!ALLOWED.includes(corner)) return null;
      if (!opts.noCommit) this.commit();
      const cur = { tl: 0, tr: 0, br: 0, bl: 0, ...(cb.cornerR || {}) };
      cur.tl = 0;
      cur.tr = 0;
      /* v3.7 用户要求：半径可以拉到「短边长度」= 四分之一圆弧。
       * 约束只剩两条：① 不能超过短边；② 同一条边（前脸 = w）两角半径之和 ≤ w。
       * 冲突时**以刚拖的这个角为准**，另一个角自动让位 —— 否则先拉满的那个角
       * 会把后拉的角永远卡在 0，手感像「拖不动」。 */
      const W = Math.max(1, Number(cb.w) || 0);
      const D = Math.max(1, Number(cb.d) || 0);
      const want = Math.max(0, Math.min(Math.min(W, D), Math.round(Number(radius) || 0)));
      const other = corner === 'br' ? 'bl' : 'br';
      cur[corner] = want;
      const otherMax = Math.max(0, W - want);
      if ((cur[other] || 0) > otherMax) cur[other] = otherMax;
      cb.cornerR = cur;
      cb.outline = makePlanOutline(cb.w, cb.d, cur);
      return cb;
    },

    /* ---------- 图层：更名 / 删除 ----------
     * 统一入口：图层树不需要知道每种对象的字段差异。
     * 有 name 字段的就写 name；派生的板件/层板/单元格写 specs.labels[key]。
     */
    renameLayer(target, name) {
      if (!target) return;
      const nm = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 24);
      if (!nm) return;
      if (target.kind === 'canvas') { this.renameCanvas(target.index, nm); return; }
      /* M2.1：墙体重命名（墙段名独立于画布名） */
      if (target.kind === 'wall') { this.setWallProp(target.id, 'name', nm); return; }
      if (target.kind === 'block') {
        const b = this.blockById(target.id);
        if (!b) return;
        this.commit(); b.name = nm; return;
      }
      if (target.kind === 'cabinet') {
        const c = this.cabinetById(target.id);
        if (!c) return;
        this.commit(); c.name = nm; return;
      }
      const cb = this.cabinetById(target.cbId);
      if (!cb) return;
      this.commit();
      if (target.kind === 'decor') {
        const d = (cb.decos || []).find((k) => k.did === target.did);
        if (d) d.name = nm;
        return;
      }
      if (target.kind === 'panel') {
        ensurePanels(cb);
        const p = cb.panels.find((k) => k.pid === target.pid);
        if (p) p.name = nm;
        return;
      }
      ensureSpecs(cb);
      const key = target.kind === 'part' ? `part:${target.part}`
        : target.kind === 'divider' ? `div:${target.dir}:${Math.round(target.pos)}`
          : target.kind === 'rail' ? `rail:${target.id}`
            : `cell:${target.index}`;
      cb.specs.labels[key] = nm;
    },
    /* 删除：板件是派生的，删 = 拆（隐藏）；其余走既有删除逻辑 */
    deleteLayer(target) {
      if (!target || target.kind === 'canvas') return;
      if (target.kind === 'block') {
        this.commit();
        this.room.blocks = this.room.blocks.filter((b) => b.id !== target.id);
        this.selection = { type: 'wall' };
        return;
      }
      if (target.kind === 'cabinet') {
        this.commit();
        this.room.cabinets = this.room.cabinets.filter((c) => c.id !== target.id);
        this.selection = { type: 'wall' };
        return;
      }
      const cb = this.cabinetById(target.cbId);
      if (!cb) return;
      if (target.kind === 'part') { this.toggleHidden('part', cb.id, { part: target.part }); return; }
      if (target.kind === 'rail') { this.removeRail(cb, target.id); return; }
      if (target.kind === 'decor') { this.removeDecor(cb, target.did); return; }
      if (target.kind === 'panel') { this.splitPanel(cb, target.pid); return; }
      if (target.kind === 'divider') {
        this.selection = { type: 'divider', id: cb.id, dir: target.dir, pos: Math.round(target.pos) };
        this.deleteSelection();
        return;
      }
      if (target.kind === 'cell') {
        this.selection = { type: 'board', id: cb.id, boardIndex: target.index };
        this.deleteSelection();
      }
    },
    /* 清空：保留墙尺寸，移除「活动墙」上的全部对象（单墙时等价于清空画布） */
    clearCanvas() {
      this.commit();
      const room = this.room;
      const wid = this._activeWallId();
      /* 缺 wallId 的对象按活动墙处理（老数据 / QA 直写对象兼容） */
      const onActive = (o) => !o.wallId || o.wallId === wid;
      room.blocks = room.blocks.filter((b) => !onActive(b));
      room.cabinets = room.cabinets.filter((c) => !onActive(c));
      /* M19：柜子清掉后，功能位与手工开孔也要一起清（否则台面派生读到空柜却残留符号） */
      const seg = this._wallSeg(wid);
      if (seg) { seg.fixtures = []; seg.cutouts = []; }
      this.selection = { type: 'wall' };
      this.drag = null;
    },
    /* 重置：清空活动墙 + 该墙尺寸恢复默认（walls 结构保留） */
    resetCanvas() {
      this.commit();
      const room = this.room;
      const wid = this._activeWallId();
      const onActive = (o) => !o.wallId || o.wallId === wid;
      room.blocks = room.blocks.filter((b) => !onActive(b));
      room.cabinets = room.cabinets.filter((c) => !onActive(c));
      const seg = room.walls[room.activeWallIdx || 0];
      /* M18：重置活动墙 = 墙尺寸回默认 + 清掉这面墙的门窗洞口（墙厚保留用户设置）
       * M19：功能位 / 手工开孔 / 台面开关一并复位，避免清空后残留"看不见的占位" */
      if (seg) {
        seg.length = ROOM_W; seg.height = ROOM_H; seg.openings = [];
        seg.fixtures = []; seg.cutouts = [];
        seg.counter = normalizeCounter({ on: false });
      }
      room.w = ROOM_W;
      room.h = ROOM_H;
      this.selection = { type: 'wall' };
      this.drag = null;
    },

    /* ---------- 放置占位块 ---------- */
    addBlock() {
      const wall = this.wall;
      const DEF_W = 800, DEF_H = Math.min(2400, wall.h), MARGIN = 20;
      let w = DEF_W, h = DEF_H;
      // 优先落地放置（定制柜绝大多数落在地面上）
      let pos = findFreePosFor(wall, w, h, { preferBottom: true });
      if (!pos) {
        const free = computeFreeRect(wall);
        if (!free) { ElMessage.warning('墙面剩余空间不足，无法再放置柜体块'); return null; }
        w = Math.max(100, free.w - MARGIN * 2);
        h = Math.max(100, free.h - MARGIN * 2);
        pos = { x: free.x + MARGIN, y: free.y + MARGIN };
        if (pos.x + w > wall.w) w = wall.w - pos.x;
        if (pos.y + h > wall.h) h = wall.h - pos.y;
      }
      this.commit();
      const block = {
        id: 'b' + (++this.blockSeq),
        x: Math.round(pos.x), y: Math.round(pos.y), w: Math.round(w), h: Math.round(h),
        d: 600, hidden: false,
        wallId: this._activeWallId(),
        side: 1,
        rotation: 0,
      };
      this.room.blocks.push(block);
      this.selection = { type: 'block', id: block.id };
      return block;
    },

    /* ---------- 生成柜子（块 → 柜体） ---------- */
    generateCabinet(blockId, specs) {
      const room = this.room;
      const idx = room.blocks.findIndex((b) => b.id === blockId);
      if (idx < 0) return null;
      const b = room.blocks[idx];
      this.commit();
      const sp = { ...specs };
      if (sp.bottom == null) sp.bottom = this.defaults.bottom;
      if (sp.top == null) sp.top = this.defaults.top;
      const cb = {
        id: 'cb' + (++this.cabinetSeq),
        name: '柜子 ' + (this.cabinetSeq),
        x: b.x, y: b.y, w: b.w, h: b.h, d: sp.depth || b.d || 600,
        specs: sp,
        hidden: false,
        cells: [],
        wallId: b.wallId || this._activeWallId(),
        outline: null,
        rotation: 0,
        side: Number(b.side) < 0 ? -1 : 1,
      };
      ensureSpecs(cb);
      const body = bodyOf(cb);
      cb.cells = [ensureCell({ x: 0, y: 0, w: cb.w, h: body.oh, type: 'open', mat: 'cream', handle: 'none' })];
      room.blocks.splice(idx, 1);
      room.cabinets.push(cb);
      this.selection = { type: 'cabinet', id: cb.id };
      return cb;
    },

    /* ---------- 直接生成预置柜子 ---------- */
    createCabinetFromPreset(presetIdx) {
      const p = PRESETS[presetIdx];
      const wall = this.wall;
      const pos = findFreePosFor(wall, p.w, p.h, { preferBottom: true });
      if (!pos) { ElMessage.warning(`墙面空间不足，无法放置「${p.name}」`); return null; }
      this.commit();
      const cb = {
        id: 'cb' + (++this.cabinetSeq),
        name: p.name,
        x: pos.x, y: pos.y, w: p.w, h: p.h, d: p.d,
        specs: {
          thick: 18, back: '9mm 背板', inset: 20, depth: p.d,
          bottom: p.bottom != null ? p.bottom : this.defaults.bottom,
          top: p.top != null ? p.top : this.defaults.top,
        },
        hidden: false,
        cells: p.cells.map((c) => ensureCell({ ...c })),
        wallId: this._activeWallId(),
        /* 预置若自带轮廓（L 型转角柜，M3 接入）就用，否则矩形 */
        outline: Array.isArray(p.outline) && p.outline.length ? JSON.parse(JSON.stringify(p.outline)) : null,
        rotation: 0,
        side: 1,
      };
      ensureSpecs(cb);
      ensureDecor(cb);
      // 预设单元格是按柜体总高设计的，按柜身高度等比压回
      const body = bodyOf(cb);
      const k = body.oh / p.h;
      cb.cells.forEach((c) => {
        c.y = Math.round(c.y * k);
        c.h = Math.round(c.h * k);
        if (c.leaves == null || (c.type === 'door' && c.w > 700 && c.leaves === 1)) {
          c.leaves = c.type === 'door' && c.w > 700 ? 2 : 1;
        }
      });
      this.room.cabinets.push(cb);
      this.selection = { type: 'cabinet', id: cb.id };
      return cb;
    },

    /* =============================================================
     * M13 / R2 搭建效率：柜内布局模板 / 场景模板 / 镜像
     * ============================================================= */

    /* 柜内布局一键套用：按当前柜身净尺寸重排单元格（可撤销）
     * 返回新格数；尺寸放不下返回 0（不改数据） */
    applyLayout(cabinetId, layoutId) {
      const cb = this.cabinetById(cabinetId);
      const L = layoutById(layoutId);
      if (!cb || !L) return 0;
      const b = bodyOf(cb);
      const mat = (cb.cells && cb.cells[0] && cb.cells[0].mat)
        || (cb.specs && cb.specs.bodyMat) || 'cream';
      const cells = buildLayoutCells(b.ow, b.oh, layoutId, { mat });
      if (!cells) {
        ElMessage.warning(`柜身 ${Math.round(b.ow)}×${Math.round(b.oh)} 放不下「${L.name}」布局（每格至少 ${MIN_CELL}mm）`);
        return 0;
      }
      this.commit();
      cb.cells = cells.map(ensureCell);
      /* 分格重排后，跨格门板 / 层板类型 / 格子·分格线标签全部失效 */
      cb.panels = [];
      if (cb.specs) {
        cb.specs.shelfTypes = {};
        if (cb.specs.labels) {
          Object.keys(cb.specs.labels).forEach((k) => {
            if (k.startsWith('cell:') || k.startsWith('div:') || k.startsWith('panel:')) delete cb.specs.labels[k];
          });
        }
      }
      this.selection = { type: 'cabinet', id: cb.id };
      ElMessage.success(`已套用「${L.name}」布局（${cb.cells.length} 格）`);
      return cb.cells.length;
    },

    /* 场景模板：按活动墙宽高整墙排布一组柜体（一次 commit = 一步撤销）
     * 场景按整墙设计 → 用包围盒找空位；墙面放不下（已有柜体 / 墙太小）不改数据 */
    applyScene(sceneId, opts = null) {
      const sc = sceneById(sceneId);
      if (!sc) return [];
      const wall = this.wall;
      const W = Number(wall && wall.w) || 0;
      const H = Number(wall && wall.h) || 0;
      const plan = buildScenePlan(sceneId, W, H, opts);
      const bays = plan && plan.bays;
      if (!bays || !bays.length) {
        ElMessage.warning(`当前墙面（${Math.round(W)}×${Math.round(H)}）放不下「${sc.name}」`);
        return [];
      }
      const minX = Math.min(...bays.map((b) => b.x));
      const minY = Math.min(...bays.map((b) => b.y));
      const bw = Math.max(...bays.map((b) => b.x + b.w)) - minX;
      const bh = Math.max(...bays.map((b) => b.y + b.h)) - minY;
      /* M19：带台面的场景柜体组不贴墙顶（吊柜挂在台面上方），必须贴地找空位，
       * 否则 findFreePosFor 默认从 y=0 起会把整组上移，地柜悬空。旧场景 bh=墙高，结果不变。 */
      const base = findFreePosFor(wall, bw, bh, { preferBottom: true });
      if (!base) {
        ElMessage.warning('当前墙面空间不足：先清空墙面，或新建画布再套用场景');
        return [];
      }
      const dx = base.x - minX;
      const dy = base.y - minY;
      const wid = this._activeWallId();
      const mat = sc.mat || 'cream';
      this.commit();
      const made = [];
      bays.forEach((bay) => {
        const specs = {
          thick: 18, back: '9mm 背板', inset: 20, depth: bay.d,
          bottom: bay.bottom != null ? bay.bottom : this.defaults.bottom,
          top: bay.top != null ? bay.top : this.defaults.top,
        };
        const cb = {
          id: 'cb' + (++this.cabinetSeq),
          name: bay.name,
          x: Math.round(bay.x + dx), y: Math.round(bay.y + dy),
          w: bay.w, h: bay.h, d: bay.d,
          specs,
          hidden: false,
          cells: [],
          wallId: wid,
          outline: null,
          rotation: 0,
          side: 1,
        };
        ensureSpecs(cb);
        const b = bodyOf(cb);
        const cells = buildLayoutCells(b.ow, b.oh, bay.layout, { mat: bay.mat || mat, hinge: bay.hinge });
        cb.cells = (cells || []).map(ensureCell);
        ensureDecor(cb);
        this.room.cabinets.push(cb);
        made.push(cb);
      });
      /* M19：场景附带的台面参数与功能位一起落库（同一 commit、一步撤销） */
      const seg = this._wallSeg(wid);
      if (seg && plan) {
        if (!Array.isArray(seg.fixtures)) seg.fixtures = [];
        if (plan.counter) seg.counter = normalizeCounter({ ...normalizeCounter(seg.counter), ...plan.counter });
        (plan.fixtures || []).forEach((raw) => {
          const id = nextFixtureId(seg);
          seg.fixtures.push(clampFixture(seg, { ...raw, id, x: (raw.x || 0) + dx, y: (raw.y || 0) + dy }));
        });
      }
      this.selection = made.length === 1
        ? { type: 'cabinet', id: made[0].id }
        : { type: 'multi', id: made[0].id, ids: made.map((c) => c.id) };
      ElMessage.success(`已生成「${sc.name}」：${made.length} 组柜体`);
      return made;
    },

    /* 左右镜像：单元格 / 跨格门板 / 竖向拉条 / 平面圆角与轮廓 / 陈设位置与朝向 一起翻
     * 门开向左右互换；镜像两次回到原位（自反） */
    mirrorCabinet(cabinetId) {
      const cb = this.cabinetById(cabinetId);
      if (!cb) return false;
      const b = bodyOf(cb);
      const ow = b.ow;
      const W0 = Number(cb.w) || 0;
      const flipHinge = (o) => {
        if (o.hinge === 'left') o.hinge = 'right';
        else if (o.hinge === 'right') o.hinge = 'left';
      };
      this.commit();
      cb.cells = mirrorCellsX(cb.cells || [], ow);
      (cb.panels || []).forEach((p) => {
        p.x = Math.round(ow - (Number(p.x) || 0) - (Number(p.w) || 0));
        flipHinge(p);
      });
      /* 竖拉条（左沿距柜身左沿）跟着翻；横拉条沿高度，不动 */
      const rails = (cb.specs && cb.specs.rails) || [];
      rails.forEach((r) => {
        if (r && r.dir === 'v') {
          const w = Math.max(30, Math.min(200, Math.round(Number(r.width) || 60)));
          r.pos = Math.max(0, Math.round(ow - (Number(r.pos) || 0) - w));
        }
      });
      /* 平面圆角：只允许前脸两角（br / bl），左右互换 */
      if (cb.cornerR) {
        const cr = cb.cornerR;
        cb.cornerR = { tl: 0, tr: 0, br: cr.bl || 0, bl: cr.br || 0 };
      }
      /* 平面轮廓：x → w − x 并反转点序（保持绕向），圆角半径跟着点走 */
      if (Array.isArray(cb.outline) && cb.outline.length >= 3) {
        cb.outline = cb.outline.map((p) => ({ ...p, x: W0 - (Number(p.x) || 0) })).reverse();
      } else if (cb.cornerR && (Number(cb.cornerR.br) > 0 || Number(cb.cornerR.bl) > 0)) {
        cb.outline = makePlanOutline(cb.w, cb.d, cb.cornerR);
      }
      /* 陈设：位置跟着翻（x 以柜体外框为基准），朝向绕竖轴镜像 */
      (cb.decos || []).forEach((d) => {
        d.x = Math.round(W0 - (Number(d.x) || 0) - (Number(d.w) || 0));
        d.rotY = ((360 - (Number(d.rotY) || 0)) % 360 + 360) % 360;
      });
      /* 竖分格线标签位置镜像 */
      const labels = cb.specs && cb.specs.labels;
      if (labels) {
        const next = {};
        Object.keys(labels).forEach((k) => {
          const m = /^div:v:(-?\d+(?:\.\d+)?)$/.exec(k);
          if (m) next['div:v:' + Math.round(ow - Number(m[1]))] = labels[k];
          else next[k] = labels[k];
        });
        cb.specs.labels = next;
      }
      return true;
    },

    /* ---------- 分层 ---------- */
    openSplit(axis) {
      const scope = this.splitScope;
      if (!scope) {
        ElMessage.warning('请先在画布中选中柜体或某个面板');
        return;
      }
      this.split = { visible: true, axis, scope: scope.scope, cellIndex: scope.cellIndex, count: this.split.count || 2 };
    },
    closeSplit() { this.split.visible = false; },
    applySplit(count) {
      const scope = this.splitScope;
      if (!scope) { this.split.visible = false; return 0; }
      const cb = this.cabinetById(scope.id);
      if (!cb) { this.split.visible = false; return 0; }
      const n = Math.max(2, Math.min(30, Math.round(Number(count) || 2)));
      const cell = scope.scope === 'cell' ? cb.cells[scope.cellIndex] : null;
      if (scope.scope === 'cell' && !cell) { this.split.visible = false; return 0; }
      const body = bodyOf(cb);
      const len = this.split.axis === 'h'
        ? (cell ? cell.h : body.oh)
        : (cell ? cell.w : body.ow);
      if (len / n < MIN_CELL) {
        ElMessage.warning(`尺寸不足：当前 ${Math.round(len)}mm 无法均分为 ${n} 份（每份需 ≥ ${MIN_CELL}mm）`);
        return 0;
      }
      this.commit();
      const done = splitCells(cb, this.split.axis, n, cell);
      if (!done) { ElMessage.warning('分层失败，请检查尺寸'); return 0; }
      this.split.visible = false;
      this.split.count = n;
      this.selection = { type: 'cabinet', id: cb.id };
      ElMessage.success(`${this.split.axis === 'h' ? '横向' : '纵向'}分为 ${n} 份`);
      return done;
    },
    splitH() { this.openSplit('h'); },
    splitV() { this.openSplit('v'); },

    /* ---------- 拖拽层板 ---------- */
    dragDivider(cabinetId, dir, pos, delta) {
      const cb = this.cabinetById(cabinetId);
      if (!cb) return pos;
      const np = moveDivider(cb, dir, pos, delta);
      if (this.selection && this.selection.type === 'divider' && this.selection.id === cabinetId) {
        this.selection.pos = np;
      }
      return np;
    },
    /* M20：3D 拖层板过程中的实时读数（只改选区显示值，不动柜体数据；松手才 commit） */
    previewDividerPos(cabinetId, pos) {
      if (this.selection && this.selection.type === 'divider' && this.selection.id === cabinetId) {
        this.selection.pos = pos;
      }
    },
    /* M20：开放格宽高直改 —— 贴柜体外轮廓的格联动改柜体尺寸，内部格改分隔线。
     * 口径与「柜体尺寸」输入一致：宽向右长、高向下长（左上角锚定），越界/重叠自动回退。 */
    resizeCell(index, key, value) {
      const cb = this.curCabinet;
      if (!cb) return 0;
      const cell = cb.cells[index];
      if (!cell) return 0;
      const v = Math.round(Number(value) || 0);
      const cur = key === 'w' ? cell.w : cell.h;
      if (!Number.isFinite(v) || v === cur) return 0;
      if (v < MIN_CELL) {
        ElMessage.warning(`尺寸不足：最小 ${MIN_CELL} mm`);
        return 0;
      }
      const body = bodyOf(cb);
      const isW = key === 'w';
      const outer = isW ? body.ow : body.oh;
      const atOuter = Math.abs((isW ? cell.x + cell.w : cell.y + cell.h) - outer) < 0.5;
      const edge = isW ? 'e' : 's';
      const delta = v - cur;
      this.commit();
      const applied = this.dragCellEdge(cb.id, index, edge, delta);
      if (!applied) {
        this._undo.pop();
        ElMessage.warning(atOuter ? '尺寸已到墙边或会与相邻柜体重叠' : '尺寸受相邻单元格限制');
        return 0;
      }
      return applied;
    },
    /* ---------- 拖拽单元格边 ---------- */
    dragCellEdge(cabinetId, cellIndex, edge, delta) {
      const cb = this.cabinetById(cabinetId);
      if (!cb) return 0;
      const cell = cb.cells[cellIndex];
      if (!cell) return 0;
      const applied = moveCellEdge(cb, cell, edge, delta);
      if (applied == null) return this.dragCabinetEdge(cb, edge, delta);
      return applied;
    },
    dragCabinetEdge(cb, edge, delta) {
      const before = { x: cb.x, y: cb.y, w: cb.w, h: cb.h, cells: JSON.stringify(cb.cells) };
      const others = [...this.wall.blocks, ...this.wall.cabinets].filter((o) => o.id !== cb.id);
      let applied = 0;
      for (let i = 0; i < 3; i++) {
        applied = resizeCabinetEdge(cb, edge, delta - applied);
        if (!applied) break;
        if (cb.x < 0 || cb.y < 0 || cb.x + cb.w > this.wall.w || cb.y + cb.h > this.wall.h) {
          Object.assign(cb, before, { cells: JSON.parse(before.cells) });
          applied = 0;
          break;
        }
        if (others.some((o) => overlaps(cb.x, cb.y, cb.w, cb.h, o.x, o.y, o.w, o.h))) {
          Object.assign(cb, before, { cells: JSON.parse(before.cells) });
          applied = 0;
          break;
        }
        break;
      }
      return applied;
    },

    /* ---------- 柜体留空 ---------- */
    setCabinetGap(cb, key, val) {
      if (!cb) return;
      ensureSpecs(cb);
      const v = Math.max(0, Math.round(Number(val) || 0));
      const max = cb.h - MIN_CELL - (key === 'top' ? cb.specs.bottom : cb.specs.top);
      const nv = Math.min(v, Math.max(0, max));
      if (nv === cb.specs[key]) return;
      this.commit();
      applyBodyGaps(cb, { [key]: nv });
      /* 脚线高度不能超过底板离地高度 */
      if (key === 'bottom' && cb.specs.plinthH > nv) cb.specs.plinthH = nv;
    },
    /* 脚线高度：0 = 纯悬空（不装底部结构） */
    setPlinth(cb, key, val) {
      if (!cb) return;
      ensureSpecs(cb);
      const body = bodyOf(cb);
      const raw = Math.max(0, Math.round(Number(val) || 0));
      const nv = key === 'plinthBack'
        ? Math.min(raw, Math.max(0, (cb.d || 600) - 150))
        : Math.min(raw, body.bottom);
      if (cb.specs[key] === nv) return;
      this.commit();
      cb.specs[key] = nv;
    },
    /* 顶到天花：柜体轮廓向上延伸，柜身不变，差量计入顶部留空 */
    extendTo(cb, edge) {
      if (!cb) return;
      ensureSpecs(cb);
      const wall = this.wall;
      if (edge === 'top') {
        const gap = cb.y;
        if (gap <= 0) { ElMessage.info('柜体已顶到天花'); return; }
        this.commit();
        cb.y = 0;
        cb.h += gap;
        cb.specs.top += gap;
      } else {
        const gap = wall.h - (cb.y + cb.h);
        if (gap <= 0) { ElMessage.info('柜体已落到地面'); return; }
        this.commit();
        cb.h += gap;
        cb.specs.bottom += gap;
      }
    },
    /* 顶底留空清零（柜身填满柜体轮廓） */
    clearGaps(cb) {
      if (!cb) return;
      ensureSpecs(cb);
      if (!cb.specs.top && !cb.specs.bottom) return;
      this.commit();
      applyBodyGaps(cb, { top: 0, bottom: 0 });
    },

    /* ---------- 收口件 / 封边 / 柜身板材（v1.3） ---------- */
    setPartSpec(cb, key, val) {
      if (!cb) return;
      ensureSpecs(cb);
      const sp = cb.specs;
      /* 字符串类规格必须走白名单：否则会被下面的 Number(val)||0 变成 0，
       * 'groove' 存成 0 → 背板安装单选永远选不中（v1.9 的真 Bug）。 */
      if (['topFill', 'bodyMat', 'backMat', 'back', 'topStyle', 'backMode'].includes(key)) {
        if (sp[key] === val) return;
        this.commit();
        sp[key] = val;
        return;
      }
      const v = Math.max(0, Math.round(Number(val) || 0));
      if (sp[key] === v) return;
      this.commit();
      sp[key] = v;
    },
    /* ---------- 层板类型：固定 / 活动（v1.6） ---------- */
    setShelfType(cb, pos, type) {
      if (!cb) return;
      ensureSpecs(cb);
      const key = String(Math.round(pos));
      const v = type === 'fixed' ? 'fixed' : 'adjustable';
      if (cb.specs.shelfTypes[key] === v) return;
      this.commit();
      /* 与默认值相同时不必留覆盖项，数据更干净 */
      if (v === (cb.specs.shelfType || 'adjustable')) delete cb.specs.shelfTypes[key];
      else cb.specs.shelfTypes[key] = v;
    },
    setAllShelfType(cb, type) {
      if (!cb) return;
      ensureSpecs(cb);
      const v = type === 'fixed' ? 'fixed' : 'adjustable';
      this.commit();
      cb.specs.shelfType = v;
      cb.specs.shelfTypes = {};
    },

    /* ---------- 拉条（结构加强件，v1.6） ---------- */
    addRail(cb, dir) {
      if (!cb) return null;
      ensureSpecs(cb);
      const body = bodyOf(cb);
      const t = Math.max(9, Math.round(Number(cb.specs.thick) || 18));
      const d = dir === 'v' ? 'v' : 'h';
      const width = 60;
      const inner = Math.max(width + 20, (d === 'h' ? body.oh : body.ow) - 2 * t);
      this.commit();
      const rail = {
        id: 'r' + Date.now().toString(36) + (cb.specs.rails.length + 1),
        dir: d,
        width,
        pos: Math.max(0, Math.round(t + (inner - width) / 2)),
      };
      cb.specs.rails.push(rail);
      return rail;
    },
    removeRail(cb, id) {
      if (!cb) return;
      ensureSpecs(cb);
      const i = cb.specs.rails.findIndex((r) => r.id === id);
      if (i < 0) return;
      this.commit();
      cb.specs.rails.splice(i, 1);
    },
    setRail(cb, id, key, val) {
      if (!cb) return;
      ensureSpecs(cb);
      const r = cb.specs.rails.find((x) => x.id === id);
      if (!r) return;
      const body = bodyOf(cb);
      const limit = r.dir === 'v' ? body.ow : body.oh;
      if (key === 'width') {
        const w = Math.min(200, Math.max(30, Math.round(Number(val) || 60)));
        if (r.width === w) return;
        this.commit();
        r.width = w;
        r.pos = Math.min(r.pos || 0, Math.max(0, limit - w));
        return;
      }
      if (key === 'pos') {
        const p = Math.min(Math.max(0, limit - (r.width || 60)), Math.max(0, Math.round(Number(val) || 0)));
        if (r.pos === p) return;
        this.commit();
        r.pos = p;
      }
    },

    /* ---------- 门板开合（3D 动画，v1.6） ---------- */
    toggleWall3d() { this.showWall3d = !this.showWall3d; },
    toggleDoorsVisible() { this.showDoors = !this.showDoors; },
    setDoorOpen(v) {
      this.doorOpen = Math.max(0, Math.min(1, Number(v) || 0));
    },
    toggleDoors() {
      this.doorOpen = this.doorOpen > 0.5 ? 0 : 1;
    },

    /* 开料单 / 报价弹窗 */
    openBom() { this.bomVisible = true; },
    closeBom() { this.bomVisible = false; },
    /* R2：切换板材类型（'body' | 'door'），报价与开料单随之重算 */
    setBoardType(which, key) {
      if (!BOARD_TYPES[key]) return;
      if (which === 'body') this.boardBody = key;
      if (which === 'door') this.boardDoor = key;
      this.scheduleAutoSave();
    },
    /* M20：自定义板材单价（val 为空 / 非法 / 等于默认价 → 清除覆盖回到默认） */
    setBoardPrice(key, val) {
      if (!BOARD_TYPES[key]) return;
      const next = { ...(this.boardPrices || {}) };
      if (val == null || val === '') delete next[key];
      else next[key] = val;
      this.boardPrices = normalizeBoardPrices(next);
      this.scheduleAutoSave();
    },
    resetBoardPrice(key) {
      if (!BOARD_TYPES[key]) return;
      if (!this.boardPrices || this.boardPrices[key] == null) return;
      const next = { ...this.boardPrices };
      delete next[key];
      this.boardPrices = next;
      this.scheduleAutoSave();
    },
    /* M27：切换报价计价方式（net 板件净面积 / projection 投影面积） */
    setPricingMode(mode) {
      const next = normalizePricingMode(mode);
      if (this.pricingMode === next) return;
      this.pricingMode = next;
      this.scheduleAutoSave();
    },
    openHelp() { this.helpVisible = true; },
    closeHelp() { this.helpVisible = false; },
    /* M15 / M16：新弹窗开关 */
    openCheck() { this.checkVisible = true; },
    closeCheck() { this.checkVisible = false; },
    openStyle() { this.styleVisible = true; },
    closeStyle() { this.styleVisible = false; },
    openGuide() { this.guideVisible = true; },
    closeGuide() { this.guideVisible = false; },
    openQuote() { this.quoteVisible = true; },
    closeQuote() { this.quoteVisible = false; },

    /* ---------- 墙面尺寸 ----------
     * 除了物理范围（宽 0.5–20 m、高 1–5 m），还要挡住「缩到比柜体还小」：
     * 墙 SVG 的 viewBox 就是墙尺寸，墙变小会把柜体裁到画布外，看着像丢了。 */
    setWallSize(key, v) {
      const room = this.room;
      const wid = this._activeWallId();
      const MIN = key === 'w' ? 500 : 1000;
      const MAX = key === 'w' ? 20000 : 5000;
      let n = Math.round(Number(v) || 0);
      n = Math.max(MIN, Math.min(MAX, n));
      /* 只按「活动墙上的对象」算边界：多墙时其它墙的柜体不应限制这面墙 */
      const onActive = (o) => !o.wallId || o.wallId === wid;
      const objs = [...room.cabinets, ...room.blocks].filter(onActive);
      const content = Math.max(0, ...objs.map((o) => (key === 'w' ? o.x + o.w : o.y + o.h)));
      if (n < content) {
        ElMessage.warning(`墙${key === 'w' ? '宽' : '高'}不能小于已有柜体的最大边界 ${content} mm`);
        n = content;
      }
      room[key] = n;
      /* 同步真相源（墙段） */
      const seg = room.walls[room.activeWallIdx || 0];
      if (seg) {
        if (key === 'w') seg.length = n;
        else seg.height = n;
        clampWallOpenings(seg);
      }
      return n;
    },

    /* ---------- 柜内陈设（装饰品） ---------- */
    /* 落点给定柜身坐标（mm，左上原点）；不给就摆在柜身正中偏下 */
    addDecor(cb, item, pt) {
      if (!cb || !item) return null;
      ensureDecor(cb);
      this.commit();
      const body = bodyOf(cb);
      const d = {
        did: 'dc' + (++uid),
        kind: item.id,
        name: item.name,
        w: item.w, h: item.h, d: item.d,
        x: 0, y: 0,
        rotY: 0,
      };
      if (pt) {
        /* 落点即中心：柜内 / 柜顶 / 柜侧 / 门板正面 / 地面 / 墙面都由几何关系决定，
         * 不再强制塞回柜身（v2.1 起支持放到墙面与地面任意位置） */
        d.x = Math.round(pt.x - d.w / 2);
        d.y = Math.round(pt.y - d.h / 2);
      } else {
        /* 点一下加入：给个真实可站的位置（层板上找空位），全堆在正中会互相压住 */
        const slot = freeDecorSlot(cb, d);
        if (slot) { d.x = slot.x; d.y = slot.y; }
        else {
          d.x = Math.round((cb.w - d.w) / 2);
          d.y = Math.round(body.oh * 0.62 - d.h / 2);
        }
      }
      clampDecor(cb, d, this._wallViewOf(cb.wallId));
      snapDecor(cb, d, this._wallViewOf(cb.wallId));
      cb.decos.push(d);
      this.selection = { type: 'decor', id: cb.id, decorId: d.did };
      return d;
    },
    moveDecor(cb, did, x, y) {
      const d = (cb && cb.decos || []).find((k) => k.did === did);
      if (!d) return;
      /* 记录移动前的挂载方式与绝对 Z：
       * 物品从「柜内」拖到「墙上」时基准 Z 变了，dz 要跟着迁移，
       * 否则会突然跳位或者穿模。 */
      const oldMount = mountOf(cb, d);
      const oldZ = decorZOf(cb, d, oldMount);
      d.x = Math.round(x);
      d.y = Math.round(y);
      clampDecor(cb, d, this._wallViewOf(cb.wallId));
      const newMount = mountOf(cb, d);
      if (newMount !== oldMount) remapDz(cb, d, newMount, oldZ);
      /* 吸附：层板面 / 柜边 / 墙边 / 地面，18mm 内自动贴齐 */
      snapDecor(cb, d, this._wallViewOf(cb.wallId));
      clampDecor(cb, d, this._wallViewOf(cb.wallId));
    },
    /* ---------- 陈设 Z 轴（进深方向） ----------
     * 3D 里沿深度轴拖动、或属性面板直接输入「离墙距离」都走这里。
     * dz 为「相对挂载基准的偏移」；z 为「背面离墙的绝对距离」。 */
    setDecorDepth(cb, did, value, opts = {}) {
      const d = (cb && cb.decos || []).find((k) => k.did === did);
      if (!cb || !d) return null;
      const mount = mountOf(cb, d);
      const info = decorDepthInfo(cb, d, mount);
      /* 传绝对 Z（离墙距离）时换算成 dz */
      const dz = opts.absolute ? (Number(value) || 0) - info.baseZ : (Number(value) || 0);
      d.dz = dz;
      clampDecorZ(cb, d, mount);
      if (opts.snap !== false) snapDecorZ(cb, d, mount);
      clampDecorZ(cb, d, mount);
      return d;
    },
    /* 拖拽中用：按增量移动深度（mm），越界自动夹住（防穿模） */
    nudgeDecorDepth(cb, did, delta, opts = {}) {
      const d = (cb && cb.decos || []).find((k) => k.did === did);
      if (!cb || !d) return null;
      const mount = mountOf(cb, d);
      const cur = dzOf(cb, d, mount);
      d.dz = cur + (Number(delta) || 0);
      clampDecorZ(cb, d, mount);
      if (opts.snap) snapDecorZ(cb, d, mount);
      clampDecorZ(cb, d, mount);
      return d;
    },
    /* 当前陈设的深度信息（属性面板显示用） */
    decorDepthOf(cb, did) {
      const d = (cb && cb.decos || []).find((k) => k.did === did);
      if (!cb || !d) return null;
      return decorDepthInfo(cb, d, mountOf(cb, d));
    },
    /* 柜顶 / 柜内 一键换位（触屏拖不准时的兜底） */
    setDecorZone(cb, did, zone) {
      const d = (cb && cb.decos || []).find((k) => k.did === did);
      if (!d) return;
      const body = bodyOf(cb);
      const t = Math.max(9, Math.round(Number((cb.specs && cb.specs.thick) || 18)));
      this.commit();
      if (zone === 'top') d.y = -body.top - d.h;
      else d.y = body.oh - t - d.h;
      d.x = Math.round((cb.w - d.w) / 2);
      clampDecor(cb, d, this._wallViewOf(cb.wallId));
      snapDecor(cb, d, this._wallViewOf(cb.wallId));
      return d;
    },
    setDecorSize(cb, did, key, v) {
      const d = (cb && cb.decos || []).find((k) => k.did === did);
      if (!d) return;
      this.commit();
      const item = DECOR_BY_ID[d.kind];
      const MIN = 30;
      d[key] = Math.max(MIN, Math.round(Number(v) || MIN));
      /* 等比锁：改宽高按原始比例联动，避免摆件被拉成一坨 */
      if (item && (key === 'w' || key === 'h')) {
        if (key === 'w') d.h = Math.max(MIN, Math.round((d.w * item.h) / item.w));
        else d.w = Math.max(MIN, Math.round((d.h * item.w) / item.h));
      }
      clampDecor(cb, d, this._wallViewOf(cb.wallId));
    },
    /* ---------- 陈设朝向：绕 Y 轴旋转（度） ----------
     * 0 = 模型正面朝 +Z（观众）。渲染层以「几何中心」为枢轴旋转，
     * 所以中心点不变，screenOfDecor 投影 / raycast 拾取 / 2D 包围盒都不用改。 */
    setDecorRotation(cb, did, deg, opts = {}) {
      const d = (cb && cb.decos || []).find((k) => k.did === did);
      if (!d) return null;
      if (!opts.noCommit) this.commit();
      const base = opts.relative ? (Number(d.rotY) || 0) : 0;
      const next = base + (Number(deg) || 0);
      d.rotY = ((Math.round(next) % 360) + 360) % 360;
      return d;
    },
    /* 3D 拖拽里按增量转：不逐帧 commit，避免把 undo 栈塞满 */
    nudgeDecorRotation(cb, did, delta) {
      return this.setDecorRotation(cb, did, delta, { relative: true, noCommit: true });
    },
    resetDecorSize(cb, did) {
      const d = (cb && cb.decos || []).find((k) => k.did === did);
      const item = d && DECOR_BY_ID[d.kind];
      if (!item) return;
      this.commit();
      d.w = item.w; d.h = item.h; d.d = item.d;
      clampDecor(cb, d, this._wallViewOf(cb.wallId));
    },
    removeDecor(cb, did) {
      if (!cb || !Array.isArray(cb.decos)) return;
      this.commit();
      cb.decos = cb.decos.filter((k) => k.did !== did);
      this.selection = { type: 'cabinet', id: cb.id };
    },
    clearDecor(cb) {
      if (!cb) return;
      this.commit();
      cb.decos = [];
      this.selection = { type: 'cabinet', id: cb.id };
    },
    /* 把装饰品复制到另一个柜子的同位置（批量布置同款柜体时省事） */
    copyDecorTo(cb, srcCb) {
      if (!cb || !srcCb || !Array.isArray(srcCb.decos) || !srcCb.decos.length) return;
      this.commit();
      ensureDecor(cb);
      srcCb.decos.forEach((d) => {
        const n = { ...d, did: 'dc' + (++uid) };
        clampDecor(cb, n, this._wallViewOf(cb.wallId));
        cb.decos.push(n);
      });
    },

    /* ---------- 删除 ---------- */
    deleteSelection() {
      const room = this.room;
      const sel = this.selection;
      if (!sel) return;
      /* M2.1：选中墙体 → 级联删除该墙及其下所有柜体/预留块 */
      if (sel.type === 'wall') {
        if (sel.wallId) this.deleteWall(sel.wallId);
        return;
      }
      if (sel.type === 'multi') {
        const ids = this.multiIds;
        if (!ids.length) return;
        this.commit();
        room.blocks = room.blocks.filter((b) => !ids.includes(b.id));
        room.cabinets = room.cabinets.filter((c) => !ids.includes(c.id));
        this.selection = { type: 'wall' };
        return;
      }
      if (sel.type === 'block') {
        this.commit();
        room.blocks = room.blocks.filter((b) => b.id !== sel.id);
        this.selection = { type: 'wall' };
        return;
      }
      if (sel.type === 'cabinet') {
        this.commit();
        room.cabinets = room.cabinets.filter((c) => c.id !== sel.id);
        this.selection = { type: 'wall' };
        return;
      }
      /* M18：门窗洞口 */
      if (sel.type === 'opening') {
        const wid = sel.wallId || this.activeWallId;
        const wall = (room.walls || []).find((w) => w.id === wid) || (room.walls || [])[room.activeWallIdx || 0];
        if (!wall) return;
        this.commit();
        wall.openings = (wall.openings || []).filter((o) => o.id !== sel.id);
        this.selection = { type: 'wall', wallId: wall.id };
        return;
      }
      /* M19：功能位（挂在墙段上，删掉即恢复原门板/层板） */
      if (sel.type === 'fixture') {
        const wid = sel.wallId || this.activeWallId;
        const wall = (room.walls || []).find((w) => w.id === wid) || (room.walls || [])[room.activeWallIdx || 0];
        if (!wall) return;
        this.commit();
        wall.fixtures = (wall.fixtures || []).filter((f) => f.id !== sel.id);
        this.selection = { type: 'wall', wallId: wall.id };
        return;
      }
      /* 陈设：id 指向柜体，decorId 指向具体物品 */
      if (sel.type === 'decor') {
        const host = this.cabinetById(sel.id);
        if (!host) return;
        this.commit();
        host.decos = (host.decos || []).filter((k) => k.did !== sel.decorId);
        this.selection = { type: 'cabinet', id: sel.id };
        return;
      }
      /* 跨格门板：删门板 = 拆回两个开放格（格子本身保留） */
      if (sel.type === 'panel') {
        const host = this.cabinetById(sel.id);
        if (!host) return;
        this.commit();
        host.panels = (host.panels || []).filter((p) => p.pid !== sel.pid);
        this.selection = { type: 'cabinet', id: sel.id };
        return;
      }
      const cb = this.cabinetById(sel.id);
      if (!cb) return;
      if (sel.type === 'board') {
        const cell = cb.cells[sel.boardIndex];
        if (!cell) return;
        if (cell.type === 'open') {
          ElMessage.warning('开放格不可删除，可拖拽边缘调整大小，或先改为门板/抽屉');
          return;
        }
        this.commit();
        cb.cells.splice(sel.boardIndex, 1);
        this.selection = { type: 'cabinet', id: sel.id };
        return;
      }
      if (sel.type === 'divider') {
        this.commit();
        removeDivider(cb, sel.dir, sel.pos);
        this.selection = { type: 'cabinet', id: sel.id };
      }
    },

    /* ---------- 单元格属性 ---------- */
    setCellProp(index, key, value) {
      const cb = this.curCabinet;
      if (!cb) return;
      const c = cb.cells[index];
      if (!c) return;
      this.commit();
      c[key] = value;
    },
    setCellType(index, type) {
      const cb = this.curCabinet;
      if (!cb) return;
      const c = cb.cells[index];
      if (!c) return;
      this.commit();
      c.type = type;
      if (type === 'open') { c.handle = 'none'; return; }
      if (!c.handle || c.handle === 'none') c.handle = 'bar';
      if (type === 'door' && c.leaves == null) c.leaves = c.w > 700 ? 2 : 1;
    },
    /* 门板单/双开 + 左/右开 */
    setDoorConfig(index, key, value) {
      const cb = this.curCabinet;
      if (!cb) return;
      const c = cb.cells[index];
      if (!c || c.type !== 'door') return;
      this.commit();
      c[key] = value;
      if (c.handle === 'none') c.handle = 'bar';
    },

    /* ---------- 跨格门板（两个开放格共用一扇门） ---------- */
    /* 用「包围盒 + 相邻开放格」定义一块门板：上下贴合或左右贴合都可以，
     * 合并后必须仍是矩形（并排对齐的两格），斜对角不给合。 */
    mergePanel(cb, iA, iB) {
      if (!cb) return null;
      const a = cb.cells[iA];
      const b = cb.cells[iB];
      if (!a || !b) return null;
      this.commit();
      if (a.type !== 'open' || b.type !== 'open') {
        ElMessage.warning('只有两个开放格可以共用一块门板：先把门板/抽屉改成开放格');
        return null;
      }
      const rect = mergeRectOf(a, b);
      if (!rect) {
        ElMessage.warning('这两个格不相邻（需要上下或左右贴边、且宽度/高度一致）');
        return null;
      }
      ensurePanels(cb);
      const p = {
        pid: 'pn' + (++uid),
        x: Math.round(rect.x), y: Math.round(rect.y),
        w: Math.round(rect.w), h: Math.round(rect.h),
        /* 宽度接近两扇常规门时默认双开，其余单开 */
        leaves: rect.w >= 760 ? 2 : 1,
        hinge: 'left',
        handle: 'bar',
        mat: (b.mat || a.mat || 'cream'),
        doorStyle: 'flat',
      };
      cb.panels.push(p);
      this.selection = { type: 'panel', id: cb.id, pid: p.pid };
      return p;
    },
    splitPanel(cb, pid) {
      if (!cb || !Array.isArray(cb.panels)) return;
      this.commit();
      cb.panels = cb.panels.filter((p) => p.pid !== pid);
      this.selection = { type: 'cabinet', id: cb.id };
    },
    setPanelProp(cb, pid, key, value) {
      if (!cb) return;
      const p = (cb.panels || []).find((k) => k.pid === pid);
      if (!p) return;
      this.commit();
      p[key] = value;
      if (key === 'leaves' && value === 1 && p.hinge === 'center') p.hinge = 'left';
    },

    /* ---------- 柜体尺寸（同步约束单元格） ---------- */
    setCabinetSize(cb, key, val) {
      if (!cb) return;
      const v = Math.max(MIN_CELL, Math.round(Number(val) || 0));
      if (key === 'w') {
        const max = this.wall.w - cb.x;
        const nw = Math.min(v, max);
        const d = nw - cb.w;
        if (d) {
          cb.cells.forEach((c) => { if (Math.abs(c.x + c.w - cb.w) < 0.5) c.w = Math.max(MIN_CELL, c.w + d); });
          /* 贴右边的跨格门板跟着长，不然柜宽一改门板就比柜子短一截 */
          (cb.panels || []).forEach((p) => {
            if (Math.abs(p.x + p.w - cb.w) < 0.5) p.w = Math.max(60, p.w + d);
          });
        }
        cb.w = nw;
      } else if (key === 'h') {
        const max = this.wall.h - cb.y;
        const nh = Math.min(v, max);
        const d = nh - cb.h;
        if (d) {
          const body = bodyOf(cb);
          cb.cells.forEach((c) => {
            if (Math.abs(c.y + c.h - body.oh) < 0.5) c.h = Math.max(MIN_CELL, c.h + d);
          });
          (cb.panels || []).forEach((p) => {
            if (Math.abs(p.y + p.h - body.oh) < 0.5) p.h = Math.max(60, p.h + d);
          });
        }
        cb.h = nh;
      }
    },

    /* ---------- 显隐 ---------- */
    toggleHidden(kind, id, extra) {
      const wall = this.wall;
      if (kind === 'all') {
        const next = !this.hiddenAll;
        [...wall.blocks, ...wall.cabinets].forEach((o) => { o.hidden = next; });
        return;
      }
      if (kind === 'block') {
        const b = wall.blocks.find((x) => x.id === id);
        if (b) b.hidden = !b.hidden;
        return;
      }
      const cb = wall.cabinets.find((x) => x.id === id);
      if (!cb) return;
      ensureSpecs(cb);
      if (kind === 'cabinet') { cb.hidden = !cb.hidden; return; }
      if (kind === 'cell') {
        const c = cb.cells[extra.index];
        if (c) c.hidden = !c.hidden;
        return;
      }
      if (kind === 'part') {
        const p = extra.part;
        cb.specs.hideParts[p] = cb.specs.hideParts[p] ? 0 : 1;
        return;
      }
      if (kind === 'divider') {
        const key = extra.dir + ':' + Math.round(extra.pos);
        const list = cb.specs.hideDividers;
        const i = list.indexOf(key);
        if (i >= 0) list.splice(i, 1); else list.push(key);
      }
    },

    /* ---------- 风格 ---------- */
    applyStyle() {
      const s = STYLES[this.styleIdx];
      const cb = this.curCabinet;
      if (cb) cb.cells.forEach((c) => { c.mat = s.door; });
    },
    setStyleIdx(i) {
      this.styleIdx = i;
      this.applyStyle();
    },

    /* M15 / R3：一键换装（整空间）——
     * 门板/柜身饰面 + 门板造型 + 把手型式一次改完；玻璃/格栅/镜面等特殊饰面门板不被改色。
     * 一次 commit = 一步撤销。 */
    applyMakeover(styleId) {
      const idx = STYLES.findIndex((x) => x.id === styleId);
      if (idx < 0) return false;
      const s = STYLES[idx];
      const SPECIAL = new Set(['glass', 'grille', 'mirror', 'metal', 'slate', 'fabric']);
      /* 一键换装 = 整空间统一到这套方案：门板 / 抽屉面一律改成方案饰面（含之前的玻璃门），
       * 开放格的内饰面若为特殊材质（格栅 / 玻璃等造型背板）则保留，不刷成木色。 */
      const paintOpen = (cur) => (SPECIAL.has(cur) ? cur : s.body);
      this.commit();
      this.styleIdx = idx;
      (this.room.cabinets || []).forEach((cb) => {
        if (cb.hidden) return;
        ensureSpecs(cb);
        cb.specs.bodyMat = s.body;
        (cb.cells || []).forEach((c) => {
          if (c.type === 'open') { c.mat = paintOpen(c.mat); return; }
          c.mat = s.door;
          if (c.type === 'door' && s.doorStyle) c.doorStyle = s.doorStyle;
          if (c.handle && c.handle !== 'none' && s.handleType) c.handle = s.handleType;
        });
        (cb.panels || []).forEach((p) => {
          p.mat = s.door;
          if (s.doorStyle) p.doorStyle = s.doorStyle;
          if (p.handle && p.handle !== 'none' && s.handleType) p.handle = s.handleType;
        });
      });
      return true;
    },
    /* 整空间门板造型（只改造型，不动材质与颜色） */
    setRoomDoorStyle(styleId) {
      const sid = doorStyleId(styleId);
      this.commit();
      (this.room.cabinets || []).forEach((cb) => {
        (cb.cells || []).forEach((c) => { if (c.type === 'door') c.doorStyle = sid; });
        (cb.panels || []).forEach((p) => { p.doorStyle = sid; });
      });
      return true;
    },
    /* 单个单元格 / 跨格门板的门板造型 */
    setCellDoorStyle(index, styleId) {
      this.setCellProp(index, 'doorStyle', doorStyleId(styleId));
    },

    /* ---------- 拖拽 ---------- */
    setDrag(d) {
      if (d && !this.drag) this.commit();
      this.drag = d;
    },
    clearDrag() { this.drag = null; },
    moveObject(objType, id, nx, ny) {
      const obj = objType === 'block' ? this.blockById(id) : this.cabinetById(id);
      if (!obj) return;
      /* 按对象所在墙夹取（3D 多墙拖动时对象可能不在活动墙上） */
      const res = resolvePosition(this._wallViewOf(obj.wallId), obj, nx, ny);
      if (res) { obj.x = res.x; obj.y = res.y; }
    },

    /* ---------- 选择 ---------- */
    setSelection(sel) { this.selection = sel; },
    /* 悬停：只在「对象标识」变化时写 state，避免每次 pointermove 都触发渲染 */
    setHover(h) {
      const a = this.hover, b = h;
      if (!a && !b) return;
      if (a && b && a.type === b.type && a.id === b.id && (a.decorId || null) === (b.decorId || null)
        && (a.pid || null) === (b.pid || null) && (a.boardIndex == null) === (b.boardIndex == null)
        && (a.boardIndex == null || a.boardIndex === b.boardIndex)) return;
      this.hover = h;
    },
    /* Shift + 点击：加入 / 移出多选 */
    toggleMulti(id) {
      if (!id) return;
      const sel = this.selection || {};
      const ids = Array.isArray(sel.ids) ? [...sel.ids] : (sel.id ? [sel.id] : []);
      const i = ids.indexOf(id);
      if (i >= 0) ids.splice(i, 1); else ids.push(id);
      if (!ids.length) { this.selection = { type: 'wall' }; return; }
      if (ids.length === 1) {
        const isBlock = this.wall.blocks.some((b) => b.id === ids[0]);
        this.selection = { type: isBlock ? 'block' : 'cabinet', id: ids[0], ids: [ids[0]] };
        return;
      }
      this.selection = { type: 'multi', id: ids[0], ids };
    },
    setSnapLines(lines) { this.snapLines = lines || []; },

    /* ---------- 等分排布（选中 ≥3 个柜体，均分柜间空隙） ---------- */
    distribute(axis = 'x') {
      const ids = this.multiIds;
      const cbs = this.wall.cabinets.filter((c) => ids.includes(c.id));
      if (cbs.length < 3) { ElMessage.warning('至少选中 3 个柜体才能等分'); return false; }
      const keyPos = axis === 'x' ? 'x' : 'y';
      const keySize = axis === 'x' ? 'w' : 'h';
      const sorted = [...cbs].sort((a, b) => a[keyPos] - b[keyPos]);
      const start = Math.min(...sorted.map((c) => c[keyPos]));
      const end = Math.max(...sorted.map((c) => c[keyPos] + c[keySize]));
      const total = sorted.reduce((a, c) => a + c[keySize], 0);
      const gap = (end - start - total) / (sorted.length - 1);
      if (gap < 0) { ElMessage.warning('柜体总长已超出可分布范围，无法等分'); return false; }
      this.commit();
      let cur = start;
      sorted.forEach((c) => { c[keyPos] = Math.round(cur); cur += c[keySize] + gap; });
      ElMessage.success(`已等分 ${sorted.length} 个柜体，间距 ${Math.round(gap)} mm`);
      return true;
    },

    /* ---------- 复制 / 粘贴 / 就地复制 ---------- */
    copySelection() {
      const objs = this.selectedObjects;
      if (!objs.length) { ElMessage.info('先选中要复制的柜体'); return 0; }
      const cabs = objs.filter((o) => Array.isArray(o.cells));
      const blocks = objs.filter((o) => !Array.isArray(o.cells));
      clipboard = JSON.stringify({ cabinets: cabs, blocks });
      ElMessage.success(`已复制 ${cabs.length} 个柜体${blocks.length ? `、${blocks.length} 个预留块` : ''}`);
      return cabs.length + blocks.length;
    },
    paste() {
      if (!clipboard) { ElMessage.info('剪贴板是空的，先 Ctrl+C 复制'); return []; }
      let data;
      try { data = JSON.parse(clipboard); } catch (e) { return []; }
      return this._placeCopies(data);
    },
    duplicateSelection() {
      const objs = this.selectedObjects;
      if (!objs.length) { ElMessage.info('先选中要复制的柜体'); return []; }
      const data = JSON.parse(JSON.stringify({
        cabinets: objs.filter((o) => Array.isArray(o.cells)),
        blocks: objs.filter((o) => !Array.isArray(o.cells)),
      }));
      return this._placeCopies(data);
    },
    /* 在墙面空白处放下副本（保持副本之间的相对位置） */
    _placeCopies(data) {
      const view = this.wall;      // 空位检测针对「活动墙」
      const room = this.room;
      const wid = this._activeWallId();
      const all = [...(data.cabinets || []), ...(data.blocks || [])];
      if (!all.length) return [];
      const minX = Math.min(...all.map((o) => o.x));
      const minY = Math.min(...all.map((o) => o.y));
      const maxX = Math.max(...all.map((o) => o.x + o.w));
      const maxY = Math.max(...all.map((o) => o.y + o.h));
      const bw = maxX - minX, bh = maxY - minY;
      const base = findFreePosFor(view, bw, bh, { preferBottom: true });
      if (!base) { ElMessage.warning('墙面已没有足够空位放下副本，请先清理或换画布'); return []; }
      const dx = base.x - minX, dy = base.y - minY;
      this.commit();
      const ids = [];
      const made = [];
      (data.cabinets || []).forEach((src) => {
        const cb = JSON.parse(JSON.stringify(src));
        cb.id = 'cb' + (++this.cabinetSeq);
        cb.name = `${src.name || '柜子'} 副本`;
        cb.x = Math.round(src.x + dx);
        cb.y = Math.round(src.y + dy);
        cb.cells = (cb.cells || []).map((c) => {
          const n = ensureCell(c);
          n.cid = cellId();
          return n;
        });
        ensureSpecs(cb);
        /* 副本落在活动墙上，归属必须跟着改；outline/rotation 随原件保留 */
        cb.wallId = wid;
        room.cabinets.push(cb);
        ids.push(cb.id);
        made.push(cb);
      });
      (data.blocks || []).forEach((src) => {
        const b = JSON.parse(JSON.stringify(src));
        b.id = 'b' + (++this.blockSeq);
        b.x = Math.round(src.x + dx);
        b.y = Math.round(src.y + dy);
        b.wallId = wid;
        room.blocks.push(b);
        ids.push(b.id);
        made.push(b);
      });
      if (ids.length === 1) {
        this.selection = { type: made[0].cells ? 'cabinet' : 'block', id: ids[0], ids: [ids[0]] };
      } else {
        this.selection = { type: 'multi', id: ids[0], ids };
      }
      return made;
    },

    /* ---------- 批量设置（多选时用） ---------- */
    batchSet(key, value) {
      const cbs = this.selectedObjects.filter((o) => Array.isArray(o.cells));
      if (!cbs.length) return;
      this.commit();
      cbs.forEach((cb) => cb.cells.forEach((c) => {
        if (key === 'mat') c.mat = value;
        else if (key === 'handle') { if (c.type !== 'open') c.handle = value; }
        else if (key === 'leaves') { if (c.type === 'door') c.leaves = value; }
        else if (key === 'hinge') { if (c.type === 'door' && c.leaves === 1) c.hinge = value; }
        else if (key === 'type') { if (c.type !== 'open') c.type = value; }
        else if (key === 'doorStyle') { if (c.type === 'door') { c.doorStyle = doorStyleId(value); } }
      }));
    },

    /* ---------- 持久化 ---------- */
    scheduleAutoSave() {
      if (this.noPersist) return;
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => this.saveNow(), 800);
    },
    saveNow() {
      if (this.noPersist) return false;
      const ok = saveLocal({
        theme: this.theme,
        styleIdx: this.styleIdx,
        currentCanvas: this.currentCanvas,
        defaults: this.defaults,
        boardBody: this.boardBody,
        boardDoor: this.boardDoor,
        boardPrices: this.boardPrices,
        pricingMode: this.pricingMode,
        canvases: this.canvases,
      });
      if (ok) this.savedAt = Date.now();
      return ok;
    },
    clearStorage() {
      clearLocal();
      this.savedAt = 0;
    },
    applyProject(data) {
      this.canvases = data.canvases;
      this.currentCanvas = data.currentCanvas || 0;
      this.theme = data.theme || this.theme;
      this.styleIdx = data.styleIdx || 0;
      if (data.defaults) this.defaults = data.defaults;
      /* M1：导出侧已带板材类型，导入侧必须回写，否则工程文件往返丢板材（旧缺陷） */
      if (data.boardBody && BOARD_TYPES[data.boardBody]) this.boardBody = data.boardBody;
      if (data.boardDoor && BOARD_TYPES[data.boardDoor]) this.boardDoor = data.boardDoor;
      this.boardPrices = normalizeBoardPrices(data.boardPrices);
      this.pricingMode = normalizePricingMode(data.pricingMode);
      this.selection = { type: 'wall' };
      this.drag = null;
      this.snapLines = [];
      this._undo = [];
      this._redo = [];
      hydrate(this);
      this.savedAt = data.savedAt || 0;
    },
    importProjectText(text) {
      const res = parseProjectFile(text);
      if (!res.ok) return res;
      this.applyProject(res.data);
      this.saveNow();
      return res;
    },

    /* ---------- 分格线段（给渲染层复用） ---------- */
    segmentsOf(cb) { return cabinetDividerSegments(cb); },
    cellIndexAt(cb, x, y) { return cellIndexAt(cb, x, y); },
  },
});
