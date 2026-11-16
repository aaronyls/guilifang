/* =============================================================
 * 墙体接头单测（node qa/unit-walljoint.mjs）
 *
 * v3.7 起口径变了（用户实测反馈）：
 *   以前 = 两端各缩回「对方墙厚/2」，画出来的墙比输入长度短；
 *   现在 = **墙按输入长度整段画满，交合处补一个「墙柱」**
 *          （每面墙在接头端各向外延伸 墙厚/2、宽 墙厚）。
 * 两面等厚墙 90° 相交时，这两段并集正好是「墙厚 × 墙厚」的方柱
 * （10cm 墙 → 10×10cm 柱），和工地现场一致。
 *
 * 这里钉死「哪些端点算接头」：端点重合（≤2mm）且不共线。
 * ============================================================= */
import { wallJoints, wallJointEnds } from '../src/core/geometry.js';

const log = [];
const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);

const wall = (id, x, y, len, angle, t = 120) => ({ id, x, y, length: len, angle, thickness: t });

/* ---- 1. 90° L 型：一个接头，两端各一段柱 ---- */
{
  const A = wall('w1', 0, 0, 3000, 0);
  const B = wall('w2', 3000, 0, 2400, 90);
  const js = wallJoints([A, B]);
  ok('L 型两面墙 → 1 个接头', js.length === 1, `n=${js.length}`);
  ok('接头位置 = 两墙共用端点 (3000, 0)', !!js[0] && js[0].x === 3000 && js[0].y === 0,
    js[0] ? `${js[0].x},${js[0].y}` : '');
  ok('接头记录 2 个墙端', !!js[0] && js[0].ends.length === 2, js[0] ? String(js[0].ends.length) : '');
  ok('接头墙厚取两墙最大值', !!js[0] && js[0].t === 120, js[0] ? String(js[0].t) : '');
  const ends = wallJointEnds([A, B], 'w1');
  ok('w1 的终点是接头、起点不是', !!ends.e && !ends.s, JSON.stringify({ s: !!ends.s, e: !!ends.e }));
  const ends2 = wallJointEnds([A, B], 'w2');
  ok('w2 的起点是接头、终点不是', !!ends2.s && !ends2.e, JSON.stringify({ s: !!ends2.s, e: !!ends2.e }));
}

/* ---- 2. 共线续接：不补柱（一面长墙拆两段而已） ---- */
{
  const A = wall('w1', 0, 0, 2000, 0);
  const B = wall('w2', 2000, 0, 1500, 0);
  ok('共线首尾相接 → 不产生墙柱', wallJoints([A, B]).length === 0, `n=${wallJoints([A, B]).length}`);
}

/* ---- 3. 端点不重合：没有接头 ---- */
{
  const A = wall('w1', 0, 0, 3000, 0);
  const B = wall('w2', 3000, 500, 2000, 90);
  ok('端点相距 500mm → 不算接头', wallJoints([A, B]).length === 0);
}

/* ---- 4. 2mm 容差 ---- */
{
  const A = wall('w1', 0, 0, 3000, 0);
  const B = wall('w2', 3001.5, 0, 2000, 90);
  ok('端点相差 1.5mm 仍算接头（容差 2mm）', wallJoints([A, B]).length === 1);
  const C = wall('w3', 3003, 0, 2000, 90);
  ok('端点相差 3mm 不算接头', wallJoints([A, C]).length === 0);
}

/* ---- 5. 三面墙共点：一个接头、三端 ---- */
{
  const A = wall('w1', 0, 0, 3000, 0);
  const B = wall('w2', 3000, 0, 2000, 90);
  const C = wall('w3', 3000, 0, 2000, 180);
  const js = wallJoints([A, B, C]);
  ok('三面墙共点 → 1 个接头（不是 3 个）', js.length === 1, `n=${js.length}`);
  ok('该接头记录 3 个墙端', !!js[0] && js[0].ends.length === 3, js[0] ? String(js[0].ends.length) : '');
}

/* ---- 6. 不同墙厚：柱按最大墙厚 ---- */
{
  const A = wall('w1', 0, 0, 3000, 0, 200);
  const B = wall('w2', 3000, 0, 2000, 90, 100);
  const js = wallJoints([A, B]);
  ok('厚度 200 / 100 → 接头 t = 200', !!js[0] && js[0].t === 200, js[0] ? String(js[0].t) : '');
}

/* ---- 7. 单墙 / 空数据 / 脏数据 ---- */
{
  ok('单墙 → 没有接头', wallJoints([wall('w1', 0, 0, 3000, 0)]).length === 0);
  ok('空数组 → 空结果', wallJoints([]).length === 0);
  ok('null → 空结果', wallJoints(null).length === 0);
  ok('数组里有 null 不炸', wallJoints([null, wall('w1', 0, 0, 1000, 0)]).length === 0);
  const dirty = { id: 'wx', x: 'a', y: null, length: 'b', angle: 'c', thickness: undefined };
  const js = wallJoints([wall('w1', 0, 0, 1000, 0), dirty]);
  ok('脏数据不产生 NaN 坐标', js.every((j) => Number.isFinite(j.x) && Number.isFinite(j.y)), JSON.stringify(js));
}

/* ---- 8. 45° 斜接同样算接头 ---- */
{
  const A = wall('w1', 0, 0, 2000, 0);
  const B = wall('w2', 2000, 0, 2000, 45);
  ok('45° 斜接 → 算接头（非共线）', wallJoints([A, B]).length === 1);
}

const fails = log.filter((l) => l.startsWith('FAIL'));
log.forEach((l) => console.log(l));
console.log(`### TALLY PASS=${log.length - fails.length} FAIL=${fails.length}`);
if (fails.length) process.exit(1);
