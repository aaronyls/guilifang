/* =============================================================
 * P1 / M25：水电点位图例库（纯数据，UI / 2D / 导出 / 方案包共用）
 *
 * 与 wall.fixtures 的分工：
 *   fixtures = 安装位（影响门板 / 台面 / 开孔 / 适配）
 *   points   = 水电预留点位（插座 / 角阀 / 排水 / 燃气 / 烟道 / 开关），
 *              只带「沿墙 x + 离地高 h + 安装面 side」，可独立增删与拖动。
 * 点位表（fixtureSchedule.utilities）是「功能位推荐点位」，points 是「实际落位点位」。
 * 默认离地高参考：酷家乐水电预留点位高度参照表 / T/CHEAA 0004—2018。
 * ============================================================= */
export const POINT_TYPES = {
  socket10: { name: '10A 插座', short: '10A', color: '#2563EB', h: 300 },
  socket16: { name: '16A 插座', short: '16A', color: '#1D4ED8', h: 300 },
  cold: { name: '冷水口', short: '冷', color: '#0891B2', h: 400 },
  hot: { name: '热水口', short: '热', color: '#DC2626', h: 400 },
  drain: { name: '排水口', short: '排', color: '#0E7490', h: 300 },
  floorDrain: { name: '地漏', short: '漏', color: '#0E7490', h: 250 },
  gas: { name: '燃气阀', short: '气', color: '#D97706', h: 450 },
  flue: { name: '烟道口', short: '烟', color: '#6B7280', h: 2200 },
  switch: { name: '开关', short: '开', color: '#B45309', h: 1300 },
};
export const POINT_KEYS = Object.keys(POINT_TYPES);
export const POINT_COLOR_DEFAULT = '#2563EB';
