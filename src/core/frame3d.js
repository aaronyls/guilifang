/* =============================================================
 * 柜立方 · 3D 空间坐标系（M3）
 *
 * 平面图坐标（store，mm，Y 向下）→ Three 世界（Y 向上，1 单位 = 100mm）。
 *
 * 三套坐标系里的第三套就定义在这里，别再散落到 Canvas3D 里手算：
 *   - plan（平面图）：X 右、Y 下，原点由 store 决定（墙段 x/y 起点）
 *   - wall（墙段局部）：原点 = 墙内表面中心，X 沿墙向右、Y 向下（与 plan 同向）、
 *     Z = 离墙深度（0 = 墙内表面，正方向朝室内）
 *   - world（Three）：X 右、Y 上、Z 朝观众；墙内表面平面就是 z = 0
 *
 * 墙段 → 世界：先绕 Y 轴旋转 -angle（plan 的顺时针角 → 世界右手系），
 * 再平移到墙段中心。单墙空间的原点取「该墙中心」，因此 group 是单位变换，
 * 与 M2 的单墙 3D 完全等价（既有回归零破坏）。
 * ============================================================= */

/** mm → 世界单位（1 单位 = 100mm） */
export const SCALE = 0.01;

/** 墙段在平面图里的中心点（mm） */
export function wallCenter(seg) {
  const a = ((Number(seg && seg.angle) || 0) * Math.PI) / 180;
  const L = Number(seg && seg.length) || 0;
  return {
    x: (Number(seg && seg.x) || 0) + (L / 2) * Math.cos(a),
    y: (Number(seg && seg.y) || 0) + (L / 2) * Math.sin(a),
  };
}

/** 墙段的两个端点（mm） */
export function wallEnds(seg) {
  const a = ((Number(seg && seg.angle) || 0) * Math.PI) / 180;
  const L = Number(seg && seg.length) || 0;
  const x = Number(seg && seg.x) || 0;
  const y = Number(seg && seg.y) || 0;
  return [{ x, y }, { x: x + L * Math.cos(a), y: y + L * Math.sin(a) }];
}

/**
 * 空间锚点：所有墙段 group 的公共原点（世界 0,0 对应的平面坐标）。
 * - 单墙：取该墙中心 → group 恒为单位变换（与 M2 单墙 3D 像素级等价）
 * - 多墙：取所有墙段端点的包围盒中心 → L/U 型空间居中，相机好取景
 */
export function roomAnchor(walls) {
  const list = (walls || []).filter(Boolean);
  if (!list.length) return { x: 0, y: 0 };
  if (list.length === 1) return wallCenter(list[0]);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  list.forEach((seg) => {
    wallEnds(seg).forEach((p) => {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    });
  });
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
}

/**
 * 墙段 → 世界变换：{ rad（绕 Y 旋转，弧度）, tx/tz（世界平移）, identity }
 * identity=true 表示该墙段不需要任何变换（单墙默认情形），调用方可走快路径。
 */
export function wallFrame(seg, anchor) {
  const c = wallCenter(seg);
  const a = Number(anchor && anchor.x) || 0;
  const b = Number(anchor && anchor.y) || 0;
  /* plan 的 Y 向下 = 世界 +Z；角度 θ 的墙方向 (cosθ, sinθ) 需映射到 (cosθ, 0, sinθ)，
   * 而 R_y(α)·(1,0,0) = (cosα, 0, −sinα) ⇒ α = −θ。 */
  const rad = -(((Number(seg && seg.angle) || 0) * Math.PI) / 180);
  const tx = (c.x - a) * SCALE;
  const tz = (c.y - b) * SCALE;
  const identity = Math.abs(rad) < 1e-12 && Math.abs(tx) < 1e-12 && Math.abs(tz) < 1e-12;
  return { rad, tx, tz, identity };
}

/** 墙段局部坐标（世界单位）→ 世界坐标 */
export function localToWorld(frame, lx, ly, lz) {
  if (!frame || frame.identity) return { x: lx, y: ly, z: lz };
  const c = Math.cos(frame.rad);
  const s = Math.sin(frame.rad);
  return {
    x: frame.tx + lx * c + lz * s,
    y: ly,
    z: frame.tz - lx * s + lz * c,
  };
}

/** 世界坐标 → 墙段局部坐标（屏幕拾取反算用，逆变换 = 转置旋转 + 反平移） */
export function worldToLocal(frame, wx, wy, wz) {
  if (!frame || frame.identity) return { x: wx, y: wy, z: wz };
  const dx = wx - frame.tx;
  const dz = wz - frame.tz;
  const c = Math.cos(frame.rad);
  const s = Math.sin(frame.rad);
  return { x: dx * c - dz * s, y: wy, z: dx * s + dz * c };
}

/**
 * 房间「内侧」的平均法线（世界 XZ 平面上的单位向量）。
 *
 * 每面墙的室内一侧是墙段局部 +Z（plan 的 +y 侧，与 addWall 的 +90° 链式接续一致）；
 * 把各墙局部 +Z 变换到世界后求和归一，就得到「大致朝房间内部」的方向。
 * 相机放在这个方向上才能看到柜子正面，而不是被另一面实体墙挡住。
 */
export function inwardNormal(walls) {
  const list = (walls || []).filter(Boolean);
  let sx = 0;
  let sz = 0;
  list.forEach((seg) => {
    const fr = wallFrame(seg, { x: 0, y: 0 });
    /* 局部 +Z 的世界方向 = 旋转变换作用在 (0,0,1) 上 */
    sx += Math.sin(fr.rad);
    sz += Math.cos(fr.rad);
  });
  const len = Math.hypot(sx, sz);
  if (len < 1e-9) return { x: 0, z: 0 };
  return { x: sx / len, z: sz / len };
}

/**
 * 整个空间的 3D 包围盒（世界单位）。
 * @param {Array} walls 墙段列表
 * @param {{maxDepth?:number, wallT?:number}} opts maxDepth=柜体最大深度（世界单位），wallT=墙体厚度（世界单位）
 */
export function spaceBounds(walls, opts = {}) {
  const list = (walls || []).filter(Boolean);
  const maxDepth = Math.max(0, Number(opts.maxDepth) || 0);
  const wallT = Number(opts.wallT) || 0;
  const anchor = roomAnchor(list);
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  list.forEach((seg) => {
    const fr = wallFrame(seg, anchor);
    const half = ((Number(seg.length) || 0) * SCALE) / 2 + wallT;
    const h = (Number(seg.height) || 0) * SCALE;
    /* 墙段盒子的 8 个角（局部）→ 世界，取极值 */
    [-half, half].forEach((lx) => {
      [0, h].forEach((ly) => {
        [-wallT, maxDepth].forEach((lz) => {
          const p = localToWorld(fr, lx, ly, lz);
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
          if (p.z < minZ) minZ = p.z;
          if (p.z > maxZ) maxZ = p.z;
        });
      });
    });
  });
  if (!list.length || !isFinite(minX)) {
    return { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 }, center: { x: 0, y: 0, z: 0 }, size: { x: 0, y: 0, z: 0 } };
  }
  return {
    min: { x: minX, y: minY, z: minZ },
    max: { x: maxX, y: maxY, z: maxZ },
    center: { x: (minX + maxX) / 2, y: (minY + maxY) / 2, z: (minZ + maxZ) / 2 },
    size: { x: maxX - minX, y: maxY - minY, z: maxZ - minZ },
  };
}
