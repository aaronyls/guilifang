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
 * M19 / T8 功能位六条（只提示、不改数据）：
 *  12) fx-fit-width      功能位净宽不足
 *  13) fx-fit-height     嵌入位净高不足
 *  14) fx-fit-depth      所在柜进深不足（嵌入 ≥550 / 洗碗机 ≥580 / 洗衣机 ≥650）
 *  15) fx-hood-align     灶上无烟机 / 烟机与灶不同轴
 *  16) fx-dish-near-sink 洗碗机距水槽 > 3m 或墙面无水槽
 *  17) fx-oven-under-hob 蒸烤箱/消毒柜装在灶正下方
 * ============================================================= */
import { cabinetDividerSegments } from './cabinet.js';
import { leafCount, DOOR_GAP_MM } from './handles.js';
import { fixtureSpec, fixtureName } from '../data/fixtures.js';
import {
  fixtureRect, facadeRect, fixtureCenterX, fixturesForCabinet, counterRuns, fixtureCutouts,
} from './fixtures.js';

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
  'fx-fit-width': '功能位净宽',
  'fx-fit-height': '功能位净高',
  'fx-fit-depth': '功能位净深',
  'fx-hood-align': '烟机与灶',
  'fx-dish-near-sink': '洗碗机距水槽',
  'fx-oven-under-hob': '灶下禁装电器',
  /* P1 / M24：散热与操作净距全量规则 */
  'fx-clearance': '冰箱散热',
  'fx-hood-height': '烟机安装高度',
  'fx-sink-hob-gap': '水槽灶间距',
  'fx-steam-above-oven': '蒸烤箱上方',
  'fx-washer-box': '洗衣机位净空',
  'fx-counter-margin': '开孔距台面边',
  'fx-counter-height': '台面高度',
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

  /* ---------------- M19 / T8：功能位体检 ----------------
   * 只基于「功能位目录 + 墙立面几何」可算的量，不猜意图；
   * issue 带 fixtureId/wallId 供 CheckModal 直接选中功能位。 */
  const fxIssue = (level, rule, wall, fx, message, extra = {}) => {
    issues.push({
      key: `${rule}|${wall.id}|${fx.id}${extra.otherId ? '|' + extra.otherId : ''}`,
      level,
      rule,
      ruleName: CHECK_RULE_NAMES[rule] || rule,
      cabId: extra.cabId || '',
      cabName: fixtureName(fx),
      fixtureId: fx.id,
      wallId: wall.id,
      message,
      ...extra,
    });
  };
  walls.forEach((wall) => {
    const fxs = (wall && Array.isArray(wall.fixtures)) ? wall.fixtures.filter(Boolean) : [];
    const wallCabs = cabs.filter((cb) => (cb.wallId || (active && active.id)) === wall.id);

    /* ---------------- P1：台面开孔边距 / 台面高度（按台面 run 与开孔实时派生） ---------------- */
    const counterOn = !!(wall && wall.counter && wall.counter.on);
    if (counterOn && fxs.length) {
      const cutIssue = (level, rule, msg, extra) => {
        issues.push({
          key: `${rule}|${wall.id}|${extra.cutId || extra.runTopY || ''}`,
          level, rule, ruleName: CHECK_RULE_NAMES[rule] || rule,
          cabId: '', cabName: extra.cutName || '台面', wallId: wall.id, message: msg, ...extra,
        });
      };
      const runsAll = [1, -1].flatMap((s) => counterRuns(wall, cabs, s).map((r) => ({ ...r, side: s })));
      /* 开孔距台面各边 ≥ 50mm（运输 / 加工 / 受力） */
      fixtureCutouts(wall, cabs).forEach((cut) => {
        if (cut.runX1 == null || cut.runX2 == null) return;
        const marginL = cut.x - cut.runX1;
        const marginR = cut.runX2 - (cut.x + cut.w);
        const run = runsAll.find((r) => r.side === sign(cut.side) && r.x1 <= cut.x + 1 && r.x2 >= cut.x + cut.w - 1);
        const depth = (run && run.depth) || cut.depth || 620;
        const marginF = depth - (cut.y + cut.h);
        const marginB = cut.y;
        const min = Math.min(marginL, marginR, marginF, marginB);
        if (min < 50) {
          const nm = cut.src === 'manual' ? (cut.label || '自留孔') : (cut.name || '开孔');
          cutIssue('warn', 'fx-counter-margin',
            `${nm}开孔距台面边最近仅 ${Math.round(Math.max(0, min))}mm（<50mm），运输与受力易开裂，建议内移或缩小孔`,
            { cutId: cut.id, cutName: nm, fixtureId: cut.src === 'fixture' ? cut.fid : '', otherId: cut.id });
        }
      });
      /* 台面完成面离地应在 780–920（灶/水槽常规 800–900；阳台盆 850–900） */
      const seenTop = new Set();
      runsAll.forEach((run) => {
        const topAbs = Math.round((Number(wall.height) || 0) - run.topY);
        const k = run.topY;
        if (seenTop.has(k)) return;
        seenTop.add(k);
        if (topAbs < 780 || topAbs > 920) {
          cutIssue('tip', 'fx-counter-height',
            `台面完成面离地 ${topAbs}mm，偏离常规 800–900mm（建议按主要使用者身高调整）`,
            { cutName: '台面', runTopY: k });
        }
      });
    }

    if (!fxs.length) return;
    const hostCabs = (fx) => wallCabs.filter((cb) => fixturesForCabinet(cb, { ...wall, fixtures: [fx] }).length > 0);
    const specOf = (fx) => fixtureSpec(fx);
    const byKind = (k) => fxs.filter((f) => f.kind === k);
    const center = fixtureCenterX;

    fxs.forEach((fx) => {
      const sp = specOf(fx);
      const hosts = hostCabs(fx);
      const host0 = hosts[0];
      const add = (level, rule, msg, otherId, extra = {}) => fxIssue(level, rule, wall, fx, msg, {
        cabId: host0 && host0.id, otherId, ...extra,
      });
      /* ① 净宽：占位宽 / 覆盖柜跨度 都要 ≥ niche.w */
      if (sp.niche && sp.niche.w > 0) {
        const need = sp.niche.w;
        if (Number(fx.w) + 20 < need) {
          add('warn', 'fx-fit-width', `${fixtureName(fx)}位宽 ${Math.round(fx.w)}mm，需净宽 ${Math.round(need)}mm（差 ${Math.round(need - fx.w)}mm）`, undefined, { fix: 'fixture' });
        } else if (hosts.length) {
          const r = fixtureRect(fx);
          const span = Math.max(...hosts.map((cb) => {
            const f = facadeRect(cb);
            return Math.min(f.x2, r.x2) - Math.max(f.x1, r.x1);
          }));
          if (span + 20 < need) {
            add('warn', 'fx-fit-width', `所在柜可用净宽 ${Math.round(span)}mm，${fixtureName(fx)}需 ${Math.round(need)}mm`, undefined, { fix: 'fixture' });
          }
        }
      }
      /* ② 净高：嵌入位自身高度 / 柜身净高 */
      if (sp.install === 'cabinet' && sp.niche && sp.niche.h > 0) {
        const need = sp.niche.h;
        if (Number(fx.h) + 20 < need) {
          add('warn', 'fx-fit-height', `${fixtureName(fx)}开口高 ${Math.round(fx.h)}mm，需 ${Math.round(need)}mm（差 ${Math.round(need - fx.h)}mm）`, undefined, { fix: 'fixture' });
        }
      }
      /* ③ 净深：所在柜进深（取覆盖柜的最小进深） */
      if (sp.niche && sp.niche.d > 0 && hosts.length) {
        const d = Math.min(...hosts.map((cb) => Number(cb.d) || 0));
        if (d + 10 < sp.niche.d) {
          add('warn', 'fx-fit-depth', `柜深 ${Math.round(d)}mm < ${fixtureName(fx)}需净深 ${Math.round(sp.niche.d)}mm，机器会凸出或装不进`, undefined, { fix: 'fixture' });
        }
      }
      /* ④ 灶上烟机同轴 */
      if (fx.kind === 'hob') {
        const hoods = [...byKind('hood-wall'), ...byKind('hood-side')].filter((o) => sign(o.side) === sign(fx.side));
        const near = hoods.map((o) => ({ o, d: Math.abs(center(o) - center(fx)) })).sort((a, b) => a.d - b.d)[0];
        if (!near || near.d > 450) {
          add('tip', 'fx-hood-align', `灶具上方 900mm 范围内没有烟机，建议补一台同轴烟机`);
        } else if (near.d > 50) {
          add('tip', 'fx-hood-align', `烟机与灶具中心偏 ${Math.round(near.d)}mm，建议 ≤50mm`, near.o.id);
        }
      }
      /* ⑤ 洗碗机紧邻水槽 */
      if (fx.kind === 'dishwasher') {
        const sinks = [...byKind('sink'), ...byKind('basin')].filter((o) => sign(o.side) === sign(fx.side));
        if (!sinks.length) {
          add('warn', 'fx-dish-near-sink', `这面墙没有水槽位；洗碗机给排水需靠近水槽（≤3m）且点位在相邻柜`);
        } else {
          const d = Math.min(...sinks.map((o) => Math.abs(center(o) - center(fx))));
          if (d > 3000) add('warn', 'fx-dish-near-sink', `洗碗机距水槽 ${Math.round(d)}mm > 3000mm，给排水过长且不符合就近原则`);
        }
      }
      /* ⑥ 灶下不装蒸烤箱 / 消毒柜 */
      if (['steam-oven', 'oven', 'sterilizer'].includes(fx.kind)) {
        const hobs = byKind('hob').filter((o) => sign(o.side) === sign(fx.side));
        const bad = hobs.find((o) => Math.abs(center(o) - center(fx)) < 200 && Number(fx.y) > Number(o.y));
        if (bad) add('warn', 'fx-oven-under-hob', `${fixtureName(fx)}装在燃气灶正下方，高温与燃气风险，建议移到高柜或邻跨`, bad.id);
      }

      /* ---------------- P1 / M24：散热 · 净距 · 操作台高度 ---------------- */
      /* ⑦ 冰箱散热：上方净距 ≥50；与灶 / 烤箱 / 蒸烤箱 / 消毒柜水平净距 ≥100 */
      if (fx.kind === 'fridge-free' || fx.kind === 'fridge-builtin') {
        const topGap = Math.round(Number(fx.y) || 0);
        if (topGap < 50) {
          add('warn', 'fx-clearance', `${fixtureName(fx)}上方仅 ${topGap}mm（<50mm），散热不足且顶部无法检修`);
        }
        const heat = fxs.filter((o) => o.id !== fx.id && sign(o.side) === sign(fx.side)
          && ['hob', 'oven', 'steam-oven', 'sterilizer'].includes(o.kind));
        const near = heat.map((o) => {
          const fxr = fixtureRect(fx);
          const or = fixtureRect(o);
          const gap = Math.max(0, Math.max(or.x1 - fxr.x2, fxr.x1 - or.x2));
          return { o, gap };
        }).sort((a, b) => a.gap - b.gap)[0];
        if (near && near.gap < 100) {
          add('warn', 'fx-clearance', `${fixtureName(fx)}距${fixtureName(near.o)}仅 ${Math.round(near.gap)}mm（<100mm），热源贴太近影响散热`, near.o.id);
        }
      }
      /* ⑧ 烟机安装高度：底距台面 顶吸 650–750 / 侧吸 350–450（容差 ±10） */
      if (fx.kind === 'hood-wall' || fx.kind === 'hood-side') {
        const runs = counterRuns(wall, cabs, sign(fx.side));
        const cx0 = center(fx);
        const run = runs.find((r) => cx0 >= r.x1 - 1 && cx0 <= r.x2 + 1);
        if (run) {
          const H0 = Number(wall.height) || 0;
          const counterAbs = H0 - run.topY;
          const bottomAbs = H0 - ((Number(fx.y) || 0) + (Number(fx.h) || 0));
          const gap = Math.round(bottomAbs - counterAbs);
          const lo = Number(sp.height && sp.height.min) || 0;
          const hi = Number(sp.height && sp.height.max) || 0;
          if (lo && gap < lo - 10) {
            add('warn', 'fx-hood-height', `烟机底距台面 ${gap}mm < ${lo}mm（偏低，易碰头），建议 ${lo}–${hi}mm`);
          } else if (hi && gap > hi + 10) {
            add('tip', 'fx-hood-height', `烟机底距台面 ${gap}mm > ${hi}mm（偏高，吸油烟效果下降），建议 ${lo}–${hi}mm`);
          }
        }
      }
      /* ⑨ 水槽与灶中心距 ≥600（建议 800–900） */
      if (fx.kind === 'sink' || fx.kind === 'basin') {
        const hobs = byKind('hob').filter((o) => sign(o.side) === sign(fx.side));
        const near = hobs.map((o) => ({ o, d: Math.abs(center(o) - center(fx)) })).sort((a, b) => a.d - b.d)[0];
        if (near && near.d < 600) {
          add('warn', 'fx-sink-hob-gap', `水槽与灶中心距仅 ${Math.round(near.d)}mm（<600mm），洗切炒动线太挤，建议 800–900mm`, near.o.id);
        }
      }
      /* ⑩ 蒸烤箱上方 450mm 内不再叠嵌电器 */
      if (fx.kind === 'steam-oven' || fx.kind === 'oven') {
        const above = fxs.find((o) => o.id !== fx.id && sign(o.side) === sign(fx.side)
          && ['steam-oven', 'oven', 'microwave', 'sterilizer'].includes(o.kind)
          && (Number(o.y) || 0) + (Number(o.h) || 0) <= (Number(fx.y) || 0) + 5
          && (Number(fx.y) || 0) - ((Number(o.y) || 0) + (Number(o.h) || 0)) <= 450
          && Math.min(Number(o.x) + Number(o.w), Number(fx.x) + Number(fx.w)) - Math.max(Number(o.x), Number(fx.x)) > 100);
        if (above) {
          const gapUp = Math.max(0, Math.round((Number(fx.y) || 0) - ((Number(above.y) || 0) + (Number(above.h) || 0))));
          add('tip', 'fx-steam-above-oven', `${fixtureName(above)}紧贴${fixtureName(fx)}上方 ${gapUp}mm，蒸汽与散热叠加，建议错开或加隔热层`, above.id);
        }
      }
      /* ⑪ 洗衣机位净空盒：净宽 / 净深 + 洗烘叠放净高 1700–1900 */
      if (fx.kind === 'washer' || fx.kind === 'dryer') {
        const niche = sp.niche || {};
        if (niche.w && Number(fx.w) + 20 < niche.w) {
          add('warn', 'fx-washer-box', `${fixtureName(fx)}位宽 ${Math.round(fx.w)}mm < 需净宽 ${Math.round(niche.w)}mm，机身塞不进`, undefined, { fix: 'fixture' });
        }
        if (niche.d && hosts.length) {
          const d = Math.min(...hosts.map((cb) => Number(cb.d) || 0));
          if (d + 10 < niche.d) {
            add('warn', 'fx-washer-box', `柜深 ${Math.round(d)}mm < ${fixtureName(fx)}需净深 ${Math.round(niche.d)}mm（管线与机身凸出）`);
          }
        }
        const pair = fxs.find((o) => o.id !== fx.id && sign(o.side) === sign(fx.side)
          && ((fx.kind === 'washer' && o.kind === 'dryer') || (fx.kind === 'dryer' && o.kind === 'washer'))
          && Math.min(Number(o.x) + Number(o.w), Number(fx.x) + Number(fx.w)) - Math.max(Number(o.x), Number(fx.x)) > 100);
        if (pair && fx.kind === 'washer') {
          const hiTop = Math.min(Number(fx.y) || 0, Number(pair.y) || 0);
          const loBot = Math.max((Number(fx.y) || 0) + (Number(fx.h) || 0), (Number(pair.y) || 0) + (Number(pair.h) || 0));
          const stackH = loBot - hiTop;
          if (stackH < 1700) add('warn', 'fx-washer-box', `洗烘叠放净高仅 ${Math.round(stackH)}mm（<1700mm），叠放架与散热不足`);
          else if (stackH > 1900) add('tip', 'fx-washer-box', `洗烘叠放净高 ${Math.round(stackH)}mm（>1900mm），上方取放偏高`);
        }
      }
    });
  });

  /* 警告在前，同级保持发现顺序 */
  const order = { warn: 0, tip: 1 };
  issues.sort((a, b) => (order[a.level] ?? 9) - (order[b.level] ?? 9));
  const warn = issues.filter((x) => x.level === 'warn').length;
  const tip = issues.filter((x) => x.level === 'tip').length;
  return { issues, summary: { warn, tip, total: issues.length } };
}
