/* =============================================================
 * M16 单测：方案体检规则引擎（纯函数，无浏览器）
 *   node qa/unit-checks.mjs
 *
 * 锁：
 *   - 干净方案不误报（无 warn / 无 tip）
 *   - 每条规则都能在对应场景触发且值正确（越墙 / 重叠 / 门宽 / 门高 /
 *     抽屉高 / 柜深 / 柜高 / 层板跨度 / 小格 / 挂衣净高 / 挡住洞口）
 *   - 警告排在建议之前；结论只提醒、不改输入数据
 * ============================================================= */
import { checkRoom } from '../src/core/checks.js';

const log = [];
const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);

const wall = (over = {}) => ({ id: 'w1', name: '墙 1', length: 3000, height: 2400, angle: 0, x: 0, y: 0, thickness: 120, ...over });
const cab = (over = {}) => ({
  id: 'c1', name: '柜 1', wallId: 'w1', side: 1, x: 100, y: 100, w: 1200, h: 2000, d: 600, hidden: false,
  specs: { thick: 18, bodyMat: 'cream', labels: {} },
  cells: [
    { x: 0, y: 0, w: 600, h: 1000, type: 'door', leaves: 1, hinge: 'left', handle: 'bar', mat: 'cream' },
    { x: 600, y: 0, w: 600, h: 1000, type: 'door', leaves: 1, hinge: 'left', handle: 'bar', mat: 'cream' },
    { x: 0, y: 1000, w: 600, h: 1000, type: 'door', leaves: 1, hinge: 'left', handle: 'bar', mat: 'cream' },
    { x: 600, y: 1000, w: 600, h: 1000, type: 'door', leaves: 1, hinge: 'left', handle: 'bar', mat: 'cream' },
  ],
  panels: [], decos: [],
  ...over,
});
const roomOf = (cabs, w = wall()) => ({ walls: [w], activeWallIdx: 0, cabinets: cabs });
const rulesOf = (rep) => rep.issues.map((x) => x.rule);

/* ============ 1. 干净方案：不误报 ============ */
{
  const r = checkRoom(roomOf([cab()]));
  ok('干净方案（1200×2000 四门 / 深 600）零提醒', r.summary.total === 0, JSON.stringify(r.issues));
}
{
  /* 隐藏柜体不参与体检 */
  const r = checkRoom(roomOf([cab({ hidden: true, x: 9999 })]));
  ok('隐藏柜体不体检', r.summary.total === 0, JSON.stringify(r.issues));
}

/* ============ 2. 越墙 ============ */
{
  const r = checkRoom(roomOf([cab({ x: 2500, w: 800 })]));
  ok('柜体右端越墙 → warn over-wall', r.issues.some((i) => i.rule === 'over-wall' && i.level === 'warn' && i.message.includes('右端')), JSON.stringify(rulesOf(r)));
  const r2 = checkRoom(roomOf([cab({ x: 100, y: 2200, h: 800 })]));
  ok('柜体底部越墙 → warn over-wall（下沿）', r2.issues.some((i) => i.rule === 'over-wall' && i.message.includes('下沿')), JSON.stringify(rulesOf(r2)));
  const r3 = checkRoom(roomOf([cab({ x: -120, w: 800 })]));
  ok('柜体左端越墙 → warn over-wall（左端）', r3.issues.some((i) => i.rule === 'over-wall' && i.message.includes('左端')), JSON.stringify(rulesOf(r3)));
}

/* ============ 3. 同墙重叠 / 异面不报 ============ */
{
  const a = cab({ id: 'a', name: '柜 A', x: 100, w: 800 });
  const b = cab({ id: 'b', name: '柜 B', x: 500, w: 800 });
  const r = checkRoom(roomOf([a, b]));
  const hit = r.issues.find((i) => i.rule === 'cab-overlap');
  ok('同墙同面两柜重叠 → warn cab-overlap', !!hit && hit.level === 'warn' && hit.message.includes('400×2000'), hit && hit.message);
  const r2 = checkRoom(roomOf([{ ...a, side: 1 }, { ...b, side: -1 }]));
  ok('同墙不同面不算重叠', !r2.issues.some((i) => i.rule === 'cab-overlap'), JSON.stringify(rulesOf(r2)));
}

/* ============ 4. 门 / 抽屉 ============ */
{
  const wide = cab({ cells: [{ x: 0, y: 0, w: 1200, h: 2000, type: 'door', leaves: 1, handle: 'bar', mat: 'cream' }] });
  const r = checkRoom(roomOf([wide]));
  ok('单扇门宽 1200 > 600 → tip door-width', r.issues.some((i) => i.rule === 'door-width' && i.level === 'tip' && i.cellIndex === 0), JSON.stringify(r.issues));
  const dbl = cab({ cells: [{ x: 0, y: 0, w: 1200, h: 2000, type: 'door', leaves: 2, handle: 'none', mat: 'cream' }] });
  ok('1200 双开（每扇 ~598）不报门宽', !checkRoom(roomOf([dbl])).issues.some((i) => i.rule === 'door-width'));
  const tall = cab({ cells: [{ x: 0, y: 0, w: 600, h: 2200, type: 'door', leaves: 1, handle: 'bar', mat: 'cream' }] });
  ok('门板高 2200 > 2000 → tip door-height', checkRoom(roomOf([tall])).issues.some((i) => i.rule === 'door-height'));
  const dLow = cab({ cells: [{ x: 0, y: 0, w: 600, h: 100, type: 'drawer', handle: 'bar', mat: 'cream' }] });
  ok('抽屉面高 100 < 120 → tip drawer-height', checkRoom(roomOf([dLow])).issues.some((i) => i.rule === 'drawer-height' && i.message.includes('120')));
  const dHigh = cab({ cells: [{ x: 0, y: 0, w: 600, h: 450, type: 'drawer', handle: 'bar', mat: 'cream' }] });
  ok('抽屉面高 450 > 400 → tip drawer-height', checkRoom(roomOf([dHigh])).issues.some((i) => i.rule === 'drawer-height' && i.message.includes('400')));
  const dOk = cab({ cells: [{ x: 0, y: 0, w: 600, h: 350, type: 'drawer', handle: 'bar', mat: 'cream' }] });
  ok('抽屉面高 350（常规大抽屉）不报', !checkRoom(roomOf([dOk])).issues.some((i) => i.rule === 'drawer-height'));
}

/* ============ 5. 柜深 / 柜高 ============ */
{
  ok('柜深 300 < 350 → tip cab-depth', checkRoom(roomOf([cab({ d: 300 })])).issues.some((i) => i.rule === 'cab-depth' && i.message.includes('350')));
  ok('柜深 700 > 650 → tip cab-depth', checkRoom(roomOf([cab({ d: 700 })])).issues.some((i) => i.rule === 'cab-depth' && i.message.includes('650')));
  ok('柜深 600 不报', !checkRoom(roomOf([cab({ d: 600 })])).issues.some((i) => i.rule === 'cab-depth'));
  const hi = cab({ h: 2500, cells: [{ x: 0, y: 0, w: 600, h: 2500, type: 'open', handle: 'none', mat: 'cream' }] });
  const r = checkRoom(roomOf([hi]));
  ok('柜高 2500 > 2440 → warn cab-height', r.issues.some((i) => i.rule === 'cab-height' && i.level === 'warn'), JSON.stringify(rulesOf(r)));
}

/* ============ 6. 层板跨度 ============ */
{
  const longShelf = cab({
    cells: [
      { x: 0, y: 0, w: 1500, h: 500, type: 'open', handle: 'none', mat: 'cream' },
      { x: 0, y: 500, w: 1500, h: 500, type: 'open', handle: 'none', mat: 'cream' },
    ],
  });
  ok('层板跨度 1500 无竖板 → tip shelf-span', checkRoom(roomOf([longShelf])).issues.some((i) => i.rule === 'shelf-span' && i.message.includes('1500')));
  const withPost = cab({
    cells: [
      { x: 0, y: 0, w: 750, h: 500, type: 'open', handle: 'none', mat: 'cream' },
      { x: 750, y: 0, w: 750, h: 500, type: 'open', handle: 'none', mat: 'cream' },
      { x: 0, y: 500, w: 750, h: 500, type: 'open', handle: 'none', mat: 'cream' },
      { x: 750, y: 500, w: 750, h: 500, type: 'open', handle: 'none', mat: 'cream' },
    ],
  });
  ok('中间有竖板（跨度 750）→ 不报 shelf-span', !checkRoom(roomOf([withPost])).issues.some((i) => i.rule === 'shelf-span'));
}

/* ============ 7. 小格 / 挂衣净高 ============ */
{
  const tiny = cab({ cells: [{ x: 0, y: 0, w: 100, h: 800, type: 'open', handle: 'none', mat: 'cream' }] });
  ok('格口宽 100 < 150 → tip cell-small', checkRoom(roomOf([tiny])).issues.some((i) => i.rule === 'cell-small'));
  const mkHang = (label, h) => cab({
    specs: { thick: 18, bodyMat: 'cream', labels: { 'cell:0': label } },
    cells: [{ x: 0, y: 0, w: 600, h, type: 'door', leaves: 1, handle: 'bar', mat: 'cream' }],
  });
  ok('挂衣区净高：1000 高（净 964 < 1100）→ tip hang-height', checkRoom(roomOf([mkHang('挂衣区', 1000)])).issues.some((i) => i.rule === 'hang-height' && i.message.includes('964')));
  ok('挂衣区净高：1200 高（净 1164 ≥ 1100）不报', !checkRoom(roomOf([mkHang('挂衣区', 1200)])).issues.some((i) => i.rule === 'hang-height'));
  ok('长衣区：1250 高（净 1214 < 1300）→ tip', checkRoom(roomOf([mkHang('长衣区', 1250)])).issues.some((i) => i.rule === 'hang-height' && i.message.includes('1300')));
  ok('长衣区：1400 高（净 1364 ≥ 1300）不报', !checkRoom(roomOf([mkHang('长衣区', 1400)])).issues.some((i) => i.rule === 'hang-height'));
  ok('短衣区：850 高（净 814 < 900）→ tip', checkRoom(roomOf([mkHang('短衣区', 850)])).issues.some((i) => i.rule === 'hang-height' && i.message.includes('900')));
  ok('无标注的高格不猜挂衣区', !checkRoom(roomOf([mkHang('', 850)])).issues.some((i) => i.rule === 'hang-height'));
}

/* ============ 7.5 门窗洞口遮挡（M18） ============ */
{
  const wOp = wall({ openings: [
    { id: 'op1', kind: 'window', x: 800, w: 1200, h: 1500, sill: 900 },
    { id: 'op2', kind: 'door', x: 2200, w: 800, h: 2100, sill: 0 },
  ] });
  /* 默认柜 100..1300 × 100..2100：压住窗洞 800..2000 × 900..2400 的 500×1200 区域 */
  const r = checkRoom(roomOf([cab()], wOp));
  const hit = r.issues.find((i) => i.rule === 'opening-blocked');
  ok('柜体挡住窗洞 → warn opening-blocked（带洞口 id）',
    !!hit && hit.level === 'warn' && hit.otherId === 'op1' && hit.ruleName === '挡住洞口' && hit.message.includes('窗洞') && hit.message.includes('1200×1500'),
    hit && hit.message);
  /* 吊柜放在窗洞上方：y 100..600 与窗洞 900 起不相交 → 不报 */
  const above = cab({ id: 'c2', y: 200, h: 600, cells: [] });
  const r2 = checkRoom(roomOf([above], wOp));
  ok('窗洞上方的吊柜不算遮挡', !r2.issues.some((i) => i.rule === 'opening-blocked'), JSON.stringify(rulesOf(r2)));
  /* 远离洞口的窄柜：x 2000..2100 与门洞 2200 起不相交（且窗洞刚好右侧）→ 不报 */
  const far = cab({ id: 'c3', x: 60, w: 500, cells: [] });
  const r3 = checkRoom(roomOf([far], wall({ openings: [{ id: 'op3', kind: 'door', x: 2000, w: 900, h: 2100, sill: 0 }] })));
  ok('远离门洞的柜体不误报 opening-blocked', !r3.issues.some((i) => i.rule === 'opening-blocked'), JSON.stringify(rulesOf(r3)));
  /* 柜体压在门洞 2200..3000 上 → 门洞挡住（warn 排最前） */
  const r4 = checkRoom(roomOf([cab({ id: 'c4', x: 2300, w: 700, cells: [] })], wOp));
  ok('柜体挡住门洞 → warn opening-blocked（门洞）',
    r4.issues.some((i) => i.rule === 'opening-blocked' && i.otherId === 'op2' && i.message.includes('门洞')),
    JSON.stringify(rulesOf(r4)));
}

/* ============ 8. 跨格门板门宽 + 排序 + 不改数据 ============ */
{
  const p = cab({
    cells: [{ x: 0, y: 0, w: 1300, h: 2000, type: 'open', handle: 'none', mat: 'cream' }],
    panels: [{ pid: 'pn1', x: 0, y: 0, w: 1300, h: 2000, leaves: 1, hinge: 'left', handle: 'bar', mat: 'cream' }],
  });
  const r = checkRoom(roomOf([p]));
  ok('跨格门板单扇 1300 > 600 → tip door-width（带 pid）', r.issues.some((i) => i.rule === 'door-width' && i.pid === 'pn1'));
}

{
  const bad = cab({ id: 'z', x: 2500, w: 800, d: 300 });
  const snapshot = JSON.stringify(bad);
  const r = checkRoom(roomOf([bad]));
  ok('警告排在建议前面', r.issues[0].level === 'warn' && r.issues.some((i) => i.level === 'tip'), JSON.stringify(r.issues.map((i) => i.level)));
  ok('summary 与 issues 计数自洽',
    r.summary.total === r.issues.length
    && r.summary.warn + r.summary.tip === r.summary.total
    && r.summary.warn === r.issues.filter((i) => i.level === 'warn').length);
  ok('体检不修改输入数据', JSON.stringify(bad) === snapshot);
  ok('空房间体检返回零提醒', checkRoom({ walls: [], cabinets: [] }).summary.total === 0);
}

const fails = log.filter((l) => l.startsWith('FAIL'));
log.forEach((l) => console.log(l));
console.log(`### ${fails.length ? 'FAIL' : 'OK'} total=${log.length} fail=${fails.length}`);
process.exit(fails.length ? 1 : 0);
