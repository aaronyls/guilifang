/* =============================================================
 * 面积口径单测（M9 / T4.3）：node qa/unit-area.mjs
 *
 * 覆盖 part.js 的三个入口，锁定「口径唯一」：
 *   1) cabinetFacadeRect(cb)      立面投影矩形 —— 旋转柜的沿墙跨度不是 cb.w
 *   2) wallProjectionArea(wall)   单墙并集（重叠柜体只算一次）
 *      cabinetFootprintArea(room) 多墙 = 各墙分别并集后**相加**
 *        ⚠️ 这是本轮的修正点：不同墙的投影面不同，跨墙合并 X 区间会把
 *        两面墙上「同一沿墙位置」的柜子误算成一个。
 *   3) roomPlanFootprintArea(room) 平面轮廓并集（占地口径，走 outlineUnionArea）
 *
 * 旋转不改变平面占地面积、圆角会减小它 —— 两条不变量也一起锁住。
 * ============================================================= */
import {
  cabinetFacadeRect, wallProjectionArea, cabinetFootprintArea, roomPlanFootprintArea,
} from '../src/core/parts.js';
import { cabinetPlanFrame } from '../src/core/cabinet.js';

const log = [];
const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);
const near = (a, b, tol = 0.01) => Math.abs(a - b) <= tol;

/* 柜体工厂：默认 900 宽 × 2000 高 × 600 深，贴墙 0 */
const cb = (o = {}) => ({
  id: o.id || 'cb1', name: o.name || '柜', wallId: o.wallId || 'w1',
  x: o.x || 0, y: o.y || 0, w: o.w == null ? 900 : o.w, h: o.h == null ? 2000 : o.h,
  d: o.d == null ? 600 : o.d, rotation: o.rotation || 0, side: 1,
  cornerR: o.cornerR || { tl: 0, tr: 0, br: 0, bl: 0 }, cells: [], specs: {}, decos: [],
});

const wallA = { id: 'w1', name: '墙A', length: 3000, height: 2800, angle: 0, x: 0, y: 0, thickness: 120 };
const wallB = { id: 'w2', name: '墙B', length: 2000, height: 2800, angle: 90, x: 3000, y: 0, thickness: 120 };
const room = (cabs, walls = [wallA]) => ({ id: 'c1', walls, activeWallIdx: 0, cabinets: cabs, blocks: [] });

/* ================= 1. 立面投影矩形：旋转感知 ================= */
const r0 = cabinetFacadeRect(cb());
ok('rotation=0：投影矩形 = (x, y, w, h)（与旧口径完全一致）',
  r0.x1 === 0 && r0.x2 === 900 && r0.y1 === 0 && r0.y2 === 2000, JSON.stringify(r0));

const r90 = cabinetFacadeRect(cb({ rotation: 90 }));
ok('rotation=90：沿墙跨度 = 进深 600（不是 900）', near(r90.x2 - r90.x1, 600), `span=${r90.x2 - r90.x1}`);
ok('rotation=90：高度不变（h 不随旋转变）', r90.y2 - r90.y1 === 2000);
const r180 = cabinetFacadeRect(cb({ rotation: 180 }));
ok('rotation=180：沿墙跨度回到 w=900', near(r180.x2 - r180.x1, 900), `span=${r180.x2 - r180.x1}`);
ok('rotation=90 的跨度 = cabinetPlanFrame.extent.u1（同一真相源）',
  near(r90.x2 - r90.x1, cabinetPlanFrame(cb({ rotation: 90 })).extent.u1));
ok('投影矩形带 x 偏移', near(cabinetFacadeRect(cb({ x: 1200 })).x1, 1200));

/* ================= 2. 单墙并集 ================= */
const single = wallProjectionArea({ cabinets: [cb()] });
ok('单柜投影面积 = 0.9 × 2.0 = 1.8 ㎡', near(single, 1.8), `${single}`);

const overlap = wallProjectionArea({ cabinets: [cb(), cb({ id: 'cb2' })] });
ok('完全重叠两柜：并集仍是 1.8 ㎡（不翻倍）', near(overlap, 1.8), `${overlap}`);

const adj = wallProjectionArea({ cabinets: [cb(), cb({ id: 'cb2', x: 900 })] });
ok('相邻两柜：并集 = 3.6 ㎡', near(adj, 3.6), `${adj}`);

const half = wallProjectionArea({ cabinets: [cb(), cb({ id: 'cb2', x: 450 })] });
ok('半重叠两柜：并集 = 1350 宽 × 2000 高 = 2.7 ㎡', near(half, 2.7), `${half}`);

ok('隐藏柜体不计面积', near(wallProjectionArea({ cabinets: [cb(), { ...cb({ id: 'cb2', x: 2000 }), hidden: true }] }), 1.8));

const rotArea = wallProjectionArea({ cabinets: [cb({ rotation: 90 })] });
ok('旋转 90° 的柜子按进深算投影（0.6 × 2.0 = 1.2 ㎡）', near(rotArea, 1.2), `${rotArea}`);

/* ================= 3. 多墙：按墙分组相加（本轮修正点） ================= */
const twoB = room([cb({ wallId: 'w1' }), cb({ id: 'cb2', wallId: 'w2' })], [wallA, wallB]);
const twoWall = cabinetFootprintArea(twoB);
ok('多墙：两面墙各一柜 → 2 × 1.8 = 3.6 ㎡（跨墙不合并区间）', near(twoWall, 3.6), `${twoWall}`);
ok('对照：跨墙合并会误算成 1.8 ㎡（旧行为）',
  near(wallProjectionArea({ cabinets: twoB.cabinets }), 1.8), '（仅作说明，不断言旧行为正确）');

const sameWallTwo = room([cb({ wallId: 'w1' }), cb({ id: 'cb2', wallId: 'w1' })], [wallA, wallB]);
ok('同墙两柜重叠 → 仍只算一次', near(cabinetFootprintArea(sameWallTwo), 1.8), `${cabinetFootprintArea(sameWallTwo)}`);

const orphan = room([cb({ wallId: 'wX' })], [wallA, wallB]);
ok('wallId 失效的柜子归到第一面墙（面积不丢）', near(cabinetFootprintArea(orphan), 1.8));

ok('单墙房间：cabinetFootprintArea 与 wallProjectionArea 完全一致',
  near(cabinetFootprintArea(room([cb()])), wallProjectionArea({ cabinets: [cb()] })));

/* ================= 4. 平面轮廓并集（占地口径） ================= */
const planOne = roomPlanFootprintArea(room([cb()]));
ok('矩形柜占地 = 0.9 × 0.6 = 0.54 ㎡', near(planOne, 0.54), `${planOne}`);

const planRot = roomPlanFootprintArea(room([cb({ rotation: 90 })]));
ok('旋转不改变占地面积（仍是 0.54 ㎡）', near(planRot, 0.54), `${planRot}`);

const planDup = roomPlanFootprintArea(room([cb(), cb({ id: 'cb2' })]));
ok('两柜完全重合 → 占地只算一次', near(planDup, 0.54), `${planDup}`);

const planTwo = roomPlanFootprintArea(room([cb(), cb({ id: 'cb2', x: 900 })]));
ok('两柜并排 → 占地 = 1.8 宽 × 0.6 = 1.08 ㎡', near(planTwo, 1.08), `${planTwo}`);

const planRound = roomPlanFootprintArea(room([cb({ cornerR: { tl: 0, tr: 0, br: 300, bl: 0 } })]));
ok('前侧圆角 R300 → 占地减少（< 0.54 且 > 0.5）', planRound < 0.54 && planRound > 0.5, `${planRound}`);

const planTwoWall = roomPlanFootprintArea(room(
  [cb({ wallId: 'w1' }), cb({ id: 'cb2', wallId: 'w2' })], [wallA, wallB],
));
ok('多墙：两面墙各一柜且平面不重叠 → 2 × 0.54 = 1.08 ㎡', near(planTwoWall, 1.08), `${planTwoWall}`);

const planBack = roomPlanFootprintArea(room([cb({ side: -1 })]));
ok('墙背面（side=-1）的柜子同样计入占地', near(planBack, 0.54), `${planBack}`);

ok('空房间 → 0', roomPlanFootprintArea({ walls: [wallA], cabinets: [], blocks: [] }) === 0);
ok('无 walls 的裸对象 → 0（安全降级）', roomPlanFootprintArea({ cabinets: [cb()] }) === 0);

/* ================= 5. 两个口径的关系 ================= */
const mix = room([cb({ d: 600 }), cb({ id: 'cb2', x: 900, rotation: 90 })]);
ok('投影面积与占地是两个不同口径（投影 3.0 ㎡ / 占地 1.08 ㎡）',
  near(cabinetFootprintArea(mix), 3.0) && near(roomPlanFootprintArea(mix), 1.08),
  `proj=${cabinetFootprintArea(mix)} plan=${roomPlanFootprintArea(mix)}`);

console.log(log.join('\n'));
const pass = log.filter((x) => x.startsWith('PASS')).length;
const fail = log.filter((x) => x.startsWith('FAIL')).length;
console.log(`\narea => ${pass} PASS / ${fail} FAIL`);
console.log(`### TALLY PASS=${pass} FAIL=${fail} SCRIPT=qa/unit-area.mjs`);
process.exit(fail ? 1 : 0);
