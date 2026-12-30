/* =============================================================
 * M19 单测：功能位六条体检规则（纯函数）
 *   node qa/unit-checks-fx.mjs
 *
 * 每条规则都验「正例触发 / 反例不触发 / 删除功能位无残留」。
 * ============================================================= */
import { checkRoom, CHECK_RULE_NAMES } from '../src/core/checks.js';
import { makeFixture } from '../src/core/fixtures.js';
import { COUNTER_DEFAULT } from '../src/data/fixtures.js';

const log = [];
const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);
const W = { id: 'w1', name: '主墙', length: 3600, height: 2800, thickness: 120, openings: [], counter: { ...COUNTER_DEFAULT }, cutouts: [], fixtures: [] };
const wall = (fxs = []) => ({ ...W, fixtures: fxs });
const cab = (over = {}) => ({
  id: 'cb1', name: '地柜', x: 0, y: 1980, w: 600, h: 820, d: 600,
  wallId: 'w1', side: 1, rotation: 0, specs: { top: 0, bottom: 100, thick: 18 },
  cells: [{ x: 0, y: 0, w: 600, h: 720, type: 'door', mat: 'cream', hinge: 'left', handle: 'bar', leaves: 1 }],
  panels: [], ...over,
});
const room = (w, cabs = [cab()]) => ({ walls: [w], cabinets: cabs, activeWallIdx: 0 });
const fx = (kind, x, y, over = {}) => makeFixture(W, kind, { x, y, ...over });
const rules = (r, key) => checkRoom(r).issues.filter((i) => i.rule === key);
const issues = (r) => checkRoom(r).issues;

/* ---------------- 规则名 / 基线 ---------------- */
{
  ok('C0.1 六条规则都有中文名',
    ['fx-fit-width', 'fx-fit-height', 'fx-fit-depth', 'fx-hood-align', 'fx-dish-near-sink', 'fx-oven-under-hob']
      .every((k) => CHECK_RULE_NAMES[k]));
  ok('C0.2 无功能位时零功能位提醒', rules(room(wall()), 'fx-fit-width').length === 0
    && issues(room(wall())).filter((i) => i.rule.startsWith('fx-')).length === 0);
}

/* ---------------- fx-fit-width ---------------- */
{
  const dw = fx('dishwasher', 0, 2020, { w: 520 });
  ok('C1.1 洗碗机位只有 520 宽 → 净宽警告', rules(room(wall([dw])), 'fx-fit-width').length === 1,
    JSON.stringify(rules(room(wall([dw])), 'fx-fit-width')));
  ok('C1.2 警告文案含需求净宽 600', /600/.test(rules(room(wall([dw])), 'fx-fit-width')[0].message));
  const good = fx('dishwasher', 0, 2020);
  ok('C1.3 600 宽洗碗机位（柜也是 600）不报警', rules(room(wall([good])), 'fx-fit-width').length === 0);
  const narrowCab = cab({ w: 500, cells: [{ x: 0, y: 0, w: 500, h: 720, type: 'door' }] });
  ok('C1.4 覆盖柜跨度不足也报警', rules(room(wall([good]), [narrowCab]), 'fx-fit-width').length === 1);
  ok('C1.5 issue 带 fixtureId/wallId 供定位',
    rules(room(wall([dw])), 'fx-fit-width')[0].fixtureId === dw.id
    && rules(room(wall([dw])), 'fx-fit-width')[0].wallId === 'w1');
}

/* ---------------- fx-fit-height ---------------- */
{
  const short = fx('dishwasher', 0, 2200, { h: 600 });
  ok('C2.1 洗碗机开口 600 高 → 净高警告', rules(room(wall([short])), 'fx-fit-height').length === 1);
  ok('C2.2 文案含需求 780', /780/.test(rules(room(wall([short])), 'fx-fit-height')[0].message));
  ok('C2.3 780 高不报警', rules(room(wall([fx('dishwasher', 0, 2020)])), 'fx-fit-height').length === 0);
  ok('C2.4 灶位（台面开孔类）不走净高规则',
    rules(room(wall([fx('hob', 1000, 1960)])), 'fx-fit-height').length === 0);
}

/* ---------------- fx-fit-depth ---------------- */
{
  const shallow = cab({ d: 500 });
  const dw = fx('dishwasher', 0, 2020);
  ok('C3.1 柜深 500 < 洗碗机需 580 → 净深警告', rules(room(wall([dw]), [shallow]), 'fx-fit-depth').length === 1);
  ok('C3.2 柜深 600 不报警', rules(room(wall([dw]), [cab()]), 'fx-fit-depth').length === 0);
  const ov = fx('steam-oven', 0, 2150);
  ok('C3.3 蒸烤箱在 500 深柜里报警（需 ≥560）', rules(room(wall([ov]), [shallow]), 'fx-fit-depth').length === 1);
  ok('C3.4 无覆盖柜时不臆测进深', rules(room(wall([dw]), []), 'fx-fit-depth').length === 0);
}

/* ---------------- fx-hood-align ---------------- */
{
  const hob = fx('hob', 2000, 1960);
  const no = room(wall([hob]));
  ok('C4.1 有灶无烟机 → 建议补烟机', rules(no, 'fx-hood-align').length === 1
    && /没有烟机/.test(rules(no, 'fx-hood-align')[0].message));
  const good = fx('hood-wall', 2000 - 75, 900, { w: 900, h: 500 });
  ok('C4.2 同轴烟机（中心差 0）不报警', rules(room(wall([hob, good])), 'fx-hood-align').length === 0,
    JSON.stringify(rules(room(wall([hob, good])), 'fx-hood-align')));
  const off = fx('hood-wall', 2000 - 75 + 120, 900, { w: 900, h: 500 });
  const r3 = rules(room(wall([hob, off])), 'fx-hood-align');
  ok('C4.3 中心偏 120 → 同轴建议', r3.length === 1 && /偏 120/.test(r3[0].message), JSON.stringify(r3));
  const far = fx('hood-wall', 200, 900, { w: 900, h: 500 });
  ok('C4.4 烟机离太远等同无烟机', /没有烟机/.test(rules(room(wall([hob, far])), 'fx-hood-align')[0].message));
  ok('C4.5 hood-side 也算烟机',
    rules(room(wall([hob, fx('hood-side', 2000 - 75, 1300, { w: 900, h: 400 })])), 'fx-hood-align').length === 0);
}

/* ---------------- fx-dish-near-sink ---------------- */
{
  const dw = fx('dishwasher', 0, 2020);
  ok('C5.1 无水槽 → 警告', rules(room(wall([dw])), 'fx-dish-near-sink').length === 1);
  const nearSink = fx('sink', 600, 1960);
  ok('C5.2 紧邻水槽不报警', rules(room(wall([dw, nearSink])), 'fx-dish-near-sink').length === 0);
  const farSink = fx('sink', 3200, 1960, { w: 400 });
  const r = rules(room(wall([dw, farSink])), 'fx-dish-near-sink');
  ok('C5.3 距水槽 3100 > 3000 → 警告', r.length === 1 && /3000/.test(r[0].message), JSON.stringify(r));
  ok('C5.4 阳台洗手盆也算水槽位',
    rules(room(wall([dw, fx('basin', 600, 1960)])), 'fx-dish-near-sink').length === 0);
}

/* ---------------- fx-oven-under-hob ---------------- */
{
  const hob = fx('hob', 2000, 1960);
  const oven = fx('steam-oven', 2000 - 50, 2200);
  const r = rules(room(wall([hob, oven])), 'fx-oven-under-hob');
  ok('C6.1 蒸烤箱在灶正下方 → 警告', r.length === 1 && /正下方/.test(r[0].message), JSON.stringify(r));
  ok('C6.2 移到邻跨（中心差 >200）不报警',
    rules(room(wall([hob, fx('steam-oven', 2600, 2200)])), 'fx-oven-under-hob').length === 0);
  ok('C6.3 在灶上方不算「灶下」',
    rules(room(wall([hob, fx('steam-oven', 2000 - 50, 1000)])), 'fx-oven-under-hob').length === 0);
  ok('C6.4 消毒柜在灶下同样报警',
    rules(room(wall([hob, fx('sterilizer', 2000 - 50, 2200)])), 'fx-oven-under-hob').length === 1);
  ok('C6.5 无灶时不报警', rules(room(wall([oven])), 'fx-oven-under-hob').length === 0);
}

/* ---------------- 无残留 / 汇总 ---------------- */
{
  const fxs = [fx('hob', 2000, 1960), fx('dishwasher', 0, 2020, { w: 520 })];
  const withFx = issues(room(wall(fxs))).filter((i) => i.rule.startsWith('fx-'));
  const without = issues(room(wall())).filter((i) => i.rule.startsWith('fx-'));
  ok('C7.1 删除全部功能位后零残留', withFx.length > 0 && without.length === 0, String(withFx.length));
  const rep = checkRoom(room(wall(fxs)));
  ok('C7.2 summary 与 issues 一致', rep.summary.total === rep.issues.length
    && rep.summary.warn + rep.summary.tip === rep.issues.length);
  ok('C7.3 警告排在建议前', rep.issues.every((it, i) => i === 0 || rep.issues[i - 1].level !== 'tip' || it.level === 'tip'));
  ok('C7.4 key 全局唯一', new Set(rep.issues.map((i) => i.key)).size === rep.issues.length);
}

console.log(log.join('\n'));
const fails = log.filter((l) => l.startsWith('FAIL')).length;
process.exit(fails ? 1 : 0);
