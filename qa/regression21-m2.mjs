/* =============================================================
 * R21 · 柜立方 M2/M2.1/M2.2 专项回归（几何轮廓 / 平面图 / 多墙交互）
 *
 * 覆盖 10 组契约（M2.2 改完后必须全绿）：
 *  G1  几何库（/src/core/geometry.js 动态 import 后纯计算）
 *      outlinePoints / outlineToSvgPath / pointInOutline / outlineBounds
 *      / outlineArea / outlineUnionArea / scaleOutline
 *  G2  平面轮廓生成器（M2.1 口径：outline = 平面 footprint，x 沿墙、y 深度）
 *      makePlanOutline(w,d,radii) / cabinetPlanOutline(cb)
 *  G3  预置收敛（corner-arc 已移除）+ cornerR/outline 生成 + 分格不受影响
 *  G4  平面图渲染：renderFloorplanSVG 的 <svg>/viewBox(mm)/data-wall/data-cab/选中色
 *  G5  store 多墙链式：addWall（末端接续 +90°）/ activeWallIdx / canvasMode / getter
 *  G6  平面图拖端点：moveWallEndpoint('end' 取整保向 / 'start' 前墙联动 / noCommit 不进 undo)
 *  G7  视图切换：setCanvasMode floorplan ↔ elevation 时 Canvas2D DOM 的 data-wall
 *  G8  UI 导航（M2.2）：顶栏墙面操作区已移除 → MiniPlan 进平面图 / 双击墙 / Esc 回立面 /
 *      LeftPanel 墙列表
 *  G9  异形语义=平面 footprint：立面无 clip-path、平面图多边形；M2.2 起仅远端 br/bl 可圆角，
 *      贴墙侧 tl/tr 必须被拒绝
 *  G10 兼容：单墙 wall===room、模式切换不破坏立面状态、全程零 pageerror
 *
 * M2.2 口径变化：顶视图已删除（renderTopViewSVG/topViewViewport 不再存在），
 * 本脚本不再引用；TopBar 的 add-wall / mode-* 断言改为「必须不存在」。
 *
 * 运行（脚本内默认端口 5193，可用 QA_BASE 覆盖）：
 *   node node_modules/vite/bin/vite.js --port 5193 --host 127.0.0.1
 *   node qa/_runner.mjs qa/regression21-m2.mjs --channel chromium
 *
 * 说明：每个 page.evaluate 独立 try/catch（run() 把异常折成 {ok:false,err}），
 *       单项未实现/未落地只让对应断言变红，不会中断整套脚本。
 * ============================================================= */
async (page) => {
  const BASE = process.env.QA_BASE || 'http://127.0.0.1:5193';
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
    ok('G0.2 初始视图为平面图（2D 立面已移除）且默认单墙', false, gErr());
    ok('G10.4 全程零 pageerror', false, errs.slice(0, 3).join(' / '));
    return log;
  }
  ok('G0.1 页面加载与 window.__design 调试钩子', true);

  const g0 = await run(() => ({
    ok: true,
    mode: window.__design.canvasMode,
    walls: (window.__design.room && window.__design.room.walls ? window.__design.room.walls.length : -1),
  }));
  /* v3.7：2D 立面视图已移除，2D 默认就是平面图 */
  ok('G0.2 初始视图为平面图（2D 立面已移除）且默认单墙',
    gOk(g0) && g0.mode === 'floorplan' && g0.walls === 1, gErr(g0) || show(g0));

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

  /* ================= G2 平面轮廓生成器（makePlanOutline / cabinetPlanOutline） =================
   * M2.1 口径变更：异形柜 outline = **平面 footprint**（x 沿墙、y 深度），
   * 原立面轮廓生成器（makeRectOutline/makeRoundCornerOutline/...）不再是产品口径，改测平面轮廓。 */
  const g2 = await run(async () => {
    const cab = await import('/src/core/cabinet.js');
    const geo = await import('/src/core/geometry.js');
    const rect = cab.makePlanOutline(900, 600);
    const expect = [{ x: 0, y: 0 }, { x: 900, y: 0 }, { x: 900, y: 600 }, { x: 0, y: 600 }];
    const round = cab.makePlanOutline(900, 600, { tr: 200 });
    const clampR = cab.makePlanOutline(400, 400, { tl: 1000 });
    const plainCb = { id: 'cbPlanA', w: 900, d: 600, cells: [] };
    const roundedCb = { id: 'cbPlanB', w: 900, d: 600, cornerR: { tl: 0, tr: 150, br: 0, bl: 0 }, cells: [] };
    return {
      ok: true,
      rectLen: rect.length,
      rectEqOrder: JSON.stringify(rect) === JSON.stringify(expect),
      rectNoR: rect.every((p) => p.r === undefined),
      areaRect: geo.outlineArea(rect),
      roundHasR: round.length === 4 && round[1].r === 200,
      roundPts: geo.outlinePoints(round).length,
      roundArea: geo.outlineArea(round),
      clampR: clampR[0].r,
      plainEq: JSON.stringify(cab.cabinetPlanOutline(plainCb)) === JSON.stringify(expect),
      plainArea: geo.outlineArea(cab.cabinetPlanOutline(plainCb)),
      roundedHasR: (cab.cabinetPlanOutline(roundedCb)[1] || {}).r,
      roundedArea: geo.outlineArea(cab.cabinetPlanOutline(roundedCb)),
      wd: 900 * 600,
    };
  });
  ok('G2.1 makePlanOutline(900,600) 返回 4 个点',
    gOk(g2) && g2.rectLen === 4, gErr(g2) || show({ len: g2 && g2.rectLen }));
  ok('G2.2 平面轮廓顶点顺序：tl→tr→br→bl（x 沿墙、y 深度）',
    gOk(g2) && g2.rectEqOrder, gErr(g2) || (gOk(g2) ? '顶点顺序或坐标不符' : ''));
  ok('G2.3 矩形平面轮廓默认不带 r（纯矩形 footprint）',
    gOk(g2) && g2.rectNoR === true, gErr(g2) || show({ rectNoR: g2 && g2.rectNoR }));
  ok('G2.4 矩形平面轮廓面积 = 900×600 = 540,000',
    gOk(g2) && g2.areaRect === 540000, gErr(g2) || show({ area: g2 && g2.areaRect }));
  ok('G2.5 makePlanOutline(tr=200) 顶点带 r 且展开点数 > 4',
    gOk(g2) && g2.roundHasR === true && g2.roundPts > 4,
    gErr(g2) || show({ hasR: g2 && g2.roundHasR, pts: g2 && g2.roundPts }));
  /* v3.7：半径上限放到「短边长度」= 四分之一圆弧；makePlanOutline(400,400,{tl:1000}) → 400 */
  ok('G2.6 radii 超限被夹到短边长度 = 400（可到四分之一圆弧）',
    gOk(g2) && g2.clampR === 400, gErr(g2) || show({ clampR: g2 && g2.clampR }));
  ok('G2.7 cabinetPlanOutline(普通柜) = w×d 矩形（面积 540,000）',
    gOk(g2) && g2.plainEq === true && g2.plainArea === 540000,
    gErr(g2) || show({ eq: g2 && g2.plainEq, area: g2 && g2.plainArea }));
  ok('G2.8 cabinetPlanOutline(cornerR.tr=150) 派生圆角且面积 < w×d',
    gOk(g2) && g2.roundedHasR === 150 && g2.roundedArea > 0 && g2.roundedArea < g2.wd,
    gErr(g2) || show({ r: g2 && g2.roundedHasR, area: g2 && g2.roundedArea, wd: g2 && g2.wd }));

  /* ================= G3 预置收敛 + 平面图拖角生成平面轮廓 =================
   * M2.1 口径：撤销「圆弧转角柜」预置；任意柜体通过 setCabinetCornerRadius 生成
   * cornerR + 平面 outline（x=沿墙、y=深度），内部矩形分格完全不受影响。
   * M2.2 口径：只允许远端两角 br/bl（贴墙侧 tl/tr 被拒绝）。 */
  const g3 = await run(async () => {
    const { PRESETS, PRESET_SVGS } = await import('/src/data/presets.js');
    const geo = await import('/src/core/geometry.js');
    const s = window.__design;
    s.addCanvas();                                   // 干净单墙空间（4200×2800）
    const cb = s.createCabinetFromPreset(0);         // 衣柜 1800×2400×600
    const made = cb && typeof s.setCabinetCornerRadius === 'function'
      ? s.setCabinetCornerRadius(cb.id, 'br', 160) : null;   // M2.2：贴墙侧 tr 已被拒绝，改测远端 br
    const outline = made && Array.isArray(made.outline) ? made.outline : null;
    const cells = made && Array.isArray(made.cells) ? made.cells : [];
    const oldCorner = PRESETS.find((p) => p.id === 'corner') || null;
    return {
      ok: true,
      hasArc: PRESETS.some((p) => p.id === 'corner-arc' || p.name === '圆弧转角柜'),
      hasArcSvg: Object.prototype.hasOwnProperty.call(PRESET_SVGS, 'corner-arc'),
      cornerPreset: oldCorner
        ? { name: oldCorner.name, w: oldCorner.w, d: oldCorner.d, hasOutline: oldCorner.outline !== undefined }
        : null,
      presetId: PRESETS[0] ? PRESETS[0].id : null,
      cbMade: !!cb,
      cornerR: made && made.cornerR ? { tl: made.cornerR.tl, tr: made.cornerR.tr, br: made.cornerR.br, bl: made.cornerR.bl } : null,
      outlineIsArray: !!outline,
      outlineLen: outline ? outline.length : -1,
      outlineRawR: outline && outline[2] ? outline[2].r : null,
      ptsLen: outline ? geo.outlinePoints(outline).length : -1,
      area: outline ? geo.outlineArea(outline) : -1,
      wd: made ? made.w * made.d : -1,
      cellsLen: cells.length,
      cellsFinite: cells.length > 0 && cells.every((c) => ['x', 'y', 'w', 'h'].every((k) => Number.isFinite(Number(c[k])))),
      cellsBottom: cells.length ? Math.max(...cells.map((c) => Number(c.y) + Number(c.h))) : -1,
      cbH: made ? made.h : -1,
    };
  });
  ok('G3.1 PRESETS 不再含「圆弧转角柜」corner-arc（预置方案已撤）',
    gOk(g3) && g3.hasArc === false, gErr(g3) || show({ hasArc: g3 && g3.hasArc }));
  ok('G3.2 PRESET_SVGS 不再含 corner-arc 缩略图',
    gOk(g3) && g3.hasArcSvg === false, gErr(g3) || show({ hasArcSvg: g3 && g3.hasArcSvg }));
  ok('G3.3 现有「转角柜」预置仍在、未被改（w=2400/d=600/无 outline）',
    gOk(g3) && !!g3.cornerPreset && g3.cornerPreset.name === '转角柜'
      && g3.cornerPreset.w === 2400 && g3.cornerPreset.d === 600 && g3.cornerPreset.hasOutline === false,
    gErr(g3) || show({ corner: g3 && g3.cornerPreset }));
  ok('G3.4 setCabinetCornerRadius(cb,"br",160) 写回 cornerR.br=160',
    gOk(g3) && g3.cbMade === true && !!g3.cornerR && g3.cornerR.br === 160,
    gErr(g3) || show({ cornerR: g3 && g3.cornerR }));
  ok('G3.5 生成平面 outline 合法（br 带 r=160，展开折线 > 4 点）',
    gOk(g3) && g3.outlineIsArray === true && g3.outlineRawR === 160 && g3.ptsLen > 4,
    gErr(g3) || show({ rawR: g3 && g3.outlineRawR, pts: g3 && g3.ptsLen }));
  ok('G3.6 平面轮廓面积 < 柜体 w×d（圆角吃掉角部 footprint）',
    gOk(g3) && g3.area > 0 && g3.wd > 0 && g3.area < g3.wd,
    gErr(g3) || show({ area: g3 && g3.area, wd: g3 && g3.wd }));
  ok('G3.7 分格 cells 仍为矩形且纵向合计 ≤ 柜高（异形只改 footprint）',
    gOk(g3) && g3.cellsFinite === true && g3.cellsBottom > 0 && g3.cellsBottom <= g3.cbH + 0.5,
    gErr(g3) || show({ cells: g3 && g3.cellsLen, bottom: g3 && g3.cellsBottom, h: g3 && g3.cbH }));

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

  /* ================= G8 UI 导航（M2.2 口径） =================
   * M2.2：顶栏「＋墙面 / 立面 / 平面图 / 顶视」操作区全部移除；
   * 视图导航改为：MiniPlan 点击进平面图、双击墙回立面、Esc 回立面。 */
  const g8prep = await run(() => {
    const s = window.__design;
    s.addCanvas();                                   // 干净单墙空间
    s.addWall();                                     // 2 面墙（store 直建，不依赖顶栏按钮）
    s.setCanvasMode('floorplan');
    return { ok: true, wallCount: s.wallCount, mode: s.canvasMode, wallIds: (s.room.walls || []).map((w) => w.id) };
  });
  await page.waitForTimeout(600);
  const g8top = await run(() => ({
    ok: true,
    addWall: !!document.querySelector('[data-role="add-wall"]'),
    modeEl: !!document.querySelector('[data-role="mode-elevation"]'),
    modeFp: !!document.querySelector('[data-role="mode-floorplan"]'),
    modeTop: !!document.querySelector('[data-role="mode-top"]'),
    wallInfo: !!document.querySelector('[data-role="wall-info"]'),
    miniInFloorplan: !!document.querySelector('[data-role="mini-plan"]'),
  }));
  ok('G8.1 顶栏已无墙面操作区（add-wall / mode-elevation / mode-floorplan / mode-top 全不存在）',
    gOk(g8prep) && g8top.addWall === false && g8top.modeEl === false
      && g8top.modeFp === false && g8top.modeTop === false,
    gErr(g8top) || show(g8top));
  ok('G8.2 顶栏保留 [data-role="wall-info"]（墙 N / 共 M 面）',
    gOk(g8top) && g8top.wallInfo === true, gErr(g8top) || show({ wallInfo: g8top && g8top.wallInfo }));
  ok('G8.3 平面图模式下 MiniPlan 隐藏',
    gOk(g8top) && g8top.miniInFloorplan === false,
    gErr(g8top) || show({ mini: g8top && g8top.miniInFloorplan }));

  /* 单击第二面墙（竖向墙，位于画布右侧中部） */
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
  ok('G8.4 点击平面图墙体后 store.selection.wallId 正确',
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
  const g8c = await run(() => ({ ok: true, mode: window.__design.canvasMode, view: window.__design.viewMode }));
  /* v3.7：立面已移除 → 双击墙体直接切到 3D（3D 成为柜体编辑主场） */
  ok('G8.5 双击平面图墙体 → 切到 3D 效果',
    dblOk && gOk(g8c) && g8c.view === '3d',
    show({ view: g8c && g8c.view, mode: g8c && g8c.mode, dbl: dblOk }));

  /* v3.7：MiniPlan 已随立面视图一起下线 —— 2D 只剩平面图，不需要「从立面临时看一眼平面」的入口 */
  await page.waitForTimeout(300);
  const g8miniA = await run(() => ({
    ok: true,
    mode: window.__design.canvasMode,
    present: !!document.querySelector('[data-role="mini-plan"]'),
  }));
  ok('G8.6 2D 只有平面图：不再渲染 MiniPlan 入口',
    gOk(g8miniA) && g8miniA.mode === 'floorplan' && g8miniA.present === false,
    gErr(g8miniA) || show(g8miniA));
  /* 从 3D 用顶部 Tab 切回平面图 */
  const backToPlan = await run(() => {
    const s = window.__design;
    s.viewMode = '2d';
    s.setCanvasMode('floorplan');
    return { ok: true };
  });
  await page.waitForTimeout(400);
  const g8miniB = await run(() => ({ ok: true, mode: window.__design.canvasMode, view: window.__design.viewMode }));
  ok('G8.7 从 3D 切回平面图（canvasMode=floorplan）',
    gOk(backToPlan) && gOk(g8miniB) && g8miniB.mode === 'floorplan' && g8miniB.view === '2d',
    show({ mode: g8miniB && g8miniB.mode, view: g8miniB && g8miniB.view }));
  /* Esc：改为清空选择（不再「回立面」） */
  await run(() => { window.__design.setSelection({ type: 'cabinet', id: window.__design.room.cabinets[0] && window.__design.room.cabinets[0].id }); return { ok: true }; });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  const g8esc = await run(() => ({ ok: true, sel: (window.__design.selection || {}).type }));
  ok('G8.8 平面图下按 Esc → 清空选择（不再回立面）',
    gOk(g8esc) && g8esc.sel === 'wall',
    gErr(g8esc) || show({ sel: g8esc && g8esc.sel }));

  /* LeftPanel 墙列表 */
  const g8d = await run(() => {
    const s = window.__design;
    const rows = [...document.querySelectorAll('[data-wall-row]')].map((el) => el.getAttribute('data-wall-row'));
    return { ok: true, rows, wallIds: (s.room.walls || []).map((w) => w.id), activeIdx: s.room.activeWallIdx };
  });
  ok('G8.9 LeftPanel 墙列表 [data-wall-row] 数量 === wallCount',
    gOk(g8d) && Array.isArray(g8d.rows) && g8d.rows.length === 2 && g8d.rows.length === g8d.wallIds.length,
    gErr(g8d) || show({ rows: g8d && g8d.rows, walls: g8d && g8d.wallIds }));
  const rowClick = await clickSel('[data-wall-row="' + ((g8d && g8d.wallIds && g8d.wallIds[0]) || '') + '"]');
  await page.waitForTimeout(350);
  const g8e = await run(() => {
    const s = window.__design;
    return { ok: true, activeIdx: s.room.activeWallIdx, activeWallId: s.activeWallId, selWallId: s.selection && s.selection.wallId };
  });
  ok('G8.10 点击 LeftPanel 墙行切换 activeWallIdx 到该墙（0）',
    gOk(g8d) && g8d.activeIdx === 1 && rowClick.ok && gOk(g8e) && g8e.activeIdx === 0
      && g8e.activeWallId === (g8d.wallIds[0]),
    (rowClick.ok ? '' : rowClick.err) || show({ before: g8d && g8d.activeIdx, after: g8e && g8e.activeIdx }));

  /* ================= G9 异形语义 = 平面 footprint（M2.2：仅远端两角可圆角） =================
   * M2.1 起 outline 不再裁切立面（renderWallSVG 无 clip-path），立面 pickAt2D 也不按 outline；
   * M2.2 起顶视图删除，圆角改在平面图直接拖柜体 br/bl 角（贴墙侧 tl/tr 必须被拒绝）。 */
  const g9 = await run(async () => {
    const s = window.__design;
    const geo = await import('/src/core/geometry.js');
    const { S } = await import('/src/core/constants.js');
    const rnd = await import('/src/core/render2d.js');
    s.addCanvas();                                   // 干净单墙空间
    const cb = s.createCabinetFromPreset(0);         // 衣柜 1800×2400×600
    if (!cb) return { ok: false, err: 'createCabinetFromPreset(0) 返回 null' };
    /* 远端角 br 允许圆角；贴墙侧 tl/tr 必须被拒绝 */
    const rBr = s.setCabinetCornerRadius(cb.id, 'br', 200);
    const cbNow = s.cabinetById(cb.id);
    const outlineAfterBr = JSON.stringify(cbNow.outline || null);
    const rTl = s.setCabinetCornerRadius(cb.id, 'tl', 120);
    const outlineAfterTl = JSON.stringify(cbNow.outline || null);
    const rTr = s.setCabinetCornerRadius(cb.id, 'tr', 120);
    const outlineAfterTr = JSON.stringify(cbNow.outline || null);
    const corner = cbNow.cornerR ? { ...cbNow.cornerR } : null;
    const bo = rnd.bodyOrigin(cbNow);
    /* 立面：不再裁切 → 无 clip-path；右上角点在立面仍命中 */
    const wallSvg = String(rnd.renderWallSVG(s.wall, s.theme, null, s.styleIdx));
    const hitFaceCorner = rnd.pickAt2D(s.wall, bo.x + (cbNow.w - 5) * S, bo.y + 5 * S);
    /* 平面图：柜体多边形 = 平面轮廓（圆角采样 → >4 顶点） */
    const planSvg = String(rnd.renderFloorplanSVG(s.room, s.theme, null, s.styleIdx, {}));
    const gi = planSvg.indexOf('<g data-cab="' + cb.id + '"');
    const cabGroup = gi < 0 ? '' : planSvg.slice(gi, planSvg.indexOf('</g>', gi));
    const polyM = /<polygon points="([^"]+)"/.exec(cabGroup);
    const polyPts = polyM
      ? polyM[1].trim().split(/\s+/).map((p) => { const [x, y] = p.split(',').map(Number); return { x, y }; })
      : [];
    const polyArea = polyPts.length >= 3 ? Math.abs(polyPts.reduce((acc, p, i) => {
      const q = polyPts[(i + 1) % polyPts.length];
      return acc + p.x * q.y - q.x * p.y;
    }, 0)) / 2 : -1;
    return {
      ok: true,
      cbId: cb.id,
      rBrOk: !!rBr,
      rTlRejected: rTl === null || rTl === undefined,
      rTrRejected: rTr === null || rTr === undefined,
      corner,
      outlineRawLen: Array.isArray(cbNow.outline) ? cbNow.outline.length : -1,
      outlineBrR: Array.isArray(cbNow.outline) && cbNow.outline[2] ? cbNow.outline[2].r : null,
      outlinePts: Array.isArray(cbNow.outline) ? geo.outlinePoints(cbNow.outline).length : -1,
      outlineUnchangedByReject: outlineAfterBr === outlineAfterTl && outlineAfterBr === outlineAfterTr,
      hasClip: wallSvg.indexOf('clip-path') >= 0,
      faceHitId: hitFaceCorner ? hitFaceCorner.id : null,
      planPolyLen: polyPts.length,
      planPolyArea: polyArea,
      wd: cbNow.w * cbNow.d,
    };
  });
  ok('G9.1 setCabinetCornerRadius("br",200) 生效：cornerR.br=200、outline 的 br 顶点带 r',
    gOk(g9) && g9.rBrOk === true && !!g9.corner && g9.corner.br === 200
      && g9.outlineRawLen === 4 && g9.outlineBrR === 200 && g9.outlinePts > 4,
    gErr(g9) || show({ corner: g9 && g9.corner, raw: g9 && g9.outlineRawLen, brR: g9 && g9.outlineBrR }));
  ok('G9.2 renderWallSVG 不含 clip-path（立面裁切语义已撤）',
    gOk(g9) && g9.hasClip === false, gErr(g9) || show({ hasClip: g9 && g9.hasClip }));
  ok('G9.3 立面 pickAt2D 在右上角点仍命中该柜（不再按平面 outline 裁切）',
    gOk(g9) && g9.faceHitId === g9.cbId,
    gErr(g9) || show({ hit: g9 && g9.faceHitId, cb: g9 && g9.cbId }));
  ok('G9.4 renderFloorplanSVG 该柜多边形顶点 > 4（圆角采样的平面轮廓）',
    gOk(g9) && g9.planPolyLen > 4, gErr(g9) || show({ pts: g9 && g9.planPolyLen }));
  ok('G9.5 平面多边形面积 < 柜体 w×d（圆角吃掉角部 footprint）',
    gOk(g9) && g9.planPolyArea > 0 && g9.wd > 0 && g9.planPolyArea < g9.wd,
    gErr(g9) || show({ area: g9 && g9.planPolyArea, wd: g9 && g9.wd }));
  ok('G9.6 M2.2：贴墙侧 tl/tr 圆角必须被拒绝（返回 null 且 cornerR/outline 不变）',
    gOk(g9) && g9.rTlRejected === true && g9.rTrRejected === true
      && g9.corner && g9.corner.tl === 0 && g9.corner.tr === 0 && g9.outlineUnchangedByReject === true,
    gErr(g9) || show({ rTl: g9 && g9.rTlRejected, rTr: g9 && g9.rTrRejected, corner: g9 && g9.corner }));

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
