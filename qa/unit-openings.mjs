/* =============================================================
 * M18 单测：门窗洞口数据与墙身分块（纯函数，无 DOM / 无 three）
 *   node qa/unit-openings.mjs
 *
 * 锁定：
 *   D1 默认洞口 / 夹取（门落地、窗台 900、宽高不超墙面、10mm 取整）
 *   D2 规范化（补 id / 去重 / 丢弃脏数据）
 *   D3 空闲位查找（避开已有洞口）
 *   G1 墙身分块：无洞口 = 原样一整块；门洞 3 块；窗洞 4 块；两洞 5 块
 *   G2 靠墙端整高块保留斜接端头（clip quad）；洞口区间用整厚矩形
 *   G3 重叠洞口按竖向并集挖一次；贴边洞口 / 通高洞口 / 满墙洞口退化正确
 *   P 持久化字段（normalizeWall 保留 openings，且二次规范化幂等）
 * ============================================================= */
import {
  OPENING_DEFAULT, OPENING_MIN_W, nextOpeningId, clampOpening, normalizeOpenings, clampWallOpenings,
  findFreeOpeningX, makeOpening, openingRect, clipQuadByS, openingPieces, openingName, openingSizeText,
} from '../src/core/openings.js';
import { normalizeWall } from '../src/core/persist.js';

const log = [];
const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);
const near = (a, b, t = 0.51) => Math.abs(a - b) <= t;
const wall = (over = {}) => ({ id: 'w1', length: 4200, height: 2800, thickness: 120, openings: [], ...over });

/* ---------------- D1 默认值 / 夹取 ---------------- */
{
  const w = wall();
  const d = makeOpening(w, 'door', { x: 1200 });
  ok('D1.1 门洞默认 900×2100、落地（sill=0）', d.kind === 'door' && d.w === 900 && d.h === 2100 && d.sill === 0, JSON.stringify(d));
  ok('D1.2 门洞默认开向：左开、正面(+1)', d.hinge === 'left' && d.swing === 1, JSON.stringify([d.hinge, d.swing]));
  const wn = makeOpening(w, 'window', { x: 2400 });
  ok('D1.3 窗洞默认 1200×1500、窗台 900', wn.kind === 'window' && wn.w === 1200 && wn.h === 1500 && wn.sill === 900, JSON.stringify(wn));
  ok('D1.4 不传 x 时落在墙中部（4200 中放 900）', makeOpening(w, 'door').x === 1650, String(makeOpening(w, 'door').x));

  /* 越界修正 */
  const c1 = clampOpening(w, { id: 'a', kind: 'door', x: 9999, w: 900, h: 2100, sill: 800 });
  ok('D1.5 门洞 x 越界夹回墙内，且 sill 强制 0', c1.x === 3300 && c1.sill === 0, JSON.stringify(c1));
  const c2 = clampOpening(w, { id: 'b', kind: 'window', x: -50, w: 99999, h: 99999, sill: 9999 });
  ok('D1.6 窗洞宽高/窗台都夹进墙面（w≤4000 且 ≤墙长，sill+h≤墙高）',
    c2.x === 0 && c2.w <= 4000 && c2.h >= 300 && c2.sill + c2.h <= 2800, JSON.stringify(c2));
  const c3 = clampOpening(wall({ length: 1200, height: 1000 }), { id: 'c', kind: 'window', w: 1200, h: 1500, sill: 900 });
  ok('D1.7 矮墙上的窗：宽/高/窗台一起压回墙内', c3.w === 1200 && c3.h === 300 && c3.sill === 700, JSON.stringify(c3));
  const c4 = clampOpening(w, { id: 'd', kind: 'door', x: 1234, w: 905, h: 2077 });
  ok('D1.8 尺寸按 10mm 取整', c4.x === 1230 && c4.w === 910 && c4.h === 2080, JSON.stringify([c4.x, c4.w, c4.h]));
  const c5 = clampOpening(w, { id: 'e', kind: 'window', x: 100, w: 1200, h: 1500, sill: 0 });
  ok('D1.9 窗台显式给 0 时保留（落地窗）', c5.sill === 0 && c5.h === 1500, JSON.stringify(c5));
  const c6 = clampOpening(w, { id: 'f', kind: 'wet', x: 100, w: 1000, h: 1000, sill: 0, hinge: 'x', swing: -3 });
  ok('D1.10 未知 kind 回落门洞；hinge/swing 归一', c6.kind === 'door' && c6.hinge === 'left' && c6.swing === -1, JSON.stringify(c6));
  ok('D1.11 默认常量一致：窗台 900 / 最小宽 300', OPENING_DEFAULT.window.sill === 900 && OPENING_MIN_W === 300);
}

/* ---------------- D2 规范化 ---------------- */
{
  const w = wall();
  const list = normalizeOpenings([
    { kind: 'door', x: 600, w: 900, h: 2100 },
    { id: 'op1', kind: 'window', x: 2000, w: 1200, h: 1500, sill: 900 }, // 撞号
    null, 'bad', { id: 'x9', kind: 'door', x: 200, w: 800, h: 2000 },     // x=200 与第一扇(600..1500) 允许重叠
  ], w);
  ok('D2.1 脏数据被丢弃，合法项全部保留', list.length === 3, String(list.length));
  const ids = new Set(list.map((o) => o.id));
  ok('D2.2 缺 id / 重复 id 自动补齐且全局唯一', ids.size === 3 && list.filter((o) => o.id !== 'x9').every((o) => /^op\d+$/.test(o.id)), JSON.stringify(list.map((o) => o.id)));
  ok('D2.3 已有合法 id 优先保留', list[0].id === 'op1' && list.some((o) => o.id === 'x9'), JSON.stringify(list.map((o) => o.id)));
  const w2 = wall({ openings: [{ id: 'op1', kind: 'window', x: 3000, w: 1200, h: 1500, sill: 900 }] });
  ok('D2.4 nextOpeningId 接着最大编号', nextOpeningId(w2) === 'op2');
  const w3 = wall();
  clampWallOpenings(w3);
  ok('D2.5 缺 openings 字段时原地补空数组', Array.isArray(w3.openings) && w3.openings.length === 0);
  const w4 = wall({ length: 1500, openings: [{ id: 'op5', kind: 'window', x: 900, w: 1200, h: 1500, sill: 900 }] });
  clampWallOpenings(w4);
  ok('D2.6 clampWallOpenings 随墙长缩短夹回洞口', w4.openings[0].x + w4.openings[0].w <= 1500, JSON.stringify(w4.openings[0]));
}

/* ---------------- D3 空闲位 ---------------- */
{
  const w = wall({ length: 4200, openings: [{ id: 'op1', kind: 'door', x: 1500, w: 1200, h: 2100, sill: 0 }] });
  ok('D3.1 preferred 空着时直接用', findFreeOpeningX(w, 900, 300) === 300, String(findFreeOpeningX(w, 900, 300)));
  const fx = findFreeOpeningX(w, 900, 2100);
  ok('D3.2 preferred 与已有洞口冲突 → 挪到最近的空位（不压洞）', fx === 600 || fx === 2700, String(fx));
  ok('D3.3 空位不够宽 → null', findFreeOpeningX(wall({ length: 1000, openings: [{ id: 'a', x: 0, w: 400, h: 2000 }] }), 900, 0) === null);
  const w5 = wall({ length: 3000, openings: [{ id: 'a', kind: 'door', x: 900, w: 1200, h: 2100, sill: 0 }] });
  const op = makeOpening(w5, 'door', { w: 900 });
  ok('D3.4 makeOpening 自动落到空位（不压已有洞口）', op.x + op.w <= 900 || op.x >= 2100, JSON.stringify(op));
}

/* ---------------- G1 / G2 分块 ---------------- */
const quadRect = (w) => {
  const L = w.length / 2, T = w.thickness;
  return [[-L, 0], [L, 0], [L, T], [-L, T]];
};
const sumHeight = (pcs) => pcs.reduce((a, p) => a + (p.y1 - p.y0), 0);

{
  const w = wall();
  const pcs = openingPieces(w, quadRect(w));
  ok('G1.1 无洞口 → 原样一整块（y 0..H，quad 原样返回）',
    pcs.length === 1 && pcs[0].y0 === 0 && pcs[0].y1 === 2800 && JSON.stringify(pcs[0].quad) === JSON.stringify(quadRect(w)));

  const wd = wall({ openings: [{ id: 'op1', kind: 'door', x: 1200, w: 900, h: 2100, sill: 0 }] });
  const pd = openingPieces(wd, quadRect(wd));
  ok('G1.2 门洞在墙中 → 3 块（左垛 / 门楣 / 右垛）', pd.length === 3, JSON.stringify(pd.map((p) => [p.quad[0][0], p.y0, p.y1])));
  ok('G1.3 门楣 y = 2100..2800、左右垛整高', pd.filter((p) => p.y0 === 2100 && p.y1 === 2800).length === 1
    && pd.filter((p) => p.y0 === 0 && p.y1 === 2800).length === 2);
  ok('G1.4 门洞区段 [−900,0] 没有整高实体（被挖空）',
    !pd.some((p) => p.y1 - p.y0 === 2800 && p.quad[0][0] < 0 && p.quad[1][0] > 0));
  ok('G1.5 实心高度之和 = 墙高×墙长 − 洞口面积（面积守恒）',
    near(pd.reduce((a, p) => a + (p.quad[1][0] - p.quad[0][0]) * (p.y1 - p.y0), 0), 4200 * 2800 - 900 * 2100, 1));

  const ww = wall({ openings: [{ id: 'op2', kind: 'window', x: 1500, w: 1200, h: 1500, sill: 900 }] });
  const pw = openingPieces(ww, quadRect(ww));
  ok('G1.6 窗洞在墙中 → 4 块（左垛 / 窗台 / 窗楣 / 右垛）', pw.length === 4, JSON.stringify(pw.map((p) => [Math.round(p.quad[0][0]), p.y0, p.y1])));
  ok('G1.7 窗台 y 0..900、窗楣 y 2400..2800', pw.some((p) => p.y0 === 0 && p.y1 === 900) && pw.some((p) => p.y0 === 2400 && p.y1 === 2800));
  ok('G1.8 窗洞面积守恒', near(pw.reduce((a, p) => a + (p.quad[1][0] - p.quad[0][0]) * (p.y1 - p.y0), 0), 4200 * 2800 - 1200 * 1500, 1));

  const w2 = wall({ openings: [
    { id: 'op1', kind: 'door', x: 600, w: 900, h: 2100, sill: 0 },
    { id: 'op2', kind: 'door', x: 2400, w: 800, h: 2100, sill: 0 },
  ] });
  const p2 = openingPieces(w2, quadRect(w2));
  ok('G1.9 两个门洞 → 5 块（左垛 / 门楣×2 / 中间墙垛 / 右垛）', p2.length === 5, JSON.stringify(p2.map((p) => [Math.round(p.quad[0][0]), p.y0, p.y1])));
  ok('G1.10 两洞之间留下整高墙垛 [1500,2400]',
    p2.some((p) => p.y0 === 0 && p.y1 === 2800 && near(p.quad[0][0], -600, 1) && near(p.quad[1][0], 300, 1)));
}

/* ---------------- G2 斜接端头保留 ---------------- */
{
  /* 带 T 型接头延展的墙：左端 s 多出 120（quad 斜接/外延） */
  const w = wall({ length: 3000, openings: [{ id: 'op1', kind: 'window', x: 1000, w: 1200, h: 1500, sill: 900 }] });
  const skew = [[-1500 - 120, 0], [1500, 0], [1500, 120], [-1500 - 120, 120]];
  const pcs = openingPieces(w, skew);
  const left = pcs.find((p) => p.y0 === 0 && p.y1 === 2800 && Math.min(...p.quad.map((q) => q[0])) < -1500);
  ok('G2.1 靠墙端整高块保留外延段（s min = −1620）', !!left && near(Math.min(...left.quad.map((q) => q[0])), -1620, 0.5),
    JSON.stringify(left && left.quad));
  ok('G2.2 靠墙端整高块按洞口起点裁剪（s max = −500）', !!left && near(Math.max(...left.quad.map((q) => q[0])), -500, 0.5));
  const right = pcs.find((p) => p.y0 === 0 && p.y1 === 2800 && near(Math.min(...p.quad.map((q) => q[0])), 700, 0.5));
  ok('G2.3 无接头的一端为整厚矩形（s 700..1500）', !!right && near(Math.min(...right.quad.map((q) => q[0])), 700, 0.5) && near(Math.max(...right.quad.map((q) => q[0])), 1500, 0.5),
    JSON.stringify(right && right.quad));
  const middle = pcs.filter((p) => !(p.y0 === 0 && p.y1 === 2800));
  ok('G2.4 洞口区间用整厚矩形（d 0..120）', middle.length === 2 && middle.every((p) => p.quad.every((q) => q[1] === 0 || q[1] === 120)));
  ok('G2.5 斜墙四边形的中间整高块仍走裁剪 quad（不是矩形）',
    (() => {
      const w3 = wall({ length: 4000, thickness: 120, openings: [
        { id: 'a', kind: 'door', x: 1000, w: 800, h: 2100, sill: 0 },
        { id: 'b', kind: 'door', x: 2600, w: 800, h: 2100, sill: 0 },
      ] });
      // 左端斜切：s0s=-2120, s0e=-2000（d=0）；s1s=-2100, s1e=-1900（d=120）
      const q = [[-2120, 0], [2000, 0], [1900, 120], [-2100, 120]];
      const ps = openingPieces(w3, q);
      const r = ps.find((p) => p.y0 === 0 && p.y1 === 2800 && near(p.quad[0][0], -900, 20));
      /* 中间墙垛 [1800,2600] 是整厚矩形（d 0..120、s 相对中心 -200..600） */
      const rect = ps.find((p) => p.y0 === 0 && p.y1 === 2800 && near(p.quad[0][0], -200, 1) && near(p.quad[1][0], 600, 1));
      return !!rect && r === undefined;
    })());
}

/* ---------------- G3 重叠 / 贴边 / 通高 / 满墙 ---------------- */
{
  /* 门(0..2100) 与 窗(900..2400) 交叠 900..2100：x 区间并集 + 竖向并集 */
  const w = wall({ openings: [
    { id: 'a', kind: 'door', x: 1000, w: 900, h: 2100, sill: 0 },
    { id: 'b', kind: 'window', x: 1300, w: 1200, h: 1500, sill: 900 },
  ] });
  const pcs = openingPieces(w, quadRect(w));
  /* x 边界：0,1000,1300,1900,2500,4200 → 5 区间
   * [0,1000] 整高墙垛 1 块
   * [1000,1300] 只有门洞：洞 0..2100 → 门楣 1 块
   * [1300,1900] 门∪窗 = 0..2400 → 上方 1 块
   * [1900,2500] 只有窗 900..2400 → 窗台 + 窗楣 2 块
   * [2500,4200] 整高墙垛 1 块 → 共 6 块 */
  ok('G3.1 重叠洞口按边界细分、竖向并集只挖一次（6 块）', pcs.length === 6, JSON.stringify(pcs.map((p) => [Math.round(p.quad[0][0]), p.y0, p.y1])));
  ok('G3.2 重叠区没有残留实体（y 2100..2400 在重叠段被挖掉）',
    !pcs.some((p) => p.y0 < 2100 && p.y1 > 2100 && p.y0 >= 900 && p.quad[0][0] >= -800 && p.quad[1][0] <= -100)
    && pcs.some((p) => p.y0 === 2400 && p.y1 === 2800));

  /* 贴墙端门洞：x=0 → 2 块（门楣 + 右垛），无零宽块 */
  const w0 = wall({ openings: [{ id: 'a', kind: 'door', x: 0, w: 900, h: 2100, sill: 0 }] });
  const p0 = openingPieces(w0, quadRect(w0));
  ok('G3.3 洞口贴墙起点 → 不产生零宽块（2 块）', p0.length === 2 && p0.every((p) => p.quad[1][0] - p.quad[0][0] > 1),
    JSON.stringify(p0.map((p) => [p.quad[0][0], p.quad[1][0], p.y0, p.y1])));

  /* 通高门洞（h=H）：只留两侧墙垛 */
  const wf = wall({ openings: [{ id: 'a', kind: 'door', x: 1200, w: 900, h: 2800, sill: 0 }] });
  const pf = openingPieces(wf, quadRect(wf));
  ok('G3.4 通高洞口 → 只留左右 2 块整高墙垛', pf.length === 2 && pf.every((p) => p.y0 === 0 && p.y1 === 2800));

  /* 满墙洞口（门宽=墙长）→ 0 块；宽被夹到墙长，h 到顶 → 无实心块 */
  const wAll = wall({ length: 1200, openings: [{ id: 'a', kind: 'door', x: 0, w: 1200, h: 2800, sill: 0 }] });
  const pAll = openingPieces(wAll, quadRect(wAll));
  ok('G3.5 洞口占满整墙 → 0 块（不会生成负尺寸网格）', pAll.length === 0, JSON.stringify(pAll));

  /* 相邻洞口（首尾相接）不产生中间 0 宽块 */
  const wAdj = wall({ openings: [
    { id: 'a', kind: 'door', x: 1000, w: 800, h: 2100, sill: 0 },
    { id: 'b', kind: 'door', x: 1800, w: 800, h: 2100, sill: 0 },
  ] });
  const pAdj = openingPieces(wAdj, quadRect(wAdj));
  ok('G3.6 相邻洞口不生成零宽墙垛（4 块：两垛 + 两段门楣）',
    pAdj.length === 4 && pAdj.every((p) => p.quad[1][0] - p.quad[0][0] > 1)
    && !pAdj.some((p) => p.y0 === 0 && p.y1 === 2800 && p.quad[0][0] >= -1100 && p.quad[1][0] <= 500),
    JSON.stringify(pAdj.map((p) => [p.quad[0][0], p.quad[1][0], p.y0, p.y1])));

  /* 墙厚 240：分块深度跟着 thickness 走 */
  const wt = wall({ thickness: 240, openings: [{ id: 'a', kind: 'window', x: 1500, w: 1200, h: 1500, sill: 900 }] });
  const pt = openingPieces(wt, quadRect(wt));
  ok('G3.7 分块深度 = 自定义墙厚（240）', pt.every((p) => Math.max(...p.quad.map((q) => q[1])) === 240));
}

/* ---------------- clipQuadByS ---------------- */
{
  const sq = [[-100, 0], [100, 0], [100, 120], [-100, 120]];
  const l = clipQuadByS(sq, -50, true);
  const r = clipQuadByS(sq, 50, false);
  ok('C1 裁剪 s≤c 保留左半', l.length === 4 && near(Math.min(...l.map((p) => p[0])), -100) && near(Math.max(...l.map((p) => p[0])), -50));
  ok('C2 裁剪 s≥c 保留右半', r.length === 4 && near(Math.min(...r.map((p) => p[0])), 50) && near(Math.max(...r.map((p) => p[0])), 100));
  ok('C3 完全在外 → 空数组', clipQuadByS(sq, -200, true).length === 0);
  ok('C4 退化输入不炸', clipQuadByS([], 0, true).length === 0 && clipQuadByS(null, 0, false).length === 0);
}

/* ---------------- P 持久化 ---------------- */
{
  const raw = {
    id: 'w1', name: '客厅墙', length: 4200, height: 2800, angle: 0, x: 0, y: 0, curve: null, thickness: 200,
    openings: [
      { id: 'op1', kind: 'door', x: 1200, w: 900, h: 2100, sill: 0, hinge: 'right', swing: -1, junk: 'drop' },
      { id: 'op2', kind: 'window', x: 3000, w: 1200, h: 1500, sill: 900 },
    ],
  };
  const nw = normalizeWall(raw, 0);
  ok('P1 normalizeWall 保留墙厚 200 与两个洞口', nw.thickness === 200 && nw.openings.length === 2, JSON.stringify(nw.openings));
  ok('P2 洞口白名单丢弃未知字段、保留开向', nw.openings[0].hinge === 'right' && nw.openings[0].swing === -1 && !('junk' in nw.openings[0]));
  const nw2 = normalizeWall(JSON.parse(JSON.stringify(nw)), 0);
  ok('P3 二次规范化幂等', JSON.stringify(nw2) === JSON.stringify(nw), JSON.stringify(nw2.openings));
  const old = normalizeWall({ id: 'w1', length: 3000, height: 2800 }, 0);
  ok('P4 旧工程没有 openings → 补空数组', Array.isArray(old.openings) && old.openings.length === 0);
  const bad = normalizeWall({ id: 'w1', length: 3000, height: 2800, openings: [{ x: 500, w: 900 }] }, 0);
  ok('P5 缺字段的洞口补默认值并夹进墙内', bad.openings.length === 1 && bad.openings[0].kind === 'door' && bad.openings[0].sill === 0);
}

/* ---------------- 展示文案 ---------------- */
{
  ok('T1 openingName：默认 门洞/窗洞 + 序号；自定义名优先',
    openingName({ kind: 'door' }, 0) === '门洞 1' && openingName({ kind: 'window' }, 1) === '窗洞 2'
    && openingName({ kind: 'door', name: '主卧门' }, 0) === '主卧门');
  ok('T2 openingSizeText：900 × 2100', openingSizeText({ w: 900, h: 2100 }) === '900 × 2100');
  ok('T3 openingRect：x0/x1/y0/y1', JSON.stringify(openingRect({ x: 100, w: 900, sill: 900, h: 1500 })) === JSON.stringify({ x0: 100, x1: 1000, y0: 900, y1: 2400 }));
}

console.log(log.join('\n'));
const fails = log.filter((l) => l.startsWith('FAIL')).length;
process.exit(fails ? 1 : 0);
