/* =============================================================
 * 异形轮廓（outline）几何单测：node qa/unit-outline.mjs
 *
 * M2 第一阶段：geometry.js 的 7 个 outline 纯函数 + cabinet.js 的 4 个轮廓生成器
 * + presets.js 的「圆弧转角柜」预置。口径钉死：
 *   - 轮廓 = 柜身局部 mm、y 向下、首尾自动闭合，顶点可选 r（圆角半径）
 *   - 圆角 = 沿边退 d + 二次贝塞尔采样（近似，报价粗估精度）
 *   - 面积走鞋带公式；并集面积走 5mm 扫描线 + 区间合并
 * 判定用相对误差 1%；非法输入必须安全降级（[] / 0 / false / ''）。
 * ============================================================= */
import {
  outlinePoints, outlineToSvgPath, pointInOutline, outlineBounds,
  outlineArea, outlineUnionArea, scaleOutline,
} from '../src/core/geometry.js';
import {
  makeRectOutline, makeRoundCornerOutline, makeCornerOutline, makeDiagonalOutline,
} from '../src/core/cabinet.js';
import { PRESETS, PRESET_SVGS } from '../src/data/presets.js';

const log = [];
const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);
const eqJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const near = (a, b, rel = 1e-9) => Math.abs(a - b) <= Math.max(1e-9, Math.abs(b) * rel);

/* ================= 1. 矩形轮廓基础 ================= */
const rect = makeRectOutline(900, 2400);
ok('矩形轮廓 4 个顶点', rect.length === 4, `len=${rect.length}`);
ok('矩形顶点顺序：左上→右上→右下→左下（y 向下顺时针）',
  eqJson(rect, [{ x: 0, y: 0 }, { x: 900, y: 0 }, { x: 900, y: 2400 }, { x: 0, y: 2400 }]),
  JSON.stringify(rect));
ok('矩形面积 = 900×2400 = 2,160,000', near(outlineArea(rect), 2160000), `${outlineArea(rect)}`);
ok('矩形包围盒 = {0,0,900,2400}', eqJson(outlineBounds(rect), { x: 0, y: 0, w: 900, h: 2400 }),
  JSON.stringify(outlineBounds(rect)));
ok('矩形展开折线仍 4 点（无圆角不采样）', outlinePoints(rect).length === 4, `len=${outlinePoints(rect).length}`);

/* ================= 2. 点命中（射线法 + 边界） ================= */
ok('矩形内部点 (450,1200) → true', pointInOutline(rect, 450, 1200) === true);
ok('矩形外部点 (-1,1200) → false', pointInOutline(rect, -1, 1200) === false);
ok('边界点外 1mm (901,1200) → false', pointInOutline(rect, 901, 1200) === false);
ok('边界上的点 (900,1200) → true（边界算命中）', pointInOutline(rect, 900, 1200) === true);

/* ================= 3. SVG path ================= */
const path = outlineToSvgPath(rect);
ok('SVG path 以 M 开头', path.startsWith('M '), path.slice(0, 12));
ok('SVG path 以 Z 结尾', path.endsWith(' Z'), path.slice(-12));
ok('SVG 矩形含 3 个 L 段', path.split('L ').length - 1 === 3, `count=${path.split('L ').length - 1}`);
const tPath = outlineToSvgPath(rect, 100, 50, 0.5);
ok('SVG 带变换 (ox=100,oy=50,k=0.5) 首点 = 100,50', tPath.startsWith('M 100 50'), tPath.slice(0, 16));

/* ================= 4. 圆角轮廓：采样 / 面积 / 包围盒 ================= */
const round = makeRoundCornerOutline(1000, 2400, 300); // 右上角圆角
const rPts = outlinePoints(round);
ok('圆角轮廓展开点数 > 4（有弧段采样）', rPts.length > 4, `len=${rPts.length}`);
ok('圆角轮廓默认 16 段采样：3 直角 + 17 弧点 = 20 点', rPts.length === 20, `len=${rPts.length}`);
ok('samples=4 时弧段采样数下降（20 → 8 点）', outlinePoints(round, 4).length === 8,
  `len=${outlinePoints(round, 4).length}`);

const rArea = outlineArea(round);
ok('圆角柜面积 < 矩形 2,400,000（切掉角）', rArea < 2400000, `${rArea}`);
ok('圆角柜面积 > 2,300,000（近似误差不大）', rArea > 2300000, `${rArea}`);
ok('圆角面积 < 同尺寸矩形面积', rArea < outlineArea(makeRectOutline(1000, 2400)), `${rArea}`);
const r400 = outlineArea(makeRoundCornerOutline(1000, 2400, 400));
ok('圆角越大面积越小（r=400 < r=300）', r400 < rArea, `r400=${r400} r300=${rArea}`);
ok('圆角轮廓包围盒仍是整矩形（圆角不越界）',
  eqJson(outlineBounds(round), { x: 0, y: 0, w: 1000, h: 2400 }), JSON.stringify(outlineBounds(round)));

/* 被切掉的直角角落：矩形为 true，圆角柜为 false（轮廓更严） */
ok('圆角柜「被切掉的右上角」(995,5) → false', pointInOutline(round, 995, 5) === false);
ok('同一点在纯矩形内 → true（证明圆角更严）', pointInOutline(makeRectOutline(1000, 2400), 995, 5) === true);
ok('圆角弧外侧 (960,40) → false', pointInOutline(round, 960, 40) === false);
ok('圆角弧内侧 (960,200) → true', pointInOutline(round, 960, 200) === true);
ok('圆角柜内部 (500,1200) → true', pointInOutline(round, 500, 1200) === true);

/* 极端半径：d 被 0.45×短边夹住（400×400，r=1000 → d=180），不能把轮廓吃穿 */
const clamped = outlineArea(makeRoundCornerOutline(400, 400, 1000));
ok('极端 r 被 0.45×边长夹住，面积仍合理（约 160,000−5,400）',
  clamped > 153000 && clamped < 157000, `${clamped}`);

/* 圆角 SVG：Q 命令 */
const rPath = outlineToSvgPath(round);
ok('圆角 SVG 含 1 个 Q 命令且闭合', rPath.split('Q ').length - 1 === 1 && rPath.endsWith(' Z'),
  rPath.slice(0, 40));

/* ================= 5. 并集面积（扫线法） ================= */
const unionSame = outlineUnionArea([rect, rect]);
ok('两个完全相同矩形：并集 = 单个面积', near(unionSame, 2160000), `${unionSame}`);
const overlapB = scaleOutline(rect, 450, 0, 1); // 与 rect 重叠一半
const unionOverlap = outlineUnionArea([rect, overlapB]);
const sumArea = outlineArea(rect) + outlineArea(overlapB);
ok('两个重叠矩形：并集 < 面积和', unionOverlap < sumArea, `union=${unionOverlap} sum=${sumArea}`);
ok('两个重叠矩形：并集 > 单个矩形', unionOverlap > outlineArea(rect), `union=${unionOverlap}`);
ok('两个重叠矩形：并集 = 1350×2400（5mm 扫线精确命中）', near(unionOverlap, 3240000), `${unionOverlap}`);

const apartB = scaleOutline(rect, 1000, 0, 1); // 右侧 1000 起，不相交
const unionApart = outlineUnionArea([rect, apartB]);
ok('两个不相交矩形：并集 = 面积和（误差 <1%）',
  Math.abs(unionApart - sumArea) / sumArea < 0.01, `union=${unionApart} sum=${sumArea}`);

/* 上下错开：部分重叠（扫描线跨边界的配对/合并） */
const stackedOverlap = scaleOutline(rect, 0, 1300, 1); // y 1300..3700 → 与 rect 重叠 1100
const unionStackedOverlap = outlineUnionArea([rect, stackedOverlap]);
ok('上下错开且重叠：并集 = 2×900×2400 − 900×1100（误差 <1%）',
  near(unionStackedOverlap, 3330000, 0.01), `${unionStackedOverlap}`);

/* 上下错开且不相交（扫描线在空隙处归零） */
const stackedApart = scaleOutline(rect, 0, 2500, 1); // y 2500..4900
const unionStackedApart = outlineUnionArea([rect, stackedApart]);
ok('上下错开且不相交：并集 = 面积和（误差 <1%）',
  Math.abs(unionStackedApart - sumArea) / sumArea < 0.01, `union=${unionStackedApart} sum=${sumArea}`);

/* 圆角轮廓单独求并集 ≈ 自身面积（扫线 vs 鞋带一致性） */
const unionRound = outlineUnionArea([round]);
ok('单个圆角轮廓：扫线并集 ≈ 鞋带面积（误差 <1%）',
  Math.abs(unionRound - rArea) / rArea < 0.01, `union=${unionRound} area=${rArea}`);

ok('并集面积：[] → 0', outlineUnionArea([]) === 0);
ok('并集面积：null → 0', outlineUnionArea(null) === 0);
ok('并集面积：[null, []] → 0', outlineUnionArea([null, []]) === 0);

/* ================= 6. scaleOutline（不改原数组） ================= */
const roundSnap = JSON.stringify(round);
const scaled = scaleOutline(round, 100, 50, 0.5);
ok('scaleOutline 首点 = (100,50)', eqJson(scaled[0], { x: 100, y: 50 }), JSON.stringify(scaled[0]));
ok('scaleOutline 圆角半径同比缩放（300 → 150）', scaled[1].r === 150, `r=${scaled[1].r}`);
ok('scaleOutline 面积按 k² 缩放（0.25×）', near(outlineArea(scaled), rArea * 0.25, 1e-9),
  `scaled=${outlineArea(scaled)} expect=${rArea * 0.25}`);
ok('scaleOutline 包围盒按 k 缩放', eqJson(outlineBounds(scaled), { x: 100, y: 50, w: 500, h: 1200 }),
  JSON.stringify(outlineBounds(scaled)));
ok('scaleOutline 不改原数组（深比较原值）', JSON.stringify(round) === roundSnap);
ok('scaleOutline 非法入参 → []', eqJson(scaleOutline(null), []));

/* ================= 7. cabinet.js 生成器 ================= */
ok('makeDiagonalOutline = 矩形', eqJson(makeDiagonalOutline(900, 2400), rect));
ok('makeCornerOutline(r=0) = 矩形', eqJson(makeCornerOutline(1000, 2400, 0), makeRectOutline(1000, 2400)));
ok('makeCornerOutline(1000,2400,300) = makeRoundCornerOutline(...,\'tr\')',
  eqJson(makeCornerOutline(1000, 2400, 300), makeRoundCornerOutline(1000, 2400, 300, 'tr')));
ok('makeRoundCornerOutline(corner=\'bl\') 给第 4 个顶点赋 r',
  makeRoundCornerOutline(1000, 2400, 200, 'bl')[3].r === 200
  && !makeRoundCornerOutline(1000, 2400, 200, 'bl')[1].r);
ok('makeRoundCornerOutline 非法 corner 名 → 纯矩形',
  eqJson(makeRoundCornerOutline(1000, 2400, 200, 'xx'), makeRectOutline(1000, 2400)));

/* ================= 8. 非法输入健壮性 ================= */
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

/* ================= 9. presets.js「圆弧转角柜」预置 ================= */
const arc = PRESETS.find((p) => p.id === 'corner-arc');
ok('预置「圆弧转角柜」存在', !!arc && arc.name === '圆弧转角柜', arc ? arc.name : 'MISSING');
ok('预置尺寸 w=1000 / h=2400 / d=600', !!arc && arc.w === 1000 && arc.h === 2400 && arc.d === 600,
  arc ? `${arc.w}/${arc.h}/${arc.d}` : 'MISSING');
ok('预置 top/bottom 留空为 0（柜身 = 总高，outline 口径自洽）',
  !!arc && arc.top === 0 && arc.bottom === 0, arc ? `top=${arc.top} bottom=${arc.bottom}` : 'MISSING');
ok('预置 outline 为 4 顶点、右上角 r=300',
  !!arc && Array.isArray(arc.outline) && arc.outline.length === 4 && arc.outline[1].r === 300,
  arc ? JSON.stringify(arc.outline) : 'MISSING');
ok('预置 outline 来自 makeRoundCornerOutline(1000,2400,300)',
  !!arc && eqJson(arc.outline, makeRoundCornerOutline(1000, 2400, 300)));
ok('预置 cells 为 2~4 个矩形分格', !!arc && arc.cells.length >= 2 && arc.cells.length <= 4,
  arc ? `len=${arc.cells.length}` : 'MISSING');
const cellArea = arc ? arc.cells.reduce((s, c) => s + c.w * c.h, 0) : 0;
ok('预置 cells 铺满柜身（面积和 = 1000×2400）', near(cellArea, 2400000), `${cellArea}`);
ok('预置 cells 含门板与开放格',
  !!arc && arc.cells.some((c) => c.type === 'door') && arc.cells.some((c) => c.type === 'open'));
const maxBottom = arc ? Math.max(...arc.cells.map((c) => c.y + c.h)) : Infinity;
ok('预置 cells 竖向合计 ≤ 柜身高（2400）', maxBottom <= (arc ? arc.h : 0) + 1e-9, `max=${maxBottom}`);
ok('预置缩略图 PRESET_SVGS 已补（避免卡片空白）', typeof PRESET_SVGS['corner-arc'] === 'string');

/* 现有 corner 预置不许被动（既有回归依赖） */
const oldCorner = PRESETS.find((p) => p.id === 'corner');
ok('现有「转角柜」预置仍在、未被改（无 outline 字段）',
  !!oldCorner && oldCorner.name === '转角柜' && oldCorner.outline === undefined,
  oldCorner ? `name=${oldCorner.name} outline=${String(oldCorner.outline)}` : 'MISSING');

console.log(log.join('\n'));
const pass = log.filter((x) => x.startsWith('PASS')).length;
const fail = log.filter((x) => x.startsWith('FAIL')).length;
console.log(`\noutline => ${pass} PASS / ${fail} FAIL`);
console.log(`### TALLY PASS=${pass} FAIL=${fail} SCRIPT=qa/unit-outline.mjs`);
process.exit(fail ? 1 : 0);
