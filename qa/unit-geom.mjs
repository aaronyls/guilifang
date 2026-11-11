/* =============================================================
 * 几何单测：层板 / 竖板让位（node qa/unit-geom.mjs）
 *
 * v2.0 修的 Bug：3D 里层板用分格线全长建盒子，会顶穿侧板、顶穿顶底板；
 * 开料单（parts.js）早就按「贴外框让一板厚、接层板让半板厚」扣过了。
 * 现在两边共用 cabinet.js 的 spanInset()，这里把口径钉死。
 * ============================================================= */
import { spanInset, bodyOf } from 'file:///D:/ProgramData/WorkBuddy/2026-11-05-18-07-16/guilifang/src/core/cabinet.js';

const log = [];
const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);

const cb = {
  w: 1800, h: 2400, d: 600,
  specs: { thick: 18, top: 0, bottom: 100 },
  cells: [
    { x: 0, y: 0, w: 600, h: 1150, type: 'door' },
    { x: 600, y: 0, w: 1200, h: 1150, type: 'door' },
    { x: 0, y: 1150, w: 600, h: 1150, type: 'door' },
    { x: 600, y: 1150, w: 1200, h: 1150, type: 'door' },
  ],
};
const body = bodyOf(cb);

/* 左列层板：0..600，左端贴侧板（让 18）、右端接中竖板（让 9） */
{
  const sp = spanInset(cb, 'h', 0, 600);
  ok('左列层板左端让一个板厚', sp.l1 === 18, `l1=${sp.l1}`);
  ok('左列层板右端让半个板厚', sp.l2 === 9, `l2=${sp.l2}`);
  ok('左列层板长度 = 600 − 18 − 9', sp.len === 573, `len=${sp.len}`);
  ok('左列层板起点 = 18', sp.from === 18, `from=${sp.from}`);
}

/* 右列层板：600..1800，左端接竖板（9）、右端贴侧板（18） */
{
  const sp = spanInset(cb, 'h', 600, 1800);
  ok('右列层板长度 = 1200 − 9 − 18', sp.len === 1173, `len=${sp.len}`);
  ok('右列层板终点 = 1800 − 18', sp.to === 1782, `to=${sp.to}`);
}

/* 两列层板 + 中竖板 + 两侧板：总宽必须正好等于柜宽 */
{
  const left = spanInset(cb, 'h', 0, 600).len;
  const right = spanInset(cb, 'h', 600, 1800).len;
  const t = 18;
  const total = t + left + t + right + t; // 侧板 + 层板 + 中竖板 + 层板 + 侧板
  ok('各件相加 = 柜宽 1800', total === 1800, `${total}`);
}

/* 竖板：上半段 0..1150（上端贴顶板 18、下端接层板 9） */
{
  const sp = spanInset(cb, 'v', 0, 1150);
  ok('上半竖板上端让一板厚', sp.l1 === 18 && sp.l2 === 9, `l1=${sp.l1} l2=${sp.l2}`);
  ok('上半竖板长度 = 1150 − 18 − 9', sp.len === 1123, `len=${sp.len}`);
}

/* 下限板件：贴柜身底板的一端也要让 18 */
{
  const sp = spanInset(cb, 'v', 1150, body.oh);
  ok('贴底板一端让一板厚', sp.l2 === 18, `l2=${sp.l2}`);
  ok('下半竖板长度 = (柜身 −1150) − 9 − 18', sp.len === body.oh - 1150 - 27, `len=${sp.len} oh=${body.oh}`);
}

/* 25mm 板厚：让位跟着变 */
{
  const cb25 = { ...cb, specs: { ...cb.specs, thick: 25 } };
  const sp = spanInset(cb25, 'h', 0, 600);
  ok('25mm 板：左端让 25、右端让 12.5', sp.l1 === 25 && sp.l2 === 12.5, `${sp.l1}/${sp.l2}`);
  ok('25mm 板：层板长度相应变短', sp.len === 562.5, `len=${sp.len}`);
}

console.log(log.join('\n'));
const pass = log.filter((x) => x.startsWith('PASS')).length;
const fail = log.filter((x) => x.startsWith('FAIL')).length;
console.log(`\ngeom => ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
