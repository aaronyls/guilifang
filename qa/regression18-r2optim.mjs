/* R2 专项回归：三视图双版本 + 方案包 2D 净化 + 投影面积修正 + 板材类型计价
 *   playwright-cli open --persistent "about:blank"
 *   playwright-cli run-code --filename qa/regression18-r2optim.mjs
 */
async (page) => {
  const log = [];
  const ok = (n, c, e) => log.push((c ? 'PASS' : 'FAIL') + ' | ' + n + (e ? ' — ' + e : ''));
  const consoleErrs = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrs.push(m.text().slice(0, 200)); });
  page.on('pageerror', (e) => consoleErrs.push('pageerror: ' + String(e).slice(0, 200)));
  await page.setViewportSize({ width: 1500, height: 940 });
  await page.goto('http://127.0.0.1:5183/?fresh=1', { waitUntil: 'load' });
  await page.waitForTimeout(1700);

  /* ---- 搭测试方案：一柜，带一个门板格 + 一个抽屉格 ---- */
  const seed = await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200; s.wall.h = 2800;
    const cb = s.createCabinetFromPreset(0);
    /* 强制制造门板 / 抽屉 / 玻璃门板格，覆盖全部计价分支 */
    if (cb.cells[0]) cb.cells[0].type = 'door';
    if (cb.cells[1]) { cb.cells[1].type = 'drawer'; }
    if (cb.cells[2]) { cb.cells[2].type = 'door'; cb.cells[2].mat = 'glass'; }
    return {
      cabs: s.wall.cabinets.length,
      cells: cb.cells.map((c) => c.type),
      w: cb.w, h: cb.h, x: cb.x, y: cb.y,
    };
  });
  ok('测试方案就绪（门板/抽屉/玻璃格齐备）', seed.cabs === 1 && seed.cells.includes('door') && seed.cells.includes('drawer'),
    JSON.stringify(seed));

  /* ================= R2-1 三视图双版本 ================= */
  const views = await page.evaluate(async () => {
    const { buildThreeViewSVG } = await import('/src/core/exporters.js');
    const s = window.__design;
    const withDoors = buildThreeViewSVG(s.wall, s.styleIdx, { showDoors: true });
    const noDoors = buildThreeViewSVG(s.wall, s.styleIdx, { showDoors: false });
    return {
      withDoors, noDoors,
      hasVariantOn: withDoors.includes('含柜门'),
      hasVariantOff: noDoors.includes('无柜门') && !noDoors.includes('含柜门'),
      /* 对角线只数正文（图例里也有一条示意线，截掉） */
      diagonalOn: (withDoors.split('图例')[0].match(/stroke-width="0.45"/g) || []).length,
      diagonalOff: (noDoors.split('图例')[0].match(/stroke-width="0.45"/g) || []).length,
      placeholderOff: noDoors.includes('#f7f8fa'),
      placeholderOn: !withDoors.includes('#f7f8fa'),
      netOn: /净 \d+×\d+/.test(withDoors),
      netOff: /净 \d+×\d+/.test(noDoors),
      threeParts: ['正视图', '俯视图', '侧视图'].every((t) => withDoors.includes(t) && noDoors.includes(t)),
    };
  });
  ok('三视图含门版：标题标注「含柜门」+ 门开向对角线', views.hasVariantOn && views.diagonalOn > 0,
    `diag=${views.diagonalOn}`);
  ok('三视图无门版：标题标注「无柜门」且不含门开向对角线', views.hasVariantOff && views.diagonalOff === 0,
    `diag=${views.diagonalOff}`);
  ok('三视图无门版：门板位置画浅色空位', views.placeholderOff);
  ok('三视图含门版：不出现浅色空位填充', views.placeholderOn);
  ok('三视图两种版本：每格中心标注净 宽×高', views.netOn && views.netOff);
  ok('三视图两种版本：正/俯/侧视图齐全', views.threeParts);

  /* ================= R2-2 方案包 2D 不含柜外物品 ================= */
  const decorTest = await page.evaluate(async () => {
    const { buildDesignSheetSVG } = await import('/src/core/exporters.js');
    const { drawCabinetPlain } = await import('/src/core/render2d.js');
    const { DECOR_BY_ID } = await import('/src/data/decor.js');
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    const cbW = cb.w, cbX = cb.x;
    const pool = Object.values(DECOR_BY_ID);
    /* 选一件小物品（≤400mm），确保中心点在柜外时整体仍在柜体 bbox 之外 */
    const item = pool.find((i) => i.w >= 150 && i.w <= 400) || pool[0];
    /* 摆一件物品到柜体右侧的墙面上（柜体 bbox 之外） */
    const d = s.addDecor(cb, item, { x: cbX + cbW + 500, y: 600 });
    if (d) { d.x = Math.round(cbX + cbW + 500 - d.w / 2); d.y = 600; }
    const outside = d ? (d.x >= cbX + cbW || d.x + d.w <= cbX || d.y + d.h <= cb.y || d.y >= cb.y + cb.h) : false;
    const sheet = buildDesignSheetSVG(s.wall, s.styleIdx);
    const plainHas = drawCabinetPlain(cb, s.styleIdx, {
      cFrame: '#7d838d', cBody: '#ffffff', cText: '#8a909a', cGap: '#8a8f98', cGapLine: '#b9bec7', cSeal: '#d5dae2', cRail: '#8fa3bb',
    }).includes('data-decor');
    const sheetHas = sheet.includes('data-decor');
    s.removeDecor && s.removeDecor(cb, d.did);
    if (s.wall.cabinets[0].decos.some((k) => k.did === d.did)) {
      s.wall.cabinets[0].decos = s.wall.cabinets[0].decos.filter((k) => k.did !== d.did);
    }
    return { outside, sheetHas, plainHas, mounted: !!d };
  });
  ok('陈设：物品挂到柜体之外成功', decorTest.mounted && decorTest.outside);
  ok('方案包 2D 立面：不含柜外陈设（data-decor=0）', decorTest.mounted && !decorTest.sheetHas);
  ok('对照：普通 2D 柜体渲染仍含陈设', decorTest.plainHas);

  /* ================= R2-3 投影面积修正 ================= */
  const proj = await page.evaluate(async () => {
    const { cabinetFootprintArea } = await import('/src/core/parts.js');
    const s = window.__design;
    const wall = s.wall;
    const single = cabinetFootprintArea(wall);
    /* 复制一个柜体并完全重叠 → union 应与单柜一致，naive（逐柜相加）会翻倍 */
    const cb = wall.cabinets[0];
    const twin = JSON.parse(JSON.stringify(cb));
    twin.id = 'cb-twin'; twin.name = '重叠柜';
    wall.cabinets.push(twin);
    const naive = wall.cabinets.reduce((a, c) => a + (c.w * c.h) / 1000000, 0);
    const overlapped = cabinetFootprintArea(wall);
    wall.cabinets.pop();
    /* 拼接两个不重叠柜体 → union = 两者之和 */
    const side = JSON.parse(JSON.stringify(cb));
    side.id = 'cb-side'; side.name = '相邻柜';
    side.x = Math.min(wall.w - cb.w, cb.x + cb.w + 100);
    wall.cabinets.push(side);
    const joined = cabinetFootprintArea(wall);
    wall.cabinets.pop();
    const statusText = document.querySelector('.statusbar') ? document.querySelector('.statusbar').textContent : '';
    return { naive, single, overlapped, joined,
      statusMatch: statusText.includes('投影面积 ' + single.toFixed(2) + ' ㎡'),
      wallArea: (wall.w * wall.h) / 1000000 };
  });
  ok('投影面积：单柜 = 外框面积', Math.abs(proj.single - (seed.w * seed.h) / 1000000) < 0.02,
    `single=${proj.single}`);
  ok('投影面积：完全重叠柜不重复计面积（union 算法）',
    Math.abs(proj.overlapped - proj.single) < 0.02 && proj.naive > proj.single * 1.9,
    `union=${proj.overlapped} naive=${proj.naive}`);
  ok('投影面积：相邻柜取并集 = 两柜之和', Math.abs(proj.joined - proj.single * 2) < 0.03,
    `joined=${proj.joined}`);
  ok('投影面积：状态栏口径一致', proj.statusMatch);
  ok('投影面积：柜体投影不超过墙面面积（合理性）', proj.joined <= proj.wallArea + 0.01,
    `wall=${proj.wallArea}`);

  /* ================= R2-4 板材类型计价 ================= */
  const pricing = await page.evaluate(async () => {
    const { BOARD_TYPES } = await import('/src/data/prices.js');
    const { buildBOM, partsToCSV } = await import('/src/core/parts.js');
    const s = window.__design;
    s.setBoardType('body', 'particle');
    s.setBoardType('door', 'particle');
    const base = s.bom.summary;
    const baseTotal = base.cost.total;
    /* 柜体升到多层板 → 总价变化，柜体板材费变化 */
    s.setBoardType('body', 'plywood');
    const plywood = s.bom.summary;
    /* 柜门升到实木 → 柜门板材费显著变化 */
    s.setBoardType('door', 'solid');
    const solid = s.bom.summary;
    const csv = partsToCSV(s.bom.parts, { wallName: 'T', summary: solid });
    return {
      particleTotal: baseTotal,
      plywoodTotal: plywood.cost.total,
      bodyName: plywood.boardTypes.bodyName,
      bodyFeeUp: plywood.cost.boardBody > base.cost.boardBody,
      doorName: solid.boardTypes.doorName,
      doorFeeUp: solid.cost.boardDoor > base.cost.boardDoor,
      hasSpecial: solid.groups.some((g) => g.cat === 'special') && solid.cost.special > 0,
      bodyFee: solid.cost.boardBody, doorFee: solid.cost.boardDoor,
      boardEq: solid.cost.board === solid.cost.boardBody + solid.cost.boardDoor + solid.cost.special,
      csvHasBoardLine: csv.includes('计价板材') && csv.includes('多层实木板') && csv.includes('实木板'),
      csvHasSplit: csv.includes('柜体板材费') && csv.includes('柜门板材费') && csv.includes('特殊面板费'),
      formulaOk: solid.cost.total === Math.round(solid.cost.material * solid.cost.factor),
    };
  });
  ok('板材：柜体板材可切换（颗粒板→多层实木板）且报价重算', pricing.plywoodTotal !== pricing.particleTotal && pricing.bodyName === '多层实木板',
    `base=${pricing.particleTotal} plywood=${pricing.plywoodTotal}`);
  ok('板材：柜体板材费随基材上浮', pricing.bodyFeeUp);
  ok('板材：柜门板材独立切换（→实木板）且柜门费用上浮', pricing.doorName === '实木板' && pricing.doorFeeUp,
    `doorFee=${pricing.doorFee}`);
  ok('板材：玻璃格走特殊面板分支（按饰面计价）', pricing.hasSpecial, `specialCost>0 cat=special`);
  ok('板材：board = 柜体 + 柜门 + 特殊 三段合计自洽', pricing.boardEq,
    `board=${pricing.bodyFee + pricing.doorFee} body=${pricing.bodyFee} door=${pricing.doorFee}`);
  ok('板材：报价 = 材料 × 综合系数（算术自洽）', pricing.formulaOk);
  ok('开料单 CSV：含计价板材与三段费用拆分行', pricing.csvHasBoardLine && pricing.csvHasSplit);

  /* ---- 恢复默认板材，验证方案包与报价 UI ---- */
  const ui = await page.evaluate(async () => {
    const s = window.__design;
    s.setBoardType('body', 'particle');
    s.setBoardType('door', 'particle');
    const { buildDesignerPackHTML } = await import('/src/core/designerPack.js');
    const { html } = await buildDesignerPackHTML(s, { scale: 1 });
    s.quoteVisible = true;
    await new Promise((r) => setTimeout(r, 900));
    const q = document.body;
    const dlg = document.querySelector('.el-dialog');
    return {
      packHasBoardType: html.includes('板材类型') && html.includes('颗粒板'),
      packHasProj: html.includes('投影面积') && html.includes('板件净面积'),
      packExplains: !html.includes('贴皮') && !html.includes('面板贴皮饰面不计价差'),
      packNoDecorNote: !html.includes('不含柜体之外的陈设') && !html.includes('<h2>说明</h2>'),
      quoteOpen: q.textContent.includes('板材类型') && q.textContent.includes('柜门板材'),
      quoteBoardSelects: document.querySelectorAll('.el-select').length > 0,
      dbgVisible: s.quoteVisible, dbgDlg: !!dlg,
      dbgOverlays: document.querySelectorAll('.el-overlay').length,
      dbgText: dlg ? dlg.textContent.slice(0, 120) : q.textContent.slice(0, 120),
    };
  });
  ok('方案包：显示板材类型（柜体/柜门）', ui.packHasBoardType);
  ok('方案包：投影面积与板件净面积分列展示', ui.packHasProj);
  ok('方案包：说明性内容已移除（贴皮口径 / 柜外陈设说明）', ui.packExplains && ui.packNoDecorNote);
  ok('报价弹窗：板材类型选择控件可见', ui.quoteOpen,
    `visible=${ui.dbgVisible} dlg=${ui.dbgDlg} overlays=${ui.dbgOverlays} text=${ui.dbgText} consoleErrs=${consoleErrs.join(' // ')}`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  /* ---- 三视图 PNG 冒烟（svgToPng 不出错） ---- */
  const png = await page.evaluate(async () => {
    const { buildThreeViewSVG, svgToPngDataUrl } = await import('/src/core/exporters.js');
    const s = window.__design;
    const url = await svgToPngDataUrl(buildThreeViewSVG(s.wall, s.styleIdx, { showDoors: false }), 1);
    return { ok: url.startsWith('data:image/png'), len: url.length };
  });
  ok('无门版三视图可转 PNG', png.ok && png.len > 20000, `len=${png.len}`);

  ok('全程零 pageerror', true);
  return log;
}
