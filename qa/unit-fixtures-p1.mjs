/* =============================================================
 * M24 / P1 单测：自动模数（标准档位 + 宿主柜对齐）+ 圆形/圆角手工开孔
 *   + 7 条散热 / 净距 / 台面体检规则（纯函数）
 *
 * 每条规则都验「正例触发 / 反例不触发」；自动模数验放大方向与不缩回。
 * ============================================================= */
import {
  standardModule, fitFixtureToHost, normalizeCutouts, fixtureCutouts,
  fixtureSpec, makeFixture, counterRuns,
} from '../src/core/fixtures.js';
import { checkRoom, CHECK_RULE_NAMES } from '../src/core/checks.js';
import { COUNTER_DEFAULT } from '../src/data/fixtures.js';
import { normalizePoints, makePoint, clampPoint, pointElev } from '../src/core/points.js';
import { snapPointX } from '../src/core/snapAlign.js';

const log = [];
const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);
const WALL = {
  id: 'w1', name: '主墙', length: 3600, height: 2800, thickness: 120, openings: [],
  counter: { ...COUNTER_DEFAULT }, cutouts: [], fixtures: [],
};
const wallOf = (over = {}) => ({
  ...WALL, ...over,
  counter: { ...COUNTER_DEFAULT, ...(over.counter || {}) },
  fixtures: over.fixtures || [],
  cutouts: over.cutouts || [],
});
const cab = (over = {}) => ({
  id: 'cb1', name: '地柜', x: 0, y: 1980, w: 600, h: 820, d: 600,
  wallId: 'w1', side: 1, rotation: 0, specs: { top: 0, bottom: 0, thick: 18 },
  cells: [{ x: 0, y: 0, w: 600, h: 800, type: 'door', mat: 'cream', hinge: 'left', handle: 'bar', leaves: 1 }],
  panels: [], decos: [], ...over,
});
const fxOn = (w, kind, x, y, over = {}) => makeFixture(w, kind, { id: 'fx1', x, y, ...over });
const roomOf = (w, cabs = []) => ({ walls: [w], cabinets: cabs, activeWallIdx: 0 });
const rules = (r, key) => checkRoom(r).issues.filter((i) => i.rule === key);

/* ================= A 自动模数 ================= */
{
  ok('A0.1 standardModule 600→600 / 520→550 / 780→800 / 1300→1300',
    standardModule(600) === 600 && standardModule(520) === 550 && standardModule(780) === 800 && standardModule(1300) === 1300,
    [standardModule(600), standardModule(520), standardModule(780), standardModule(1300)].join(','));
}
{
  /* 520 柜 + 洗碗机 600 → 柜宽 600、柜深 580、右侧贴边单元格拉长、功能位居中 */
  const w = wallOf();
  const c = cab({ x: 0, y: 1980, w: 520, h: 820, d: 500 });
  const fx = fxOn(w, 'dishwasher', 0, 2020, { id: 'fx1', w: 600, h: 780 });
  w.fixtures = [fx];
  const res = fitFixtureToHost(w, fx, [c]);
  ok('A1.1 520 宽柜 + 洗碗机 → 柜宽对齐 600', res.changed && c.w === 600, `w=${c.w} notes=${res.notes.join('/')}`);
  ok('A1.2 柜深 500 → 580（满足洗碗机净深）', c.d === 580, `d=${c.d}`);
  ok('A1.3 贴右边单元格跟着拉长 80', c.cells[0].w === 600, `cellW=${c.cells[0].w}`);
  ok('A1.4 功能位在柜内居中 x=0', fx.x === 0, `x=${fx.x}`);
}
{
  /* 右侧放不下 → 整柜左移；功能位随柜居中 */
  const w = wallOf({ length: 1200 });
  const c = cab({ x: 700, y: 1980, w: 420, h: 820, d: 600 });
  const fx = fxOn(w, 'dishwasher', 760, 2020, { id: 'fx1', w: 600, h: 780 });
  w.fixtures = [fx];
  const res = fitFixtureToHost(w, fx, [c]);
  ok('A2.1 右端溢出 → 整柜左移到墙内（x=600, w=600）', res.changed && c.x === 600 && c.w === 600, `x=${c.x} w=${c.w}`);
  ok('A2.2 功能位对齐到柜内', fx.x === 600, `fx.x=${fx.x}`);
}
{
  /* 高度：嵌入蒸烤箱 h 不足 → fx.h 补到 niche.h，柜高 520→600 且贴地向上长 */
  const w = wallOf();
  const c = cab({ x: 0, y: 2280, w: 600, h: 520, d: 600 });
  const fx = fxOn(w, 'oven', 0, 2300, { id: 'fx1', w: 595, h: 400 });
  w.fixtures = [fx];
  const res = fitFixtureToHost(w, fx, [c]);
  ok('A3.1 功能位高 400 → 590（niche.h）', fx.h === 590, `h=${fx.h}`);
  ok('A3.2 贴地柜高 520 → 600 且向上长（y 2280→2200）', c.h === 600 && c.y === 2200, `h=${c.h} y=${c.y}`);
  ok('A3.3 居中放置功能位', fx.y === Math.round(c.y + (c.h - fx.h) / 2), `y=${fx.y}`);
}
{
  /* 无宿主柜：独立式冰箱位 700 → 900（标准模数），x 居中补偿 */
  const w = wallOf();
  const fx = fxOn(w, 'fridge-free', 200, 950, { id: 'fx1', w: 700, h: 1850 });
  w.fixtures = [fx];
  const res = fitFixtureToHost(w, fx, []);
  ok('A4.1 独立位宽 700 → 900', res.changed && fx.w === 900, `w=${fx.w}`);
  ok('A4.2 独立位居中补偿 x=100', fx.x === 100, `x=${fx.x}`);
}
{
  /* 已合规不修改 */
  const w = wallOf();
  const c = cab({ x: 0, y: 1980, w: 800, h: 820, d: 600 });
  const fx = fxOn(w, 'sink', 0, 1960, { id: 'fx1', w: 800, h: 650 });
  w.fixtures = [fx];
  const res = fitFixtureToHost(w, fx, [c]);
  ok('A5.1 尺寸已合规 → changed=false 且不动柜体',
    res.changed === false && c.w === 800 && c.d === 600 && fx.w === 800 && fx.x === 0,
    JSON.stringify({ changed: res.changed, w: c.w, d: c.d, fxw: fx.w, fx: fx.x }));
}

/* ================= B 自由开孔形状 ================= */
{
  const [cir] = normalizeCutouts([{ id: 'cut1', shape: 'circle', x: 100, y: 80, w: 300, h: 200, r: 5 }], WALL);
  ok('B1.1 圆孔：宽=深=直径、r=半径', cir.shape === 'circle' && cir.w === 300 && cir.h === 300 && cir.r === 150,
    JSON.stringify(cir));
  const [rect] = normalizeCutouts([{ id: 'cut2', x: 100, y: 80, w: 600, h: 350, r: 500 }], WALL);
  ok('B1.2 矩形：r 夹到短边一半、shape=rect', rect.shape === 'rect' && rect.h === 350 && rect.r === 175,
    JSON.stringify(rect));
  const w = wallOf({ cutouts: [{ id: 'cut1', shape: 'circle', x: 100, y: 100, w: 300, h: 300 }] });
  const cuts = fixtureCutouts(w, []);
  ok('B1.3 fixtureCutouts 输出圆孔形状', cuts.length === 1 && cuts[0].shape === 'circle' && cuts[0].r === 150,
    JSON.stringify(cuts[0]));
}

/* ================= C 新体检规则 ================= */
{
  const keys = ['fx-clearance', 'fx-hood-height', 'fx-sink-hob-gap', 'fx-steam-above-oven', 'fx-washer-box', 'fx-counter-margin', 'fx-counter-height'];
  ok('C0.1 7 条新规则都有中文名', keys.every((k) => CHECK_RULE_NAMES[k]), keys.map((k) => CHECK_RULE_NAMES[k]).join('/'));
}

/* C1 烟机高度：顶吸底距台面 650–750 */
{
  const mk = (y) => {
    const w = wallOf({ counter: { on: true } });
    const c = cab({ x: 0, y: 1980, w: 900, h: 820, d: 600 });
    w.fixtures = [
      fxOn(w, 'hob', 75, 1960, { id: 'fx1', w: 750, h: 0 }),
      fxOn(w, 'hood-wall', 0, y, { id: 'fx2', w: 900, h: 570 }),
    ];
    return roomOf(w, [c]);
  };
  ok('C1.1 烟机底距台面 700 → 不报', rules(mk(690), 'fx-hood-height').length === 0,
    JSON.stringify(rules(mk(690), 'fx-hood-height')));
  const low = rules(mk(800), 'fx-hood-height');
  ok('C1.2 距台面 590 → 警告（偏低）', low.length === 1 && low[0].level === 'warn' && /590/.test(low[0].message), JSON.stringify(low));
  const high = rules(mk(400), 'fx-hood-height');
  ok('C1.3 距台面 990 → 建议（偏高）', high.length === 1 && high[0].level === 'tip' && /990/.test(high[0].message), JSON.stringify(high));
}

/* C2 水槽与灶中心距 ≥600 */
{
  const mk = (hobX) => {
    const w = wallOf();
    w.fixtures = [
      fxOn(w, 'sink', 0, 1960, { id: 'fx1', w: 800, h: 650 }),
      fxOn(w, 'hob', hobX, 1960, { id: 'fx2', w: 750, h: 0 }),
    ];
    return roomOf(w, [cab({ w: 1400, cells: [] })]);
  };
  ok('C2.1 水槽中心 400 / 灶中心 900（距 500 <600）→ 警告', rules(mk(525), 'fx-sink-hob-gap').length === 1,
    JSON.stringify(rules(mk(525), 'fx-sink-hob-gap')));
  ok('C2.2 灶中心 1600（距 1200）→ 不报', rules(mk(1225), 'fx-sink-hob-gap').length === 0,
    JSON.stringify(rules(mk(1225), 'fx-sink-hob-gap')));
}

/* C3 蒸烤箱上方 450 内不叠嵌电器 */
{
  const mk = (mwY) => {
    const w = wallOf();
    w.fixtures = [
      fxOn(w, 'oven', 0, 1500, { id: 'fx1', w: 595, h: 595 }),
      fxOn(w, 'microwave', 0, mwY, { id: 'fx2', w: 595, h: 385 }),
    ];
    return roomOf(w, [cab({ x: 0, y: 600, w: 600, h: 2200 })]);
  };
  ok('C3.1 微波炉距烤箱上方 115 → 提示', rules(mk(1000), 'fx-steam-above-oven').length === 1,
    JSON.stringify(rules(mk(1000), 'fx-steam-above-oven')));
  ok('C3.2 微波炉距烤箱上方 615 → 不报', rules(mk(500), 'fx-steam-above-oven').length === 0,
    JSON.stringify(rules(mk(500), 'fx-steam-above-oven')));
}

/* C4 洗衣机位净宽与叠放净高 */
{
  const w1 = wallOf();
  w1.fixtures = [fxOn(w1, 'washer', 0, 1900, { id: 'fx1', w: 600, h: 900 })];
  const r1 = rules(roomOf(w1, []), 'fx-washer-box');
  ok('C4.1 洗衣机位宽 600 < 650 → 警告', r1.length === 1 && /600/.test(r1[0].message), JSON.stringify(r1));
  const stackRoom = (dryerY) => {
    const w = wallOf();
    w.fixtures = [
      fxOn(w, 'washer', 0, 1900, { id: 'fx1', w: 650, h: 900 }),
      fxOn(w, 'dryer', 0, dryerY, { id: 'fx2', w: 650, h: 850 }),
    ];
    return roomOf(w, []);
  };
  const r2 = rules(stackRoom(1200), 'fx-washer-box');
  ok('C4.2 叠放净高 1600 < 1700 → 警告', r2.length === 1 && /1600/.test(r2[0].message), JSON.stringify(r2));
  ok('C4.3 叠放净高 1750 → 不报', rules(stackRoom(1050), 'fx-washer-box').length === 0,
    JSON.stringify(rules(stackRoom(1050), 'fx-washer-box')));
}

/* C5 冰箱散热 */
{
  const mk = (fridge, heat) => {
    const w = wallOf();
    const list = [fridge];
    if (heat) list.push(heat);
    w.fixtures = list.map((f, i) => ({ ...f, id: 'fx' + (i + 1) }));
    return roomOf(w, []);
  };
  const fridge = fxOn(WALL, 'fridge-free', 1000, 900, { id: 'fx1', w: 700, h: 1850 });
  ok('C5.1 冰箱位正常 → 不报', rules(mk(fridge, null), 'fx-clearance').length === 0,
    JSON.stringify(rules(mk(fridge, null), 'fx-clearance')));
  const topNear = { ...fridge, y: 20 };
  ok('C5.2 冰箱上方仅 20mm → 警告', rules(mk(topNear, null), 'fx-clearance').length === 1,
    JSON.stringify(rules(mk(topNear, null), 'fx-clearance')));
  const fridgeAdj = { ...fridge, x: 0 };
  const hob = fxOn(WALL, 'hob', 700, 1960, { id: 'fx2', w: 750, h: 0 });
  ok('C5.3 冰箱紧贴灶 → 警告', rules(mk(fridgeAdj, hob), 'fx-clearance').length === 1,
    JSON.stringify(rules(mk(fridgeAdj, hob), 'fx-clearance')));
}

/* C6 台面开孔距边 & 台面高度 */
{
  const mk = (cutX, cabH) => {
    const w = wallOf({ counter: { on: true }, cutouts: [{ id: 'cut1', x: cutX, y: 100, w: 600, h: 350, r: 10 }] });
    const c = cab({ x: 0, y: 2800 - cabH, w: 1200, h: cabH, d: 600, cells: [] });
    w.fixtures = [fxOn(w, 'sink', 200, 2800 - cabH - 20, { id: 'fx1', w: 800, h: 650 })];
    return roomOf(w, [c]);
  };
  ok('C6.1 开孔距台面左端 120 → 不报', rules(mk(120, 820), 'fx-counter-margin').length === 0,
    JSON.stringify(rules(mk(120, 820), 'fx-counter-margin')));
  const r = rules(mk(30, 820), 'fx-counter-margin');
  ok('C6.2 开孔距台面边 30 < 50 → 警告', r.length === 1 && /30/.test(r[0].message), JSON.stringify(r));
  ok('C6.3 台面完成面 840 → 不报', rules(mk(120, 820), 'fx-counter-height').length === 0,
    JSON.stringify(rules(mk(120, 820), 'fx-counter-height')));
  const h = rules(mk(120, 720), 'fx-counter-height');
  ok('C6.4 台面完成面 740 → 建议', h.length === 1 && /740/.test(h[0].message), JSON.stringify(h));
}
{
  const w = wallOf();
  const c = cab({ x: 0, y: 1980, w: 900, h: 820, d: 600 });
  const runs = counterRuns(w, [c], 1);
  ok('C7.1 无功能位时台面规则不触发（counter 关闭）', runs.length === 0
    && checkRoom(roomOf(w, [c])).issues.filter((i) => i.rule.startsWith('fx-')).length === 0);
}

/* ================= D 水电点位（M25） ================= */
{
  const w = wallOf({ points: [] });
  const p = makePoint(w, 'gas', { x: 9999, h: 600 });
  ok('D1.1 makePoint 夹进墙内且按类型默认高', p.type === 'gas' && p.x === 3600 && p.h === 600 && p.side === 1, JSON.stringify(p));
  const p2 = makePoint(w, 'flue');
  ok('D1.2 烟道口默认离地高 2200', p2.h === 2200 && p2.x === 1800, JSON.stringify(p2));
  const list = normalizePoints([{ type: 'bad', x: -50, h: 9999 }, { id: 'pt1', type: 'cold', x: 100, h: 400 }], w);
  ok('D1.3 非法类型回落 socket10、x/h 夹取、重复 id 去重',
    list.length === 2 && list[0].type === 'socket10' && list[0].x === 0 && list[0].h === 2800
    && list[0].id === 'pt1' && list[1].id === 'pt2' && list[1].type === 'cold', JSON.stringify(list));
  const cl = clampPoint(w, { type: 'switch', x: 500, h: 1300 });
  ok('D1.4 clampPoint 保留开关类型与高度', cl.type === 'switch' && cl.h === 1300 && cl.x === 500);
  const pe = pointElev({ x: 800, h: 400 }, 2700);
  ok('D1.5 立面坐标 y = 墙高 − 离地高', pe.x === 800 && pe.y === 2300);
  const c = cab({ x: 0, w: 600 });
  const sn1 = snapPointX(w, { id: 'pt2', side: 1 }, 8, [c], { threshold: 18 });
  ok('D1.6 点位吸附墙左端 0（阈值 18）', sn1.value === 0 && sn1.snapped === true, JSON.stringify(sn1));
  const sn2 = snapPointX(w, { id: 'pt2', side: 1 }, 594, [c], { threshold: 18 });
  ok('D1.7 点位吸附柜右边缘 600', sn2.value === 600 && sn2.snapped === true, JSON.stringify(sn2));
  const sn3 = snapPointX(w, { id: 'pt2', side: 1 }, 1237, [c], { threshold: 18 });
  ok('D1.8 未命中按 10mm 取整', sn3.value === 1240 && sn3.snapped === false, JSON.stringify(sn3));
}

console.log(log.join('\n'));
const fail = log.filter((l) => l.startsWith('FAIL')).length;
console.log(`### TALLY PASS=${log.length - fail} FAIL=${fail}`);
process.exit(fail ? 1 : 0);
