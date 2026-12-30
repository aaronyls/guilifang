/* =============================================================
 * M19 / T1：功能件目录（纯数据 + 纯函数，无 store / Vue / three 依赖）
 *
 * 定位：安装型设备（嵌入 / 台面开孔 / 独立占位）的唯一真相源。
 *   与 decor.js 的分工：decor = 桌面摆件 / 陈设（不影响结构），
 *                     fixtures = 安装位（影响门板、台面、开孔、点位、图纸、报价）。
 *
 * 字段约定（* = 必有）：
 *   id* name* cat* install*   install: 'counter' 台面开孔 | 'cabinet' 柜内嵌入
 *                                      | 'wall' 吊柜/墙面挂装 | 'bay' 独立位
 *   front     'panel' 同饰面装饰门 | 'own' 自带面板 | 'none' 无面板
 *   panel*    {w,h} 立面占位宽 × 立面视觉高（mm）
 *   body      {w,d,h} 机体尺寸（d = 进深，3D / 净深校验用）
 *   niche*    {w,h,d} 柜体净空要求（宽 / 高 / 进深，mm）
 *   cutout    {w,h,r,dx,dy} 台面开孔（w 沿墙 / h 沿进深 / r 圆角 / dx dy 相对占位中心）
 *   under     counter 类在台面下需要让位的高度（mm，用于 drops 覆盖区）
 *   height    {min,max,ref} 推荐安装高度：ref='floor' 离地 / 'counter' 底距台面 / 'center' 中心离地
 *   drops*    {door,drawer,shelf,divider,back,bottom,plinth,kick,top} 覆盖区内要扣的件
 *             door:'replace' 表示扣掉原门后补一块同饰面装饰门
 *   vent      {area,where} 通风 / 散热开口（area mm²，行业口径 ≥100cm² = 10000mm²）
 *   utilities [{t,h,where}] 默认水电点位：h 离地(mm)，where: adjacent 邻柜 / inside 柜内 / above 上方
 *   rules     [] 该件要跑的体检规则 key（P0 规则在 checks.js 里按 install/kind 判定）
 *   glyph     方案包 / UI 的符号类别（由 fixtureGlyphSvg 统一绘制）
 *   tip       一句话安装提示（进属性面板与点位表备注）
 *
 * 尺寸口径来源：T/CHEAA 0004—2018（及 2023 修订征求意见稿）、酷家乐水电预留点位
 * 高度参照表、主流品牌安装说明；**均为国内主流参考值，最终以具体型号安装说明书为准**。
 * ============================================================= */

export const FIXTURE_CATS = [
  { id: 'kitchen', name: '厨房' },
  { id: 'laundry', name: '阳台洗衣' },
  { id: 'bath', name: '卫浴' },
  { id: 'extra', name: '其他' },
];

/* 点位类型中文名（方案包 / UI 共用） */
export const UTILITY_NAMES = {
  cold: '冷水角阀', hot: '热水角阀', drain: '排水', waterIn: '进水',
  socket: '10A 插座', socket16: '16A 插座', gas: '燃气阀',
  flue: '烟道口', vent: '通风口', floorDrain: '地漏',
};
export const UTILITY_WHERE_NAMES = { adjacent: '相邻柜', inside: '本柜内', above: '上方吊柜/吊顶', side: '侧位' };

/* 台面材质（参考价 元/延米，仅方案阶段粗估） */
export const COUNTER_MATS = {
  quartz: { name: '石英石', price: 580 },
  sintered: { name: '岩板', price: 980 },
  stainless: { name: '不锈钢', price: 420 },
  acrylic: { name: '亚克力', price: 380 },
};
export const COUNTER_MAT_DEFAULT = 'quartz';
/* 开孔加工 / 后挡水 参考单价（元/个、元/延米） */
export const COUNTER_CUT_UNIT = 120;
export const COUNTER_SPLASH_UNIT = 90;
/* 台面默认参数 */
/* on 默认 false：台面只在场景/用户显式开启时出现（衣柜墙、电视柜墙不该凭空长台面）。
 * 几何本身仍是「由地柜实时派生」，counter 只放参数，不存台面对象。 */
export const COUNTER_DEFAULT = {
  on: false, thick: 20, overhang: 20, back: 30, front: 0, cornerR: 0, mat: 'quartz',
};

export const FIXTURES = [
  {
    id: 'sink', name: '水槽', cat: 'kitchen', install: 'counter', front: 'none', glyph: 'sink',
    panel: { w: 800, h: 180 }, body: { w: 760, d: 450, h: 220 },
    cutout: { w: 720, h: 380, r: 20, dx: 0, dy: 0 },
    niche: { w: 800, h: 650, d: 550 }, under: 650,
    height: { min: 800, max: 900, ref: 'counter' },
    drops: { shelf: true, divider: true, bottom: 'waterproof' },
    utilities: [
      { t: 'cold', h: 400, where: 'inside' }, { t: 'hot', h: 400, where: 'inside' },
      { t: 'drain', h: 300, where: 'inside' },
    ],
    rules: ['fx-sink-hob-gap'],
    tip: '台下/台中/台上盆按型号开孔；柜内净深 ≥550、净高 ≥650；底板做防水（铝箔或抬高 50）',
  },
  {
    id: 'hob', name: '燃气灶', cat: 'kitchen', install: 'counter', front: 'none', glyph: 'hob',
    panel: { w: 750, h: 30 }, body: { w: 750, d: 430, h: 40 },
    cutout: { w: 680, h: 350, r: 10, dx: 0, dy: 0 },
    niche: { w: 750, h: 0, d: 550 }, under: 0,
    height: { min: 800, max: 850, ref: 'counter' },
    drops: {},
    vent: { area: 10000, where: 'bottom' },
    utilities: [{ t: 'gas', h: 450, where: 'adjacent' }],
    rules: ['fx-hood-align', 'fx-oven-under-hob'],
    tip: '开孔 680×350 R10（另有 650×350 / 700×400 档）；灶下柜需 ≥100cm² 通风孔；燃气阀可及',
  },
  {
    id: 'hood-wall', name: '顶吸油烟机', cat: 'kitchen', install: 'wall', front: 'own', glyph: 'hood',
    panel: { w: 900, h: 120 }, body: { w: 895, d: 500, h: 570 },
    niche: { w: 900, h: 700, d: 350 },
    height: { min: 650, max: 750, ref: 'counter' },
    drops: { shelf: true, bottom: true, door: true },
    utilities: [{ t: 'socket', h: 2200, where: 'above' }, { t: 'flue', h: 2400, where: 'above' }],
    rules: ['fx-hood-align', 'fx-hood-height'],
    tip: '吊柜预留宽 750/900/1000；底距台面 650–750；烟管 ≤1.5m、≤2 弯；两侧缝 ≥5',
  },
  {
    id: 'hood-side', name: '侧吸油烟机', cat: 'kitchen', install: 'wall', front: 'own', glyph: 'hoodSide',
    panel: { w: 900, h: 400 }, body: { w: 895, d: 400, h: 450 },
    niche: { w: 900, h: 450, d: 350 },
    height: { min: 350, max: 450, ref: 'counter' },
    drops: { shelf: true, bottom: true, door: true },
    utilities: [{ t: 'socket', h: 2200, where: 'above' }, { t: 'flue', h: 2400, where: 'above' }],
    rules: ['fx-hood-align', 'fx-hood-height'],
    tip: '侧吸底距台面 350–450；与灶具中心同轴（偏差 ≤50）；插座与烟道口在上方',
  },
  {
    id: 'dishwasher', name: '嵌入式洗碗机', cat: 'kitchen', install: 'cabinet', front: 'panel', glyph: 'dishwasher',
    panel: { w: 600, h: 780 }, body: { w: 595, d: 570, h: 775 },
    niche: { w: 600, h: 780, d: 580 },
    height: { min: 0, max: 0, ref: 'floor' },
    drops: { door: 'replace', drawer: true, shelf: true, divider: true, back: true, bottom: true, plinth: true, kick: true },
    utilities: [
      { t: 'socket', h: 600, where: 'adjacent' }, { t: 'cold', h: 250, where: 'adjacent' },
      { t: 'drain', h: 250, where: 'adjacent' },
    ],
    rules: ['fx-dish-near-sink', 'fx-fit-depth'],
    tip: '预留 600×780×580；紧邻水槽（≤3m）；给排水/插座在相邻柜、柜底开 100×100 过管孔；转角留 >100',
  },
  {
    id: 'steam-oven', name: '嵌入式蒸烤一体', cat: 'kitchen', install: 'cabinet', front: 'own', glyph: 'oven',
    panel: { w: 595, h: 455 }, body: { w: 595, d: 550, h: 455 },
    niche: { w: 560, h: 450, d: 560 },
    height: { min: 800, max: 1200, ref: 'center' },
    drops: { door: true, drawer: true, shelf: true, divider: true, back: 'vent' },
    utilities: [{ t: 'socket16', h: 1200, where: 'adjacent' }],
    rules: ['fx-oven-under-hob', 'fx-fit-depth'],
    tip: '中心离地 800–1200；16A 独立回路、插座设相邻柜；背板留散热槽；禁装灶正下方；蒸箱上方不嵌电器',
  },
  {
    id: 'oven', name: '嵌入式烤箱', cat: 'kitchen', install: 'cabinet', front: 'own', glyph: 'oven',
    panel: { w: 595, h: 595 }, body: { w: 595, d: 550, h: 545 },
    niche: { w: 560, h: 590, d: 560 },
    height: { min: 800, max: 1200, ref: 'center' },
    drops: { door: true, drawer: true, shelf: true, divider: true, back: 'vent' },
    utilities: [{ t: 'socket16', h: 1200, where: 'adjacent' }],
    rules: ['fx-oven-under-hob', 'fx-fit-depth'],
    tip: '底部留 20 通风、背部 30–50 散热；勿装灶具正下方；柜体板材需耐高温',
  },
  {
    id: 'microwave', name: '嵌入式微波炉', cat: 'kitchen', install: 'cabinet', front: 'own', glyph: 'microwave',
    panel: { w: 595, h: 385 }, body: { w: 595, d: 400, h: 385 },
    niche: { w: 560, h: 380, d: 500 },
    height: { min: 1000, max: 1500, ref: 'center' },
    drops: { door: true, drawer: true, shelf: true, divider: true },
    utilities: [{ t: 'socket', h: 2100, where: 'above' }],
    rules: ['fx-fit-depth'],
    tip: '开口 560×380×500；中心建议 ≤1500；台式机型上方留 100、左右各 50',
  },
  {
    id: 'sterilizer', name: '嵌入式消毒柜', cat: 'kitchen', install: 'cabinet', front: 'own', glyph: 'sterilizer',
    panel: { w: 600, h: 600 }, body: { w: 595, d: 500, h: 600 },
    niche: { w: 600, h: 600, d: 520 },
    height: { min: 0, max: 0, ref: 'floor' },
    drops: { door: true, drawer: true, shelf: true, divider: true, back: 'vent' },
    utilities: [{ t: 'socket', h: 500, where: 'adjacent' }],
    rules: ['fx-oven-under-hob'],
    tip: '灶下安装时与灶底隔 ≥150 + 背板 120×120 通气孔；独立插座',
  },
  {
    id: 'fridge-free', name: '独立式冰箱位', cat: 'kitchen', install: 'bay', front: 'own', glyph: 'fridge',
    panel: { w: 700, h: 1850 }, body: { w: 650, d: 700, h: 1800 },
    niche: { w: 900, h: 1950, d: 750 },
    height: { min: 0, max: 0, ref: 'floor' },
    drops: { door: true, drawer: true, shelf: true, divider: true, back: true, bottom: true, plinth: true, kick: true },
    utilities: [{ t: 'socket', h: 2100, where: 'above' }],
    rules: ['fx-clearance'],
    tip: '两侧 + 背部各留 ≥100 散热、上方 ≥50；不紧贴灶具/烤箱；留意开门方向',
  },
  {
    id: 'fridge-builtin', name: '嵌入式冰箱位', cat: 'kitchen', install: 'bay', front: 'panel', glyph: 'fridge',
    panel: { w: 600, h: 1800 }, body: { w: 560, d: 550, h: 1780 },
    niche: { w: 600, h: 1900, d: 560 },
    height: { min: 0, max: 0, ref: 'floor' },
    drops: { door: 'replace', drawer: true, shelf: true, divider: true, back: true, bottom: true, plinth: true, kick: true },
    utilities: [{ t: 'socket', h: 2100, where: 'above' }],
    rules: ['fx-clearance', 'fx-fit-depth'],
    tip: '上下 ≥50、后 50–80；上方不宜再嵌电器（蒸汽/冷凝水）；柜体需留通风路径',
  },
  {
    id: 'washer', name: '滚筒洗衣机位', cat: 'laundry', install: 'bay', front: 'own', glyph: 'washer',
    panel: { w: 650, h: 900 }, body: { w: 600, d: 650, h: 850 },
    niche: { w: 650, h: 900, d: 650 },
    height: { min: 0, max: 0, ref: 'floor' },
    drops: { door: true, drawer: true, shelf: true, divider: true, back: true, bottom: true, plinth: true, kick: true },
    utilities: [
      { t: 'socket', h: 1200, where: 'adjacent' }, { t: 'waterIn', h: 700, where: 'adjacent' },
      { t: 'floorDrain', h: 250, where: 'adjacent' },
    ],
    rules: ['fx-washer-box'],
    tip: '净空 650×900×650（叠放洗烘需净高 1700–1900）；插座/进水/排水在侧柜，不在机器正后；地漏用三通',
  },
  {
    id: 'dryer', name: '烘干机位', cat: 'laundry', install: 'bay', front: 'own', glyph: 'dryer',
    panel: { w: 650, h: 850 }, body: { w: 600, d: 650, h: 850 },
    niche: { w: 650, h: 850, d: 650 },
    height: { min: 900, max: 1000, ref: 'floor' },
    drops: { door: true, drawer: true, shelf: true, divider: true, back: true, bottom: true, plinth: true, kick: true },
    utilities: [{ t: 'socket', h: 1600, where: 'adjacent' }],
    rules: ['fx-washer-box'],
    tip: '叠放于洗衣机上方（需专用叠放架）；背面留 50–100；插座侧上',
  },
  {
    id: 'basin', name: '阳台洗手盆', cat: 'laundry', install: 'counter', front: 'none', glyph: 'basin',
    panel: { w: 600, h: 160 }, body: { w: 560, d: 420, h: 180 },
    cutout: { w: 520, h: 340, r: 30, dx: 0, dy: 0 },
    niche: { w: 600, h: 600, d: 550 }, under: 600,
    height: { min: 850, max: 900, ref: 'counter' },
    drops: { shelf: true, divider: true, bottom: 'waterproof' },
    utilities: [
      { t: 'cold', h: 450, where: 'inside' }, { t: 'hot', h: 450, where: 'inside' },
      { t: 'drain', h: 350, where: 'inside' },
    ],
    rules: ['fx-counter-height'],
    tip: '台面高 850–900、后挡水 20；冷热角阀 400–450；台盆柜留足下水弯空间',
  },
];

export const FIXTURE_BY_ID = new Map(FIXTURES.map((f) => [f.id, f]));
export function fixtureById(id) { return FIXTURE_BY_ID.get(id) || null; }
export function fixtureIds() { return FIXTURES.map((f) => f.id); }
export function fixturesByCat(cat) { return FIXTURES.filter((f) => f.cat === cat); }

/** 目录 + 实例 spec 覆盖（浅合并嵌套对象，不改原对象） */
export function fixtureSpec(fx) {
  const def = fixtureById(fx && fx.kind) || FIXTURES[0];
  const ov = (fx && fx.spec) || {};
  const merge = (a, b) => ({ ...(a || {}), ...((b && typeof b === 'object') ? b : {}) });
  return {
    ...def,
    panel: merge(def.panel, ov.panel),
    body: merge(def.body, ov.body),
    niche: merge(def.niche, ov.niche),
    cutout: def.cutout ? merge(def.cutout, ov.cutout) : (ov.cutout || null),
    utilities: Array.isArray(ov.utilities) ? ov.utilities : def.utilities,
    install: ov.install || def.install,
    front: ov.front || def.front,
    height: merge(def.height, ov.height),
  };
}

/** 功能件显示名（实例可改名） */
export function fixtureName(fx) {
  if (fx && fx.name) return fx.name;
  const d = fixtureById(fx && fx.kind);
  return d ? d.name : '功能位';
}

/** 一句话净空要求：「600 × 780 × 580」 */
export function fixtureNicheText(fx) {
  const n = fixtureSpec(fx).niche || {};
  return `${Math.round(n.w || 0)} × ${Math.round(n.h || 0)} × ${Math.round(n.d || 0)}`;
}

/** 100×100 线性图标（纯字符串 SVG，UI / 方案包 v-html 共用） */
export function fixtureGlyphSvg(kind, color = '#2563EB') {
  const g = (fixtureById(kind) || {}).glyph || 'box';
  const s = (inner) => `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round">${inner}</svg>`;
  switch (g) {
    case 'sink': case 'basin':
      return s('<rect x="10" y="32" width="80" height="46" rx="6"/><path d="M30 32V16h14v16M50 16v10"/><path d="M50 56v10"/><path d="M10 62h80"/>');
    case 'hob':
      return s('<rect x="8" y="28" width="84" height="44" rx="4"/><circle cx="32" cy="50" r="13"/><circle cx="68" cy="50" r="13"/><path d="M32 50h.01M68 50h.01"/>');
    case 'hood':
      return s('<path d="M10 30h80l-12 26H22z"/><rect x="40" y="56" width="20" height="28"/><path d="M50 16v-8"/>');
    case 'hoodSide':
      return s('<path d="M22 14h56v20l-8 20H30l-8-20z"/><path d="M30 54v30h40V54"/><path d="M40 40h20"/>');
    case 'dishwasher': case 'sterilizer': case 'microwave':
      return s('<rect x="14" y="10" width="72" height="80" rx="4"/><rect x="24" y="28" width="52" height="40" rx="3"/><path d="M24 20h20M76 20h4"/>');
    case 'oven':
      return s('<rect x="12" y="14" width="76" height="72" rx="4"/><rect x="22" y="34" width="56" height="42" rx="2"/><path d="M22 24h30M76 24h2"/><circle cx="78" cy="24" r="3"/>');
    case 'fridge':
      return s('<rect x="22" y="6" width="56" height="88" rx="4"/><path d="M22 42h56"/><path d="M32 22v10M32 54v14"/>');
    case 'washer': case 'dryer':
      return s('<rect x="14" y="8" width="72" height="84" rx="4"/><circle cx="50" cy="56" r="22"/><circle cx="50" cy="56" r="15"/><path d="M24 22h16"/>');
    default:
      return s('<rect x="16" y="16" width="68" height="68" rx="4"/><path d="M16 40h68"/>');
  }
}

/** 免责声明（图纸 / UI 统一口径） */
export const FIXTURE_DISCLAIMER = '尺寸为国内主流参考值，最终以具体型号安装说明书及现场复尺为准';
