/* =============================================================
 * R21 · 柜立方 M2 专项回归（几何轮廓 / 平面图 / 多墙交互）
 *
 * 覆盖 10 组契约（M2 改完后必须全绿；旧代码上大量红属预期）：
 *  G1  几何库（/src/core/geometry.js 动态 import 后纯计算）
 *      outlinePoints / outlineToSvgPath / pointInOutline / outlineBounds
 *      / outlineArea / outlineUnionArea / scaleOutline
 *  G2  柜体轮廓生成器（/src/core/cabinet.js）
 *      makeRectOutline / makeDiagonalOutline / makeCornerOutline / makeRoundCornerOutline
 *  G3  预置「圆弧转角柜」：PRESETS + createCabinetFromPreset 后 outline/分格
 *  G4  平面图渲染：renderFloorplanSVG 的 <svg>/viewBox(mm)/data-wall/data-cab/选中色
 *  G5  store 多墙链式：addWall（末端接续 +90°）/ activeWallIdx / canvasMode / getter
 *  G6  平面图拖端点：moveWallEndpoint('end' 取整保向 / 'start' 前墙联动 / noCommit 不进 undo)
 *  G7  视图切换：setCanvasMode floorplan ↔ elevation 时 Canvas2D DOM 的 data-wall
 *  G8  UI 交互：TopBar 加墙 + 视图按钮、点墙选中、双击回立面、LeftPanel 墙列表
 *  G9  轮廓柜渲染/拾取：setCabinetOutline 后 <path>+clip-path，切角区域不再命中
 *  G10 兼容：单墙 wall===room、模式切换不破坏立面状态、全程零 pageerror
 *
 * 运行（脚本内默认端口 5186，可用 QA_BASE 覆盖）：
 *   node node_modules/vite/bin/vite.js --port 5186 --host 127.0.0.1
 *   node qa/_runner.mjs qa/regression21-m2.mjs --channel chromium
 *
 * 说明：每个 page.evaluate 独立 try/catch（run() 把异常折成 {ok:false,err}），
 *       单项未实现/未落地只让对应断言变红，不会中断整套脚本。
 * ============================================================= */
async (page) => {
  const BASE = process.env.QA_BASE || 'http://127.0.0.1:5186';
  const log = [];
  const ok = (n, c, e) => log.push((c ? 'PASS' : 'FAIL') + ' | ' + n + (e ? ' | ' + e : ''));
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror:' + String((e && e.message) || e).slice(0, 200)));

  /* 页面内执行 helper：异常折成 { ok:false, err }，不让单组中断整套脚本 */
  const run = async (fn, arg) => {
    try {
      return await page.evaluate(fn, arg);
    } catch (e) {
      return { ok: false, err: String((e && e.message) || e).split('\n')[0] };
    }
  };
  const gOk = (g) => !!(g && g.ok === true);
  const gErr = (g) => (g && g.err ? '异常/未实现: ' + String(g.err).slice(0, 180) : '');
  const show = (v) => {
    try { return JSON.stringify(v).slice(0, 280); } catch (e) { return String(v); }
  };
  const near = (a, b, tol) => Math.abs(Number(a) - Number(b)) <= tol;
  const clickSel = async (sel) => {
    try {
      const el = await page.$(sel);
      if (!el) return { ok: false, err: '未找到元素 ' + sel };
      await el.click({ timeout: 4000 });
      return { ok: true };
    } catch (e) {
      return { ok: false, err: String((e && e.message) || e).split('\n')[0] };
    }
  };
  const waitDom = async (fn, arg) => {
    try {
      await page.waitForFunction(fn, arg, { timeout: 5000 });
      return true;
    } catch (e) {
      return false;
    }
  };

  /* ================= G0 引导：页面 + 调试钩子 ================= */
  try {
    await page.setViewportSize({ width: 1500, height: 940 });
    await page.goto(BASE + '/?fresh=1', { waitUntil: 'load' });
    await page.waitForTimeout(1800);
    await page.waitForFunction(() => !!window.__design, null, { timeout: 15000 });
  } catch (e) {
    ok('G0.1 页面加载与 window.__design 调试钩子', false,
      '无法加载 ' + BASE + ' 或 __design 未挂载：' + String((e && e.message) || e).slice(0, 160));
    ok('G0.2 初始视图为立面模式（canvasMode=elevation）且默认单墙', false, gErr());
    ok('G10.4 全程零 pageerror', false, errs.slice(0, 3).join(' / '));
    return log;
  }
  ok('G0.1 页面加载与 window.__design 调试钩子', true);

  const g0 = await run(() => ({
    ok: true,
    mode: window.__design.canvasMode,
    walls: (window.__design.room && window.__design.room.walls ? window.__design.room.walls.length : -1),
  }));
  ok('G0.2 初始视图为立面模式（canvasMode=elevation）且默认单墙',
    gOk(g0) && g0.mode === 'elevation' && g0.walls === 1, gErr(g0) || show(g0));

  /* ================= G1 几何库 ================= */
  const g1 = await run(async () => {
    const geo = await import('/src/core/geometry.js');
    const cab = await import('/src/core/cabinet.js');
    const rect = cab.makeRectOutline(900, 2400);          // 900×2400 矩形
    const rect1000 = cab.makeRectOutline(1000, 2400);     // 同尺寸（对照圆角切割）
    const round = cab.makeRoundCornerOutline(1000, 2400, 300, 'tr');
    const shifted = (dx) => [
      { x: dx, y: 0 }, { x: dx + 900, y: 0 }, { x: dx + 900, y: 2400 }, { x: dx, y: 2400 },
    ];
    const areaRect = geo.outlineArea(rect);
    const bounds = geo.outlineBounds(rect);
    const areaRound = geo.outlineArea(round);
    const path = geo.outlineToSvgPath(rect);
    const pathT = geo.outlineToSvgPath(rect, 100, 50, 0.5);
    const m = /M\s*(-?[\d.]+)[\s,]+(-?[\d.]+)/.exec(pathT);
    const scaled = geo.scaleOutline(rect, 100, 50, 0.5);
    return {
      ok: true,
      areaRect,
      bounds: { x: bounds.x, y: bounds.y, w: bounds.w, h: bounds.h },
      areaRound,
      areaRect1000: geo.outlineArea(rect1000),
      inside: geo.pointInOutline(rect, 450, 1200),
      outside: geo.pointInOutline(rect, 950, 1200),
      outsideEdge1: geo.pointInOutline(rect, 901, 1200),
      cornerInRect: geo.pointInOutline(rect1000, 995, 5),
      cornerInRound: geo.pointInOutline(round, 995, 5),
      path,
      pathT,
      firstPt: m ? { x: Number(m[1]), y: Number(m[2]) } : null,
      ptsRound: geo.outlinePoints(round).length,
      unionSame: geo.outlineUnionArea([rect, rect]),
      unionOverlap: geo.outlineUnionArea([rect, shifted(450)]),
      unionDisjoint: geo.outlineUnionArea([rect, shifted(2000)]),
      rectStr: JSON.stringify(rect),
      scaled0: scaled && scaled[0] ? { x: scaled[0].x, y: scaled[0].y } : null,
    };
  });
  ok('G1.1 矩形 outline 面积 = w×h（900×2400=2,160,000）',
    gOk(g1) && g1.areaRect === 2160000, gErr(g1) || show({ area: g1 && g1.areaRect }));
  ok('G1.2 outlineBounds(矩形) = {x:0,y:0,w:900,h:2400}',
    gOk(g1) && g1.bounds && near(g1.bounds.x, 0, 0.5) && near(g1.bounds.y, 0, 0.5)
      && near(g1.bounds.w, 900, 0.5) && near(g1.bounds.h, 2400, 0.5),
    gErr(g1) || show(g1 && g1.bounds));
  ok('G1.3 pointInOutline(矩形内部 450,1200) = true',
    gOk(g1) && g1.inside === true, gErr(g1) || show({ inside: g1 && g1.inside }));
  ok('G1.4 pointInOutline：矩形外 950 与边界外 1mm(901) 均为 false',
    gOk(g1) && g1.outside === false && g1.outsideEdge1 === false,
    gErr(g1) || show({ outside: g1 && g1.outside, edge1: g1 && g1.outsideEdge1 }));
  ok('G1.5 圆角柜面积 < 同尺寸矩形（1000×2400）',
    gOk(g1) && g1.areaRound > 0 && g1.areaRound < g1.areaRect1000,
    gErr(g1) || show({ round: g1 && g1.areaRound, rect: g1 && g1.areaRect1000 }));
  ok('G1.6 圆角柜面积落在合理区间（2,300,000 ~ 2,400,000）',
    gOk(g1) && g1.areaRound > 2300000 && g1.areaRound < 2400000,
    gErr(g1) || show({ areaRound: g1 && g1.areaRound }));
  ok('G1.7 被切掉的圆角角落 pointInOutline=false',
    gOk(g1) && g1.cornerInRound === false, gErr(g1) || show({ cornerInRound: g1 && g1.cornerInRound }));
  ok('G1.8 同一角落坐标在直角矩形内 pointInOutline=true（对照）',
    gOk(g1) && g1.cornerInRect === true, gErr(g1) || show({ cornerInRect: g1 && g1.cornerInRect }));
  ok('G1.9 outlineToSvgPath(矩形) 以 M 开头、含 L、以 Z 结尾',
    gOk(g1) && typeof g1.path === 'string' && /^M /.test(g1.path)
      && g1.path.indexOf('L ') >= 0 && /\sZ$/.test(g1.path),
    gErr(g1) || show({ path: g1 && String(g1.path).slice(0, 80) }));
  ok('G1.10 outlineToSvgPath(ox=100,oy=50,k=0.5) 变换后首点 = (100,50)',
    gOk(g1) && !!g1.firstPt && near(g1.firstPt.x, 100, 0.01) && near(g1.firstPt.y, 50, 0.01),
    gErr(g1) || show({ firstPt: g1 && g1.firstPt, pathT: g1 && String(g1.pathT).slice(0, 60) }));
  ok('G1.11 圆角轮廓 outlinePoints 采样点数 > 4（有弧段采样）',
    gOk(g1) && g1.ptsRound > 4, gErr(g1) || show({ ptsRound: g1 && g1.ptsRound }));
  ok('G1.12 outlineUnionArea(相同矩形×2) = 单个面积',
    gOk(g1) && near(g1.unionSame, g1.areaRect, 1), gErr(g1) || show({ union: g1 && g1.unionSame }));
  ok('G1.13 outlineUnionArea(重叠) < 面积和 且 > 单矩形面积',
    gOk(g1) && g1.unionOverlap < g1.areaRect * 2 && g1.unionOverlap > g1.areaRect,
    gErr(g1) || show({ union: g1 && g1.unionOverlap }));
  ok('G1.14 outlineUnionArea(不相交) ≈ 面积和（±1%）',
    gOk(g1) && near(g1.unionDisjoint, g1.areaRect * 2, g1.areaRect * 2 * 0.01),
    gErr(g1) || show({ union: g1 && g1.unionDisjoint, sum: g1 && g1.areaRect * 2 }));
  ok('G1.15 scaleOutline 返回变换后的新点列（首点=(100,50)）',
    gOk(g1) && !!g1.scaled0 && near(g1.scaled0.x, 100, 0.01) && near(g1.scaled0.y, 50, 0.01),
    gErr(g1) || show({ scaled0: g1 && g1.scaled0 }));
  ok('G1.16 scaleOutline 不修改原数组',
    gOk(g1) && g1.rectStr === JSON.stringify([{ x: 0, y: 0 }, { x: 900, y: 0 }, { x: 900, y: 2400 }, { x: 0, y: 2400 }]),
    gErr(g1) || show({ rectStr: g1 && String(g1.rectStr).slice(0, 120) }));

  /* ================= G2 轮廓生成器 ================= */
  const g2 = await run(async () => {
    const cab = await import('/src/core/cabinet.js');
    const geo = await import('/src/core/geometry.js');
    const rect = cab.makeRectOutline(900, 2400);
    const diag = cab.makeDiagonalOutline(900, 2400);
    const c0 = cab.makeCornerOutline(900, 2400, 0);
    const c300 = cab.makeCornerOutline(900, 2400, 300);
    const tl = cab.makeRoundCornerOutline(900, 2400, 300, 'tl');
    const tr = cab.makeRoundCornerOutline(900, 2400, 300, 'tr');
    const expect = [{ x: 0, y: 0 }, { x: 900, y: 0 }, { x: 900, y: 2400 }, { x: 0, y: 2400 }];
    const areaRect = geo.outlineArea(rect);
    return {
      ok: true,
      rectLen: rect.length,
      rectEqOrder: JSON.stringify(rect) === JSON.stringify(expect),
      diagEq: JSON.stringify(diag) === JSON.stringify(rect),
      c0Eq: JSON.stringify(c0) === JSON.stringify(rect),
      areaRect,
      areaC300: geo.outlineArea(c300),
      ptsC300: geo.outlinePoints(c300).length,
      tlDiff: JSON.stringify(tl) !== JSON.stringify(tr),
      areaTl: geo.outlineArea(tl),
      hasR: Array.isArray(c300) && c300.some((p) => Number.isFinite(p && p.r) && p.r > 0),
    };
  });
  ok('G2.1 makeRectOutline(900,2400) 返回 4 个点',
    gOk(g2) && g2.rectLen === 4, gErr(g2) || show({ len: g2 && g2.rectLen }));
  ok('G2.2 矩形顶点顺序：左上→右上→右下→左下',
    gOk(g2) && g2.rectEqOrder, gErr(g2) || (gOk(g2) ? '' : '顶点顺序或坐标不符'));
  ok('G2.3 makeDiagonalOutline 与矩形轮廓一致（斜接靠 rotation）',
    gOk(g2) && g2.diagEq, gErr(g2) || (gOk(g2) ? '' : '与 makeRectOutline 不一致'));
  ok('G2.4 makeCornerOutline(r=0) 与矩形轮廓一致',
    gOk(g2) && g2.c0Eq, gErr(g2) || (gOk(g2) ? '' : '与 makeRectOutline 不一致'));
  ok('G2.5 makeCornerOutline(r=300) 面积小于矩形（圆角吃角）',
    gOk(g2) && g2.areaC300 > 0 && g2.areaC300 < g2.areaRect,
    gErr(g2) || show({ area: g2 && g2.areaC300, rect: g2 && g2.areaRect }));
  ok('G2.6 makeCornerOutline(r>0) 带圆角顶点且展开点数 > 4',
    gOk(g2) && g2.hasR === true && g2.ptsC300 > 4,
    gErr(g2) || show({ hasR: g2 && g2.hasR, pts: g2 && g2.ptsC300 }));
  ok('G2.7 makeRoundCornerOutline corner=tl 与 tr 不同，且 tl 也少面积',
    gOk(g2) && g2.tlDiff === true && g2.areaTl > 0 && g2.areaTl < g2.areaRect,
    gErr(g2) || show({ diff: g2 && g2.tlDiff, areaTl: g2 && g2.areaTl }));

  /* ================= G3 预置「圆弧转角柜」 ================= */
  const g3 = await run(async () => {
    const { PRESETS } = await import('/src/data/presets.js');
    const geo = await import('/src/core/geometry.js');
    const s = window.__design;
    s.addCanvas();                                   // 干净单墙空间（4200×2800）
    const idx = PRESETS.findIndex((p) => p && p.name === '圆弧转角柜');
    const cb = idx >= 0 ? s.createCabinetFromPreset(idx) : null;
    const outline = cb && Array.isArray(cb.outline) ? cb.outline : null;
    const cells = cb && Array.isArray(cb.cells) ? cb.cells : [];
    const cellsFinite = cells.length > 0 && cells.every((c) => ['x', 'y', 'w', 'h'].every((k) => Number.isFinite(Number(c[k]))));
    return {
      ok: true,
      found: idx >= 0,
      idx,
      presetName: idx >= 0 ? PRESETS[idx].name : null,
      cbMade: !!cb,
      outlineIsArray: !!outline,
      outlineLen: outline ? outline.length : -1,
      ptsLen: outline ? geo.outlinePoints(outline).length : -1,
      hasR: !!outline && outline.some((p) => Number.isFinite(p && p.r) && p.r > 0),
      area: outline ? geo.outlineArea(outline) : -1,
      w: cb ? cb.w : -1,
      h: cb ? cb.h : -1,
      cellsLen: cells.length,
      cellsFinite,
      cellsBottom: cells.length ? Math.max(...cells.map((c) => Number(c.y) + Number(c.h))) : -1,
    };
  });
  ok('G3.1 PRESETS 含「圆弧转角柜」预置',
    gOk(g3) && g3.found === true, gErr(g3) || show({ idx: g3 && g3.idx }));
  ok('G3.2 createCabinetFromPreset(圆弧转角柜) 成功且 cb.outline 为合法点列（≥3 点）',
    gOk(g3) && g3.cbMade === true && g3.outlineIsArray === true && g3.outlineLen >= 3,
    gErr(g3) || show({ made: g3 && g3.cbMade, len: g3 && g3.outlineLen }));
  // 注：契约原文「cb.outline 长度>4」与 M2 设计（圆角=顶点上的 r 属性，原始 4 点）
  //     冲突；这里按「展开后折线点数 > 4（确有弧段采样）」判定。
  ok('G3.3 轮廓展开折线点数 > 4（圆角以顶点 r 表达并经采样展开）',
    gOk(g3) && g3.ptsLen > 4, gErr(g3) || show({ pts: g3 && g3.ptsLen, raw: g3 && g3.outlineLen, hasR: g3 && g3.hasR }));
  ok('G3.4 轮廓确含圆角（r>0）且 outlineArea < cb.w×cb.h',
    gOk(g3) && g3.hasR === true && g3.area > 0 && g3.w > 0 && g3.area < g3.w * g3.h,
    gErr(g3) || show({ hasR: g3 && g3.hasR, area: g3 && g3.area, wh: g3 && g3.w * g3.h }));
  ok('G3.5 分格 cells 仍为矩形（每格 x/y/w/h 均为有限数）',
    gOk(g3) && g3.cellsFinite === true, gErr(g3) || show({ cells: g3 && g3.cellsLen, finite: g3 && g3.cellsFinite }));
  ok('G3.6 分格纵向合计 ≤ 柜高（cells 不被 outline 撑破）',
    gOk(g3) && g3.cellsBottom > 0 && g3.cellsBottom <= g3.h + 0.5,
    gErr(g3) || show({ bottom: g3 && g3.cellsBottom, h: g3 && g3.h }));

  /* ================= G4 平面图渲染（renderFloorplanSVG） ================= */
  const g4 = await run(async () => {
    const rnd = await import('/src/core/render2d.js');
    const s = window.__design;
    const distinctWallIds = (svg) => {
      const ids = [];
      const re = /data-wall="([^"]+)"/g;
      let m;
      while ((m = re.exec(svg))) { if (ids.indexOf(m[1]) < 0) ids.push(m[1]); }
      return ids;
    };
    const firstStroke = (svg, id) => {
      const i = svg.indexOf('<g data-wall="' + id + '"');
      if (i < 0) return null;
      const seg = svg.slice(i, svg.indexOf('</g>', i));
      const m = /stroke="(#[0-9A-Fa-f]{6})"/.exec(seg);
      return m ? m[1] : null;
    };
    s.addCanvas();                                    // 干净单墙空间
    const wall1 = s.room.walls[0];
    const svg1 = rnd.renderFloorplanSVG(s.room, s.theme, { type: 'wall' }, s.styleIdx, {});
    const vbm = /viewBox="([^"]+)"/.exec(String(svg1));
    const vb = vbm ? vbm[1].trim().split(/[\s,]+/).map(Number) : [];
    const cb = s.createCabinetFromPreset(0);
    const seg2 = s.addWall();
    const wall2 = s.room.walls[s.room.walls.length - 1];
    const svg2 = rnd.renderFloorplanSVG(s.room, s.theme, { type: 'wall' }, s.styleIdx, {});
    const svgSel = rnd.renderFloorplanSVG(s.room, s.theme, { type: 'wall', wallId: wall1.id }, s.styleIdx, {});
    return {
      ok: true,
      svg1Ok: typeof svg1 === 'string' && /^<svg/.test(svg1),
      hasViewBox: !!vbm,
      vb,
      wallIds1: distinctWallIds(String(svg1)),
      wallIds2: distinctWallIds(String(svg2)),
      wallCount: s.wallCount,
      addWallReturned: !!seg2,
      cabId: cb ? cb.id : null,
      hasCab: !!cb && String(svg2).indexOf('data-cab="' + cb.id + '"') >= 0,
      selStroke: firstStroke(String(svgSel), wall1.id),
      plainStroke: firstStroke(String(svg2), wall1.id),
      hasSelColor: /#2563eb/i.test(String(svgSel)),
      wall2Id: wall2 ? wall2.id : null,
    };
  });
  ok('G4.1 单墙 renderFloorplanSVG 返回以 <svg 开头的字符串',
    gOk(g4) && g4.svg1Ok === true, gErr(g4) || show({ svg1: g4 && g4.svg1Ok }));
  ok('G4.2 平面图 SVG 含 viewBox',
    gOk(g4) && g4.hasViewBox === true, gErr(g4) || (gOk(g4) ? '' : '缺少 viewBox 属性'));
  ok('G4.3 平面图 viewBox 单位 = mm（4200 墙的取景宽度 ≥ 3000）',
    gOk(g4) && Array.isArray(g4.vb) && g4.vb.length === 4 && g4.vb[2] >= 3000,
    gErr(g4) || show({ vb: g4 && g4.vb }));
  ok('G4.4 单墙时 SVG 只含 1 面 data-wall',
    gOk(g4) && Array.isArray(g4.wallIds1) && g4.wallIds1.length === 1,
    gErr(g4) || show({ ids: g4 && g4.wallIds1 }));
  ok('G4.5 addWall() 后 SVG 含 2 面 data-wall',
    gOk(g4) && g4.addWallReturned === true && Array.isArray(g4.wallIds2) && g4.wallIds2.length === 2
      && g4.wallIds2.length === g4.wallCount,
    gErr(g4) || show({ ids: g4 && g4.wallIds2, wallCount: g4 && g4.wallCount }));
  ok('G4.6 平面图柜体带 data-cab="<id>"',
    gOk(g4) && g4.hasCab === true, gErr(g4) || show({ cabId: g4 && g4.cabId }));
  ok('G4.7 selection={type:"wall",wallId} 时该墙 stroke 高亮为 #2563EB（未选中时不是）',
    gOk(g4) && g4.selStroke && g4.selStroke.toLowerCase() === '#2563eb'
      && (!g4.plainStroke || g4.plainStroke.toLowerCase() !== '#2563eb'),
    gErr(g4) || show({ sel: g4 && g4.selStroke, plain: g4 && g4.plainStroke }));
  ok('G4.8 选中墙的平面图 SVG 含 #2563EB 选中色',
    gOk(g4) && g4.hasSelColor === true, gErr(g4) || (gOk(g4) ? '' : 'SVG 中未出现 #2563EB'));

  /* ================= G5 store 多墙链式 ================= */
  const g5 = await run(() => {
    const s = window.__design;
    const room = s.room;
    const walls = Array.isArray(room.walls) ? room.walls.slice() : [];
    if (walls.length < 2) return { ok: false, err: 'walls.length=' + walls.length + '（依赖 G4 的 addWall）' };
    const w1 = walls[0];
    const w2 = walls[1];
    const a1 = ((Number(w1.angle) || 0) * Math.PI) / 180;
    const end1 = { x: (Number(w1.x) || 0) + (Number(w1.length) || 0) * Math.cos(a1), y: (Number(w1.y) || 0) + (Number(w1.length) || 0) * Math.sin(a1) };
    const gap = Math.hypot(end1.x - (Number(w2.x) || 0), end1.y - (Number(w2.y) || 0));
    const angleDiff = (((Number(w2.angle) - Number(w1.angle)) % 360) + 360) % 360;
    const activeIdxBefore = room.activeWallIdx;
    const wallCountGetter = s.wallCount;
    const activeWallIdGetter = s.activeWallId;
    const isFloorplanGetter = s.isFloorplan;
    const mode = s.canvasMode;
    s.switchActiveWall(0);
    return {
      ok: true,
      wallsLen: walls.length,
      activeIdxBefore,
      wallCountGetter,
      activeWallIdGetter,
      w2Id: w2.id,
      isFloorplanGetter,
      mode,
      gap,
      angleDiff,
      afterSwitchIdx: room.activeWallIdx,
      roomW: room.w,
      w0len: w1.length,
      w2len: w2.length,
      w1fieldAngle: w1.angle,
      w2fieldAngle: w2.angle,
    };
  });
  ok('G5.1 addWall() 后 walls.length === 2', gOk(g5) && g5.wallsLen === 2,
    gErr(g5) || show({ walls: g5 && g5.wallsLen }));
  ok('G5.2 addWall() 后 activeWallIdx === 1（自动切到新墙）', gOk(g5) && g5.activeIdxBefore === 1,
    gErr(g5) || show({ idx: g5 && g5.activeIdxBefore }));
  ok('G5.3 新墙起点 ≈ 旧墙终点（误差 ≤ 2mm，末端接续）', gOk(g5) && g5.gap <= 2,
    gErr(g5) || show({ gap: g5 && g5.gap }));
  ok('G5.4 新墙 angle 与旧墙相差 90°', gOk(g5) && g5.angleDiff === 90,
    gErr(g5) || show({ diff: g5 && g5.angleDiff, a1: g5 && g5.w1fieldAngle, a2: g5 && g5.w2fieldAngle }));
  ok('G5.5 addWall() 后 canvasMode === "floorplan"', gOk(g5) && g5.mode === 'floorplan',
    gErr(g5) || show({ mode: g5 && g5.mode }));
  ok('G5.6 getter wallCount === 2', gOk(g5) && g5.wallCountGetter === 2,
    gErr(g5) || show({ wallCount: g5 && g5.wallCountGetter }));
  ok('G5.7 getter activeWallId === 新墙 id', gOk(g5) && g5.activeWallIdGetter === g5.w2Id,
    gErr(g5) || show({ want: g5 && g5.w2Id, got: g5 && g5.activeWallIdGetter }));
  ok('G5.8 getter isFloorplan === true', gOk(g5) && g5.isFloorplanGetter === true,
    gErr(g5) || show({ isFloorplan: g5 && g5.isFloorplanGetter }));
  ok('G5.9 switchActiveWall(0) 后 activeWallIdx=0 且 room.w === walls[0].length',
    gOk(g5) && g5.afterSwitchIdx === 0 && g5.roomW === g5.w0len,
    gErr(g5) || show({ idx: g5 && g5.afterSwitchIdx, roomW: g5 && g5.roomW, len0: g5 && g5.w0len }));

  /* ================= G6 拖墙端点 moveWallEndpoint ================= */
  const g6 = await run(() => {
    const s = window.__design;
    const room = s.room;
    const walls = Array.isArray(room.walls) ? room.walls : [];
    if (walls.length < 2) return { ok: false, err: 'walls.length=' + walls.length + '（依赖 G4/G5 多墙状态）' };
    s.switchActiveWall(1);                       // 让 w2 成为活动墙（room.w 镜像它）
    const w1 = walls[0];
    const w2 = walls[1];
    const deg = (d) => (d * Math.PI) / 180;
    const start0 = { x: w2.x, y: w2.y };
    const ang0 = w2.angle;
    /* --- (a) end 端点：沿原方向拖到 2586.7mm 处，验证 10mm 取整 + 保持方向 --- */
    const ptEnd = { x: start0.x + Math.cos(deg(ang0)) * 2586.7, y: start0.y + Math.sin(deg(ang0)) * 2586.7 };
    const segEnd = s.moveWallEndpoint(w2.id, 'end', ptEnd);
    const afterEnd = { len: w2.length, angle: w2.angle, roomW: room.w, activeId: s.activeWallId };
    /* --- (b) start 端点：先把长度定成 2000（精确），再拖成 45° 角点，验证前一墙终点联动 --- */
    const ptFixed = { x: start0.x + Math.cos(deg(w2.angle)) * 2000, y: start0.y + Math.sin(deg(w2.angle)) * 2000 };
    s.moveWallEndpoint(w2.id, 'end', ptFixed);
    const lenFixed = w2.length;
    const oldStart = { x: w2.x, y: w2.y };
    const ptStart = { x: oldStart.x - 2000, y: 0 };   // 让新角点落在 w1 延长线上，方向 45°
    s.moveWallEndpoint(w2.id, 'start', ptStart);
    const newStart = { x: w2.x, y: w2.y };
    const pa = deg(w1.angle);
    const prevEnd = { x: w1.x + w1.length * Math.cos(pa), y: w1.y + w1.length * Math.sin(pa) };
    const cornerGap = Math.hypot(prevEnd.x - newStart.x, prevEnd.y - newStart.y);
    const moved = Math.hypot(newStart.x - oldStart.x, newStart.y - oldStart.y);
    /* --- (c) noCommit 不进撤销栈 --- */
    const undoBefore = s._undo.length;
    const ptNoCommit = { x: newStart.x + Math.cos(deg(w2.angle)) * 1000, y: newStart.y + Math.sin(deg(w2.angle)) * 1000 };
    s.moveWallEndpoint(w2.id, 'end', ptNoCommit, { noCommit: true });
    const undoAfter = s._undo.length;
    return {
      ok: true,
      segEndOk: !!segEnd,
      afterEnd,
      ang0,
      targetEndLen: 2586.7,
      lenFixed,
      cornerGap,
      moved,
      prevLen: w1.length,
      prevStart: { x: w1.x, y: w1.y },
      newStart,
      undoBefore,
      undoAfter,
      w2Id: w2.id,
      lenAfterNoCommit: w2.length,
    };
  });
  ok('G6.1 moveWallEndpoint("end") 后墙长按 10mm 取整（≈2586.7→10 的倍数，误差 ≤10）',
    gOk(g6) && g6.segEndOk === true && g6.afterEnd.len % 10 === 0 && near(g6.afterEnd.len, g6.targetEndLen, 10),
    gErr(g6) || show(g6 && { len: g6.afterEnd.len, target: g6.targetEndLen }));
  ok('G6.2 moveWallEndpoint("end") 后方向不变（角度不变或吸附到 0/90）',
    gOk(g6) && (near(g6.afterEnd.angle, g6.ang0, 0.6) || g6.afterEnd.angle % 90 === 0),
    gErr(g6) || show({ before: g6 && g6.ang0, after: g6 && g6.afterEnd.angle }));
  ok('G6.3 活动墙移动端点后 room.w 镜像同步（=== 新墙长）',
    gOk(g6) && g6.afterEnd.roomW === g6.afterEnd.len && g6.afterEnd.activeId === g6.w2Id,
    gErr(g6) || show({ roomW: g6 && g6.afterEnd.roomW, len: g6 && g6.afterEnd.len }));
  ok('G6.4 moveWallEndpoint("start") 后前一墙终点跟随（共享角点误差 ≤ 2mm）',
    gOk(g6) && g6.cornerGap <= 2,
    gErr(g6) || show({ gap: g6 && g6.cornerGap, prevLen: g6 && g6.prevLen, newStart: g6 && g6.newStart }));
  ok('G6.5 moveWallEndpoint("start") 确实移动了角点（非空操作，位移 > 100mm）',
    gOk(g6) && g6.moved > 100, gErr(g6) || show({ moved: g6 && g6.moved }));
  ok('G6.6 moveWallEndpoint(...,{noCommit:true}) 不产生 undo 记录（_undo.length 不变）',
    gOk(g6) && g6.undoBefore === g6.undoAfter,
    gErr(g6) || show({ before: g6 && g6.undoBefore, after: g6 && g6.undoAfter }));

  /* ================= G7 视图切换（Canvas2D DOM） ================= */
  const g7a = await run(() => {
    const s = window.__design;
    if (s.wallCount <= 1) s.addWall();            // 独立兜底：确保多墙，平面图才有意义
    const ret = s.setCanvasMode('floorplan');
    return { ok: true, mode: s.canvasMode, isFloorplan: s.isFloorplan, ret, wallCount: s.wallCount };
  });
  await page.waitForTimeout(400);
  const g7dom = await run(() => {
    /* 注意：端点手柄也是 [data-wall]，统计墙数只认 g[data-wall]（Lead 口径） */
    const ids = [];
    document.querySelectorAll('.canvas-stage g[data-wall]').forEach((el) => {
      const id = el.getAttribute('data-wall');
      if (id && ids.indexOf(id) < 0) ids.push(id);
    });
    return { ok: true, ids, count: document.querySelectorAll('.canvas-stage g[data-wall]').length };
  });
  ok('G7.1 setCanvasMode("floorplan") 后 canvasMode/isFloorplan 生效',
    gOk(g7a) && g7a.mode === 'floorplan' && g7a.isFloorplan === true,
    gErr(g7a) || show(g7a));
  ok('G7.2 平面图模式下 Canvas2D DOM 出现 [data-wall] 且覆盖全部墙',
    gOk(g7dom) && g7dom.ids.length >= 1 && g7dom.ids.length === (g7a && g7a.wallCount),
    gErr(g7dom) || show({ ids: g7dom && g7dom.ids, wallCount: g7a && g7a.wallCount }));

  const g7b = await run(() => {
    const s = window.__design;
    s.setCanvasMode('elevation');
    return { ok: true, mode: s.canvasMode };
  });
  await page.waitForTimeout(400);
  const g7el = await run(() => ({
    ok: true,
    wallEls: document.querySelectorAll('.canvas-stage [data-wall]').length,
    hasSvg: !!document.querySelector('.canvas-stage svg'),
  }));
  ok('G7.3 setCanvasMode("elevation") 后恢复立面（DOM 无 [data-wall]，SVG 仍在）',
    gOk(g7b) && g7b.mode === 'elevation' && gOk(g7el) && g7el.wallEls === 0 && g7el.hasSvg === true,
    gErr(g7b) || gErr(g7el) || show({ mode: g7b && g7b.mode, wallEls: g7el && g7el.wallEls }));

  /* ================= G8 UI 交互 ================= */
  const g8prep = await run(() => {
    const s = window.__design;
    s.addCanvas();                                 // 干净单墙空间
    return { ok: true, wallCount: s.wallCount, mode: s.canvasMode, canvasIdx: s.currentCanvas };
  });
  await page.waitForTimeout(400);
  const addWallClick = await clickSel('[data-role="add-wall"]');
  await page.waitForTimeout(500);
  const g8a = await run(() => {
    const s = window.__design;
    const modeBtn = document.querySelector('[data-role="mode-floorplan"]');
    return {
      ok: true,
      wallCount: s.wallCount,
      mode: s.canvasMode,
      addWallBtn: !!document.querySelector('[data-role="add-wall"]'),
      modeFloorplanBtn: !!modeBtn,
      modeActive: !!modeBtn && modeBtn.getAttribute('data-active') === 'true',
      modeElevationBtn: !!document.querySelector('[data-role="mode-elevation"]'),
      wallIds: (s.room.walls || []).map((w) => w.id),
    };
  });
  ok('G8.1 点击 TopBar [data-role="add-wall"] 后 wallCount === 2',
    gOk(g8prep) && g8prep.wallCount === 1 && addWallClick.ok && gOk(g8a) && g8a.wallCount === 2,
    gErr(g8prep) || (addWallClick.ok ? '' : addWallClick.err) || show({ walls: g8a && g8a.wallCount }));
  ok('G8.2 点击加墙后自动切到平面图（canvasMode=floorplan）',
    gOk(g8a) && g8a.mode === 'floorplan', gErr(g8a) || show({ mode: g8a && g8a.mode }));
  ok('G8.3 多墙时出现 [data-role="mode-floorplan"] / [data-role="mode-elevation"]',
    gOk(g8a) && g8a.modeFloorplanBtn && g8a.modeElevationBtn,
    gErr(g8a) || show({ fp: g8a && g8a.modeFloorplanBtn, el: g8a && g8a.modeElevationBtn }));
  ok('G8.4 当前模式按钮 data-active="true"（平面图）',
    gOk(g8a) && g8a.modeActive === true, gErr(g8a) || (gOk(g8a) ? '' : 'mode-floorplan 未带 data-active="true"'));

  /* 单击第二面墙（竖向墙，位于画布右侧中部，避开顶部视图 tab / 底部缩放条） */
  const waitWalls = await waitDom(() => {
    const s = window.__design;
    return document.querySelectorAll('.canvas-stage g[data-wall]').length >= 2
      && s.room.walls.length >= 2;
  });
  const wallPt = await run(() => {
    const s = window.__design;
    const w = s.room.walls[1];
    const svg = document.querySelector('.canvas-stage svg');
    if (!w || !svg) return { ok: false, err: '缺少墙段或平面图 SVG' };
    const vb = svg.viewBox && svg.viewBox.baseVal;
    const r = svg.getBoundingClientRect();
    if (!vb || !vb.width || !r.width) return { ok: false, err: 'viewBox/getBoundingClientRect 不可用' };
    const scale = Math.min(r.width / vb.width, r.height / vb.height);
    const ox = r.left + (r.width - vb.width * scale) / 2;
    const oy = r.top + (r.height - vb.height * scale) / 2;
    const a = ((Number(w.angle) || 0) * Math.PI) / 180;
    const mx = w.x + Math.cos(a) * w.length / 2;
    const my = w.y + Math.sin(a) * w.length / 2;
    return { ok: true, x: ox + (mx - vb.x) * scale, y: oy + (my - vb.y) * scale, wallId: w.id };
  });
  let clickWallOk = false;
  if (gOk(wallPt)) {
    try {
      await page.mouse.move(wallPt.x, wallPt.y);
      await page.mouse.click(wallPt.x, wallPt.y);
      clickWallOk = true;
    } catch (e) {
      clickWallOk = false;
    }
  }
  await page.waitForTimeout(350);
  const g8b = await run(() => {
    const s = window.__design;
    return {
      ok: true,
      wallId: s.selection && s.selection.wallId ? s.selection.wallId : null,
      selType: s.selection && s.selection.type,
      activeIdx: s.room.activeWallIdx,
    };
  });
  ok('G8.5 点击平面图墙体后 store.selection.wallId 正确',
    waitWalls && gOk(wallPt) && clickWallOk && gOk(g8b) && g8b.wallId === wallPt.wallId,
    gErr(wallPt) || show({ want: wallPt && wallPt.wallId, got: g8b && g8b.wallId, type: g8b && g8b.selType }));

  /* 双击墙体 → 回到立面 */
  let dblOk = false;
  if (gOk(wallPt)) {
    try {
      await page.mouse.dblclick(wallPt.x, wallPt.y);
      dblOk = true;
    } catch (e) {
      dblOk = false;
    }
  }
  await page.waitForTimeout(450);
  const g8c = await run(() => ({ ok: true, mode: window.__design.canvasMode }));
  ok('G8.6 双击平面图墙体 → canvasMode 回到 "elevation"',
    dblOk && gOk(g8c) && g8c.mode === 'elevation',
    show({ mode: g8c && g8c.mode, dbl: dblOk }));

  /* LeftPanel 墙列表 */
  const g8d = await run(() => {
    const s = window.__design;
    const rows = [...document.querySelectorAll('[data-wall-row]')].map((el) => el.getAttribute('data-wall-row'));
    return { ok: true, rows, wallIds: (s.room.walls || []).map((w) => w.id), activeIdx: s.room.activeWallIdx };
  });
  ok('G8.7 LeftPanel 墙列表 [data-wall-row] 数量 === wallCount',
    gOk(g8d) && Array.isArray(g8d.rows) && g8d.rows.length === 2 && g8d.rows.length === g8d.wallIds.length,
    gErr(g8d) || show({ rows: g8d && g8d.rows, walls: g8d && g8d.wallIds }));
  const rowClick = await clickSel('[data-wall-row="' + ((g8d && g8d.wallIds && g8d.wallIds[0]) || '') + '"]');
  await page.waitForTimeout(350);
  const g8e = await run(() => {
    const s = window.__design;
    return { ok: true, activeIdx: s.room.activeWallIdx, activeWallId: s.activeWallId, selWallId: s.selection && s.selection.wallId };
  });
  ok('G8.8 点击 LeftPanel 墙行切换 activeWallIdx 到该墙（0）',
    gOk(g8d) && g8d.activeIdx === 1 && rowClick.ok && gOk(g8e) && g8e.activeIdx === 0
      && g8e.activeWallId === (g8d.wallIds[0]),
    (rowClick.ok ? '' : rowClick.err) || show({ before: g8d && g8d.activeIdx, after: g8e && g8e.activeIdx }));

  /* ================= G9 轮廓柜渲染 / 拾取 ================= */
  const g9 = await run(async () => {
    const s = window.__design;
    const geo = await import('/src/core/geometry.js');
    const cab = await import('/src/core/cabinet.js');
    const { S } = await import('/src/core/constants.js');
    const rnd = await import('/src/core/render2d.js');
    s.addCanvas();                                   // 干净单墙空间
    const cb = s.createCabinetFromPreset(0);         // 衣柜 1800×2400（body 2300）
    if (!cb) return { ok: false, err: 'createCabinetFromPreset(0) 返回 null' };
    const boBefore = rnd.bodyOrigin(cb);
    const corner = { mx: boBefore.x + (cb.w - 5) * S, my: boBefore.y + 5 * S };   // 右上被切角处
    const center = { mx: boBefore.x + (cb.w / 2) * S, my: boBefore.y + (boBefore.oh / 2) * S };
    const hitCornerBefore = rnd.pickAt2D(s.wall, corner.mx, corner.my);
    const svgBefore = rnd.renderWallSVG(s.wall, s.theme, null, s.styleIdx);
    const pathsBefore = (String(svgBefore).match(/<path/g) || []).length;
    const outline = cab.makeRoundCornerOutline(cb.w, boBefore.oh, 300);
    s.setCabinetOutline(cb.id, outline);
    const cbNow = s.cabinetById(cb.id);
    const boAfter = rnd.bodyOrigin(cbNow);
    const svgAfter = rnd.renderWallSVG(s.wall, s.theme, null, s.styleIdx);
    const pathsAfter = (String(svgAfter).match(/<path/g) || []).length;
    const hitCornerAfter = rnd.pickAt2D(s.wall, boAfter.x + (cbNow.w - 5) * S, boAfter.y + 5 * S);
    const hitCenter = rnd.pickAt2D(s.wall, boAfter.x + (cbNow.w / 2) * S, boAfter.y + (boAfter.oh / 2) * S);
    return {
      ok: true,
      cbId: cb.id,
      outlineLen: Array.isArray(cbNow.outline) ? cbNow.outline.length : -1,
      area: geo.outlineArea(cbNow.outline),
      areaWH: cbNow.w * boBefore.oh,
      hitCornerBeforeId: hitCornerBefore ? hitCornerBefore.id : null,
      hitCornerAfterId: hitCornerAfter ? hitCornerAfter.id : null,
      hitCenterId: hitCenter ? hitCenter.id : null,
      hitCenterType: hitCenter ? hitCenter.type : null,
      hasPath: String(svgAfter).indexOf('<path') >= 0,
      hasClip: String(svgAfter).indexOf('clip-path') >= 0,
      pathsBefore,
      pathsAfter,
    };
  });
  ok('G9.1 设置 outline 前，切角区域可命中该柜（对照）',
    gOk(g9) && g9.hitCornerBeforeId === g9.cbId,
    gErr(g9) || show({ id: g9 && g9.hitCornerBeforeId }));
  ok('G9.2 设置 outline 后 renderWallSVG 含 <path>',
    gOk(g9) && g9.hasPath === true && g9.pathsAfter > g9.pathsBefore,
    gErr(g9) || show({ hasPath: g9 && g9.hasPath, before: g9 && g9.pathsBefore, after: g9 && g9.pathsAfter }));
  ok('G9.3 设置 outline 后 renderWallSVG 含 clip-path（内容裁到轮廓内）',
    gOk(g9) && g9.hasClip === true, gErr(g9) || (gOk(g9) ? '' : 'SVG 中未出现 clip-path'));
  ok('G9.4 被切掉的圆角区域 pickAt2D 不再命中该柜',
    gOk(g9) && (g9.hitCornerAfterId === null || g9.hitCornerAfterId !== g9.cbId),
    gErr(g9) || show({ hit: g9 && g9.hitCornerAfterId, cb: g9 && g9.cbId }));
  ok('G9.5 柜内中心点 pickAt2D 仍命中该柜',
    gOk(g9) && g9.hitCenterId === g9.cbId,
    gErr(g9) || show({ hit: g9 && g9.hitCenterId, cb: g9 && g9.cbId, type: g9 && g9.hitCenterType }));

  /* ================= G10 兼容 / 零 pageerror ================= */
  const g10 = await run(async () => {
    const s = window.__design;
    const rnd = await import('/src/core/render2d.js');
    const singleWall = s.wall === s.room;
    const walls0 = s.wallCount;
    const cabs0 = s.room.cabinets.length;
    const cbId = s.room.cabinets[0] ? s.room.cabinets[0].id : null;
    s.addWall();                                     // 单墙 → 多墙
    s.switchActiveWall(0);
    const walls1 = s.wallCount;
    s.setCanvasMode('floorplan');
    const modeFp = s.canvasMode;
    s.setCanvasMode('elevation');
    const modeEl = s.canvasMode;
    const svg = rnd.renderWallSVG(s.wall, s.theme, null, s.styleIdx);
    return {
      ok: true,
      singleWall,
      walls0,
      walls1,
      cabs0,
      cabs1: s.room.cabinets.length,
      modeFp,
      modeEl,
      svgOk: typeof svg === 'string' && svg.indexOf('<svg') >= 0,
      cabInSvg: cbId ? String(svg).indexOf('data-cab="' + cbId + '"') >= 0 : false,
      cbId,
    };
  });
  ok('G10.1 单墙空间 store.wall === store.room（187 项兼容根）',
    gOk(g10) && g10.singleWall === true && g10.walls0 === 1,
    gErr(g10) || show({ single: g10 && g10.singleWall, walls0: g10 && g10.walls0 }));
  ok('G10.2 setCanvasMode 切平面图再切回立面，状态回到 elevation 且 renderWallSVG 正常',
    gOk(g10) && g10.modeFp === 'floorplan' && g10.modeEl === 'elevation' && g10.svgOk === true && g10.cabInSvg === true,
    gErr(g10) || show({ fp: g10 && g10.modeFp, el: g10 && g10.modeEl, svg: g10 && g10.svgOk, cab: g10 && g10.cabInSvg }));
  ok('G10.3 多墙 + 视图切换前后柜体数不变（不丢对象）',
    gOk(g10) && g10.walls1 === 2 && g10.cabs1 === g10.cabs0,
    gErr(g10) || show({ cabs0: g10 && g10.cabs0, cabs1: g10 && g10.cabs1, walls1: g10 && g10.walls1 }));
  ok('G10.4 全程零 pageerror', errs.length === 0, errs.slice(0, 3).join(' / '));

  return log;
}
