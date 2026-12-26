/* =============================================================
 * M15 / R3：门板造型库
 *
 * 与「材质 mat」正交：mat 管颜色/纹理（奶油白、橡木、玻璃…），
 * doorStyle 管门板前脸的造型（平板、回字框、长虹…）。
 * 存储位置：cell.doorStyle / panel.doorStyle，缺省/未知值一律按 'flat'（平板）。
 * 2D 渲染见 core/render2d.js 的 drawDoorStyle2d，3D 见 Canvas3D 的 addDoorStyle3d。
 * ============================================================= */
export const DOOR_STYLES = [
  { id: 'flat',   name: '平板',   desc: '整面平板 · 通用极简' },
  { id: 'frame',  name: '回字框', desc: '四周 50mm 凸框 · 简欧 / 美式' },
  { id: 'glass',  name: '玻璃框', desc: '四周 36mm 框 + 中间玻璃' },
  { id: 'flute',  name: '长虹',   desc: '竖向细条纹 · 透光不透影' },
  { id: 'louver', name: '百叶',   desc: '横向百叶条纹' },
  { id: 'grille', name: '格栅',   desc: '竖向宽条格栅' },
];

export const DOOR_STYLE_IDS = DOOR_STYLES.map((s) => s.id);
export const DOOR_STYLE_DEFAULT = 'flat';

const MAP = new Map(DOOR_STYLES.map((s) => [s.id, s]));

/** 取造型定义；未知 / 空值回落平板 */
export function doorStyleOf(o) {
  const raw = o && typeof o === 'object' ? o.doorStyle : o;
  return MAP.get(raw) || MAP.get(DOOR_STYLE_DEFAULT);
}

/** 规范化造型 id（写库 / 读档用） */
export function doorStyleId(id) {
  return MAP.has(id) ? id : DOOR_STYLE_DEFAULT;
}
