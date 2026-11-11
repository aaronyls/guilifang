/* =============================================================
 * 尺寸表达式解析（对标源木「所有数字均支持加减乘除」）
 *
 * 现场量房时手上常是「墙 3215 - 两个 900 的柜」这种算式，
 * 直接在输入框里写 3215-900*2 比心算可靠得多。
 *
 * 只支持四则运算与括号，不执行任何 JS —— 用递归下降手写解析，
 * 不碰 eval / new Function，避免把输入框变成代码执行入口。
 * ============================================================= */

/* 全角符号与常见误输（中文输入法下极容易打出来） */
const FULLWIDTH = {
  '＋': '+', '－': '-', '−': '-', '—': '-', '–': '-',
  '＊': '*', '×': '*', '✕': '*', '·': '*',
  '／': '/', '÷': '/',
  '（': '(', '）': ')',
  '　': ' ', '，': ',',
};

export function normalizeExpr(input) {
  const s = String(input == null ? '' : input);
  let out = '';
  for (const ch of s) out += FULLWIDTH[ch] || ch;
  return out;
}

/* 是否包含运算符（用于「输入框里是不是算式」的判断与结果预览） */
export function hasExpr(input) {
  return /[+\-*/()]/.test(normalizeExpr(input).replace(/^\s*-/, ''));
}

class Parser {
  constructor(str) {
    this.s = str;
    this.i = 0;
  }

  ws() {
    while (this.i < this.s.length && /\s/.test(this.s[this.i])) this.i++;
  }

  peek() {
    this.ws();
    return this.s[this.i] || '';
  }

  eat(ch) {
    if (this.peek() === ch) { this.i++; return true; }
    return false;
  }

  /* expr := term (('+' | '-') term)* */
  expr() {
    let v = this.term();
    for (;;) {
      if (this.eat('+')) v += this.term();
      else if (this.eat('-')) v -= this.term();
      else return v;
    }
  }

  /* term := factor (('*' | '/') factor)* */
  term() {
    let v = this.factor();
    for (;;) {
      if (this.eat('*')) v *= this.factor();
      else if (this.eat('/')) {
        const d = this.factor();
        if (!d) throw new Error('divide by zero');
        v /= d;
      } else return v;
    }
  }

  /* factor := ('+' | '-') factor | number | '(' expr ')' */
  factor() {
    const c = this.peek();
    if (c === '+') { this.i++; return this.factor(); }
    if (c === '-') { this.i++; return -this.factor(); }
    if (c === '(') {
      this.i++;
      const v = this.expr();
      if (!this.eat(')')) throw new Error('missing )');
      return v;
    }
    const m = /^\d*\.?\d+/.exec(this.s.slice(this.i));
    if (!m) throw new Error('bad number at ' + this.i);
    this.i += m[0].length;
    return Number(m[0]);
  }

  run() {
    const v = this.expr();
    this.ws();
    if (this.i < this.s.length) throw new Error('trailing input');
    if (!Number.isFinite(v)) throw new Error('not finite');
    return v;
  }
}

/**
 * 计算表达式
 * @param {string|number} input
 * @returns {number|null} 无法解析时返回 null
 */
export function evalExpr(input) {
  const s = normalizeExpr(input).trim();
  if (!s) return null;
  try {
    return new Parser(s).run();
  } catch (e) {
    return null;
  }
}

/**
 * 尺寸解析：表达式 → 合法尺寸（取整 + 夹到区间）
 * @param {string|number} input
 * @param {{min?:number,max?:number,integer?:boolean}} [opts]
 * @returns {number|null}
 */
export function parseDim(input, opts = {}) {
  const raw = evalExpr(input);
  if (raw == null) return null;
  const integer = opts.integer !== false;
  let v = integer ? Math.round(raw) : raw;
  if (opts.min != null) v = Math.max(opts.min, v);
  if (opts.max != null) v = Math.min(opts.max, v);
  return v;
}

/**
 * 表达式预览文案：算出来与原文不同才给出（避免 100 这种纯数字也显示 = 100）
 * @returns {string} 例如 '= 1415'
 */
export function exprHint(input) {
  const s = normalizeExpr(input).trim();
  if (!s || !hasExpr(s)) return '';
  const v = evalExpr(s);
  if (v == null || !Number.isFinite(v)) return '';
  const n = Math.round(v * 100) / 100;
  return '= ' + n.toLocaleString('zh-CN');
}
