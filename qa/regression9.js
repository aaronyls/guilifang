/* =============================================================
 * v1.8 回归：把手/门厚、属性分 Tab、跨格门板、生成弹窗、陈设吸附、帮助弹窗
 *   playwright-cli open --idle-timeout 0 "http://localhost:5183/?fresh=1"
 *   playwright-cli run-code "$(cat qa/regression9.js)"
 * ============================================================= */
async (page) => {
  const log = [];
  const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror:' + String(e).slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console:' + m.text().slice(0, 200)); });

  await page.setViewportSize({ width: 1500, height: 940 });
  await page.waitForTimeout(1600);

  /* ============ 1. 生成柜子弹窗：不超屏、不滚动、术语改名 ============ */
  await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200;
    s.wall.blocks.push({ id: 'blk1', name: '块', x: 300, y: 400, w: 1200, h: 2400, d: 600 });
    s.genTargetId = 'blk1';
  });
  await page.waitForTimeout(700);
  const gen = await page.evaluate(() => {
    const d = document.querySelector('.gen-dlg');
    if (!d) return null;
    const b = d.getBoundingClientRect();
    const body = d.querySelector('.el-dialog__body');
    return {
      h: Math.round(b.height), top: Math.round(b.top), vh: window.innerHeight,
      txt: body ? body.innerText : '',
      overflow: body ? body.scrollHeight - body.clientHeight : -1,
    };
  });
  ok('生成弹窗已渲染', !!gen);
  ok('生成弹窗高度不超屏', !!gen && gen.h + gen.top <= gen.vh, gen ? `${gen.h}+${gen.top} <= ${gen.vh}` : '');
  ok('生成弹窗内部不滚动', !!gen && gen.overflow <= 1, gen ? `overflow=${gen.overflow}` : '');
  ok('生成弹窗用「顶封板高 / 踢脚线高」', !!gen && gen.txt.includes('顶封板高') && gen.txt.includes('踢脚线高'));
  ok('生成弹窗不再出现「顶部留空 / 底板离地」', !!gen && !gen.txt.includes('顶部留空') && !gen.txt.includes('底板离地'));
  ok('生成弹窗无大段说明文字', !!gen && !gen.txt.includes('留空段在立面里显示为斜纹带'));
  await page.screenshot({ path: 'qa/v18-gen.png' });
  await page.evaluate(() => { window.__design.genTargetId = null; });
  await page.waitForTimeout(300);

  /* ============ 2. 柜体属性：4 个 Tab + 字段归位 ============ */
  await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200;
    const cb = s.createCabinetFromPreset(0);
    s.selection = { type: 'cabinet', id: cb.id };
  });
  await page.waitForTimeout(600);
  const tabs = await page.locator('.ptab').allInnerTexts();
  ok('柜体属性分 4 个 Tab', tabs.length === 4 && tabs.join() === '基础,收口,门板,其他', tabs.join(' / '));

  const txtBasic = await page.evaluate(() => document.querySelector('.right').innerText);
  ok('基础页有尺寸 / 板厚 / 背板 / 材质',
    ['板厚', '背板', '材质'].every((k) => txtBasic.includes(k)));

  await page.locator('.ptab', { hasText: '收口' }).click();
  await page.waitForTimeout(320);
  const txtSeal = await page.evaluate(() => document.querySelector('.right').innerText);
  ok('收口页有顶封 / 脚线 / 封边 / 收口',
    ['顶封板高', '顶板工艺', '踢脚线高', '脚线板高', '脚线后退', '封边厚度', '左侧收口'].every((k) => txtSeal.includes(k)));

  await page.locator('.ptab', { hasText: '门板' }).click();
  await page.waitForTimeout(320);
  const txtDoor = await page.evaluate(() => document.querySelector('.right').innerText);
  ok('门板页有把手与跨格门板', txtDoor.includes('所有门板把手') && txtDoor.includes('跨格门板'));

  await page.locator('.ptab', { hasText: '其他' }).click();
  await page.waitForTimeout(320);
  const txtMore = await page.evaluate(() => document.querySelector('.right').innerText);
  ok('其他页有开料 / 拉条 / 陈设',
    txtMore.includes('开料与板件') && txtMore.includes('结构加强') && txtMore.includes('柜内陈设'));

  const allTxt = txtBasic + txtSeal + txtDoor + txtMore;
  ok('柜体属性里没有「风格」', !allTxt.includes('风格'));
  ok('柜体属性里没有「操作」按钮段', !allTxt.includes('横分层') && !allTxt.includes('删除整个柜子'));

  /* ============ 3. 门板厚度 = 柜体板厚（开料口径） ============ */
  const thick = await page.evaluate(async () => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    s.commit();
    cb.specs.thick = 25;
    const mod = await import('/src/core/parts.js');
    const rows = mod.buildParts(cb);
    const door = rows.find((r) => r.role === 'door');
    cb.specs.thick = 18;
    const rows18 = mod.buildParts(cb);
    const door18 = rows18.find((r) => r.role === 'door');
    return { t25: door ? door.T : null, t18: door18 ? door18.T : null };
  });
  ok('25mm 板厚 → 门板开料厚 25', thick.t25 === 25, `T=${thick.t25}`);
  ok('18mm 板厚 → 门板开料厚 18', thick.t18 === 18, `T=${thick.t18}`);

  /* ============ 4. 跨格门板：两个开放格共用一块门板 ============ */
  await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200;
    const cb = s.createCabinetFromPreset(0);
    s.selection = { type: 'cabinet', id: cb.id };
  });
  await page.waitForTimeout(400);
  await page.evaluate(() => window.__design.openSplit('v'));
  await page.waitForTimeout(150);
  await page.evaluate(() => window.__design.applySplit(3));
  await page.waitForTimeout(350);
  await page.evaluate(() => {
    const s = window.__design;
    s.setCellType(0, 'open');
    s.setCellType(1, 'open');
  });
  await page.waitForTimeout(350);
  const before = await page.evaluate(() => {
    const s = window.__design;
    return {
      cost: s.bom.summary.cost.total,
      parts: s.bom.summary.count,
      doors: s.bom.parts.filter((x) => x.role === 'door').reduce((a, x) => a + x.qty, 0),
    };
  });
  await page.evaluate(() => {
    const s = window.__design;
    s.setSelection({ type: 'board', id: s.wall.cabinets[0].id, boardIndex: 0 });
  });
  await page.waitForTimeout(450);
  const mergeBtn = page.locator('.right button').filter({ hasText: '共用' }).first();
  ok('开放格属性里出现「合并门板」入口', (await page.locator('.right button').filter({ hasText: '共用' }).count()) > 0);
  await mergeBtn.click();
  await page.waitForTimeout(600);
  const panel = await page.evaluate(() => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    return {
      panels: cb.panels.map((p) => ({ w: p.w, h: p.h, leaves: p.leaves, handle: p.handle })),
      sel: s.selection.type,
      cost: s.bom.summary.cost.total,
      doors: s.bom.parts.filter((x) => x.role === 'door').reduce((a, x) => a + x.qty, 0),
      spanRow: s.bom.parts.filter((x) => x.role === 'door' && (x.note || '').includes('跨格')).length,
      title: (document.querySelector('.right .props h3') || {}).innerText,
      svg: (document.querySelector('.canvas-stage svg') || {}).outerHTML || '',
    };
  });
  ok('合并后生成一块门板', panel.panels.length === 1, JSON.stringify(panel.panels));
  ok('合并门板尺寸 = 两格包围盒', panel.panels[0] && panel.panels[0].h > 600, JSON.stringify(panel.panels[0]));
  ok('合并后自动选中门板', panel.sel === 'panel' && panel.title.includes('合并门板'), `${panel.sel} / ${panel.title}`);
  ok('跨格门板进开料单', panel.spanRow === 1, `跨格行=${panel.spanRow}`);
  ok('跨格门板增加门板数量', panel.doors === before.doors + 1, `${before.doors} → ${panel.doors}`);
  ok('跨格门板参与报价', panel.cost > before.cost, `${before.cost} → ${panel.cost}`);
  ok('2D 立面画出合并门板', panel.svg.includes('合并门板'));
  await page.screenshot({ path: 'qa/v18-panel-2d.png' });

  /* 3D：合并门板 + 门板厚度 */
  await page.getByText('3D 效果', { exact: true }).click();
  await page.waitForTimeout(2700);
  const d3 = await page.evaluate(() => window.__three.debug());
  ok('3D 生成合并门板实体', d3.panelMeshes > 0, `panelMeshes=${d3.panelMeshes}`);
  await page.evaluate(() => window.__design.setDoorOpen(0.85));
  await page.waitForTimeout(1500);
  ok('合并门板参与开合动画', (await page.evaluate(() => window.__three.debug().doorAngle)) > 1);
  await page.screenshot({ path: 'qa/v18-panel-3d.png' });

  /* 双开合并门板：切双扇后门板数应再 +1 */
  await page.evaluate(() => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    s.setPanelProp(cb, cb.panels[0].pid, 'leaves', 2);
  });
  await page.waitForTimeout(500);
  const two = await page.evaluate(() => ({
    doors: window.__design.bom.parts.filter((x) => x.role === 'door' && (x.note || '').includes('跨格')).reduce((a, x) => a + x.qty, 0),
  }));
  ok('合并门板可改双开', two.doors === 2, `跨格门扇=${two.doors}`);

  /* 拆分 */
  const back = await page.evaluate(() => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    s.splitPanel(cb, cb.panels[0].pid);
    return { panels: cb.panels.length, doors: s.bom.parts.filter((x) => x.role === 'door').reduce((a, x) => a + x.qty, 0) };
  });
  ok('拆回开放格后门板消失', back.panels === 0 && back.doors === before.doors, JSON.stringify(back));

  await page.getByText('2D 立面', { exact: true }).click();
  await page.waitForTimeout(600);

  /* ============ 5. 陈设：柜顶 / 柜内 / 吸附 ============ */
  const dec = await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200;
    const cb = s.createCabinetFromPreset(4); // 屏风柜：中部开放格
    s.selection = { type: 'cabinet', id: cb.id };
    const item = { id: 'plant', name: '绿植', w: 350, h: 600, d: 350 };
    s.addDecor(cb, item, { x: 1100, y: 1200 });
    const d = cb.decos[0];
    const inside = { x: d.x, y: d.y };
    s.setDecorZone(cb, d.did, 'top');
    const top = { x: d.x, y: d.y, h: d.h };
    return { inside, top, topGap: cb.specs.top, oh: cb.specs.h };
  });
  ok('陈设可放进柜内', dec.inside.y >= 0, JSON.stringify(dec.inside));
  ok('陈设可放到柜顶（底边贴顶面）', dec.top.y + dec.top.h === -dec.topGap, `y=${dec.top.y} bottom=${dec.top.y + dec.top.h}`);

  const snap = await page.evaluate(() => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    const d = cb.decos[0];
    s.setDecorZone(cb, d.did, 'inside');
    /* 层板线在 1600（柜身坐标），把底边放到 1611 → 应吸到层板面 */
    s.moveDecor(cb, d.did, 900, 1606 - d.h);
    return { y: d.y, bottom: d.y + d.h };
  });
  ok('陈设自动吸附到层板面', Math.abs(snap.bottom - 1591) <= 1, `bottom=${snap.bottom}（层板顶面 1591）`);

  await page.getByText('3D 效果', { exact: true }).click();
  await page.waitForTimeout(2600);
  const d3b = await page.evaluate(() => window.__three.debug());
  ok('3D 渲染出陈设实体', d3b.decorMeshes >= 2, `decorMeshes=${d3b.decorMeshes}`);
  await page.screenshot({ path: 'qa/v18-decor-3d.png' });

  /* ============ 6. 帮助弹窗：说明文字集中入口 ============ */
  await page.locator('.topbar .ibtn[title="使用说明"]').first().click();
  await page.waitForTimeout(600);
  const help = await page.evaluate(() => {
    const d = document.querySelector('.help-dlg');
    if (!d) return null;
    return { secs: d.querySelectorAll('.hs').length, title: (d.querySelector('.el-dialog__title') || {}).textContent };
  });
  ok('? 按钮打开使用说明', !!help && help.title === '使用说明', JSON.stringify(help));
  ok('使用说明分组齐全', !!help && help.secs >= 6, `sections=${help ? help.secs : 0}`);
  await page.screenshot({ path: 'qa/v18-help.png' });
  await page.evaluate(() => window.__design.closeHelp());
  await page.waitForTimeout(300);

  ok('全程零 pageerror', errs.length === 0, errs.slice(0, 3).join(' / '));

  return log;
}
