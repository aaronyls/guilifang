async page => {
  const log = [];
  const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);
  const st = (fn) => page.evaluate(fn);

  await page.waitForTimeout(500);
  // 干净起点
  await page.evaluate(() => { const s = window.__design; s.resetCanvas(); });

  /* ---------- 4. 顶部工具栏已移除，改为上下文化操作条 ---------- */
  ok('4 顶部工具栏已移除', (await page.locator('.topbar .tool').count()) === 0 && (await page.locator('.topbar .tools').count()) === 0);
  ok('4 墙面提示添加柜体块', (await page.locator('.ctx-actions').first().innerText()).includes('添加柜体块'));

  /* ---------- 1&3. 添加柜体块 → 生成柜子（留空生效） ---------- */
  await page.locator('.ctx-actions button', { hasText: '添加柜体块' }).first().click();
  await page.waitForTimeout(400);
  const blk = await st(() => { const b = window.__design.wall.blocks[0]; return b ? { x: b.x, y: b.y, w: b.w, h: b.h } : null; });
  ok('4 添加柜体块落地放置', !!blk && blk.y + blk.h === 2800, JSON.stringify(blk));

  await page.locator('.ctx-actions button', { hasText: '生成柜子' }).first().click();
  await page.waitForTimeout(400);
  /* v1.6 起数值输入换成 DimInput（支持四则运算），按字段名定位而不是按序号 */
  const topInput = page.locator('.el-dialog .field').filter({ hasText: '顶封板高' }).first().locator('input');
  await topInput.fill('50');
  await topInput.press('Enter');
  await page.waitForTimeout(200);
  await page.getByRole('button', { name: '生成柜子' }).last().click();
  await page.waitForTimeout(600);

  const cab = await st(() => {
    const c = window.__design.wall.cabinets[0];
    return { y: c.y, h: c.h, top: c.specs.top, bottom: c.specs.bottom, cell: c.cells.map((x) => [x.y, x.h]), n: c.cells.length };
  });
  ok('3 顶部留空/底板离地写入规格', cab.top === 50 && cab.bottom === 100, JSON.stringify(cab));
  ok('3 柜身净高 = 块高 − 留空', Math.abs(cab.h - 50 - 100 - cab.cell[0][1]) < 1, `柜高 ${cab.h} 单元高 ${cab.cell[0][1]}`);

  const svg2d = await st(() => document.querySelector('.canvas-stage svg').outerHTML);
  /* v1.5 起：底部有脚线时不再是斜纹留空带，而是实板「踢脚板 100」 */
  ok('3 2D 立面显示留空带',
    svg2d.includes('顶部留空 50') && (svg2d.includes('底板离地 100') || svg2d.includes('踢脚板 100')));

  /* ---------- 1. 门板单/双开 + 左右开 ---------- */
  const cellBox = await page.evaluate(() => {
    const svg = document.querySelector('.canvas-stage svg');
    const r = svg.getBoundingClientRect();
    const wall = window.__design.wall;
    const S = 0.16, PAD = 70;
    const vbW = wall.w * S + PAD * 2, vbH = wall.h * S + PAD * 2;
    const c = window.__design.wall.cabinets[0];
    const cx = PAD + (c.x + c.w / 2) * S, cy = PAD + (c.y + c.specs.top + c.cells[0].h / 2) * S;
    return { x: r.left + (cx / vbW) * r.width, y: r.top + (cy / vbH) * r.height };
  });
  await page.mouse.click(cellBox.x, cellBox.y);
  await page.waitForTimeout(400);
  ok('1 点选面板', (await st(() => window.__design.selection.type)) === 'board');

  await page.getByRole('radio', { name: '门板', exact: true }).first().click({ force: true });
  await page.waitForTimeout(400);
  const isDoor = await st(() => { const s = window.__design; return s.wall.cabinets[0].cells[s.selection.boardIndex].type; });
  ok('1 面板可改为门板', isDoor === 'door', isDoor);

  // 单开（默认）→ 左开 → 右开
  await page.getByRole('radio', { name: '单门板' }).first().click({ force: true });
  await page.waitForTimeout(250);
  await page.getByRole('radio', { name: '左开' }).first().click({ force: true });
  await page.waitForTimeout(300);
  const leftOpen = await st(() => { const s = window.__design; const c = s.wall.cabinets[0].cells[s.selection.boardIndex]; return { leaves: c.leaves, hinge: c.hinge }; });
  await page.getByRole('radio', { name: '右开' }).first().click({ force: true });
  await page.waitForTimeout(400);
  const rightOpen = await st(() => { const s = window.__design; const c = s.wall.cabinets[0].cells[s.selection.boardIndex]; return { leaves: c.leaves, hinge: c.hinge }; });
  ok('1 单门板 + 左开/右开可切换', leftOpen.leaves === 1 && leftOpen.hinge === 'left' && rightOpen.hinge === 'right', JSON.stringify({ leftOpen, rightOpen }));

  const hingeSvg = await st(() => document.querySelector('.canvas-stage svg').outerHTML);
  ok('1 2D 标注门板开向', hingeSvg.includes('右开'));

  // 双开
  await page.getByRole('radio', { name: '双门板' }).first().click({ force: true });
  await page.waitForTimeout(400);
  const dbl = await st(() => { const s = window.__design; const c = s.wall.cabinets[0].cells[s.selection.boardIndex]; return { leaves: c.leaves }; });
  ok('1 双门板可切换', dbl.leaves === 2, JSON.stringify(dbl));
  await page.getByRole('radio', { name: '单门板' }).first().click({ force: true });
  await page.waitForTimeout(300);

  /* ---------- 2. 把手按真实尺寸渲染 ---------- */
  await page.getByRole('radio', { name: '条形' }).first().click({ force: true });
  await page.waitForTimeout(500);
  const handleSvg = await st(() => document.querySelector('.canvas-stage svg').outerHTML);
  const bars = [...handleSvg.matchAll(/<rect x="[\d.]+" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" rx="([\d.]+)" fill="#[0-9a-fA-F]{6}" stroke="rgba\(0,0,0,\.42\)"/g)]
    .map((m) => ({ w: +m[2], h: +m[3] }));
  const longest = bars.reduce((a, b) => Math.max(a, b.h, b.w), 0);
  ok('2 把手尺寸符合真实比例（≥128mm→20px）', longest >= 20, `最长 ${longest.toFixed(1)}px`);
  await page.screenshot({ path: 'qa/r-door-handle.png' });

  /* ---------- 5. 图层展开/收起 + 显隐 ---------- */
  const rowsBefore = await page.locator('.layer-tree .row').count();
  await page.locator('.layer-tree .lvl2 .arrow').first().click();
  await page.waitForTimeout(300);
  const rowsCollapsed = await page.locator('.layer-tree .row').count();
  await page.locator('.layer-tree .lvl2 .arrow').first().click();
  await page.waitForTimeout(300);
  const rowsAfter = await page.locator('.layer-tree .row').count();
  ok('5 面板展开/收起生效', rowsCollapsed < rowsBefore && rowsAfter === rowsBefore, `${rowsBefore}→${rowsCollapsed}→${rowsAfter}`);

  const eye = page.locator('.layer-tree .lvl2 .ey').first();
  await eye.click();
  await page.waitForTimeout(500);
  const hidden = await st(() => window.__design.wall.cabinets[0].hidden);
  const svgHidden = await st(() => document.querySelector('.canvas-stage svg').outerHTML);
  await eye.click();
  await page.waitForTimeout(400);
  const shown = await st(() => window.__design.wall.cabinets[0].hidden);
  ok('5 图层显隐生效', hidden === true && shown === false && !svgHidden.includes('顶部留空 50'), `hidden=${hidden} shown=${shown}`);

  /* ---------- 6. 画布重命名 / 清空 / 重置 ---------- */
  await page.locator('.canvas-item').first().dblclick();
  await page.waitForTimeout(300);
  const hasInput = await page.locator('.canvas-item .rename input').count();
  if (hasInput) {
    await page.locator('.canvas-item .rename input').fill('主卧衣柜墙');
    await page.locator('.canvas-item .rename input').press('Enter');
    await page.waitForTimeout(400);
  }
  const cname = await st(() => window.__design.wall.name);
  ok('5 画布重命名生效', cname === '主卧衣柜墙', cname);

  // 清空（走下拉菜单）
  await page.locator('.canvas-item .more').first().click();
  await page.waitForTimeout(300);
  await page.getByText('清空画布', { exact: true }).last().click();
  await page.waitForTimeout(400);
  const confirmBtn = page.locator('.el-message-box__btns button').last();
  await confirmBtn.click();
  await page.waitForTimeout(500);
  const afterClear = await st(() => window.__design.wall.cabinets.length);
  ok('6 清空画布生效', afterClear === 0, String(afterClear));

  // 重置：先加柜子再重置，尺寸回到默认
  await page.evaluate(() => {
    const s = window.__design;
    s.createCabinetFromPreset(0);
    s.wall.w = 3000; s.wall.h = 2400;
  });
  await page.waitForTimeout(400);
  await page.locator('.canvas-item .more').first().click();
  await page.waitForTimeout(300);
  await page.getByText('重置画布', { exact: true }).last().click();
  await page.waitForTimeout(400);
  await page.locator('.el-message-box__btns button').last().click();
  await page.waitForTimeout(500);
  const afterReset = await st(() => ({ w: window.__design.wall.w, h: window.__design.wall.h, n: window.__design.wall.cabinets.length }));
  ok('6 重置画布生效', afterReset.w === 4200 && afterReset.h === 2800 && afterReset.n === 0, JSON.stringify(afterReset));

  /* ---------- 7. 3D：白墙 / 厚墙 / 光标中心缩放 / 留空 ---------- */
  await page.evaluate(() => { const s = window.__design; s.createCabinetFromPreset(0); s.setSelection({ type: 'wall' }); });
  await page.waitForTimeout(400);
  await page.getByText('3D 效果', { exact: true }).click();
  await page.waitForTimeout(2200);
  const d3 = await page.evaluate(async () => { const m = await import('/src/core/sceneBridge.js'); return m.getThreeApi().debug(); });
  ok('7 墙面为白色', d3.wallColor && d3.wallColor !== 'd6dae1' && parseInt(d3.wallColor.slice(1, 3), 16) > 220, d3.wallColor);
  ok('7 墙面加厚（150mm）', d3.wallT === 1.5, String(d3.wallT));
  const expY = await page.evaluate(() => {
    const w = window.__design.wall; const c = w.cabinets[0];
    return +(((w.h - (c.y + c.h)) * 0.01)).toFixed(2);
  });
  ok('7 3D 柜体落地贴墙（与 2D 同向）', d3.cabs.length === 1 && Math.abs(d3.cabs[0][1] - expY) < 0.05, `实际 ${JSON.stringify(d3.cabs)} 期望 y=${expY}`);

  const t0 = d3.target;
  const box = await page.locator('.d3-container').boundingBox();
  await page.mouse.move(box.x + box.width * 0.32, box.y + box.height * 0.38);
  await page.waitForTimeout(200);
  for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, -120); await page.waitForTimeout(150); }
  await page.waitForTimeout(500);
  const d3b = await page.evaluate(async () => { const m = await import('/src/core/sceneBridge.js'); return m.getThreeApi().debug(); });
  const moved = Math.abs(d3b.target[0] - t0[0]) + Math.abs(d3b.target[1] - t0[1]);
  ok('7 滚轮以光标为中心缩放', moved > 0.3 && d3b.dist < d3.dist, `target ${JSON.stringify(t0)}→${JSON.stringify(d3b.target)} dist ${d3.dist}→${d3b.dist}`);
  await page.screenshot({ path: 'qa/r-3d.png' });

  /* ---------- 7. 重置视角不报错 ---------- */
  try {
    await page.locator('.d3-reset').click({ force: true });
    await page.waitForTimeout(700);
    ok('7 重置视角可用', true);
  } catch (e) {
    ok('7 重置视角可用', false, e.message.slice(0, 80));
  }

  return JSON.stringify(log);
}
