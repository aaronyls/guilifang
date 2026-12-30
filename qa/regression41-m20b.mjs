/* =============================================================
 * M20b 回归：
 *   G1  3D 点选「共用门板」（跨格门板 cb.panels）能选中并在右栏显示
 *   G2  板材单价自定义：QuoteModal 改价即时重算、按基材存覆盖、
 *       柜体/柜门分开计价、恢复默认、工程导出/解析往返保留
 *
 * 运行：node qa/_runner.mjs qa/regression41-m20b.mjs
 * ============================================================= */
async (page) => {
  const BASE = process.env.QA_BASE || 'http://127.0.0.1:5183';
  const log = [];
  const ok = (m, c, d) => log.push(`${c ? 'PASS' : 'FAIL'} | ${m}${d ? ' | ' + d : ''}`);
  const run = (fn, a) => page.evaluate(fn, a).catch((e) => ({ ok: false, err: String(e).slice(0, 260) }));
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror:' + String((e && e.message) || e).slice(0, 200)));

  await page.goto(BASE + '/?fresh=1', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__design, null, { timeout: 20000 });

  /* ================= G1 共用门板 3D 点选 ================= */
  const seed = await run(() => {
    const s = window.__design;
    const r = s.room;
    r.walls.splice(1);
    Object.assign(r.walls[0], { id: 'w1', name: '墙 A', length: 3000, height: 2700, angle: 0, x: 0, y: 0, thickness: 120 });
    r.activeWallIdx = 0; r.w = 3000; r.h = 2700;
    r.cabinets.splice(0);
    const cb = s.createCabinetFromPreset(0);
    cb.x = 200; cb.y = 200; cb.w = 800; cb.h = 1800; cb.d = 600;
    cb.specs.top = 0; cb.specs.bottom = 0;
    cb.cells = [
      { x: 0, y: 0, w: 400, h: 1800, type: 'open', mat: 'cream', handle: 'none' },
      { x: 400, y: 0, w: 400, h: 1800, type: 'open', mat: 'cream', handle: 'none' },
    ];
    cb.panels = [];
    s.setSelection({ type: 'board', id: cb.id, boardIndex: 0 });
    s.mergePanel(cb, 0, 1);
    s.setSelection({ type: 'wall' });
    s.viewMode = '3d';
    const p = (cb.panels || [])[0] || null;
    return { ok: true, id: cb.id, pid: p && p.pid, w: p && p.w, h: p && p.h, panels: (cb.panels || []).length };
  });
  ok('G1.0 种子：两个开放格合并成一块共用门板 800×1800',
    !!(seed.ok && seed.panels === 1 && seed.w === 800 && seed.h === 1800 && seed.pid), JSON.stringify(seed));
  await page.waitForFunction(() => !!window.__three, null, { timeout: 25000 });
  await page.waitForTimeout(1200);

  const g1pt = await run(({ pid }) => {
    const t = window.__three;
    const s = window.__design;
    const pt = t.screenOf('w1', 600, 1100, 600);   // 门板中心（墙局部 mm）
    const hits = t.pickAt(pt.pageX, pt.pageY) || [];
    return {
      ok: true, pt, pid,
      top: hits.find((h) => h && h.kind) || null,
      hits: hits.map((h) => h.kind).filter(Boolean).slice(0, 5),
      dbgPanelMeshes: t.debug().panelMeshes,
      selBefore: s.selection,
    };
  }, { pid: seed.pid });
  ok('G1.1 共用门板在 3D 有网格（panelMeshes ≥ 1）', !!(g1pt.ok && g1pt.dbgPanelMeshes >= 1), JSON.stringify({ n: g1pt.dbgPanelMeshes }));
  ok('G1.2 射线命中门板中心 → 首要命中为 panel',
    !!(g1pt.ok && g1pt.top && g1pt.top.kind === 'panel'), JSON.stringify({ top: g1pt.top, hits: g1pt.hits }));

  await page.mouse.move(g1pt.pt.pageX, g1pt.pt.pageY);
  await page.waitForTimeout(300);
  const g1hover = await run(() => ({ ok: true, hover: window.__design.hover }));
  ok('G1.3 悬停共用门板 → hover.type = panel 且带 pid',
    !!(g1hover.ok && g1hover.hover && g1hover.hover.type === 'panel' && g1hover.hover.pid === seed.pid),
    JSON.stringify(g1hover.hover));

  await page.mouse.click(g1pt.pt.pageX, g1pt.pt.pageY);
  await page.waitForTimeout(600);
  const g1sel = await run(({ id, pid }) => {
    const s = window.__design;
    const sel = s.selection;
    const txt = (document.querySelector('.right') || {}).innerText || '';
    const pn = (s.cabinetById(id).panels || []).find((p) => p.pid === pid);
    return {
      ok: true, sel,
      panelText: /合并门板/.test(txt) && txt.includes('800 × 1800'),
      outlineSel: window.__three.debugOutline().sel,
      hasPanel: !!pn,
    };
  }, { id: seed.id, pid: seed.pid });
  ok('G1.4 点击门板 → 选中 type=panel（id / pid 正确）',
    !!(g1sel.ok && g1sel.sel && g1sel.sel.type === 'panel' && g1sel.sel.id === seed.id && g1sel.sel.pid === seed.pid),
    JSON.stringify(g1sel.sel));
  ok('G1.5 右栏显示「合并门板 800 × 1800」且 3D 出现选中轮廓',
    !!(g1sel.ok && g1sel.panelText && g1sel.outlineSel), JSON.stringify({ panelText: g1sel.panelText, outline: g1sel.outlineSel }));

  /* ================= G2 板材单价自定义 ================= */
  const g2base = await run(() => {
    const s = window.__design;
    s.resetCanvas();
    const cb = s.createCabinetFromPreset(0);
    s.boardBody = 'particle'; s.boardDoor = 'particle'; s.boardPrices = {};
    s.setSelection({ type: 'cabinet', id: cb.id });
    s.quoteVisible = true;
    const b = s.bom.summary;
    return {
      ok: true, bodyUnit: b.boardTypes.bodyUnit, doorUnit: b.boardTypes.doorUnit,
      boardBody: b.cost.boardBody, boardDoor: b.cost.boardDoor, material: b.cost.material, total: b.cost.total,
      areaBody: b.areaBody, areaDoor: b.areaDoor,
    };
  });
  ok('G2.0 基线：颗粒板默认 118 元/㎡，柜体/柜门同价',
    !!(g2base.ok && g2base.bodyUnit === 118 && g2base.doorUnit === 118 && g2base.areaBody > 0 && g2base.areaDoor > 0),
    JSON.stringify(g2base));

  const $bodyIn = page.locator('[data-role="board-price-body"] input');
  const $doorIn = page.locator('[data-role="board-price-door"] input');
  await $bodyIn.waitFor({ timeout: 8000 });
  const g2init = await run(() => {
    const s = window.__design;
    const dom = document.querySelector('.quote-dlg') || document.body;
    return {
      ok: true,
      bodyVal: document.querySelector('[data-role="board-price-body"] input').value,
      doorVal: document.querySelector('[data-role="board-price-door"] input').value,
      resetBody: document.querySelector('[data-role="board-price-reset-body"]').disabled,
      totalText: (dom.querySelector('.q-total') || {}).textContent || '',
    };
  });
  ok('G2.1 报价弹窗显示单价输入框，默认 118 且恢复按钮禁用',
    !!(g2init.ok && g2init.bodyVal === '118' && g2init.doorVal === '118' && g2init.resetBody === true),
    JSON.stringify(g2init));

  /* 改柜体板材单价 200（颗粒板） */
  await $bodyIn.click();
  await $bodyIn.fill('200');
  await $bodyIn.press('Enter');
  await page.waitForTimeout(500);
  const g2custom = await run(() => {
    const s = window.__design;
    const b = s.bom.summary;
    return {
      ok: true,
      prices: s.boardPrices,
      bodyUnit: b.boardTypes.bodyUnit, doorUnit: b.boardTypes.doorUnit,
      boardBody: b.cost.boardBody, boardDoor: b.cost.boardDoor, total: b.cost.total,
      bodyVal: document.querySelector('[data-role="board-price-body"] input').value,
      doorVal: document.querySelector('[data-role="board-price-door"] input').value,
      resetBody: document.querySelector('[data-role="board-price-reset-body"]').disabled,
      totalText: (document.querySelector('.quote-dlg .q-total') || {}).textContent || '',
      groupUnits: b.groups.map((g) => [g.cat, g.unit]),
    };
  });
  ok('G2.2 改颗粒板单价 200 → 写入 boardPrices 覆盖',
    !!(g2custom.ok && g2custom.prices && g2custom.prices.particle === 200), JSON.stringify(g2custom.prices));
  ok('G2.3 报价即时重算：柜体/柜门成本按 200/118 放大、合计上涨',
    !!(g2custom.ok && g2custom.bodyUnit === 200 && g2custom.doorUnit === 200
      && Math.abs(g2custom.boardBody - g2base.boardBody * 200 / 118) <= 2
      && Math.abs(g2custom.boardDoor - g2base.boardDoor * 200 / 118) <= 2
      && g2custom.total > g2base.total),
    JSON.stringify({ base: g2base, now: g2custom }).slice(0, 300));
  ok('G2.4 输入框回显 200（同材质的柜门单价同步），恢复按钮可用',
    !!(g2custom.ok && g2custom.bodyVal === '200' && g2custom.doorVal === '200' && g2custom.resetBody === false),
    JSON.stringify({ b: g2custom.bodyVal, d: g2custom.doorVal, reset: g2custom.resetBody }));
  ok('G2.5 顶栏总价同步变化', !!(g2custom.ok && g2custom.totalText && g2custom.totalText !== g2init.totalText),
    `${g2init.totalText} → ${g2custom.totalText}`);
  ok('G2.6 成本分组 unit 采用覆盖价', !!(g2custom.ok && g2custom.groupUnits.some(([c, u]) => c === 'body' && u === 200)
    && g2custom.groupUnits.some(([c, u]) => c === 'door' && u === 200)), JSON.stringify(g2custom.groupUnits));

  /* 柜门换多层板（默认 158），再改 180 → 柜体 200 / 柜门 180 分开计价 */
  await page.evaluate(() => window.__design.setBoardType('door', 'plywood'));
  await page.waitForTimeout(400);
  const g2door0 = await run(() => {
    const s = window.__design;
    const b = s.bom.summary;
    return {
      ok: true, bodyUnit: b.boardTypes.bodyUnit, doorUnit: b.boardTypes.doorUnit,
      bodyVal: document.querySelector('[data-role="board-price-body"] input').value,
      doorVal: document.querySelector('[data-role="board-price-door"] input').value,
    };
  });
  ok('G2.7 柜门换多层板 → 柜门单价取 158，柜体仍 200',
    !!(g2door0.ok && g2door0.bodyUnit === 200 && g2door0.doorUnit === 158
      && g2door0.bodyVal === '200' && g2door0.doorVal === '158'), JSON.stringify(g2door0));

  await $doorIn.click();
  await $doorIn.fill('180');
  await $doorIn.press('Enter');
  await page.waitForTimeout(500);
  const g2split = await run(() => {
    const s = window.__design;
    const b = s.bom.summary;
    return {
      ok: true, prices: s.boardPrices,
      bodyUnit: b.boardTypes.bodyUnit, doorUnit: b.boardTypes.doorUnit,
      boardBody: b.cost.boardBody, boardDoor: b.cost.boardDoor,
      bodyCustom: s.boardPrices.particle != null, doorCustom: s.boardPrices.plywood != null,
    };
  });
  ok('G2.8 柜门多层板改 180 → boardPrices={particle:200, plywood:180}，柜门成本按 180 重算',
    !!(g2split.ok && g2split.prices.particle === 200 && g2split.prices.plywood === 180
      && g2split.bodyUnit === 200 && g2split.doorUnit === 180
      && g2split.boardBody === g2custom.boardBody
      && Math.abs(g2split.boardDoor - g2custom.boardDoor * 180 / 200) <= 2), JSON.stringify(g2split));

  /* 恢复默认：柜体颗粒板回到 118，多层板 180 覆盖保留 */
  await page.locator('[data-role="board-price-reset-body"]').click();
  await page.waitForTimeout(500);
  const g2reset = await run(() => {
    const s = window.__design;
    const b = s.bom.summary;
    return {
      ok: true, prices: s.boardPrices,
      bodyUnit: b.boardTypes.bodyUnit, doorUnit: b.boardTypes.doorUnit,
      bodyVal: document.querySelector('[data-role="board-price-body"] input').value,
      resetBody: document.querySelector('[data-role="board-price-reset-body"]').disabled,
      resetDoor: document.querySelector('[data-role="board-price-reset-door"]').disabled,
    };
  });
  ok('G2.9 恢复默认：颗粒板回 118、覆盖移除，多层板 180 保留',
    !!(g2reset.ok && g2reset.prices.particle == null && g2reset.prices.plywood === 180
      && g2reset.bodyUnit === 118 && g2reset.doorUnit === 180 && g2reset.bodyVal === '118'
      && g2reset.resetBody === true && g2reset.resetDoor === false), JSON.stringify(g2reset));

  /* 工程导出 / 解析往返保留 boardPrices */
  const g2rt = await run(async () => {
    const s = window.__design;
    const ex = await import('/src/core/exporters.js');
    const pe = await import('/src/core/persist.js');
    const json = ex.buildProjectJSON(s);
    const raw = JSON.parse(json);
    const parsed = pe.parseProjectFile(json);
    const snap = pe.snapshot({
      theme: s.theme, styleIdx: s.styleIdx, currentCanvas: s.currentCanvas, defaults: s.defaults,
      boardBody: s.boardBody, boardDoor: s.boardDoor, boardPrices: s.boardPrices, canvases: s.canvases,
    });
    return {
      ok: true,
      exported: raw.boardPrices,
      parsed: parsed.ok ? parsed.data.boardPrices : null,
      snap: snap.boardPrices,
      body: raw.boardBody, door: raw.boardDoor,
    };
  });
  ok('G2.10 工程导出 / 解析 / 本地快照均保留 boardPrices',
    !!(g2rt.ok && g2rt.exported && g2rt.exported.plywood === 180 && g2rt.exported.particle == null
      && g2rt.parsed && g2rt.parsed.plywood === 180 && g2rt.snap && g2rt.snap.plywood === 180),
    JSON.stringify(g2rt).slice(0, 300));

  await page.evaluate(() => { window.__design.quoteVisible = false; });
  await page.waitForTimeout(250);

  ok('G0.1 全程零 pageerror', errs.length === 0, errs.join(' | ').slice(0, 300));
  return log;
}
