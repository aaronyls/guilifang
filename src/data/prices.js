/* =============================================================
 * 计价参数：板材 / 封边 / 五金
 *
 * 价格取市场常见中端区间（元），仅用于方案阶段的快速估算，
 * 实际下单以工厂报价为准。集中在此文件便于整体调整。
 * ============================================================= */

/* 标准板材规格（mm） */
export const SHEET = { L: 2440, W: 1220 };

/* 开料利用率：考虑锯缝、边料、纹理方向限制后的实际出材率 */
export const SHEET_UTILIZATION = 0.82;

/* 单张板材有效出材面积（㎡） */
export const SHEET_AREA = (SHEET.L * SHEET.W) / 1000000 * SHEET_UTILIZATION;

/* 板材单价：元/㎡（以 18mm 板厚为基准）—— 用于玻璃 / 镜面 / 金属等特殊门板，
 * 普通板件改按「板材类型」（颗粒板 / 多层板 / 大芯板 / 实木）计价，见 BOARD_TYPES */
export const MATERIAL_PRICE = {
  cream: 168,
  grey: 168,
  dark: 178,
  oak: 218,
  walnut: 268,
  grille: 268,
  slate: 380,
  fabric: 198,
  metal: 460,
  glass: 420,
  mirror: 380,
};

/* =============================================================
 * 板材类型（定制柜行业通用基材）
 * 现实里柜体/柜门用的是非实木板材（贴皮饰面只影响外观花色），
 * 所以计价按「基材类型」走，而不是按面板花色：
 *   - 柜体板材：用户可选（颗粒板 / 多层实木板 / 大芯板 / 实木板）
 *   - 柜门板材：单独可选（门板常升级，如柜体颗粒板 + 柜门多层板）
 * 单价为 18mm 基准裸板+饰面市场常见中端价，与 MATERIAL_PRICE 同口径。
 * ============================================================= */
export const BOARD_TYPES = {
  particle:   { name: '颗粒板',     price: 118, desc: '实木颗粒板，性价比高，防潮一般' },
  plywood:    { name: '多层实木板', price: 158, desc: '多层胶合板，握钉力与防潮更好' },
  blockboard: { name: '大芯板',     price: 172, desc: '细木工板，强度高，适合受力结构' },
  solid:      { name: '实木板',     price: 320, desc: '指接 / 直拼实木，环保好，价格高' },
};

export const BOARD_BODY_DEFAULT = 'particle';
export const BOARD_DOOR_DEFAULT = 'particle';

/* M20：板材单价自定义（工程级覆盖表：{ [板材key]: 元/㎡ }；缺省 = 用 BOARD_TYPES 默认价）
 * 覆盖值按「与默认价不同才保留」规范化，避免存一堆冗余默认值。 */
export function normalizeBoardPrices(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  Object.keys(BOARD_TYPES).forEach((k) => {
    if (!Object.prototype.hasOwnProperty.call(raw, k)) return;
    const v = Number(raw[k]);
    if (!Number.isFinite(v) || v <= 0) return;
    const r = Math.round(v * 100) / 100;
    if (r !== BOARD_TYPES[k].price) out[k] = r;
  });
  return out;
}

/** 某板材类型的实际单价（优先工程覆盖价；非法/缺省回落默认价） */
export function boardUnitPrice(key, prices) {
  const k = BOARD_TYPES[key] ? key : BOARD_BODY_DEFAULT;
  const ov = prices && typeof prices === 'object' ? Number(prices[k]) : NaN;
  if (Number.isFinite(ov) && ov > 0) return Math.round(ov * 100) / 100;
  return BOARD_TYPES[k].price;
}

/* 这些「面材」不是板材（玻璃 / 镜面 / 金属），仍按饰面单价 MATERIAL_PRICE 计价 */
export const SPECIAL_PANEL_MATS = ['glass', 'mirror', 'metal'];

/* 厚度折算系数：薄板便宜、厚板贵（9mm≈0.5，25mm≈1.35） */
export function thickFactor(t) {
  return Math.max(0.45, Math.min(1.6, (Number(t) || 18) / 18));
}

/* 封边单价：元/米（PVC / ABS 同档） */
export const BAND_PRICE_PER_M = 3.5;

/* 五金单价：元/件 */
export const HARDWARE_PRICE = {
  hinge: 12,   // 铰链（含底座）
  bar: 48,     // 条形拉手
  dot: 22,     // 圆点拉手
  slide: 68,   // 抽屉滑轨（一副）
  pin: 1.2,    // 层板销 / 层板托
};

/* 封边厚度可选档（mm）：0 = 不封边 */
export const BAND_OPTIONS = [0, 0.5, 1, 2];

/* 综合系数：材料成本 → 对外报价（含开料加工、封边人工、包装运输、门店利润） */
export const LABOR_FACTOR = 2.2;

/* =============================================================
 * M27：投影面积计价（整包综合单价）
 *
 * 投影面积 = 柜体投影到所在墙面所占面积（并集口径，见 parts.cabinetFootprintArea）。
 * 行业按投影面积报价时按「宽 × 高 × 综合单价」整包计价（含柜体、门板、封边、基础五金与利润），
 * 这里把综合单价从当前所选板材单价折算出来，切板材 / 改单价 / 切货币都会同步：
 *   综合单价 = (柜体板价 × 70% + 柜门板价 × 30%) × 投影展开系数 3.6 × 综合系数 2.2
 * 3.6 = 每 1㎡ 投影面积对应的综合板件展开面积（柜身 + 层板 + 背板 + 门板 + 损耗）。
 * ============================================================= */
export const PROJECTION_BOARD_COEF = 3.6;
export const PROJECTION_BODY_SHARE = 0.7;
export const PROJECTION_DOOR_SHARE = 0.3;

/* 报价计价方式：net = 按板件净面积（现口径，精确）；projection = 按投影面积（整包粗估） */
export const PRICING_MODES = ['net', 'projection'];
export function normalizePricingMode(v) {
  return v === 'projection' ? 'projection' : 'net';
}

/* 顶留空的收口方式 */
export const TOP_FILL_TYPES = [
  ['none', '不装（留空）'],
  ['board', '顶封板'],
  ['shadow', '暗影线'],
];
