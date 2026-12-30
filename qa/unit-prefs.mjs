/* =============================================================
 * M23 单测：偏好（语言 / 货币 / 长度单位）+ 洞口/功能位吸附对齐
 *   node qa/unit-prefs.mjs
 *
 * 覆盖：
 *   1) 货币表：主流多币种、换算往返、符号与格式化（默认 CNY 口径不变）
 *   2) 长度单位：mm/cm/m/in/ft 换算与格式化
 *   3) 吸附：墙端 / 柜体边与中线 / 其他洞口 / 其他功能位；阈值外按 10mm 取整
 *   4) 窗台高吸附（竖向）
 * ============================================================= */
import {
  prefs, setPref, CURRENCIES, LENGTH_UNITS, convertMoney, toCny, fmtMoney,
  convertLength, toMm, fmtLength, lengthValue,
} from '../src/core/prefs.js';
import { snapAxis, snapOpeningX, snapOpeningSill, snapFixtureX, snapFixtureY } from '../src/core/snapAlign.js';

const log = [];
const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);

/* 记录初始偏好，测试完恢复（这些是模块级 reactive，不污染同进程后续测试） */
setPref('lang', 'zh'); setPref('currency', 'CNY'); setPref('unit', 'mm');

/* ---------- 1. 货币 ---------- */
{
  const ids = CURRENCIES.map((c) => c.id);
  ok('C1.1 支持主流多国货币（≥10 种，含 CNY/USD/EUR/GBP/JPY/HKD/AUD/CAD/SGD）',
    ids.length >= 10 && ['CNY', 'USD', 'EUR', 'GBP', 'JPY', 'HKD', 'AUD', 'CAD', 'SGD'].every((k) => ids.includes(k)),
    ids.join(','));
  ok('C1.2 默认 CNY：¥ + 取整本地化（旧口径不变）',
    fmtMoney(6864) === '¥6,864' && fmtMoney(1234.6) === '¥1,235', fmtMoney(6864));
  const usd = convertMoney(1000, 'USD');
  ok('C1.3 USD 换算（1 CNY → 0.138 USD）', Math.abs(usd - 138) < 1e-6, String(usd));
  ok('C1.4 换算往返还原 CNY', Math.abs(toCny(convertMoney(1234, 'EUR'), 'EUR') - 1234) < 1e-6);
  ok('C1.5 fmtMoney 按币种显示符号与小数位',
    /^\$138\.00$/.test(fmtMoney(1000, { currency: 'USD' }))
    && /^€127\.00$/.test(fmtMoney(1000, { currency: 'EUR' }))
    && /^HK\$1,077\.00$/.test(fmtMoney(1000, { currency: 'HKD' }))
    && /^JP¥20,900$/.test(fmtMoney(1000, { currency: 'JPY' })),
    [fmtMoney(1000, { currency: 'USD' }), fmtMoney(1000, { currency: 'EUR' }), fmtMoney(1000, { currency: 'HKD' }), fmtMoney(1000, { currency: 'JPY' })].join(' / '));
  ok('C1.6 setPref 非法值回落默认', (setPref('currency', 'XXX'), prefs.currency === 'CNY'));
  ok('C1.7 fmtMoney 0 / 负数 / 非法值不崩', fmtMoney(0) === '¥0' && fmtMoney('abc') === '¥0');
}

/* ---------- 2. 长度单位 ---------- */
{
  const ids = LENGTH_UNITS.map((u) => u.id);
  ok('L1.1 支持国际通用长度单位（mm/cm/m/in/ft）',
    ['mm', 'cm', 'm', 'in', 'ft'].every((k) => ids.includes(k)), ids.join(','));
  ok('L1.2 mm → cm / m', convertLength(2540, 'cm') === 254 && convertLength(2540, 'm') === 2.54);
  ok('L1.3 mm → inch / foot（2540mm = 100in = 8.333ft）',
    Math.abs(convertLength(2540, 'in') - 100) < 1e-9 && Math.abs(convertLength(2540, 'ft') - 2540 / 304.8) < 1e-9);
  ok('L1.4 toMm 反向', Math.abs(toMm(100, 'in') - 2540) < 1e-6 && toMm(12, 'cm') === 120);
  ok('L1.5 fmtLength 带单位与合理小数', fmtLength(3600, { unit: 'mm' }) === '3600 mm'
    && fmtLength(3600, { unit: 'cm' }) === '360 cm' && fmtLength(3600, { unit: 'm' }) === '3.6 m'
    && fmtLength(2540, { unit: 'in' }) === '100 in', [fmtLength(3600, { unit: 'mm' }), fmtLength(3600, { unit: 'cm' }), fmtLength(3600, { unit: 'm' })].join(' / '));
  ok('L1.6 lengthValue 去掉多余尾零', lengthValue(1800, 'cm') === '180' && lengthValue(1850, 'cm') === '185' && lengthValue(50, 'm') === '0.05');
  ok('L1.7 setPref(unit) 非法值回落 mm', (setPref('unit', 'km'), prefs.unit === 'mm'));
  ok('L1.8 默认 mm 时与旧数字完全一致', lengthValue(4200, 'mm') === '4200' && fmtLength(4200, { unit: 'mm' }) === '4200 mm');
}

/* ---------- 3. 吸附 ---------- */
{
  const wall = {
    id: 'w1', length: 3600, height: 2800, openings: [],
  };
  const cabs = [
    { id: 'c1', wallId: 'w1', side: 1, x: 900, y: 1500, w: 1200, h: 820, hidden: false, specs: { top: 0, bottom: 100 }, cells: [] },
  ];
  /* 左边缘吸柜体左边 900 */
  let r = snapOpeningX(wall, { id: 'o1', w: 900, side: 1 }, 885, cabs);
  ok('S1.1 洞口左边缘贴柜体左边（885 → 900）', r.value === 900 && r.snapped, JSON.stringify(r));
  /* 右边缘吸柜体右边 2100：raw 1190 + 900 = 2090，差 10 → 1200 */
  r = snapOpeningX(wall, { id: 'o1', w: 900, side: 1 }, 1192, cabs);
  ok('S1.2 洞口右边缘贴柜体右边（1192 + 900 → 2100，x=1200）', r.value === 1200 && r.snapped, JSON.stringify(r));
  /* 中心吸柜体中心 1500：raw 1060 + 450 = 1510 → 1050 */
  r = snapOpeningX(wall, { id: 'o1', w: 900, side: 1 }, 1058, cabs);
  ok('S1.3 洞口中心贴柜体中心（x → 1050）', r.value === 1050 && r.snapped, JSON.stringify(r));
  /* 墙端 0 */
  r = snapOpeningX(wall, { id: 'o1', w: 900, side: 1 }, 8, cabs);
  ok('S1.4 吸附墙起点（8 → 0）', r.value === 0 && r.snapped && r.snap && r.snap.kind === 'wallStart', JSON.stringify(r));
  /* 墙右端：左边缘 = 3600-900 = 2700 */
  r = snapOpeningX(wall, { id: 'o1', w: 900, side: 1 }, 2688, cabs);
  ok('S1.5 吸附墙末端（2688 → 2700）', r.value === 2700 && r.snapped, JSON.stringify(r));
  /* 阈值外按 10mm 取整 */
  r = snapOpeningX(wall, { id: 'o1', w: 900, side: 1 }, 1737, cabs);
  ok('S1.6 未命中阈值按 10mm 取整（1737 → 1740）', r.value === 1740 && !r.snapped, JSON.stringify(r));
  /* 其他洞口边：已有洞口 x=200 w=900（右边 1100）→ 移动洞左边缘贴 1100 */
  const wall2 = { ...wall, openings: [{ id: 'oa', x: 200, w: 900, side: 1 }] };
  r = snapOpeningX(wall2, { id: 'ob', w: 800, side: 1 }, 1090, cabs);
  ok('S1.7 吸附其他洞口边（1090 → 1100）', r.value === 1100 && r.snapped && r.snap.kind === 'openingEdge', JSON.stringify(r));
  /* 关闭吸附（阈值 -1）时只取整不算吸附 */
  r = snapOpeningX(wall, { id: 'o1', w: 900, side: 1 }, 885, cabs, { threshold: -1 });
  ok('S1.8 关闭吸附时 885 → 890（不贴边）', r.value === 890 && !r.snapped, JSON.stringify(r));

  /* 窗台高吸附：柜体顶离地 2800-1500 = 1300 */
  r = snapOpeningSill(wall, { id: 'o1', kind: 'window', w: 1000, h: 1200, side: 1 }, 1288, cabs);
  ok('S2.1 窗台吸附柜顶离地高（1288 → 1300）', r.value === 1300 && r.snapped, JSON.stringify(r));
  r = snapOpeningSill(wall, { id: 'o1', kind: 'window', w: 1000, h: 1200, side: 1 }, 6, cabs);
  ok('S2.2 窗台吸附地面（6 → 0）', r.value === 0 && r.snapped, JSON.stringify(r));
  r = snapOpeningSill(wall, { id: 'o1', kind: 'window', w: 1000, h: 1200, side: 1 }, 4000, cabs);
  ok('S2.3 窗台夹到上限 H-h=1600', r.value === 1600, JSON.stringify(r));

  /* 功能位水平吸附：左 / 中心 / 墙端 */
  r = snapFixtureX(wall, { id: 'f1', w: 900, side: 1 }, 892, cabs);
  ok('S3.1 功能位左边缘贴柜体左边（892 → 900）', r.value === 900 && r.snapped, JSON.stringify(r));
  r = snapFixtureX(wall, { id: 'f1', w: 900, side: 1 }, 1060, cabs);
  ok('S3.2 功能位中心贴柜体中心（1060 → 1050）', r.value === 1050 && r.snapped, JSON.stringify(r));
  const wall3 = { ...wall, fixtures: [{ id: 'fa', x: 500, y: 200, w: 600, h: 400, side: 1 }] };
  r = snapFixtureX(wall3, { id: 'fb', w: 500, side: 1 }, 1106, cabs);
  ok('S3.3 功能位吸附相邻功能位边（1106 → 1100）', r.value === 1100 && r.snapped && r.snap.kind === 'fixtureEdge', JSON.stringify(r));

  /* 功能位竖向吸附：吊柜顶 / 柜体边（y 从墙顶向下） */
  r = snapFixtureY(wall, { id: 'f2', w: 900, h: 120, side: 1 }, 1488, cabs);
  ok('S4.1 功能位顶边贴柜体顶（1488 → 1500）', r.value === 1500 && r.snapped, JSON.stringify(r));
  r = snapFixtureY(wall, { id: 'f2', w: 900, h: 120, side: 1 }, 5, cabs);
  ok('S4.2 功能位顶边吸墙顶（5 → 0）', r.value === 0 && r.snapped, JSON.stringify(r));
  r = snapFixtureY(wall, { id: 'f2', w: 900, h: 120, side: 1 }, 4000, cabs);
  ok('S4.3 功能位底边夹到墙高（y ≤ H-h=2680）', r.value === 2680, JSON.stringify(r));

  ok('S5.1 snapAxis 支持负数起点（不越界）', snapAxis(-30, 100, [{ v: 0 }], { threshold: 40 }).value === 0);
}

console.log(log.join('\n'));
const fails = log.filter((l) => l.startsWith('FAIL')).length;
process.exit(fails ? 1 : 0);
