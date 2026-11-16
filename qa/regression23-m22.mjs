/* =============================================================
 * R23 · 柜立方 M2.2 专项回归（去顶视图 / 墙体吸附闭合 / 平面图圆角 / 柜体贴墙）
 *
 * 覆盖 M2.2 口径变更（≥50 条断言）：
 *  G1  顶视图删除：renderTopViewSVG/topViewViewport 不存在；canvasMode 只剩 elevation|floorplan
 *      （setCanvasMode('top') 归一到 elevation）；顶栏墙面操作区移除、只留 wall-info
 *  G2  导航：MiniPlan 单墙也显示、点击进平面图（单墙允许）、平面图下隐藏；
 *      双击墙回立面；Esc 回立面
 *  G3  平面图直接拖柜体圆角：选中柜体仅 2 个角手柄 [data-cab-corner="br"|"bl"]；
 *      br/bl 可圆角，贴墙侧 tl/tr 必须被拒绝（返回 null 且 cornerR/outline 不变）
 *  G4  墙体整面拖拽 moveWall：无吸附平移 / 起点吸附 / 两端吸附重定角度长度 /
 *      noCommit 不进 undo；moveWallEndpoint 端点吸附（含反向控件）
 *  G5  闭合区域：4 面墙闭合 → renderFloorplanSVG 含 data-loop 填充、面积≈4000×3000；
 *      平面图不再有比例尺/操作提示文字；未闭合 L 形无 data-loop（对照）
 *  G6  柜体贴合墙内表面：平面图里柜体贴墙边 = 墙中心线 + thickness/2（不是中心线），
 *      深度范围 = 柜深；竖向墙上同样成立
 *  G7  3D 圆弧：cabinetPlanOutline(cornerR) 为圆角平面轮廓；带 cornerR 时 3D
 *      挤出壳体（ExtrudeGeometry）网格数增加
 *  G8  全程零 pageerror
 *
 * 运行（dev server 端口 5193，QA_BASE 可覆盖）：
 *   node node_modules/vite/bin/vite.js --port 5193 --host 127.0.0.1
 *   node qa/_runner.mjs qa/regression23-m22.mjs --channel chromium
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

  /* ================= G0 引导 ================= */
  try {
    await page.setViewportSize({ width: 1500, height: 940 });
    await page.goto(BASE + '/?fresh=1', { waitUntil: 'load' });
    await page.waitForTimeout(1800);
    await page.waitForFunction(() => !!window.__design, null, { timeout: 15000 });
  } catch (e) {
    ok('G0.1 页面加载与 window.__design 调试钩子', false,
      '无法加载 ' + BASE + ' 或 __design 未挂载：' + String((e && e.message) || e).slice(0, 160));
    ok('G0.2 初始状态：画布/空间/平面图模式', false, '');
    ok('G8.1 全程零 pageerror', false, errs.slice(0, 3).join(' / '));
    return log;
  }
  ok('G0.1 页面加载与 window.__design 调试钩子', true);
  const g0 = await run(() => {
    const s = window.__design;
    return { ok: true, canvases: s.canvases.length, hasRoom: !!s.room, mode: s.canvasMode, walls: s.room && s.room.walls ? s.room.walls.length : -1 };
  });
  /* v3.7：2D 只剩平面图（立面视图已从界面移除） */
  ok('G0.2 初始状态：画布/空间/平面图模式',
    gOk(g0) && g0.canvases >= 1 && g0.hasRoom && g0.mode === 'floorplan' && g0.walls >= 1,
    gErr(g0) || show(g0));

  /* ================= G1 顶视图删除 + 顶栏精简 ================= */
  const g1 = await run(async () => {
    const s = window.__design;
    const rnd = await import('/src/core/render2d.js');
    const topExport = typeof rnd.renderTopViewSVG;
    const vpExport = typeof rnd.topViewViewport;
    s.addCanvas();                                    // 单墙空间
    const walls0 = s.wallCount;
    const fpRet = s.setCanvasMode('floorplan');       // M2.2：单墙也允许
    const fpMode = s.canvasMode;
    s.setCanvasMode('elevation');
    const topRet = s.setCanvasMode('top');            // 已删除的视图 → 必须归一
    const topMode = s.canvasMode;
    s.addWall();                                      // 多墙 → 顶栏 wall-info
    s.setCanvasMode('elevation');
    return { ok: true, topExport, vpExport, walls0, fpRet, fpMode, topRet, topMode, walls: s.wallCount, mode: s.canvasMode };
  });
  await page.waitForTimeout(500);
  const g1dom = await run(() => ({
    ok: true,
    addWall: !!document.querySelector('[data-role="add-wall"]'),
    modeEl: !!document.querySelector('[data-role="mode-elevation"]'),
    modeFp: !!document.querySelector('[data-role="mode-floorplan"]'),
    modeTop: !!document.querySelector('[data-role="mode-top"]'),
    wallInfo: !!document.querySelector('[data-role="wall-info"]'),
    hasSvg: !!document.querySelector('.canvas-stage svg'),
  }));
  ok('G1.1 顶视图渲染器 renderTopViewSVG 已删除',
    gOk(g1) && g1.topExport === 'undefined', gErr(g1) || show({ type: g1 && g1.topExport }));
  ok('G1.2 顶视图取景 topViewViewport 已删除',
    gOk(g1) && g1.vpExport === 'undefined', gErr(g1) || show({ type: g1 && g1.vpExport }));
  ok('G1.3 setCanvasMode("top") 被归一（canvasMode 只剩 elevation|floorplan）',
    gOk(g1) && g1.topMode === 'elevation' && g1.mode === 'elevation',
    gErr(g1) || show({ ret: g1 && g1.topRet, mode: g1 && g1.topMode }));
  ok('G1.4 顶栏墙面操作区全部移除（add-wall / mode-elevation / mode-floorplan / mode-top）',
    gOk(g1dom) && g1dom.addWall === false && g1dom.modeEl === false
      && g1dom.modeFp === false && g1dom.modeTop === false,
    gErr(g1dom) || show(g1dom));
  ok('G1.5 顶栏保留 [data-role="wall-info"]（多墙时显示墙位）',
    gOk(g1dom) && g1dom.wallInfo === true, gErr(g1dom) || show({ wallInfo: g1dom && g1dom.wallInfo }));
  ok('G1.6 M2.2：单墙也可进入平面图（setCanvasMode 不再拒绝单墙）',
    gOk(g1) && g1.walls0 === 1 && g1.fpRet === 'floorplan' && g1.fpMode === 'floorplan',
    gErr(g1) || show({ walls0: g1 && g1.walls0, ret: g1 && g1.fpRet, mode: g1 && g1.fpMode }));
  ok('G1.7 删除顶视图后 2D 画布 SVG 仍正常渲染',
    gOk(g1dom) && g1dom.hasSvg === true, gErr(g1dom) || show({ hasSvg: g1dom && g1dom.hasSvg }));

  /* ================= G2 导航：MiniPlan / 双击 / Esc ================= */
  const g2pre = await run(() => {
    const s = window.__design;
    s.addCanvas();                                    // 单墙空间
    s.setCanvasMode('elevation');
    return { ok: true, walls: s.wallCount, mode: s.canvasMode };
  });
  await page.waitForTimeout(650);
  const g2a = await run(() => ({
    ok: true,
    mini: !!document.querySelector('[data-role="mini-plan"]'),
    mode: window.__design.canvasMode,
  }));
  const miniClick = await clickSel('[data-role="mini-plan"]');
  await page.waitForTimeout(500);
  const g2b = await run(() => ({
    ok: true,
    mode: window.__design.canvasMode,
    isFloorplan: window.__design.isFloorplan,
    mini: !!document.querySelector('[data-role="mini-plan"]'),
    wallEls: document.querySelectorAll('.canvas-stage [data-wall]').length,
  }));
  /* 双击墙体 → 回立面（用 CTM 把墙中点 mm 映射到屏幕） */
  const wallPt = await run(() => {
    const s = window.__design;
    const w = s.room.walls[0];
    const svg = document.querySelector('.canvas-stage svg');
    if (!w || !svg) return { ok: false, err: '缺少墙或 SVG' };
    const ctm = svg.getScreenCTM && svg.getScreenCTM();
    if (!ctm) return { ok: false, err: 'getScreenCTM 不可用' };
    const a = ((Number(w.angle) || 0) * Math.PI) / 180;
    const mm = { x: (Number(w.x) || 0) + (Number(w.length) || 0) / 2 * Math.cos(a), y: (Number(w.y) || 0) + (Number(w.length) || 0) / 2 * Math.sin(a) };
    const p = new DOMPoint(mm.x, mm.y).matrixTransform(ctm);
    return { ok: true, x: p.x, y: p.y, wallId: w.id };
  });
  let dblOk = false;
  if (gOk(wallPt)) {
    try {
      await page.mouse.dblclick(wallPt.x, wallPt.y);
      dblOk = true;
    } catch (e) { dblOk = false; }
  }
  await page.waitForTimeout(500);
  const g2c = await run(() => ({
    ok: true,
    mode: window.__design.canvasMode,
    view: window.__design.viewMode,
    mini: !!document.querySelector('[data-role="mini-plan"]'),
  }));
  /* Esc：先回平面图，再按 Esc */
  await run(() => { window.__design.setCanvasMode('floorplan'); return { ok: true }; });
  await page.waitForTimeout(450);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(450);
  const g2d = await run(() => ({ ok: true, mode: window.__design.canvasMode, isFloorplan: window.__design.isFloorplan }));
  ok('G2.1 单墙立面也显示 MiniPlan（M2.2：始终显示，含单墙）',
    gOk(g2pre) && gOk(g2a) && g2pre.walls === 1 && g2a.mini === true,
    gErr(g2a) || show({ walls: g2pre && g2pre.walls, mini: g2a && g2a.mini }));
  ok('G2.2 单墙点击 MiniPlan → 进入 floorplan（M2.2：单墙允许）',
    miniClick.ok && gOk(g2b) && g2b.mode === 'floorplan' && g2b.isFloorplan === true,
    (miniClick.ok ? '' : miniClick.err) || show({ mode: g2b && g2b.mode }));
  ok('G2.3 平面图 DOM 出现墙段 [data-wall]（≥1）',
    gOk(g2b) && g2b.wallEls >= 1, gErr(g2b) || show({ walls: g2b && g2b.wallEls }));
  ok('G2.4 平面图模式下 MiniPlan 隐藏',
    gOk(g2b) && g2b.mini === false, gErr(g2b) || show({ mini: g2b && g2b.mini }));
  /* v3.7：立面已移除 —— 双击墙体切 3D；Esc 改成清空选择；MiniPlan 不再出现 */
  ok('G2.5 双击平面图墙体 → 切到 3D 效果',
    dblOk && gOk(g2c) && g2c.view === '3d', gErr(g2c) || show({ view: g2c && g2c.view, mode: g2c && g2c.mode, dbl: dblOk }));
  ok('G2.6 切到 3D 后不再渲染 MiniPlan（2D 专用）',
    gOk(g2c) && g2c.mini === false, gErr(g2c) || show({ mini: g2c && g2c.mini }));
  ok('G2.7 平面图下按 Esc → 清空选择，canvasMode 仍是 floorplan',
    gOk(g2d) && g2d.mode === 'floorplan' && g2d.isFloorplan === true,
    gErr(g2d) || show({ mode: g2d && g2d.mode, fp: g2d && g2d.isFloorplan }));
  ok('G2.8 isFloorplan getter 与 canvasMode 一致（平面图恒为 true）',
    gOk(g2b) && g2b.isFloorplan === true && gOk(g2d) && g2d.isFloorplan === true,
    show({ fp: g2b && g2b.isFloorplan, esc: g2d && g2d.isFloorplan }));

  /* ================= G3 平面图直接拖柜体圆角（仅 br/bl） ================= */
  const g3 = await run(async () => {
    const s = window.__design;
    const rnd = await import('/src/core/render2d.js');
    const geo = await import('/src/core/geometry.js');
    s.addCanvas();
    const cb = s.createCabinetFromPreset(0);          // 衣柜 1800×2400×600
    if (!cb) return { ok: false, err: '柜体创建失败' };
    s.switchActiveWall(0);
    s.setCanvasMode('floorplan');
    const svgNone = String(rnd.renderFloorplanSVG(s.room, s.theme, null, s.styleIdx, {}));
    const svgSel = String(rnd.renderFloorplanSVG(s.room, s.theme, { type: 'cabinet', id: cb.id }, s.styleIdx, {}));
    const corners = [...svgSel.matchAll(/data-cab-corner="([^"]+)"/g)].map((m) => m[1]);
    const undo0 = s._undo.length;
    const brRet = s.setCabinetCornerRadius(cb.id, 'br', 150);
    const afterBr = {
      cornerR: cb.cornerR ? { ...cb.cornerR } : null,
      raw: Array.isArray(cb.outline) ? cb.outline.length : -1,
      brR: Array.isArray(cb.outline) && cb.outline[2] ? cb.outline[2].r : null,
      pts: Array.isArray(cb.outline) ? geo.outlinePoints(cb.outline).length : -1,
      area: Array.isArray(cb.outline) ? geo.outlineArea(cb.outline) : -1,
      wd: cb.w * cb.d,
    };
    const outlineBr = JSON.stringify(cb.outline || null);
    const tlRet = s.setCabinetCornerRadius(cb.id, 'tl', 120);
    const trRet = s.setCabinetCornerRadius(cb.id, 'tr', 120);
    const badRet = s.setCabinetCornerRadius(cb.id, 'xx', 120);
    const afterReject = {
      cornerR: cb.cornerR ? { ...cb.cornerR } : null,
      outlineSame: JSON.stringify(cb.outline || null) === outlineBr,
    };
    const undo1 = s._undo.length;
    s.setCabinetCornerRadius(cb.id, 'bl', 80, { noCommit: true });
    const undo2 = s._undo.length;
    s.setCabinetCornerRadius(cb.id, 'bl', 99999, { noCommit: true });   // 超限夹取
    const clampedBl = cb.cornerR ? cb.cornerR.bl : null;
    s.setSelection({ type: 'cabinet', id: cb.id });
    return {
      ok: true, cbId: cb.id,
      plainCorners: (svgNone.match(/data-cab-corner=/g) || []).length,
      corners,
      brOk: !!brRet,
      tlRet: tlRet === undefined ? 'undefined' : tlRet,
      trRet: trRet === undefined ? 'undefined' : trRet,
      tlRejected: tlRet === null || tlRet === undefined,
      trRejected: trRet === null || trRet === undefined,
      badRejected: badRet === null || badRet === undefined,
      afterBr, afterReject, undo0, undo1, undo2,
      clampedBl, maxR: Math.min(cb.w, cb.d),   /* v3.7：上限 = 短边长度（四分之一圆弧） */
    };
  });
  await page.waitForTimeout(550);
  const g3dom = await run(() => ({
    ok: true,
    mode: window.__design.canvasMode,
    corners: [...document.querySelectorAll('.canvas-stage [data-cab-corner]')].map((el) => el.getAttribute('data-cab-corner')),
    tl: document.querySelectorAll('.canvas-stage [data-cab-corner="tl"]').length,
    tr: document.querySelectorAll('.canvas-stage [data-cab-corner="tr"]').length,
  }));
  ok('G3.1 未选中柜体时平面图无角手柄（对照）',
    gOk(g3) && g3.plainCorners === 0, gErr(g3) || show({ plain: g3 && g3.plainCorners }));
  ok('G3.2 选中柜体时平面图恰好 2 个角手柄，且仅 br/bl（无 tl/tr）',
    gOk(g3) && g3.corners.length === 2 && g3.corners.indexOf('br') >= 0 && g3.corners.indexOf('bl') >= 0
      && g3.corners.indexOf('tl') < 0 && g3.corners.indexOf('tr') < 0,
    gErr(g3) || show({ corners: g3 && g3.corners }));
  ok('G3.3 setCabinetCornerRadius("br",150) 生效：cornerR.br=150、outline 的 br 顶点带 r',
    gOk(g3) && g3.brOk === true && !!g3.afterBr.cornerR && g3.afterBr.cornerR.br === 150
      && g3.afterBr.raw === 4 && g3.afterBr.brR === 150 && g3.afterBr.pts > 4,
    gErr(g3) || show({ cornerR: g3 && g3.afterBr && g3.afterBr.cornerR, raw: g3 && g3.afterBr && g3.afterBr.raw }));
  ok('G3.4 圆角后平面轮廓面积 < 柜体 w×d',
    gOk(g3) && g3.afterBr.area > 0 && g3.afterBr.area < g3.afterBr.wd,
    gErr(g3) || show({ area: g3 && g3.afterBr && g3.afterBr.area, wd: g3 && g3.afterBr && g3.afterBr.wd }));
  ok('G3.5 贴墙侧 tl 圆角必须被拒绝（返回 null、cornerR.tl=0、outline 不变）',
    gOk(g3) && g3.tlRejected === true && g3.afterReject.cornerR.tl === 0 && g3.afterReject.outlineSame === true,
    gErr(g3) || show({ ret: g3 && g3.tlRet, cornerR: g3 && g3.afterReject && g3.afterReject.cornerR }));
  ok('G3.6 贴墙侧 tr 圆角必须被拒绝',
    gOk(g3) && g3.trRejected === true && g3.afterReject.cornerR.tr === 0,
    gErr(g3) || show({ ret: g3 && g3.trRet }));
  ok('G3.7 非法 corner 名（xx）被拒绝、outline 不变',
    gOk(g3) && g3.badRejected === true && g3.afterReject.outlineSame === true,
    gErr(g3) || '非法 corner 未返回 null');
  ok('G3.8 圆角半径超限被夹到短边长度 = 600（四分之一圆弧）',
    gOk(g3) && g3.clampedBl === 600 && g3.maxR === 600,
    gErr(g3) || show({ r: g3 && g3.clampedBl, max: g3 && g3.maxR }));
  ok('G3.9 setCabinetCornerRadius({noCommit:true}) 不进撤销栈',
    gOk(g3) && g3.undo1 === g3.undo2, gErr(g3) || show({ undo1: g3 && g3.undo1, undo2: g3 && g3.undo2 }));
  ok('G3.10 平面图 DOM 恰好 2 个 [data-cab-corner]（br/bl），tl/tr 为 0',
    gOk(g3dom) && g3dom.mode === 'floorplan' && g3dom.corners.length === 2
      && g3dom.corners.indexOf('br') >= 0 && g3dom.corners.indexOf('bl') >= 0
      && g3dom.tl === 0 && g3dom.tr === 0,
    gErr(g3dom) || show(g3dom));

  /* ================= G4 墙体整面拖拽 moveWall + 端点吸附 ================= */
  const g4 = await run(() => {
    const s = window.__design;
    const set = (w, x, y, angle, length) => {
      s.setWallProp(w.id, 'x', x);
      s.setWallProp(w.id, 'y', y);
      s.setWallProp(w.id, 'angle', angle);
      s.setWallProp(w.id, 'length', length);
    };
    s.addCanvas();
    const w1 = s.room.walls[0];
    set(w1, 0, 0, 0, 4200);
    const w1Snap = { x: w1.x, y: w1.y, angle: w1.angle, len: w1.length };
    const w2 = s.addWall();                            // 起点 (4200,0) / 90° / 3000
    /* (a) 无吸附平移 */
    s.moveWall(w2.id, { x: 3700, y: 500 }, { noCommit: true });
    const a = { x: w2.x, y: w2.y, angle: w2.angle, len: w2.length };
    /* (a2) 距最近端点 >220mm（424mm）→ 不吸附 */
    s.moveWall(w2.id, { x: 3900, y: 300 }, { noCommit: true });
    const a2 = { x: w2.x, y: w2.y };
    /* (b) 起点吸附到 w1 终点 (4200,0) */
    s.moveWall(w2.id, { x: 4300, y: 100 }, { noCommit: true });
    const b = { x: w2.x, y: w2.y, angle: w2.angle, len: w2.length };
    /* (b2) moveWallEndpoint 远离端点 → 不吸附（反向控件） */
    s.moveWallEndpoint(w2.id, 'end', { x: 4200, y: 2500 }, { noCommit: true });
    const b2 = { len: w2.length, angle: w2.angle };
    /* 复位 w2 为 (4200,0) 90° 3000 */
    set(w2, 4200, 0, 90, 3000);
    /* (c) 只有终点吸附：w3 水平 3200，终点 (4100,0) 距 w1/w2 终点 100mm */
    const w3 = s.addWall();
    set(w3, 900, 0, 0, 3200);
    s.moveWall(w3.id, { x: 900, y: 0 }, { noCommit: true });
    const rad3 = ((Number(w3.angle) || 0) * Math.PI) / 180;
    const c = {
      x: w3.x, y: w3.y, angle: w3.angle, len: w3.length,
      end: { x: w3.x + w3.length * Math.cos(rad3), y: w3.y + w3.length * Math.sin(rad3) },
    };
    /* (d) 两端都吸附：w4 竖直 3000，拖到 (4200,0) 与 (4200,3000) 附近 */
    const w4 = s.addWall();
    set(w4, 4100, 250, 90, 3000);
    const undo0 = s._undo.length;
    s.moveWall(w4.id, { x: 4140, y: 140 }, { noCommit: true });
    const undo1 = s._undo.length;
    const rad4 = ((Number(w4.angle) || 0) * Math.PI) / 180;
    const d = {
      x: w4.x, y: w4.y, angle: w4.angle, len: w4.length,
      end: { x: w4.x + w4.length * Math.cos(rad4), y: w4.y + w4.length * Math.sin(rad4) },
    };
    /* (e) moveWallEndpoint('end') 吸附到 w2 终点 (4200,3000) */
    s.moveWallEndpoint(w4.id, 'end', { x: 4250, y: 2950 }, { noCommit: true });
    const rad4b = ((Number(w4.angle) || 0) * Math.PI) / 180;
    const e = { end: { x: w4.x + w4.length * Math.cos(rad4b), y: w4.y + w4.length * Math.sin(rad4b) }, angle: w4.angle, len: w4.length };
    /* (f) moveWallEndpoint('start') 吸附到 (4200,0)：w4 先挪成 x=4200 / y=100 / len=2900 */
    set(w4, 4200, 100, 90, 2900);
    s.moveWallEndpoint(w4.id, 'start', { x: 4250, y: 60 }, { noCommit: true });
    const rad4c = ((Number(w4.angle) || 0) * Math.PI) / 180;
    const f = {
      x: w4.x, y: w4.y, angle: w4.angle, len: w4.length,
      end: { x: w4.x + w4.length * Math.cos(rad4c), y: w4.y + w4.length * Math.sin(rad4c) },
    };
    return {
      ok: true, w1Id: w1.id, w2Id: w2.id,
      anchorA: { x: 4200, y: 0 }, anchorB: { x: 4200, y: 3000 },
      w1Snap, a, a2, b, b2, c, d, e, f, undo0, undo1,
    };
  });
  ok('G4.1 moveWall 无吸附平移：起点=目标坐标、角度/长度不变',
    gOk(g4) && g4.a.x === 3700 && g4.a.y === 500 && g4.a.angle === 90 && g4.a.len === 3000,
    gErr(g4) || show({ a: g4 && g4.a }));
  ok('G4.2 moveWall 距最近端点 >200mm 时不吸附（反向控件）',
    gOk(g4) && g4.a2.x === 3900 && g4.a2.y === 300,
    gErr(g4) || show({ a2: g4 && g4.a2 }));
  ok('G4.3 moveWall 起点吸附到其它墙端点（≤1mm）',
    gOk(g4) && Math.hypot(g4.b.x - g4.anchorA.x, g4.b.y - g4.anchorA.y) <= 1
      && g4.b.angle === 90 && g4.b.len === 3000,
    gErr(g4) || show({ b: g4 && g4.b, anchor: g4 && g4.anchorA }));
  ok('G4.4 moveWallEndpoint 远离端点时不吸附（按投影/长度常规处理）',
    gOk(g4) && Math.abs(g4.b2.len - 2500) <= 20 && g4.b2.angle === 90,
    gErr(g4) || show({ b2: g4 && g4.b2 }));
  ok('G4.5 moveWall 只有终点命中时按「起点→吸附点」重定角度/长度',
    gOk(g4) && Math.abs(g4.c.angle - 0) <= 2 && Math.abs(g4.c.len - 3300) <= 5
      && Math.hypot(g4.c.end.x - g4.anchorA.x, g4.c.end.y - g4.anchorA.y) <= 5,
    gErr(g4) || show({ c: g4 && g4.c }));
  ok('G4.6 moveWall 两端都吸附：起点=端点 A、终点=端点 B、按两点重定角度/长度',
    gOk(g4) && Math.hypot(g4.d.x - g4.anchorA.x, g4.d.y - g4.anchorA.y) <= 1
      && g4.d.angle === 90 && Math.abs(g4.d.len - 3000) <= 2
      && Math.hypot(g4.d.end.x - g4.anchorB.x, g4.d.end.y - g4.anchorB.y) <= 2,
    gErr(g4) || show({ d: g4 && g4.d }));
  ok('G4.7 moveWall({noCommit:true}) 不进撤销栈',
    gOk(g4) && g4.undo0 === g4.undo1, gErr(g4) || show({ undo0: g4 && g4.undo0, undo1: g4 && g4.undo1 }));
  ok('G4.8 moveWallEndpoint("end") 端点吸附到其它墙端点（≤2mm）',
    gOk(g4) && Math.hypot(g4.e.end.x - g4.anchorB.x, g4.e.end.y - g4.anchorB.y) <= 2,
    gErr(g4) || show({ end: g4 && g4.e && g4.e.end, anchor: g4 && g4.anchorB }));
  ok('G4.9 moveWallEndpoint("start") 端点吸附：新起点=端点、长度/终点随之更新',
    gOk(g4) && Math.hypot(g4.f.x - g4.anchorA.x, g4.f.y - g4.anchorA.y) <= 2
      && Math.abs(g4.f.len - 3000) <= 2
      && Math.hypot(g4.f.end.x - g4.anchorB.x, g4.f.end.y - g4.anchorB.y) <= 2,
    gErr(g4) || show({ f: g4 && g4.f }));
  ok('G4.10 拖拽墙体不影响其它墙（w1 坐标/角度/长度不变）',
    gOk(g4) && JSON.stringify(g4.w1Snap) === JSON.stringify({ x: 0, y: 0, angle: 0, len: 4200 }),
    gErr(g4) || show({ w1: g4 && g4.w1Snap }));

  /* ================= G5 闭合区域填充 / 无比例尺提示 ================= */
  const g5 = await run(async () => {
    const s = window.__design;
    const rnd = await import('/src/core/render2d.js');
    const geo = await import('/src/core/geometry.js');
    const set = (w, x, y, angle, length) => {
      s.setWallProp(w.id, 'x', x);
      s.setWallProp(w.id, 'y', y);
      s.setWallProp(w.id, 'angle', angle);
      s.setWallProp(w.id, 'length', length);
    };
    s.addCanvas();
    const ws = [s.room.walls[0]];
    ws.push(s.addWall(), s.addWall(), s.addWall());
    set(ws[0], 0, 0, 0, 4000);
    set(ws[1], 4000, 0, 90, 3000);
    set(ws[2], 4000, 3000, 180, 4000);
    set(ws[3], 0, 3000, 270, 3000);
    s.setCanvasMode('floorplan');
    const svg = String(rnd.renderFloorplanSVG(s.room, s.theme, null, s.styleIdx, {}));
    const loopPts = [...svg.matchAll(/data-loop="1"[^>]*points="([^"]+)"/g)].map((m) => m[1]);
    const parsePts = (str) => str.trim().split(/\s+/).map((p) => { const [x, y] = p.split(',').map(Number); return { x, y }; });
    const polyArea = (pts) => (pts.length >= 3 ? Math.abs(pts.reduce((acc, p, i) => {
      const q = pts[(i + 1) % pts.length];
      return acc + p.x * q.y - q.x * p.y;
    }, 0)) / 2 : -1);
    const areas = loopPts.map((p) => polyArea(parsePts(p)));
    const segs = rnd.floorplanSegments(s.room);
    const loopsDirect = typeof geo.findClosedLoops === 'function' ? geo.findClosedLoops(segs) : null;
    const closedRoomId = s.room.id;
    /* 未闭合对照：新画布 L 形（2 面墙） */
    s.addCanvas();
    s.addWall();
    s.setCanvasMode('floorplan');
    const openRoomId = s.room.id;
    const openSvg = String(rnd.renderFloorplanSVG(s.room, s.theme, null, s.styleIdx, {}));
    return {
      ok: true,
      hasLoop: svg.indexOf('data-loop') >= 0,
      loopCount: loopPts.length,
      areas,
      directCount: loopsDirect ? loopsDirect.length : -1,
      directArea: loopsDirect && loopsDirect[0] ? loopsDirect[0].area : -1,
      hasScale: />1 m</.test(svg) || svg.indexOf('1 m</text>') >= 0,
      hasHint: svg.indexOf('双击墙体进入该墙立面') >= 0,
      openHasLoop: openSvg.indexOf('data-loop') >= 0,
      wallsClosed: ws.length === 4,
      closedRoomId,
      openRoomId,
    };
  });
  await page.waitForTimeout(500);
  const g5domClosed = await run((roomId) => {
    const s = window.__design;
    const idx = s.canvases.findIndex((c) => c.id === roomId && (c.walls || []).length === 4);
    if (idx >= 0 && idx !== s.currentCanvas) s.currentCanvas = idx;
    s.setCanvasMode('floorplan');
    return { ok: true, canvases: s.canvases.length, idx };
  }, (gOk(g5) ? g5.closedRoomId : ''));
  await page.waitForTimeout(500);
  const g5dom = await run(() => ({
    ok: true,
    mode: window.__design.canvasMode,
    loops: document.querySelectorAll('.canvas-stage [data-loop]').length,
  }));
  const g5domOpen = await run((roomId) => {
    const s = window.__design;
    const idx = s.canvases.findIndex((c) => c.id === roomId && (c.walls || []).length === 2);
    if (idx >= 0 && idx !== s.currentCanvas) s.currentCanvas = idx;
    s.setCanvasMode('floorplan');
    return { ok: true, idx };
  }, (gOk(g5) ? g5.openRoomId : ''));
  await page.waitForTimeout(500);
  const g5domOpen2 = await run(() => ({
    ok: true,
    loops: document.querySelectorAll('.canvas-stage [data-loop]').length,
  }));
  ok('G5.1 闭合 4 面墙：renderFloorplanSVG 含 data-loop 填充标记',
    gOk(g5) && g5.wallsClosed === true && g5.hasLoop === true,
    gErr(g5) || show({ hasLoop: g5 && g5.hasLoop }));
  ok('G5.2 闭合回路数量 ≥ 1（矩形房间识别为 1 个环）',
    gOk(g5) && g5.loopCount >= 1, gErr(g5) || show({ count: g5 && g5.loopCount }));
  ok('G5.3 回路填充面积 ≈ 4000×3000 = 12,000,000（误差 <2%）',
    gOk(g5) && g5.areas.length >= 1 && Math.abs(g5.areas[0] - 12000000) <= 12000000 * 0.02,
    gErr(g5) || show({ areas: g5 && g5.areas }));
  ok('G5.4 geometry.findClosedLoops：闭合房间返回 1 环、面积 ≈ 12,000,000',
    gOk(g5) && g5.directCount === 1 && Math.abs(g5.directArea - 12000000) <= 12000000 * 0.02,
    gErr(g5) || show({ count: g5 && g5.directCount, area: g5 && g5.directArea }));
  ok('G5.5 平面图 DOM 出现 [data-loop] 闭合区域（≥1）',
    (() => {
      if (!gOk(g5domClosed) || !gOk(g5dom)) return false;
      return g5domClosed.idx >= 0 && g5dom.mode === 'floorplan' && g5dom.loops >= 1;
    })(),
    gErr(g5dom) || show({ idx: g5domClosed && g5domClosed.idx, loops: g5dom && g5dom.loops }));
  ok('G5.6 平面图不再有比例尺文字（不含 ">1 m<"）',
    gOk(g5) && g5.hasScale === false, gErr(g5) || show({ hasScale: g5 && g5.hasScale }));
  ok('G5.7 平面图不再有操作提示文字（不含「双击墙体进入该墙立面」）',
    gOk(g5) && g5.hasHint === false, gErr(g5) || show({ hasHint: g5 && g5.hasHint }));
  ok('G5.8 未闭合 L 形墙：renderFloorplanSVG 不产生 data-loop（对照）',
    gOk(g5) && g5.openHasLoop === false, gErr(g5) || show({ openHasLoop: g5 && g5.openHasLoop }));
  ok('G5.9 未闭合时平面图 DOM 也无 [data-loop]',
    gOk(g5domOpen2) && g5domOpen2.loops === 0,
    gErr(g5domOpen2) || show({ loops: g5domOpen2 && g5domOpen2.loops }));

  /* ================= G6 柜体贴合墙内表面（离墙中心线 thickness/2） ================= */
  const g6 = await run(async () => {
    const s = window.__design;
    const rnd = await import('/src/core/render2d.js');
    s.addCanvas();
    const cb = s.createCabinetFromPreset(0);
    if (!cb) return { ok: false, err: '柜体创建失败' };
    const wall1 = s.room.walls[0];
    const t1 = Number(wall1.thickness) || 120;
    s.setCanvasMode('floorplan');
    const polyOf = (svg, id) => {
      const str = String(svg);
      const gi = str.indexOf('<g data-cab="' + id + '"');
      if (gi < 0) return [];
      const group = str.slice(gi, str.indexOf('</g>', gi));
      const m = /<polygon points="([^"]+)"/.exec(group);
      if (!m) return [];
      return m[1].trim().split(/\s+/).map((p) => { const [x, y] = p.split(',').map(Number); return { x, y }; });
    };
    const areaOf = (pts) => (pts.length >= 3 ? Math.abs(pts.reduce((acc, p, i) => {
      const q = pts[(i + 1) % pts.length];
      return acc + p.x * q.y - q.x * p.y;
    }, 0)) / 2 : -1);
    const p1 = polyOf(rnd.renderFloorplanSVG(s.room, s.theme, null, s.styleIdx, {}), cb.id);
    const ys = p1.map((p) => p.y);
    const xs1 = p1.map((p) => p.x);
    const r1 = { minY: Math.min(...ys), maxY: Math.max(...ys), minX: Math.min(...xs1), maxX: Math.max(...xs1), area: areaOf(p1) };
    /* 竖向墙：w2 从 w1 末端 90° 接出，柜体挪到 w2 */
    const w2 = s.addWall();
    const t2 = Number(w2.thickness) || 120;
    s.moveCabinetInPlan(cb.id, { wallId: w2.id, x: 0 }, { noCommit: true });
    const p2 = polyOf(rnd.renderFloorplanSVG(s.room, s.theme, null, s.styleIdx, {}), cb.id);
    const xs2 = p2.map((p) => p.x);
    const r2 = { minX: Math.min(...xs2), maxX: Math.max(...xs2), area: areaOf(p2), w2x: Number(w2.x) || 0 };
    return {
      ok: true, cbId: cb.id, cbW: cb.w, cbD: cb.d, t1, t2, r1, r2,
    };
  });
  ok('G6.1 水平墙柜体贴墙边 = 墙中心线 + thickness/2（60mm，不是 0）',
    gOk(g6) && Math.abs(g6.r1.minY - g6.t1 / 2) <= 1 && Math.abs(g6.r1.minY) > 10,
    gErr(g6) || show({ minY: g6 && g6.r1 && g6.r1.minY, halfT: g6 && g6.t1 / 2 }));
  ok('G6.2 水平墙柜体深度范围 = 柜深（60 → 60+d）',
    gOk(g6) && Math.abs(g6.r1.maxY - (g6.t1 / 2 + g6.cbD)) <= 2
      && Math.abs((g6.r1.maxY - g6.r1.minY) - g6.cbD) <= 2,
    gErr(g6) || show({ minY: g6 && g6.r1 && g6.r1.minY, maxY: g6 && g6.r1 && g6.r1.maxY, d: g6 && g6.cbD }));
  ok('G6.3 柜体平面 footprint 面积 = w×d（矩形柜）',
    gOk(g6) && Math.abs(g6.r1.area - g6.cbW * g6.cbD) <= g6.cbW * g6.cbD * 0.01,
    gErr(g6) || show({ area: g6 && g6.r1 && g6.r1.area, wd: g6 && g6.cbW * g6.cbD }));
  ok('G6.4 竖向墙柜体贴墙边 = 墙起点 x − thickness/2（4140mm）',
    gOk(g6) && Math.abs(g6.r2.maxX - (g6.r2.w2x - g6.t2 / 2)) <= 1,
    gErr(g6) || show({ maxX: g6 && g6.r2 && g6.r2.maxX, want: g6 && g6.r2 && g6.r2.w2x - g6.t2 / 2 }));
  ok('G6.5 竖向墙柜体深度范围 = 柜深',
    gOk(g6) && Math.abs((g6.r2.maxX - g6.r2.minX) - g6.cbD) <= 2,
    gErr(g6) || show({ minX: g6 && g6.r2 && g6.r2.minX, maxX: g6 && g6.r2 && g6.r2.maxX }));
  ok('G6.6 同一柜体贴不同墙：footprint 面积一致（只平移/旋转，不缩放）',
    gOk(g6) && Math.abs(g6.r1.area - g6.r2.area) <= g6.cbW * g6.cbD * 0.01,
    gErr(g6) || show({ a1: g6 && g6.r1 && g6.r1.area, a2: g6 && g6.r2 && g6.r2.area }));

  /* ================= G7 3D 圆弧：带 cornerR 时 3D 挤出壳体增加 ================= */
  const g7 = await run(async () => {
    const s = window.__design;
    const cab = await import('/src/core/cabinet.js');
    const geo = await import('/src/core/geometry.js');
    s.addCanvas();
    s.setCanvasMode('elevation');
    const cb = s.createCabinetFromPreset(0);
    if (!cb) return { ok: false, err: '柜体创建失败' };
    /* 先无圆角进 3D，记录挤出网格基线 */
    s.viewMode = '3d';
    await new Promise((res) => setTimeout(res, 2600));
    const api0 = window.__three || null;
    const dbg0 = api0 && typeof api0.debug === 'function' ? api0.debug() : null;
    /* 再加圆角：cornerR 变化 → store.wall deep watch 触发 3D 重建 */
    const r = s.setCabinetCornerRadius(cb.id, 'br', 150);
    await new Promise((res) => setTimeout(res, 1800));
    const api1 = window.__three || null;
    const dbg1 = api1 && typeof api1.debug === 'function' ? api1.debug() : null;
    const plan = cab.cabinetPlanOutline(cb);
    const outline = {
      hasRadius: !!r,
      rawLen: plan.length,
      pts: geo.outlinePoints(plan).length,
      area: geo.outlineArea(plan),
      wd: cb.w * cb.d,
    };
    s.viewMode = '2d';
    return {
      ok: true,
      outline,
      hasThree: !!api1,
      dbg0: dbg0 ? { mesh: dbg0.mesh, extrudeMeshes: dbg0.extrudeMeshes, cabs: (dbg0.cabs || []).length } : null,
      dbg1: dbg1 ? { mesh: dbg1.mesh, extrudeMeshes: dbg1.extrudeMeshes, cabs: (dbg1.cabs || []).length } : null,
    };
  });
  ok('G7.1 带 cornerR 的柜体平面轮廓为圆角（3D 挤出形状来源）',
    gOk(g7) && g7.outline.hasRadius === true && g7.outline.rawLen === 4
      && g7.outline.pts > 4 && g7.outline.area < g7.outline.wd,
    gErr(g7) || show(g7 && g7.outline));
  ok('G7.2 3D 场景可用（window.__three 存在、mesh>0、柜体数≥1）',
    gOk(g7) && g7.hasThree === true && !!g7.dbg1 && g7.dbg1.mesh > 0 && g7.dbg1.cabs >= 1,
    gErr(g7) || show(g7 && g7.dbg1));
  ok('G7.3 M2.2 3D 圆弧：设 cornerR 后挤出壳体网格（ExtrudeGeometry）增加',
    gOk(g7) && !!g7.dbg0 && !!g7.dbg1
      && typeof g7.dbg1.extrudeMeshes === 'number'
      && g7.dbg1.extrudeMeshes > (g7.dbg0.extrudeMeshes || 0),
    gErr(g7) || show({ before: g7 && g7.dbg0, after: g7 && g7.dbg1 }));

  /* ================= G9 M2.3：顶部 Tab 切换 + 角手柄尺寸自适应 ================= */
  const g9 = await run(async () => {
    const s = window.__design;
    s.viewMode = '2d';
    s.setCanvasMode('elevation');
    const tabPlan = document.querySelector('[data-role="tab-floorplan"]');
    const tab3d = document.querySelector('[data-role="tab-3d"]');
    let modeAfterTab = null;
    let modeAfterBack = null;
    if (tabPlan) {
      tabPlan.click();
      await new Promise((r) => setTimeout(r, 500));
      modeAfterTab = s.canvasMode;
    }
    if (tab3d) {
      tab3d.click();
      await new Promise((r) => setTimeout(r, 600));
      modeAfterBack = s.viewMode;              // 3D Tab 切的是 viewMode
      tabPlan.click();                         // 再切回平面图
      await new Promise((r) => setTimeout(r, 500));
    }
    s.setCanvasMode('floorplan');
    const cb = s.room.cabinets.find((c) => c.wallId === s.activeWallId) || s.room.cabinets[0];
    if (cb) s.setSelection({ type: 'cabinet', id: cb.id });
    await new Promise((r) => setTimeout(r, 500));
    const readR = () => {
      const el = document.querySelector('[data-cab-corner]');
      return el ? Number(el.getAttribute('r')) : -1;
    };
    s.zoom = 0.2;
    await new Promise((r) => setTimeout(r, 450));
    const rAt20 = readR();
    s.zoom = 1;
    await new Promise((r) => setTimeout(r, 450));
    const rAt100 = readR();
    s.setSelection({ type: 'wall' });
    return { ok: true, tabExists: !!tabPlan && !!tab3d, modeAfterTab, modeAfterBack, rAt20, rAt100 };
  });
  /* v3.7：Tab = 平面图 / 3D 效果（2D 立面已移除） */
  ok('G9.1 顶部 Tab 有「平面图 / 3D 效果」且可双向切换（3D Tab 切的是 viewMode）',
    gOk(g9) && g9.tabExists && g9.modeAfterTab === 'floorplan' && g9.modeAfterBack === '3d',
    gErr(g9) || show(g9));
  ok('G9.2 柜体角手柄尺寸随缩放自适应（小缩放时 r 变大以保持屏幕尺寸，且 20% 时 r≤200）',
    gOk(g9) && g9.rAt20 > 0 && g9.rAt20 <= 200 && g9.rAt100 > 0 && g9.rAt20 >= g9.rAt100,
    gErr(g9) || show({ r20: g9 && g9.rAt20, r100: g9 && g9.rAt100 }));
  /* ================= G8 零 pageerror ================= */
  ok('G8.1 全程零 pageerror', errs.length === 0, errs.slice(0, 3).join(' / '));

  return log;
}
