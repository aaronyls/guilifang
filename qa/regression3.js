async page => {
  const log = [];
  const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);
  const st = (fn) => page.evaluate(fn);

  await page.waitForTimeout(400);
  await page.evaluate(() => window.__design.resetCanvas());
  await page.waitForTimeout(300);

  /* 预置柜子 + 顶部留空 */
  await page.evaluate(() => { window.__design.createCabinetFromPreset(0); });
  await page.waitForTimeout(500);
  const c0 = await st(() => { const c = window.__design.wall.cabinets[0]; return { y: c.y, h: c.h, bottom: c.specs.bottom, top: c.specs.top, leaves: c.cells.map((x) => x.leaves) }; });
  ok('预置柜子落地放置', c0.y + c0.h === 2800, JSON.stringify(c0));
  ok('门板自动单/双开', c0.leaves.includes(1), JSON.stringify(c0.leaves));

  // 面板里把顶部留空设为 200（顶到天花后）
  await page.evaluate(() => { const s = window.__design; s.setSelection({ type: 'cabinet', id: s.wall.cabinets[0].id }); });
  await page.waitForTimeout(400);
  /* v1.8 起柜体属性分 Tab，收口相关按钮在「收口」页 */
  await page.locator('.ptab', { hasText: '收口' }).click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: '顶到天花' }).click();
  await page.waitForTimeout(500);
  const c1 = await st(() => { const c = window.__design.wall.cabinets[0]; return { y: c.y, h: c.h, top: c.specs.top, bottom: c.specs.bottom }; });
  ok('「顶到天花」把差量计入顶部留空', c1.y === 0 && c1.h === 2800 && c1.top === 400, JSON.stringify(c1));

  const svg = await st(() => document.querySelector('.canvas-stage svg').outerHTML);
  ok('2D 显示顶部留空 400', svg.includes('顶部留空 400'));
  await page.screenshot({ path: 'qa/r2-gap400.png' });

  /* ---------- 导出：三项全选 ---------- */
  const files = [];
  page.on('download', async (d) => {
    const p = './qa/dl/' + d.suggestedFilename();
    await d.saveAs(p);
    files.push(d.suggestedFilename());
  });
  await page.getByRole('button', { name: '导出' }).click();
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: '开始导出' }).click();
  await page.waitForTimeout(4500);
  ok('导出生成 3D 效果图/三视图/工程文件', files.length >= 3, JSON.stringify(files));

  /* ---------- 3D 内编辑 ---------- */
  await page.getByText('3D 效果', { exact: true }).click();
  await page.waitForTimeout(2200);
  await page.evaluate(() => window.__design.setSelection({ type: 'wall' }));
  await page.waitForTimeout(300);
  const box = await page.locator('.d3-container').boundingBox();
  await page.mouse.click(box.x + box.width * 0.46, box.y + box.height * 0.55);
  await page.waitForTimeout(500);
  const sel = await st(() => JSON.stringify(window.__design.selection));
  ok('3D 内可点选柜体', sel.includes('cabinet') || sel.includes('board'), sel);

  const before = await st(() => { const c = window.__design.wall.cabinets[0]; return [c.x, c.y]; });
  await page.mouse.move(box.x + box.width * 0.46, box.y + box.height * 0.55);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.56, box.y + box.height * 0.55, { steps: 14 });
  await page.mouse.up();
  await page.waitForTimeout(600);
  const after = await st(() => { const c = window.__design.wall.cabinets[0]; return [c.x, c.y]; });
  ok('3D 内可拖拽移动柜体', after[0] !== before[0], `${JSON.stringify(before)}→${JSON.stringify(after)}`);
  await page.screenshot({ path: 'qa/r3-3d-edit.png' });

  /* ---------- 上下文操作条不越界 ---------- */
  const inside = await page.evaluate(() => {
    const ctx = document.querySelector('.ctx');
    const area = document.querySelector('.canvas-area');
    if (!ctx || !area) return null;
    const a = ctx.getBoundingClientRect();
    const b = area.getBoundingClientRect();
    return { right: Math.round(a.right), areaRight: Math.round(b.right), ok: a.right <= b.right + 1 && a.left >= b.left };
  });
  ok('上下文操作条在画布内', !!inside && inside.ok, JSON.stringify(inside));

  /* ---------- 暗色模式 ---------- */
  await page.locator('.topbar .ibtn').last().click();
  await page.waitForTimeout(900);
  await page.screenshot({ path: 'qa/r-dark-3d.png' });
  const darkBg = await st(() => document.documentElement.classList.contains('dark'));
  ok('暗色模式切换', darkBg === true);
  await page.getByText('2D 立面', { exact: true }).click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'qa/r-dark-2d.png' });

  return JSON.stringify(log);
}
