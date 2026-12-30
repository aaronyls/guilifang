/* =============================================================
 * M19 单测：功能件目录 / 台面派生 / 开孔 / 非破坏性 drops / 点位表 / 参考项
 *   node qa/unit-fixtures.mjs
 *
 * 锁定：
 *   F1 目录字段完整、尺寸自洽、图标/规格覆盖
 *   F2 实例规范化（夹取、去重、id、spec 白名单、side）
 *   F3 counterRuns：贴地柜合并、顶高不同分段、背面墙、跟随柜体变化
 *   F4 fixtureCutouts：台上器具派生、手挖孔、改尺寸跟随、删除即消失
 *   F5 fixtureDrops：洗碗机去门抽/层板/底板、水槽去层板、跨柜、删除还原
 *   F6 fixtureSchedule / counterReference：点位表、参考项
 *   P normalizeWall 保留新字段且幂等
 * ============================================================= */
import {
  FIXTURES, fixtureById, fixtureSpec, fixtureName, fixtureNicheText,
  FIXTURE_CATS, COUNTER_DEFAULT, COUNTER_MATS, UTILITY_NAMES, fixtureGlyphSvg,
} from '../src/data/fixtures.js';
import {
  normalizeCounter, normalizeCutouts, nextFixtureId, clampFixture, normalizeFixtures,
  makeFixture, fixtureRect, facadeRect, counterRuns, runAtX, fixtureCutouts,
  fixturesForCabinet, fixtureDrops, fixtureSchedule, counterReference,
} from '../src/core/fixtures.js';
import { normalizeWall } from '../src/core/persist.js';

const log = [];
const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);
const W = { id: 'w1', name: '主墙', length: 3600, height: 2800, thickness: 120, counter: { ...COUNTER_DEFAULT }, cutouts: [], fixtures: [] };
/* 单测里的墙默认「已开启台面」（场景开启后的状态）；旧工程默认关由 P3 单独验证 */
const wall = (over = {}) => ({ ...W, counter: { ...W.counter, on: true }, cutouts: [], fixtures: [], ...over });
const cab = (over = {}) => ({
  id: 'cb1', name: '地柜', x: 0, y: 1980, w: 600, h: 820, d: 600,
  wallId: 'w1', side: 1, rotation: 0, specs: { top: 0, bottom: 100, thick: 18 },
  cells: [{ x: 0, y: 0, w: 600, h: 300, type: 'drawer' }, { x: 0, y: 300, w: 600, h: 420, type: 'door' }],
  panels: [], decos: [], ...over,
});

/* ---------------- F1 目录 ---------------- */
{
  ok('F1.1 14 件功能件、id 唯一', FIXTURES.length >= 14 && new Set(FIXTURES.map((f) => f.id)).size === FIXTURES.length, String(FIXTURES.length));
  ok('F1.2 每件必有 id/name/cat/install/panel/niche/drops/glyph',
    FIXTURES.every((f) => f.id && f.name && f.cat && f.install && f.panel && f.niche && f.drops && f.glyph));
  ok('F1.3 cat 都在目录里、install 合法',
    FIXTURES.every((f) => FIXTURE_CATS.some((c) => c.id === f.cat)
      && ['counter', 'cabinet', 'wall', 'bay'].includes(f.install)));
  ok('F1.4 台面开孔件都有 cutout，且开孔 ≤ 面板',
    FIXTURES.filter((f) => f.install === 'counter').every((f) => f.cutout && f.cutout.w <= f.panel.w && f.cutout.h > 0),
    FIXTURES.filter((f) => f.install === 'counter').map((f) => f.id).join(','));
  ok('F1.5 嵌入件的 niche 尺寸与面板自洽（净宽 ≤ 面板宽）',
    FIXTURES.filter((f) => f.install === 'cabinet').every((f) => f.niche.w <= f.panel.w + 10));
  ok('F1.6 点位类型都有中文名', FIXTURES.every((f) => (f.utilities || []).every((u) => UTILITY_NAMES[u.t])));
  ok('F1.7 灶具开孔 680×350 R10，灶下通风 ≥100cm²',
    fixtureById('hob').cutout.w === 680 && fixtureById('hob').cutout.h === 350
    && fixtureById('hob').cutout.r === 10 && fixtureById('hob').vent.area === 10000);
  ok('F1.8 洗碗机预留 600×780×580 且点位在邻柜',
    JSON.stringify(fixtureById('dishwasher').niche) === JSON.stringify({ w: 600, h: 780, d: 580 })
    && fixtureById('dishwasher').utilities.every((u) => u.where === 'adjacent'));
  ok('F1.9 冰箱（独立/嵌入）都在 P0 目录里', !!fixtureById('fridge-free') && !!fixtureById('fridge-builtin'));
  ok('F1.10 阳台洗手盆/洗衣机/烘干机都在目录里',
    !!fixtureById('basin') && !!fixtureById('washer') && !!fixtureById('dryer'));
  const fx = { kind: 'hob', spec: { cutout: { w: 700, h: 400 } } };
  ok('F1.11 spec 覆盖 cutout（自留灶 700×400），不污染目录',
    fixtureSpec(fx).cutout.w === 700 && fixtureSpec(fx).cutout.h === 400
    && fixtureById('hob').cutout.w === 680);
  ok('F1.12 fixtureName 自定义名优先 / fixtureNicheText 格式',
    fixtureName({ kind: 'sink', name: '大单槽' }) === '大单槽' && fixtureName({ kind: 'sink' }) === '水槽'
    && fixtureNicheText({ kind: 'dishwasher' }) === '600 × 780 × 580');
  ok('F1.13 图标是可解析的 SVG 字符串',
    FIXTURES.every((f) => /^<svg[^>]*>[\s\S]*<\/svg>$/.test(fixtureGlyphSvg(f.id))));
  ok('F1.14 台面材质有参考价', Object.values(COUNTER_MATS).every((m) => m.price > 0));
}

/* ---------------- F2 实例规范化 ---------------- */
{
  const w = wall();
  ok('F2.1 缺省台面参数回落 COUNTER_DEFAULT', JSON.stringify(normalizeCounter(undefined)) === JSON.stringify(COUNTER_DEFAULT));
  ok('F2.2 台面脏数据夹取/回落', normalizeCounter({ thick: 999, overhang: -3, mat: 'xxx' }).thick === 60
    && normalizeCounter({ mat: 'xxx' }).mat === 'quartz');
  const c = clampFixture(w, { kind: 'sink', x: 99999, y: 99999, w: 800, h: 650, side: -7 });
  ok('F2.3 功能位夹进墙内、side 归一', c.x === 2800 && c.y === 2150 && c.side === -1, JSON.stringify(c));
  ok('F2.4 未知 kind 回落首件', clampFixture(w, { kind: 'nope' }).kind === FIXTURES[0].id);
  const list = normalizeFixtures([
    { kind: 'hob', x: 1200, y: 1940, w: 750, h: 0 },
    { id: 'fx1', kind: 'sink', x: 200, y: 1940, w: 800, h: 650 },
    null, 'bad',
  ], w);
  ok('F2.5 脏数据丢弃、合法项保留', list.length === 2);
  ok('F2.6 id 自动补齐且唯一', new Set(list.map((f) => f.id)).size === 2 && list.every((f) => /^fx\d+$/.test(f.id)),
    JSON.stringify(list.map((f) => f.id)));
  ok('F2.7 nextFixtureId 接着最大编号', nextFixtureId({ fixtures: [{ id: 'fx7' }] }) === 'fx8');
  const m = makeFixture(w, 'dishwasher', { x: 600 });
  ok('F2.8 makeFixture 用目录默认尺寸并以地面为基准', m.w === 600 && m.h === 780 && m.y === 2020, JSON.stringify(m));
  const mk = makeFixture(w, 'sink', { x: 400 });
  ok('F2.9 counter 类 h = 台面下让位高度', mk.h === fixtureById('sink').under, JSON.stringify(mk));
  ok('F2.10 spec 白名单：无关字段被丢弃',
    JSON.stringify(clampFixture(w, { kind: 'hob', spec: { cutout: { w: 700, junk: 1 }, evil: 1 } }).spec)
      === JSON.stringify({ cutout: { w: 700 } }));
  ok('F2.11 fixtureRect 统一矩形口径',
    JSON.stringify(fixtureRect({ x: 100, y: 200, w: 600, h: 400 }))
      === JSON.stringify({ x1: 100, x2: 700, y1: 200, y2: 600 }));
  ok('F2.12 手挖孔规范化（含圆角夹取与小尺寸下限）',
    normalizeCutouts([{ w: 10, h: 10, r: 999, label: '自留盆' }, null], w)[0].w === 40
    && normalizeCutouts([{ w: 650, h: 350, x: 100, y: 120 }], w)[0].y === 120);
}

/* ---------------- F3 台面派生 ---------------- */
{
  const w = wall();
  const cs = [cab({ x: 0, id: 'cb1' }), cab({ x: 600, id: 'cb2' }), cab({ x: 1200, id: 'cb3' })];
  const runs = counterRuns(w, cs, 1);
  ok('F3.1 三个等高相邻地柜合成一段', runs.length === 1, JSON.stringify(runs));
  ok('F3.2 台面顶 = 柜身顶 − 板厚；完成面离地 840',
    runs[0].topY === 1980 - 20 && w.height - runs[0].topY === 840);
  ok('F3.3 台面深 = 柜深 + 前伸', runs[0].depth === 620);
  ok('F3.4 run 记录覆盖的柜体 id', runs[0].cabIds.length === 3 && runs[0].cabIds[2] === 'cb3');
  const hi = [cab({ x: 0, id: 'cb1', y: 1960, h: 840 }), cab({ x: 600, id: 'cb2' })];
  const r2 = counterRuns(w, hi, 1);
  ok('F3.5 顶高不同 → 高低台自动分成两段', r2.length === 2 && r2[0].topY !== r2[1].topY, JSON.stringify(r2));
  ok('F3.6 有间隙（>30）不合并', counterRuns(w, [cab({ x: 0 }), cab({ x: 700 })], 1).length === 2);
  ok('F3.7 吊柜不进台面', counterRuns(w, [cab({ y: 0, h: 700 })], 1).length === 0);
  ok('F3.8 另一面墙的柜体不算', counterRuns(w, [cab({ wallId: 'w2' })], 1).length === 0);
  ok('F3.9 背面墙（side=-1）单独成段',
    counterRuns(w, [cab({ side: -1 })], 1).length === 0 && counterRuns(w, [cab({ side: -1 })], -1).length === 1);
  ok('F3.10 counter.on=false 关闭台面', counterRuns({ ...w, counter: { ...w.counter, on: false } }, cs, 1).length === 0);
  ok('F3.11 改柜布局台面自动跟随（实时派生）',
    counterRuns(w, [cab({ x: 0 }), cab({ x: 600 }), cab({ x: 1200 }), cab({ x: 1800 })], 1)[0].x2 === 2400);
  ok('F3.12 runAtX 按 x 找段', runAtX(r2, 300) === r2[0] && runAtX(r2, 900) === r2[1]);
}

/* ---------------- F4 开孔 ---------------- */
{
  const cs = [cab({ x: 0, id: 'cb1' }), cab({ x: 600, id: 'cb2' }), cab({ x: 1200, id: 'cb3' }),
    cab({ x: 1800, id: 'cb4' }), cab({ x: 2400, id: 'cb5' }), cab({ x: 3000, id: 'cb6' })];
  const sink = makeFixture(wall({}), 'sink', { x: 100, y: 1960 });
  const hob = makeFixture(wall({}), 'hob', { id: 'fx2', x: 2000, y: 1960 });
  const w = wall({ fixtures: [sink, hob] });
  const cuts = fixtureCutouts(w, cs);
  ok('F4.1 两个台上器具派生两个孔', cuts.length === 2 && cuts.every((c) => c.src === 'fixture'));
  const csink = cuts.find((c) => c.fid === sink.id);
  const chob = cuts.find((c) => c.fid === hob.id);
  ok('F4.2 水槽开孔 720×380 R20', csink.w === 720 && csink.h === 380 && csink.r === 20);
  ok('F4.3 灶具开孔 680×350 R10', chob.w === 680 && chob.h === 350 && chob.r === 10);
  ok('F4.4 孔中心与器具中心同轴', Math.abs(csink.x + csink.w / 2 - 100 - sink.w / 2) < 1);
  ok('F4.5 孔沿台面进深居中', Math.abs(csink.y + csink.h / 2 - csink.depth / 2) < 1);
  const w2 = wall({ fixtures: [{ ...sink, spec: { cutout: { w: 650, h: 400 } } }] });
  ok('F4.6 改开孔尺寸（自留盆）孔跟随', fixtureCutouts(w2, cs)[0].w === 650);
  const w3 = wall({ fixtures: [{ ...sink, x: 700 }] });
  ok('F4.7 移动器具孔跟着走', fixtureCutouts(w3, cs)[0].x !== csink.x);
  ok('F4.8 删除器具孔消失', fixtureCutouts(wall({}), cs).length === 0);
  const w4 = wall({ cutouts: [{ id: 'cut1', x: 2500, y: 120, w: 650, h: 350, label: '自留灶' }] });
  const manual = fixtureCutouts(w4, cs);
  ok('F4.9 手挖孔进入开孔全集', manual.length === 1 && manual[0].src === 'manual' && manual[0].label === '自留灶');
  ok('F4.10 手挖孔与自动孔并存', fixtureCutouts(wall({ fixtures: [hob], cutouts: w4.cutouts }), cs).length === 2);
}

/* ---------------- F5 非破坏性 drops ---------------- */
{
  const cs = [cab({ x: 0, id: 'cb1' }), cab({ x: 600, id: 'cb2' })];
  const dw = makeFixture(wall({}), 'dishwasher', { x: 0, y: 2020 });
  const w = wall({ fixtures: [dw] });
  const cb = cs[0];
  const hits = fixturesForCabinet(cb, w);
  ok('F5.1 功能位与柜体相交（同墙同面）', hits.length === 1 && hits[0].fx.id === dw.id);
  ok('F5.2 相邻柜不被误判', fixturesForCabinet(cs[1], w).length === 0);
  const d = fixtureDrops(cb, w);
  ok('F5.3 洗碗机覆盖区去掉门/抽格', d.cells.length === 2, JSON.stringify(d.cells));
  ok('F5.4 洗碗机去掉层板', d.shelves.length === 1, JSON.stringify(d.shelves));
  ok('F5.5 洗碗机扣底板 / 背板 / 踢脚结构', d.hideParts.bottom === true && d.hideParts.back === true && d.hideParts.kick === true);
  ok('F5.6 front:panel 补一块同饰面装饰门', d.decorDoors.length === 1 && d.decorDoors[0].label.includes('同饰面门'));
  ok('F5.7 加工项含过管孔', d.extras.some((e) => e.type === 'pipeHole'));
  ok('F5.8 cells 数据一处未改', cb.cells.length === 2 && cb.cells[1].type === 'door' && cb.panels.length === 0);
  ok('F5.9 删除功能位即原样恢复', fixtureDrops(cb, wall({})).has === false && fixtureDrops(cb, wall({})).cells.length === 0);
  const sink = makeFixture(wall({}), 'sink', { x: 0, y: 1960 });
  const ds = fixtureDrops(cb, wall({ fixtures: [sink] }));
  ok('F5.10 水槽只去层板、不动门板', ds.shelves.length === 1 && ds.cells.length === 0,
    JSON.stringify({ s: ds.shelves.length, c: ds.cells.length }));
  ok('F5.11 水槽产生底板防水加工项', ds.extras.some((e) => e.type === 'waterproof'));
  const hob = makeFixture(wall({}), 'hob', { x: 0, y: 1960 });
  const dh = fixtureDrops(cb, wall({ fixtures: [hob] }));
  ok('F5.12 灶位产生 ≥100cm² 通风孔加工项', dh.extras.some((e) => e.type === 'ventHole'));
  const hood = makeFixture(wall({}), 'hood-wall', { x: 0, y: 100, w: 900, h: 500 });
  const wide = cab({ x: 0, w: 1200, y: 0, h: 700 });
  const dcross = fixtureDrops(wide, wall({ fixtures: [hood] }));
  ok('F5.13 跨柜功能位命中（900 宽烟机落在 1200 柜）', dcross.has === true && dcross.hits.length === 1);
  ok('F5.14 背面墙功能位不影响正面柜', fixturesForCabinet(cb, wall({ fixtures: [{ ...dw, side: -1 }] })).length === 0);
  ok('F5.15 装饰门尺寸与柜身内覆盖区一致（680 高，柜身 720）', d.decorDoors[0].w === 600 && d.decorDoors[0].h === 680);
  ok('F5.16 facadeRect 普通柜 = x/y/w/h',
    JSON.stringify(facadeRect(cb)) === JSON.stringify({ x1: 0, x2: 600, y1: 1980, y2: 2800 }));
}

/* ---------------- F6 点位表 / 参考项 ---------------- */
{
  const cs = [cab({ x: 0, id: 'cb1' }), cab({ x: 600, id: 'cb2' }), cab({ x: 1200, id: 'cb3' }),
    cab({ x: 1800, id: 'cb4' }), cab({ x: 2400, id: 'cb5' }), cab({ x: 3000, id: 'cb6' })];
  const w = wall({
    fixtures: [
      makeFixture(wall({}), 'sink', { x: 100, y: 1960 }),
      makeFixture(wall({}), 'hob', { x: 2100, y: 1960 }),
      makeFixture(wall({}), 'dishwasher', { x: 600, y: 2020 }),
    ],
    cutouts: [{ id: 'cut1', x: 2600, y: 120, w: 650, h: 350, label: '自留灶' }],
  });
  const sch = fixtureSchedule(w, cs);
  ok('F6.1 点位表 3 行、编号 F1..F3', sch.rows.length === 3 && sch.rows[2].no === 'F3');
  ok('F6.2 点位表含台面完成面高', sch.rows[0].counterTop === 840);
  ok('F6.3 点位表含开孔尺寸与边距', /720 × 380/.test(sch.rows[0].cut) && sch.rows[0].cutMargin != null,
    JSON.stringify({ c: sch.rows[0].cut, m: sch.rows[0].cutMargin }));
  ok('F6.4 点位表含净空要求', sch.rows[2].niche === '600 × 780 × 580');
  ok('F6.5 水电点位有编号/离地高/位置',
    sch.rows[0].utilities.length === 3 && sch.rows[0].utilities[0].no === 'F1-1'
    && sch.rows[0].utilities[0].h === 400 && sch.rows[0].utilities[0].where === 'inside');
  ok('F6.6 洗碗机点位在相邻柜', sch.rows[2].utilities.every((u) => u.where === 'adjacent'));
  ok('F6.7 点位表备注带安装提示', sch.rows[2].note.length > 10);
  ok('F6.8 开孔图数据含 3 个孔（2 自动 + 1 手挖；洗碗机无台面孔）', sch.cutouts.length === 3);
  const ref = counterReference(w, cs);
  ok('F6.9 参考项含台面/挡水/开孔三类', ref.items.length === 3, JSON.stringify(ref.items));
  ok('F6.10 台面按延米（3.6m × 580）', ref.items[0].qty === 3.6 && ref.items[0].amount === 2088);
  ok('F6.11 开孔加工按个数', ref.items[2].qty === 3 && ref.items[2].amount === 360);
  ok('F6.12 参考项总额 = 分项之和', ref.total === ref.items.reduce((a, x) => a + x.amount, 0));
  ok('F6.13 关台面时参考项为空', counterReference({ ...w, counter: { ...w.counter, on: false } }, cs).total === 0);
}

/* ---------------- P 持久化 ---------------- */
{
  const raw = {
    id: 'w1', name: '主墙', length: 3600, height: 2800,
    counter: { on: true, thick: 20, mat: 'quartz' },
    cutouts: [{ id: 'cut1', x: 100, y: 100, w: 650, h: 350 }],
    fixtures: [makeFixture(W, 'sink', { x: 100, y: 1960 })],
    openings: [],
  };
  const a = normalizeWall(raw, 0);
  ok('P1 normalizeWall 保留 counter / cutouts / fixtures',
    a.counter && a.counter.on === true && a.cutouts.length === 1 && a.fixtures.length === 1);
  const b = normalizeWall(a, 0);
  ok('P2 二次规范化幂等', JSON.stringify(a) === JSON.stringify(b));
  ok('P3 旧工程（无新字段）回落默认值：台面默认关、开孔/功能位为空',
    normalizeWall({ id: 'w1', length: 4200, height: 2800 }, 0).fixtures.length === 0
    && normalizeWall({ id: 'w1', length: 4200, height: 2800 }, 0).counter.on === false);
}

console.log(log.join('\n'));
const fails = log.filter((l) => l.startsWith('FAIL')).length;
process.exit(fails ? 1 : 0);
