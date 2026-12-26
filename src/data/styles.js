/* ================= 风格（一键换装） =================
 * 一套风格 = 门板饰面 door + 柜身饰面 body + 把手颜色 handle
 *         + 整套门板造型 doorStyle（见 doorStyles.js）+ 整套把手型式 handleType（bar 条形 / dot 圆点）。
 * 换装由 store.applyMakeover(styleId) 执行：整空间所有柜体一次改完，一步可撤销；
 * 玻璃 / 格栅 / 镜面等特殊饰面门板不会被覆盖成木色（保留原材质）。
 */
export const STYLES = [
  { id: 'cream',    name: '奶油风',   door: 'cream',  body: 'cream',  handle: '#b9a98c', doorStyle: 'flat',   handleType: 'bar' },
  { id: 'modern',   name: '极简',     door: 'grey',   body: 'grey',   handle: '#7a7b80', doorStyle: 'flat',   handleType: 'bar' },
  { id: 'wood',     name: '原木',     door: 'oak',    body: 'oak',    handle: '#8a6d45', doorStyle: 'flat',   handleType: 'bar' },
  { id: 'lux',      name: '轻奢',     door: 'dark',   body: 'dark',   handle: '#c9a86a', doorStyle: 'frame',  handleType: 'bar' },
  { id: 'cn',       name: '新中式',   door: 'walnut', body: 'walnut', handle: '#c9a86a', doorStyle: 'frame',  handleType: 'dot' },
  { id: 'french',   name: '法式',     door: 'cream',  body: 'cream',  handle: '#c9a86a', doorStyle: 'frame',  handleType: 'dot' },
  { id: 'japanese', name: '日式',     door: 'oak',    body: 'cream',  handle: '#8a6d45', doorStyle: 'louver', handleType: 'bar' },
  { id: 'glass',    name: '通透玻璃', door: 'glass',  body: 'grey',   handle: '#7a7b80', doorStyle: 'glass',  handleType: 'bar' },
];
