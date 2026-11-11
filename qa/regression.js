// 柜立方 · 10 项需求回归脚本（通过 playwright-cli run-code 执行）
// 用法：playwright-cli open http://localhost:5183/ ; playwright-cli run-code "$(cat qa/regression.js)"
async page => {
  const S = 0.16, PAD = 70;
  const R = [];
  const ok = (n, pass, extra) => R.push({ n, pass, extra });

  const toScreen = async (mmx, mmy) => {
    const box = await page.locator('.canvas-stage svg').boundingBox();
    const vbW = 4200 * S + PAD * 2, vbH = 2800 * S + PAD * 2;
    return { x: box.x + (PAD + mmx * S) / vbW * box.width, y: box.y + (PAD + mmy * S) / vbH * box.height };
  };
  const cells = () => page.evaluate(() => window.__design.wall.cabinets[0].cells.map(c => [c.x, c.y, c.w, c.h]));
  const reset = async () => { await page.reload(); await page.waitForTimeout(900); };

  await page.getByText('衣柜', { exact: true }).click();
  await page.waitForTimeout(400);

  // 1. 分层数量可输入（默认2）
  await page.getByText('横分层', { exact: true }).click();
  await page.waitForTimeout(400);
  const defCount = await page.locator('.el-dialog .el-input-number input').first().inputValue();
  await page.locator('.quick button').nth(1).click(); // 3 份
  await page.getByRole('button', { name: '确定分层' }).click();
  await page.waitForTimeout(500);
  const c3 = await cells();
  const has800 = c3.some(c => c[1] === 800), has1600 = c3.some(c => c[1] === 1600);
  ok('1a 分层数量默认2/可输入3并均分', defCount === '2' && has800 && has1600, `默认=${defCount}`);

  // 1b 拖拽层板
  let p = await toScreen(900, 800);
  await page.mouse.move(p.x, p.y); await page.mouse.down();
  let q = await toScreen(900, 1100);
  await page.mouse.move(q.x, q.y, { steps: 10 }); await page.mouse.up();
  await page.waitForTimeout(400);
  const selDiv = await page.evaluate(() => JSON.stringify(window.__design.selection));
  const moved = (await cells()).some(c => Math.abs(c[1] - 1100) < 8);
  ok('1b 层板可上下拖拽', moved && selDiv.includes('divider'), selDiv);

  // 1c 删除层板
  await page.getByRole('button', { name: '删除该层板' }).click();
  await page.waitForTimeout(400);
  const afterDel = await cells();
  ok('1c 层板可选中并删除（合并两侧）', afterDel.length < c3.length, `${c3.length} → ${afterDel.length}`);

  // 2. 开放格不可删除 + 可拖拽改大小
  await reset();
  await page.getByText('柜体块', { exact: true }).click(); await page.waitForTimeout(300);
  await page.getByRole('button', { name: /生成柜子/ }).first().click(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '生成柜子' }).last().click(); await page.waitForTimeout(500);
  p = await toScreen(400, 1100); await page.mouse.click(p.x, p.y); await page.waitForTimeout(300);
  await page.keyboard.press('Delete'); await page.waitForTimeout(400);
  const stillOne = await page.evaluate(() => window.__design.wall.cabinets[0].cells.length);
  const warn = await page.evaluate(() => [...document.querySelectorAll('.el-message')].map(e => e.innerText).join('|'));
  const beforeSize = await page.evaluate(() => window.__design.wall.cabinets[0].h);
  const from = await toScreen(400, 2200), to = await toScreen(400, 2450);
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 10 }); await page.mouse.up();
  await page.waitForTimeout(400);
  const afterSize = await page.evaluate(() => window.__design.wall.cabinets[0].h);
  ok('2 开放格不可删除 / 可拖拽改大小', stillOne === 1 && warn.includes('开放格不可删除') && afterSize > beforeSize, `${beforeSize}→${afterSize}`);

  // 3. 暗色模式弹窗
  await reset();
  await page.locator('.topbar .ibtn').last().click(); await page.waitForTimeout(400);
  await page.getByText('柜体块', { exact: true }).click(); await page.waitForTimeout(300);
  await page.getByRole('button', { name: /生成柜子/ }).first().click(); await page.waitForTimeout(600);
  const darkBg = await page.evaluate(() => {
    const d = document.querySelector('.el-dialog');
    return d ? getComputedStyle(d).backgroundColor : null;
  });
  const isDarkBg = darkBg && darkBg !== 'rgb(255, 255, 255)';
  ok('3 生成柜子弹窗适配暗色', !!isDarkBg, darkBg);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);

  // 4/9. 3D 墙面 / 材质 / 上下方向
  await reset();
  await page.getByText('衣柜', { exact: true }).click(); await page.waitForTimeout(300);
  await page.getByText('原木', { exact: true }).click(); await page.waitForTimeout(300);
  await page.getByText('3D 效果', { exact: true }).click(); await page.waitForTimeout(1800);
  const dbg = await page.evaluate(async () => { const m = await import('/src/core/sceneBridge.js'); return m.getThreeApi().debug(); });
  const texOk = await page.evaluate(async () => {
    const m = await import('/src/core/textures3d.js');
    const mat = m.getMatSized(window.THREE, 'oak', 18, 24);
    return !!mat.map;
  });
  // 9. 3D 与 2D 上下方向一致：柜体 y=0 时，3D 底部应贴墙顶（world y = 28-24 = 4），而非贴地
  const upOk = dbg.cabs && dbg.cabs.length && dbg.cabs[0][1] > 1;
  ok('4/9 实体墙+材质贴图+2D/3D 方向一致', dbg.children >= 3 && texOk && upOk, JSON.stringify(dbg) + ' map=' + texOk);
  await page.screenshot({ path: 'qa/3d.png' });

  // 7. 3D 内编辑（点选 + 拖拽）
  const beforeXY = await page.evaluate(() => { const c = window.__design.wall.cabinets[0]; return [c.x, c.y]; });
  await page.mouse.click(430, 350); await page.waitForTimeout(400);
  const sel3d = await page.evaluate(() => JSON.stringify(window.__design.selection));
  await page.mouse.move(430, 350); await page.mouse.down();
  await page.mouse.move(560, 350, { steps: 10 }); await page.mouse.up();
  await page.waitForTimeout(400);
  const afterXY = await page.evaluate(() => { const c = window.__design.wall.cabinets[0]; return [c.x, c.y]; });
  ok('7 3D 视图可选可拖拽编辑', sel3d.includes('cb1') && (beforeXY[0] !== afterXY[0]), `${beforeXY} → ${afterXY}`);

  // 5. 单元格内分层不影响其他格
  await reset();
  await page.getByText('衣柜', { exact: true }).click(); await page.waitForTimeout(300);
  p = await toScreen(900, 600); await page.mouse.click(p.x, p.y); await page.waitForTimeout(300);
  const othersBefore = await page.evaluate(() => window.__design.wall.cabinets[0].cells.filter(c => c.x === 0 || c.x === 1200).map(c => [c.x, c.y, c.w, c.h]));
  await page.getByText('纵分层', { exact: true }).click(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '确定分层' }).click(); await page.waitForTimeout(500);
  const othersAfter = await page.evaluate(() => window.__design.wall.cabinets[0].cells.filter(c => c.x === 0 || c.x === 1200).map(c => [c.x, c.y, c.w, c.h]));
  const midSplit = await page.evaluate(() => window.__design.wall.cabinets[0].cells.some(c => c.x === 900));
  ok('5 选中单元格分层只作用于该格', JSON.stringify(othersBefore) === JSON.stringify(othersAfter) && midSplit, `中间列拆出 x=900:${midSplit}`);

  // 8. 工具条无 面板/把手/测量
  const toolText = await page.evaluate(() => [...document.querySelectorAll('.topbar .tool')].map(e => e.innerText.trim()).join(','));
  ok('8 已移除 面板/把手/测量', !/面板|把手|测量/.test(toolText), toolText);

  // 10. 把手设置可用
  p = await toScreen(300, 1200); await page.mouse.click(p.x, p.y); await page.waitForTimeout(300);
  await page.getByRole('radio', { name: '圆点' }).first().click({ force: true }); await page.waitForTimeout(400);
  const hv = await page.evaluate(() => window.__design.wall.cabinets[0].cells[window.__design.selection.boardIndex].handle);
  ok('10 面板把手设置生效', hv === 'dot', hv);

  // 6. 导出（三视图 SVG 生成 + 效果图接口）
  const exp = await page.evaluate(async () => {
    const ex = await import('/src/core/exporters.js');
    const sb = await import('/src/core/sceneBridge.js');
    const svg = ex.buildThreeViewSVG(window.__design.wall, 0);
    const png = await ex.svgToPngDataUrl(svg, 1);
    const json = ex.buildProjectJSON(window.__design);
    return { svgLen: svg.length, pngLen: png.length, jsonLen: json.length, has3d: !!sb.getThreeApi() };
  });
  ok('6 导出：三视图/工程文件/效果图可用', exp.svgLen > 2000 && exp.pngLen > 5000 && exp.jsonLen > 500 && exp.has3d, JSON.stringify(exp));

  return JSON.stringify(R, null, 1);
}
