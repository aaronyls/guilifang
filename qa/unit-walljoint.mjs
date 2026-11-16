/* =============================================================
 * 墙体接头单测（node qa/unit-walljoint.mjs）
 *
 * v3.8 口径（用户 2026-11-16 确认，推翻 v3.7 的「墙柱」方案）：
 *   wall.length 是**含相交位置**的输入长度（量到对方墙中心线）；
 *   显示时每条墙在接头端缩回「宿主墙厚 / 2」→ 两面墙**边缘相互贴合**，
 *   既不交叉重叠，也不需要额外的墙柱。
 *
 * 接头定义：一条墙的**端点**落在另一条墙的中线上（容差 3mm）且两者不共线。
 *   - 端点落在宿主墙端点上 → L 型转角（mid = false）
 *   - 端点落在宿主墙中段   → T 型接头（mid = true，平面图要标「到两边的距离」）
 *   - 共线续接 → 不算接头，不裁
 * ============================================================= */
import { wallAttachments, wallJointTrims, wallTJoints, snapToWallNetwork } from '../src/core/geometry.js';

const log = [];
const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);

const wall = (id, x, y, len, angle, t = 120) => ({ id, x, y, length: len, angle, thickness: t });
const trims = (walls) => wallJointTrims(walls);
const trimOf = (walls, id) => trims(walls).get(id) || { s: 0, e: 0 };

/* ---- 1. L 型转角：两端各缩回对方墙厚/2 ---- */
{
  const A = wall('w1', 0, 0, 3000, 0);
  const B = wall('w2', 3000, 0, 2400, 90);
  const t1 = trimOf([A, B], 'w1');
  const t2 = trimOf([A, B], 'w2');
  ok('L 型：w1 只在接头端（终点）缩回 60', t1.s === 0 && t1.e === 60, JSON.stringify(t1));
  ok('L 型：w2 只在接头端（起点）缩回 60', t2.s === 60 && t2.e === 0, JSON.stringify(t2));
  ok('可见长度 = 输入长度 − 60（2940 / 2340）',
    3000 - t1.s - t1.e === 2940 && 2400 - t2.s - t2.e === 2340);

  const att = wallAttachments([A, B]);
  ok('w1 终点记下依附关系（宿主 w2，along=0）',
    !!att.get('w1').e && att.get('w1').e.hostId === 'w2' && att.get('w1').e.along === 0,
    JSON.stringify(att.get('w1').e));
  ok('转角不算中段依附（mid=false）', att.get('w1').e.mid === false);
}

/* ---- 2. T 型接头：只裁搭接方，宿主墙不裁 ---- */
{
  const A = wall('w1', 0, 0, 3000, 0);
  const C = wall('w3', 1500, 0, 1200, 90);      // 起点落在 w1 中段
  const t1 = trimOf([A, C], 'w1');
  const t3 = trimOf([A, C], 'w3');
  ok('T 型：宿主墙 w1 两端都不裁', t1.s === 0 && t1.e === 0, JSON.stringify(t1));
  ok('T 型：搭接方 w3 起点缩回 60、终点不动', t3.s === 60 && t3.e === 0, JSON.stringify(t3));

  const marks = wallTJoints([A, C]);
  ok('T 型产生 1 个距离标注点', marks.length === 1, `n=${marks.length}`);
  ok('标注 d1=1500 / d2=1500（到宿主两端的距离）',
    !!marks[0] && marks[0].d1 === 1500 && marks[0].d2 === 1500,
    marks[0] ? `${marks[0].d1}/${marks[0].d2}` : '');
  ok('标注带上宿主墙角度（0°）与墙厚（120）',
    !!marks[0] && marks[0].hostAngle === 0 && marks[0].t === 120,
    marks[0] ? `${marks[0].hostAngle}/${marks[0].t}` : '');
}

/* ---- 3. 偏心 T 型：两端距离不等 ---- */
{
  const A = wall('w1', 0, 0, 4000, 0);
  const C = wall('w3', 1200, 0, 900, 270);      // 起点在 w1 上 x=1200 处
  const m = wallTJoints([A, C])[0];
  ok('偏心 T 型：d1=1200 / d2=2800', !!m && m.d1 === 1200 && m.d2 === 2800,
    m ? `${m.d1}/${m.d2}` : '');
}

/* ---- 4. 共线续接：不算接头、不裁 ---- */
{
  const A = wall('w1', 0, 0, 2000, 0);
  const B = wall('w2', 2000, 0, 1500, 0);
  const t1 = trimOf([A, B], 'w1');
  ok('共线首尾相接 → 不裁（w1 端点缩回 0）', t1.s === 0 && t1.e === 0, JSON.stringify(t1));
  ok('共线首尾相接 → 不产生距离标注', wallTJoints([A, B]).length === 0);
}

/* ---- 5. 容差：3mm 内算依附，超出不算 ---- */
{
  const A = wall('w1', 0, 0, 3000, 0);
  const near1 = wall('w2', 1500, 2, 1000, 90);
  ok('端点偏离中线 2mm 仍算依附', trimOf([A, near1], 'w2').s === 60);
  const far1 = wall('w3', 1500, 8, 1000, 90);
  ok('端点偏离中线 8mm 不算依附', trimOf([A, far1], 'w3').s === 0);
}

/* ---- 6. 不同墙厚：各按宿主的厚度裁 ---- */
{
  const A = wall('w1', 0, 0, 3000, 0, 200);     // 厚 200
  const B = wall('w2', 3000, 0, 2000, 90, 100); // 厚 100
  const t1 = trimOf([A, B], 'w1');
  const t2 = trimOf([A, B], 'w2');
  ok('厚 200 的墙在接头端缩回 50（对方 100/2）', t1.e === 50, JSON.stringify(t1));
  ok('厚 100 的墙在接头端缩回 100（对方 200/2）', t2.s === 100, JSON.stringify(t2));
}

/* ---- 7. 三墙共点（十字 / 三通） ---- */
{
  const A = wall('w1', 0, 0, 3000, 0);
  const B = wall('w2', 3000, 0, 2000, 90);
  const C = wall('w3', 3000, 0, 2000, 270);
  const tA = trimOf([A, B, C], 'w1');
  ok('三墙共点：A 只在终点缩回 60（不是 120）', tA.e === 60, JSON.stringify(tA));
  ok('三墙共点：B、C 的起点都缩回 60',
    trimOf([A, B, C], 'w2').s === 60 && trimOf([A, B, C], 'w3').s === 60);
}

/* ---- 8. 短墙保护：两端缩回不超过墙长八成 ---- */
{
  const A = wall('w1', 0, 0, 100, 0);
  const B = wall('w2', 0, 0, 2000, 90);
  const C = wall('w3', 100, 0, 2000, 270);
  const t = trimOf([A, B, C], 'w1');
  ok('100mm 短墙两端缩回之和 ≤ 80（墙不会被裁没）', t.s + t.e <= 80, JSON.stringify(t));
}

/* ---- 9. 吸附：墙中线任意位置 / 端点优先 ---- */
{
  const A = wall('w1', 0, 0, 3000, 0);
  const mid = snapToWallNetwork([A], { x: 1520, y: 80 });
  ok('中段附近 → 吸附到中线（y=0）且记下 d1/d2',
    !!mid && mid.kind === 'line' && mid.y === 0 && mid.d1 === 1520 && mid.d2 === 1480,
    JSON.stringify(mid));
  const end = snapToWallNetwork([A], { x: 2985, y: 40 });
  ok('端点附近 → 优先吸附到端点（kind=end）',
    !!end && end.kind === 'end' && end.x === 3000 && end.y === 0, JSON.stringify(end));
  ok('远离所有墙 → 不吸附', snapToWallNetwork([A], { x: 1500, y: 900 }) === null);
  ok('excludeWallId 能排除自身（拖动时不吸自己）',
    snapToWallNetwork([A], { x: 1520, y: 80 }, { excludeWallId: 'w1' }) === null);
}

/* ---- 10. 单墙 / 空数据 / 脏数据 ---- */
{
  ok('单墙 → 没有依附', trimOf([wall('w1', 0, 0, 3000, 0)], 'w1').s === 0);
  ok('空数组 → 空结果', trims([]).size === 0 && wallTJoints([]).length === 0);
  ok('null → 空结果', trims(null).size === 0 && wallTJoints(null).length === 0);
  ok('数组里有 null 不炸', trims([null, wall('w1', 0, 0, 1000, 0)]).size === 1);
  const dirty = { id: 'wx', x: 'a', y: null, length: 'b', angle: 'c', thickness: undefined };
  const t = trims([wall('w1', 0, 0, 1000, 0), dirty]);
  ok('脏数据不产生 NaN 缩回量',
    [...t.values()].every((v) => Number.isFinite(v.s) && Number.isFinite(v.e)), JSON.stringify([...t]));
}

/* ---- 11. 45° 斜接：按宿主墙厚/2 裁，位置沿斜边 ---- */
{
  const A = wall('w1', 0, 0, 2000, 0);
  const B = wall('w2', 2000, 0, 2000, 45);
  const tB = trimOf([A, B], 'w2');
  ok('45° 斜接 → w2 起点缩回 60', tB.s === 60, JSON.stringify(tB));
  ok('45° 斜接不算中段依附（转角）', wallTJoints([A, B]).length === 0);
}

const fails = log.filter((l) => l.startsWith('FAIL'));
log.forEach((l) => console.log(l));
console.log(`### TALLY PASS=${log.length - fails.length} FAIL=${fails.length}`);
if (fails.length) process.exit(1);
