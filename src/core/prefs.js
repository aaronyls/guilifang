/* =============================================================
 * 用户偏好（设置抽屉）：语言 / 计价货币 / 长度单位
 *
 * - 纯数据 + Vue reactive，不改工程数据、不进撤销栈；
 * - localStorage 按浏览器保存（key: cabicube.prefs.v1）；
 * - 货币 / 长度只影响「显示与输入」，工程内部永远存 CNY 与 mm。
 * ============================================================= */
import { reactive, watch } from 'vue';

const STORE_KEY = 'cabicube.prefs.v1';

/* ---------- 语言 ---------- */
export const LANGS = [
  { id: 'zh', name: '简体中文', label: '中文', tag: 'zh' },
  { id: 'en', name: 'English', label: 'English', tag: 'en' },
];

/* ---------- 计价货币：rate = 1 CNY 可兑换多少该货币（参考汇率，仅用于展示） ---------- */
export const CURRENCIES = [
  { id: 'CNY', code: 'CNY', symbol: '¥', name: '人民币', en: 'Chinese Yuan', rate: 1, decimals: 0, locale: 'zh-CN' },
  { id: 'USD', code: 'USD', symbol: '$', name: '美元', en: 'US Dollar', rate: 0.138, decimals: 2, locale: 'en-US' },
  { id: 'EUR', code: 'EUR', symbol: '€', name: '欧元', en: 'Euro', rate: 0.127, decimals: 2, locale: 'en-US' },
  { id: 'GBP', code: 'GBP', symbol: '£', name: '英镑', en: 'British Pound', rate: 0.109, decimals: 2, locale: 'en-US' },
  { id: 'JPY', code: 'JPY', symbol: 'JP¥', name: '日元', en: 'Japanese Yen', rate: 20.9, decimals: 0, locale: 'en-US' },
  { id: 'HKD', code: 'HKD', symbol: 'HK$', name: '港元', en: 'Hong Kong Dollar', rate: 1.077, decimals: 2, locale: 'en-US' },
  { id: 'AUD', code: 'AUD', symbol: 'A$', name: '澳元', en: 'Australian Dollar', rate: 0.213, decimals: 2, locale: 'en-US' },
  { id: 'CAD', code: 'CAD', symbol: 'C$', name: '加元', en: 'Canadian Dollar', rate: 0.19, decimals: 2, locale: 'en-US' },
  { id: 'SGD', code: 'SGD', symbol: 'S$', name: '新加坡元', en: 'Singapore Dollar', rate: 0.186, decimals: 2, locale: 'en-US' },
  { id: 'KRW', code: 'KRW', symbol: '₩', name: '韩元', en: 'Korean Won', rate: 192, decimals: 0, locale: 'en-US' },
  { id: 'MYR', code: 'MYR', symbol: 'RM', name: '马来西亚林吉特', en: 'Malaysian Ringgit', rate: 0.62, decimals: 2, locale: 'en-US' },
  { id: 'THB', code: 'THB', symbol: '฿', name: '泰铢', en: 'Thai Baht', rate: 4.72, decimals: 2, locale: 'en-US' },
];
export const CURRENCY_BY_ID = new Map(CURRENCIES.map((c) => [c.id, c]));

/* ---------- 长度单位：factor = 1 单位等于多少 mm ---------- */
export const LENGTH_UNITS = [
  { id: 'mm', code: 'mm', name: '毫米', en: 'Millimeter', factor: 1, decimals: 0 },
  { id: 'cm', code: 'cm', name: '厘米', en: 'Centimeter', factor: 10, decimals: 2 },
  { id: 'm', code: 'm', name: '米', en: 'Meter', factor: 1000, decimals: 3 },
  { id: 'in', code: 'in', name: '英寸', en: 'Inch', factor: 25.4, decimals: 2 },
  { id: 'ft', code: 'ft', name: '英尺', en: 'Foot', factor: 304.8, decimals: 2 },
];
export const LENGTH_BY_ID = new Map(LENGTH_UNITS.map((u) => [u.id, u]));

const DEFAULTS = { lang: 'zh', currency: 'CNY', unit: 'mm' };

function readSaved() {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw);
    return o && typeof o === 'object' ? o : null;
  } catch (_) { return null; }
}

function normalize(raw) {
  const o = raw && typeof raw === 'object' ? raw : {};
  return {
    lang: o.lang === 'en' ? 'en' : 'zh',
    currency: CURRENCY_BY_ID.has(o.currency) ? o.currency : DEFAULTS.currency,
    unit: LENGTH_BY_ID.has(o.unit) ? o.unit : DEFAULTS.unit,
  };
}

export const prefs = reactive(normalize(readSaved()));

function writeSaved() {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORE_KEY, JSON.stringify({ lang: prefs.lang, currency: prefs.currency, unit: prefs.unit }));
  } catch (_) { /* 隐私模式/无存储：仅本次会话生效 */ }
}
watch(prefs, writeSaved, { deep: true });

export function setPref(key, value) {
  if (key === 'lang') prefs.lang = value === 'en' ? 'en' : 'zh';
  else if (key === 'currency') prefs.currency = CURRENCY_BY_ID.has(value) ? value : DEFAULTS.currency;
  else if (key === 'unit') prefs.unit = LENGTH_BY_ID.has(value) ? value : DEFAULTS.unit;
  return prefs;
}

export function currentCurrency() { return CURRENCY_BY_ID.get(prefs.currency) || CURRENCY_BY_ID.get('CNY'); }
export function currentUnit() { return LENGTH_BY_ID.get(prefs.unit) || LENGTH_BY_ID.get('mm'); }

/* ---------- 货币换算与格式化 ---------- */
export function convertMoney(cny, currencyId = prefs.currency) {
  const c = CURRENCY_BY_ID.get(currencyId) || CURRENCY_BY_ID.get('CNY');
  return (Number(cny) || 0) * c.rate;
}

/** 把「当前显示货币」还原成工程基准 CNY */
export function toCny(amount, currencyId = prefs.currency) {
  const c = CURRENCY_BY_ID.get(currencyId) || CURRENCY_BY_ID.get('CNY');
  return (Number(amount) || 0) / (c.rate || 1);
}

/** 金额格式化：输入永远是 CNY 基准值 */
export function fmtMoney(cny, opts = {}) {
  const c = CURRENCY_BY_ID.get(opts.currency || prefs.currency) || CURRENCY_BY_ID.get('CNY');
  const v = (Number(cny) || 0) * c.rate;
  const dec = opts.decimals != null ? opts.decimals : c.decimals;
  let s;
  try {
    s = Number(v).toLocaleString(c.locale || 'en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  } catch (_) {
    s = v.toFixed(dec);
  }
  return c.symbol + s;
}

/** 单价格式化（元/㎡ → 当前货币/㎡） */
export function fmtUnitPrice(cnyPerSqm, opts = {}) {
  return fmtMoney(cnyPerSqm, opts);
}

export function currencySuffix() {
  const c = currentCurrency();
  return prefs.lang === 'en' ? ` ${c.code}/㎡` : ` ${c.symbol}/㎡`;
}

/* ---------- 长度换算与格式化 ---------- */
export function convertLength(mm, unitId = prefs.unit) {
  const u = LENGTH_BY_ID.get(unitId) || LENGTH_BY_ID.get('mm');
  return (Number(mm) || 0) / u.factor;
}

export function toMm(value, unitId = prefs.unit) {
  const u = LENGTH_BY_ID.get(unitId) || LENGTH_BY_ID.get('mm');
  return (Number(value) || 0) * u.factor;
}

function trimNum(v, dec) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '';
  const s = n.toFixed(dec);
  return s.indexOf('.') >= 0 ? s.replace(/\.?0+$/, '') : s;
}

/** 纯数字（不带单位）：输入 mm，输出当前单位下适合输入框显示的数 */
export function lengthValue(mm, unitId = prefs.unit, dec) {
  const u = LENGTH_BY_ID.get(unitId) || LENGTH_BY_ID.get('mm');
  return trimNum((Number(mm) || 0) / u.factor, dec != null ? dec : u.decimals);
}

/** 带单位文本：例如 mm → "3600 mm"，cm → "360 cm" */
export function fmtLength(mm, opts = {}) {
  const u = LENGTH_BY_ID.get(opts.unit || prefs.unit) || LENGTH_BY_ID.get('mm');
  const dec = opts.decimals != null ? opts.decimals : u.decimals;
  return `${trimNum((Number(mm) || 0) / u.factor, dec)} ${u.code}`;
}

export function unitCode() { return currentUnit().code; }

/** 两个尺寸组合：mm 下为「900 × 1800 mm」，其它单位同步换算 */
export function fmtDims(a, b, unitId = prefs.unit) {
  const u = LENGTH_BY_ID.get(unitId) || LENGTH_BY_ID.get('mm');
  return `${lengthValue(a, u.id)} × ${lengthValue(b, u.id)} ${u.code}`;
}

/* 便于自动化测试读取 / 切换 */
if (typeof window !== 'undefined') {
  window.__prefs = prefs;
  window.__setPref = setPref;
}
