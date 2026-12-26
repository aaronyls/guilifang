/* =============================================================
 * M16 / R4 回归：方案体检（UI + 规则）+ 新手引导 + 平板触控样式
 *
 * 判定要点：
 *   1) store.checkReport 随数据实时变化；TopBar「体检」角标数量一致
 *   2) CheckModal 列出全部提醒（警告在前），点一条 → 选中对应柜体 / 格子并关闭
 *   3) 典型问题都能报出：越墙 / 重叠 / 门宽 / 挂衣净高 / 柜深 / 小格
 *   4) 新手引导：?fresh=1 不自动弹；手动打开显示 3 步；「套用示例衣柜墙」真的落柜
 *   5) 帮助弹窗含换装 / 门板造型 / 视角预设 / 体检条目，「新手引导」按钮可跳转
 *   6) 平板触控样式存在（pointer: coarse 规则）
 * ============================================================= */
async (page) => {
  const BASE = process.env.QA_BASE || 'http://127.0.0.1:5183';
  const log = [];
  const ok = (m, c, d) => log.push(`${c ? 'PASS' : 'FAIL'} | ${m}${d ? ' | ' + d : ''}`);
  const run = (fn, a) => page.evaluate(fn, a).catch((e) => ({ ok: false, err: String(e).slice(0, 300) }));
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror:' + String((e && e.message) || e).slice(0, 200)));

  await page.setViewportSize({ width: 1500, height: 940 });
  await page.goto(BASE + '/?fresh=1', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__design, null, { timeout: 20000 });

  /* ================= G0 种子 + 引导默认不自动弹 ================= */
  const seed = await run(() => {
    const s = window.__design;
    const r = s.room;
    r.walls.splice(1);
    Object.assign(r.walls[0], { id: 'w1', name: '墙 A', length: 3000, height: 2400, angle: 0, x: 0, y: 0, thickness: 120 });
    r.activeWallIdx = 0; r.w = 3000; r.h = 2400;
    r.cabinets.splice(0); r.blocks.splice(0);
    const cb = s.createCabinetFromPreset(0);
    return { ok: true, id: cb && cb.id, guide: s.guideVisible, report: s.checkReport };
  });
  ok('G0.1 种子：预置衣柜落库，?fresh=1 下不自动弹新手引导', seed.ok && !!seed.id && seed.guide === false, JSON.stringify({ guide: seed.guide }));
  ok('G0.2 干净落库后 checkReport 可用且结构完整',
    seed.ok && !!seed.report && Array.isArray(seed.report.issues) && typeof seed.report.summary.total === 'number',
    JSON.stringify(seed.report && seed.report.summary));

  /* ================= G1 制造典型问题 → 规则全部命中 ================= */
  const g1 = await run(() => {
    const s = window.__design;
    const cb = s.room.cabinets[0];
    /* 越墙：推到 x=1900（1800 宽 → 右端超墙 700） */
    cb.x = 1900;
    /* 柜深 300 → cab-depth */
    cb.d = 300;
    /* 门板宽 1200 单开 → door-width */
    const iDoor = cb.cells.findIndex((c) => c.type === 'door');
    cb.cells[iDoor].w = 1200;
    cb.cells[iDoor].x = 0;
    cb.cells[iDoor].leaves = 1;
    /* 挂衣净高：长衣区 1200 高（净 1164 < 1300） */
    const i2 = cb.cells.findIndex((c, i) => i !== iDoor && c.type === 'door');
    cb.cells[i2].h = 1200;
    cb.cells[i2].y = 400;
    cb.specs.labels = { ['cell:' + i2]: '长衣区' };
    /* 小格：把一个格子压到 120 宽 */
    const i3 = cb.cells.findIndex((c, i) => i !== iDoor && i !== i2);
    cb.cells[i3].w = 120;
    cb.cells[i3].h = 500;
    /* 重复叠一个柜 → cab-overlap */
    const dup = JSON.parse(JSON.stringify(cb));
    dup.id = 'cbdup'; dup.name = '重复柜';
    s.room.cabinets.push(dup);
    const rep = s.checkReport;
    return {
      ok: true, n: rep.issues.length, rules: [...new Set(rep.issues.map((x) => x.rule))],
      summary: rep.summary, firstLevel: rep.issues[0] && rep.issues[0].level,
      cellIssue: rep.issues.find((x) => x.rule === 'door-width'),
      levels: rep.issues.map((x) => x.level),
    };
  });
  const need = ['over-wall', 'cab-depth', 'door-width', 'hang-height', 'cell-small', 'cab-overlap'];
  ok('G1.1 典型问题全部命中规则', g1.ok && need.every((r) => g1.rules.includes(r)), JSON.stringify(g1.rules));
  ok('G1.2 警告排在建议之前，summary 计数自洽',
    g1.ok && g1.firstLevel === 'warn' && g1.summary.total === g1.n
    && g1.summary.warn + g1.summary.tip === g1.n
    && g1.levels.join(',').indexOf('warn') < g1.levels.join(',').indexOf('tip'),
    JSON.stringify(g1.summary));
  ok('G1.3 门宽提醒带 cellIndex（可定位）', !!(g1.cellIssue && g1.cellIssue.cellIndex >= 0 && g1.cellIssue.cabId), JSON.stringify(g1.cellIssue));

  /* ================= G2 TopBar「体检」角标 + CheckModal 列表 + 点击定位 ================= */
  const badge = await page.locator('[data-role="btn-check"] .ck-badge').innerText().catch(() => '');
  ok('G2.1 顶部「体检」角标数量 = checkReport.total', String(g1.n) === badge.trim(), `badge=${badge} total=${g1.n}`);

  await page.locator('[data-role="btn-check"]').click();
  await page.waitForSelector('.ck-item', { state: 'visible', timeout: 5000 });
  const itemCount = await page.locator('.ck-item').count();
  ok('G2.2 体检弹窗列出全部提醒', itemCount === g1.n, `items=${itemCount} total=${g1.n}`);

  const firstWarn = await page.locator('.ck-item.warn').count();
  ok('G2.3 弹窗区分警告 / 建议样式', firstWarn >= 1, `warnRows=${firstWarn}`);

  /* 点一条「门扇过宽」→ 选中对应格子（board）并关闭弹窗 */
  await page.locator('.ck-item[data-rule="door-width"]').first().click();
  await page.waitForTimeout(400);
  const g2b = await run(() => {
    const s = window.__design;
    return { ok: true, sel: s.selection, modal: s.checkVisible };
  });
  ok('G2.4 点「门扇过宽」→ 选中对应柜体格子，弹窗关闭',
    g2b.ok && g2b.sel && g2b.sel.type === 'board' && g2b.sel.boardIndex === g1.cellIssue.cellIndex
    && g2b.sel.id === g1.cellIssue.cabId && g2b.modal === false,
    JSON.stringify(g2b));

  /* ================= G3 新手引导 ================= */
  await page.locator('.topbar .ibtn[title="使用说明"]').click();
  await page.waitForSelector('.help-dlg', { state: 'visible', timeout: 5000 });
  const helpText = await page.locator('.help-dlg').innerText();
  ok('G3.1 帮助弹窗含换装 / 门板造型 / 视角预设 / 体检 四条说明',
    ['换装', '门板造型', '视角预设', '体检'].every((k) => helpText.includes(k)), helpText.length + ' chars');
  await page.locator('.help-dlg .el-button', { hasText: '新手引导' }).click();
  await page.waitForSelector('.guide-dlg', { state: 'visible', timeout: 5000 });
  await page.waitForTimeout(300);
  const g3a = await run(() => {
    const s = window.__design;
    return { ok: true, help: s.helpVisible, guide: s.guideVisible };
  });
  ok('G3.2 帮助里点「新手引导」→ 关说明、开引导', g3a.ok && g3a.help === false && g3a.guide === true, JSON.stringify(g3a));
  ok('G3.3 引导弹窗显示三步', (await page.locator('.guide-dlg .gd-step').count()) === 3,
    `steps=${await page.locator('.guide-dlg .gd-step').count()}`);

  /* 点「先套用示例衣柜墙」→ 清空现有脏数据后铺示例（当前墙被占 → 会拒绝；先清空） */
  await run(() => {
    const s = window.__design;
    s.room.cabinets.splice(0);
    return { ok: true };
  });
  await page.locator('.guide-dlg .el-button', { hasText: '先套用示例衣柜墙' }).click();
  await page.waitForTimeout(900);
  const g3b = await run(() => {
    const s = window.__design;
    return {
      ok: true, guide: s.guideVisible, cabs: s.room.cabinets.length,
      names: s.room.cabinets.map((c) => c.name).slice(0, 4),
      sel: s.selection && s.selection.type,
      report: s.checkReport.summary,
    };
  });
  ok('G3.4 引导里「套用示例衣柜墙」→ 引导关闭、真的铺满示例柜体',
    g3b.ok && g3b.guide === false && g3b.cabs >= 4 && g3b.sel === 'wall',
    JSON.stringify({ cabs: g3b.cabs, names: g3b.names, sel: g3b.sel }));

  /* ================= G4 引导可直接去体检（空/正常方案也能打开） ================= */
  await run(() => { window.__design.openGuide(); return { ok: true }; });
  await page.waitForSelector('.guide-dlg', { state: 'visible', timeout: 5000 });
  await page.locator('.guide-dlg .el-button', { hasText: '直接体检当前方案' }).click();
  await page.waitForTimeout(400);
  const g4 = await run(() => {
    const s = window.__design;
    return { ok: true, check: s.checkVisible, guide: s.guideVisible };
  });
  ok('G4.1 引导里点「直接体检当前方案」→ 开体检弹窗', g4.ok && g4.check === true && g4.guide === false, JSON.stringify(g4));
  /* 整面衣柜墙模板：可能 6 柜各自干净或带提示；这里只断言弹窗结构在 */
  const modalOk = await page.locator('.check-dlg .ck-sum').count();
  ok('G4.2 体检弹窗摘要区存在', modalOk === 1, `sum=${modalOk}`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  /* ================= G5 平板触控样式 ================= */
  const cssOk = await run(() => {
    const hit = [...document.querySelectorAll('style')].some((st) => (st.textContent || '').includes('pointer: coarse'));
    const tap = [...document.querySelectorAll('style')].some((st) => (st.textContent || '').includes('tap-highlight-color'));
    return { ok: true, hit, tap };
  });
  ok('G5.1 平板触控样式已注入（pointer: coarse + tap-highlight）', cssOk.ok && cssOk.hit && cssOk.tap, JSON.stringify(cssOk));

  ok('G6.1 全程零 pageerror', errs.length === 0, errs.slice(0, 4).join(' / '));
  return log;
}
