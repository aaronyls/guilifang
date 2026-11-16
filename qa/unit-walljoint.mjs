/* =============================================================
 * 墙体接头单测（node qa/unit-walljoint.mjs）
 *
 * v3.9 口径（用户 2026-11-16 第二次实测，推翻 v3.8 的「各自缩回」）：
 *   wall.length 仍是**含相交位置**的输入长度（量到对方墙中心线），
 *   但绘制时搭接方要**向外延展「宿主墙厚 / 2」**——
 *   端面正好落在宿主墙的外表面上，视觉上是「一面墙的端头整个贴在另一面墙的侧面上」；
 *   宿主墙不动（T 型里贯穿墙保持整段）。
 *   v3.8 的「各缩回一半」会在角部留下 t×t 的缺口，看起来像两块端面错开一条缝。
 *
 * 接头定义：一条墙的**端点**落在另一条墙的中线上（容差 3mm）且两者不共线。
 *   - 端点落在宿主墙端点上 → L 型转角（mid = false）
 *   - 端点落在宿主墙中段   → T 型接头（mid = true，平面图要标「到两边的距离」）
 *   - 共线续接 → 不算接头，不延展
 *
 * 另含 straightenOntoWall（接墙时把方向拉直到 0°/90°/180°）的单测。
 * ============================================================= */
import {
  wallAttachments, wallJointExtends, wallTJoints, snapToWallNetwork, straightenOntoWall,
} from '../src/core/geometry.js';

const log = [];
const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);

const wall = (id, x, y, len, angle, t = 120) => ({ id, x, y, length: len, angle, thickness: t });
const extendsOf = (walls) => wallJointExtends(walls);
const extOf = (walls, id) => extendsOf(walls).get(id) || { s: 0, e: 0 };

/* ---- 1. L 型转角：两端各延展对方墙厚/2 ---- */
{
  const A = wall('w1', 0, 0, 3000, 0);
  const B = wall('w2', 3000, 0, 2400, 90);
  const t1 = extOf([A, B], 'w1');
  const t2 = extOf([A, B], 'w2');
  ok('L 型：w1 只在接头端（终点）延展 60', t1.s === 0 && t1.e === 60, JSON.stringify(t1));
  ok('L 型：w2 只在接头端（起点）延展 60', t2.s === 60 && t2.e === 0, JSON.stringify(t2));
  ok('绘制长度 = 输入长度 + 60（3060 / 2460）',
    3000 + t1.s + t1.e === 3060 && 2400 + t2.s + t2.e === 2460);

  const att = wallAttachments([A, B]);
  ok('w1 终点记下依附关系（宿主 w2，along=0）',
    !!att.get('w1').e && att.get('w1').e.hostId === 'w2' && att.get('w1').e.along === 0,
    JSON.stringify(att.get('w1').e));
  ok('转角不算中段依附（mid=false）', att.get('w1').e.mid === false);
}

/* ---- 2. T 型接头：只延展搭接方，宿主墙不动 ---- */
{
  const A = wall('w1', 0, 0, 3000, 0);
  const C = wall('w3', 1500, 0, 1200, 90);      // 起点落在 w1 中段
  const t1 = extOf([A, C], 'w1');
  const t3 = extOf([A, C], 'w3');
  ok('T 型：宿主墙 w1 两端都不延展', t1.s === 0 && t1.e === 0, JSON.stringify(t1));
  ok('T 型：搭接方 w3 起点延展 60、终点不动', t3.s === 60 && t3.e === 0, JSON.stringify(t3));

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

/* ---- 4. 共线续接：不算接头、不延展 ---- */
{
  const A = wall('w1', 0, 0, 2000, 0);
  const B = wall('w2', 2000, 0, 1500, 0);
  const t1 = extOf([A, B], 'w1');
  ok('共线首尾相接 → 不延展（w1 端点 0）', t1.s === 0 && t1.e === 0, JSON.stringify(t1));
  ok('共线首尾相接 → 不产生距离标注', wallTJoints([A, B]).length === 0);
}

/* ---- 5. 容差：3mm 内算依附，超出不算 ---- */
{
  const A = wall('w1', 0, 0, 3000, 0);
  const near1 = wall('w2', 1500, 2, 1000, 90);
  ok('端点偏离中线 2mm 仍算依附', extOf([A, near1], 'w2').s === 60);
  const far1 = wall('w3', 1500, 8, 1000, 90);
  ok('端点偏离中线 8mm 不算依附', extOf([A, far1], 'w3').s === 0);
}

/* ---- 6. 不同墙厚：各按宿主的厚度延展 ---- */
{
  const A = wall('w1', 0, 0, 3000, 0, 200);     // 厚 200
  const B = wall('w2', 3000, 0, 2000, 90, 100); // 厚 100
  const t1 = extOf([A, B], 'w1');
  const t2 = extOf([A, B], 'w2');
  ok('厚 200 的墙延展 50（对方 100/2）', t1.e === 50, JSON.stringify(t1));
  ok('厚 100 的墙延展 100（对方 200/2）', t2.s === 100, JSON.stringify(t2));
}

/* ---- 7. 三墙共点（十字 / 三通） ---- */
{
  const A = wall('w1', 0, 0, 3000, 0);
  const B = wall('w2', 3000, 0, 2000, 90);
  const C = wall('w3', 3000, 0, 2000, 270);
  const tA = extOf([A, B, C], 'w1');
  ok('三墙共点：A 只在终点延展 60（不叠加）', tA.e === 60, JSON.stringify(tA));
  ok('三墙共点：B、C 的起点都延展 60',
    extOf([A, B, C], 'w2').s === 60 && extOf([A, B, C], 'w3').s === 60);
}

/* ---- 8. 短墙保护：延展不超过半墙长 ---- */
{
  const A = wall('w1', 0, 0, 100, 0);
  const B = wall('w2', 0, 0, 2000, 90);
  const C = wall('w3', 100, 0, 2000, 270);
  const t = extOf([A, B, C], 'w1');
  ok('100mm 短墙两端延展之和 ≤ 100（不首尾翻折）', t.s + t.e <= 100, JSON.stringify(t));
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
  ok('单墙 → 没有依附', extOf([wall('w1', 0, 0, 3000, 0)], 'w1').s === 0);
  ok('空数组 → 空结果', extendsOf([]).size === 0 && wallTJoints([]).length === 0);
  ok('null → 空结果', extendsOf(null).size === 0 && wallTJoints(null).length === 0);
  ok('数组里有 null 不炸', extendsOf([null, wall('w1', 0, 0, 1000, 0)]).size === 1);
  const dirty = { id: 'wx', x: 'a', y: null, length: 'b', angle: 'c', thickness: undefined };
  const t = extendsOf([wall('w1', 0, 0, 1000, 0), dirty]);
  ok('脏数据不产生 NaN 延展量',
    [...t.values()].every((v) => Number.isFinite(v.s) && Number.isFinite(v.e)), JSON.stringify([...t]));
}

/* ---- 11. 45° 斜接：延展 60 沿斜向（近似贴合，不产生标注） ---- */
{
  const A = wall('w1', 0, 0, 2000, 0);
  const B = wall('w2', 2000, 0, 2000, 45);
  const tB = extOf([A, B], 'w2');
  ok('45° 斜接 → w2 起点延展 60', tB.s === 60, JSON.stringify(tB));
  ok('45° 斜接不算中段依附（转角）', wallTJoints([A, B]).length === 0);
}

/* ---- 12. straightenOntoWall：接墙时拉直 ---- */
{
  const L = [wall('w1', 0, 0, 3000, 0), wall('w2', 3000, 0, 2000, 90)];
  /* 从 (1500,2000) 往 -y 方向接墙，方向歪了 1.6° */
  const s1 = straightenOntoWall(L, 'w1', { x: 1500, y: 2000 }, 268.4);
  ok('歪 1.6° 的垂直接墙 → 拉直到 270°', !!s1 && s1.ang === 270, JSON.stringify(s1));
  ok('拉直后端点仍在宿主中线上（1500, 0）、长 2000',
    !!s1 && s1.x === 1500 && s1.y === 0 && s1.len === 2000, s1 ? `${s1.x},${s1.y}/${s1.len}` : '');
  ok('拉直结果带 d1/d2 与 mid（供 T 型标注）',
    !!s1 && s1.d1 === 1500 && s1.d2 === 1500 && s1.mid === true, JSON.stringify(s1 && { d1: s1.d1, d2: s1.d2 }));
  const s2 = straightenOntoWall(L, 'w1', { x: 1500, y: 2000 }, 271.8);
  ok('偏到另一侧 1.8° 也拉直到 270°', !!s2 && s2.ang === 270, JSON.stringify(s2 && s2.ang));
  ok('偏离 60° 不拉直（允许斜接）', straightenOntoWall(L, 'w1', { x: 1500, y: 2000 }, 230) === null);
  ok('交点在宿主墙外 → 不拉直', straightenOntoWall(L, 'w1', { x: 9000, y: 2000 }, 268.4) === null);
  ok('宿主不存在 → null', straightenOntoWall(L, 'nope', { x: 1500, y: 2000 }, 268.4) === null);
  /* 竖直宿主：水平方向接过去 → 拉直到 90° 的整角 */
  const s3 = straightenOntoWall(L, 'w2', { x: 1200, y: 1000 }, 1.7);
  ok('向竖直墙水平接过去 → 拉直到 0°（与宿主成 90°）',
    !!s3 && s3.ang === 0, JSON.stringify(s3));
  ok('拉直后端点落在竖直墙中线（x=3000）', !!s3 && s3.x === 3000, s3 ? String(s3.x) : '');
}

const fails = log.filter((l) => l.startsWith('FAIL'));
log.forEach((l) => console.log(l));
console.log(`### TALLY PASS=${log.length - fails.length} FAIL=${fails.length}`);
if (fails.length) process.exit(1);
