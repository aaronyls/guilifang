/* ================= 柜型预设（含分格结构） ================= */
import { makeRoundCornerOutline } from '../core/cabinet.js';

export const TYPE_NAMES = { door: '门板', drawer: '抽屉', flapUp: '上翻门', flapDown: '下翻门', open: '开放格' };

export const PANEL_TYPES = ['door', 'drawer', 'flapUp', 'flapDown', 'open'];

export const PRESETS = [
  { id: 'wardrobe', name: '衣柜', w: 1800, h: 2400, d: 600, bottom: 100, top: 0,
    cells: [
      { x: 0, y: 0, w: 600, h: 500, type: 'door', mat: 'cream' }, { x: 0, y: 500, w: 600, h: 1900, type: 'door', mat: 'cream' },
      { x: 600, y: 0, w: 600, h: 1200, type: 'door', mat: 'cream' }, { x: 600, y: 1200, w: 600, h: 400, type: 'drawer', mat: 'cream' }, { x: 600, y: 1600, w: 600, h: 400, type: 'drawer', mat: 'cream' },
      { x: 1200, y: 0, w: 600, h: 1200, type: 'door', mat: 'cream', hinge: 'right' }, { x: 1200, y: 1200, w: 600, h: 400, type: 'drawer', mat: 'cream' }, { x: 1200, y: 1600, w: 600, h: 400, type: 'drawer', mat: 'cream' },
    ] },
  { id: 'kitchen', name: '橱柜', w: 3000, h: 2400, d: 600, bottom: 100, top: 0,
    cells: [
      { x: 0, y: 0, w: 1000, h: 700, type: 'door', mat: 'oak' }, { x: 1000, y: 0, w: 1000, h: 700, type: 'door', mat: 'oak' }, { x: 2000, y: 0, w: 1000, h: 700, type: 'door', mat: 'oak' },
      /* 中部操作台留开放格：预设原来这里没有单元格，柜身会空出一条「洞」 */
      { x: 0, y: 700, w: 3000, h: 900, type: 'open', mat: 'oak' },
      { x: 0, y: 1600, w: 750, h: 800, type: 'drawer', mat: 'oak' }, { x: 750, y: 1600, w: 750, h: 800, type: 'drawer', mat: 'oak' }, { x: 1500, y: 1600, w: 1500, h: 800, type: 'door', mat: 'oak' },
    ] },
  { id: 'tvwall', name: '满墙电视柜', w: 3600, h: 2400, d: 350, bottom: 100, top: 0,
    cells: [
      { x: 0, y: 0, w: 3600, h: 400, type: 'door', mat: 'grey' }, { x: 0, y: 400, w: 500, h: 1200, type: 'door', mat: 'grey' }, { x: 3100, y: 400, w: 500, h: 1200, type: 'door', mat: 'grey' },
      { x: 500, y: 400, w: 2600, h: 1200, type: 'open', mat: 'grille' },
      { x: 0, y: 1600, w: 600, h: 800, type: 'drawer', mat: 'grey' }, { x: 600, y: 1600, w: 600, h: 800, type: 'door', mat: 'grey' }, { x: 1200, y: 1600, w: 600, h: 800, type: 'door', mat: 'grey' },
      { x: 1800, y: 1600, w: 600, h: 800, type: 'door', mat: 'grey' }, { x: 2400, y: 1600, w: 600, h: 800, type: 'door', mat: 'grey' }, { x: 3000, y: 1600, w: 600, h: 800, type: 'drawer', mat: 'grey' },
    ] },
  { id: 'corner', name: '转角柜', w: 2400, h: 2400, d: 600, bottom: 100, top: 0,
    cells: [
      { x: 0, y: 0, w: 800, h: 2400, type: 'door', mat: 'walnut' }, { x: 800, y: 0, w: 800, h: 1200, type: 'door', mat: 'walnut' }, { x: 800, y: 1200, w: 800, h: 400, type: 'drawer', mat: 'walnut' }, { x: 800, y: 1600, w: 800, h: 800, type: 'door', mat: 'walnut' },
      { x: 1600, y: 0, w: 800, h: 800, type: 'door', mat: 'glass' }, { x: 1600, y: 800, w: 800, h: 800, type: 'open', mat: 'grille' }, { x: 1600, y: 1600, w: 800, h: 800, type: 'door', mat: 'walnut' },
    ] },
  { id: 'screen', name: '屏风柜', w: 2200, h: 2200, d: 650, bottom: 0, top: 0,
    cells: [
      { x: 0, y: 0, w: 2200, h: 500, type: 'open', mat: 'grille' }, { x: 0, y: 500, w: 700, h: 1100, type: 'door', mat: 'walnut' }, { x: 700, y: 500, w: 800, h: 1100, type: 'open', mat: 'grille' }, { x: 1500, y: 500, w: 700, h: 1100, type: 'door', mat: 'walnut' },
      { x: 0, y: 1600, w: 700, h: 600, type: 'door', mat: 'walnut' }, { x: 700, y: 1600, w: 800, h: 600, type: 'open', mat: 'grille' }, { x: 1500, y: 1600, w: 700, h: 600, type: 'door', mat: 'walnut' },
    ] },
  { id: 'shoe', name: '鞋柜', w: 1500, h: 2400, d: 350, bottom: 100, top: 0,
    cells: [
      { x: 0, y: 0, w: 1500, h: 500, type: 'door', mat: 'grey' }, { x: 0, y: 500, w: 1500, h: 500, type: 'open', mat: 'grey' },
      { x: 0, y: 1000, w: 750, h: 1400, type: 'door', mat: 'grey', leaves: 1 }, { x: 750, y: 1000, w: 750, h: 1400, type: 'door', mat: 'grey', leaves: 1, hinge: 'right' },
    ] },
  /* 圆弧转角柜（M2）：cells 仍是普通矩形分格，异形只体现在 outline 上。
   * outline 坐标口径 = 柜身局部坐标，所以本预置 top/bottom 必须为 0（柜身 = 总高 h）；
   * 若以后要加顶/底留空，须按 bodyOf(cb).oh 重新生成轮廓，否则轮廓会比柜身高出留空量。
   * 轮廓来源：cabinet.js 的 makeRoundCornerOutline（纯几何生成器，无反向依赖，不构成循环 import）。 */
  { id: 'corner-arc', name: '圆弧转角柜', w: 1000, h: 2400, d: 600, bottom: 0, top: 0,
    outline: makeRoundCornerOutline(1000, 2400, 300),
    cells: [
      { x: 0, y: 0, w: 1000, h: 400, type: 'open', mat: 'grille' },
      { x: 0, y: 400, w: 1000, h: 1200, type: 'door', mat: 'walnut' },
      { x: 0, y: 1600, w: 500, h: 800, type: 'drawer', mat: 'walnut' },
      { x: 500, y: 1600, w: 500, h: 800, type: 'open', mat: 'walnut' },
    ] },
];

/* 预置柜子缩略图 SVG（内部元素，用于右侧卡片） */
export const PRESET_SVGS = {
  wardrobe: '<rect x="3" y="2" width="18" height="40" rx="1" fill="#f5eddd" stroke="#c9bda6"/><line x1="12" y1="2" x2="12" y2="42" stroke="#c9bda6"/><line x1="3" y1="16" x2="21" y2="16" stroke="#c9bda6"/><line x1="3" y1="34" x2="21" y2="34" stroke="#c9bda6"/>',
  kitchen: '<rect x="3" y="2" width="42" height="16" rx="1" fill="#e5cdb0" stroke="#c9a97b"/><line x1="17" y1="2" x2="17" y2="18" stroke="#c9a97b"/><line x1="31" y1="2" x2="31" y2="18" stroke="#c9a97b"/><rect x="3" y="24" width="42" height="18" rx="1" fill="#e5cdb0" stroke="#c9a97b"/><line x1="17" y1="24" x2="17" y2="42" stroke="#c9a97b"/><line x1="31" y1="24" x2="31" y2="42" stroke="#c9a97b"/>',
  tvwall: '<rect x="3" y="2" width="42" height="40" rx="1" fill="#e8e8ec" stroke="#bfc0c6"/><rect x="13" y="14" width="22" height="16" fill="#4b4b55"/><line x1="3" y1="10" x2="45" y2="10" stroke="#bfc0c6"/><line x1="3" y1="34" x2="45" y2="34" stroke="#bfc0c6"/>',
  corner: '<rect x="3" y="2" width="16" height="40" rx="1" fill="#7d5a3f" stroke="#5f4230"/><line x1="11" y1="2" x2="11" y2="42" stroke="#5f4230"/><rect x="19" y="2" width="26" height="16" rx="1" fill="#a8c4dc" stroke="#7a9ab8" opacity="0.8"/>',
  screen: '<rect x="3" y="2" width="42" height="40" rx="1" fill="none" stroke="#c9bda6"/><rect x="3" y="2" width="42" height="14" fill="#d9cdb6"/><rect x="3" y="28" width="42" height="14" fill="#d9cdb6"/><line x1="10" y1="16" x2="10" y2="28" stroke="#c9a97b"/><line x1="18" y1="16" x2="18" y2="28" stroke="#c9a97b"/><line x1="26" y1="16" x2="26" y2="28" stroke="#c9a97b"/><line x1="34" y1="16" x2="34" y2="28" stroke="#c9a97b"/>',
  shoe: '<rect x="3" y="2" width="42" height="12" rx="1" fill="#e8e8ec" stroke="#bfc0c6"/><rect x="3" y="18" width="42" height="10" fill="#fff" stroke="#bfc0c6"/><rect x="3" y="30" width="20" height="12" rx="1" fill="#e8e8ec" stroke="#bfc0c6"/><rect x="25" y="30" width="20" height="12" rx="1" fill="#e8e8ec" stroke="#bfc0c6"/>',
  'corner-arc': '<path d="M4 4 H38 Q44 4 44 10 V42 H4 Z" fill="#f3e9da" stroke="#c9a97b"/><line x1="4" y1="18" x2="44" y2="18" stroke="#c9a97b"/><line x1="22" y1="30" x2="22" y2="42" stroke="#c9a97b"/><line x1="4" y1="30" x2="44" y2="30" stroke="#c9a97b"/>',
};
