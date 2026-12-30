/* =============================================================
 * M27 回归（v4.17）：报价计价方式（板件净面积 / 投影面积）+ 导出弹窗一屏布局
 *
 *   G1 纯函数：projectionPricing 单价换算 / 投影面积 / 自定义板价 / 模式规范化
 *   G2 报价弹窗：计价方式切换 / 总价与构成切换 / 板材类型联动 / 复制文本
 *   G3 持久化：工程 JSON / 规范化 / applyProject 保留 pricingMode
 *   G4 开料单与方案包：预估报价跟随当前计价方式（明细仍按板件净面积）
 *   G5 导出弹窗：加宽 + 单行说明 + 一屏完整显示（1366×768 与 1500×940）
 *   G6 全流程零报错
 *
 * 运行：node qa/_runner.mjs qa/regression47-m27.mjs
 * ============================================================= */
async (page) => {
  const BASE = process.env.QA_BASE || 'http://127.0.0.1:5183';
  const log = [];
  const ok = (m, c, d) => log.push(`${c ? 'PASS' : 'FAIL'} | ${m}${d ? ' | ' + d : ''}`);
  const run = (fn, a) => page.evaluate(fn, a).catch((e) => ({ ok: false, err: String(e).slice(0, 300) }));
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror:' + String((e && e.message) || e).slice(0, 200)));
  const near = (a, b, tol) => Math.abs(a - b) <= tol;

  await page.setViewportSize({ width: 1500, height: 940 });
  await page.goto(BASE + '/?fresh=1', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__design, null, { timeout: 20000 });
  await page.waitForTimeout(400);

  /* ================= G1 纯函数 ================= */
  const g1 = await run(async () => {
    const p = await import('/src/core/parts.js');
    const pr = await import('/src/data/prices.js');
    const base = p.projectionPricing({ area: 10, boardBody: 'particle', boardDoor: 'particle' });
    const mixed = p.projectionPricing({ area: 5, boardBody: 'plywood', boardDoor: 'particle' });
    const custom = p.projectionPricing({ area: 10, boardBody: 'particle', boardDoor: 'particle', boardPrices: { particle: 130 } });
    const zero = p.projectionPricing({ area: 0, boardBody: 'particle', boardDoor: 'particle' });
    const bad = p.projectionPricing({ boardBody: 'nope', boardDoor: 'nope' });
    return {
      ok: true, base, mixed, custom, zero, bad,
      m1: pr.normalizePricingMode('projection'),
      m2: pr.normalizePricingMode('xyz'),
      m3: pr.normalizePricingMode(undefined),
      hasProj: p.PROJECTION_MODE_NAMES === undefined ? true : !!p.PRICING_MODE_NAMES,
    };
  });
  ok('G1.1 基础投影单价：118 元/㎡ 颗粒板 →（118×70%+118×30%）×3.6×2.2 = 934.56 → 取整 935 元/㎡',
    !!(g1.ok && g1.base.unit === 935 && near(g1.base.unitRaw, 934.56, 0.02) && g1.base.total === 9350 && near(g1.base.area, 10, 0.001)),
    JSON.stringify(g1.base));
  ok('G1.2 柜体 / 柜门板材分别加权：多层板柜体 158 + 颗粒板柜门 118 → blended 146 → 单价 1156，5㎡ → 5780',
    !!(g1.ok && near(g1.mixed.blended, 146, 0.01) && g1.mixed.unit === 1156 && g1.mixed.total === 5780),
    JSON.stringify(g1.mixed));
  ok('G1.3 自定义板材单价（颗粒板 130）联动投影综合单价与总价',
    !!(g1.ok && g1.custom.unit === 1030 && g1.custom.total === 10300), JSON.stringify(g1.custom));
  ok('G1.4 投影面积为 0 时总价为 0；非法板材 key 回落默认颗粒板（unit 935）',
    !!(g1.ok && g1.zero.total === 0 && g1.bad.bodyKey === 'particle' && g1.bad.unit === 935),
    JSON.stringify({ zero: g1.zero && g1.zero.total, bad: g1.bad && g1.bad.unit }));
  ok('G1.5 计价方式规范化：projection 保留，非法 / 缺省回落 net',
    !!(g1.ok && g1.m1 === 'projection' && g1.m2 === 'net' && g1.m3 === 'net'),
    JSON.stringify({ m1: g1.m1, m2: g1.m2, m3: g1.m3 }));

  /* 种子场景：3600×2700 单墙 + 一个预置衣柜（1800×2400） */
  const seed = await run(function () {
    const s = window.__design;
    s.resetCanvas();
    const w = s.activeWall;
    w.length = 3600; w.height = 2700; s.room.w = 3600; s.room.h = 2700;
    s.resetCanvas();
    const w2 = s.activeWall;
    w2.length = 3600; w2.height = 2700; s.room.w = 3600; s.room.h = 2700;
    const cb = s.createCabinetFromPreset(0);
    s.setPricingMode('net');
    s.quoteVisible = true;
    return { ok: true, id: cb.id, wallId: w2.id,
      net: s.bom.summary.cost.total, proj: s.bom.summary.projection.total,
      unit: s.bom.summary.projection.unit, area: s.bom.summary.projection.area, mode: s.pricingMode };
  });
  ok('G0 种子：默认计价方式 net，bom.summary 同时给出净面积总价与投影面积总价',
    !!(seed.ok && seed.mode === 'net' && seed.net > 0 && seed.proj > 0 && seed.unit === 935 && seed.area > 0),
    JSON.stringify(seed));
  await page.waitForTimeout(500);

  /* ================= G2 报价弹窗 ================= */
  const g2a = await run(() => {
    const s = window.__design;
    const dlg = document.querySelector('.quote-dlg');
    const txt = dlg ? dlg.innerText : '';
    return {
      ok: true,
      total: ((dlg || {}).querySelector ? dlg.querySelector('.q-total').textContent.trim() : ''),
      hasMode: !!document.querySelector('[data-role="pricing-mode"]'),
      radios: [...document.querySelectorAll('[data-role="pricing-group"] .el-radio-button')].map((b) => b.innerText.trim()),
      hasProjBlock: !!document.querySelector('[data-role="projection-quote"]'),
      hasBar: !!document.querySelector('.quote-dlg .q-bar'),
      hasMatTable: txt.includes('分项明细'),
      eyebrow: (dlg && dlg.querySelector('.q-eyebrow') ? dlg.querySelector('.q-eyebrow').textContent : ''),
    };
  });
  ok('G2.1 报价弹窗默认按板件净面积：显示计价方式选择（两个选项）、净面积总价与材料构成',
    !!(g2a.ok && g2a.hasMode && g2a.radios.length === 2 && g2a.radios[0] === '按板件净面积' && g2a.radios[1] === '按投影面积'
      && !g2a.hasProjBlock && g2a.hasBar && g2a.hasMatTable && g2a.total === `¥${seed.net.toLocaleString('en-US')}`
      && /预估报价/.test(g2a.eyebrow)),
    JSON.stringify(g2a));

  /* 切到按投影面积 */
  await page.locator('[data-role="pricing-group"] .el-radio-button', { hasText: '按投影面积' }).click();
  await page.waitForTimeout(450);
  const g2b = await run(() => {
    const s = window.__design;
    const dlg = document.querySelector('.quote-dlg');
    const pb = document.querySelector('[data-role="projection-quote"]');
    return {
      ok: true, mode: s.pricingMode,
      total: dlg ? dlg.querySelector('.q-total').textContent.trim() : '',
      projTotal: s.bom.summary.projection.total, unit: s.bom.summary.projection.unit, area: s.bom.summary.projection.area,
      hasProjBlock: !!pb, pbText: pb ? pb.innerText : '',
      hasBar: !!document.querySelector('.quote-dlg .q-bar'),
      hasMatTable: dlg ? dlg.innerText.includes('分项明细') : true,
      caption: (dlg && dlg.querySelector('.q-caption') ? dlg.querySelector('.q-caption').textContent.trim() : ''),
      eyebrow: (dlg && dlg.querySelector('.q-eyebrow') ? dlg.querySelector('.q-eyebrow').textContent : ''),
    };
  });
  ok('G2.2 点「按投影面积」→ 总价切为投影面积总价，显示 投影面积 × 综合单价 = 预估报价 的构成',
    !!(g2b.ok && g2b.mode === 'projection' && g2b.total === `¥${seed.proj.toLocaleString('en-US')}`
      && g2b.hasProjBlock && /投影面积计价/.test(g2b.pbText) && /综合单价/.test(g2b.pbText)
      && g2b.pbText.includes(`¥${seed.unit}`) && g2b.pbText.includes(String(seed.area))),
    JSON.stringify({ mode: g2b.mode, total: g2b.total, projTotal: g2b.projTotal, unit: g2b.unit, area: g2b.area }));
  ok('G2.3 投影计价时隐藏净面积的「材料成本构成 / 分项明细」，标题与说明切换为投影口径',
    !!(g2b.ok && !g2b.hasBar && !g2b.hasMatTable && /按投影面积/.test(g2b.eyebrow) && /综合单价/.test(g2b.caption)),
    JSON.stringify({ bar: g2b.hasBar, table: g2b.hasMatTable, cap: g2b.caption }));

  /* 改柜门板材 → 投影综合单价联动 */
  const g2c = await run(async () => {
    const s = window.__design;
    const before = s.bom.summary.projection.unit;
    s.setBoardType('door', 'plywood');
    await new Promise((r) => setTimeout(r, 80));
    const after = s.bom.summary.projection.unit;
    return { ok: true, before, after, total: s.bom.summary.projection.total,
      domTotal: (document.querySelector('.quote-dlg .q-total') || {}).textContent };
  });
  await page.waitForTimeout(350);
  const g2d = await run(() => ({
    ok: true, total: (document.querySelector('.quote-dlg .q-total') || {}).textContent,
    pb: (document.querySelector('[data-role="projection-quote"]') || {}).innerText || '',
  }));
  ok('G2.4 切柜门板材（颗粒板→多层板）→ 投影综合单价与总价即时重算（935→1030）',
    !!(g2c.ok && g2c.after > g2c.before && g2c.after === Math.round((118 * 0.7 + 158 * 0.3) * 3.6 * 2.2)
      && g2d.total === `¥${g2c.total.toLocaleString('en-US')}` && g2d.pb.includes(`¥${g2c.after.toLocaleString('en-US')}`)),
    JSON.stringify({ before: g2c.before, after: g2c.after, total: g2d.total }));

  /* 复制报价单（投影口径） */
  await run(() => {
    window.__copied = '';
    try {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: (t) => { window.__copied = t; return Promise.resolve(); } },
      });
    } catch (e) { /* ignore */ }
  });
  await page.locator('.quote-dlg .q-foot button', { hasText: '复制报价单' }).click();
  await page.waitForTimeout(350);
  const g2e = await run(() => ({ ok: true, text: window.__copied || '' }));
  ok('G2.5 复制报价单（投影口径）：含「计价方式：按投影面积」与 投影面积 × 综合单价 ＝ 预估报价',
    !!(g2e.ok && /计价方式：按投影面积/.test(g2e.text) && /㎡ × 综合单价/.test(g2e.text) && /＝ 预估报价/.test(g2e.text)
      && g2e.text.includes(`¥${g2c.total.toLocaleString('en-US')}`)),
    (g2e.text || '').split('\n').slice(0, 4).join(' / '));

  /* 切回净面积 */
  await page.locator('[data-role="pricing-group"] .el-radio-button', { hasText: '按板件净面积' }).click();
  await page.waitForTimeout(450);
  const g2f = await run(() => {
    const s = window.__design;
    const dlg = document.querySelector('.quote-dlg');
    return {
      ok: true, mode: s.pricingMode,
      total: dlg ? dlg.querySelector('.q-total').textContent.trim() : '',
      net: s.bom.summary.cost.total,
      hasProjBlock: !!document.querySelector('[data-role="projection-quote"]'),
      hasBar: !!document.querySelector('.quote-dlg .q-bar'),
      hasMatTable: dlg ? dlg.innerText.includes('分项明细') : false,
    };
  });
  ok('G2.6 切回「按板件净面积」→ 恢复净面积总价、材料构成与分项明细',
    !!(g2f.ok && g2f.mode === 'net' && g2f.total === `¥${g2f.net.toLocaleString('en-US')}`
      && !g2f.hasProjBlock && g2f.hasBar && g2f.hasMatTable),
    JSON.stringify(g2f));

  /* ================= G3 持久化 ================= */
  const g3 = await run(async () => {
    const s = window.__design;
    s.setPricingMode('projection');
    const ex = await import('/src/core/exporters.js');
    const p = await import('/src/core/persist.js');
    const raw = ex.buildProjectJSON(s);
    const back = p.normalizeProject(JSON.parse(raw));
    const snap = p.snapshot(s);
    s.setPricingMode('net');
    s.applyProject(back.data);
    const after = s.pricingMode;
    const def = p.normalizeProject({ app: 'guilifang', canvases: s.canvases });
    return { ok: true, jsonMode: JSON.parse(raw).pricingMode, backMode: back.data && back.data.pricingMode,
      snapMode: snap.pricingMode, after, defaultMode: def.ok ? def.data.pricingMode : 'ERR' };
  });
  ok('G3.1 计价方式随工程保存 / 导出 / 导入往返保留（projection），旧工程缺省回落 net',
    !!(g3.ok && g3.jsonMode === 'projection' && g3.backMode === 'projection' && g3.snapMode === 'projection'
      && g3.after === 'projection' && g3.defaultMode === 'net'),
    JSON.stringify(g3));
  await page.evaluate(() => { window.__design.setPricingMode('net'); window.__design.quoteVisible = false; });

  /* ================= G4 开料单 + 方案包跟随计价方式 ================= */
  await page.evaluate(() => { window.__design.setPricingMode('projection'); window.__design.bomVisible = true; });
  await page.waitForTimeout(450);
  const g4a = await run(() => {
    const s = window.__design;
    const card = document.querySelector('.bom-dlg .card.total') || document.querySelector('.el-dialog .card.total');
    return { ok: true, text: card ? card.innerText : '', proj: s.bom.summary.projection.total, net: s.bom.summary.cost.total,
      rows: document.querySelectorAll('.bom-dlg .el-table__row').length, parts: s.bom.parts.length };
  });
  ok('G4.1 开料单顶部「预估报价」跟随投影计价（不含净面积总价），板件明细仍按净面积列出',
    !!(g4a.ok && g4a.text.includes(`¥${g4a.proj.toLocaleString('en-US')}`) && !g4a.text.includes(`¥${g4a.net.toLocaleString('en-US')}`)
      && /投影面积/.test(g4a.text) && g4a.parts > 0 && g4a.rows > 0),
    JSON.stringify({ text: (g4a.text || '').replace(/\n/g, ' '), proj: g4a.proj, parts: g4a.parts }));

  const g4b = await run(async () => {
    const s = window.__design;
    s.bomVisible = false;
    const m = await import('/src/core/designerPack.js');
    const b = await import('/src/core/parts.js');
    const r = await m.buildDesignerPackHTML(s);
    const grandProj = s.canvases.reduce((a, room) => a + b.buildBOM(room, {
      boardBody: s.boardBody, boardDoor: s.boardDoor, boardPrices: s.boardPrices || {},
    }).summary.projection.total, 0);
    s.setPricingMode('net');
    const r2 = await m.buildDesignerPackHTML(s);
    const grandNet = s.canvases.reduce((a, room) => a + b.buildBOM(room, {
      boardBody: s.boardBody, boardDoor: s.boardDoor, boardPrices: s.boardPrices || {},
    }).summary.cost.total, 0);
    return { ok: true, htmlProj: r.html, htmlNet: r2.html, grandProj, grandNet,
      modeProj: s.pricingMode };
  });
  ok('G4.2 方案包汇总卡跟随计价方式：投影模式标题与金额 = 各空间投影总价合计；净面积模式还原',
    !!(g4b.ok && /粗估价格（按投影面积）/.test(g4b.htmlProj) && /按投影面积计价/.test(g4b.htmlProj)
      && g4b.htmlProj.includes(g4b.grandProj.toLocaleString('zh-CN'))
      && /粗估价格（按板件净面积）/.test(g4b.htmlNet) && /按板件净面积计价/.test(g4b.htmlNet)
      && g4b.htmlNet.includes(g4b.grandNet.toLocaleString('zh-CN'))),
    JSON.stringify({ grandProj: g4b.grandProj, grandNet: g4b.grandNet }));

  /* ================= G5 导出弹窗一屏显示 ================= */
  const measure = () => {
    const dlg = document.querySelector('.export-dlg') || [...document.querySelectorAll('.el-dialog')].find((d) => /导出/.test(d.innerText || ''));
    const opts = [...document.querySelectorAll('.options .opt')];
    const ds = [...document.querySelectorAll('.options .opt .ds')];
    const r = dlg ? dlg.getBoundingClientRect() : null;
    return {
      ok: true,
      width: r ? Math.round(r.width) : 0, height: r ? Math.round(r.height) : 0,
      top: r ? Math.round(r.top) : -1, bottom: r ? Math.round(r.bottom) : -1,
      vw: window.innerWidth, vh: window.innerHeight,
      n: opts.length,
      lastBottom: opts.length ? Math.round(opts[opts.length - 1].getBoundingClientRect().bottom) : 0,
      descLines: ds.map((d) => Math.round(d.getBoundingClientRect().height)),
      clipped: ds.filter((d) => d.scrollWidth > d.clientWidth + 1).length,
      nl: ds.filter((d) => (d.textContent || '').includes('\n')).length,
      footerIn: (() => { const f = dlg ? dlg.querySelector('.el-dialog__footer') : null; if (!f) return false; const b = f.getBoundingClientRect(); return b.bottom <= window.innerHeight + 0.5; })(),
    };
  };
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.evaluate(() => { window.__design.exportVisible = true; });
  await page.waitForTimeout(500);
  const g5a = await page.evaluate(measure);
  ok('G5.1 1366×768：导出弹窗加宽（≥820px）且整窗 / 页脚完整落在一屏内',
    !!(g5a.ok && g5a.width >= 820 && g5a.top >= 0 && g5a.bottom <= g5a.vh + 0.5 && g5a.footerIn && g5a.n === 10
      && g5a.lastBottom <= g5a.bottom),
    JSON.stringify(g5a));
  ok('G5.2 10 个选项说明均为单行（无手动换行、无两行折行、无溢出截断）',
    !!(g5a.ok && g5a.descLines.length === 10 && g5a.descLines.every((h) => h > 8 && h <= 22) && g5a.nl === 0 && g5a.clipped === 0),
    JSON.stringify({ lines: g5a.descLines, nl: g5a.nl, clipped: g5a.clipped }));
  await page.setViewportSize({ width: 1500, height: 940 });
  await page.waitForTimeout(350);
  const g5b = await page.evaluate(measure);
  ok('G5.3 1500×940：导出弹窗仍完整一屏（高度 ≤ 700）且说明单行',
    !!(g5b.ok && g5b.top >= 0 && g5b.bottom <= g5b.vh && g5b.height <= 700 && g5b.n === 10 && g5b.clipped === 0),
    JSON.stringify(g5b));
  await page.evaluate(() => { window.__design.exportVisible = false; });

  /* ================= G6 零报错 ================= */
  ok('G6 全流程零报错', errs.length === 0, errs.slice(0, 3).join(' / '));
  return log;
}
