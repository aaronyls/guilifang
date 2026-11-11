/* 尺寸表达式解析单测（node qa/unit-dim.mjs） */
import { evalExpr, parseDim, exprHint, hasExpr } from '../src/utils/dim.js';

const log = [];
const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);

ok('纯数字', evalExpr('1200') === 1200);
ok('加法', evalExpr('1200+18') === 1218);
ok('减法', evalExpr('3215-900*2') === 1415);
ok('乘法优先级', evalExpr('2+3*4') === 14, String(evalExpr('2+3*4')));
ok('括号', evalExpr('(1200-18)*2') === 2364);
ok('除法', evalExpr('1000/4') === 250);
ok('小数', evalExpr('12.5*2') === 25);
ok('前导负号', evalExpr('-50+100') === 50);
ok('空格容错', evalExpr(' 1200 - 18 ') === 1182);
ok('全角符号', evalExpr('1200－18') === 1182);
ok('乘号替换', evalExpr('600×2') === 1200);
ok('除号替换', evalExpr('600÷2') === 300);
ok('全角括号', evalExpr('（1200-18）*2') === 2364);

ok('非法表达式返回 null', evalExpr('1200+') === null);
ok('括号不闭合返回 null', evalExpr('(1200-18') === null);
ok('除零返回 null', evalExpr('100/0') === null);
ok('字母返回 null', evalExpr('12a') === null);
ok('尾部垃圾返回 null', evalExpr('12 34') === null);
ok('空串返回 null', evalExpr('') === null);

ok('parseDim 取整', parseDim('1000/3') === 333, String(parseDim('1000/3')));
ok('parseDim 夹最小值', parseDim('10-100', { min: 0 }) === 0);
ok('parseDim 夹最大值', parseDim('5000', { min: 0, max: 2400 }) === 2400);
ok('parseDim 非法返回 null', parseDim('abc') === null);

ok('hasExpr 识别算式', hasExpr('1200-18') === true);
ok('hasExpr 不误判负数尺寸', hasExpr('-50') === false);
ok('exprHint 给出结果', exprHint('3215-900*2') === '= 1,415', exprHint('3215-900*2'));
ok('exprHint 纯数字不给提示', exprHint('1200') === '');
ok('exprHint 非法不给提示', exprHint('1200+') === '');

const fail = log.filter((l) => l.startsWith('FAIL'));
console.log(log.join('\n'));
console.log(`\n${log.length - fail.length}/${log.length} PASS`);
process.exit(fail.length ? 1 : 0);
