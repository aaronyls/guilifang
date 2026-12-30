/* =============================================================
 * M19 回归（功能位系统 P0）：功能件目录 / 台面派生 / 开孔 / 非破坏性适配 /
 *   体检 / 场景升级 / 2D / 3D / 方案包 / 报价参考项 / 持久化
 *
 * 判定要点：
 *   G1 场景升级：kitchen-wall 一键出柜体 + 台面 + 功能位，贴地落位，一步撤销
 *   G2 功能件 Tab 与右栏：加件、选中、改 x、删除恢复门板；功能位清单与点位表
 *   G3 台面与开孔：实时派生、自留孔、开孔图数据、参考项与主报价口径分离
 *   G4 3D：带孔台面挤出 / 功能位简模 / 包围盒 / 选择与 hover
 *   G5 2D：平面台面带、开孔虚线、功能位符号与沿墙拖动
 *   G6 交付与报价：导出弹窗新增两项、报价参考项区、方案包 HTML 表格与开孔图
 *   G7 持久化 / 体检：工程 JSON 往返、6 条功能位体检规则、无 pageerror
 *
 * 运行：node qa/_runner.mjs qa/regression38-m19.mjs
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

  /* 统一前置：3600×2700 单墙，套用升级后的厨房场景 */
  const setup = () => run(() => {
    const s = window.__design;
    s.resetCanvas();
    const w = s.activeWall;
    w.length = 3600; w.height = 2700;
    s.room.w = 3600; s.room.h = 2700;
    return s.applyScene('kitchen-wall').length;
  });

  /* ================= G1 场景升级 ================= */
  const g1n = await setup();
  const g1 = await run(() => {
    const s = window.__design;
    const w = s.activeWall;
    const cabs = s.room.cabinets;
    return {
      ok: true, n: cabs.length, wid: w.id,
      counterOn: !!(w.counter && w.counter.on), thick: w.counter && w.counter.thick,
      fx: (w.fixtures || []).map((f) => f.kind),
      runs: s.counterRunsOf(w.id).length,
      cuts: s.cutoutsOf ? s.cutoutsOf(w.id).length : -1,
      baseY: cabs.filter((c) => c.name === '地柜').map((c) => c.y),
      topY: cabs.filter((c) => c.name === '吊柜').map((c) => c.y),
      proj: s.bom && s.bom.summary ? s.bom.summary.cost.total : 0,
    };
  });
  ok('G1.1 升级版整面橱柜：12 组柜体（6 地柜 + 6 吊柜）', g1n === 12 && g1.n === 12, `n=${g1.n}`);
  ok('G1.2 场景自动开启台面（厚 20）', g1.ok && g1.counterOn && g1.thick === 20, JSON.stringify({ on: g1.counterOn, t: g1.thick }));
  ok('G1.3 场景落下 5 类功能位：水槽 / 灶 / 烟机 / 洗碗机 / 冰箱',
    g1.ok && g1.fx.length >= 5 && ['sink', 'hob', 'hood-wall', 'dishwasher', 'fridge-free'].every((k) => g1.fx.includes(k)),
    g1.fx.join(','));
  ok('G1.4 台面实时派生为 1 段（6 个地柜顶高一致、连续）', g1.ok && g1.runs === 1, `${g1.runs}`);
  ok('G1.5 贴地落位：地柜 y=1880、吊柜 y=460（吊柜不被顶到墙顶）',
    g1.ok && g1.baseY.length === 6 && g1.baseY.every((v) => v === 1880)
    && g1.topY.length === 6 && g1.topY.every((v) => v === 460),
    `${g1.baseY[0]} / ${g1.topY[0]}`);
  const g1undo = await run(() => {
    const s = window.__design;
    s.undo();
    const w = s.activeWall;
    return { ok: true, n: s.room.cabinets.length, fx: (w.fixtures || []).length, on: !!(w.counter && w.counter.on) };
  });
  ok('G1.6 一步撤销同时回退柜体 / 功能位 / 台面参数',
    g1undo.ok && g1undo.n === 0 && g1undo.fx === 0 && !g1undo.on, JSON.stringify(g1undo));
  await setup();

  /* ================= G2 功能件 Tab 与右栏 ================= */
  const g2tab = await run(() => ({
    ok: true,
    tabs: [...document.querySelectorAll('.preset-tabs .pt-tab')].map((b) => b.textContent.trim()),
  }));
  ok('G2.1 底部新增「功能件」Tab', g2tab.ok && g2tab.tabs.includes('功能件'), g2tab.tabs.join('/'));
  await page.locator('.preset-tabs .pt-tab', { hasText: '功能件' }).click();
  await page.waitForTimeout(350);
  const g2cards = await run(() => ({
    ok: true,
    cats: [...document.querySelectorAll('.fx-cat')].map((b) => b.textContent.trim()),
    cards: [...document.querySelectorAll('.decors .decor-card')].map((b) => b.textContent.trim()),
  }));
  ok('G2.2 功能件 Tab 有分类按钮与功能件卡片', g2cards.ok && g2cards.cats.length >= 3 && g2cards.cards.length >= 3,
    `cats=${g2cards.cats.length} cards=${g2cards.cards.length}`);
  const fxBefore = await run(() => window.__design.activeWall.fixtures.length);
  await page.locator('.decors .decor-card').first().click();
  await page.waitForTimeout(400);
  const g2a = await run(() => {
    const s = window.__design;
    const fx = s.curFixture();
    return { ok: true, sel: s.selection, n: s.activeWall.fixtures.length,
      kind: fx && fx.kind, x: fx && fx.x, hasPanel: !!document.querySelector('[data-role="fixture-list"]') };
  });
  ok('G2.3 点功能件卡片 → 落库并选中该功能位',
    g2a.ok && g2a.n === fxBefore + 1 && g2a.sel && g2a.sel.type === 'fixture' && !!g2a.kind, JSON.stringify(g2a));
  const g2panel = await run(() => ({
    ok: true, text: (document.querySelector('.props') || {}).textContent || '',
  }));
  ok('G2.4 右栏出现功能位属性 / 净空 / 台面开孔 / 水电点位',
    g2panel.ok && /净空/.test(g2panel.text) && /水电点位|点位/.test(g2panel.text) && /开孔/.test(g2panel.text),
    g2panel.text.slice(0, 90));
  await run(() => {
    const s = window.__design;
    s.setSelection({ type: 'wall', wallId: s.activeWallId });
  });
  await page.waitForTimeout(350);
  const g2list = await run(() => ({
    ok: true, rows: document.querySelectorAll('[data-fixture-row]').length,
    fx: window.__design.activeWall.fixtures.length,
    hasCounter: !!document.querySelector('[data-role="counter-config"]'),
  }));
  ok('G2.5 墙面属性列出全部功能位与台面配置区',
    g2list.ok && g2list.rows === g2list.fx && g2list.hasCounter, JSON.stringify(g2list));
  await run(() => {
    const s = window.__design;
    const f = s.activeWall.fixtures[s.activeWall.fixtures.length - 1];
    s.setSelection({ type: 'fixture', wallId: s.activeWallId, id: f.id });
  });
  const g2move = await run(() => {
    const s = window.__design;
    const fx = s.curFixture();
    const wid = s.activeWallId;
    const before = fx.x;
    const after = s.updateFixture(wid, fx.id, { x: before + 200 });
    return { ok: true, before, after: after && after.x, n: s.fixturesForTest };
  });
  ok('G2.6 改「距墙左」按 200 生效且仍夹在墙内',
    g2move.ok && g2move.after === g2move.before + 200, JSON.stringify(g2move));
  const g2del = await run(() => {
    const s = window.__design;
    const fx = s.curFixture();
    const id = fx && fx.id;
    const n0 = s.activeWall.fixtures.length;
    s.deleteSelection();
    return { ok: true, id, n0, n1: s.activeWall.fixtures.length, sel: s.selection && s.selection.type };
  });
  ok('G2.7 删除选中功能位 → 清单减一、选中回墙面',
    g2del.ok && g2del.n1 === g2del.n0 - 1 && g2del.sel === 'wall', JSON.stringify(g2del));

  /* ================= G3 台面与开孔 / 参考项 ================= */
  const g3 = await run(() => {
    const s = window.__design;
    const wid = s.activeWallId;
    const ref0 = s.counterReferenceOf(wid);
    const total0 = s.bom.summary.cost.total;
    const cuts0 = s.bom.cutouts.length;
    const c = s.addCutout(wid, { label: '自留盆', x: 200, w: 650, h: 350 });
    const ref1 = s.counterReferenceOf(wid);
    return {
      ok: true, on: ref0.on, items0: ref0.items.map((x) => x.label), total0: ref0.total,
      cutId: c && c.id, manual: s.activeWall.cutouts.length,
      cuts0, cuts1: s.bom.cutouts.length,
      items1: ref1.items.map((x) => x.label), total1: ref1.total,
      boardTotal0: total0, boardTotal1: s.bom.summary.cost.total,
      bomRefOn: s.bom.counter.on, bomRefTotal: s.bom.counter.total,
    };
  });
  ok('G3.1 参考项含台面 / 后挡水 / 台面开孔加工三项',
    g3.ok && g3.on && ['台面', '后挡水', '台面开孔加工'].every((k) => g3.items0.some((x) => x.includes(k))),
    g3.items0.join('、'));
  ok('G3.2 「＋自留孔」落库并进入开孔全集（手工孔 +1）',
    g3.ok && !!g3.cutId && g3.manual === 1 && g3.cuts1 === g3.cuts0 + 1,
    JSON.stringify({ cuts0: g3.cuts0, cuts1: g3.cuts1 }));
  ok('G3.3 加孔只抬参考项金额，不改板材主报价（口径分离）',
    g3.ok && g3.total1 > g3.total0 && g3.boardTotal1 === g3.boardTotal0 && g3.bomRefOn,
    JSON.stringify({ ref: [g3.total0, g3.total1], board: [g3.boardTotal0, g3.boardTotal1] }));
  const g3toggle = await run(() => {
    const s = window.__design;
    const wid = s.activeWallId;
    s.setCounter(wid, { on: false });
    const r1 = { runs: s.counterRunsOf(wid).length, ref: s.counterReferenceOf(wid).total };
    s.setCounter(wid, { on: true });
    return { ok: true, r1, runs: s.counterRunsOf(wid).length, ref: s.counterReferenceOf(wid).total };
  });
  ok('G3.4 关台面 → 无台面段 / 无参考项，开台面即恢复（实时派生）',
    g3toggle.ok && g3toggle.r1.runs === 0 && g3toggle.r1.ref === 0
    && g3toggle.runs === 1 && g3toggle.ref > 0, JSON.stringify(g3toggle));
  const g3drop = await run(() => {
    const s = window.__design;
    const wid = s.activeWallId;
    const cabs = s.room.cabinets;
    const dish = s.activeWall.fixtures.find((f) => f.kind === 'dishwasher');
    /* 取覆盖宽度最大的柜（功能位可跨柜，边缘擦到的柜不算宿主） */
    let host = null, best = 0;
    if (dish) cabs.forEach((c) => {
      const h = s.dropsOf(c).hits.find((x) => x.fx.id === dish.id);
      if (h && h.iw > best) { best = h.iw; host = c; }
    });
    const dp = host ? s.dropsOf(host) : null;
    const before = dp && { cells: dp.cells.length, hide: Object.keys(dp.hideParts).length };
    s.removeFixture(wid, dish.id);
    const after = host ? s.dropsOf(host) : null;
    return { ok: true, before, after: after && { cells: after.cells.length, hide: Object.keys(after.hideParts).length },
      parts: s.bom.parts.length };
  });
  ok('G3.5 洗碗机位非破坏性扣门抽 / 层板，删除后 drops 立即清空',
    g3drop.ok && g3drop.before && g3drop.before.cells > 0
    && g3drop.after && g3drop.after.cells === 0 && g3drop.after.hide === 0,
    JSON.stringify(g3drop));

  /* ================= G4 3D ================= */
  await run(() => { window.__design.viewMode = '3d'; });
  await page.waitForFunction(() => window.__three && window.__three.debug, null, { timeout: 20000 });
  await page.waitForTimeout(900);
  const g4 = await run(() => {
    const s = window.__design;
    const d = window.__three.debug();
    return { ok: true, meshes: d.counterMeshes, holes: d.counterHoles,
      fxMeshes: d.fixtureMeshes, boxes: d.fixtureBoxes.length,
      fx: s.activeWall.fixtures.length, cuts: s.bom.cutouts.length };
  });
  ok('G4.1 3D 生成带孔台面（ExtrudeGeometry 一次挤出）',
    g4.ok && g4.meshes >= 1 && g4.holes === g4.cuts, JSON.stringify(g4));
  ok('G4.2 3D 功能位简模与包围盒数量对齐',
    g4.ok && g4.fxMeshes > 0 && g4.boxes === g4.fx, JSON.stringify({ m: g4.fxMeshes, b: g4.boxes, fx: g4.fx }));
  const g4pick = await run(() => {
    const s = window.__design;
    const f = s.activeWall.fixtures[0];
    s.setSelection({ type: 'fixture', wallId: s.activeWallId, id: f.id });
    return { ok: true, sel: s.selection };
  });
  await page.waitForTimeout(350);
  const g4sel = await run(() => ({ ok: true, text: (document.querySelector('.props') || {}).textContent || '' }));
  ok('G4.3 3D 侧选中功能位 → 右栏切到功能位属性',
    g4pick.ok && g4pick.sel.type === 'fixture' && /净空/.test(g4sel.text), g4sel.text.slice(0, 90));

  /* ================= G5 2D 平面图 ================= */
  await run(() => { window.__design.viewMode = '2d'; window.__design.canvasMode = 'floorplan'; });
  await page.waitForTimeout(650);
  const g5 = await run(() => {
    const s = window.__design;
    const svg = document.querySelector('.canvas-stage svg');
    return {
      ok: true,
      fx: svg ? svg.querySelectorAll('[data-fixture]').length : -1,
      counter: svg ? svg.querySelectorAll('[data-counter]').length : -1,
      cuts: svg ? svg.querySelectorAll('[data-cutout]').length : -1,
      fxN: s.activeWall.fixtures.length, cutN: s.bom.cutouts.length,
    };
  });
  ok('G5.1 平面图画出台面带、开孔虚线与功能位符号',
    g5.ok && g5.counter >= 1 && g5.cuts === g5.cutN && g5.fx === g5.fxN, JSON.stringify(g5));
  const g5drag = await page.evaluate(() => {
    const el = document.querySelector('.canvas-stage svg [data-fixture]');
    if (!el) return null;
    const b = el.getBoundingClientRect();
    const x = b.left + b.width / 2, y = b.top + b.height / 2;
    const id = el.getAttribute('data-fixture');
    const x0 = window.__design.activeWall.fixtures.find((f) => f.id === id).x;
    return { x, y, id, x0 };
  });
  if (g5drag) {
    await page.mouse.move(g5drag.x, g5drag.y);
    await page.mouse.down();
    await page.mouse.move(g5drag.x + 60, g5drag.y, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(400);
  }
  const g5after = await run((id) => {
    const f = window.__design.activeWall.fixtures.find((x) => x.id === id);
    return { ok: true, x: f ? f.x : null };
  }, g5drag && g5drag.id);
  ok('G5.2 平面图功能位可沿墙拖动（落点 10mm 取整）',
    !!g5drag && g5after.ok && g5after.x !== g5drag.x0 && g5after.x % 10 === 0,
    JSON.stringify({ from: g5drag && g5drag.x0, to: g5after.x }));

  /* ================= G6 交付与报价 ================= */
  const g6exp = await run(() => {
    const m = import('/src/core/exporters.js').then((e) => ({ ok: true, svg: e.buildCounterCutoutSVG(window.__design.room) }));
    return m;
  });
  ok('G6.1 台面开孔图 SVG：段标记 + 孔标记与 BOM 一致',
    g6exp.ok && /data-counter-run/.test(g6exp.svg) && /data-cutout=/.test(g6exp.svg)
    && (g6exp.svg.match(/data-cutout=/g) || []).length === g5.cutN,
    `svg=${(g6exp.svg || '').length}`);
  await run(() => { window.__design.exportVisible = true; });
  await page.waitForTimeout(400);
  const g6opt = await run(() => ({
    ok: true, names: [...document.querySelectorAll('.options .opt .nm')].map((n) => n.textContent.trim()),
  }));
  ok('G6.2 导出弹窗新增「台面开孔图」与「功能位与水电点位表」',
    g6opt.ok && g6opt.names.some((n) => n.includes('台面开孔图')) && g6opt.names.some((n) => n.includes('功能位与水电点位表')),
    g6opt.names.join('/'));
  await run(() => { window.__design.exportVisible = false; window.__design.quoteVisible = true; });
  await page.waitForTimeout(450);
  const g6q = await run(() => {
    const el = document.querySelector('[data-role="counter-reference"]');
    return { ok: true, has: !!el, text: el ? el.textContent : '',
      rows: el ? el.querySelectorAll('.el-table__row').length : 0,
      main: document.querySelector('.q-total') ? document.querySelector('.q-total').textContent.trim() : '' };
  });
  ok('G6.3 报价弹窗把台面/挡水/开孔列为「参考项（不计入报价）」',
    g6q.ok && g6q.has && /不计入上方报价/.test(g6q.text) && g6q.rows >= 3 && /¥/.test(g6q.main),
    JSON.stringify({ rows: g6q.rows, total: g6q.main }));
  const g6pack = await run(async () => {
    window.__design.quoteVisible = false;
    const m = await import('/src/core/designerPack.js');
    const r = await m.buildDesignerPackHTML(window.__design);
    return { ok: true, html: r.html };
  });
  ok('G6.4 方案包含「功能位与水电点位表」与「台面开孔图」',
    g6pack.ok && /功能位与水电点位表/.test(g6pack.html) && /台面开孔图/.test(g6pack.html)
    && /data-role="fixture-schedule"/.test(g6pack.html) && /data-counter-run/.test(g6pack.html),
    `len=${(g6pack.html || '').length}`);
  ok('G6.5 方案包明确「参考项不计入板材粗估」',
    g6pack.ok && /参考项/.test(g6pack.html) && /不计入上方板材粗估价格/.test(g6pack.html));

  /* ================= G7 持久化 / 体检 ================= */
  const g7 = await run(async () => {
    const s = window.__design;
    const ex = await import('/src/core/exporters.js');
    const p = await import('/src/core/persist.js');
    const raw = ex.buildProjectJSON(s);
    const back = p.normalizeProject(JSON.parse(raw));
    const w = back.ok ? back.data.canvases[s.currentCanvas].walls[0] : null;
    return { ok: true, okBack: back.ok, schema: JSON.parse(raw).schema,
      fx: w ? (w.fixtures || []).length : -1, on: w && w.counter && w.counter.on,
      cuts: w ? (w.cutouts || []).length : -1 };
  });
  ok('G7.1 工程 JSON 往返保留台面 / 功能位 / 手挖孔（SCHEMA 3 不变）',
    g7.ok && g7.okBack && g7.schema === 3 && g7.on && g7.fx >= 4 && g7.cuts === 1, JSON.stringify(g7));
  const g7chk = await run(async () => {
    const m = await import('/src/core/checks.js');
    const r = m.checkRoom(window.__design.room);
    const keys = r.issues.map((i) => i.rule);
    return { ok: true, keys, warn: r.summary.warn, tip: r.summary.tip, total: r.summary.total };
  });
  ok('G7.2 方案体检 summary 自洽（total = warn + tip）',
    g7chk.ok && g7chk.total === g7chk.warn + g7chk.tip && g7chk.keys.every((k) => typeof k === 'string'),
    JSON.stringify(g7chk).slice(0, 220));
  const g7names = await run(async () => {
    const m = await import('/src/core/checks.js');
    return { ok: true, names: Object.keys(m.CHECK_RULE_NAMES).filter((k) => k.startsWith('fx-')) };
  });
  ok('G7.3 CHECK_RULE_NAMES 含 13 条 fx 规则中文名（P0 6 + P1 7）',
    g7names.ok && g7names.names.length === 13
    && ['fx-clearance', 'fx-hood-height', 'fx-sink-hob-gap', 'fx-steam-above-oven', 'fx-washer-box', 'fx-counter-margin', 'fx-counter-height'].every((k) => g7names.names.includes(k)),
    g7names.names.join(','));
  ok('G7.4 全流程无 pageerror', errs.length === 0, errs.slice(0, 3).join(' ; '));

  return log;
}
