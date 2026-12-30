/* =============================================================
 * M20 单测：板材单价自定义（纯函数）
 *   node qa/unit-boardprice.mjs
 *
 * 覆盖：
 *   1) boardUnitPrice 默认价 / 覆盖价 / 非法回落 / 板材 key 回落
 *   2) normalizeBoardPrices 只保留「合法、>0、与默认不同」的覆盖，保留 2 位小数
 *   3) summarizeParts({boardPrices}) 柜体 / 柜门成本与 boardTypes 单价跟着变
 *   4) normalizeProject / snapshot 往返保留 boardPrices（旧工程缺省 {}）
 * ============================================================= */
import { BOARD_TYPES, boardUnitPrice, normalizeBoardPrices } from '../src/data/prices.js';
import { summarizeParts } from '../src/core/parts.js';
import { normalizeProject } from '../src/core/persist.js';

const log = [];
const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);

/* ---------- 1. boardUnitPrice ---------- */
ok('P1.1 缺省取 BOARD_TYPES 默认价', boardUnitPrice('particle', {}) === 118 && boardUnitPrice('solid') === 320);
ok('P1.2 覆盖价优先', boardUnitPrice('particle', { particle: 200 }) === 200);
ok('P1.3 非法覆盖（0 / 负数 / 字符串 / NaN）回落默认',
  boardUnitPrice('particle', { particle: 0 }) === 118
  && boardUnitPrice('particle', { particle: -10 }) === 118
  && boardUnitPrice('particle', { particle: 'abc' }) === 118
  && boardUnitPrice('particle', { particle: null }) === 118);
ok('P1.4 未知板材 key 回落颗粒板口径', boardUnitPrice('nope', { nope: 999 }) === 118);
ok('P1.5 支持小数单价（保留两位）', boardUnitPrice('plywood', { plywood: 158.456 }) === 158.46);

/* ---------- 2. normalizeBoardPrices ---------- */
{
  const n1 = normalizeBoardPrices({ particle: 200, plywood: 158, blockboard: 0, solid: 'x', other: 50 });
  ok('P2.1 只保留合法且与默认不同的覆盖', JSON.stringify(n1) === JSON.stringify({ particle: 200 }), JSON.stringify(n1));
  ok('P2.2 与默认价相同的值不落库', Object.keys(normalizeBoardPrices({ particle: 118 })).length === 0);
  ok('P2.3 非对象 / 缺省 → {}', Object.keys(normalizeBoardPrices(null)).length === 0
    && Object.keys(normalizeBoardPrices(undefined)).length === 0
    && Object.keys(normalizeBoardPrices([1, 2])).length === 0);
  ok('P2.4 小数四舍五入到 2 位', normalizeBoardPrices({ solid: 310.126 }).solid === 310.13);
  ok('P2.5 幂等：再规范一次结果不变', JSON.stringify(normalizeBoardPrices(n1)) === JSON.stringify(n1));
}

/* ---------- 3. summarizeParts 成本口径 ---------- */
{
  const parts = [
    { role: 'side', mat: 'cream', T: 18, netL: 1000, netW: 1000, qty: 1, bandM: 1 },   // 1㎡ 柜体板
    { role: 'door', mat: 'cream', T: 18, netL: 1000, netW: 500, qty: 1, bandM: 1 },    // 0.5㎡ 柜门板
  ];
  const base = summarizeParts(parts, { boardBody: 'particle', boardDoor: 'particle' });
  ok('P3.1 默认：柜体 118 元/㎡ ×1㎡ = 118', base.cost.boardBody === 118 && base.boardTypes.bodyUnit === 118, JSON.stringify(base.cost));
  ok('P3.2 默认：柜门 118 元/㎡ ×0.5㎡ = 59', base.cost.boardDoor === 59 && base.boardTypes.doorUnit === 118);

  const custom = summarizeParts(parts, {
    boardBody: 'particle', boardDoor: 'particle', boardPrices: { particle: 200 },
  });
  ok('P3.3 覆盖颗粒板 200：柜体 200、柜门 100',
    custom.cost.boardBody === 200 && custom.cost.boardDoor === 100,
    JSON.stringify(custom.cost));
  ok('P3.4 boardTypes 单价跟着覆盖', custom.boardTypes.bodyUnit === 200 && custom.boardTypes.doorUnit === 200);
  ok('P3.5 材料 / 总价随之重算',
    custom.cost.material === base.cost.material + (200 - 118) + (100 - 59)
    && custom.cost.total === Math.round(custom.cost.material * 2.2),
    `${base.cost.material} → ${custom.cost.material} / total ${custom.cost.total}`);
  ok('P3.6 分组 unit 与覆盖价一致（18mm 系数 1）',
    custom.groups.filter((g) => g.cat === 'body').every((g) => g.unit === 200)
    && custom.groups.filter((g) => g.cat === 'door').every((g) => g.unit === 200));

  const split = summarizeParts(parts, {
    boardBody: 'particle', boardDoor: 'plywood', boardPrices: { particle: 200, plywood: 180 },
  });
  ok('P3.7 柜体颗粒板 200 + 柜门多层板 180 分开计价',
    split.cost.boardBody === 200 && split.cost.boardDoor === 90
    && split.boardTypes.bodyUnit === 200 && split.boardTypes.doorUnit === 180,
    JSON.stringify(split.cost));

  ok('P3.8 无 boardPrices 参数时与旧版完全一致',
    JSON.stringify(base) === JSON.stringify(summarizeParts(parts, { boardBody: 'particle', boardDoor: 'particle', boardPrices: {} })));
}

/* ---------- 4. 持久化往返 ---------- */
{
  const room = {
    w: 1800, h: 2400, walls: [{ id: 'w1', length: 1800, height: 2400 }], cabinets: [], blocks: [],
  };
  const raw = { app: 'guilifang', schema: 3, theme: 'light', styleIdx: 0, currentCanvas: 0,
    canvases: [room], boardBody: 'particle', boardDoor: 'plywood', boardPrices: { particle: 210, plywood: 180, solid: 320, bad: 1 } };
  const res = normalizeProject(JSON.parse(JSON.stringify(raw)));
  ok('P4.1 normalizeProject 保留有效覆盖、剔除默认/未知项',
    res.ok && JSON.stringify(res.data.boardPrices) === JSON.stringify({ particle: 210, plywood: 180 }),
    JSON.stringify(res.ok && res.data.boardPrices));
  const old = normalizeProject({ app: 'guilifang', schema: 3, canvases: [room] });
  ok('P4.2 旧工程无 boardPrices → {}', old.ok && JSON.stringify(old.data.boardPrices) === '{}');
}

console.log(log.join('\n'));
const fails = log.filter((l) => l.startsWith('FAIL')).length;
process.exit(fails ? 1 : 0);
