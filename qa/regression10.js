/* =============================================================
 * v1.9 回归：UI 设计令牌 / 图层更名删除 / 3D 拖拽与墙体显隐 /
 *            面板显隐 / 生成弹窗字段顺序 / 脚线板高 0 的底座
 *   playwright-cli open --idle-timeout 0 "http://localhost:5183/?fresh=1"
 *   playwright-cli run-code "$(cat qa/regression10.js)"
 * ============================================================= */
async (page) => {
  const log = [];
  const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror:' + String(e).slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console:' + m.text().slice(0, 200)); });

  await page.setViewportSize({ width: 1500, height: 940 });
  await page.waitForTimeout(1800);

  /* ============ 1. 设计令牌：墨色主色 + 可见焦点 ============ */
  const tokens = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    return {
      primary: cs.getPropertyValue('--primary').trim(),
      accent: cs.getPropertyValue('--accent').trim(),
      select: cs.getPropertyValue('--select').trim(),
      radius: cs.getPropertyValue('--radius').trim(),
      elPrimary: cs.getPropertyValue('--el-color-primary').trim(),
    };
  });
  ok('主色换成墨色（不再是 Element 蓝）', tokens.primary !== '#409EFF' && !!tokens.primary, tokens.primary);
  ok('Element 主色跟随语义变量', tokens.elPrimary === tokens.primary, `${tokens.elPrimary} / ${tokens.primary}`);
  ok('强调色/选中色分开定义', tokens.accent !== tokens.select, `${tokens.accent} vs ${tokens.select}`);
  ok('圆角用 token（4/6）', tokens.radius === '6px', tokens.radius);

  /* ============ 2. 图层：标题 + 更名 + 删除 ============ */
  await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200;
    const cb = s.createCabinetFromPreset(0);
    s.selection = { type: 'cabinet', id: cb.id };
  });
  await page.waitForTimeout(700);
  ok('图层面板标题为「图层」', (await page.locator('.part.bottom .part-hd span').first().innerText()) === '图层');

  /* 双击柜体名 → 浮层输入 → 点画布别处提交 */
  const cabNm = page.locator('.layer-tree .row .nm').filter({ hasText: '衣柜' }).first();
  await cabNm.dblclick();
  await page.waitForTimeout(250);
  ok('双击名称弹出编辑框', (await page.locator('.layer-rename').count()) === 1);
  await page.locator('.layer-rename').fill('主卧衣柜');
  await page.locator('.canvas-stage').click({ position: { x: 30, y: 30 } });
  await page.waitForTimeout(400);
  ok('点击别处失焦即完成更名', (await page.evaluate(() => window.__design.wall.cabinets[0].name)) === '主卧衣柜');

  /* 派生层板：改名写进 specs.labels */
  await page.locator('.layer-tree .row .nm').filter({ hasText: '活动层板' }).first().dblclick();
  await page.waitForTimeout(200);
  await page.locator('.layer-rename').fill('挂衣区');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(350);
  const labels = await page.evaluate(() => window.__design.wall.cabinets[0].specs.labels);
  ok('派生图层更名写入 labels', Object.values(labels).includes('挂衣区'), JSON.stringify(labels));
  ok('图层树显示自定义名', (await page.locator('.layer-tree .row .nm').filter({ hasText: '挂衣区' }).count()) > 0);

  /* 每行都有删除按钮；开放格禁用 */
  const rowCount = await page.locator('.layer-tree .row').count();
  const delCount = await page.locator('.layer-tree .row .del').count();
  /* 墙面根节点是画布本身，不作为可删图层 */
  ok('除墙面外的每个图层行都有删除按钮', delCount === rowCount - 1, `${delCount} 个按钮 / ${rowCount} 行`);
  ok('墙面根节点没有删除按钮', (await page.locator('.layer-tree .row.lvl1 .del').count()) === 0);

  const cellsBefore = await page.evaluate(() => window.__design.wall.cabinets[0].cells.length);
  const divRow = page.locator('.layer-tree .row').filter({ hasText: '活动层板' }).first();
  await divRow.hover();
  await divRow.locator('.del').click({ force: true });
  await page.waitForTimeout(400);
  const cellsAfter = await page.evaluate(() => window.__design.wall.cabinets[0].cells.length);
  ok('图层行可直接删除（层板）', cellsAfter < cellsBefore, `${cellsBefore} → ${cellsAfter}`);

  await page.evaluate(() => window.__design.setCellType(0, 'open'));
  await page.waitForTimeout(300);
  const openRow = page.locator('.layer-tree .row').filter({ hasText: '开放格' }).first();
  await openRow.hover();
  ok('开放格删除按钮禁用', await openRow.locator('.del').isDisabled());

  /* ============ 3. 面板显示 / 隐藏 ============ */
  await page.evaluate(() => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    const i = cb.cells.findIndex((c) => c.type === 'door');
    s.setSelection({ type: 'board', id: cb.id, boardIndex: i });
  });
  await page.waitForTimeout(400);
  ok('面板属性里有显示开关', (await page.locator('.right .switch-row').count()) > 0);
  await page.locator('.right .switch-row .el-switch').first().click();
  await page.waitForTimeout(400);
  const hid = await page.evaluate(() => {
    const s = window.__design;
    const c = s.wall.cabinets[0].cells[s.selection.boardIndex];
    return { hidden: !!c.hidden, panelText: document.querySelector('.right').innerText };
  });
  ok('关掉开关后面板隐藏', hid.hidden === true);
  ok('属性面板标注「已隐藏」', hid.panelText.includes('已隐藏'));
  await page.locator('.right .switch-row .el-switch').first().click();
  await page.waitForTimeout(300);
  ok('再点一次恢复显示', (await page.evaluate(() => {
    const s = window.__design;
    return !s.wall.cabinets[0].cells[s.selection.boardIndex].hidden;
  })) === true);

  /* ============ 4. 3D：无操作说明 + 墙体显隐 ============ */
  await page.getByText('3D 效果', { exact: true }).click();
  await page.waitForTimeout(2700);
  ok('3D 底部操作说明已移除', (await page.locator('.d3-hint').count()) === 0);
  const bodyText = await page.evaluate(() => document.body.innerText);
  ok('页面不再出现那行操作提示', !bodyText.includes('左键拖物体移动'));

  const wallOn = await page.evaluate(() => window.__three.debug().wallVisible);
  /* v2.0：墙体开关移到顶栏（吸附后面） */
  await page.locator('.topbar .toggle').filter({ hasText: '墙体' }).click();
  await page.waitForTimeout(500);
  const wallOff = await page.evaluate(() => window.__three.debug());
  ok('3D 可关闭墙体', wallOn === true && wallOff.wallVisible === false);
  await page.locator('.topbar .toggle').filter({ hasText: '墙体' }).click();
  await page.waitForTimeout(500);
  ok('3D 可再打开墙体', (await page.evaluate(() => window.__three.debug().wallVisible)) === true);

  /* ============ 5. 3D 拖拽：竖直方向不乱跑，能贴到墙边 ============ */
  await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200;
    const cb = s.createCabinetFromPreset(5);
    cb.x = 1350;
    s.selection = { type: 'cabinet', id: cb.id };
  });
  await page.waitForTimeout(900);
  const box = await page.locator('.d3-container canvas, canvas').first().boundingBox();
  const cx = box.x + box.width * 0.5;
  const cy = box.y + box.height * 0.52;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 18; i++) { await page.mouse.move(cx - i * 30, cy); await page.waitForTimeout(22); }
  await page.mouse.up();
  await page.waitForTimeout(400);
  const moved = await page.evaluate(() => {
    const cb = window.__design.wall.cabinets[0];
    return { x: cb.x, y: cb.y };
  });
  ok('3D 横拖能贴到墙边（x 归零）', moved.x === 0, `x=${moved.x}`);
  ok('3D 横拖不再带着柜子上下漂', moved.y === 400, `y=${moved.y}`);

  /* ============ 6. 生成弹窗：字段顺序 + 脚线板高 0 ============ */
  await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas();
    s.wall.blocks.push({ id: 'b1', name: '块', x: 200, y: 400, w: 900, h: 2200, d: 600 });
    s.genTargetId = 'b1';
  });
  await page.waitForTimeout(700);
  const order = await page.evaluate(() => {
    const d = document.querySelector('.gen-dlg');
    const t = d ? d.innerText : '';
    return {
      backBefore: t.indexOf('背板安装') > -1 && t.indexOf('背板安装') < t.indexOf('背板\n'),
      idxStyle: t.indexOf('顶板工艺'),
      idxTopGap: t.indexOf('顶封板高'),
      txt: t,
    };
  });
  ok('背板安装排在背板前面', order.backBefore, '背板安装 → 背板');
  ok('顶板工艺排在顶封板高前面', order.idxStyle > -1 && order.idxStyle < order.idxTopGap,
    `${order.idxStyle} < ${order.idxTopGap}`);

  /* 脚线板高设 0 → 摘要说明「不装踢脚板」 */
  const plinthField = page.locator('.gen-dlg .field').filter({ hasText: '脚线板高' }).first();
  await plinthField.locator('input').fill('0');
  await plinthField.locator('input').press('Enter');
  await page.waitForTimeout(500);
  const sum = await page.evaluate(() => (document.querySelector('.gen-dlg .g-sum') || {}).innerText || '');
  ok('脚线板高 0 时摘要提示不装踢脚板', sum.includes('不装踢脚板') || sum.includes('踢脚线留空'), sum.replace(/\n/g, ' ').slice(0, 60));
  await page.screenshot({ path: 'qa/v19-gen.png' });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  /* ============ 7. 脚线板高 0 的底座：有侧板、无踢脚板 ============ */
  const base = await page.evaluate(async () => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200;
    const cb = s.createCabinetFromPreset(5);
    cb.specs.bottom = 100;
    cb.specs.plinthH = 0;
    const cm = await import('/src/core/cabinet.js');
    const pm = await import('/src/core/parts.js');
    const ps = pm.buildParts(cb);
    return {
      hasBase: cm.plinthOf(cb).hasBase,
      hasKick: cm.plinthOf(cb).hasKick,
      sides: ps.filter((p) => p.role === 'bottomSide').reduce((a, p) => a + p.qty, 0),
      kicks: ps.filter((p) => p.role === 'kick').length,
    };
  });
  ok('脚线 0：底座仍在（hasBase）', base.hasBase === true && base.hasKick === false);
  ok('脚线 0：底部侧板 ×2 照出', base.sides === 2, `sides=${base.sides}`);
  ok('脚线 0：不出踢脚板', base.kicks === 0);

  await page.screenshot({ path: 'qa/v19-layer-tree.png' });
  ok('全程零 pageerror', errs.length === 0, errs.slice(0, 3).join(' / '));
  return log;
}
