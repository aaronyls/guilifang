/* ================= 柜型预设（含分格结构） ================= */

export const TYPE_NAMES = { door: '门板', drawer: '抽屉', flapUp: '上翻门', flapDown: '下翻门', open: '开放格' };

export const PANEL_TYPES = ['door', 'drawer', 'flapUp', 'flapDown', 'open'];

/* =============================================================
 * M14：把手对齐原则（6 个预置统一口径）
 *   ① 同一排门（上沿对齐）等高、同朝向 → 把手在同一水平线；
 *   ② 相邻门成对（左开 + 右开）→ 两只把手对称贴在中缝两侧；
 *   ③ 整体左右对称的柜体（衣柜 / 橱柜 / 电视柜 / 屏风柜 / 鞋柜）把手也左右对称。
 *   ⚠️ 门宽 > 700 会自动按双开（leaves=2）处理，两只把手天然对称于门中缝。
 * ============================================================= */
export const PRESETS = [
  { id: 'wardrobe', name: '衣柜', w: 1800, h: 2400, d: 600, bottom: 100, top: 0,
    cells: [
      /* 两组 900 对开门，4 行等高对齐：顶柜 400 / 主门 1300（竖拉手）/ 双抽屉 350+350 */
      { x: 0, y: 0, w: 900, h: 400, type: 'door', mat: 'cream' },
      { x: 0, y: 400, w: 900, h: 1300, type: 'door', mat: 'cream' },
      { x: 0, y: 1700, w: 900, h: 350, type: 'drawer', mat: 'cream' },
      { x: 0, y: 2050, w: 900, h: 350, type: 'drawer', mat: 'cream' },
      { x: 900, y: 0, w: 900, h: 400, type: 'door', mat: 'cream' },
      { x: 900, y: 400, w: 900, h: 1300, type: 'door', mat: 'cream' },
      { x: 900, y: 1700, w: 900, h: 350, type: 'drawer', mat: 'cream' },
      { x: 900, y: 2050, w: 900, h: 350, type: 'drawer', mat: 'cream' },
    ] },
  { id: 'kitchen', name: '橱柜', w: 3000, h: 2400, d: 600, bottom: 100, top: 0,
    cells: [
      /* 上柜 3 组 1000 对开门（同一水平线），地柜「抽屉 - 对开门 - 抽屉」左右对称 */
      { x: 0, y: 0, w: 1000, h: 700, type: 'door', mat: 'oak' },
      { x: 1000, y: 0, w: 1000, h: 700, type: 'door', mat: 'oak' },
      { x: 2000, y: 0, w: 1000, h: 700, type: 'door', mat: 'oak' },
      /* 中部操作台留开放格：预设原来这里没有单元格，柜身会空出一条「洞」 */
      { x: 0, y: 700, w: 3000, h: 900, type: 'open', mat: 'oak' },
      { x: 0, y: 1600, w: 1000, h: 800, type: 'drawer', mat: 'oak' },
      { x: 1000, y: 1600, w: 1000, h: 800, type: 'door', mat: 'oak' },
      { x: 2000, y: 1600, w: 1000, h: 800, type: 'drawer', mat: 'oak' },
    ] },
  { id: 'tvwall', name: '满墙电视柜', w: 3600, h: 2400, d: 350, bottom: 100, top: 0,
    cells: [
      /* 顶柜 6 扇单开门 600，两两成对（L,R / L,R / L,R） */
      { x: 0, y: 0, w: 600, h: 400, type: 'door', mat: 'grey' },
      { x: 600, y: 0, w: 600, h: 400, type: 'door', mat: 'grey', hinge: 'right' },
      { x: 1200, y: 0, w: 600, h: 400, type: 'door', mat: 'grey' },
      { x: 1800, y: 0, w: 600, h: 400, type: 'door', mat: 'grey', hinge: 'right' },
      { x: 2400, y: 0, w: 600, h: 400, type: 'door', mat: 'grey' },
      { x: 3000, y: 0, w: 600, h: 400, type: 'door', mat: 'grey', hinge: 'right' },
      /* 电视位两侧高柜：左门左开、右门右开 → 两只把手都朝电视（左右对称） */
      { x: 0, y: 400, w: 500, h: 1200, type: 'door', mat: 'grey' },
      { x: 3100, y: 400, w: 500, h: 1200, type: 'door', mat: 'grey', hinge: 'right' },
      { x: 500, y: 400, w: 2600, h: 1200, type: 'open', mat: 'grille' },
      /* 地柜：两端抽屉，中段 4 门两两成对 */
      { x: 0, y: 1600, w: 600, h: 800, type: 'drawer', mat: 'grey' },
      { x: 600, y: 1600, w: 600, h: 800, type: 'door', mat: 'grey' },
      { x: 1200, y: 1600, w: 600, h: 800, type: 'door', mat: 'grey', hinge: 'right' },
      { x: 1800, y: 1600, w: 600, h: 800, type: 'door', mat: 'grey' },
      { x: 2400, y: 1600, w: 600, h: 800, type: 'door', mat: 'grey', hinge: 'right' },
      { x: 3000, y: 1600, w: 600, h: 800, type: 'drawer', mat: 'grey' },
    ] },
  { id: 'corner', name: '转角柜', w: 2400, h: 2400, d: 600, bottom: 100, top: 0,
    cells: [
      /* 3 列 800 对开门 × 4 行等高（顶柜 400 / 主门 1200 / 抽屉 400 / 下门 400）：
       * 每排把手同一水平线；玻璃门 / 中下开放格左右成对，整体镜像对称 */
      { x: 0, y: 0, w: 800, h: 400, type: 'door', mat: 'glass' },
      { x: 800, y: 0, w: 800, h: 400, type: 'door', mat: 'walnut' },
      { x: 1600, y: 0, w: 800, h: 400, type: 'door', mat: 'glass' },
      { x: 0, y: 400, w: 800, h: 1200, type: 'door', mat: 'walnut' },
      { x: 800, y: 400, w: 800, h: 1200, type: 'door', mat: 'walnut' },
      { x: 1600, y: 400, w: 800, h: 1200, type: 'door', mat: 'walnut' },
      { x: 0, y: 1600, w: 800, h: 400, type: 'drawer', mat: 'walnut' },
      { x: 800, y: 1600, w: 800, h: 400, type: 'drawer', mat: 'walnut' },
      { x: 1600, y: 1600, w: 800, h: 400, type: 'drawer', mat: 'walnut' },
      { x: 0, y: 2000, w: 800, h: 400, type: 'door', mat: 'glass' },
      { x: 800, y: 2000, w: 800, h: 400, type: 'open', mat: 'grille' },
      { x: 1600, y: 2000, w: 800, h: 400, type: 'door', mat: 'glass' },
    ] },
  { id: 'screen', name: '屏风柜', w: 2200, h: 2200, d: 650, bottom: 0, top: 0,
    cells: [
      { x: 0, y: 0, w: 2200, h: 500, type: 'open', mat: 'grille' },
      { x: 0, y: 500, w: 700, h: 1100, type: 'door', mat: 'walnut' },
      { x: 700, y: 500, w: 800, h: 1100, type: 'open', mat: 'grille' },
      /* 右门右开 → 把手朝中间开放格，与左门镜像对称 */
      { x: 1500, y: 500, w: 700, h: 1100, type: 'door', mat: 'walnut', hinge: 'right' },
      { x: 0, y: 1600, w: 700, h: 600, type: 'door', mat: 'walnut' },
      { x: 700, y: 1600, w: 800, h: 600, type: 'open', mat: 'grille' },
      { x: 1500, y: 1600, w: 700, h: 600, type: 'door', mat: 'walnut', hinge: 'right' },
    ] },
  { id: 'shoe', name: '鞋柜', w: 1500, h: 2400, d: 350, bottom: 100, top: 0,
    cells: [
      { x: 0, y: 0, w: 1500, h: 500, type: 'door', mat: 'grey' }, { x: 0, y: 500, w: 1500, h: 500, type: 'open', mat: 'grey' },
      /* 两组 750 对开门（宽 > 700 自动双开），把手对称于各自门中缝 */
      { x: 0, y: 1000, w: 750, h: 1400, type: 'door', mat: 'grey' }, { x: 750, y: 1000, w: 750, h: 1400, type: 'door', mat: 'grey' },
    ] },
  /* 注：M2.1 起撤掉「圆弧转角柜」预置（corner-arc）。
   * 用户明确异形柜不应靠预置实现，改为：2D 切到「顶视图」→ 选中任意柜体 → 拖柜体四角
   * 调出圆角（store.setCabinetCornerRadius → cabinet.cornerR + 平面 outline），
   * 这样所有柜子都能按需异形，而不是只有某个预置能用。 */
];

/* 预置柜子缩略图 SVG（内部元素，用于右侧卡片） */
export const PRESET_SVGS = {
  wardrobe: '<rect x="3" y="2" width="18" height="40" rx="1" fill="#f5eddd" stroke="#c9bda6"/><line x1="12" y1="2" x2="12" y2="42" stroke="#c9bda6"/><line x1="3" y1="16" x2="21" y2="16" stroke="#c9bda6"/><line x1="3" y1="34" x2="21" y2="34" stroke="#c9bda6"/>',
  kitchen: '<rect x="3" y="2" width="42" height="16" rx="1" fill="#e5cdb0" stroke="#c9a97b"/><line x1="17" y1="2" x2="17" y2="18" stroke="#c9a97b"/><line x1="31" y1="2" x2="31" y2="18" stroke="#c9a97b"/><rect x="3" y="24" width="42" height="18" rx="1" fill="#e5cdb0" stroke="#c9a97b"/><line x1="17" y1="24" x2="17" y2="42" stroke="#c9a97b"/><line x1="31" y1="24" x2="31" y2="42" stroke="#c9a97b"/>',
  tvwall: '<rect x="3" y="2" width="42" height="40" rx="1" fill="#e8e8ec" stroke="#bfc0c6"/><rect x="13" y="14" width="22" height="16" fill="#4b4b55"/><line x1="3" y1="10" x2="45" y2="10" stroke="#bfc0c6"/><line x1="3" y1="34" x2="45" y2="34" stroke="#bfc0c6"/>',
  corner: '<rect x="3" y="2" width="16" height="40" rx="1" fill="#7d5a3f" stroke="#5f4230"/><line x1="11" y1="2" x2="11" y2="42" stroke="#5f4230"/><rect x="19" y="2" width="26" height="16" rx="1" fill="#a8c4dc" stroke="#7a9ab8" opacity="0.8"/>',
  screen: '<rect x="3" y="2" width="42" height="40" rx="1" fill="none" stroke="#c9bda6"/><rect x="3" y="2" width="42" height="14" fill="#d9cdb6"/><rect x="3" y="28" width="42" height="14" fill="#d9cdb6"/><line x1="10" y1="16" x2="10" y2="28" stroke="#c9a97b"/><line x1="18" y1="16" x2="18" y2="28" stroke="#c9a97b"/><line x1="26" y1="16" x2="26" y2="28" stroke="#c9a97b"/><line x1="34" y1="16" x2="34" y2="28" stroke="#c9a97b"/>',
  shoe: '<rect x="3" y="2" width="42" height="12" rx="1" fill="#e8e8ec" stroke="#bfc0c6"/><rect x="3" y="18" width="42" height="10" fill="#fff" stroke="#bfc0c6"/><rect x="3" y="30" width="20" height="12" rx="1" fill="#e8e8ec" stroke="#bfc0c6"/><rect x="25" y="30" width="20" height="12" rx="1" fill="#e8e8ec" stroke="#bfc0c6"/>',
};
