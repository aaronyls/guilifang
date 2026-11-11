/* R19 专项回归：四点快速修复
 * 1. Delete 键删除对象（柜体 / 陈设）
 * 2. 使用说明单列向下滚动
 * 3. 设计师方案包去掉说明性内容
 * 4. 2D 模式导出方案包 3D 效果图可捕获
 * 运行：playwright-cli run-code --filename qa/regression19-quickfixes.mjs
 */
async (page) => {
  const log = [];
  const ok = (n, c, e) => log.push((c ? 'PASS' : 'FAIL') + ' | ' + n + (e ? ' — ' + e : ''));
  await page.setViewportSize({ width: 1500, height: 940 });
  await page.goto('http://127.0.0.1:5183/?fresh=1', { waitUntil: 'load' });
  await page.waitForTimeout(1800);

  /* ---- 1. Delete 键删除柜体 ---- */
  const before = await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 6000; s.wall.h = 2800;
    s.createCabinetFromPreset(0);
    s.createCabinetFromPreset(1);
    s.setSelection({ type: 'cabinet', id: s.wall.cabinets[0].id });
    return s.wall.cabinets.length;
  });
  await page.keyboard.press('Delete');
  const after = await page.evaluate(() => window.__design.wall.cabinets.length);
  ok('Delete 键删除选中柜体', before === 2 && after === 1, `${before} -> ${after}`);

  /* ---- 1b. Delete 键删除陈设 ---- */
  const decoBefore = await page.evaluate(async () => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    const { DECOR_BY_ID } = await import('/src/data/decor.js');
    const pool = Object.values(DECOR_BY_ID);
    const item = pool.find((i) => i.w >= 150 && i.w <= 400) || pool[0];
    const d = s.addDecor(cb, item, { x: cb.x + cb.w / 2, y: cb.y + cb.h / 2 });
    s.setSelection({ type: 'decor', id: cb.id, decorId: d.did });
    return { total: (cb.decos || []).length, did: d.did };
  });
  await page.keyboard.press('Delete');
  const decoAfter = await page.evaluate((ref) => {
    const cb = window.__design.wall.cabinets[0];
    return (cb.decos || []).some((d) => d.did === ref.did);
  }, decoBefore);
  ok('Delete 键删除选中陈设', decoBefore.total === 1 && !decoAfter, `before=${decoBefore.total} stillThere=${decoAfter}`);

  /* ---- 2. 使用说明单列滚动 ---- */
  const help = await page.evaluate(async () => {
    const s = window.__design;
    s.helpVisible = true;
    await new Promise((r) => setTimeout(r, 500));
    const el = document.querySelector('.help');
    if (!el) return null;
    const cs = getComputedStyle(el);
    return {
      cols: cs.columnCount,
      overflowY: cs.overflowY,
      scrollable: el.scrollHeight > el.clientHeight,
    };
  });
  ok('使用说明：单列纵向排版', help && (help.cols === 'auto' || help.cols === 'normal' || parseInt(help.cols, 10) === 1),
    JSON.stringify(help));
  ok('使用说明：内容可向下滚动', help && (help.overflowY === 'auto' || help.overflowY === 'scroll') && help.scrollable,
    JSON.stringify(help));
  await page.evaluate(() => { window.__design.helpVisible = false; });

  /* ---- 3 + 4. 方案包：无说明性内容 + 2D 模式可截 3D ---- */
  const pack = await page.evaluate(async () => {
    const s = window.__design;
    const { buildDesignerPackHTML } = await import('/src/core/designerPack.js');
    const modeBefore = s.viewMode;
    const t0 = Date.now();
    const { html } = await buildDesignerPackHTML(s, { scale: 1.5 });
    return {
      modeBefore,
      modeAfter: s.viewMode,
      ms: Date.now() - t0,
      hasShot: typeof html.includes === 'function' && /<img class="shot[^"]*" src="data:image\/png/.test(html),
      hasExplSection: html.includes('<h2>说明</h2>'),
      hasProjNote: html.includes('投影面积 = 柜体投影到墙面所占的面积'),
      hasParamLists: html.includes('柜体参数清单') && html.includes('分格净尺寸明细'),
      hasSheet: html.includes('<svg'),
    };
  });
  ok('方案包：2D 模式导出后视图恢复 2d', pack.modeBefore === '2d' && pack.modeAfter === '2d',
    `before=${pack.modeBefore} after=${pack.modeAfter}`);
  ok('方案包：3D 效果图成功捕获（PNG dataURL）', pack.hasShot, `${pack.ms}ms`);
  ok('方案包：文末「说明」章节已移除', !pack.hasExplSection);
  ok('方案包：汇总卡下说明条已移除', !pack.hasProjNote);
  ok('方案包：立面图与参数清单仍完整', pack.hasSheet && pack.hasParamLists);

  log.push('### Result: ' + JSON.stringify(log.filter((l) => l.startsWith('FAIL')).length) + ' fail');
  return log;
}
