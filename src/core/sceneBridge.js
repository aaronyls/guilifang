/* 3D 渲染器桥接：供导出模块拿到当前 WebGL 画布 */
let api = null;

export function registerThree(next) {
  api = next;
}

export function getThreeApi() {
  return api;
}

/* 快捷操作条在 3D 模式下需要知道「选中对象的屏幕位置」。
 * Canvas3D 在每帧渲染后把当前选中的包围盒投影到屏幕坐标，
 * 写进这里；CtxToolbar 监听变化即可贴到对象旁边。 */
let anchor = null;
let anchorVersion = 0;

export function setThreeAnchor(next) {
  anchor = next;
  anchorVersion++;
}

export function getThreeAnchor() {
  return anchor;
}

/* 变更计数：CtxToolbar 用它判断是否需要重新定位 */
export function threeAnchorVersion() {
  return anchorVersion;
}
