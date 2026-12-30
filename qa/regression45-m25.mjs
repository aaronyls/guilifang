/* =============================================================
 * M25 回归（P1-B）：水电点位图例 / 台面参数与高低台 / 场景扩展
 *   G1 水电点位：添加 / 右栏属性改高 / 平面图沿墙拖动 / 点位图 / 方案包
 *   G2 台面参数：圆角 R / 后挡水 / 贴地柜台面抬高 → 自动分段（高低台）
 *   G3 场景：8 个场景卡；厨房蒸烤选项 → 电器柜 + 蒸烤箱；餐边水吧；浴室柜
 *
 * 运行：node qa/_runner.mjs qa/regression45-m25.mjs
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

  /* ================= G1 水电点位图例 ================= */
  await run(() => {
    const s = window.__design;
    s.resetCanvas();
    const w = s.activeWall;
    w.length = 3600; w.height = 2700; s.room.w = 3600; s.room.h = 2700;
    s.setSelection({ type: 'wall', wallId: w.id });
  });
  await page.waitForTimeout(450);
  const g1pre = await run(() => ({
    ok: true,
    hasSec: !!document.querySelector('[data-role="point-section"]'),
    hasAdd: !!document.querySelector('[data-role="add-point"]'),
  }));
  ok('G1.1 墙面属性有「水电点位」区与添加按钮', g1pre.ok && g1pre.hasSec && g1pre.hasAdd, JSON.stringify(g1pre));
  await page.locator('[data-role="add-point"]').click();
  await page.waitForTimeout(400);
  const g1add = await run(() => {
    const s = window.__design;
    const w = s.activeWall;
    const p = (w.points || [])[0];
    return { ok: true, n: (w.points || []).length, type: p && p.type, x: p && p.x, h: p && p.h, side: p && p.side,
      sel: s.selection && s.selection.type, rows: document.querySelectorAll('[data-point-row]').length };
  });
  ok('G1.2 添加后落库 1 个点位（默认 10A 插座 / 墙中 x=1800 / 离地 300），并选中',
    g1add.ok && g1add.n === 1 && g1add.type === 'socket10' && g1add.x === 1800 && g1add.h === 300 && g1add.sel === 'point',
    JSON.stringify(g1add));
  await page.waitForTimeout(350);
  const g1panel = await run(() => ({
    ok: true,
    hasX: !!document.querySelector('[data-role="point-x"]'),
    hasH: !!document.querySelector('[data-role="point-h"]'),
  }));
  ok('G1.3 选中点位 → 属性面板出现沿墙 X / 离地高', g1panel.ok && g1panel.hasX && g1panel.hasH,
    JSON.stringify(g1panel));
  const hIn = page.locator('[data-role="point-h"] input').first();
  await hIn.click();
  await hIn.fill('500');
  await hIn.press('Enter');
  await page.waitForTimeout(400);
  const g1h = await run(() => {
    const s = window.__design;
    s.updatePoint(s.activeWall.id, s.activeWall.points[0].id, { type: 'gas' });
    const p = s.activeWall.points[0];
    return { ok: true, h: p.h, type: p.type };
  });
  ok('G1.4 改离地高 500 → 落库；改类型燃气阀生效', g1h.ok && g1h.h === 500 && g1h.type === 'gas', JSON.stringify(g1h));
  await run(() => { const s = window.__design; s.setSelection({ type: 'wall', wallId: s.activeWall.id }); });
  await page.waitForTimeout(400);
  const g1rows = await run(() => ({ ok: true, rows: document.querySelectorAll('[data-point-row]').length }));
  ok('G1.4b 墙面属性列出已有点位（1 行）', g1rows.ok && g1rows.rows === 1, JSON.stringify(g1rows));
  await page.waitForTimeout(200);

  /* 平面图点位符号 + 沿墙拖动 */
  const g1dot = await run(() => ({
    ok: true, dots: document.querySelectorAll('[data-point]').length,
  }));
  ok('G1.5 平面图画出了点位符号', g1dot.ok && g1dot.dots === 1, JSON.stringify(g1dot));
  const dotBox = await page.locator('[data-point]').first().boundingBox();
  let dragOk = false; let dragX = 0;
  if (dotBox) {
    const cx = dotBox.x + dotBox.width / 2;
    const cy = dotBox.y + dotBox.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 70, cy, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(450);
    const g1drag = await run(() => ({ ok: true, x: window.__design.activeWall.points[0].x }));
    dragX = g1drag.x;
    dragOk = g1drag.ok && g1drag.x > 1900;
  }
  ok('G1.6 平面图沿墙拖动点位 → x 跟着变大且吸附取整', dragOk && dragX % 10 === 0, `x=${dragX}`);

  const g1svg = await run(async () => {
    const s = window.__design;
    const ex = await import('/src/core/exporters.js');
    const svg = ex.buildUtilityPointsSVG(s.room, { title: '测试' });
    return { ok: true, hasNo: /data-point-no="P1"/.test(svg), hasCirc: /<circle/.test(svg),
      hasTable: /点位表/.test(svg), hasH: /离地 500/.test(svg), len: svg.length };
  });
  ok('G1.7 水电点位图：点位编号 / 符号 / 离地高 / 点位表',
    g1svg.ok && g1svg.hasNo && g1svg.hasCirc && g1svg.hasTable && g1svg.hasH, JSON.stringify(g1svg));

  const g1pack = await run(async () => {
    const s = window.__design;
    const m = await import('/src/core/designerPack.js');
    const r = await m.buildDesignerPackHTML(s);
    return { ok: true, has: /水电点位图/.test(r.html) && /data-role="utility-points"/.test(r.html) && /data-point-no/.test(r.html) };
  });
  ok('G1.8 方案包内嵌水电点位图', g1pack.ok && g1pack.has === true, JSON.stringify(g1pack));

  const g1persist = await run(async () => {
    const s = window.__design;
    const ex = await import('/src/core/exporters.js');
    const p = await import('/src/core/persist.js');
    const raw = ex.buildProjectJSON(s);
    const back = p.normalizeProject(JSON.parse(raw));
    const w = back.ok ? back.data.canvases[s.currentCanvas].walls[0] : null;
    return { ok: true, n: w ? (w.points || []).length : -1, type: w && w.points[0] && w.points[0].type, h: w && w.points[0] && w.points[0].h };
  });
  ok('G1.9 工程 JSON 往返保留点位（SCHEMA 3）', g1persist.ok && g1persist.n === 1 && g1persist.type === 'gas' && g1persist.h === 500,
    JSON.stringify(g1persist));

  /* ================= G2 台面参数 + 高低台 ================= */
  const g2seed = await run(() => {
    const s = window.__design;
    s.resetCanvas();
    const w = s.activeWall;
    w.length = 3600; w.height = 2700; s.room.w = 3600; s.room.h = 2700;
    const made = s.applyScene('kitchen-wall');
    const c0 = made[0];
    s.setSelection({ type: 'cabinet', id: c0.id });
    return { ok: true, id: c0.id, w: c0.w, y: c0.y, h: c0.h, runs: s.counterRunsOf(w.id).length };
  });
  ok('G2.0 种子：厨房场景 1 段台面，选中首地柜', g2seed.ok && g2seed.runs === 1 && g2seed.h === 820, JSON.stringify(g2seed));
  await page.waitForTimeout(450);
  const g2btn = await run(() => ({ ok: true, has: !!document.querySelector('[data-role="counter-bump"]'),
    b20: !!document.querySelector('[data-role="bump-plus20"]'), b60: !!document.querySelector('[data-role="bump-plus60"]') }));
  ok('G2.1 贴地地柜属性出现「台面抬高」快捷（+20 / +60）', g2btn.ok && g2btn.has && g2btn.b20 && g2btn.b60, JSON.stringify(g2btn));
  await page.locator('[data-role="bump-plus60"]').click();
  await page.waitForTimeout(450);
  const g2after = await run(() => {
    const s = window.__design;
    const w = s.activeWall;
    const cb = s.room.cabinets.find((c) => c.name === '地柜');
    const runs = s.counterRunsOf(w.id);
    return { ok: true, y: cb.y, h: cb.h, bottom: cb.y + cb.h, runs: runs.length,
      tops: runs.map((r) => Math.round((w.height || 2700) - r.topY)) };
  });
  ok('G2.2 抬高 +60 → 柜高 880、底仍贴地 2700', g2after.ok && g2after.h === 880 && g2after.y === 1820 && g2after.bottom === 2700,
    JSON.stringify(g2after));
  ok('G2.3 台面自动分段成高低台（2 段，抬高段完成面 900）',
    g2after.ok && g2after.runs === 2 && g2after.tops.includes(900) && g2after.tops.includes(840), JSON.stringify(g2after.tops));
  await run(() => { window.__design.undo(); });
  await page.waitForTimeout(350);
  const g2undo = await run(() => {
    const s = window.__design;
    const cb = s.room.cabinets.find((c) => c.name === '地柜');
    return { ok: true, h: cb.h, runs: s.counterRunsOf(s.activeWall.id).length };
  });
  ok('G2.4 撤销 → 柜高回 820、台面回 1 段', g2undo.ok && g2undo.h === 820 && g2undo.runs === 1, JSON.stringify(g2undo));

  await run(() => { const s = window.__design; s.setSelection({ type: 'wall', wallId: s.activeWall.id }); });
  await page.waitForTimeout(450);
  const cIn = page.locator('[data-role="counter-corner"] input').first();
  if (await cIn.count()) {
    await cIn.click(); await cIn.fill('80'); await cIn.press('Enter');
    await page.waitForTimeout(350);
  }
  const bIn = page.locator('[data-role="counter-back"] input').first();
  if (await bIn.count()) {
    await bIn.click(); await bIn.fill('45'); await bIn.press('Enter');
    await page.waitForTimeout(350);
  }
  const g2cfg = await run(() => {
    const s = window.__design;
    const c = s.activeWall.counter;
    return { ok: true, cornerR: c.cornerR, back: c.back, overhang: c.overhang, front: c.front };
  });
  ok('G2.5 台面圆角 R=80 / 后挡水 45 落库', g2cfg.ok && g2cfg.cornerR === 80 && g2cfg.back === 45, JSON.stringify(g2cfg));

  /* 3D 圆角台面渲染不报错 */
  await run(() => { window.__design.viewMode = '3d'; });
  await page.waitForFunction(() => window.__three && window.__three.isReady && window.__three.isReady(), null, { timeout: 30000 });
  await page.waitForTimeout(700);
  const g2d = await run(() => {
    const d = window.__three.debug();
    return { ok: true, counterMeshes: d.counterMeshes, holes: d.counterHoles };
  });
  ok('G2.6 3D 圆角台面照常挤出（counterMeshes ≥ 1）', g2d.ok && g2d.counterMeshes >= 1, JSON.stringify(g2d));
  await run(() => { window.__design.viewMode = '2d'; });
  await page.waitForTimeout(400);

  /* ================= G3 场景扩展 ================= */
  await run(() => {
    const s = window.__design;
    s.resetCanvas();
    const w = s.activeWall;
    w.length = 3600; w.height = 2700; s.room.w = 3600; s.room.h = 2700;
  });
  await page.waitForTimeout(400);
  await page.locator('.preset-tabs .pt-tab', { hasText: '场景' }).click();
  await page.waitForTimeout(350);
  const g3cards = await run(() => ({
    ok: true,
    names: [...document.querySelectorAll('.scene-card')].map((b) => b.textContent.trim()),
    hasOpts: !!document.querySelector('[data-role="scene-opts"]'),
    optSteam: !!document.querySelector('[data-role="scene-opt-steam"]'),
  }));
  ok('G3.1 场景 Tab：8 个场景（含餐边水吧 / 浴室柜）+ 厨房可选件勾选',
    g3cards.ok && g3cards.names.length === 8 && g3cards.names.includes('餐边水吧') && g3cards.names.includes('浴室柜')
    && g3cards.hasOpts && g3cards.optSteam, g3cards.names.join('/'));

  /* 勾选蒸烤箱 → 整面橱柜多一段电器柜 + 蒸烤箱功能位 */
  await page.locator('[data-role="scene-opt-steam"]').click();
  await page.waitForTimeout(200);
  await page.locator('.scene-card', { hasText: '整面橱柜' }).click();
  await page.waitForTimeout(700);
  const g3k = await run(() => {
    const s = window.__design;
    const w = s.activeWall;
    const tall = s.room.cabinets.filter((c) => c.name === '电器柜');
    const fx = (w.fixtures || []).find((f) => f.kind === 'steam-oven');
    return { ok: true, cabs: s.room.cabinets.length, tall: tall.length,
      tallY: tall[0] && tall[0].y, tallH: tall[0] && tall[0].h, tallD: tall[0] && tall[0].d,
      fx: !!fx, fxY: fx && fx.y, fxInside: !!(fx && tall[0] && fx.y >= tall[0].y && fx.y + fx.h <= tall[0].y + tall[0].h) };
  });
  ok('G3.2 勾选蒸烤箱 → 13 柜（12 + 电器柜），蒸烤箱嵌在电器柜内',
    g3k.ok && g3k.cabs === 13 && g3k.tall === 1 && g3k.tallH === 720 && g3k.tallD === 600 && g3k.fx && g3k.fxInside,
    JSON.stringify(g3k));
  const g3kchk = await run(() => {
    const s = window.__design;
    s.checkVisible = false;
    const rep = s.checkReport.issues.filter((i) => i.rule.startsWith('fx-'));
    return { ok: true, rules: [...new Set(rep.map((i) => i.rule))] };
  });
  ok('G3.3 蒸烤箱场景不触发 P1 新规则（无 steam-above / clearance 等）',
    g3kchk.ok && !g3kchk.rules.includes('fx-steam-above-oven') && !g3kchk.rules.includes('fx-clearance')
    && !g3kchk.rules.includes('fx-hood-height'), JSON.stringify(g3kchk.rules));

  /* 餐边水吧 */
  await run(() => {
    const s = window.__design;
    s.resetCanvas();
    const w = s.activeWall; w.length = 2400; w.height = 2700; s.room.w = 2400; s.room.h = 2700;
  });
  await page.waitForTimeout(400);
  await page.locator('.scene-card', { hasText: '餐边水吧' }).click();
  await page.waitForTimeout(700);
  const g3bar = await run(() => {
    const s = window.__design;
    const w = s.activeWall;
    const runs = s.counterRunsOf(w.id);
    const sink = (w.fixtures || []).find((f) => f.kind === 'sink');
    return { ok: true, cabs: s.room.cabinets.length, on: !!(w.counter && w.counter.on), runs: runs.length,
      sink: !!sink, sw: sink && sink.w, top: runs[0] ? Math.round(2700 - runs[0].topY) : 0,
      baseH: (s.room.cabinets.find((c) => c.role === 'base') || {}).h,
      fxIssues: s.checkReport.issues.filter((i) => i.rule.startsWith('fx-')).length };
  });
  ok('G3.4 餐边水吧：台面（完成面 900）+ 小水槽（w≤500）+ 偶数跨柜体，无 fx 警告',
    g3bar.ok && g3bar.on && g3bar.runs === 1 && g3bar.sink && g3bar.sw <= 500 && g3bar.top === 900 && g3bar.fxIssues === 0,
    JSON.stringify(g3bar));

  /* 浴室柜 */
  await run(() => {
    const s = window.__design;
    s.resetCanvas();
    const w = s.activeWall; w.length = 1200; w.height = 2700; s.room.w = 1200; s.room.h = 2700;
  });
  await page.waitForTimeout(400);
  await page.locator('.scene-card', { hasText: '浴室柜' }).click();
  await page.waitForTimeout(700);
  const g3bath = await run(() => {
    const s = window.__design;
    const w = s.activeWall;
    const runs = s.counterRunsOf(w.id);
    const basin = (w.fixtures || []).find((f) => f.kind === 'basin');
    const mirror = s.room.cabinets.filter((c) => c.name === '镜柜');
    return { ok: true, on: !!(w.counter && w.counter.on), runs: runs.length, basin: !!basin,
      top: runs[0] ? Math.round(2700 - runs[0].topY) : 0, mirror: mirror.length,
      mirrorY: mirror[0] && mirror[0].y, fxIssues: s.checkReport.issues.filter((i) => i.rule.startsWith('fx-')).map((i) => i.rule) };
  });
  ok('G3.5 浴室柜：台面（完成面 820）+ 台盆 + 镜柜，无 fx 警告',
    g3bath.ok && g3bath.on && g3bath.runs === 1 && g3bath.basin && g3bath.top === 820 && g3bath.mirror >= 1 && g3bath.fxIssues.length === 0,
    JSON.stringify(g3bath));

  ok('G4.1 全流程无 pageerror', errs.length === 0, errs.slice(0, 3).join(' ; '));
  return log;
}
