/* M19 P0 后 UI 收口回归（2026-12-30）
 *   U1 右栏与底部不再直接展示功能说明（统一进「使用说明」）
 *   U2 底部标签栏单行 + 横向滚动 + 鼠标拖拽平移（拖拽不误切分类）
 *   U3 功能件分类与卡片在默认视口直接可见
 *   U4 被移走的说明确实收进使用说明
 * 守门点：曾因给标签容器 setPointerCapture 导致 Chrome 把 click 派发给容器，
 *         标签点不动、功能件卡片永远出不来 —— U2.7 / U3 会抓住它。 */
async (page) => {
  const log = [];
  const ok = (n, c, extra = '') => log.push((c ? 'PASS | ' : 'FAIL | ') + n + (extra ? ' :: ' + extra : ''));
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e.message || e).slice(0, 200)));
  await page.goto('http://127.0.0.1:5183/?fresh=1', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__design, null, { timeout: 15000 });
  await page.waitForTimeout(400);

  /* ================= U1 说明项不占界面 ================= */
  const ui = await page.evaluate(() => ({
    hints: document.querySelectorAll('.props .hint').length,
    tips: document.querySelectorAll('.dc-tip').length,
    txt: (document.querySelector('.part.bottom') || {}).textContent || '',
  }));
  ok('U1.1 右栏与底部区无 hint / dc-tip 说明块', ui.hints === 0 && ui.tips === 0, JSON.stringify(ui));
  ok('U1.2 底部不再出现说明长句',
    !/点一下放到|尺寸为国内主流|拖入柜体 · 触屏|按当前活动墙宽高整墙排布/.test(ui.txt), ui.txt.slice(0, 120));
  const wallBadge = await page.evaluate(() => {
    const h = [...document.querySelectorAll('.props h3')].find((x) => x.textContent.trim() === '墙面尺寸');
    return h ? (h.parentElement.textContent || '').trim() : '';
  });
  ok('U1.3 墙面尺寸标题不挂范围说明 badge', wallBadge === '墙面尺寸', wallBadge);

  /* ================= U2 标签栏一行 + 拖拽 / 横向滚动 ================= */
  const strip = await page.evaluate(() => {
    const el = document.querySelector('.preset-tabs');
    const tabs = [...el.querySelectorAll('.pt-tab')];
    const tops = new Set(tabs.map((b) => Math.round(b.getBoundingClientRect().top)));
    return {
      n: tabs.length, rows: tops.size, scrollW: el.scrollWidth, clientW: el.clientWidth,
      scrollH: el.scrollHeight, clientH: el.clientHeight,
      wrap: getComputedStyle(el).flexWrap, ox: getComputedStyle(el).overflowX,
    };
  });
  ok('U2.1 全部标签排成一行', strip.n >= 10 && strip.rows === 1, JSON.stringify(strip));
  ok('U2.2 标签条可横向滚动（nowrap + overflow-x）',
    strip.wrap === 'nowrap' && strip.ox === 'auto' && strip.scrollW > strip.clientW, JSON.stringify(strip));
  ok('U2.3 标签条竖向不溢出', strip.scrollH <= strip.clientH + 8, `${strip.scrollH}/${strip.clientH}`);

  const box = await page.locator('.preset-tabs').boundingBox();
  const beforeTab = await page.locator('.pt-tab.active').innerText();
  await page.mouse.move(box.x + box.width - 24, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 40, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const drag = await page.evaluate(() => ({
    left: document.querySelector('.preset-tabs').scrollLeft,
    active: (document.querySelector('.pt-tab.active') || {}).textContent || '',
  }));
  ok('U2.4 鼠标拖拽平移标签条', drag.left > 20, JSON.stringify(drag));
  ok('U2.5 拖拽不误切分类', drag.active.trim() === beforeTab.trim(), `${beforeTab} -> ${drag.active}`);

  await page.evaluate(() => { document.querySelector('.preset-tabs').scrollLeft = 0; });
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 220);
  await page.waitForTimeout(180);
  const wheel = await page.evaluate(() => document.querySelector('.preset-tabs').scrollLeft);
  ok('U2.6 滚轮映射为横向滚动', wheel > 0, `scrollLeft=${wheel}`);

  /* 拖完之后标签仍要能点（pointer capture 回归守门） */
  await page.evaluate(() => { document.querySelector('.preset-tabs').scrollLeft = 0; });
  await page.locator('.preset-tabs .pt-tab', { hasText: '功能件' }).click();
  await page.waitForTimeout(350);
  const afterClick = await page.evaluate(() => ({
    active: (document.querySelector('.pt-tab.active') || {}).textContent.trim(),
    cats: !!document.querySelector('.fx-cats'),
  }));
  ok('U2.7 拖拽之后标签仍可点击切换', afterClick.active === '功能件' && afterClick.cats, JSON.stringify(afterClick));

  /* ================= U3 功能件选项可见 ================= */
  const fx = await page.evaluate(() => {
    const cats = document.querySelector('.fx-cats');
    const dec = document.querySelector('.part.bottom .decors');
    const cards = [...dec.querySelectorAll('.decor-card')];
    const dr = dec.getBoundingClientRect();
    const catRows = new Set([...cats.querySelectorAll('.fx-cat')].map((b) => Math.round(b.getBoundingClientRect().top)));
    const visible = cards.filter((c) => {
      const r = c.getBoundingClientRect();
      return r.top >= dr.top - 2 && r.bottom <= dr.bottom + 2 && r.height > 20;
    });
    return {
      cats: cats.querySelectorAll('.fx-cat').length, catRows: catRows.size,
      decors: cards.length, visible: visible.length, decorsClientH: dec.clientHeight,
      first: cards[0] ? cards[0].textContent.trim() : '',
    };
  });
  ok('U3.1 功能件分类一行且不换行', fx.cats === 4 && fx.catRows === 1, JSON.stringify(fx));
  ok('U3.2 功能件卡片区有实际高度', fx.decorsClientH >= 80, JSON.stringify(fx));
  ok('U3.3 默认视口直接看得到 ≥2 张功能件卡片', fx.visible >= 2, JSON.stringify(fx));
  ok('U3.4 功能件卡片有图标与名称', fx.decors >= 3 && !!fx.first, JSON.stringify(fx));

  /* ================= U4 说明收进使用说明 ================= */
  await page.evaluate(() => { window.__design.helpVisible = true; });
  await page.waitForTimeout(350);
  const help = await page.evaluate(() => ({
    txt: (document.querySelector('.help-dlg') || {}).textContent || '',
    secs: [...document.querySelectorAll('.help-dlg .hs h4')].map((h) => h.textContent.trim()),
  }));
  ok('U4.1 使用说明新增「功能位与台面」章节', help.secs.includes('功能位与台面'), help.secs.join('/'));
  ok('U4.2 说明含台面派生 / 自留孔 / 点位 / 免责口径',
    /台面按贴地地柜/.test(help.txt) && /自留孔/.test(help.txt)
    && /点位表与开孔图/.test(help.txt) && /现场复尺为准/.test(help.txt));
  ok('U4.3 说明含标签栏拖拽与柜体旋转 / 陈设深度',
    /鼠标按住左右拖动平移/.test(help.txt) && /柜体旋转/.test(help.txt) && /陈设深度/.test(help.txt));
  ok('U4.4 说明含墙面尺寸范围', /宽 500–20000、高 1000–5000/.test(help.txt));

  ok('U9.9 页面无运行时异常', errs.length === 0, errs.join(' | '));
  return log;
}
