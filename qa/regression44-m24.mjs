/* =============================================================
 * M24 回归（P1-A）：自动模数 / 体检自动调整 / 自由开孔（圆孔 + 编辑）
 *   3D 适配表现（防水盘 / 散热槽 / 通风孔 / 过管孔）
 *
 * 运行：node qa/_runner.mjs qa/regression44-m24.mjs
 * ============================================================= */
async (page) => {
  const BASE = process.env.QA_BASE || 'http://127.0.0.1:5183';
  const log = [];
  const ok = (m, c, d) => log.push(`${c ? 'PASS' : 'FAIL'} | ${m}${d ? ' | ' + d : ''}`);
  const run = (fn, a) => page.evaluate(fn, a).catch((e) => ({ ok: false, err: String(e).slice(0, 300) }));
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror:' + String((e && e.message) || e).slice(0, 200)));

  await page.setViewportSize({ width: 1500, height: 940 });
  await page.goto(BASE + '/?fresh=1', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__design, null, { timeout: 20000 });
  await page.waitForTimeout(500);

  /* ================= G1 自动模数（520 柜 + 洗碗机） ================= */
  const g1 = await run(() => {
    const s = window.__design;
    s.resetCanvas();
    const w = s.activeWall;
    w.length = 3600; w.height = 2700; s.room.w = 3600; s.room.h = 2700;
    const made = s.applyScene('wardrobe-wall');
    const cb = made[0];
    cb.w = 520; cb.d = 500;
    cb.cells.forEach((c) => { if (Math.abs(c.x + c.w - 600) < 1) c.w -= 80; });
    const fx = s.addFixture('dishwasher', { wallId: w.id, x: 0, y: 2700 - 780, w: 600, h: 780 });
    const before = { w: cb.w, d: cb.d, fxX: fx.x, fxId: fx.id, cabs: made.length };
    const res = s.autoFitFixture(w.id, fx.id);
    const cb2 = s.cabinetById(before.fxId ? cb.id : cb.id) || s.room.cabinets[0];
    const cur = s.findFixture(w.id, fx.id);
    const after = { w: cb2.w, d: cb2.d, fxX: cur && cur.x, changed: res && res.changed, notes: res && res.notes };
    const undoLen1 = s._undo.length;
    const res2 = s.autoFitFixture(w.id, fx.id);
    const undoLen2 = s._undo.length;
    s.undo();
    const cbU = s.room.cabinets[0];
    const fxU = s.findFixture(w.id, fx.id);
    return { ok: true, before, after, noop: res2 && res2.changed === false && undoLen1 === undoLen2,
      undo: { w: cbU.w, d: cbU.d, fxX: fxU && fxU.x } };
  });
  ok('G1.1 520 柜 + 洗碗机 → 自动对齐：柜宽 600 / 柜深 580 / 功能位居中',
    g1.ok && g1.after.changed && g1.after.w === 600 && g1.after.d === 580 && g1.after.fxX === 0,
    JSON.stringify(g1.after));
  ok('G1.2 notes 说明改动项（柜宽 + 柜深）',
    g1.ok && g1.after.notes.length === 2 && g1.after.notes.some((n) => /柜宽/.test(n)) && g1.after.notes.some((n) => /柜深/.test(n)),
    JSON.stringify(g1.after.notes));
  ok('G1.3 已合规再调用 changed=false 且不新增撤销步', g1.ok && g1.noop === true, JSON.stringify({ noop: g1.noop }));
  ok('G1.4 撤销一次回到 520 / 500 原状', g1.ok && g1.undo.w === 520 && g1.undo.d === 500, JSON.stringify(g1.undo));

  /* ================= G2 右栏「对齐模数」按钮 ================= */
  const g2sel = await run(() => {
    const s = window.__design;
    const w = s.activeWall;
    const fx = s.findFixture(w.id, 'fx1');
    if (fx) s.setSelection({ type: 'fixture', wallId: w.id, id: fx.id });
    return { ok: true, fx: !!fx };
  });
  await page.waitForTimeout(450);
  const g2btn = await run(() => ({
    ok: true, has: !!document.querySelector('[data-role="fx-autofit"]'),
    txt: (document.querySelector('[data-role="fx-autofit"]') || {}).textContent || '',
  }));
  ok('G2.1 功能位属性面板出现「对齐模数」按钮', g2btn.ok && g2btn.has && /对齐模数/.test(g2btn.txt), g2btn.txt);
  if (g2btn.has) {
    await page.locator('[data-role="fx-autofit"]').click();
    await page.waitForTimeout(500);
  }
  const g2after = await run(() => {
    const s = window.__design;
    const cb = s.room.cabinets[0];
    const fx = s.findFixture(s.activeWall.id, 'fx1');
    return { ok: true, w: cb.w, d: cb.d, fxX: fx && fx.x };
  });
  ok('G2.2 点按钮 → 柜宽 600 / 柜深 580', g2after.ok && g2after.w === 600 && g2after.d === 580, JSON.stringify(g2after));

  /* ================= G3 体检「自动调整」 ================= */
  await run(() => { window.__design.undo(); });   // 回到 520 / 500 → fx-fit-width 警告
  await page.waitForTimeout(300);
  const g3pre = await run(() => {
    const s = window.__design;
    s.checkVisible = true;
    return { ok: true, n: s.checkReport.issues.filter((i) => i.rule === 'fx-fit-width').length };
  });
  await page.waitForTimeout(500);
  const g3btn = await run(() => ({
    ok: true,
    n: document.querySelectorAll('.ck-item[data-rule="fx-fit-width"] [data-role="check-autofix"]').length,
    items: document.querySelectorAll('.ck-item').length,
  }));
  ok('G3.1 体检的 fx-fit-width 条目带「自动调整」按钮', g3pre.ok && g3pre.n >= 1 && g3btn.ok && g3btn.n >= 1,
    JSON.stringify({ pre: g3pre.n, btn: g3btn.n }));
  if (g3btn.n >= 1) {
    await page.locator('.ck-item[data-rule="fx-fit-width"] [data-role="check-autofix"]').first().click();
    await page.waitForTimeout(550);
  }
  const g3after = await run(() => {
    const s = window.__design;
    return {
      ok: true, w: s.room.cabinets[0].w, d: s.room.cabinets[0].d,
      fitW: s.checkReport.issues.filter((i) => i.rule === 'fx-fit-width').length,
      stillOpen: s.checkVisible === true,
    };
  });
  ok('G3.2 点「自动调整」→ 柜宽 600 且 fx-fit-width 警告消失，弹窗保持打开',
    g3after.ok && g3after.w === 600 && g3after.fitW === 0 && g3after.stillOpen, JSON.stringify(g3after));
  await run(() => { window.__design.checkVisible = false; });

  /* ================= G4 自由开孔：圆孔 + 右栏编辑 ================= */
  const g4seed = await run(() => {
    const s = window.__design;
    s.resetCanvas();
    const w = s.activeWall;
    w.length = 3600; w.height = 2700; s.room.w = 3600; s.room.h = 2700;
    const made = s.applyScene('kitchen-wall');
    const c = s.addCutout(w.id, { shape: 'circle', label: '自留圆孔', x: 600, y: 120, w: 400 });
    s.setSelection({ type: 'wall', wallId: w.id });
    return { ok: true, id: c && c.id, shape: c && c.shape, w: c && c.w, h: c && c.h, r: c && c.r, cabs: made.length };
  });
  ok('G4.1 圆形手挖孔：宽=深=直径 400、r=200',
    g4seed.ok && g4seed.shape === 'circle' && g4seed.w === 400 && g4seed.h === 400 && g4seed.r === 200, JSON.stringify(g4seed));
  await page.waitForTimeout(450);
  const cutRow = page.locator(`[data-cut-row="${g4seed.id}"] .op-row`);
  if (await cutRow.count()) await cutRow.first().click();
  await page.waitForTimeout(300);
  const g4edit = await run(() => ({
    ok: true, edit: !!document.querySelector('[data-cut-edit]'),
    dims: document.querySelectorAll('[data-cut-edit] input.dim, [data-cut-edit] .dim input').length,
    txt: (document.querySelector('.right[data-role]') || document.querySelector('.right') || {}).textContent || '',
  }));
  ok('G4.2 右栏手工孔列表可展开编辑器', g4edit.ok && g4edit.edit, `dims=${g4edit.dims}`);

  const cutIn = page.locator('[data-cut-edit] input.dim, [data-cut-edit] .dim input').first();
  if (await cutIn.count()) {
    await cutIn.click();
    await cutIn.fill('450');
    await cutIn.press('Enter');
    await page.waitForTimeout(400);
  }
  const g4size = await run(() => {
    const s = window.__design;
    const c = (s.activeWall.cutouts || [])[0];
    return { ok: true, w: c.w, h: c.h, r: c.r, shape: c.shape };
  });
  ok('G4.3 改直径 450 → 圆孔宽=深=450、r=225', g4size.ok && g4size.w === 450 && g4size.h === 450 && g4size.r === 225,
    JSON.stringify(g4size));

  await page.locator('[data-cut-edit] .el-radio-button', { hasText: '圆角矩形' }).click();
  await page.waitForTimeout(300);
  const g4rect = await run(() => {
    const c = window.__design.activeWall.cutouts[0];
    return { ok: true, shape: c.shape, w: c.w, h: c.h };
  });
  ok('G4.4 切「圆角矩形」→ shape=rect（尺寸保留）',
    g4rect.ok && g4rect.shape === 'rect' && g4rect.w === 450 && g4rect.h === 450, JSON.stringify(g4rect));
  await page.locator('[data-cut-edit] .el-radio-button', { hasText: '圆形' }).click();
  await page.waitForTimeout(300);
  const g4cir = await run(() => {
    const c = window.__design.activeWall.cutouts[0];
    return { ok: true, shape: c.shape, r: c.r };
  });
  ok('G4.5 切回「圆形」→ shape=circle、r=直径/2', g4cir.ok && g4cir.shape === 'circle' && g4cir.r === 225,
    JSON.stringify(g4cir));

  const g4svg = await run(() => {
    const s = window.__design;
    const planCircle = document.querySelectorAll('circle[data-cut-shape="circle"]').length;
    const planCut = document.querySelectorAll('[data-cutout]').length;
    return { ok: true, planCircle, planCut };
  });
  ok('G4.6 2D 平面图画出圆形手孔（circle[data-cut-shape=circle]）', g4svg.ok && g4svg.planCircle >= 1,
    JSON.stringify(g4svg));

  const g4export = await run(async () => {
    const s = window.__design;
    const m = await import('/src/core/exporters.js');
    const svg = m.buildCounterCutoutSVG(s.room);
    return { ok: true, len: svg.length, hasCircle: /<circle[^>]*data-cut-shape="circle"/.test(svg),
      hasDia: /Ø450/.test(svg), hasCut: /data-cutout=/.test(svg) };
  });
  ok('G4.7 台面开孔图输出圆形孔与 Ø450 标注',
    g4export.ok && g4export.hasCircle && g4export.hasDia && g4export.hasCut, JSON.stringify(g4export));

  /* ================= G5 3D：圆孔台面 + 柜内适配表现 ================= */
  await run(() => { window.__design.viewMode = '3d'; });
  await page.waitForFunction(() => window.__three && window.__three.isReady && window.__three.isReady(), null, { timeout: 30000 });
  await page.waitForFunction(() => {
    const d = window.__three && window.__three.debug && window.__three.debug();
    return d && d.counterHoles >= 3;
  }, null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(400);
  const g5 = await run(() => {
    const d = window.__three.debug();
    return { ok: true, counterMeshes: d.counterMeshes, counterHoles: d.counterHoles, fixtureExtras: d.fixtureExtras, fx: d.fixtureMeshes };
  });
  ok('G5.1 3D 带孔台面含 2 自动孔 + 1 圆形手孔（holes=3）', g5.ok && g5.counterMeshes >= 1 && g5.counterHoles === 3,
    JSON.stringify(g5));
  ok('G5.2 柜内适配表现已生成（防水盘 / 通风孔 / 过管孔 ≥3 个网格）', g5.ok && g5.fixtureExtras >= 3,
    JSON.stringify({ extras: g5.fixtureExtras }));

  ok('G6.1 全流程无 pageerror', errs.length === 0, errs.slice(0, 3).join(' ; '));
  return log;
}
