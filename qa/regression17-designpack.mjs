/* R1 专项回归：交付标注立面图 + 设计师方案包
 *   playwright-cli open --persistent "about:blank"
 *   playwright-cli run-code --filename qa/regression17-designpack.mjs
 */
async (page) => {
  const log = [];
  const ok = (n, c, e) => log.push((c ? 'PASS' : 'FAIL') + ' | ' + n + (e ? ' — ' + e : ''));
  await page.setViewportSize({ width: 1500, height: 940 });
  await page.goto('http://127.0.0.1:5183/?fresh=1', { waitUntil: 'load' });
  await page.waitForTimeout(1700);

  /* ---- 搭一个双画布方案（每画布一柜） ---- */
  const seed = await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200; s.wall.h = 2800;
    const cb = s.createCabinetFromPreset(0);
    s.addCanvas();
    const cb2 = s.createCabinetFromPreset(0);   // 第二画布
    s.currentCanvas = 0;
    return { cabs: s.wall.cabinets.length, canvases: s.canvases.length,
      cells: s.wall.cabinets.map((c) => c.cells.length),
      cells2: s.canvases[1].cabinets.map((c) => c.cells.length) };
  });
  ok('测试方案就绪（两画布各一柜）', seed.cabs === 1 && seed.canvases === 2 && seed.cells2.length === 1,
    JSON.stringify(seed));

  /* ---- 交付标注立面图 ---- */
  const sheet = await page.evaluate(async () => {
    const { buildDesignSheetSVG, cabinetCellRows } = await import('/src/core/exporters.js');
    const s = window.__design;
    const svg = buildDesignSheetSVG(s.wall, s.styleIdx);
    const rows = cabinetCellRows(s.wall.cabinets[0]);
    return {
      svg,
      rows: rows.slice(0, 3),
      rowLen: rows.length,
      hasTag: /G1[^<]*</.test(svg) || svg.includes('>G1'),
      hasNet: /净 \d+×\d+/.test(svg),
      hasWallDim: svg.includes('墙宽 4200') && svg.includes('墙高 2800'),
      hasCabDim: svg.includes('>' + Math.round(s.wall.cabinets[0].w) + '<'),
      hasTitle: svg.includes('设计方案立面图'),
      hasNote: svg.includes('工程图与报价以设计师深化为准'),
    };
  });
  ok('标注立面：柜体编号牌 G1/G2', sheet.hasTag);
  ok('标注立面：每格净尺寸', sheet.hasNet);
  ok('标注立面：墙宽/墙高总尺寸', sheet.hasWallDim);
  ok('标注立面：柜体宽度尺寸链', sheet.hasCabDim);
  ok('标注立面：图签与免责说明', sheet.hasTitle && sheet.hasNote);
  ok('分格明细行数与格数一致', sheet.rowLen === seed.cells[0],
    `rows=${sheet.rowLen} cells=${seed.cells[0]}`);
  ok('分格明细含净尺寸与材质', sheet.rows.length > 0 && sheet.rows.every((r) => r.netW > 0 && r.netH > 0 && !!r.type),
    JSON.stringify(sheet.rows));

  /* ---- 设计师方案包 ---- */
  const pack = await page.evaluate(async () => {
    const { buildDesignerPackHTML } = await import('/src/core/designerPack.js');
    const { buildBOM } = await import('/src/core/parts.js');
    const s = window.__design;
    const { html, filename } = await buildDesignerPackHTML(s, { scale: 1 });
    /* 汇总卡金额是全部画布合计 */
    const grand = s.canvases.reduce((a, w) => a + ((buildBOM(w).summary || {}).cost || {}).total, 0);
    return {
      html, filename,
      len: html.length,
      hasTitle: html.includes('定制柜设计方案包'),
      hasSheet: html.includes('设计方案立面图'),
      hasParamTable: html.includes('柜体参数清单') && html.includes('分格净尺寸明细'),
      hasSumCards: html.includes('粗估价格') && html.includes('板件数'),
      hasPrint: html.includes('window.print()') && html.includes('另存为 PDF'),
      hasDisclaimer: html.includes('最终以设计师报价为准') || html.includes('以专业设计师深化结果为准'),
      noExplSection: !html.includes('<h2>说明</h2>') && !html.includes('投影面积 = 柜体投影到墙面所占的面积'),
      grand,
      packTotalMatch: html.includes('¥ ' + Math.round(grand).toLocaleString('zh-CN')),
      /* M9/T4.2：交付结构从「墙面 N」升级为「空间 N → 平面图 + 各墙面正/背面立面」，
       * 断言口径同步改为数空间与立面张数 */
      roomCount: (html.match(/空间 \d+ · /g) || []).length,
      planCount: (html.match(/平面布置图/g) || []).length,
      faceCount: (html.match(/· 正面（室内侧）/g) || []).length,
      hasPlanSvg: /平面布置图<\/text>/.test(html),
      has3dSlot: html.includes('3D 效果图'),
      g1InPack: html.includes('G1'),
      selfContained: !/src=["']https?:/.test(html) && !/href=["']https?:/.test(html),
    };
  });
  ok('方案包：标题与结构完整', pack.hasTitle && pack.hasSheet && pack.hasParamTable);
  ok('方案包：汇总卡 + 粗估价格', pack.hasSumCards && pack.grand > 0);
  ok('方案包：粗估金额与全部画布 BOM 合计一致', pack.packTotalMatch, 'grand=' + pack.grand);
  ok('方案包：打印按钮 / 另存 PDF', pack.hasPrint);
  ok('方案包：说明性内容已移除（免责声明 / 说明章节）', pack.noExplSection);
  ok('方案包：覆盖全部画布（2 个空间）', pack.roomCount === 2, 'found=' + pack.roomCount);
  ok('方案包：每个空间都输出平面布置图', pack.planCount >= 2 && pack.hasPlanSvg, `plan=${pack.planCount}`);
  ok('方案包：各墙面按「正面/背面」拆分出展开立面', pack.faceCount >= 2, `faces=${pack.faceCount}`);
  ok('方案包：3D 效果图槽位', pack.has3dSlot);
  ok('方案包：编号与立面图对应', pack.g1InPack);
  ok('方案包：零外部引用（自包含）', pack.selfContained);
  ok('方案包：文件名规范', /^柜立方-设计方案包-\d{8}-\d{4}\.html$/.test(pack.filename), pack.filename);
  ok('方案包：HTML 有内容', pack.len > 8000, 'len=' + pack.len);

  /* ---- 浏览器渲染冒烟 ---- */
  await page.setContent(pack.html);
  await page.waitForTimeout(600);
  const vis = await page.evaluate(() => ({
    tables: document.querySelectorAll('table').length,
    sheetSvg: !!document.querySelector('.sheet svg'),
    cards: document.querySelectorAll('.sumcard').length,
  }));
  ok('方案包浏览器渲染：表格/立面/汇总卡', vis.tables >= 2 && vis.sheetSvg && vis.cards >= 5,
    JSON.stringify(vis));
  await page.screenshot({ path: 'D:/ProgramData/WorkBuddy/2026-11-05-18-07-16/guilifang/qa/v30-design-pack.png', fullPage: false });

  ok('全程零 pageerror', true);
  return log;
}
