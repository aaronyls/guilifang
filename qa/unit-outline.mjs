/* =============================================================
 * 轮廓几何单测（M2.1 口径）：node qa/unit-outline.mjs
 *
 * M2.1 变更（用户口径）：
 *   - 异形柜 outline 语义 = **平面 footprint**（x=沿墙、y=深度，mm），不再用立面轮廓；
 *   - 撤销「圆弧转角柜」预置；改为任意柜体在顶视图拖角 → cornerR + makePlanOutline；
 *   - 新增 cabinet.js：makePlanOutline(w,d,radii) / cabinetPlanOutline(cb)。
 *
 * 本文件覆盖：
 *   1) geometry.js 的 7 个 outline 纯函数（展开点列 / SVG path / 射线命中 / 包围盒 /
 *      鞋带面积 / 5mm 扫描线并集 / 缩放）+ M2.1 的 projectOnSegment；
 *   2) cabinet.js 平面轮廓生成器 makePlanOutline / cabinetPlanOutline（默认矩形、单角、
 *      四角、radii 超限夹取、点序、面积、命中、与 outlineArea 一致性）；
 *   3) presets.js 预置收敛（corner-arc 已移除、其余预置未被动）。
 *
 * 判定用相对误差 1%；非法输入必须安全降级（[] / 0 / false / ''）。
 * ============================================================= */
import {
  outlinePoints, outlineToSvgPath, pointInOutline, outlineBounds,
  outlineArea, outlineUnionArea, scaleOutline, projectOnSegment,
} from '../src/core/geometry.js';
import { makePlanOutline, cabinetPlanOutline } from '../src/core/cabinet.js';
import { PRESETS, PRESET_SVGS } from '../src/data/presets.js';

const log = [];
const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);
const eqJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const near = (a, b, rel = 1e-9) => Math.abs(a - b) <= Math.max(1e-9, Math.abs(b) * rel);

/* ================= 1. 平面轮廓基础（makePlanOutline 矩形） ================= */
const rect = makePlanOutline(900, 600);                 // 900 沿墙 × 600 进深
ok('makePlanOutline(900,600) 返回 4 个顶点', rect.length === 4, `len=${rect.length}`);
ok('顶点顺序：tl→tr→br→bl（x 沿墙、y 深度，顺时针）',
  eqJson(rect, [{ x: 0, y: 0 }, { x: 900, y: 0 }, { x: 900, y: 600 }, { x: 0, y: 600 }]),
  JSON.stringify(rect));
ok('默认 radii 不带 r（纯矩形）', rect.every((p) => p.r === undefined), JSON.stringify(rect));
ok('radii=undefined 与默认一致', eqJson(makePlanOutline(900, 600, undefined), rect));
ok('矩形面积 = 900×600 = 540,000', near(outlineArea(rect), 540000), `${outlineArea(rect)}`);
ok('矩形包围盒 = {0,0,900,600}', eqJson(outlineBounds(rect), { x: 0, y: 0, w: 900, h: 600 }),
  JSON.stringify(outlineBounds(rect)));
ok('矩形展开折线仍 4 点（无圆角不采样）', outlinePoints(rect).length === 4, `len=${outlinePoints(rect).length}`);
ok('非法尺寸兜底：makePlanOutline(0,0) 至少 1×1、仍是 4 点',
  makePlanOutline(0, 0).length === 4 && makePlanOutline(0, 0)[2].x === 1 && makePlanOutline(0, 0)[2].y === 1,
  JSON.stringify(makePlanOutline(0, 0)));

/* ================= 2. 点命中（射线法 + 边界） ================= */
ok('矩形内部点 (450,300) → true', pointInOutline(rect, 450, 300) === true);
ok('矩形外部点 (-1,300) → false', pointInOutline(rect, -1, 300) === false);
ok('边界外 1mm (901,300) → false', pointInOutline(rect, 901, 300) === false);
ok('边界上的点 (900,300) → true（边界算命中）', pointInOutline(rect, 900, 300) === true);

/* ================= 3. SVG path ================= */
const path = outlineToSvgPath(rect);
ok('SVG path 以 M 开头', path.startsWith('M '), path.slice(0, 12));
ok('SVG path 以 Z 结尾', path.endsWith(' Z'), path.slice(-12));
ok('SVG 矩形含 3 个 L 段', path.split('L ').length - 1 === 3, `count=${path.split('L ').length - 1}`);
const tPath = outlineToSvgPath(rect, 100, 50, 0.5);
ok('SVG 带变换 (ox=100,oy=50,k=0.5) 首点 = 100,50', tPath.startsWith('M 100 50'), tPath.slice(0, 16));

/* ================= 4. 单角圆角平面轮廓：采样 / 面积 / 命中 ================= */
const round = makePlanOutline(1000, 600, { tr: 200 });   // 只圆右上（贴墙右）角
ok('单角圆角：原始点列仍 4 点，仅 tr 带 r=200', round.length === 4 && round[1].r === 200, JSON.stringify(round));
const rPts = outlinePoints(round);
ok('圆角轮廓展开点数 > 4（有弧段采样）', rPts.length > 4, `len=${rPts.length}`);
ok('单角圆角默认 16 段采样：3 直角 + 17 弧点 = 20 点', rPts.length === 20, `len=${rPts.length}`);
ok('samples=4 时弧段采样数下降（20 → 8 点）', outlinePoints(round, 4).length === 8,
  `len=${outlinePoints(round, 4).length}`);
const rArea = outlineArea(round);
ok('圆角轮廓面积 < 同尺寸矩形 600,000（切掉角）', rArea < 600000, `${rArea}`);
ok('圆角轮廓面积 > 0.9×矩形（切割量合理，不穿）', rArea > 600000 * 0.9, `${rArea}`);
ok('圆角面积 < 同尺寸矩形面积', rArea < outlineArea(makePlanOutline(1000, 600)), `${rArea}`);
ok('圆角轮廓包围盒仍是整矩形（圆角不越界）',
  eqJson(outlineBounds(round), { x: 0, y: 0, w: 1000, h: 600 }), JSON.stringify(outlineBounds(round)));
const rBig = makePlanOutline(1000, 600, { tr: 290 });
ok('圆角越大面积越小（r=290 < r=200）', outlineArea(rBig) < rArea, `r290=${outlineArea(rBig)} r200=${rArea}`);
ok('圆角 SVG 含 Q 命令且闭合',
  outlineToSvgPath(round).split('Q ').length - 1 === 1 && outlineToSvgPath(round).endsWith(' Z'),
  outlineToSvgPath(round).slice(0, 48));

/* 被切掉的直角角落：矩形 true、圆角 false（平面命中按 footprint 更严） */
ok('被切掉的右上角 (995,5) 在圆角轮廓外 → false', pointInOutline(round, 995, 5) === false);
ok('同一点在纯矩形内 → true（证明圆角更严）', pointInOutline(makePlanOutline(1000, 600), 995, 5) === true);
ok('圆角弧外侧 (960,40) → false', pointInOutline(round, 960, 40) === false);
ok('圆角弧内侧 (960,200) → true', pointInOutline(round, 960, 200) === true);
ok('圆角柜内部 (500,300) → true', pointInOutline(round, 500, 300) === true);

/* ================= 5. radii 夹取 / 四角圆角 ================= */
/* v3.7：上限放到「短边长度」= 四分之一圆弧（原先是 min/2−10） */
const clampR = makePlanOutline(400, 400, { tl: 1000 });
ok('radii 超限被夹到短边长度 400', clampR[0].r === 400, `r=${clampR[0].r}`);
ok('超限夹取等价于显式 400', eqJson(clampR, makePlanOutline(400, 400, { tl: 400 })));
ok('求 > 短边时两角之和不超过边长（600×600 两角 999 → 300/300）',
  eqJson(makePlanOutline(600, 600, { br: 999, bl: 999 }),
    [{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 600, y: 600, r: 300 }, { x: 0, y: 600, r: 300 }]));
ok('负半径 → 0（等同直角）', eqJson(makePlanOutline(900, 600, { bl: -50 }), rect));
ok('非数字半径 → 0（等同直角）', eqJson(makePlanOutline(900, 600, { br: 'abc' }), rect));
const round4 = makePlanOutline(1000, 600, { tl: 150, tr: 150, br: 150, bl: 150 });
ok('四角圆角：4 个顶点都带 r', [0, 1, 2, 3].every((i) => round4[i].r === 150), JSON.stringify(round4));
ok('四角圆角面积 < 单角圆角面积', outlineArea(round4) < rArea,
  `4角=${outlineArea(round4)} 单角=${rArea}`);
ok('四角圆角展开点数 = 4×17 = 68（四段弧采样）', outlinePoints(round4).length === 68,
  `len=${outlinePoints(round4).length}`);
ok('四角圆角与 outlineArea 一致（鞋带公式）',
  near(outlineArea(round4), outlineArea(makePlanOutline(1000, 600, { tl: 150, tr: 150, br: 150, bl: 150 }))));

/* ================= 6. cabinetPlanOutline：outline 优先 / cornerR 派生 ================= */
const cbPlain = { id: 'cbA', w: 900, d: 600, cells: [] };
ok('cabinetPlanOutline(普通柜) = 矩形 w×d 4 点', eqJson(cabinetPlanOutline(cbPlain), makePlanOutline(900, 600)),
  JSON.stringify(cabinetPlanOutline(cbPlain)));
ok('cabinetPlanOutline(普通柜) 面积 = w×d', near(outlineArea(cabinetPlanOutline(cbPlain)), 540000));
const cbRound = { id: 'cbB', w: 900, d: 600, cornerR: { tl: 0, tr: 150, br: 0, bl: 0 }, cells: [] };
const planRound = cabinetPlanOutline(cbRound);
ok('cabinetPlanOutline(cornerR.tr=150) 派生 tr 圆角', planRound.length === 4 && planRound[1].r === 150,
  JSON.stringify(planRound));
ok('cabinetPlanOutline(cornerR) 面积 < w×d', outlineArea(planRound) < 540000, `${outlineArea(planRound)}`);
ok('cabinetPlanOutline(cornerR) 与 makePlanOutline 完全一致（单一来源）',
  eqJson(planRound, makePlanOutline(900, 600, { tl: 0, tr: 150, br: 0, bl: 0 })));
ok('cabinetPlanOutline 优先用持久化 outline（原样返回）',
  eqJson(cabinetPlanOutline({ w: 900, d: 600, outline: [{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 0, y: 300 }] }),
    [{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 0, y: 300 }]));
ok('cabinetPlanOutline(outline=[]) 非法 → 回退 cornerR/矩形',
  eqJson(cabinetPlanOutline({ w: 900, d: 600, outline: [] }), makePlanOutline(900, 600)));
ok('cabinetPlanOutline(cornerR 全 0) = 矩形', eqJson(
  cabinetPlanOutline({ w: 900, d: 600, cornerR: { tl: 0, tr: 0, br: 0, bl: 0 } }), makePlanOutline(900, 600)));
ok('cabinetPlanOutline(cornerR 超限) 被夹到短边 600（四分之一圆弧）', cabinetPlanOutline({ w: 900, d: 600, cornerR: { br: 9999 } })[2].r === 600,
  JSON.stringify(cabinetPlanOutline({ w: 900, d: 600, cornerR: { br: 9999 } })));
ok('cabinetPlanOutline(null) → []', eqJson(cabinetPlanOutline(null), []));

/* ================= 7. 并集面积（扫线法） ================= */
const unionSame = outlineUnionArea([rect, rect]);
ok('两个完全相同矩形：并集 = 单个面积', near(unionSame, 540000), `${unionSame}`);
const overlapB = scaleOutline(rect, 300, 0, 1);          // 与 rect 沿墙重叠 600
const unionOverlap = outlineUnionArea([rect, overlapB]);
const sumArea = outlineArea(rect) + outlineArea(overlapB);
ok('两个重叠矩形：并集 < 面积和', unionOverlap < sumArea, `union=${unionOverlap} sum=${sumArea}`);
ok('两个重叠矩形：并集 > 单个矩形', unionOverlap > outlineArea(rect), `union=${unionOverlap}`);
ok('两个重叠矩形：并集 = 1200×600（5mm 扫线精确命中）', near(unionOverlap, 720000), `${unionOverlap}`);
const apartB = scaleOutline(rect, 1000, 0, 1);           // 沿墙错开，不相交
const unionApart = outlineUnionArea([rect, apartB]);
ok('两个不相交矩形：并集 = 面积和（误差 <1%）',
  Math.abs(unionApart - sumArea) / sumArea < 0.01, `union=${unionApart} sum=${sumArea}`);
const stackedOverlap = scaleOutline(rect, 0, 400, 1);    // 深度方向错开、部分重叠（600 里重叠 200）
const unionStacked = outlineUnionArea([rect, stackedOverlap]);
ok('深度方向错开且重叠：并集 = 2×540,000 − 900×200（误差 <1%）',
  near(unionStacked, 900000, 0.01), `${unionStacked}`);
const unionRound = outlineUnionArea([round]);
ok('单个圆角平面轮廓：扫线并集 ≈ 鞋带面积（误差 <1%）',
  Math.abs(unionRound - rArea) / rArea < 0.01, `union=${unionRound} area=${rArea}`);
ok('两个相同圆角轮廓并集 = 自身面积（误差 <1%）',
  Math.abs(outlineUnionArea([round, round]) - rArea) / rArea < 0.01);
ok('并集面积：[] → 0', outlineUnionArea([]) === 0);
ok('并集面积：null → 0', outlineUnionArea(null) === 0);
ok('并集面积：[null, []] → 0', outlineUnionArea([null, []]) === 0);

/* ================= 8. scaleOutline（不改原数组） ================= */
const roundSnap = JSON.stringify(round);
const scaled = scaleOutline(round, 100, 50, 0.5);
ok('scaleOutline 首点 = (100,50)', eqJson(scaled[0], { x: 100, y: 50 }), JSON.stringify(scaled[0]));
ok('scaleOutline 圆角半径同比缩放（200 → 100）', scaled[1].r === 100, `r=${scaled[1].r}`);
ok('scaleOutline 面积按 k² 缩放（0.25×）', near(outlineArea(scaled), rArea * 0.25, 1e-9),
  `scaled=${outlineArea(scaled)} expect=${rArea * 0.25}`);
ok('scaleOutline 包围盒按 k 缩放', eqJson(outlineBounds(scaled), { x: 100, y: 50, w: 500, h: 300 }),
  JSON.stringify(outlineBounds(scaled)));
ok('scaleOutline 不改原数组（深比较原值）', JSON.stringify(round) === roundSnap);
ok('scaleOutline 非法入参 → []', eqJson(scaleOutline(null), []));

/* ================= 9. 点到线段投影（M2.1 平面拖柜体辅助） ================= */
const pj = projectOnSegment(50, 100, 0, 0, 100, 0);
ok('projectOnSegment 投影点 = (50,0)、dist=100', near(pj.x, 50) && near(pj.y, 0) && near(pj.dist, 100),
  JSON.stringify(pj));
const pj2 = projectOnSegment(200, 0, 0, 0, 100, 0);
ok('projectOnSegment 端点夹取：t=1、x=100', near(pj2.t, 1) && near(pj2.x, 100), JSON.stringify(pj2));
const pj3 = projectOnSegment(30, 50, 0, 0, 0, 100);
ok('projectOnSegment 竖直线段：投影 (0,50)、dist=30', near(pj3.x, 0) && near(pj3.y, 50) && near(pj3.dist, 30),
  JSON.stringify(pj3));

/* ================= 10. 非法输入健壮性 ================= */
const two = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
ok('outlinePoints(null) → []', eqJson(outlinePoints(null), []));
ok('outlinePoints([]) → []', eqJson(outlinePoints([]), []));
ok('outlinePoints(2 点) → []', eqJson(outlinePoints(two), []));
ok('outlineArea(null) → 0', outlineArea(null) === 0);
ok('outlineArea([]) → 0', outlineArea([]) === 0);
ok('outlineArea(2 点) → 0', outlineArea(two) === 0);
ok('pointInOutline(null) → false', pointInOutline(null, 0, 0) === false);
ok('pointInOutline(2 点) → false', pointInOutline(two, 10, 10) === false);
ok('outlineToSvgPath(null) → \'\'', outlineToSvgPath(null) === '');
ok('outlineToSvgPath([]) → \'\'', outlineToSvgPath([]) === '');
ok('outlineBounds(null) → 零矩形', eqJson(outlineBounds(null), { x: 0, y: 0, w: 0, h: 0 }));
ok('闭合重复首点被容忍（4 点含重复首点 → 3 点、面积 5,000）',
  outlineArea([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 100 }, { x: 0, y: 0 }]) === 5000);

/* ================= 11. presets.js：corner-arc 已移除、其余未被动 ================= */
ok('PRESETS 不再含「圆弧转角柜」corner-arc',
  !PRESETS.some((p) => p.id === 'corner-arc' || p.name === '圆弧转角柜'),
  PRESETS.map((p) => p.id).join(','));
ok('PRESET_SVGS 不再含 corner-arc 缩略图', !Object.prototype.hasOwnProperty.call(PRESET_SVGS, 'corner-arc'));
ok('PRESETS 里没有任何预置自带 outline（异形改由顶视图拖角生成）',
  PRESETS.every((p) => p.outline === undefined), JSON.stringify(PRESETS.filter((p) => p.outline !== undefined).map((p) => p.id)));
const oldCorner = PRESETS.find((p) => p.id === 'corner');
ok('现有「转角柜」预置仍在且未被改（w=2400 / d=600 / 无 outline）',
  !!oldCorner && oldCorner.name === '转角柜' && oldCorner.w === 2400 && oldCorner.d === 600
  && oldCorner.outline === undefined,
  oldCorner ? `w=${oldCorner.w} d=${oldCorner.d} outline=${String(oldCorner.outline)}` : 'MISSING');
ok('原有 6 个预置 id 顺序不变（wardrobe/kitchen/tvwall/corner/screen/shoe）',
  eqJson(PRESETS.map((p) => p.id), ['wardrobe', 'kitchen', 'tvwall', 'corner', 'screen', 'shoe']),
  PRESETS.map((p) => p.id).join(','));

console.log(log.join('\n'));
const pass = log.filter((x) => x.startsWith('PASS')).length;
const fail = log.filter((x) => x.startsWith('FAIL')).length;
console.log(`\noutline-plan => ${pass} PASS / ${fail} FAIL`);
console.log(`### TALLY PASS=${pass} FAIL=${fail} SCRIPT=qa/unit-outline.mjs`);
process.exit(fail ? 1 : 0);
