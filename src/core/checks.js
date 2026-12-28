/* =============================================================
 * M16 / R4：方案体检（纯函数，无 store / Vue 依赖，可直接单测）
 *
 * 定位：设计助手 —— 只给「警告 warn / 建议 tip」，**不阻断设计、不改数据**。
 * 规则全部基于数据可算的量（尺寸、分格、标注），不猜意图：
 *   1) over-wall      柜体越出墙面（左 / 右 / 顶）
 *   2) cab-overlap    同墙同面两柜立面重叠（可能重复放柜）
 *   3) cab-height     柜高 > 2440（超标准板长，需拼接）
 *   4) cab-depth      柜深 < 350 或 > 650
 *   5) door-width     单扇门宽 > 600（易下垂）
 *   6) door-height    门板高 > 2000（近一门到顶，建议拉直器）
 *   7) drawer-height  抽屉面高 < 120 或 > 400
 *   8) shelf-span     层板跨度 > 900 且无中竖板
 *   9) cell-small     格口某边 < 150（不好用）
 *  10) hang-height    标了「挂衣 / 长衣 / 短衣」的格子净高不足
 *                     （长衣 ≥ 1300、短衣 ≥ 900、未注明 ≥ 1100，扣上下板厚）
 *  11) opening-blocked 柜体立面挡住同一面墙的门窗洞口（M18）
 * ============================================================= */
import { cabinetDividerSegments } from './cabinet.js';
import { leafCount, DOOR_GAP_MM } from './handles.js';

export const CHECK_RULE_NAMES = {
  'over-wall': '超出墙面',
  'cab-overlap': '柜体重叠',
  'cab-height': '柜体超高',
  'cab-depth': '柜体进深',
  'door-width': '门扇过宽',
  'door-height': '门板过高',
  'drawer-height': '抽屉面高度',
  'shelf-span': '层板跨度',
  'cell-small': '格口过小',
  'hang-height': '挂衣净高',
  'opening-blocked': '挡住洞口',
};

const sign = (side) => (Number(side) < 0 ? -1 : 1);

/**
 * 整个空间的方案体检
 * @param {object} room 画布（含 walls / cabinets / activeWallIdx）
 * @returns {{issues: Array, summary: {warn:number, tip:number, total:number}}}
 */
export function checkRoom(room) {
  const issues = [];
  const walls = (room && room.walls) || [];
  const wallById = new Map(walls.map((w) => [w.id, w]));
  const active = walls[Number(room && room.activeWallIdx) || 0] || walls[0] || null;
  const cabs = ((room && room.cabinets) || []).filter((c) => c && !c.hidden);

  const add = (level, rule, cb, message, extra = {}) => {
    const tail = extra.cellIndex != null ? '|c' + extra.cellIndex
      : (extra.pid ? '|p' + extra.pid : (extra.otherId ? '|o' + extra.otherId : ''));
    issues.push({
      key: `${rule}|${cb.id}${tail}`,
      level,
      rule,
      ruleName: CHECK_RULE_NAMES[rule] || rule,
      cabId: cb.id,
      cabName: cb.name || cb.id,
      message,
      ...extra,
    });
  };

  cabs.forEach((cb) => {
    const wall = wallById.get(cb.wallId) || active;
    const W = Number(wall && wall.length) || 0;
    const H = Number(wall && wall.height) || 0;
    const thick = Math.max(9, Number(cb.specs && cb.specs.thick) || 18);

    if (W > 0) {
      if (cb.x < -2) add('warn', 'over-wall', cb, `柜体左端越出墙面 ${Math.round(-cb.x)}mm，可能撞到相邻墙或悬空`);
      if (cb.x + cb.w > W + 2) add('warn', 'over-wall', cb, `柜体右端越出墙面 ${Math.round(cb.x + cb.w - W)}mm，超出部分无处落脚`);
    }
    if (H > 0) {
      if (cb.y < -2) add('warn', 'over-wall', cb, `柜体顶部越出墙高 ${Math.round(-cb.y)}mm`);
      if (cb.y + cb.h > H + 2) add('warn', 'over-wall', cb, `柜体底部越出墙面下沿 ${Math.round(cb.y + cb.h - H)}mm`);
    }
    /* M18：柜体挡住门窗洞口（同墙、立面矩形相交 > 20mm；洞口贯穿墙厚，正反两面都算） */
    (wall && Array.isArray(wall.openings) ? wall.openings : []).forEach((op) => {
      if (!op) return;
      const ox0 = Number(op.x) || 0;
      const ox1 = ox0 + (Number(op.w) || 0);
      const oy0 = Number(op.sill) || 0;
      const oy1 = oy0 + (Number(op.h) || 0);
      const ix = Math.min((Number(cb.x) || 0) + (Number(cb.w) || 0), ox1) - Math.max(Number(cb.x) || 0, ox0);
      const iy = Math.min((Number(cb.y) || 0) + (Number(cb.h) || 0), oy1) - Math.max(Number(cb.y) || 0, oy0);
      if (ix > 20 && iy > 20) {
        add('warn', 'opening-blocked', cb,
          `挡住${op.kind === 'window' ? '窗洞' : '门洞'}（距墙起点 ${Math.round(ox0)}mm，${Math.round(Number(op.w) || 0)}×${Math.round(Number(op.h) || 0)}mm），需挪开柜体或调整洞口`,
          { otherId: op.id });
      }
    });
    if (cb.h > 2440 + 1) add('warn', 'cab-height', cb, `柜高 ${Math.round(cb.h)}mm > 2440mm（标准板长），需上下拼接并加连接件`);
    if (cb.d < 350 - 1) add('tip', 'cab-depth', cb, `柜深 ${Math.round(cb.d)}mm < 350mm，挂衣与常规收纳会受限`);
    else if (cb.d > 650 + 1) add('tip', 'cab-depth', cb, `柜深 ${Math.round(cb.d)}mm > 650mm，里侧东西不好拿，建议 550–600mm`);

    (cb.cells || []).forEach((c, i) => {
      if (c.hidden) return;
      if (c.type === 'door') {
        const n = leafCount(c);
        const leafW = (c.w - (n === 2 ? DOOR_GAP_MM : 0)) / n;
        if (leafW > 600 + 1) {
          add('tip', 'door-width', cb, `门扇宽 ${Math.round(leafW)}mm > 600mm，时间久易下垂，建议改双开或加中竖板`, { cellIndex: i });
        }
        if (c.h > 2000 + 1) {
          add('tip', 'door-height', cb, `门板高 ${Math.round(c.h)}mm（近一门到顶），建议配拉直器`, { cellIndex: i });
        }
      } else if (c.type === 'drawer') {
        if (c.h < 120 - 1) add('tip', 'drawer-height', cb, `抽屉面高 ${Math.round(c.h)}mm < 120mm，做成抽屉后基本放不下东西`, { cellIndex: i });
        else if (c.h > 400 + 1) add('tip', 'drawer-height', cb, `抽屉面高 ${Math.round(c.h)}mm > 400mm，过深易晃、里侧不好拿`, { cellIndex: i });
      }
      if (c.w < 150 || c.h < 150) {
        add('tip', 'cell-small', cb, `格口 ${Math.round(c.w)}×${Math.round(c.h)}mm 偏小（有边 < 150mm），不好放东西`, { cellIndex: i });
      }
      /* 挂衣净高：靠图层自定义名（specs.labels['cell:i']）识别「挂衣区 / 长衣 / 短衣」 */
      const label = (cb.specs && cb.specs.labels && cb.specs.labels['cell:' + i]) || '';
      if (/挂衣|长衣|短衣/.test(label)) {
        const need = /长衣/.test(label) ? 1300 : (/短衣/.test(label) ? 900 : 1100);
        const netH = Math.round(c.h - thick * 2);
        if (netH < need) {
          add('tip', 'hang-height', cb, `「${label}」净高 ${netH}mm < ${need}mm，${need === 1300 ? '长衣会拖到层板' : '衣服挂不舒服'}`, { cellIndex: i });
        }
      }
    });

    (cb.panels || []).forEach((p) => {
      const n = p.leaves === 2 ? 2 : 1;
      const leafW = (p.w - (n === 2 ? DOOR_GAP_MM : 0)) / n;
      if (leafW > 600 + 1) {
        add('tip', 'door-width', cb, `跨格门板单扇宽 ${Math.round(leafW)}mm > 600mm，易下垂`, { pid: p.pid });
      }
    });

    /* 层板跨度：一条横向层板线段 > 900mm 且中间没有竖板跨过 → 合并成一条提醒（取最大跨度） */
    const seg = cabinetDividerSegments(cb);
    const vs = seg.v || [];
    let worst = 0;
    (seg.h || []).forEach((sg) => {
      const span = sg.b - sg.a;
      if (span <= 900 + 1) return;
      const hasPost = vs.some((v) => v.a <= sg.pos + 2 && v.b >= sg.pos - 2
        && v.pos > sg.a + 40 && v.pos < sg.b - 40);
      if (!hasPost && span > worst) worst = span;
    });
    if (worst > 0) {
      add('tip', 'shelf-span', cb, `层板跨度 ${Math.round(worst)}mm > 900mm 且中间无竖板，久了易下垂，建议加中竖板或拉条`);
    }
  });

  /* 同墙同面两柜立面重叠（重复放柜 / 摆错位置） */
  for (let i = 0; i < cabs.length; i++) {
    for (let j = i + 1; j < cabs.length; j++) {
      const A = cabs[i];
      const B = cabs[j];
      if ((A.wallId || '') !== (B.wallId || '')) continue;
      if (sign(A.side) !== sign(B.side)) continue;
      const ox = Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x);
      const oy = Math.min(A.y + A.h, B.y + B.h) - Math.max(A.y, B.y);
      if (ox > 5 && oy > 5) {
        issues.push({
          key: `cab-overlap|${A.id}|${B.id}`,
          level: 'warn',
          rule: 'cab-overlap',
          ruleName: CHECK_RULE_NAMES['cab-overlap'],
          cabId: A.id,
          cabName: A.name || A.id,
          otherId: B.id,
          otherName: B.name || B.id,
          message: `「${A.name || A.id}」与「${B.name || B.id}」立面重叠 ${Math.round(ox)}×${Math.round(oy)}mm，可能重复放柜`,
        });
      }
    }
  }

  /* 警告在前，同级保持发现顺序 */
  const order = { warn: 0, tip: 1 };
  issues.sort((a, b) => (order[a.level] ?? 9) - (order[b.level] ?? 9));
  const warn = issues.filter((x) => x.level === 'warn').length;
  const tip = issues.filter((x) => x.level === 'tip').length;
  return { issues, summary: { warn, tip, total: issues.length } };
}
