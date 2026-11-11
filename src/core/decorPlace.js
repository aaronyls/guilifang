/* =============================================================
 * 陈设的空间关系：挂载方式（mount）、Z 轴（深度）基准与吸附
 *
 * 背景（v2.3 修的问题）：
 *   1. 陈设以前只能沿墙面平移（x/y），不能沿 Z（进深方向）移动 ——
 *      一个 300mm 深的箱子只能「贴在柜体前脸」，没法推进柜内或拉到柜前。
 *   2. 因为 z 完全由 mountOf() 写死，物品既不能吸附到墙面/柜体表面，
 *      也会穿模（挂到「柜顶」的台灯 z 居中，实际半截悬空）。
 *   3. 挂载方式切换时（inside → face → wall），原来的 z 没有跟着迁移，
 *      物品会突然跳位。
 *
 * 坐标约定：
 *   - 长度单位一律 **毫米（mm）**，与 store 里的坐标系一致。
 *   - Z 轴正方向 = 从墙面指向观众（+Z 朝外）。
 *   - z = 0 表示贴着墙面（墙面在 z=0，柜体从 z=0 往 +Z 延伸）。
 *   - 物品的 Z 用「背面所在 Z」表示（不是中心），这样「贴到某个面」
 *     就是 z = 该面的 Z，语义干净。
 *   - d.dz = 相对挂载基准的偏移（mm），未设置时取该挂载方式的默认值。
 * ============================================================= */

import { bodyOf, cellIndexAt } from './cabinet.js';

/* 吸附阈值（与 2D 层的 18mm 一致） */
export const Z_SNAP = 18;

/* 挂载方式中文名 */
export const MOUNT_NAMES = {
  inside: '柜内',
  top: '柜顶',
  face: '门板正面',
  floor: '地面',
  wall: '墙面',
};

/**
 * 判断一个陈设的挂载方式。
 *
 * @param {object} cb  宿主柜体
 * @param {object} d   陈设（柜身坐标：x 向右、y 向下，原点在柜身左上角）
 * @returns {'inside'|'top'|'face'|'floor'|'wall'}
 */
export function mountOf(cb, d) {
  const body = bodyOf(cb);
  const bottom = d.y + d.h;
  /* 底边在柜身顶之上 → 放柜顶 */
  if (bottom <= 0.5) return 'top';
  /* 底边落到柜体轮廓底 → 站地面 */
  if (bottom >= body.oh + body.bottom - 2) return 'floor';
  /* 左右越出柜身 → 挂墙 */
  if (d.x + d.w <= 0.5 || d.x >= body.ow) return 'wall';
  /* 盖在门/抽面上 → 挂门板正面 */
  const ci = cellIndexAt(cb, d.x + d.w / 2, d.y + d.h / 2);
  const cell = ci >= 0 ? cb.cells[ci] : null;
  return cell && cell.type !== 'open' ? 'face' : 'inside';
}

/**
 * 柜体内部几何（毫米），决定「柜内」可用的进深范围。
 * backMode：overlay = 背板贴背外盖；groove = 背板进槽（离背更远）。
 */
export function cabinetInnerZ(cb) {
  const spec = cb.specs || {};
  const t = Math.max(9, Math.round(Number(spec.thick) || 18));
  const backName = spec.back || '9mm 背板';
  const tb = backName === '无背板' ? 0 : backName === '5mm 背板' ? 5 : 9;
  const groove = spec.backMode === 'groove' ? 8 : 0;
  const inset = Math.max(0, Number(spec.inset) || 0);
  const depth = Math.max(120, Number(cb.d) || 600);
  return {
    t, tb, groove, inset, depth,
    /* 内空起始 Z（背板前表面） */
    innerStart: tb + groove,
    /* 内空结束 Z（前沿 / 拉条内侧） */
    innerEnd: depth - inset,
    /* 柜体前脸 Z */
    front: depth,
  };
}

/**
 * 某挂载方式下的 Z 基准与可调区间。
 *
 * baseZ   —— 物品**背面**贴齐安装面时的 Z（mm）
 * defDz   —— 未手动调整时的默认偏移（保持旧版视觉：贴内空后沿 / 贴前脸 / 顶面居中）
 * min/max —— dz 的合法范围（超出就是穿模或离墙太远）
 * planes  —— 可吸附的 Z 平面（物品背面所在 Z）
 *
 * @returns {{baseZ:number,defDz:number,min:number,max:number,planes:number[],depth:number}}
 */
export function zFrameOf(cb, d, mount) {
  const g = cabinetInnerZ(cb);
  const dd = Math.max(10, Number(d.d) || 200);
  const body = bodyOf(cb);
  /* 站在柜子前面（水平方向落在柜体宽度内）的落地物：背面贴柜体前脸 */
  const inFront = mount === 'floor' && d.x + d.w > 0 && d.x < body.ow;

  if (mount === 'inside') {
    /* 柜内：背面贴内空后沿，往前最多推到内空前沿（不穿出柜前脸） */
    const max = Math.max(0, g.innerEnd - g.innerStart - dd);
    return {
      baseZ: g.innerStart,
      defDz: 0,
      min: 0,
      max,
      planes: [g.innerStart, g.innerStart + max, g.innerStart + max / 2],
      depth: dd,
    };
  }
  if (mount === 'face') {
    /* 门板正面：背面贴柜体前脸；可以再往外凸出（挂壁挂电视） */
    return {
      baseZ: g.front,
      defDz: 0,
      min: 0,
      max: 400,
      planes: [g.front, g.front + 120, g.front + 250],
      depth: dd,
    };
  }
  if (mount === 'top') {
    /* 柜顶：Z 方向自由摆放（背贴墙 → 前贴前沿），默认居中（旧版行为） */
    const max = Math.max(0, g.depth - dd);
    return {
      baseZ: 0,
      defDz: Math.max(0, g.depth / 2 - dd / 2),
      min: 0,
      max,
      planes: [0, max, Math.max(0, g.depth / 2 - dd / 2)],
      depth: dd,
    };
  }
  if (mount === 'floor') {
    if (inFront) {
      /* 站在柜子前面：背面贴柜体前脸 */
      return {
        baseZ: g.front,
        defDz: 0,
        min: 0,
        max: 400,
        planes: [g.front, g.front + 120],
        depth: dd,
      };
    }
    /* 柜子旁边站地面：背贴墙 */
    return {
      baseZ: 0,
      defDz: 0,
      min: 0,
      max: Math.max(0, g.depth - dd),
      planes: [0, Math.max(0, g.depth - dd)],
      depth: dd,
    };
  }
  /* wall：贴墙 */
  return {
    baseZ: 0,
    defDz: 0,
    min: 0,
    max: Math.max(0, g.depth - dd),
    planes: [0, Math.max(0, g.depth - dd)],
    depth: dd,
  };
}

/** 当前 dz（未设置时取默认值，并夹到合法区间） */
export function dzOf(cb, d, mount) {
  const f = zFrameOf(cb, d, mount);
  const raw = d.dz == null ? f.defDz : Number(d.dz) || 0;
  return Math.max(f.min, Math.min(f.max, raw));
}

/** 陈设当前的绝对 Z（物品背面所在 Z，mm） */
export function decorZOf(cb, d, mount) {
  const f = zFrameOf(cb, d, mount);
  return f.baseZ + dzOf(cb, d, mount);
}

/** 夹取 dz 到合法区间（防穿模），返回夹取后的绝对 Z */
export function clampDecorZ(cb, d, mount) {
  const f = zFrameOf(cb, d, mount);
  d.dz = Math.round(dzOf(cb, d, mount));
  return f.baseZ + d.dz;
}

/**
 * Z 轴吸附：把物品背面吸到最近的可用平面。
 * 「贴到墙面 / 柜体表面」是用户最想要的姿态，所以平面优先。
 */
export function snapDecorZ(cb, d, mount, opts = {}) {
  const tol = opts.tol || Z_SNAP;
  const f = zFrameOf(cb, d, mount);
  const z = f.baseZ + dzOf(cb, d, mount);

  let best = null;
  f.planes.forEach((p) => {
    const diff = Math.abs(p - z);
    if (diff <= tol && (!best || diff < best.diff)) best = { diff, z: p };
  });
  if (best) {
    d.dz = Math.round(best.z - f.baseZ);
    return best.z;
  }
  return z;
}

/**
 * 切换挂载方式时迁移 dz：
 * 物品从「柜内」挪到「墙上」时基准 Z 不同，dz 不能直接沿用，
 * 这里按「当前绝对 Z」重新求 dz，尽量让物品在空间里不跳位。
 */
export function remapDz(cb, d, newMount, oldZ) {
  const f = zFrameOf(cb, d, newMount);
  const z = oldZ == null ? f.baseZ + f.defDz : oldZ;
  d.dz = Math.round(Math.max(f.min, Math.min(f.max, z - f.baseZ)));
  return d.dz;
}

/** 供 UI 显示：当前物品离墙面的距离（背面 → 墙），以及可调范围 */
export function decorDepthInfo(cb, d, mount) {
  const f = zFrameOf(cb, d, mount);
  const dz = dzOf(cb, d, mount);
  return {
    z: Math.round(f.baseZ + dz),
    baseZ: Math.round(f.baseZ),
    dz: Math.round(dz),
    min: Math.round(f.min),
    max: Math.round(f.max),
    depth: Math.round(f.depth),
    mount,
  };
}
