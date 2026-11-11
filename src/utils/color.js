import { MATERIALS } from '../data/materials.js';

/* 颜色加深/减淡（pct 为负数减淡，正数加深） */
export function shade(hex, pct) {
  if (hex && hex.startsWith('#')) {
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r = Math.max(0, Math.min(255, r + pct));
    g = Math.max(0, Math.min(255, g + pct));
    b = Math.max(0, Math.min(255, b + pct));
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }
  return hex || '#ccc';
}

/* 材质填充 */
export function matFill(m) {
  const mm = MATERIALS[m] || MATERIALS.cream;
  if (mm.render === 'wood') return m === 'walnut' ? 'url(#p-wood-walnut)' : 'url(#p-wood-oak)';
  if (mm.render === 'glass') return mm.color;
  if (mm.render === 'grille') return mm.base;
  if (mm.render === 'stone') return 'url(#p-stone)';
  if (mm.render === 'fabric') return 'url(#p-fabric)';
  if (mm.render === 'metal') return 'url(#p-metal)';
  return mm.color;
}

/* 材质描边 */
export function matStroke(m) {
  const mm = MATERIALS[m] || MATERIALS.cream;
  if (mm.render === 'glass') return 'rgba(120,140,160,0.5)';
  if (mm.render === 'solid') return shade(mm.color, -18);
  if (mm.render === 'grille') return shade(mm.base, -22);
  if (mm.render === 'wood') return m === 'walnut' ? '#5f4230' : '#b8975f';
  return shade(mm.base || mm.color, -24);
}

/* 材质色板背景色 */
export function matSwatchBg(m) {
  const mm = MATERIALS[m];
  if (!mm) return '#ccc';
  if (mm.render === 'wood') return m === 'walnut' ? '#7d5a3f' : '#d9b98a';
  if (mm.render === 'glass') return 'rgba(180,200,220,.4)';
  if (mm.render === 'grille') return mm.base;
  if (mm.render === 'solid') return mm.color;
  return mm.base || mm.color;
}

/* 材质对应的纯色（用于 3D 渲染） */
export function matColor(m) {
  const mm = MATERIALS[m] || MATERIALS.cream;
  if (mm.render === 'wood') return m === 'walnut' ? '#7d5a3f' : '#d9b98a';
  if (mm.render === 'glass') return 'rgba(180,200,220,0.5)';
  if (mm.render === 'grille') return mm.base;
  if (mm.render === 'solid') return mm.color;
  return mm.base || mm.color;
}

/* 构建 SVG defs（网格 + 纹理 pattern） */
export function buildDefs(gridColor) {
  let d = `<defs>`;
  d += `<pattern id="p-grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="${gridColor}" stroke-width="0.5"/></pattern>`;
  d += `<pattern id="p-wood-oak" width="80" height="9" patternUnits="userSpaceOnUse"><rect width="80" height="9" fill="#d9b98a"/><path d="M0 3 Q18 1 38 3 T80 3" stroke="#c3a16e" stroke-width="1" fill="none"/><path d="M0 6 Q24 5 50 6 T80 6" stroke="#b8975f" stroke-width="0.7" fill="none"/></pattern>`;
  d += `<pattern id="p-wood-walnut" width="80" height="9" patternUnits="userSpaceOnUse"><rect width="80" height="9" fill="#7d5a3f"/><path d="M0 3 Q18 1 38 3 T80 3" stroke="#63432e" stroke-width="1.2" fill="none"/><path d="M0 6 Q24 5 50 6 T80 6" stroke="#573922" stroke-width="0.8" fill="none"/></pattern>`;
  d += `<pattern id="p-stone" width="60" height="60" patternUnits="userSpaceOnUse"><rect width="60" height="60" fill="#e7e4de"/><path d="M0 20 Q30 15 60 22 M0 45 Q28 40 60 48" stroke="#c9c3b8" stroke-width="0.8" fill="none" opacity="0.6"/><circle cx="15" cy="10" r="0.8" fill="#b8b3aa"/><circle cx="42" cy="33" r="0.7" fill="#b8b3aa"/><circle cx="28" cy="52" r="0.6" fill="#c0bbb0"/></pattern>`;
  d += `<pattern id="p-fabric" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="#cdbfa8"/><path d="M0 0h6M0 3h6" stroke="#b8a88f" stroke-width="0.6"/></pattern>`;
  d += `<pattern id="p-metal" width="3" height="3" patternUnits="userSpaceOnUse"><rect width="3" height="3" fill="#c8ccd2"/><line x1="1.5" y1="0" x2="1.5" y2="3" stroke="#aeb4bb" stroke-width="0.6"/></pattern>`;
  d += `</defs>`;
  return d;
}

/* =============================================================
 * 功能色（画布专用）：不跟 UI 品牌色混用。
 * 2D 立面、3D 描边、三视图导出必须取同一份，否则选中框会三种蓝。
 * ============================================================= */
export const SELECT_COLOR = '#2563EB';       // 选中框 / 控制点
export const SELECT_SOFT = '#8FB8E8';        // 选中框的浅描边（虚线提示）
export const ACCENT_COLOR = '#A16207';       // 分隔线选中（黄铜）
export const HOVER_COLOR = '#7EA6DC';        // 鼠标悬停：比选中浅一档的外轮廓
