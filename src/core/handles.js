/* =============================================================
 * 把手：真实五金尺寸（mm），2D / 3D 共用同一份几何
 *
 * 依据常见定制柜五金规格：
 *   条形拉手：杆径 10–14mm，离门面 30–40mm，
 *             中心距常用 128 / 160 / 192 / 224 / 256mm，
 *             通高柜门用 400–1200mm 长拉手。
 *   圆点拉手：直径 25–35mm，离门面 25–35mm。
 *   门缝：门板之间 2–3mm。
 * ============================================================= */

export const DOOR_GAP_MM = 3;

export const HANDLE_SPEC = {
  bar: { dia: 12, standoff: 34 },
  dot: { dia: 30, standoff: 30 },
};

/* 条形拉手标准中心距，取最接近的一档 */
const BAR_LENGTHS = [128, 160, 192, 224, 256, 320, 400, 480, 600, 800, 1000, 1200];
function snapLen(mm) {
  let best = BAR_LENGTHS[0];
  let diff = Infinity;
  BAR_LENGTHS.forEach((l) => {
    const d = Math.abs(l - mm);
    if (d < diff) { diff = d; best = l; }
  });
  return best;
}

export const HANDLE_TYPES = [
  ['none', '无'],
  ['bar', '条形'],
  ['dot', '圆点'],
];

/** 单元格是几扇门（仅门板分单/双开，其他面板恒为 1） */
export function leafCount(cell) {
  if (!cell || cell.type !== 'door') return 1;
  return cell.leaves === 2 ? 2 : 1;
}

/** 门板开向：'left' = 左开（合页在左，把手在右） */
export function hingeOf(cell) {
  return cell && cell.hinge === 'right' ? 'right' : 'left';
}

/**
 * 单个扇区的把手几何（mm，相对单元格左上角）
 * @param {object} cell
 * @param {number} leaves 总扇数
 * @param {number} k 第几扇
 * @returns {{kind:'bar'|'dot', vertical:boolean, x:number, y:number, len:number, dia:number, standoff:number}|null}
 */
function oneHandle(cell, leaves, k) {
  if (!cell.handle || cell.handle === 'none') return null;
  if (cell.type === 'open') return null;
  // 玻璃门不装把手的情况很多，但仍允许配置；这里不做特殊处理

  const kind = cell.handle === 'dot' ? 'dot' : 'bar';
  const spec = HANDLE_SPEC[kind];
  const gap = leaves === 2 ? DOOR_GAP_MM : 0;
  /* 本扇门板的实际宽度 —— 把手长度、端点位置都必须以「这一扇」为界，
   * 不能拿整个单元格（双开时是两扇之和）当边界。 */
  const leafW = leaves === 2 ? (cell.w - gap) / 2 : cell.w;
  const leafX = leaves === 2 ? (k === 0 ? 0 : cell.w - leafW) : 0;

  // 把手位于「非合页侧」：双开门恒位于中缝一侧
  let hinge;
  if (leaves === 2) hinge = k === 0 ? 'left' : 'right';
  else if (cell.type === 'door') hinge = hingeOf(cell);
  else hinge = 'center';

  /* M26：上翻门 / 下翻门 —— 把手沿水平开启边横装。
   * 长柜用翻门时 h 远大于 w，旧判据 h > 1.35w 会把拉手当成竖条摆在门正中；
   * 翻门的开启边在顶边（下翻）或底边（上翻），正确做法是横条居中贴近开启边。 */
  const isFlap = cell.type === 'flapUp' || cell.type === 'flapDown';
  const vertical = kind === 'bar' && !isFlap && cell.h > cell.w * 1.35;

  /* 端点距板边的最小余量：低于这个值，拉手看起来像「贴到缝里」 */
  const M = 26;
  const lenCap = vertical ? cell.h - 2 * M : leafW - 2 * M;

  let len;
  if (kind === 'dot') len = spec.dia;
  else if (vertical) len = snapLen(Math.max(200, Math.min(1200, cell.h * 0.34)));
  else if (isFlap) len = snapLen(Math.max(128, Math.min(400, leafW * 0.45)));
  else len = snapLen(Math.max(128, Math.min(256, leafW * 0.3)));
  /* 定档后再夹一次：480 宽的单门板配 128 中心距是常规做法，
   * 但 320 宽的小门就必须退到更短的一档，否则端点会伸出板边。
   * 极限小家（双开 180 → 单扇 88）连最短一档都放不下，就按余量缩到最短可用长度。 */
  if (kind === 'bar') len = Math.max(20, Math.min(len, lenCap));

  const half = kind === 'dot' ? spec.dia / 2 : (vertical ? spec.dia / 2 : len / 2);

  // 沿宽度方向的位置（先按「距边 / 距中缝」给理想值，再夹回本扇范围内）
  const edgeFree = 55;   // 单扇门距自由边
  const edgeSeam = 30;   // 双扇门距中缝
  let x;
  if (cell.type === 'drawer' || cell.type === 'flapUp' || cell.type === 'flapDown') {
    x = leafW / 2;
  } else if (leaves === 2) {
    /* k===0 靠右（中缝），k===1 靠左（中缝）—— x 始终是「相对本扇左边」 */
    x = k === 0 ? leafW - edgeSeam : edgeSeam;
  } else if (hinge === 'left') {
    x = leafW - edgeFree;       // 左开 → 把手在右（自由边）
  } else {
    x = edgeFree;               // 右开 → 把手在左（自由边）
  }

  const lo = M + half;
  const hi = leafW - M - half;
  if (lo <= hi) x = Math.min(Math.max(x, lo), hi);
  else x = leafW / 2;
  /* 竖拉手只有一条细杆，横向只占 dia，按杆径（而非长度）夹 */
  if (vertical) x = Math.min(Math.max(x, M + spec.dia / 2), Math.max(M + spec.dia / 2, leafW - M - spec.dia / 2));

  // 沿高度方向的位置
  let y = cell.h / 2;
  if (cell.type === 'flapUp') y = cell.h - 60;
  else if (cell.type === 'flapDown') y = 60;
  else if (cell.type === 'drawer') y = cell.h / 2;

  if (vertical) {
    // 竖长把手在视觉上稍向开启边偏一点
    y = cell.h / 2;
  } else if (kind === 'dot') {
    // 圆点：抽屉居中，其余靠近开启边（上翻下沿 / 下翻上沿 / 门居中）
    y = cell.type === 'flapUp' ? cell.h - 60
      : cell.type === 'flapDown' ? 60
        : cell.h / 2;
  }
  /* 竖向也要夹：翻门的 60mm 偏移在矮面板上会让把手压到板边；
   * 竖拉手在竖向占杆长 len，横拉手/圆点只占杆径 dia。 */
  const halfY = vertical ? len / 2 : spec.dia / 2;
  if (halfY * 2 <= cell.h - 2 * M) y = Math.min(Math.max(y, M + halfY), cell.h - M - halfY);

  return { kind, vertical, x: leafX + x, y, len, dia: spec.dia, standoff: spec.standoff, leaf: k };
}

/**
 * 一个单元格需要的全部把手
 * @returns {Array<object>}
 */
export function handleList(cell) {
  if (!cell || !cell.handle || cell.handle === 'none' || cell.type === 'open') return [];
  const n = leafCount(cell);
  const out = [];
  for (let k = 0; k < n; k++) {
    const h = oneHandle(cell, n, k);
    if (h) out.push(h);
  }
  return out;
}

/**
 * 门扇分割信息（2D 画门缝、3D 建门板共用）
 * @returns {Array<{x:number,w:number,hinge:'left'|'right'|'center'}>}
 */
export function doorLeaves(cell) {
  const n = leafCount(cell);
  const gap = n === 2 ? DOOR_GAP_MM : 0;
  const leafW = n === 2 ? (cell.w - gap) / 2 : cell.w;
  const out = [];
  for (let k = 0; k < n; k++) {
    out.push({
      x: n === 2 ? (k === 0 ? 0 : cell.w - leafW) : 0,
      w: leafW,
      hinge: cell.type === 'door' ? (n === 2 ? (k === 0 ? 'left' : 'right') : hingeOf(cell)) : 'center',
    });
  }
  return out;
}
