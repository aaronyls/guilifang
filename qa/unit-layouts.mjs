/* =============================================================
 * M13 单测：柜内布局模板 / 场景模板 / 镜像（纯函数）
 *   node qa/unit-layouts.mjs
 *
 * 锁的是「不变量」而不是具体数字：
 *   - 布局铺满柜身（面积守恒）、互不重叠、不越界、每格 ≥ MIN_CELL（100mm）
 *   - 宽柜衣柜走三列分区（窄柜回落单列），单开门铰链左右呼应
 *   - 镜像再镜像回到原样（x 与铰链都自反）
 *   - 场景：整墙排满、跨与跨不重叠、上下柜/中间留空不重叠、小墙直接返回 null
 * ============================================================= */
import {
  LAYOUTS, SCENES, buildLayoutCells, buildSceneBays, buildScenePlan, mirrorCellsX,
} from '../src/core/layouts.js';
import { MIN_CELL } from '../src/core/cabinet.js';

const log = [];
const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);
const near = (a, b, tol = 0.01) => Math.abs(a - b) <= tol;

const rectOverlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** 校验一组单元格：铺满 ow×oh、不重叠、不越界、最小格 */
function checkCells(cells, ow, oh, tag) {
  if (!Array.isArray(cells) || !cells.length) return { ok: false, why: `${tag}: 空` };
  let area = 0;
  for (const c of cells) {
    if (c.w < MIN_CELL - 0.01 || c.h < MIN_CELL - 0.01) return { ok: false, why: `${tag}: 格子过小 ${c.w}×${c.h}` };
    if (c.x < -0.01 || c.y < -0.01 || c.x + c.w > ow + 0.01 || c.y + c.h > oh + 0.01) return { ok: false, why: `${tag}: 越界 ${JSON.stringify([c.x, c.y, c.w, c.h])}` };
    if (!['door', 'drawer', 'open'].includes(c.type)) return { ok: false, why: `${tag}: 非法类型 ${c.type}` };
    area += c.w * c.h;
  }
  for (let i = 0; i < cells.length; i++) {
    for (let j = i + 1; j < cells.length; j++) {
      if (rectOverlap(cells[i], cells[j])) return { ok: false, why: `${tag}: 重叠 ${i}/${j}` };
    }
  }
  if (!near(area, ow * oh, 1)) return { ok: false, why: `${tag}: 面积 ${area} ≠ ${ow * oh}` };
  return { ok: true, why: '' };
}

/* ================= 1. 布局模板：全尺寸铺满 ================= */
const sizes = [[400, 800], [600, 2300], [1200, 2000], [1800, 2400], [2100, 2600]];
let bad = [];
LAYOUTS.forEach((L) => {
  sizes.forEach(([ow, oh]) => {
    const cells = buildLayoutCells(ow, oh, L.id);
    const r = checkCells(cells, ow, oh, `${L.id}@${ow}x${oh}`);
    if (!r.ok) bad.push(r.why);
  });
});
ok(`全部 ${LAYOUTS.length} 个布局 × ${sizes.length} 种柜身尺寸：铺满 / 不重叠 / 不越界 / ≥ ${MIN_CELL}mm`, bad.length === 0, bad.slice(0, 3).join(' ; '));

/* 放不下时返回 null（调用方据此提示、不改数据） */
ok('未知布局 id → null', buildLayoutCells(600, 2000, 'nope') === null);
ok('柜身过窄（80mm）→ null', buildLayoutCells(80, 2000, 'wardrobe') === null);
ok('柜身过矮（400×500 放不下衣柜 4 行）→ null', buildLayoutCells(400, 500, 'wardrobe') === null);

/* ================= 2. 衣柜布局：窄柜单列 / 宽柜三列 ================= */
const narrow = buildLayoutCells(1200, 2400, 'wardrobe');
ok('窄柜（1200）衣柜回落单列 4 行', narrow.length === 4, `n=${narrow.length}`);
ok('衣柜行序：顶柜 / 挂衣 / 双抽屉',
  narrow.map((c) => c.type).join(',') === 'door,door,drawer,drawer', narrow.map((c) => c.type).join(','));
ok('衣柜行高按占比：顶柜 384 / 挂衣 1200 / 抽屉 408 + 408',
  narrow[0].h === 384 && narrow[1].h === 1200 && narrow[2].h === 408 && narrow[3].h === 408,
  narrow.map((c) => c.h).join(','));
ok('衣柜行首尾相接（y 连续）', narrow.every((c, i) => (i === 0 ? c.y === 0 : c.y === narrow[i - 1].y + narrow[i - 1].h)));
const narrowR = buildLayoutCells(1200, 2400, 'wardrobe', { hinge: 'right' });
ok('单列门板铰链听 opts.hinge=right', narrowR[0].hinge === 'right' && narrowR[1].hinge === 'right');

const wide = buildLayoutCells(1800, 2400, 'wardrobe');
const xs = [...new Set(wide.map((c) => c.x))].sort((a, b) => a - b);
ok('宽柜（1800）衣柜走三列分区', xs.length === 3 && xs[0] === 0, `xs=${xs.join(',')}`);
ok('宽柜三列等宽 600 / 600 / 600（门宽一致 → 把手档位与离缝一致）', xs.map((x) => wide.find((c) => c.x === x).w).join(',') === '600,600,600');
ok('宽柜每列同样 4 行 = 门/门/抽屉/抽屉（同排门等高，把手同水平线）',
  xs.every((x) => wide.filter((c) => c.x === x).map((c) => c.type).join('/') === 'door/door/drawer/drawer'),
  xs.map((x) => wide.filter((c) => c.x === x).map((c) => c.type).join('/')).join(' | '));
ok('宽柜左·中列门左开 / 右列门右开（中·右两列成对贴中缝）',
  wide.find((c) => c.x === 0 && c.type === 'door').hinge === 'left'
  && wide.find((c) => c.x === 600 && c.type === 'door').hinge === 'left'
  && wide.find((c) => c.x === 1200 && c.type === 'door').hinge === 'right');
ok('宽柜布局面积守恒', checkCells(wide, 1800, 2400, 'wide').ok, checkCells(wide, 1800, 2400, 'wide').why);

/* ================= 3. 镜像：自反 + 铰链互换 ================= */
const mir = mirrorCellsX(wide, 1800);
ok('镜像后仍铺满（面积守恒、不越界）', checkCells(mir, 1800, 2400, 'mirror').ok, checkCells(mir, 1800, 2400, 'mirror').why);
ok('镜像：左边那列搬到了右边（x 翻转）', mir.find((c) => c.x === 1200 && c.w === 600 && c.h === 1200));
ok('镜像：单开门铰链互换（左→右 / 右→左）',
  mir.find((c) => c.x === 1200 && c.type === 'door').hinge === 'right'
  && mir.find((c) => c.x === 0 && c.type === 'door').hinge === 'left');
const back = mirrorCellsX(mir, 1800);
ok('镜像再镜像回到原样（x 与铰链都自反）',
  JSON.stringify(back.map((c) => [c.x, c.y, c.w, c.h, c.type, c.hinge || '']))
  === JSON.stringify(wide.map((c) => [c.x, c.y, c.w, c.h, c.type, c.hinge || ''])));

/* ================= 4. 场景模板 ================= */
const sceneSizes = [[3600, 2700], [2400, 2700], [6000, 2700]];
let sbad = [];
SCENES.forEach((sc) => {
  sceneSizes.forEach(([W, H]) => {
    const bays = buildSceneBays(sc.id, W, H);
    if (!bays || !bays.length) { sbad.push(`${sc.id}@${W}x${H}: 无 bay`); return; }
    const minX = Math.min(...bays.map((b) => b.x));
    const maxX = Math.max(...bays.map((b) => b.x + b.w));
    if (minX !== 0 || maxX !== W) sbad.push(`${sc.id}@${W}: 未排满 ${minX}..${maxX}`);
    for (let i = 0; i < bays.length; i++) {
      const b = bays[i];
      if (b.x < 0 || b.x + b.w > W || b.y < 0 || b.y + b.h > H) sbad.push(`${sc.id}: 越出墙面 ${JSON.stringify(b)}`);
      for (let j = i + 1; j < bays.length; j++) {
        if (rectOverlap(bays[i], bays[j])) sbad.push(`${sc.id}: bay 重叠 ${i}/${j}`);
      }
      const oh = b.h - (b.top || 0) - (b.bottom || 0);
      const cells = buildLayoutCells(b.w, oh, b.layout, { hinge: b.hinge });
      const r = checkCells(cells, b.w, oh, `${sc.id}/${b.layout}@${b.w}x${oh}`);
      if (!r.ok) sbad.push(r.why);
    }
  });
});
ok(`全部 ${SCENES.length} 个场景 × ${sceneSizes.length} 种墙面：排满整墙 / 互不重叠 / 每跨布局可生成`, sbad.length === 0, sbad.slice(0, 3).join(' ; '));

/* 整面衣柜墙：6 跨 600，布局与铰链交替 */
const ww = buildSceneBays('wardrobe-wall', 3600, 2700);
ok('整面衣柜墙 3600：6 跨 × 600，通高直达天花',
  ww.length === 6 && ww.every((b) => b.w === 600 && b.h === 2700 && b.y === 0 && b.d === 600), `n=${ww.length}`);
ok('整面衣柜墙：布局按 衣柜/挂衣/衣柜/叠放 循环',
  ww.map((b) => b.layout).join(',') === 'wardrobe,hanging,wardrobe,shelves,wardrobe,hanging',
  ww.map((b) => b.layout).join(','));
ok('整面衣柜墙：单开门铰链左右交替（成对朝中）',
  ww[0].hinge === 'left' && ww[1].hinge === 'right' && ww[2].hinge === 'left');

/* 整面橱柜：地柜 + 吊柜，中间留操作台 */
const kw = buildSceneBays('kitchen-wall', 3600, 2700);
const kBase = kw.filter((b) => b.name === '地柜');
const kTop = kw.filter((b) => b.name === '吊柜');
ok('整面橱柜：6 地柜 + 6 吊柜', kBase.length === 6 && kTop.length === 6, `${kBase.length}/${kTop.length}`);
ok('整面橱柜：地柜贴地（y=1880 h=820 bottom=100）', kBase.every((b) => b.y === 1880 && b.h === 820 && b.bottom === 100));
/* M19：吊柜不再贴顶，改为「台面上方 700 操作净空」——吊柜顶 y = H − 2240 */
ok('整面橱柜（M19）：吊柜挂在台面上方（y=460 h=700 bottom=0）',
  kTop.every((b) => b.y === 460 && b.h === 700 && b.bottom === 0));
ok('整面橱柜（M19）：吊柜底到台面完成面 700 净空，与地柜不重叠',
  kTop.every((b) => b.y + b.h === 1160) && kBase.every((b) => b.y === 1880)
  && 1860 - 1160 === 700);
ok('整面橱柜（M19）：地柜用场景专用布局（双抽 + 单开门圆点拉手）',
  kBase.every((b) => b.layout === 'kitchen-fx')
  && buildLayoutCells(600, 720, 'kitchen-fx').length === 3
  && buildLayoutCells(600, 720, 'kitchen-fx')[2].leaves === 1
  && buildLayoutCells(600, 720, 'kitchen-fx')[2].handle === 'dot');
ok('整面橱柜（M19）：场景方案带台面 + 5 类功能位（含冰箱 / 烟机 / 洗碗机）',
  (() => {
    const p = buildScenePlan('kitchen-wall', 3600, 2700);
    return p && p.counter && p.counter.on === true && p.fixtures.length >= 5
      && ['sink', 'hob', 'hood-wall', 'dishwasher', 'fridge-free'].every((k) => p.fixtures.some((f) => f.kind === k));
  })());
ok('阳台洗衣柜（M19）：场景方案带台面 + 洗手盆 / 洗衣机位',
  (() => {
    const p = buildScenePlan('balcony-laundry', 3600, 2700);
    return p && p.counter && p.counter.on === true
      && p.fixtures.some((f) => f.kind === 'basin') && p.fixtures.some((f) => f.kind === 'washer');
  })());

/* 满墙电视柜：上吊柜 + 下地柜，中间电视位 */
const tw = buildSceneBays('tv-wall', 3600, 2700);
ok('满墙电视柜：地柜贴地 / 吊柜贴顶 / 中间 1830 电视位',
  tw.length === 12
  && tw.filter((b) => b.name === '地柜').every((b) => b.y === 2280 && b.h === 420 && b.bottom === 100)
  && tw.filter((b) => b.name === '吊柜').every((b) => b.y === 0 && b.h === 450 && b.bottom === 0));

/* 小墙 / 小高：直接返回 null，由调用方提示 */
ok('小墙 500×1000 放不进衣柜墙 → null', buildSceneBays('wardrobe-wall', 500, 1000) === null);
ok('矮墙 3600×1600 放不进橱柜（无操作台高度）→ null', buildSceneBays('kitchen-wall', 3600, 1600) === null);
ok('矮墙 3600×1500 放不进电视柜（无电视位）→ null', buildSceneBays('tv-wall', 3600, 1500) === null);
ok('超宽墙 6000：封顶 8 跨（每跨 750）', buildSceneBays('wardrobe-wall', 6000, 2700).length === 8);
ok('未知场景 id → null', buildSceneBays('nope', 3600, 2700) === null);

const fails = log.filter((l) => l.startsWith('FAIL'));
log.forEach((l) => console.log(l));
console.log(`### ${fails.length ? 'FAIL' : 'OK'} total=${log.length} fail=${fails.length}`);
process.exit(fails.length ? 1 : 0);
