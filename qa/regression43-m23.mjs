/* =============================================================
 * M23 回归：设置抽屉（语言/货币/长度单位）+ 3D 拖动洞口/功能位吸附
 *          + 光标锚定缩放 + 开门 85% 口径 + 报价/开料单按画布统计
 *
 * 运行：node qa/_runner.mjs qa/regression43-m23.mjs
 * ============================================================= */
async (page) => {
  const BASE = process.env.QA_BASE || 'http://127.0.0.1:5183';
  const log = [];
  const ok = (m, c, d = '') => log.push(`${c ? 'PASS' : 'FAIL'} | ${m}${d ? ' :: ' + d : ''}`);
  const run = (fn, a) => page.evaluate(fn, a).catch((e) => ({ ok: false, err: String(e).slice(0, 300) }));
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror:' + String((e && e.message) || e).slice(0, 220)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console:' + m.text().slice(0, 200)); });

  const ready3d = async () => {
    await page.waitForFunction(() => window.__three && window.__three.isReady && window.__three.isReady(), null, { timeout: 30000 });
    await page.waitForTimeout(850);
  };

  await page.goto(BASE + '/?fresh=1', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__design, null, { timeout: 25000 });
  await page.waitForTimeout(500);
  await page.evaluate(() => { window.__setPref('lang', 'zh'); window.__setPref('currency', 'CNY'); window.__setPref('unit', 'mm'); });
  await page.waitForTimeout(200);

  /* ================= G1 设置按钮 / 抽屉 / 语言 ================= */
  const g1base = await run(() => {
    const btn = document.querySelector('[data-role="btn-settings"]');
    const help = document.querySelector('.topbar button[title="使用说明"]');
    const drawer = document.querySelector('[data-role="settings-drawer"]');
    const dr = drawer ? drawer.getBoundingClientRect() : null;
    const br = btn ? btn.getBoundingClientRect() : null;
    return {
      ok: true,
      hasBtn: !!btn,
      bw: br ? Math.round(br.width) : 0,
      bh: br ? Math.round(br.height) : 0,
      beforeHelp: !!(btn && help && (btn.compareDocumentPosition(help) & Node.DOCUMENT_POSITION_FOLLOWING)),
      drawerOpen: !!dr && dr.height > 40 && getComputedStyle(drawer).display !== 'none',
      hasLang: !!document.querySelector('[data-role="set-lang-zh"]'),
    };
  });
  ok('G1.1 顶栏使用说明左侧有设置按钮（图标按钮 ≥ 28px 可点）',
    g1base.ok && g1base.hasBtn && g1base.beforeHelp && g1base.bw >= 28 && g1base.bh >= 28, JSON.stringify(g1base));
  ok('G1.2 初始抽屉收起', g1base.ok && !g1base.drawerOpen, JSON.stringify(g1base));

  await page.locator('[data-role="btn-settings"]').hover();
  await page.waitForTimeout(420);
  const g1open = await run(() => {
    const d = document.querySelector('[data-role="settings-drawer"]');
    const r = d.getBoundingClientRect();
    const tb = document.querySelector('.topbar').getBoundingClientRect();
    const tr = getComputedStyle(d).transform;
    return {
      ok: true, open: r.height > 40 && Math.abs(r.right - window.innerWidth) < 40,
      belowTopbar: r.top >= tb.bottom - 2, rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
      labels: [...d.querySelectorAll('.sd-row label')].map((x) => x.textContent.trim()),
      trans: tr,
    };
  });
  ok('G1.3 鼠标移入向下展开抽屉（位于顶栏下方）',
    g1open.open && g1open.belowTopbar && g1open.labels.length === 3,
    JSON.stringify(g1open));

  /* 切英文 */
  await page.locator('[data-role="set-lang-en"]').click();
  await page.waitForTimeout(500);
  const g1en = await run(() => ({
    ok: true,
    lang: window.__prefs.lang,
    htmlLang: document.documentElement.lang,
    title: document.title,
    save: (document.querySelector('.actions .btn.primary') || {}).textContent.trim(),
    drawerLabel: [...document.querySelectorAll('[data-role="settings-drawer"] .sd-row label')].map((x) => x.textContent.trim()),
    rightHas: /Wall size|Width|Height/.test((document.querySelector('.right') || {}).textContent || ''),
    hasCnSave: /保存/.test((document.querySelector('.actions .btn.primary') || {}).textContent || ''),
  }));
  ok('G1.4 切英文：html lang / 标题 / 顶栏按钮 / 右栏 / 抽屉标签全部切换',
    g1en.lang === 'en' && g1en.htmlLang === 'en' && /CabiCube/.test(g1en.title)
    && g1en.save === 'Save' && !g1en.hasCnSave && g1en.rightHas && g1en.drawerLabel[0] === 'Language',
    JSON.stringify(g1en));

  /* 英文下打开使用说明：应为英文版（不是中文正文） */
  await page.evaluate(() => { window.__design.helpVisible = true; });
  await page.waitForTimeout(450);
  const g1enHelp = await run(() => {
    const d = document.querySelector('.help-dlg');
    return {
      ok: true,
      secs: d ? [...d.querySelectorAll('.hs h4')].map((x) => x.textContent.trim()) : [],
      hasEn: d ? /Settings/.test(d.textContent) && /Fixtures & Countertop/.test(d.textContent) : false,
      hasZh: d ? /台面按贴地地柜/.test(d.textContent) : false,
    };
  });
  await page.evaluate(() => { window.__design.helpVisible = false; });
  await page.waitForTimeout(700);
  ok('G1.4b 英文模式使用说明切为英文版本',
    g1enHelp.ok && g1enHelp.hasEn && !g1enHelp.hasZh && g1enHelp.secs.includes('Fixtures & Countertop'),
    JSON.stringify(g1enHelp));

  /* 关闭说明遮罩后重新悬停设置按钮再切回中文 */
  await page.locator('[data-role="btn-settings"]').hover();
  await page.waitForTimeout(350);
  await page.locator('[data-role="set-lang-zh"]').click();
  await page.waitForTimeout(450);
  const g1zh = await run(() => ({
    ok: true, lang: window.__prefs.lang,
    save: (document.querySelector('.actions .btn.primary') || {}).textContent.trim(),
    title: document.title,
  }));
  ok('G1.5 切回中文还原', g1zh.lang === 'zh' && g1zh.save === '保存' && /柜立方/.test(g1zh.title), JSON.stringify(g1zh));

  /* 长度单位 cm：顶栏尺寸、输入框显示与提交（写入仍按 mm） */
  await page.locator('[data-role="btn-settings"]').hover();
  await page.waitForTimeout(250);
  await page.locator('[data-role="set-unit-select"]').selectOption('cm');
  await page.waitForTimeout(450);
  const g1unit = await run(() => {
    const s = window.__design;
    s.setSelection({ type: 'wall', wallId: s.activeWallId });
    return {
      ok: true, unit: window.__prefs.unit,
      sizeText: (document.querySelector('[data-role="top-size"]') || {}).textContent,
      unitLabel: (document.querySelector('.right .field .unit') || {}).textContent,
    };
  });
  await page.waitForTimeout(350);
  const g1dim = await run(() => {
    const inp = document.querySelector('.right .props .dim input') || document.querySelector('.right .dim input');
    return { ok: true, value: inp ? inp.value : null, has: !!inp, w: window.__design.wall.w };
  });
  ok('G1.6 长度单位 cm：顶栏与输入框转为 cm、单位标签同步',
    g1unit.unit === 'cm' && g1unit.sizeText === '420 cm × 280 cm' && g1unit.unitLabel === 'cm'
    && g1dim.has && g1dim.value === '420', JSON.stringify({ g1unit, g1dim }));
  const inp = page.locator('.right .props .dim input').first();
  await inp.click();
  await inp.fill('450');
  await inp.press('Enter');
  await page.waitForTimeout(450);
  const g1cmBack = await run(() => ({
    ok: true, w: window.__design.wall.w, val: (document.querySelector('.right .props .dim input') || {}).value,
    unit: window.__design.wall.w === 4500 ? 'mm-backend' : '',
  }));
  ok('G1.7 cm 输入 450 → 工程仍以 mm 存 4500', g1cmBack.ok && g1cmBack.w === 4500 && g1cmBack.val === '450', JSON.stringify(g1cmBack));
  /* 恢复 mm，墙面改回 4200 */
  await page.locator('[data-role="btn-settings"]').hover();
  await page.waitForTimeout(200);
  await page.locator('[data-role="set-unit-select"]').selectOption('mm');
  await page.waitForTimeout(350);
  await page.evaluate(() => { const s = window.__design; s.setWallSize('length', 4200); s.setWallSize('height', 2800); });
  await page.waitForTimeout(250);

  /* 货币 USD：报价弹窗金额与板材单价输入 */
  await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas();
    const cb = s.createCabinetFromPreset(0);
    if (cb) { cb.x = 100; cb.y = 200; }
    s.commit();
    s.openQuote();
  });
  await page.waitForTimeout(600);
  const g1cny = await run(() => ({
    ok: true,
    total: (document.querySelector('.q-total') || {}).textContent,
    price: (document.querySelector('[data-role="board-price-body"] input') || {}).value,
    unit: (document.querySelector('.q-price-unit') || {}).textContent.trim(),
  }));
  await page.evaluate(() => window.__setPref('currency', 'USD'));
  await page.waitForTimeout(500);
  const g1usd = await run(() => ({
    ok: true,
    total: (document.querySelector('.q-total') || {}).textContent,
    price: (document.querySelector('[data-role="board-price-body"] input') || {}).value,
    unit: (document.querySelector('.q-price-unit') || {}).textContent.trim(),
    sym: (document.querySelector('.q-head-sub') || {}).textContent,
  }));
  ok('G1.8 计价货币 USD：报价总额 $、单价输入转 USD、单位符号 $',
    g1cny.ok && /^¥/.test(g1cny.total) && g1cny.unit.includes('¥')
    && /^\$/.test(g1usd.total) && g1usd.unit.includes('$') && g1usd.price === '16.28',
    JSON.stringify({ g1cny, g1usd }));
  /* USD 输入 10 → 存回 CNY 72.46 */
  const pin = page.locator('[data-role="board-price-body"] input');
  await pin.click();
  await pin.fill('10');
  await pin.press('Enter');
  await page.waitForTimeout(450);
  const g1cust = await run(() => ({
    ok: true, prices: window.__design.boardPrices,
    total: (document.querySelector('.q-total') || {}).textContent,
  }));
  ok('G1.9 USD 改价 10 → 工程按 CNY 存 72.46 且报价换算',
    Math.abs((g1cust.prices.particle || 0) - 72.46) < 0.02 && /^\$/.test(g1cust.total), JSON.stringify(g1cust));
  /* 恢复 CNY 并清除自定义价 */
  await page.evaluate(() => {
    window.__setPref('currency', 'CNY');
    const s = window.__design;
    s.resetBoardPrice('particle');
    s.resetBoardPrice('door');
    s.closeQuote();
  });
  await page.waitForTimeout(400);
  const g1reset = await run(() => ({
    ok: true, cur: window.__prefs.currency, prices: window.__design.boardPrices,
    stored: JSON.parse(localStorage.getItem('cabicube.prefs.v1') || '{}'),
  }));
  ok('G1.10 恢复 CNY 且偏好写入本地存储',
    g1reset.cur === 'CNY' && JSON.stringify(g1reset.prices) === '{}' && g1reset.stored.currency === 'CNY',
    JSON.stringify(g1reset));

  /* ================= G2 3D 拖动洞口 + 吸附 ================= */
  await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas();
    s.setWallSize('length', 3600); s.setWallSize('height', 2800);
    const cb = s.createCabinetFromPreset(0);
    if (cb) { cb.x = 1800; cb.y = 1500; }
    s.addOpening('door', { x: 200, w: 900, h: 2100 });
    s.addOpening('window', { x: 500, w: 1000, h: 1200, sill: 800 });
    s.commit();
    s.setSelection({ type: 'wall' });
    s.viewMode = '3d';
  });
  await ready3d();
  const g2pts = await run(() => {
    const s = window.__design, t = window.__three;
    const w = s.activeWallId, wall = s.activeWall;
    const op = wall.openings.find((o) => o.kind === 'door');
    const H = wall.height;
    /* 与拖动算法同深度（墙厚中心 60mm）：屏幕位移 → mm 才严格线性 */
    const from = t.screenOf(w, op.x + op.w / 2, H - (op.sill + op.h / 2), 60);
    /* 目的：左边缘贴柜体左边 1800（多拖 8mm 测试吸附） */
    const to = t.screenOf(w, 1800 + op.w / 2 + 8, H - (op.sill + op.h / 2), 60);
    to.pageY = from.pageY;
    return { ok: true, from, to, op, w, H };
  });
  ok('G2.0 3D 洞口拾取点可得', g2pts.ok && g2pts.from && g2pts.to, JSON.stringify(g2pts).slice(0, 220));
  await page.mouse.move(g2pts.from.pageX, g2pts.from.pageY);
  await page.waitForTimeout(120);
  await page.mouse.down();
  await page.mouse.move(g2pts.from.pageX + 2, g2pts.from.pageY, { steps: 2 });
  await page.waitForTimeout(120);
  /* 用拖动算法同一把 mm/px 尺子算位移：raw x 落到 1808（柜体边 1800 外 8mm）→ 应吸附 1800 */
  const g2sc = await run(() => window.__three.dragInfo());
  const g2px = g2sc && g2sc.kind === 'opening'
    ? (1808 - 200) / g2sc.mmPerPxX * (g2sc.signX || 1)
    : 0;
  await page.mouse.move(g2pts.from.pageX + g2px, g2pts.from.pageY, { steps: 10 });
  await page.waitForTimeout(180);
  await page.mouse.up();
  await page.waitForTimeout(600);
  const g2after = await run(() => {
    const s = window.__design;
    const op = s.activeWall.openings.find((o) => o.kind === 'door');
    return { ok: true, sel: s.selection, op };
  });
  ok('G2.1 3D 拖门洞沿墙移动并吸附柜体左边 x=1800',
    g2after.ok && g2after.sel.type === 'opening' && g2after.op.x === 1800 && g2after.op.w === 900,
    JSON.stringify(g2after));

  /* 窗洞竖向拖：窗台吸附柜顶离地高 1300（2800-1500） */
  const g2win = await run(() => {
    const s = window.__design, t = window.__three;
    const wall = s.activeWall;
    const win = wall.openings.find((o) => o.kind === 'window');
    const H = wall.height;
    const from = t.screenOf(wall.id, win.x + win.w / 2, H - (win.sill + win.h / 2), 60);
    const to = t.screenOf(wall.id, win.x + win.w / 2, H - (1308 + win.h / 2), 60);
    to.pageX = from.pageX;
    return { ok: true, from, to, win };
  });
  await page.mouse.move(g2win.from.pageX, g2win.from.pageY);
  await page.waitForTimeout(120);
  await page.mouse.down();
  await page.mouse.move(g2win.from.pageX, g2win.from.pageY - 2, { steps: 2 });
  await page.waitForTimeout(120);
  const g2wsc = await run(() => window.__three.dragInfo());
  /* 目标窗台 1308（柜顶离地 1300 外 8mm）→ 应吸附 1300；dy_mm = 原 sill - 新 sill */
  const g2wpx = g2wsc && g2wsc.kind === 'opening'
    ? (800 - 1308) / (g2wsc.mmPerPxY * (g2wsc.signY || 1))
    : 0;
  await page.mouse.move(g2win.from.pageX, g2win.from.pageY + g2wpx, { steps: 10 });
  await page.waitForTimeout(180);
  await page.mouse.up();
  await page.waitForTimeout(600);
  const g2winAfter = await run(() => {
    const s = window.__design;
    const win = s.activeWall.openings.find((o) => o.kind === 'window');
    return { ok: true, win, sel: s.selection };
  });
  ok('G2.2 3D 窗洞竖向拖动改窗台高并吸附柜顶 1300',
    g2winAfter.ok && g2winAfter.sel.type === 'opening' && g2winAfter.win.sill === 1300,
    JSON.stringify(g2winAfter));

  /* ================= G3 3D 拖动功能位 + 吸附 ================= */
  await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas();
    s.setWallSize('length', 3600); s.setWallSize('height', 2800);
    const cb = s.createCabinetFromPreset(0);
    if (cb) { cb.x = 1800; cb.y = 1500; }
    s.addFixture('hood-wall', { wallId: s.activeWallId, x: 600, y: 300 });
    s.commit();
    s.viewMode = '3d';
  });
  await page.waitForTimeout(700);
  const g3pts = await run(() => {
    const s = window.__design, t = window.__three;
    const wall = s.activeWall;
    const fx = wall.fixtures[0];
    /* 与功能位拖动算法同深度（35mm，0.35 世界单位） */
    const from = t.screenOf(wall.id, fx.x + fx.w / 2, fx.y + fx.h / 2, 35);
    /* 目的：左边缘贴柜体左边 1800（多拖 8mm） */
    const to = t.screenOf(wall.id, 1800 + fx.w / 2 + 8, fx.y + fx.h / 2, 35);
    to.pageY = from.pageY;
    return { ok: true, from, to, fx };
  });
  await page.mouse.move(g3pts.from.pageX, g3pts.from.pageY);
  await page.waitForTimeout(120);
  await page.mouse.down();
  await page.mouse.move(g3pts.from.pageX + 2, g3pts.from.pageY, { steps: 2 });
  await page.waitForTimeout(120);
  const g3sc = await run(() => window.__three.dragInfo());
  /* 目标 raw x = 1808（柜体左边 1800 外 8mm）→ 应吸附 1800 */
  const g3px = g3sc && g3sc.kind === 'fixture'
    ? (1808 - 600) / g3sc.mmPerPxX * (g3sc.signX || 1) * (g3sc.side || 1)
    : 0;
  await page.mouse.move(g3pts.from.pageX + g3px, g3pts.from.pageY, { steps: 10 });
  await page.waitForTimeout(180);
  await page.mouse.up();
  await page.waitForTimeout(600);
  const g3after = await run(() => {
    const s = window.__design;
    return { ok: true, sel: s.selection, fx: s.activeWall.fixtures[0] };
  });
  ok('G3.1 3D 拖烟机位沿墙移动并吸附柜体左边 x=1800',
    g3after.ok && g3after.sel.type === 'fixture' && g3after.fx.x === 1800 && g3after.fx.y === 300,
    JSON.stringify(g3after));

  /* ================= G4 光标锚定缩放（3D + 2D） ================= */
  const g4base = await run(() => {
    const s = window.__design, t = window.__three;
    const w = s.activeWallId;
    const p = t.screenOf(w, 3000, 500, 0);
    return { ok: true, p, dist: t.debug().dist, zoom: s.zoom };
  });
  await page.mouse.move(g4base.p.pageX, g4base.p.pageY);
  await page.mouse.wheel(0, -300);
  await page.waitForTimeout(450);
  const g4after = await run(() => {
    const s = window.__design, t = window.__three;
    const p = t.screenOf(s.activeWallId, 3000, 500, 0);
    return { ok: true, p, dist: t.debug().dist };
  });
  const g4dx = g4after.ok ? g4after.p.pageX - g4base.p.pageX : 999;
  const g4dy = g4after.ok ? g4after.p.pageY - g4base.p.pageY : 999;
  ok('G4.1 3D 滚轮缩放以光标为中心（同一墙面点屏幕漂移 ≤ 2px，距离改变）',
    g4base.ok && g4after.ok && Math.abs(g4dx) <= 2 && Math.abs(g4dy) <= 2 && g4after.dist < g4base.dist - 0.5,
    JSON.stringify({ dx: +g4dx.toFixed(2), dy: +g4dy.toFixed(2), before: g4base.dist, after: g4after.dist }));

  await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas();
    s.createCabinetFromPreset(0);
    s.setCanvasMode('floorplan');
    s.viewMode = '2d';
  });
  await page.waitForTimeout(700);
  const g4d = await run(() => {
    const el = document.querySelector('.canvas-stage [data-cab]');
    const r = el.getBoundingClientRect();
    return { ok: true, x: r.left + r.width / 2, y: r.top + r.height / 2, zoom: window.__design.zoom };
  });
  await page.mouse.move(g4d.x, g4d.y);
  await page.mouse.wheel(0, -300);
  await page.waitForTimeout(450);
  const g4dAfter = await run(() => {
    const el = document.querySelector('.canvas-stage [data-cab]');
    const r = el.getBoundingClientRect();
    return { ok: true, x: r.left + r.width / 2, y: r.top + r.height / 2, zoom: window.__design.zoom };
  });
  const d2x = g4dAfter.ok ? g4dAfter.x - g4d.x : 999;
  const d2y = g4dAfter.ok ? g4dAfter.y - g4d.y : 999;
  ok('G4.2 2D 滚轮缩放以光标为中心（柜体中心不动 ≤ 2px）',
    g4d.ok && g4dAfter.ok && Math.abs(d2x) <= 2 && Math.abs(d2y) <= 2 && g4dAfter.zoom > g4d.zoom,
    JSON.stringify({ dx: +d2x.toFixed(2), dy: +d2y.toFixed(2), before: g4d.zoom, after: g4dAfter.zoom }));

  /* ================= G5 开门 100% = 原 85% ================= */
  await page.evaluate(() => {
    const s = window.__design;
    s.viewMode = '2d';
    s.resetCanvas();
    s.createCabinetFromPreset(0);
    s.setDoorOpen(0);
    s.viewMode = '3d';
  });
  await ready3d();
  await page.evaluate(() => window.__design.setDoorOpen(1));
  /* 用 rAF 帧推进等待（无头浏览器空闲时可能暂停 BeginFrame，固定 timeout 会误判） */
  await page.evaluate(() => new Promise((res) => {
    let n = 0;
    const tick = () => { if (++n >= 36) res(); else requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }));
  const g5 = await run(() => {
    const d = window.__three.debug();
    return { ok: true, angle: d.doorAngle, target: d.doorTarget, drawerZ: d.drawerZ, inv: window.__three.drawerInfo(), frames: d.frames, cur: d.doorCur, rebuilds: d.rebuilds, doorOpen: window.__design.doorOpen, view: window.__design.viewMode };
  });
  ok('G5.1 开门 100% 对应角度 ≈1.4875 rad（原最大角 85%）',
    g5.ok && g5.angle > 1.42 && g5.angle < 1.56 && g5.target === 1,
    JSON.stringify([g5.angle, g5.target, g5.frames, g5.cur, g5.rebuilds, g5.doorOpen, g5.view]));
  ok('G5.2 开门 100% 抽屉仍全行程抽出',
    g5.ok && g5.inv && g5.inv.length > 0 && g5.inv.every((x) => Math.abs(x.z - x.travel) <= 0.08),
    JSON.stringify(g5.inv && g5.inv.map((x) => [x.z, x.travel])));
  await page.evaluate(() => window.__design.setDoorOpen(0));

  /* ================= G6 报价 / 开料单按画布统计 ================= */
  const g6 = await run(() => {
    const s = window.__design;
    s.resetCanvas();
    s.renameCanvas(0, '方案A');
    const c1 = s.createCabinetFromPreset(0);
    if (c1) { c1.x = 100; c1.y = 100; }
    const one = s.bom.parts.length;
    s.addWall();                       /* 同一画布第 2 面墙（活动墙） */
    const c2 = s.createCabinetFromPreset(0);
    if (c2) { c2.x = 100; c2.y = 100; }
    s.commit();
    const parts2wall = s.bom.parts.length;
    const byCab2 = s.bom.byCab.length;
    s.selectWall(s.room.walls[0].id);  /* 切到另一面墙 */
    const partsAfterWallSwitch = s.bom.parts.length;
    const byCabAfter = s.bom.byCab.length;
    /* 第 3 面空墙：活动墙无柜体也应允许报价（画布有柜体） */
    s.addWall();
    const activeWallCabs = s.wall.cabinets.length;
    s.openQuote();
    return { ok: true, one, parts2wall, byCab2, partsAfterWallSwitch, byCabAfter, activeWallCabs, name: s.room.name, walls: s.room.walls.length, cabs: s.room.cabinets.length };
  });
  await page.waitForTimeout(600);
  const g6q = await run(() => ({
    ok: true,
    visible: !!window.__design.quoteVisible,
    sub: (document.querySelector('.q-head-sub') || {}).textContent,
  }));
  ok('G6.1 开料单按整张画布统计（2 面墙都计入），切换活动墙统计不变',
    g6.ok && g6.parts2wall === g6.one * 2 && g6.byCab2 === 2 && g6.partsAfterWallSwitch === g6.parts2wall && g6.byCabAfter === 2,
    JSON.stringify(g6));
  ok('G6.2 活动墙为空时仍可报价，弹窗标题显示画布名 + 全画布柜数',
    g6.ok && g6.activeWallCabs === 0 && g6q.ok && g6q.visible && g6q.sub === '方案A · 2 组柜体',
    JSON.stringify({ g6, g6q }));
  await page.evaluate(() => { window.__design.closeQuote(); });
  await page.waitForTimeout(300);

  const g6b = await run(() => {
    const s = window.__design;
    s.addCanvas();                     /* 新画布（活动）：默认空 */
    const cb = s.createCabinetFromPreset(0);
    s.commit();
    const b = s.bom;
    s.openQuote();
    return { ok: true, canvasName: s.room.name, byCab: b.byCab.length, parts: b.parts.length, one: 0 };
  });
  await page.waitForTimeout(500);
  const g6bq = await run(() => ({
    ok: true, sub: (document.querySelector('.q-head-sub') || {}).textContent, vis: window.__design.quoteVisible,
  }));
  ok('G6.3 切换到另一张画布：开料单与报价只统计新画布（1 组柜体）',
    g6b.ok && g6b.byCab === 1 && g6bq.ok && g6bq.vis && /1 组柜体$/.test(g6bq.sub || '') && !/方案A/.test(g6bq.sub || ''),
    JSON.stringify({ g6b, g6bq }));
  await page.evaluate(() => {
    const s = window.__design;
    s.closeQuote();
    s.switchCanvas(0);
  });
  await page.waitForTimeout(400);
  const g6back = await run(() => ({ ok: true, name: window.__design.room.name, cabs: window.__design.bom.byCab.length }));
  ok('G6.4 切回原画布恢复 2 组柜体统计', g6back.ok && g6back.name === '方案A' && g6back.cabs === 2, JSON.stringify(g6back));

  /* 收尾恢复默认偏好 */
  await page.evaluate(() => {
    window.__setPref('lang', 'zh'); window.__setPref('currency', 'CNY'); window.__setPref('unit', 'mm');
    window.__design.resetCanvas();
  });
  ok('G7.9 页面无运行时异常', errs.length === 0, errs.join(' | '));
  return log;
}
