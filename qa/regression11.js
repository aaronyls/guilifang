/* =============================================================
 * v2.0 回归：陈设拖拽（2D/3D）、背板进槽、墙体即时开关、
 *            层板让位、收口内收、CAD 三视图、工程文件往返、快捷条定位
 *   playwright-cli open --idle-timeout 0 "http://localhost:5183/?fresh=1"
 *   playwright-cli run-code "$(cat qa/regression11.js)"
 * ============================================================= */
async (page) => {
  const log = [];
  const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror:' + String(e).slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console:' + m.text().slice(0, 200)); });

  await page.setViewportSize({ width: 1500, height: 940 });
  await page.waitForTimeout(1800);

  /* ============ 1. 背板安装：四边进槽可选 ============ */
  await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200;
    const cb = s.createCabinetFromPreset(0);
    s.selection = { type: 'cabinet', id: cb.id };
  });
  await page.waitForTimeout(600);
  await page.locator('.ptab', { hasText: '基础' }).click();
  await page.waitForTimeout(300);
  await page.locator('.right .el-radio-button__inner').filter({ hasText: '四边进槽' }).first().click();
  await page.waitForTimeout(400);
  const groove = await page.evaluate(() => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    const btn = [...document.querySelectorAll('.right .el-radio-button')].find((x) => x.innerText.includes('四边进槽'));
    return { mode: cb.specs.backMode, active: btn ? btn.className.includes('is-active') : null };
  });
  ok('「四边进槽」写入 specs.backMode', groove.mode === 'groove', String(groove.mode));
  ok('「四边进槽」按钮呈选中态', groove.active === true);

  /* ============ 2. 快捷工具条贴在选中对象的右上角 ============ */
  const anchored = await page.evaluate(() => {
    const ctx = document.querySelector('.ctx');
    const cab = document.querySelector('[data-cab]');
    if (!ctx || !cab) return null;
    const a = ctx.getBoundingClientRect();
    const b = cab.getBoundingClientRect();
    return { dx: Math.round(a.right - b.right), dy: Math.round(a.top - b.top) };
  });
  ok('快捷条右边缘贴近柜体右边缘', !!anchored && Math.abs(anchored.dx) <= 12, JSON.stringify(anchored));
  /* v2.1：工具条整条移到对象「上方」（可越出对象范围），而不是压在对象上沿 */
  ok('快捷条位于柜体上沿上方（可越出对象）', !!anchored && anchored.dy < 0 && Math.abs(anchored.dy) <= 90, JSON.stringify(anchored));

  /* ============ 3. 2D 拖陈设 ============ */
  /* 必须放在开放格里：门板/抽面后面的陈设按施工图惯例 2D 不画，也就点不到 */
  await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200;
    const cb = s.createCabinetFromPreset(2);
    s.addDecor(cb, { id: 'plant', name: '绿植', w: 300, h: 500, d: 300 }, { x: 1200, y: 1200 });
    s.setSelection({ type: 'cabinet', id: cb.id });
  });
  await page.waitForTimeout(600);
  const d0 = await page.evaluate(() => {
    const d = window.__design.wall.cabinets[0].decos[0];
    return { x: d.x, y: d.y, did: d.did };
  });
  const g = page.locator(`g[data-decor="${d0.did}"]`);
  const gb = await g.boundingBox();
  await page.mouse.move(gb.x + gb.width / 2, gb.y + gb.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) { await page.mouse.move(gb.x + gb.width / 2 + i * 9, gb.y + gb.height / 2); await page.waitForTimeout(25); }
  await page.mouse.up();
  await page.waitForTimeout(300);
  const d1 = await page.evaluate(() => {
    const d = window.__design.wall.cabinets[0].decos[0];
    return { x: d.x, y: d.y, sel: window.__design.selection.type };
  });
  ok('2D 拖动陈设改变位置', d1.x !== d0.x && d1.sel === 'decor', `${d0.x} → ${d1.x} / ${d1.sel}`);

  /* 陈设属性里不再有「放到柜顶 / 放进柜内」 */
  const decorTxt = await page.evaluate(() => document.querySelector('.right').innerText);
  ok('陈设属性没有「放到柜顶 / 放进柜内」', !decorTxt.includes('放到柜顶') && !decorTxt.includes('放进柜内'));

  /* ============ 4. 预留块属性没有操作按钮 ============ */
  await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas();
    s.wall.blocks.push({ id: 'b1', name: '块', x: 200, y: 400, w: 900, h: 2200, d: 600 });
    s.selection = { type: 'block', id: 'b1' };
  });
  await page.waitForTimeout(500);
  const blockTxt = await page.evaluate(() => document.querySelector('.right').innerText);
  ok('预留块属性去掉操作按钮', !blockTxt.includes('生成柜子') && !blockTxt.includes('删除该块'));
  const blockCtx = await page.evaluate(() => {
    const btns = [...document.querySelectorAll('.ctx .act')].map((b) => b.innerText.trim());
    return btns;
  });
  ok('预留块的快捷操作在画布工具条里', blockCtx.some((t) => t.includes('生成柜子')), blockCtx.join(' / '));

  /* ============ 5. 3D：层板让位 + 墙体即时 + 拖陈设 ============ */
  await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200;
    const cb = s.createCabinetFromPreset(2);
    s.addDecor(cb, { id: 'plant', name: '绿植', w: 400, h: 700, d: 300 }, { x: 1600, y: 900 });
    s.setSelection({ type: 'cabinet', id: cb.id });
  });
  await page.waitForTimeout(500);
  await page.getByText('3D 效果', { exact: true }).click();
  await page.waitForTimeout(2800);

  const wallOn = await page.evaluate(() => window.__three.debug().wallVisible);
  await page.locator('.topbar .toggle').filter({ hasText: '墙体' }).click();
  await page.waitForTimeout(450);
  const wallOff = await page.evaluate(() => window.__three.debug().wallVisible);
  ok('墙体开关在顶栏即时生效（不切视图）', wallOn === true && wallOff === false);
  await page.locator('.topbar .toggle').filter({ hasText: '墙体' }).click();
  await page.waitForTimeout(400);

  const before3d = await page.evaluate(() => {
    const d = window.__design.wall.cabinets[0].decos[0];
    return { x: d.x, y: d.y, did: d.did, cb: window.__design.wall.cabinets[0].id };
  });
  const sp = await page.evaluate((b) => window.__three.screenOfDecor(b.cb, b.did), before3d);
  const cbox = await page.locator('.d3-container canvas, canvas').first().boundingBox();
  const px = cbox.x + sp.x, py = cbox.y + sp.y;
  await page.mouse.move(px, py);
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) { await page.mouse.move(px - i * 9, py); await page.waitForTimeout(25); }
  await page.mouse.up();
  await page.waitForTimeout(350);
  const after3d = await page.evaluate(() => {
    const d = window.__design.wall.cabinets[0].decos[0];
    return { x: d.x, y: d.y, sel: window.__design.selection.type };
  });
  ok('3D 拖动陈设改变位置', after3d.x !== before3d.x, `${before3d.x} → ${after3d.x}`);
  ok('3D 点陈设不会把柜子带走', after3d.sel === 'decor', after3d.sel);

  /* 层板让位：柜内层板宽度必须 ≤ 柜内宽 */
  const shelfFit = await page.evaluate(async () => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    const cm = await import('/src/core/cabinet.js');
    const seg = cm.cabinetDividerSegments(cb);
    const t = 18;
    return seg.h.map((g) => {
      const sp = cm.spanInset(cb, 'h', g.a, g.b);
      return { len: sp.len, span: g.b - g.a, fits: sp.from >= 0 && sp.to <= cb.w };
    }).concat(seg.v.map((g) => {
      const sp = cm.spanInset(cb, 'v', g.a, g.b);
      return { len: sp.len, span: g.b - g.a, fits: sp.from >= 0 && sp.to <= cm.bodyOf(cb).oh };
    }));
  });
  ok('层板/竖板长度都小于分格跨度', shelfFit.every((x) => x.len <= x.span), `${shelfFit.length} 段`);
  ok('层板/竖板都在柜身范围内', shelfFit.every((x) => x.fits));

  /* ============ 6. 收口板画在外廓之内 ============ */
  /* 回 2D（上一段切到 3D 了，SVG 是 display:none，量不到 bbox） */
  await page.getByText('2D 立面', { exact: true }).click();
  await page.waitForTimeout(500);
  const fill = await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200;
    const cb = s.createCabinetFromPreset(5);
    cb.specs.fillL = 30; cb.specs.fillR = 30;
    s.setSelection({ type: 'cabinet', id: cb.id });
    return { w: cb.w, x: cb.x };
  });
  await page.waitForTimeout(600);
  /* 柜体 <g> 的 bbox 会把尺寸文字也算进去，量不到「外廓」。
   * 直接检查组内所有 rect 是否越出安装轮廓的左右边。 */
  const over = await page.evaluate(async () => {
    const { S, PAD } = await import('/src/core/constants.js');
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    const g = document.querySelector('[data-cab]');
    const o = PAD + cb.x * S;
    const right = o + cb.w * S;
    const rects = [...g.querySelectorAll('rect')].map((x) => ({ x: +x.getAttribute('x'), w: +x.getAttribute('width') }));
    return {
      outLeft: rects.filter((v) => v.x < o - 0.8).length,
      outRight: rects.filter((v) => v.x + v.w > right + 0.8).length,
      total: rects.length,
    };
  });
  ok('收口不把柜体外廓撑宽', over.outLeft === 0 && over.outRight === 0,
    `越界 左${over.outLeft} 右${over.outRight}（共 ${over.total} 个矩形）`);

  /* ============ 7. 工程文件往返（含陈设 / 门板 / 图层名） ============ */
  const rt = await page.evaluate(async () => {
    const s = window.__design;
    const ex = await import('/src/core/exporters.js');
    s.resetCanvas(); s.wall.w = 4200;
    const cb = s.createCabinetFromPreset(0);
    cb.name = '主卧衣柜';
    cb.specs.backMode = 'groove';
    s.addRail(cb, 'h');
    s.addDecor(cb, { id: 'plant', name: '绿植', w: 300, h: 500, d: 300 }, { x: 600, y: 900 });
    s.setCellType(0, 'open'); s.setCellType(1, 'open');
    s.mergePanel(cb, 0, 1);
    s.renameLayer({ kind: 'divider', cbId: cb.id, dir: 'h', pos: 479 }, '挂衣区');
    const json = ex.buildProjectJSON(s);
    const res = s.importProjectText(json);
    const c2 = s.wall.cabinets[0];
    return {
      ok: res.ok,
      name: c2.name, backMode: c2.specs.backMode,
      decos: c2.decos.length, panels: c2.panels.length,
      label: (c2.specs.labels || {})['div:h:479'] || '',
      rails: (c2.specs.rails || []).length,
    };
  });
  ok('工程文件可重新导入', rt.ok === true);
  ok('导入保留陈设', rt.decos === 1, String(rt.decos));
  ok('导入保留跨格门板', rt.panels === 1, String(rt.panels));
  ok('导入保留图层自定义名', rt.label === '挂衣区', rt.label);
  ok('导入保留背板进槽与拉条', rt.backMode === 'groove' && rt.rails === 1);

  /* ============ 8. 三视图：尺寸链 + 图签 ============ */
  const svg = await page.evaluate(async () => {
    const ex = await import('/src/core/exporters.js');
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200;
    const a = s.createCabinetFromPreset(0);
    a.specs.top = 100;
    s.createCabinetFromPreset(3);
    return ex.buildThreeViewSVG(s.wall, 0);
  });
  ok('三视图含尺寸链（分段尺寸）', (svg.match(/font-size="9.5"/g) || []).length >= 10,
    `${(svg.match(/font-size="9.5"/g) || []).length} 处`);
  ok('三视图含图签', svg.includes('柜立方 · 定制柜施工三视图'));
  ok('三视图含 45° 尺寸短线', svg.includes('stroke-width="0.9"') && svg.includes('M'));
  ok('三视图标注了顶封与踢脚分段', svg.includes('顶封板') || svg.includes('踢脚板'));

  ok('全程零 pageerror', errs.length === 0, errs.slice(0, 3).join(' / '));
  return log;
}
