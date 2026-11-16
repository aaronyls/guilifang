/* =============================================================
 * 平面图几何（唯一口径）：墙段平面定位 + 柜体/块 的平面坐标换算
 *
 * M9（M4 交付闭环）把这块从 render2d.js 抽出来，原因是它不再只服务 2D 渲染：
 *   - 2D 平面图渲染 / 拾取（render2d）
 *   - 投影面积与平面轮廓并集（parts）
 *   - 方案包平面图导出（exporters）
 * 三处必须使用同一套「墙段 → 世界坐标」换算，否则面积与图会对不上。
 *
 * 坐标口径（沿用 M2）：
 *   - 平面图坐标：mm，Y 向下；墙段 = 起点 (x,y) + 朝向 angle + 长度 length
 *   - 墙局部：u = 沿墙（0 在墙起点）、v = 深度（0 = 墙内表面，正 = 法线正侧）
 *   - 柜体本地 (u,v) 先过 cabinetPlanFrame（旋转 + 贴墙归位），再按 side 镜像
 * ============================================================= */
import { cabinetPlanOutline, cabinetPlanFrame } from './cabinet.js';
import { outlinePoints, wallJointExtends } from './geometry.js';

const r2 = (v) => Math.round(v * 100) / 100;

/** 墙段 → 绘制/换算用的平面信息（含接头延展量）
 *  v3.9：端点落在别的墙上时沿自身方向**向外延展「宿主墙厚/2」**，端头贴在宿主侧面；
 *  wall.length 仍是含相交位置的输入长度，只影响绘制段。 */
export function floorplanSegments(room) {
  const walls = (room && room.walls) || [];
  const ext = wallJointExtends(walls);
  return walls.map((w) => {
    const angle = Number(w.angle) || 0;
    const a = (angle * Math.PI) / 180;
    const x = Number(w.x) || 0;
    const y = Number(w.y) || 0;
    const len = Math.max(0, Number(w.length) || 0);
    const t = Math.max(40, Number(w.thickness) || 120);
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const ex = x + len * dx;
    const ey = y + len * dy;
    const tr = ext.get(w.id) || { s: 0, e: 0 };
    const es = Math.min(Math.max(0, tr.s), len * 0.5);
    const ee = Math.min(Math.max(0, tr.e), len * 0.5);
    const sx = x - dx * es;
    const sy = y - dy * es;
    const vLen = len + es + ee;
    return {
      id: w.id, name: w.name || w.id, angle, x, y, len, t, dx, dy, ex, ey,
      ts: 0, te: 0, es, ee, vlen: vLen, sx, sy, vx: sx + dx * vLen, vy: sy + dy * vLen,
    };
  });
}

/** 平面局部坐标 (u=沿墙, v=深度) → 世界坐标。
 *  深度 0 从「墙内表面」起算（+墙厚/2），保证柜子贴墙那条边始终贴墙。
 *  v3.7：墙有两个面，side=-1 时法线取反。 */
export function planLocalToWorld(sg, along0, u, v, side = 1) {
  const off = (sg.t / 2 + v) * (side < 0 ? -1 : 1);
  return {
    x: sg.x + sg.dx * (along0 + u) - sg.dy * off,
    y: sg.y + sg.dy * (along0 + u) + sg.dx * off,
  };
}

/** 柜体本地 (u,v) → 平面世界坐标：先过 cabinetPlanFrame，再按所在面镜像 */
export function cabPlanWorld(sg, cb, along0, u, v) {
  const fr = cabinetPlanFrame(cb);
  const side = Number(cb.side) < 0 ? -1 : 1;
  const q = fr.place(u, v);
  /* 反面 = 把整块绕竖直轴转 180°：沿墙坐标镜像到同一条占位区间内 */
  const uu = side > 0 ? q.u : fr.extent.u1 - q.u;
  return planLocalToWorld(sg, along0, uu, q.v, side);
}

/** 柜体平面轮廓 → 世界坐标点列（沿墙 x、深度 y；圆角按采样折线展开） */
export function planOutlineWorld(sg, cb) {
  const outline = cabinetPlanOutline(cb);
  const along0 = Number(cb.x) || 0;
  return outlinePoints(outline).map((p) => cabPlanWorld(sg, cb, along0, p.x, p.y));
}

/** 柜体「贴墙那条边」→ 世界坐标两点。
 *  不能固定取轮廓第 0 条边：柜体旋转 90°/270° 后，离墙最近的边不再是 tl→tr，
 *  所以按「边两端深度 v 的最小值」挑一条。交付图里用它描粗，标出柜体朝向。 */
export function planWallEdge(sg, cb) {
  const local = outlinePoints(cabinetPlanOutline(cb));
  if (local.length < 2) return [];
  let best = 0;
  let bestV = Infinity;
  for (let i = 0; i < local.length; i++) {
    const a = local[i];
    const b = local[(i + 1) % local.length];
    const v = Math.min(a.y, b.y);
    if (v < bestV - 1e-6) { bestV = v; best = i; }
  }
  const a = local[best];
  const b = local[(best + 1) % local.length];
  const along0 = Number(cb.x) || 0;
  return [cabPlanWorld(sg, cb, along0, a.x, a.y), cabPlanWorld(sg, cb, along0, b.x, b.y)];
}

/** 预留块平面矩形 → 世界坐标角点（块没有轮廓圆角） */
export function planRectWorld(sg, b) {
  const along0 = Number(b.x) || 0;
  const w = Math.max(1, Number(b.w) || 0);
  const d = Math.max(1, Number(b.d) || 600);
  return [
    planLocalToWorld(sg, along0, 0, 0),
    planLocalToWorld(sg, along0, w, 0),
    planLocalToWorld(sg, along0, w, d),
    planLocalToWorld(sg, along0, 0, d),
  ];
}

/** 柜体/预留块的俯视投影矩形（SVG points 字符串）：沿墙偏移 offset、宽 width、向内 depth */
export function planFootprint(sg, offset, width, depth, rotationDeg = 0, side = 1) {
  const rot = ((Number(rotationDeg) || 0) * Math.PI) / 180;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const ux = sg.dx * cos - sg.dy * sin;
  const uy = sg.dx * sin + sg.dy * cos;
  const vx = -uy;
  const vy = ux;
  const ox = sg.x + sg.dx * offset;
  const oy = sg.y + sg.dy * offset;
  const p = (t, d) => {
    const dd = side < 0 ? -d : d;
    return `${r2(ox + ux * t + vx * dd)},${r2(oy + uy * t + vy * dd)}`;
  };
  return `${p(0, 0)} ${p(width, 0)} ${p(width, depth)} ${p(0, depth)}`;
}

/** 房间内「墙段查找表」：按 wallId 取平面信息，找不到时退回活动墙/第一面墙 */
export function wallSegmentMap(room) {
  const segs = floorplanSegments(room);
  const byId = new Map(segs.map((sg) => [sg.id, sg]));
  const walls = (room && room.walls) || [];
  const fallback = segs[Number((room && room.activeWallIdx) || 0)] || segs[0] || null;
  return { segs, byId, fallback, walls };
}

/** 取某个对象所属墙的平面信息（跨墙拾取/面积计算共用） */
export function segOf(room, obj) {
  const { byId, fallback } = wallSegmentMap(room);
  return (obj && byId.get(obj.wallId)) || fallback;
}

/* =============================================================
 * T4.1 转角吸附 / 干涉（M9）
 *
 * 1) snapPlanX   —— 平面图拖动时沿墙吸附：墙两端（转角）+ 同面邻柜边缘
 *                   「直柜 + 转角柜贴成连续 L 型」靠的就是这两类吸附点
 * 2) roomInterferences —— 柜体平面 footprint 互相侵入的检测（只报告，不改数据）
 *    - 同墙同面：吊柜压立柜属于正常做法 → kind = 'sameFace'（仅统计，不报警）
 *    - 跨墙 / 跨面：真的穿模 → kind = 'crossFace'
 * ============================================================= */

/** 柜体沿墙跨度（rotation 感知）：90° 时沿墙 = 进深 */
export function cabSpanU(cb) {
  return cabinetPlanFrame(cb).extent.u1;
}

/**
 * 平面图沿墙吸附：返回 { x, hit, delta }
 * @param {Array} walls 墙段
 * @param {Array} cabinets 同一空间的柜体（已含被拖的那个也行，会跳过自己）
 * @param {object} cb 被拖的柜体
 * @param {number} x 目标 x（mm）
 * @param {{tol?:number}} [opts] 容差，默认 60mm
 */
export function snapPlanX(walls, cabinets, cb, x, opts = {}) {
  const tol = opts.tol == null ? 60 : Number(opts.tol);
  const target = Number(x) || 0;
  const list = Array.isArray(walls) ? walls : [];
  const wall = list.find((w) => w && w.id === cb.wallId) || list[0];
  if (!wall) return { x: target, hit: null, delta: 0 };
  const len = Math.max(0, Number(wall.length) || 0);
  const span = cabSpanU(cb);
  const side = Number(cb.side) < 0 ? -1 : 1;
  /* 同面邻柜（同墙 + 同侧）也参与吸附：连续排柜不该留缝 */
  const starts = [0, Math.max(0, len - span)];
  (cabinets || []).forEach((o) => {
    if (!o || o.id === cb.id || o.hidden) return;
    if ((o.wallId || wall.id) !== wall.id) return;
    if ((Number(o.side) < 0 ? -1 : 1) !== side) return;
    const ox = Number(o.x) || 0;
    const os = cabSpanU(o);
    starts.push(ox, ox + os, ox - span);
  });
  let best = target;
  let bestD = tol + 1;
  let hit = null;
  starts.forEach((cand) => {
    const c = Math.round(cand);
    const d = Math.abs(c - target);
    if (d <= tol && d < bestD) { bestD = d; best = c; hit = 'plan'; }
  });
  /* 标注吸附类型：墙端点 vs 邻柜边缘（便于回归与状态栏提示） */
  let kind = null;
  if (hit) {
    if (Math.abs(best) < 0.01) kind = 'wallStart';
    else if (Math.abs(best - (len - span)) < 0.01) kind = 'wallEnd';
    else kind = 'cabinet';
  }
  return { x: best, hit: kind, delta: best - target };
}

/* 凸多边形裁剪（Sutherland–Hodgman）：footprint 是矩形 + 圆角采样，恒为凸 */
function clipConvex(subject, clip) {
  let out = subject.slice();
  for (let i = 0; i < clip.length && out.length; i++) {
    const a = clip[i];
    const b = clip[(i + 1) % clip.length];
    const sideOf = (p) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    const input = out;
    out = [];
    for (let j = 0; j < input.length; j++) {
      const cur = input[j];
      const prev = input[(j + input.length - 1) % input.length];
      const sc = sideOf(cur);
      const sp = sideOf(prev);
      if (sc >= 0) {
        if (sp < 0) out.push(intersect(prev, cur, a, b, sp, sc));
        out.push(cur);
      } else if (sp >= 0) {
        out.push(intersect(prev, cur, a, b, sp, sc));
      }
    }
  }
  return out;
}

function intersect(p1, p2, a, b, s1, s2) {
  const t = s1 / (s1 - s2);
  return { x: p1.x + (p2.x - p1.x) * t, y: p1.y + (p2.y - p1.y) * t };
}

function polyArea(pts) {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

/** 两个平面 footprint 的重叠面积（mm²）；不重叠 → 0 */
export function planOverlapArea(pA, pB) {
  if (!pA || !pB || pA.length < 3 || pB.length < 3) return 0;
  const inter = clipConvex(pA, pB);
  return inter.length >= 3 ? polyArea(inter) : 0;
}

/**
 * 空间内柜体平面干涉检测（只报告，不改数据）
 * @returns {Array<{a:string,b:string,area:number,kind:'sameFace'|'crossFace'}>} area 单位 ㎡
 */
export function roomInterferences(room, opts = {}) {
  const minArea = opts.minArea == null ? 0.002 : Number(opts.minArea);  // 0.002 ㎡ = 2000mm²
  const { byId, fallback } = wallSegmentMap(room);
  const list = (((room && room.cabinets) || [])).filter((c) => !c.hidden && c.w > 0 && c.d > 0)
    .map((cb) => {
      const sg = byId.get(cb.wallId) || fallback;
      return sg ? { cb, pts: planOutlineWorld(sg, cb) } : null;
    })
    .filter(Boolean);
  const out = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const A = list[i], B = list[j];
      const area = planOverlapArea(A.pts, B.pts);
      if (area <= minArea * 1000000) continue;
      const sameFace = A.cb.wallId === B.cb.wallId
        && (Number(A.cb.side) < 0 ? -1 : 1) === (Number(B.cb.side) < 0 ? -1 : 1);
      out.push({
        a: A.cb.id, b: B.cb.id,
        area: Math.round((area / 1000000) * 1000) / 1000,
        kind: sameFace ? 'sameFace' : 'crossFace',
      });
    }
  }
  return out;
}
