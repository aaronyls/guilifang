/* =============================================================
 * 墙体接头裁剪单测（node qa/unit-walljoint.mjs）
 *
 * 用户反馈 #1：两面墙在端点相交时不应交叉重叠，要「首尾贴合」。
 * 做法：显示时按「对方墙厚/2」缩回（wallJointTrims），真实长度不变。
 * 这里把垂直 / 共线 / 自由端 / 多墙角 / 极短墙 的裁剪量钉死。
 * ============================================================= */
import { wallJointTrims } from '../src/core/geometry.js';

const log = [];
const ok = (n, c, e = '') => log.push(`${c ? 'PASS' : 'FAIL'} | ${n}${e ? ' | ' + e : ''}`);

const W = (id, len, ang, x, y, t = 120) => ({ id, length: len, angle: ang, x, y, thickness: t });

/* ---- 1. 垂直 L 角：两面墙各缩回对方墙厚的一半 ---- */
{
  const walls = [W('a', 3000, 0, 0, 0), W('b', 2000, 90, 3000, 0)];
  const t = wallJointTrims(walls);
  ok('L 角：水平墙终点缩回 60（对方墙厚/2）', t.get('a').e === 60, JSON.stringify(t.get('a')));
  ok('L 角：竖墙起点缩回 60', t.get('b').s === 60, JSON.stringify(t.get('b')));
  ok('L 角：自由端不裁剪', t.get('a').s === 0 && t.get('b').e === 0);
}

/* ---- 2. 墙厚不同：各按对方墙厚缩回 ---- */
{
  const walls = [W('a', 3000, 0, 0, 0, 120), W('b', 2000, 90, 3000, 0, 240)];
  const t = wallJointTrims(walls);
  ok('薄墙遇厚墙：水平墙缩回 120', t.get('a').e === 120, String(t.get('a').e));
  ok('厚墙遇薄墙：竖墙缩回 60', t.get('b').s === 60, String(t.get('b').s));
}

/* ---- 3. 共线两段：不裁剪（否则一整面长墙会被切出缝） ---- */
{
  const walls = [W('a', 2000, 0, 0, 0), W('b', 1500, 0, 2000, 0)];
  const t = wallJointTrims(walls);
  ok('共线首尾相接：两端都不裁', t.get('a').e === 0 && t.get('b').s === 0,
    JSON.stringify([t.get('a'), t.get('b')]));
}

/* ---- 4. 同向共线（重叠/反向）也不裁 ---- */
{
  const walls = [W('a', 2000, 0, 0, 0), W('b', 800, 180, 2000, 0)];
  const t = wallJointTrims(walls);
  ok('反向共线（180°）也不裁', t.get('a').e === 0 && t.get('b').s === 0);
}

/* ---- 5. 四面闭合房间：每个角两面墙都缩回 60 ---- */
{
  const walls = [
    W('a', 4000, 0, 0, 0), W('b', 3000, 90, 4000, 0),
    W('c', 4000, 180, 4000, 3000), W('d', 3000, 270, 0, 3000),
  ];
  const t = wallJointTrims(walls);
  const all = ['a', 'b', 'c', 'd'].every((k) => t.get(k).s === 60 && t.get(k).e === 60);
  ok('四面闭合房间：四角全缩回 60', all, JSON.stringify([...t.entries()]));
}

/* ---- 6. 极短墙保护：缩回总量不超过墙长八成 ---- */
{
  const walls = [W('a', 3000, 0, 0, 0), W('b', 100, 90, 3000, 0), W('c', 3000, 90, 3000, 0)];
  const t = wallJointTrims(walls);
  const mid = t.get('b');
  ok('极短墙两端缩回之和 ≤ 80% 墙长', mid.s + mid.e <= 80, JSON.stringify(mid));
  ok('极短墙不会被裁没（仍保留可绘制长度）', mid.s + mid.e < 100, String(mid.s + mid.e));
}

/* ---- 7. 脏数据 / 空输入 ---- */
{
  const t0 = wallJointTrims([]);
  ok('空墙列表返回空 Map', t0 instanceof Map && t0.size === 0);
  const t1 = wallJointTrims([{ id: 'x', length: undefined, angle: undefined, x: undefined, y: undefined }]);
  ok('脏墙段不产生 NaN', t1.get('x').s === 0 && t1.get('x').e === 0);
  const t2 = wallJointTrims([W('a', 3000, 45, 0, 0), W('b', 2000, 135, 3000 * Math.cos(Math.PI / 4), 3000 * Math.sin(Math.PI / 4))]);
  ok('45° 斜接同样按对方墙厚/2 缩回', t2.get('a').e === 60 && t2.get('b').s === 60,
    JSON.stringify([t2.get('a'), t2.get('b')]));
}

console.log(log.join('\n'));
const pass = log.filter((x) => x.startsWith('PASS')).length;
const fail = log.filter((x) => x.startsWith('FAIL')).length;
console.log(`\nwalljoint => ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
