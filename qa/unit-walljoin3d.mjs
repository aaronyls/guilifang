/* =============================================================
 * 3D 墙身接头单测（node qa/unit-walljoin3d.mjs）
 *
 * 两次用户实测推动的口径：
 *   M11（2026-12-04）：350 隔墙端头停在宿主内表面附近时，2D 齐平、3D 错开半个墙厚
 *                      → 判定放宽到「端点在宿主墙带内」，不再要求精确压在中线。
 *   M12（2026-12-04）：斜墙接不齐，还把相邻正交墙拉长、墙头凸出
 *                      → 端面改成**沿宿主外表面斜接切割**（方头端面在斜角下必然一边漏缝一边凸出）。
 *
 * 本单测不看延展数值本身，而是拿墙身**平面四边形**做几何断言：
 *   ① 端边两个角点必须落在宿主**外表面**上（既不漏缝、也不越出）
 *   ② 墙身任何点都不许超出宿主外表面（不凸出）
 *   ③ 斜墙在场时，正交墙的延展量仍是整厚 t（不被斜墙的投影带偏）
 * ============================================================= */
import { wallJoinSolids, wallJoinExtends3d, wallJointExtends } from '../src/core/geometry.js';

const log = [];
const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);
const wall = (id, x, y, len, angle, t = 120) => ({ id, x, y, length: len, angle, thickness: t });
const r1 = (v) => Math.round(v * 10) / 10;
const extOf = (walls, id) => wallJoinExtends3d(walls).get(id) || { s: 0, e: 0 };

/* 墙身四边形（局部 [s,d]）→ 平面坐标点列 */
function quadWorld(w, quad) {
  const a = ((Number(w.angle) || 0) * Math.PI) / 180;
  const L = Math.max(0, Number(w.length) || 0);
  const c = { x: w.x + (L / 2) * Math.cos(a), y: w.y + (L / 2) * Math.sin(a) };
  const u = { x: Math.cos(a), y: Math.sin(a) };
  const n = { x: Math.sin(a), y: -Math.cos(a) };
  return quad.map(([s, d]) => ({ x: c.x + u.x * s + n.x * d, y: c.y + u.y * s + n.y * d }));
}
/* 点到某面墙的「法向坐标」：0 = 中线，t = 外表面（墙身受重一侧） */
function depthOn(p, h) {
  const ha = ((Number(h.angle) || 0) * Math.PI) / 180;
  const hn = { x: Math.sin(ha), y: -Math.cos(ha) };
  return (p.x - (Number(h.x) || 0)) * hn.x + (p.y - (Number(h.y) || 0)) * hn.y;
}
const maxDepth = (pts, h) => Math.max(...pts.map((p) => depthOn(p, h)));
const minDepth = (pts, h) => Math.min(...pts.map((p) => depthOn(p, h)));

/* 端边的两个角点：起点 = quad[0] + quad[3]，终点 = quad[1] + quad[2] */
const startEdge = (w, quad) => quadWorld(w, [quad[0], quad[3]]);
const endEdge = (w, quad) => quadWorld(w, [quad[1], quad[2]]);

/* 宿主：竖直墙 5（x=1486，120 厚，墙身在中线右侧 x ∈ [1486, 1606]） */
const HOST = wall('w5', 1486, 0, 1270, 90);

/* ---------- 1. 老朋友：端点精确落在宿主中线上（M8 口径不能变） ---------- */
{
  const S = wall('w8', 1486 - 350, 900, 350, 0);        // 起点 1136 → 终点 1486
  const q = wallJoinSolids([HOST, S]).get('w8').quad;
  const e = extOf([HOST, S], 'w8');
  ok('G1.1 端点落在中线 → 外延整厚 120（= M8 既有口径）', e.e === 120 && e.s === 0, JSON.stringify(e));
  ok('G1.2 端边两角都贴到宿主外表面（x=1606）',
    endEdge(S, q).every((p) => Math.abs(p.x - 1606) <= 0.6), JSON.stringify(endEdge(S, q).map((p) => r1(p.x))));
  ok('G1.3 墙身不越出宿主外表面', maxDepth(quadWorld(S, q), HOST) <= 120.6);
  const h = extOf([HOST, S], 'w5');
  ok('G1.4 T 型：宿主墙两端都不延展', h.s === 0 && h.e === 0, JSON.stringify(h));
  const j2 = wallJointExtends([HOST, S]).get('w8');
  ok('G1.5 2D 口径仍是半厚 60（两套口径不混用）', j2.e === 60, JSON.stringify(j2));
}

/* ---------- 2. 用户实测：端头停在宿主内表面附近（2D 齐平 / 3D 漏缝） ---------- */
[30, 60].forEach((short) => {
  const S = wall('w8', 1486 - short - 350, 900, 350, 0);
  const q = wallJoinSolids([HOST, S]).get('w8').quad;
  ok(`G2.${short} 端头离中线 ${short}mm → 端边仍贴到外表面 x=1606`,
    endEdge(S, q).every((p) => Math.abs(p.x - 1606) <= 0.6),
    JSON.stringify({ ext: extOf([HOST, S], 'w8'), xs: endEdge(S, q).map((p) => r1(p.x)) }));
});

/* ---------- 3. 端头越过中线（伸进墙体 40） ---------- */
{
  const S = wall('w8', 1526 - 350, 900, 350, 0);
  const q = wallJoinSolids([HOST, S]).get('w8').quad;
  ok('G3.1 端头伸进墙体 40mm → 端边仍在外表面上（不穿透、不凸出）',
    endEdge(S, q).every((p) => Math.abs(p.x - 1606) <= 0.6), JSON.stringify(endEdge(S, q).map((p) => r1(p.x))));
}

/* ---------- 4. L 角（正交） ---------- */
{
  const S = wall('w8', 1486 - 350, 1270, 350, 0);
  const sol = wallJoinSolids([HOST, S]);
  ok('G4.1 L 角：隔墙端边贴外表面', endEdge(S, sol.get('w8').quad).every((p) => Math.abs(p.x - 1606) <= 0.6));
  /* 宿主墙身本来就盖住了隔墙整条墙带（y ∈ [1150,1270]）→ 它只需保持原样，
   * 绝不能被「切到远面」反过来削短（那会让墙头退进去，看着像错开）。 */
  const hEdge = endEdge(HOST, sol.get('w5').quad);
  ok('G4.2 L 角：宿主端头不被削短（仍在自己的末端 y=1270）',
    hEdge.every((p) => Math.abs(p.y - 1270) <= 0.6), JSON.stringify(hEdge.map((p) => r1(p.y))));
  ok('G4.3 L 角：宿主墙身已覆盖隔墙整条墙带（相对隔墙 d ≥ 120）',
    maxDepth(quadWorld(HOST, sol.get('w5').quad), S) >= 119.4,
    String(r1(maxDepth(quadWorld(HOST, sol.get('w5').quad), S))));
}

/* ---------- 5. 斜墙（M12 核心）：45° 接在 L 角 ---------- */
{
  /* 45° 斜墙：从 (661,2095) 走到宿主末端 (1486,1270) */
  const D = wall('w9', 661, 2095, 1167, 315);
  const q = wallJoinSolids([HOST, D]).get('w9').quad;
  const edge = endEdge(D, q);
  ok('G5.1 45° 斜墙：端边两角都落在宿主外表面（x=1606）',
    edge.every((p) => Math.abs(p.x - 1606) <= 0.6), JSON.stringify(edge.map((p) => r1(p.x))));
  ok('G5.2 45° 斜墙：端边是斜的（两侧沿墙坐标相差 ≈ 墙厚 120）',
    Math.abs(q[1][0] - q[2][0]) > 100, JSON.stringify({ s0: r1(q[1][0]), s1: r1(q[2][0]) }));
  ok('G5.3 45° 斜墙：墙身不越出宿主外表面',
    maxDepth(quadWorld(D, q), HOST) <= 120.6, String(r1(maxDepth(quadWorld(D, q), HOST))));
  ok('G5.4 45° 斜墙：端边没缩进宿主墙带内（不漏缝）',
    minDepth(edge, HOST) >= 119.4, String(r1(minDepth(edge, HOST))));
}

/* ---------- 6. 斜墙在场时，正交墙的延展量不被带偏（「墙体凸出」的直接原因） ---------- */
{
  const W1 = wall('w1', 0, 0, 3000, 0);
  const W2 = wall('w2', 3000, 0, 2000, 90);
  const W3 = wall('w3', 2175, 825, 1167, 315);   // 45° 斜墙，端点在 L 角
  const walls = [W1, W2, W3];
  const e1 = extOf(walls, 'w1');
  const e2 = extOf(walls, 'w2');
  ok('G6.1 正交墙 w1 仍按正交宿主算 → 120（不被 45° 斜墙拉到 170）', e1.e === 120, JSON.stringify(e1));
  ok('G6.2 正交墙 w2 仍按正交宿主算 → 120', e2.s === 120, JSON.stringify(e2));
  const sol = wallJoinSolids(walls);
  const over = walls.map((w) => {
    const pts = quadWorld(w, sol.get(w.id).quad);
    return walls
      .filter((h) => h.id !== w.id)
      .map((h) => maxDepth(pts, h))
      .filter((d, i, arr) => d > 120.6 && d < 400)
      .length;
  });
  ok('G6.3 三墙都不越出邻居的外表面', over.every((n) => n === 0), JSON.stringify(over));
}

/* ---------- 7. 斜墙 T 型（30°）：端边照样贴外表面 ---------- */
{
  const H = wall('h', 0, 0, 3000, 0);
  const ang = 300, len = 1200, a = (ang * Math.PI) / 180;
  const S = wall('s', 1500 - len * Math.cos(a), -len * Math.sin(a), len, ang);
  const q = wallJoinSolids([H, S]).get('s').quad;
  const edge = endEdge(S, q);
  ok('G7.1 30° 斜墙 T 型：端边两角贴到宿主外表面（d=120）',
    edge.every((p) => Math.abs(depthOn(p, H) - 120) <= 0.6),
    JSON.stringify(edge.map((p) => r1(depthOn(p, H)))));
  ok('G7.2 30° 斜墙 T 型：墙身不越出宿主外表面',
    maxDepth(quadWorld(S, q), H) <= 120.6, String(r1(maxDepth(quadWorld(S, q), H))));
}

/* ---------- 8. 极短墙 / 共线 / 墙带外 ---------- */
{
  const S = wall('w8', 1486 - 60 - 40, 900, 40, 0);
  const q = wallJoinSolids([HOST, S]).get('w8').quad;
  ok('G8.1 40mm 短墙：端边仍贴外表面', endEdge(S, q).every((p) => Math.abs(p.x - 1606) <= 0.6));

  const A = wall('a', 0, 0, 2000, 0);
  const B = wall('b', 2000, 0, 2000, 0);
  const s2 = wallJoinSolids([A, B]);
  ok('G8.2 共线续接：两端都不切（避免 z-fighting）',
    !s2.get('a').e.cut && !s2.get('b').s.cut, JSON.stringify([s2.get('a').e, s2.get('b').s]));

  const far = wall('w8', 1486 - 120 - 350, 900, 350, 0);
  ok('G8.3 端头已在墙带外（离中线 120）→ 不切（2D 也看得见那条缝）',
    !wallJoinSolids([HOST, far]).get('w8').e.cut);
}

/* ---------- 9. 两端都接头：各端独立斜接，四边形不自交 ---------- */
{
  const A = wall('a', 1486, 0, 1270, 90);
  const B = wall('b', 1136, 0, 900, 90);         // 短墙另一端再接一面墙
  const S = wall('s', 1486 - 350, 0, 350, 0);    // 350 短墙，两端分别贴 A / B
  const sol = wallJoinSolids([A, B, S]);
  const q = sol.get('s').quad;
  const sane = q[1][0] > q[0][0] + 1 && q[2][0] > q[3][0] + 1 && q[2][1] > q[1][1] + 1;
  ok('G9.1 双端接头：四边形不自交（终点在起点右侧、进深递增）',
    sane, JSON.stringify(q.map(([x, y]) => [r1(x), r1(y)])));
  const span = Math.max(...q.map((x) => x[0])) - Math.min(...q.map((x) => x[0]));
  ok('G9.2 双端接头：墙身绝不被削短（跨度 ≥ 输入长度）', span >= 349.5, String(r1(span)));
}

/* ---------- 10. 起点端（同一套逻辑换个端）：45° 斜墙接在墙 5 起点 ---------- */
{
  const D = wall('w9', 661, -825, 1167, 45);     // 从 (661,-825) 走到宿主起点 (1486,0)
  const q = wallJoinSolids([HOST, D]).get('w9').quad;
  /* 斜墙的**终点**接在宿主起点上 → 看它的终点端边 */
  const edge = endEdge(D, q);
  ok('G10.1 斜墙接宿主起点：端边两角也贴到外表面 x=1606',
    edge.every((p) => Math.abs(p.x - 1606) <= 0.6), JSON.stringify(edge.map((p) => r1(p.x))));
}

/* ---------- 11. 回归：正交墙 + 45° 斜墙共用同一个角点时，正交墙不被削短 ---------- */
{
  /* 用户场景的数字版：水平墙 3000 + 45° 斜墙，两者都收在 (3000,0) */
  const W1 = wall('w1', 0, 0, 3000, 0);
  const D = wall('d', 2175, 825, 1167, 315);
  const sol = wallJoinSolids([W1, D]);
  const q1 = sol.get('w1').quad;
  const span1 = Math.max(...q1.map((x) => x[0])) - Math.min(...q1.map((x) => x[0]));
  ok('G11.1 正交墙不被斜墙「切短」（跨度 ≥ 3000）', span1 >= 2999.5, String(r1(span1)));
  const e1 = endEdge(W1, q1).map((p) => depthOn(p, D));
  ok('G11.2 正交墙端头落在斜墙墙带内（不越出斜墙外表面）',
    e1.every((d) => d <= 120.6 && d >= -0.6), JSON.stringify(e1.map(r1)));
  ok('G11.3 斜墙端边贴到正交墙外表面（y=-120）',
    endEdge(D, sol.get('d').quad).every((p) => Math.abs(p.y + 120) <= 0.6),
    JSON.stringify(endEdge(D, sol.get('d').quad).map((p) => r1(p.y))));
}

const fails = log.filter((l) => l.startsWith('FAIL'));
log.forEach((l) => console.log(l));
console.log(`### TALLY PASS=${log.length - fails.length} FAIL=${fails.length}`);
if (fails.length) process.exit(1);
