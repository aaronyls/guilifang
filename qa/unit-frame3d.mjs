/* =============================================================
 * 3D 空间坐标系单测（node qa/unit-frame3d.mjs）
 *
 * M3 把「平面图 → Three 世界」的换算抽到 src/core/frame3d.js：
 *   单墙：原点 = 该墙中心 → 变换恒为单位（与 M2 单墙 3D 完全等价）
 *   多墙：绕 Y 旋转 -angle + 平移到墙段中心（L/U 型每面墙各占一个 group）
 * 这里把角度符号、平移量、局部↔世界往返、空间包围盒钉死。
 * ============================================================= */
import {
  SCALE, wallCenter, wallEnds, roomAnchor, wallFrame, localToWorld, worldToLocal, spaceBounds, inwardNormal,
} from '../src/core/frame3d.js';

const log = [];
const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

const A = { id: 'w1', length: 4200, height: 2800, angle: 0, x: 0, y: 0, thickness: 120 };
const B = { id: 'w2', length: 2400, height: 2800, angle: 90, x: 4200, y: 0, thickness: 120 };
const PI = Math.PI;

/* ---- 0. 比例尺 ---- */
ok('SCALE = 0.01（1 世界单位 = 100mm）', SCALE === 0.01, String(SCALE));

/* ---- 1. 墙段中心 / 端点 ---- */
{
  const c0 = wallCenter(A);
  ok('水平墙中心 = 起点 + L/2', c0.x === 2100 && c0.y === 0, `${c0.x},${c0.y}`);
  const c90 = wallCenter(B);
  ok('90° 墙中心沿 +Y 偏移（x 不变）', c90.x === 4200 && c90.y === 1200, `${c90.x},${c90.y}`);
  const e = wallEnds(B);
  ok('90° 墙终点 = 起点 + (0, L)', e[1].x === 4200 && e[1].y === 2400, `${e[1].x},${e[1].y}`);
  ok('端点起点就是墙段 x/y', e[0].x === 4200 && e[0].y === 0, `${e[0].x},${e[0].y}`);
}

/* ---- 2. 空间锚点 ---- */
{
  const a1 = roomAnchor([A]);
  ok('单墙锚点 = 该墙中心（保证 group 单位变换）', a1.x === 2100 && a1.y === 0, `${a1.x},${a1.y}`);
  const a2 = roomAnchor([A, B]);
  ok('L 型锚点 = 端点包围盒中心', a2.x === 2100 && a2.y === 1200, `${a2.x},${a2.y}`);
  const a0 = roomAnchor([]);
  ok('空墙列表锚点回落到原点', a0.x === 0 && a0.y === 0);
}

/* ---- 3. 墙段变换 ---- */
{
  const f1 = wallFrame(A, roomAnchor([A]));
  ok('单墙 → 单位变换（identity）', f1.identity === true && f1.rad === 0 && f1.tx === 0 && f1.tz === 0,
    JSON.stringify(f1));

  const anchor = roomAnchor([A, B]);
  const fA = wallFrame(A, anchor);
  const fB = wallFrame(B, anchor);
  ok('多墙：水平墙只平移不旋转', near(fA.rad, 0) && fA.identity === false, JSON.stringify(fA));
  ok('水平墙平移 = (中心 − 锚点) × SCALE', near(fA.tx, 0) && near(fA.tz, -12), `${fA.tx},${fA.tz}`);
  ok('90° 墙旋转 = −π/2（plan 顺时针 → 世界右手系）', near(fB.rad, -PI / 2), String(fB.rad));
  ok('90° 墙平移 = (21, 0)', near(fB.tx, 21) && near(fB.tz, 0), `${fB.tx},${fB.tz}`);
}

/* ---- 4. 局部 → 世界：方向映射 ---- */
{
  const anchor = roomAnchor([A, B]);
  const fB = wallFrame(B, anchor);
  const o = localToWorld(fB, 0, 0, 0);
  ok('90° 墙局部原点 = 墙中心世界坐标', near(o.x, 21) && near(o.y, 0) && near(o.z, 0), `${o.x},${o.y},${o.z}`);
  const px = localToWorld(fB, 1, 0, 0);
  ok('90° 墙局部 +X → 世界 +Z（沿墙方向）', near(px.x, 21) && near(px.z, 1), `${px.x},${px.z}`);
  const pz = localToWorld(fB, 0, 0, 1);
  ok('90° 墙局部 +Z → 世界 −X（深度朝室内）', near(pz.x, 20) && near(pz.z, 0), `${pz.x},${pz.z}`);

  /* 180° 墙：局部 +X 应指向世界 −X */
  const C = { id: 'w3', length: 3000, height: 2800, angle: 180, x: 0, y: 0 };
  const fC = wallFrame(C, roomAnchor([C]));
  const cx = localToWorld(fC, 1, 0, 0);
  ok('180° 墙局部 +X → 世界 −X', near(cx.x, -1) && near(cx.z, 0), `${cx.x},${cx.z}`);
  /* 单墙 270°（朝 −Y 平面） */
  const D = { id: 'w4', length: 3000, height: 2800, angle: 270, x: 0, y: 0 };
  const fD = wallFrame(D, roomAnchor([D]));
  const dx = localToWorld(fD, 1, 0, 0);
  ok('270° 墙局部 +X → 世界 −Z', near(dx.z, -1), String(dx.z));
}

/* ---- 5. 局部 ↔ 世界 往返 ---- */
{
  const fB = wallFrame(B, roomAnchor([A, B]));
  const w = localToWorld(fB, 3.5, 12.25, -1.5);
  const back = worldToLocal(fB, w.x, w.y, w.z);
  ok('worldToLocal 是 localToWorld 的逆（x/z）', near(back.x, 3.5) && near(back.z, -1.5),
    `${back.x},${back.z}`);
  ok('worldToLocal 保留 y', near(back.y, 12.25), String(back.y));
  const id = { rad: 0, tx: 0, tz: 0, identity: true };
  const same = worldToLocal(id, 1, 2, 3);
  ok('identity 变换下 worldToLocal 原样返回', same.x === 1 && same.y === 2 && same.z === 3);
}

/* ---- 6. 空间包围盒 ---- */
{
  const b1 = spaceBounds([A], { maxDepth: 6, wallT: 1.5 });
  ok('单墙包围盒宽 = 墙长 + 两端墙厚', near(b1.size.x, 45), String(b1.size.x));
  ok('单墙包围盒高 = 净高', near(b1.size.y, 28) && near(b1.center.y, 14), `${b1.size.y}/${b1.center.y}`);
  ok('单墙包围盒深度 = 墙厚 + 柜深', near(b1.size.z, 7.5), String(b1.size.z));
  ok('单墙包围盒 x 居中于 0（与 M2 取景一致）', near(b1.center.x, 0) && near(b1.center.z, 2.25),
    `${b1.center.x},${b1.center.z}`);

  const b2 = spaceBounds([A, B], { maxDepth: 6, wallT: 1.5 });
  ok('L 型包围盒 X 覆盖两面墙', near(b2.min.x, -22.5) && near(b2.max.x, 22.5), `${b2.min.x}..${b2.max.x}`);
  ok('L 型包围盒 Z 覆盖竖墙长度', near(b2.min.z, -13.5) && near(b2.max.z, 13.5), `${b2.min.z}..${b2.max.z}`);
  ok('L 型包围盒中心在空间中部', near(b2.center.x, 0) && near(b2.center.z, 0), `${b2.center.x},${b2.center.z}`);
  ok('L 型包围盒比单墙更宽（取景会拉远）', b2.size.z > b1.size.z, `${b2.size.z} > ${b1.size.z}`);

  const empty = spaceBounds([], {});
  ok('空空间包围盒不产生 NaN', empty.size.x === 0 && empty.size.y === 0);
}

/* ---- 7. 房间内侧法线（多墙取景朝内，避免被另一面实体墙挡住） ---- */
{
  const n1 = inwardNormal([A]);
  ok('单墙内侧法线 = 世界 +Z（柜子正面朝向）', near(n1.x, 0) && near(n1.z, 1), `${n1.x},${n1.z}`);
  const n2 = inwardNormal([A, B]);
  ok('L 型内侧法线指向室内夹角方向（−X/+Z 归一化）',
    near(n2.x, -Math.SQRT1_2, 1e-9) && near(n2.z, Math.SQRT1_2, 1e-9), `${n2.x},${n2.z}`);
  const n3 = inwardNormal([A, B, { id: 'w3', length: 3000, height: 2800, angle: 180, x: 4200, y: 2400 }]);
  ok('U 型内侧法线指向开口方向（−X）', near(n3.x, -1) && near(n3.z, 0), `${n3.x},${n3.z}`);
  const n0 = inwardNormal([]);
  ok('空墙列表法线为零向量（不产生 NaN）', n0.x === 0 && n0.z === 0);
}

/* ---- 8. 退化/脏数据 ---- */
{
  const dirty = { id: 'wx', length: undefined, height: undefined, angle: undefined, x: undefined, y: undefined };
  const c = wallCenter(dirty);
  ok('脏墙段不产生 NaN（缺字段按 0 处理）', c.x === 0 && c.y === 0, `${c.x},${c.y}`);
  const f = wallFrame(dirty, { x: 0, y: 0 });
  ok('脏墙段变换为 identity', f.identity === true, JSON.stringify(f));
}

console.log(log.join('\n'));
const pass = log.filter((x) => x.startsWith('PASS')).length;
const fail = log.filter((x) => x.startsWith('FAIL')).length;
console.log(`\nframe3d => ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
