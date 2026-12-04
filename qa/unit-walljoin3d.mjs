/* =============================================================
 * 3D 墙身接头延展单测（node qa/unit-walljoin3d.mjs）
 *
 * 背景（用户 2026-12-04 实测）：350 的隔墙端头停在宿主内表面附近，
 * **2D 里严丝合缝，3D 里整体错开半个墙厚**。
 *
 * 根因是 2D / 3D 的墙带口径本来就不同：
 *   - 2D：墙带以中心线为轴对称（宽 = 墙厚），端头落在墙带任意位置都像齐平
 *   - 3D：墙身整个压在中心线一侧（z ∈ [-t, 0]），端头没越过宿主中线就漏一条真缝（0~t）
 * 所以 3D 必须放宽判定（端点在宿主墙带内即算接头）并延展到**盖住宿主整条墙带**。
 *
 * 本单测不看延展数值本身，而是把「两段墙身的多边形」真的画出来扫描——
 * 断言接头处没有内凹空洞（也就是没有可见缝）。
 * ============================================================= */
import { wallJoinExtends3d, wallJointExtends } from '../src/core/geometry.js';

const log = [];
const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);
const wall = (id, x, y, len, angle, t = 120) => ({ id, x, y, length: len, angle, thickness: t });

/* ---------- 墙身多边形（与 Canvas3D 完全同口径） ---------- */
function bodyPoly(w, extS = 0, extE = 0) {
  const a = ((Number(w.angle) || 0) * Math.PI) / 180;
  const L = Math.max(0, Number(w.length) || 0);
  const t = Math.max(0, Number(w.thickness) || 120);
  const c = { x: w.x + (L / 2) * Math.cos(a), y: w.y + (L / 2) * Math.sin(a) };
  const u = { x: Math.cos(a), y: Math.sin(a) };
  const n = { x: Math.sin(a), y: -Math.cos(a) };
  const p = (s, d) => ({ x: c.x + u.x * s + n.x * d, y: c.y + u.y * s + n.y * d });
  return [p(-L / 2 - extS, 0), p(L / 2 + extE, 0), p(L / 2 + extE, t), p(-L / 2 - extS, t)];
}
function bandPoly(w, es = 0, ee = 0) {
  const a = ((Number(w.angle) || 0) * Math.PI) / 180;
  const L = Math.max(0, Number(w.length) || 0);
  const t = Math.max(0, Number(w.thickness) || 120);
  const c = { x: w.x + (L / 2) * Math.cos(a), y: w.y + (L / 2) * Math.sin(a) };
  const u = { x: Math.cos(a), y: Math.sin(a) };
  const n = { x: Math.sin(a), y: -Math.cos(a) };
  const p = (s, d) => ({ x: c.x + u.x * s + n.x * d, y: c.y + u.y * s + n.y * d });
  return [p(-L / 2 - es, -t / 2), p(L / 2 + ee, -t / 2), p(L / 2 + ee, t / 2), p(-L / 2 - es, t / 2)];
}
function inPoly(pt, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}
/** 沿线段扫描，返回「两端都有实体、中间空」的最长内凹缝隙（mm）—— 可见缝 */
function innerGap(polys, a, b, step = 0.5) {
  const n = Math.max(2, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / step));
  const hit = [];
  for (let i = 0; i <= n; i++) {
    const q = { x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n };
    hit.push(polys.some((p) => inPoly(q, p)));
  }
  let best = 0, i = 0;
  while (i <= n) {
    if (!hit[i]) {
      let j = i;
      while (j <= n && !hit[j]) j++;
      if (i > 0 && j <= n) best = Math.max(best, (Math.hypot(b.x - a.x, b.y - a.y) * (j - i)) / n);
      i = j;
    } else i++;
  }
  return Math.round(best * 10) / 10;
}
/** 扫描线：沿隔墙自身法线、穿过墙身中深处，横跨接头 */
function scanLine(stub, mid = 60) {
  const a = ((Number(stub.angle) || 0) * Math.PI) / 180;
  const L = Number(stub.length) || 0;
  const c = { x: stub.x + (L / 2) * Math.cos(a), y: stub.y + (L / 2) * Math.sin(a) };
  const n = { x: Math.sin(a), y: -Math.cos(a) };
  const o = { x: c.x + n.x * mid, y: c.y + n.y * mid };
  return [{ x: o.x - 300, y: o.y }, { x: o.x + 400, y: o.y }];
}
const gap3d = (walls, stubId) => {
  const ext = wallJoinExtends3d(walls);
  const ex = ext.get(stubId) || { s: 0, e: 0 };
  const stub = walls.find((w) => w.id === stubId);
  const [a, b] = scanLine(stub, 60);
  const polys = walls.map((w) => (w.id === stubId
    ? bodyPoly(w, ex.s, ex.e)
    : bodyPoly(w, (ext.get(w.id) || { s: 0, e: 0 }).s, (ext.get(w.id) || { s: 0, e: 0 }).e)));
  return innerGap(polys, a, b);
};
const gap2d = (walls, stubId) => {
  const ext = wallJointExtends(walls);
  const stub = walls.find((w) => w.id === stubId);
  const [a, b] = scanLine(stub, 60);
  const polys = walls.map((w) => {
    const ex = ext.get(w.id) || { s: 0, e: 0 };
    return bandPoly(w, ex.s, ex.e);
  });
  return innerGap(polys, a, b);
};
const extOf = (walls, id) => wallJoinExtends3d(walls).get(id) || { s: 0, e: 0 };

/* 宿主：竖直墙 5（x=1486，120 厚，墙身在中线右侧 x∈[1486,1606]） */
const HOST = wall('w5', 1486, 0, 1270, 90);

/* ---------- 1. 老朋友：端点精确落在宿主中线上（M8 口径不能变） ---------- */
{
  const S = wall('w8', 1486 - 350, 900, 350, 0);        // 起点 1136 → 终点 1486
  const e = extOf([HOST, S], 'w8');
  ok('G1.1 端点落在中线 → 3D 延展整厚 120（= M8 既有口径）', e.e === 120 && e.s === 0, JSON.stringify(e));
  ok('G1.2 该情形无可见缝', gap3d([HOST, S], 'w8') === 0);
  const h = extOf([HOST, S], 'w5');
  ok('G1.3 T 型：宿主墙两端都不延展', h.s === 0 && h.e === 0, JSON.stringify(h));
  const j2 = wallJointExtends([HOST, S]).get('w8');
  ok('G1.4 2D 口径仍是半厚 60（两套口径不混用）', j2.e === 60, JSON.stringify(j2));
}

/* ---------- 2. 用户实测：端点停在宿主内表面附近（2D 齐平 / 3D 漏缝） ---------- */
[
  { short: 30, want: 150 },
  { short: 60, want: 180 },       // 停在 2D 墙带外缘 —— 正是用户看到的「错开半个墙厚」
].forEach(({ short, want }) => {
  const S = wall('w8', 1486 - short - 350, 900, 350, 0);
  const e = extOf([HOST, S], 'w8');
  const g2 = gap2d([HOST, S], 'w8');
  const g3 = gap3d([HOST, S], 'w8');
  ok(`G2 端点离中线 ${short}mm：2D 本来就没缝`, g2 === 0, `2D缝=${g2}`);
  ok(`G2 端点离中线 ${short}mm：3D 延展到宿主外表面（${want}）`, e.e === want, JSON.stringify(e));
  ok(`G2 端点离中线 ${short}mm：3D 缝被补上（0）`, g3 === 0, `3D缝=${g3}`);
});

/* ---------- 3. 端点已越过中线（伸进墙体 40） ---------- */
{
  const S = wall('w8', 1526 - 350, 900, 350, 0);
  const e = extOf([HOST, S], 'w8');
  ok('G3.1 端点伸进墙体 40mm → 延展 80（仍盖满墙带）', e.e === 80, JSON.stringify(e));
  ok('G3.2 无可见缝、也不外露墙头', gap3d([HOST, S], 'w8') === 0);
}

/* ---------- 4. L 型转角：端点接在宿主末端 ---------- */
{
  const S = wall('w8', 1486 - 350, 1270, 350, 0);
  const e = extOf([HOST, S], 'w8');
  ok('G4.1 L 角：隔墙延展 120', e.e === 120, JSON.stringify(e));
  ok('G4.2 L 角无可见缝', gap3d([HOST, S], 'w8') === 0);
  /* 宿主这一侧要不要延展，取决于两面墙的墙身是否已经叠在同一个象限里：
   * 本例宿主墙身（x≥1486）与隔墙墙身（y∈[1150,1270]）在角部本来就重叠，没有 t×t 缺口，
   * 所以宿主不延展是正确的（延展反而会多出一块）。真正的判据是「接头处有没有缝」。 */
  const h = extOf([HOST, S], 'w5');
  ok('G4.3 L 角：宿主墙身已与隔墙叠住 → 不必延展（无缺口）',
    h.e === 0 && gap3d([HOST, S], 'w8') === 0, JSON.stringify(h));
}

/* ---------- 5. 宿主加厚 200：端点离中线 90 也在墙带内 ---------- */
{
  const H2 = wall('w5', 1486, 0, 1270, 90, 200);
  const S = wall('w8', 1486 - 90 - 350, 900, 350, 0);
  const e = extOf([H2, S], 'w8');
  ok('G5.1 厚墙：端点离中线 90 仍判定为接头', e.e > 0, JSON.stringify(e));
  ok('G5.2 厚墙：无可见缝', gap3d([H2, S], 'w8') === 0);
}

/* ---------- 6. 极短墙（40）也不会被夹断 ---------- */
{
  const S = wall('w8', 1486 - 60 - 40, 900, 40, 0);
  const e = extOf([HOST, S], 'w8');
  ok('G6.1 40mm 短墙延展量夹到「够得着宿主」（≤ 宿主墙厚 120）', e.e > 0 && e.e <= 120, JSON.stringify(e));
  ok('G6.2 40mm 短墙也无可见缝', gap3d([HOST, S], 'w8') === 0);
}

/* ---------- 7. 不该延展的情形 ---------- */
{
  const S = wall('w8', 1486 - 120 - 350, 900, 350, 0);   // 离中线 120 = 整厚，已在墙带外
  const e = extOf([HOST, S], 'w8');
  ok('G7.1 端点已在墙带外（离中线 120）→ 不延展（2D 也看得见那条缝）', e.e === 0, JSON.stringify(e));
  ok('G7.2 此时 2D 同样留缝（说明不是 3D 独有的问题）', gap2d([HOST, S], 'w8') > 0);

  /* 共线续接：两段在同一条线上，延展会互相插进去 */
  const A = wall('a', 0, 0, 2000, 0);
  const B = wall('b', 2000, 0, 2000, 0);
  const ea = extOf([A, B], 'a');
  const eb = extOf([A, B], 'b');
  ok('G7.3 共线续接不延展（避免 z-fighting）',
    ea.s === 0 && ea.e === 0 && eb.s === 0 && eb.e === 0, JSON.stringify({ ea, eb }));

  /* 隔墙反向绘制（角度 180）—— 墙身质量在另一侧，也要闭合 */
  const R = wall('w8', 1486 - 60, 900, 350, 180);
  ok('G7.4 反向绘制的隔墙同样闭合', gap3d([HOST, R], 'w8') === 0);
}

const fails = log.filter((l) => l.startsWith('FAIL'));
log.forEach((l) => console.log(l));
console.log(`### TALLY PASS=${log.length - fails.length} FAIL=${fails.length}`);
if (fails.length) process.exit(1);
