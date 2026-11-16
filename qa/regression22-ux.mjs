/* =============================================================
 * R22 · 柜立方 M2.1/M2.2 用户体验专项回归（用户 7 条意见全覆盖）
 *
 * 覆盖 7 条产品意见 + 零 pageerror（≥60 条断言）：
 *  #1 画布删除：deleteCanvas 减一 / currentCanvas 合法 / 最少保留 1 个
 *  #2 图层三级：空间 → 墙体（[data-wall-row]）→ 该墙柜体/预留块；跨墙切换
 *  #3 墙体删除级联：deleteWall 级联删该墙对象 / activeWallIdx 修正 / 最少 1 面
 *  #4 迷你平面图 MiniPlan（M2.2：单墙也显示）+ 顶栏墙面操作区移除（只留 wall-info）
 *  #5 平面图增强：缩放到 8%、端点单击建墙、跨墙拖柜体、Delete 删墙、柜体可越界、
 *     M2.2 新增 moveWall 整面拖拽 + 端点吸附
 *  #6 平面图拖柜体圆角（M2.2 删除顶视图）：仅 br/bl 两角手柄，贴墙侧 tl/tr 被拒绝
 *  #7 顶封板三面围合：topFill（前板）+ topFillL/R（侧板）、文案保留
 *
 * 运行（dev server 端口 5193，QA_BASE 可覆盖）：
 *   node node_modules/vite/bin/vite.js --port 5193 --host 127.0.0.1
 *   node qa/_runner.mjs qa/regression22-ux.mjs --channel chromium
 *
 * M2.2 口径变化：顶视图已删除（不再有 renderTopViewSVG / canvasMode='top'），
 * 顶栏 add-wall / mode-* 已移除；本脚本相应断言改为「必须不存在」/平面图视角。
 *
 * 说明：每个 page.evaluate 独立 try/catch（run() 把异常折成 {ok:false,err}），
 *       单项未实现/未落地只让对应断言变红，不会中断整套脚本。
 * ============================================================= */
async (page) => {
  const BASE = process.env.QA_BASE || 'http://127.0.0.1:5193';
  const log = [];
  const ok = (n, c, e) => log.push((c ? 'PASS' : 'FAIL') + ' | ' + n + (e ? ' | ' + e : ''));
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror:' + String((e && e.message) || e).slice(0, 200)));

  const run = async (fn, arg) => {
    try {
      return await page.evaluate(fn, arg);
    } catch (e) {
      return { ok: false, err: String((e && e.message) || e).split('\n')[0] };
    }
  };
  const gOk = (g) => !!(g && g.ok === true);
  const gErr = (g) => (g && g.err ? '异常/未实现: ' + String(g.err).slice(0, 180) : '');
  const show = (v) => {
    try { return JSON.stringify(v).slice(0, 280); } catch (e) { return String(v); }
  };
  const clickSel = async (sel, nth = 0) => {
    try {
      const el = (await page.$$(sel))[nth];
      if (!el) return { ok: false, err: '未找到元素 ' + sel + '[' + nth + ']' };
      await el.click({ timeout: 4000 });
      return { ok: true };
    } catch (e) {
      return { ok: false, err: String((e && e.message) || e).split('\n')[0] };
    }
  };

  /* ================= G0 引导 ================= */
  try {
    await page.setViewportSize({ width: 1500, height: 940 });
    await page.goto(BASE + '/?fresh=1', { waitUntil: 'load' });
    await page.waitForTimeout(1800);
    await page.waitForFunction(() => !!window.__design, null, { timeout: 15000 });
  } catch (e) {
    ok('G0.1 页面加载与 window.__design 调试钩子', false,
      '无法加载 ' + BASE + ' 或 __design 未挂载：' + String((e && e.message) || e).slice(0, 160));
    ok('G0.2 初始状态：有画布/当前空间/平面图模式', false, '');
    return log;
  }
  ok('G0.1 页面加载与 window.__design 调试钩子', true);
  const g0 = await run(() => {
    const s = window.__design;
    return {
      ok: true,
      canvases: s.canvases.length,
      hasRoom: !!s.room,
      mode: s.canvasMode,
      walls: s.room && s.room.walls ? s.room.walls.length : -1,
    };
  });
  /* v3.7：2D 立面视图已移除，2D 初始就是平面图 */
  ok('G0.2 初始状态：有画布/当前空间/平面图模式',
    gOk(g0) && g0.canvases >= 1 && g0.hasRoom && g0.mode === 'floorplan' && g0.walls >= 1,
    gErr(g0) || show(g0));

  /* ================= #1 G1 画布删除 ================= */
  const g1 = await run(() => {
    const s = window.__design;
    s.addCanvas();
    s.addCanvas();                                       // 至少 3 个空间
    const before = s.canvases.length;
    const ids0 = s.canvases.map((c) => c.id);
    const midId = ids0[1];
    const r1 = s.deleteCanvas(1);
    const after1 = {
      len: s.canvases.length,
      cur: s.currentCanvas,
      ids: s.canvases.map((c) => c.id),
      curValid: s.currentCanvas >= 0 && s.currentCanvas < s.canvases.length,
    };
    /* 删除当前画布（先给它造 2 面墙 + 平面图模式，验证删除后回立面） */
    s.addWall();
    const modeBefore = s.canvasMode;
    const curIdx = s.currentCanvas;
    const curId = s.canvases[curIdx].id;
    const r2 = s.deleteCanvas(curIdx);
    const after2 = {
      len: s.canvases.length,
      cur: s.currentCanvas,
      curValid: s.currentCanvas >= 0 && s.currentCanvas < s.canvases.length,
      roomExists: !!s.room,
      curGone: !s.canvases.some((c) => c.id === curId),
      mode: s.canvasMode,
      modeBefore,
    };
    /* 缩到只剩 1 个 → 再删必须 false */
    while (s.canvases.length > 1) s.deleteCanvas(0);
    const oneLen = s.canvases.length;
    const oneMode = s.canvasMode;
    const r3 = s.deleteCanvas(0);
    const after3 = { len: s.canvases.length, cur: s.currentCanvas };
    /* 非法索引 */
    const r4 = s.deleteCanvas(99);
    const after4 = { len: s.canvases.length };
    return {
      ok: true, before, midId, r1, after1, r2, after2,
      oneLen, oneMode, r3, after3, r4, after4, midGone: after1.ids.indexOf(midId) < 0,
    };
  });
  ok('G1.1 deleteCanvas(中间画布) 返回 true 且画布数减 1',
    gOk(g1) && g1.r1 === true && g1.after1.len === g1.before - 1,
    gErr(g1) || show({ r1: g1 && g1.r1, before: g1 && g1.before, after: g1 && g1.after1 && g1.after1.len }));
  ok('G1.2 被删画布 id 消失，currentCanvas 仍合法',
    gOk(g1) && g1.midGone === true && g1.after1.curValid === true,
    gErr(g1) || show({ gone: g1 && g1.midGone, cur: g1 && g1.after1 && g1.after1.cur }));
  ok('G1.3 删除当前画布后 currentCanvas 合法且 space 仍可编辑',
    gOk(g1) && g1.r2 === true && g1.after2.curValid === true && g1.after2.roomExists === true && g1.after2.curGone === true,
    gErr(g1) || show(g1 && g1.after2));
  /* v3.7：2D 只有平面图，切空间不再改 canvasMode */
  ok('G1.4 删除画布后 canvasMode 仍是 floorplan（2D 只剩平面图）',
    gOk(g1) && g1.after2.modeBefore === 'floorplan' && g1.after2.mode === 'floorplan',
    gErr(g1) || show({ before: g1 && g1.after2 && g1.after2.modeBefore, after: g1 && g1.after2 && g1.after2.mode }));
  ok('G1.5 仅剩 1 个画布时 deleteCanvas 返回 false 且不删',
    gOk(g1) && g1.oneLen === 1 && g1.r3 === false && g1.after3.len === 1,
    gErr(g1) || show({ one: g1 && g1.oneLen, r3: g1 && g1.r3, after: g1 && g1.after3 && g1.after3.len }));
  ok('G1.6 非法索引 deleteCanvas(99) 安全返回 false、画布数不变',
    gOk(g1) && g1.r4 === false && g1.after4.len === 1,
    gErr(g1) || show({ r4: g1 && g1.r4, len: g1 && g1.after4 && g1.after4.len }));
  ok('G1.7 画布数量始终 ≥ 1（最少保留一个空间）',
    gOk(g1) && g1.after1.len >= 1 && g1.after2.len >= 1 && g1.after3.len >= 1,
    gErr(g1) || show({ a1: g1 && g1.after1 && g1.after1.len, a2: g1 && g1.after2 && g1.after2.len }));

  /* ================= #2 G2 图层三级树 ================= */
  const g2pre = await run(() => {
    const s = window.__design;
    s.addCanvas();
    const w1 = s.room.walls[0];
    const cbA = s.createCabinetFromPreset(0);
    if (cbA) s.renameLayer({ kind: 'cabinet', id: cbA.id }, '一级柜A');
    const w2 = s.addWall();
    const cbB = s.createCabinetFromPreset(0);
    if (cbB) s.renameLayer({ kind: 'cabinet', id: cbB.id }, '一级柜B');
    const blk = s.addBlock();
    if (blk) s.renameLayer({ kind: 'block', id: blk.id }, '二级块B');
    const grp = (s.wallsWithObjects || []).map((g) => ({
      wallId: g.wallId,
      cabinets: (g.cabinets || []).map((c) => c.id),
      blocks: (g.blocks || []).map((b) => b.id),
    }));
    return {
      ok: true,
      w1Id: w1 ? w1.id : null,
      w2Id: w2 ? w2.id : null,
      cbAId: cbA ? cbA.id : null,
      cbBId: cbB ? cbB.id : null,
      blkId: blk ? blk.id : null,
      walls: s.wallCount,
      grp,
      cabs: s.room.cabinets.length,
      canvases: s.canvases.length,
      activeIdx: s.room.activeWallIdx,
    };
  });
  await page.waitForTimeout(700);
  const g2dom = await run(() => {
    const s = window.__design;
    const canvasItems = [...document.querySelectorAll('.canvas-item')];
    const del2 = [...document.querySelectorAll('.canvas-item .del2')];
    const wallRows = [...document.querySelectorAll('[data-wall-row]')].map((el) => el.getAttribute('data-wall-row'));
    const wdel = [...document.querySelectorAll('[data-wall-row] .wdel')];
    const nodes = [...document.querySelectorAll('.layer-tree [data-wall-row], .layer-tree .row.obj-row')];
    const order = nodes.map((el) => ({
      wall: el.getAttribute('data-wall-row'),
      text: (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40),
      offwall: el.classList.contains('offwall'),
    }));
    return {
      ok: true,
      canvasItems: canvasItems.length,
      del2: del2.length,
      wallRows,
      wdel: wdel.length,
      order,
      canvases: s.canvases.length,
      walls: s.wallCount,
    };
  });
  ok('G2.1 getter wallsWithObjects：2 面墙各带自己的柜体',
    gOk(g2pre) && g2pre.grp.length === 2 && g2pre.grp[0].cabinets.indexOf(g2pre.cbAId) >= 0
      && g2pre.grp[1].cabinets.indexOf(g2pre.cbBId) >= 0,
    gErr(g2pre) || show(g2pre && g2pre.grp));
  ok('G2.2 图层树 DOM 墙行数 = wallCount（2 面墙）',
    gOk(g2dom) && g2dom.wallRows.length === 2 && g2dom.wallRows.length === g2dom.walls,
    gErr(g2dom) || show({ rows: g2dom && g2dom.wallRows, walls: g2dom && g2dom.walls }));
  ok('G2.3 每面墙行都带删除按钮 .wdel（=2）',
    gOk(g2dom) && g2dom.wdel === 2, gErr(g2dom) || show({ wdel: g2dom && g2dom.wdel }));
  ok('G2.4 画布（空间）行 = 画布数，且每行带删除按钮 .del2',
    gOk(g2dom) && g2dom.canvasItems === g2dom.canvases && g2dom.del2 === g2dom.canvases,
    gErr(g2dom) || show({ items: g2dom && g2dom.canvasItems, del2: g2dom && g2dom.del2, canvases: g2dom && g2dom.canvases }));
  ok('G2.5 三级树 DOM 顺序：墙1行 → 柜A行 → 墙2行 → 柜B行',
    (() => {
      if (!gOk(g2dom) || !gOk(g2pre)) return false;
      const rows = g2dom.order;
      const i1 = rows.findIndex((r) => r.wall === g2pre.w1Id);
      const iA = rows.findIndex((r) => r.text.indexOf('一级柜A') >= 0);
      const i2 = rows.findIndex((r) => r.wall === g2pre.w2Id);
      const iB = rows.findIndex((r) => r.text.indexOf('一级柜B') >= 0);
      return i1 >= 0 && iA > i1 && i2 > iA && iB > i2;
    })(),
    gErr(g2dom) || show(g2dom && g2dom.order));
  ok('G2.6 两面墙的柜体行同时存在（不是只显示活动墙对象）',
    (() => {
      if (!gOk(g2dom)) return false;
      const txt = g2dom.order.map((r) => r.text).join('|');
      return txt.indexOf('一级柜A') >= 0 && txt.indexOf('一级柜B') >= 0
        && g2dom.order.some((r) => r.text.indexOf('二级块B') >= 0);
    })(),
    gErr(g2dom) || show((g2dom && g2dom.order || []).map((r) => r.text)));
  /* 点击非活动墙（墙1）的柜体行 → 先切墙再选中 */
  const g2clickRow = await (async () => {
    try {
      const loc = page.locator('.layer-tree .row.obj-row').filter({ hasText: '一级柜A' }).first();
      await loc.click({ timeout: 4000 });
      return { ok: true };
    } catch (e) {
      return { ok: false, err: String((e && e.message) || e).split('\n')[0] };
    }
  })();
  await page.waitForTimeout(400);
  const g2sel = await run(() => {
    const s = window.__design;
    return {
      ok: true,
      activeWallId: s.activeWallId,
      selType: s.selection && s.selection.type,
      selId: s.selection && s.selection.id,
    };
  });
  ok('G2.7 点击非活动墙的柜体行 → 活动墙切到该墙并选中柜体',
    gOk(g2pre) && gOk(g2sel) && g2sel.activeWallId === g2pre.w1Id && g2sel.selId === g2pre.cbAId,
    (g2clickRow.ok ? '' : g2clickRow.err) || show(g2sel));
  /* 墙体重命名（先单击切到该墙使其成为活动墙，再双击墙名 → 浮层输入 → Enter 提交） */
  let renameUi = { ok: false, err: '未执行' };
  try {
    const row = (await page.$$('[data-wall-row="' + (g2pre.w2Id || '') + '"]'))[0];
    if (row) { await row.click({ timeout: 4000 }); await page.waitForTimeout(300); }
    const nm = (await page.$$('[data-wall-row="' + (g2pre.w2Id || '') + '"] .nm'))[0];
    if (nm) {
      await nm.dblclick({ timeout: 4000 });
      await page.waitForTimeout(300);
      const inp = (await page.$$('.layer-rename'))[0];
      if (inp) {
        await inp.fill('厨房墙');
        await inp.press('Enter');
        await page.waitForTimeout(350);
        renameUi = { ok: true };
      } else {
        renameUi = { ok: false, err: '重命名输入框未出现' };
      }
    } else {
      renameUi = { ok: false, err: '未找到墙行名称' };
    }
  } catch (e) {
    renameUi = { ok: false, err: String((e && e.message) || e).split('\n')[0] };
  }
  const g2rename = await run(() => {
    const s = window.__design;
    return { ok: true, all: (s.room.walls || []).map((x) => ({ id: x.id, name: x.name })) };
  });
  ok('G2.8 双击墙名可重命名（setWallProp name 生效）',
    renameUi.ok && gOk(g2rename) && g2rename.all.some((w) => w.name === '厨房墙'),
    (renameUi.ok ? '' : renameUi.err) || show(g2rename && g2rename.all));
  /* 最少保留：只剩 1 个画布时 .del2 禁用；只剩 1 面墙时 .wdel 禁用 */
  const g2min = await run(() => {
    const s = window.__design;
    return { ok: true, canvases: s.canvases.length, walls: s.wallCount };
  });
  /* 减少画布到 1（保留当前空间） */
  await run(() => {
    const s = window.__design;
    while (s.canvases.length > 1) s.deleteCanvas(0);
    return { ok: true };
  });
  await page.waitForTimeout(400);
  const g2minDom = await run(() => {
    const s = window.__design;
    const del2 = [...document.querySelectorAll('.canvas-item .del2')];
    return {
      ok: true,
      canvases: s.canvases.length,
      del2: del2.length,
      del2Disabled: del2.length ? del2.every((b) => b.disabled) : false,
    };
  });
  ok('G2.9 仅剩 1 个画布时删除按钮 .del2 禁用',
    gOk(g2minDom) && g2minDom.canvases === 1 && g2minDom.del2 === 1 && g2minDom.del2Disabled === true,
    gErr(g2minDom) || show(g2minDom));
  /* 当前空间删到 1 面墙，检查 .wdel 禁用 */
  await run(() => {
    const s = window.__design;
    const walls = s.room.walls || [];
    if (walls.length > 1) s.deleteWall(walls[walls.length - 1].id);
    return { ok: true };
  });
  await page.waitForTimeout(400);
  const g2wallDom = await run(() => {
    const s = window.__design;
    const wdel = [...document.querySelectorAll('[data-wall-row] .wdel')];
    return {
      ok: true,
      walls: s.wallCount,
      rows: document.querySelectorAll('[data-wall-row]').length,
      wdel: wdel.length,
      wdelDisabled: wdel.length ? wdel.every((b) => b.disabled) : false,
    };
  });
  ok('G2.10 仅剩 1 面墙时删除按钮 .wdel 禁用、墙行仍显示',
    gOk(g2wallDom) && g2wallDom.walls === 1 && g2wallDom.rows === 1 && g2wallDom.wdelDisabled === true,
    gErr(g2wallDom) || show(g2wallDom));

  /* ================= #3 G3 墙体删除级联 ================= */
  const g3 = await run(() => {
    const s = window.__design;
    s.addCanvas();
    const w1 = s.room.walls[0];
    const cbA = s.createCabinetFromPreset(0);
    if (cbA) s.renameLayer({ kind: 'cabinet', id: cbA.id }, '保留柜A');
    const w2 = s.addWall();
    const cbB = s.createCabinetFromPreset(0);
    if (cbB) s.renameLayer({ kind: 'cabinet', id: cbB.id }, '级联柜B');
    const blk = s.addBlock();
    const before = {
      walls: s.wallCount,
      cabs: s.room.cabinets.length,
      blocks: s.room.blocks.length,
      activeIdx: s.room.activeWallIdx,
      mode: s.canvasMode,
    };
    const r1 = s.deleteWall(w2.id);
    const after1 = {
      walls: s.wallCount,
      wallIds: (s.room.walls || []).map((w) => w.id),
      cabIds: (s.room.cabinets || []).map((c) => c.id),
      blocks: (s.room.blocks || []).length,
      activeIdx: s.room.activeWallIdx,
      activeWallId: s.activeWallId,
      mode: s.canvasMode,
      selType: s.selection && s.selection.type,
    };
    const r2 = s.deleteWall(w1.id);                      // 仅剩 1 面 → false
    const after2 = { walls: s.wallCount, wallIds: (s.room.walls || []).map((w) => w.id) };
    /* 删「非活动墙」：活动索引应保持不变，剩余墙仍正确 */
    const w3 = s.addWall();                              // 2 面，active=1
    const w3Id = w3 ? w3.id : null;
    const firstId = (s.room.walls || [])[0].id;
    s.selectWall(firstId);
    const r3 = s.deleteWall(w3Id);
    const after3 = {
      walls: s.wallCount,
      activeIdx: s.room.activeWallIdx,
      activeWallId: s.activeWallId,
      wallId: (s.room.walls || [])[0] ? s.room.walls[0].id : null,
    };
    return {
      ok: true, w1Id: w1 ? w1.id : null, w2Id: w2 ? w2.id : null,
      cbAId: cbA ? cbA.id : null, cbBId: cbB ? cbB.id : null, blkId: blk ? blk.id : null,
      before, r1, after1, r2, after2, r3, after3,
    };
  });
  ok('G3.1 deleteWall(该墙) 返回 true 且 walls 减 1',
    gOk(g3) && g3.r1 === true && g3.after1.walls === g3.before.walls - 1,
    gErr(g3) || show({ r1: g3 && g3.r1, before: g3 && g3.before && g3.before.walls, after: g3 && g3.after1 && g3.after1.walls }));
  ok('G3.2 该墙上的柜体从 room 级联消失',
    gOk(g3) && g3.after1.cabIds.indexOf(g3.cbBId) < 0,
    gErr(g3) || show({ cabs: g3 && g3.after1 && g3.after1.cabIds, removed: g3 && g3.cbBId }));
  ok('G3.3 该墙上的预留块级联消失，其他墙柜体保留',
    gOk(g3) && g3.after1.blocks === 0 && g3.after1.cabIds.indexOf(g3.cbAId) >= 0,
    gErr(g3) || show({ blocks: g3 && g3.after1 && g3.after1.blocks, cabs: g3 && g3.after1 && g3.after1.cabIds }));
  ok('G3.4 删除后 activeWallIdx 修正为合法值并指向剩余墙',
    gOk(g3) && g3.after1.activeIdx === 0 && g3.after1.activeWallId === g3.w1Id,
    gErr(g3) || show({ idx: g3 && g3.after1 && g3.after1.activeIdx, wallId: g3 && g3.after1 && g3.after1.activeWallId }));
  /* v3.7：只剩一面墙也留在平面图（2D 不再有立面可选） */
  ok('G3.5 只剩 1 面墙时 canvasMode 仍是 floorplan',
    gOk(g3) && g3.after1.mode === 'floorplan',
    gErr(g3) || show({ mode: g3 && g3.after1 && g3.after1.mode }));
  ok('G3.6 仅剩 1 面墙时 deleteWall 返回 false 且不删',
    gOk(g3) && g3.r2 === false && g3.after2.walls === 1,
    gErr(g3) || show({ r2: g3 && g3.r2, walls: g3 && g3.after2 && g3.after2.walls }));
  ok('G3.7 删除非活动墙：返回 true、activeWallIdx 保持在剩余墙',
    gOk(g3) && g3.r3 === true && g3.after3.walls === 1 && g3.after3.activeIdx === 0
      && g3.after3.activeWallId === g3.after3.wallId,
    gErr(g3) || show(g3 && g3.after3));
  ok('G3.8 墙体级联删除后选中态回到墙面（不悬空）',
    gOk(g3) && g3.after1.selType === 'wall',
    gErr(g3) || show({ selType: g3 && g3.after1 && g3.after1.selType }));

  /* ================= #4 G4 迷你平面图 + 顶栏精简（M2.2 口径） =================
   * M2.2：顶栏墙面操作区全部移除（add-wall / mode-* 不存在，只留 wall-info）；
   * MiniPlan 在 2D 立面下始终显示（含单墙），点击进平面图（单墙也允许），平面图下隐藏。 */
  const g4pre = await run(() => {
    const s = window.__design;
    s.addCanvas();                                     // 干净单墙空间
    s.setCanvasMode('elevation');
    return { ok: true, walls: s.wallCount, mode: s.canvasMode };
  });
  await page.waitForTimeout(650);
  const g4 = await run(() => {
    const el = document.querySelector('[data-role="mini-plan"]');
    const topbar = {
      addWall: !!document.querySelector('[data-role="add-wall"]'),
      modeEl: !!document.querySelector('[data-role="mode-elevation"]'),
      modeFp: !!document.querySelector('[data-role="mode-floorplan"]'),
      modeTop: !!document.querySelector('[data-role="mode-top"]'),
      wallInfo: !!document.querySelector('[data-role="wall-info"]'),
    };
    if (!el) return { ok: true, exists: false, topbar };
    const cs = getComputedStyle(el);
    const bg = cs.backgroundColor || '';
    const m = /rgba?\(([^)]+)\)/.exec(bg);
    const parts = m ? m[1].split(',').map((x) => parseFloat(x)) : [];
    const alpha = parts.length >= 4 ? parts[3] : 1;
    const r = el.getBoundingClientRect();
    return {
      ok: true,
      exists: true,
      w: r.width,
      h: r.height,
      bg,
      alpha,
      opacity: parseFloat(cs.opacity),
      hasSvg: !!el.querySelector('svg'),
      mode: window.__design.canvasMode,
      topbar,
    };
  });
  const miniClick = await clickSel('[data-role="mini-plan"]');
  await page.waitForTimeout(500);
  const g4after = await run(() => ({ ok: true, mode: window.__design.canvasMode, present: !!document.querySelector('[data-role="mini-plan"]') }));
  await run(() => { const s = window.__design; s.setCanvasMode('elevation'); return { ok: true }; });
  await page.waitForTimeout(500);
  const g4back = await run(() => ({ ok: true, present: !!document.querySelector('[data-role="mini-plan"]') }));
  /* 多墙时顶栏保留 wall-info（墙 N / 共 M 面） */
  await run(() => {
    const s = window.__design;
    s.addWall();
    s.setCanvasMode('elevation');
    return { ok: true };
  });
  await page.waitForTimeout(500);
  const g4info = await run(() => ({
    ok: true,
    wallInfo: !!document.querySelector('[data-role="wall-info"]'),
    addWall: !!document.querySelector('[data-role="add-wall"]'),
    modeFp: !!document.querySelector('[data-role="mode-floorplan"]'),
    modeTop: !!document.querySelector('[data-role="mode-top"]'),
  }));
  ok('G4.1 单墙立面也显示迷你平面图 [data-role="mini-plan"]（M2.2：不再限多墙）',
    gOk(g4pre) && gOk(g4) && g4.exists === true,
    gErr(g4) || show({ walls: g4pre && g4pre.walls, exists: g4 && g4.exists }));
  ok('G4.2 MiniPlan 内含迷你平面图 SVG',
    gOk(g4) && g4.hasSvg === true, gErr(g4) || show({ hasSvg: g4 && g4.hasSvg }));
  ok('G4.3 MiniPlan 半透明（背景 alpha<1）',
    gOk(g4) && ((g4.alpha > 0.3 && g4.alpha < 0.995) || (g4.opacity > 0.3 && g4.opacity < 1)),
    gErr(g4) || show({ bg: g4 && g4.bg, alpha: g4 && g4.alpha, opacity: g4 && g4.opacity }));
  ok('G4.4 MiniPlan 尺寸紧凑（画布左上角 HUD，120–260 × 90–200）',
    gOk(g4) && g4.w >= 120 && g4.w <= 260 && g4.h >= 90 && g4.h <= 200,
    gErr(g4) || show({ w: g4 && g4.w, h: g4 && g4.h }));
  ok('G4.5 单墙点击 MiniPlan → canvasMode 切到 floorplan（M2.2：单墙也允许）',
    miniClick.ok && gOk(g4after) && g4after.mode === 'floorplan',
    (miniClick.ok ? '' : miniClick.err) || show({ mode: g4after && g4after.mode }));
  ok('G4.6 平面图模式下 MiniPlan 隐藏',
    gOk(g4after) && g4after.present === false,
    gErr(g4after) || show({ present: g4after && g4after.present }));
  ok('G4.7 切回立面后 MiniPlan 重新出现',
    gOk(g4back) && g4back.present === true,
    gErr(g4back) || show({ present: g4back && g4back.present }));
  ok('G4.8 顶栏墙面操作区全部不存在（add-wall / mode-elevation / mode-floorplan / mode-top）',
    gOk(g4) && g4.topbar && g4.topbar.addWall === false && g4.topbar.modeEl === false
      && g4.topbar.modeFp === false && g4.topbar.modeTop === false,
    gErr(g4) || show(g4 && g4.topbar));
  ok('G4.9 顶栏保留 [data-role="wall-info"]（多墙时显示墙位）',
    gOk(g4info) && g4info.wallInfo === true && g4info.addWall === false && g4info.modeFp === false && g4info.modeTop === false,
    gErr(g4info) || show(g4info));

  /* ================= #5 G5 平面图增强 ================= */
  /* (a) 缩放：可以缩到 30% 以下，下限 8% */
  const zoomRes = await run(async () => {
    const s = window.__design;
    const btns = [...document.querySelectorAll('.zoom button')];
    if (btns.length < 2) return { ok: false, err: '缺少缩放按钮' };
    const out = btns[0];
    const seq = [];
    for (let i = 0; i < 80; i++) {
      const before = s.zoom;
      out.click();
      await new Promise((r) => setTimeout(r, 16));
      seq.push(s.zoom);
      if (s.zoom === before) break;
    }
    const minZoom = s.zoom;
    out.click();
    await new Promise((r) => setTimeout(r, 16));
    const afterExtra = s.zoom;
    const pct = (document.querySelector('.zoom .pct') || {}).textContent || '';
    /* 恢复到便于后续点选的缩放（用放大按钮，顺便验证放大路径） */
    const zin = btns[1];
    let guard = 0;
    while (s.zoom < 0.6 && guard < 60) { zin.click(); await new Promise((r) => setTimeout(r, 12)); guard++; }
    return { ok: true, start: seq[0], minZoom, afterExtra, pct, restored: s.zoom, below30: seq.some((z) => z < 0.3) };
  });
  ok('G5.1 初始缩放有效（> 8% 下限）',
    gOk(zoomRes) && zoomRes.start > 0.08, gErr(zoomRes) || show({ start: zoomRes && zoomRes.start }));
  ok('G5.2 连续缩小可低于 30%（用户 #5 的核心诉求）',
    gOk(zoomRes) && zoomRes.below30 === true, gErr(zoomRes) || show({ min: zoomRes && zoomRes.minZoom }));
  ok('G5.3 缩放下限 = 8%（不再停在 30%）',
    gOk(zoomRes) && zoomRes.minZoom >= 0.08 - 0.002 && zoomRes.minZoom <= 0.3,
    gErr(zoomRes) || show({ min: zoomRes && zoomRes.minZoom }));
  ok('G5.4 到达下限后再点缩小不再变小',
    gOk(zoomRes) && zoomRes.afterExtra === zoomRes.minZoom,
    gErr(zoomRes) || show({ min: zoomRes && zoomRes.minZoom, after: zoomRes && zoomRes.afterExtra }));
  ok('G5.5 放大按钮可恢复缩放（放大路径可用）',
    gOk(zoomRes) && zoomRes.restored >= 0.6, gErr(zoomRes) || show({ restored: zoomRes && zoomRes.restored }));

  /* (b) addWallFromPoint：从端点 +90° 续接 */
  const aw = await run(() => {
    const s = window.__design;
    s.addCanvas();
    const w1 = s.room.walls[0];
    const w2 = s.addWall();                            // L 型，active=w2
    const a = ((Number(w2.angle) || 0) * Math.PI) / 180;
    const end = { x: (Number(w2.x) || 0) + (Number(w2.length) || 0) * Math.cos(a), y: (Number(w2.y) || 0) + (Number(w2.length) || 0) * Math.sin(a) };
    const seg = s.addWallFromPoint(w2.id, 'end');
    const walls = s.room.walls || [];
    const wi = walls.findIndex((w) => w.id === w2.id);
    const si = walls.findIndex((w) => w.id === (seg && seg.id));
    return {
      ok: true,
      w1Id: w1 ? w1.id : null,
      w2Id: w2.id,
      seg: !!seg,
      newId: seg ? seg.id : null,
      walls: s.wallCount,
      gap: seg ? Math.hypot(seg.x - end.x, seg.y - end.y) : -1,
      angleDiff: seg ? ((((seg.angle - w2.angle) % 360) + 360) % 360) : -1,
      insertedAfter: seg ? si === wi + 1 : false,
      activeId: s.activeWallId,
      mode: s.canvasMode,
    };
  });
  ok('G5.6 addWallFromPoint：墙数 +1',
    gOk(aw) && aw.seg === true && aw.walls === 3, gErr(aw) || show({ walls: aw && aw.walls }));
  ok('G5.7 addWallFromPoint：新墙起点 = 被点端点（±2mm）',
    gOk(aw) && aw.gap >= 0 && aw.gap <= 2, gErr(aw) || show({ gap: aw && aw.gap }));
  ok('G5.8 addWallFromPoint：新墙与原墙夹角 90°',
    gOk(aw) && aw.angleDiff === 90, gErr(aw) || show({ diff: aw && aw.angleDiff }));
  ok('G5.9 addWallFromPoint：新墙插在原墙之后、成为活动墙并切平面图',
    gOk(aw) && aw.insertedAfter === true && aw.activeId === aw.newId && aw.mode === 'floorplan',
    gErr(aw) || show({ inserted: aw && aw.insertedAfter, active: aw && aw.activeId, mode: aw && aw.mode }));

  /* (c) UI：平面图端点单击建墙（真实指针事件） */
  const epPre = await run(() => {
    const s = window.__design;
    s.addCanvas();
    s.addWall();
    s.setCanvasMode('floorplan');
    return { ok: true, walls: s.wallCount };
  });
  await page.waitForTimeout(600);
  const ep = await run(() => {
    const s = window.__design;
    const w = s.activeWall;
    const svg = document.querySelector('.canvas-stage svg');
    if (!w || !svg) return { ok: false, err: '缺少活动墙或平面图 SVG' };
    const ctm = svg.getScreenCTM && svg.getScreenCTM();
    if (!ctm) return { ok: false, err: 'getScreenCTM 不可用' };
    const a = ((Number(w.angle) || 0) * Math.PI) / 180;
    const mm = { x: (Number(w.x) || 0) + (Number(w.length) || 0) * Math.cos(a), y: (Number(w.y) || 0) + (Number(w.length) || 0) * Math.sin(a) };
    const p = new DOMPoint(mm.x, mm.y).matrixTransform(ctm);
    return { ok: true, x: p.x, y: p.y, mm, wallId: w.id, walls: s.wallCount };
  });
  let epClick = false;
  if (gOk(ep) && Number.isFinite(ep.x) && Number.isFinite(ep.y)) {
    try {
      await page.mouse.move(ep.x, ep.y);
      await page.mouse.click(ep.x, ep.y);
      epClick = true;
    } catch (e) { epClick = false; }
  }
  await page.waitForTimeout(600);
  const epAfter = await run(() => {
    const s = window.__design;
    const walls = s.room.walls || [];
    const seg = s.activeWall;
    return {
      ok: true,
      walls: s.wallCount,
      mode: s.canvasMode,
      newStart: seg ? { x: seg.x, y: seg.y } : null,
      newId: seg ? seg.id : null,
    };
  });
  ok('G5.10 UI 单击平面图端点 → 续接新墙（墙数 +1）',
    gOk(epPre) && gOk(ep) && epClick && gOk(epAfter) && epAfter.walls === epPre.walls + 1,
    gErr(ep) || show({ before: epPre && epPre.walls, after: epAfter && epAfter.walls, click: epClick }));
  ok('G5.11 UI 单击建墙：新墙起点 = 点击端点（±2mm）',
    (() => {
      if (!gOk(ep) || !gOk(epAfter) || !epAfter.newStart) return false;
      return Math.hypot(epAfter.newStart.x - ep.mm.x, epAfter.newStart.y - ep.mm.y) <= 2;
    })(),
    gErr(epAfter) || show({ mm: ep && ep.mm, start: epAfter && epAfter.newStart }));
  ok('G5.12 UI 单击建墙后进入平面图模式',
    gOk(epAfter) && epAfter.mode === 'floorplan',
    gErr(epAfter) || show({ mode: epAfter && epAfter.mode }));

  /* (d) moveCabinetInPlan：跨墙改归属 / 允许越界 / noCommit */
  const mv = await run(() => {
    const s = window.__design;
    s.addCanvas();
    const cb = s.createCabinetFromPreset(0);
    const w2 = s.addWall();
    if (!cb) return { ok: false, err: '柜体创建失败' };
    const cabs0 = s.room.cabinets.length;
    const undo0 = s._undo.length;
    const r1 = s.moveCabinetInPlan(cb.id, { wallId: w2.id, x: 500 });
    const m1 = { wallId: cb.wallId, x: cb.x, cabs: s.room.cabinets.length, selType: s.selection && s.selection.type, selId: s.selection && s.selection.id };
    const undo1 = s._undo.length;
    s.moveCabinetInPlan(cb.id, { wallId: w2.id, x: -250 }, { noCommit: true });
    const undo2 = s._undo.length;
    const negX = cb.x;
    s.moveCabinetInPlan(cb.id, { wallId: w2.id, x: (Number(w2.length) || 0) + 300 }, { noCommit: true });
    const overX = cb.x;
    return {
      ok: true, cbId: cb.id, w2Id: w2.id, cabs0, undo0, undo1, undo2,
      r1: !!r1, m1, negX, overX, wallLen: Number(w2.length) || 0,
    };
  });
  ok('G5.13 moveCabinetInPlan 跨墙改归属（wallId 变化、x≈500）',
    gOk(mv) && mv.r1 === true && mv.m1.wallId === mv.w2Id && Math.abs(mv.m1.x - 500) <= 10,
    gErr(mv) || show({ wallId: mv && mv.m1 && mv.m1.wallId, x: mv && mv.m1 && mv.m1.x }));
  ok('G5.14 拖柜体不增删对象（room 柜体数不变）且选中柜体',
    gOk(mv) && mv.m1.cabs === mv.cabs0 && mv.m1.selType === 'cabinet' && mv.m1.selId === mv.cbId,
    gErr(mv) || show({ cabs0: mv && mv.cabs0, cabs: mv && mv.m1 && mv.m1.cabs }));
  ok('G5.15 moveCabinetInPlan({noCommit:true}) 不进撤销栈',
    gOk(mv) && mv.undo1 === mv.undo2, gErr(mv) || show({ undo1: mv && mv.undo1, undo2: mv && mv.undo2 }));
  ok('G5.16 允许柜体沿墙坐标 x<0（阳角越界不夹回）',
    gOk(mv) && mv.negX < 0, gErr(mv) || show({ negX: mv && mv.negX }));
  ok('G5.17 允许柜体超出墙长（x 可 > wall.length）',
    gOk(mv) && mv.overX > mv.wallLen, gErr(mv) || show({ overX: mv && mv.overX, wallLen: mv && mv.wallLen }));
  /* 越界 x 的工程往返（persist 放宽夹取） */
  const rt = await run(async () => {
    const { buildProjectJSON } = await import('/src/core/exporters.js');
    const { normalizeProject } = await import('/src/core/persist.js');
    const s = window.__design;
    const cb = (s.room.cabinets || []).find((c) => !c.hidden);
    if (!cb) return { ok: false, err: '没有可测柜体' };
    s.moveCabinetInPlan(cb.id, { wallId: cb.wallId, x: -250 });
    const json = JSON.parse(buildProjectJSON(s));
    const res = normalizeProject(json);
    if (!res || !res.ok) return { ok: false, err: 'normalizeProject 失败: ' + (res && res.reason) };
    const room = res.data.canvases[s.currentCanvas] || {};
    const cb2 = (room.cabinets || []).find((c) => c.id === cb.id) || {};
    return { ok: true, x: cb2.x, wallId: cb2.wallId, expectWall: cb.wallId, cbId: cb.id };
  });
  ok('G5.18 越界柜体（x<0）工程往返仍保留 x 与 wallId',
    gOk(rt) && Math.abs(rt.x - (-250)) <= 2 && rt.wallId === rt.expectWall,
    gErr(rt) || show(rt));
  /* (e) 选中墙按 Delete 级联删除 */
  const dkPre = await run(() => {
    const s = window.__design;
    s.addCanvas();
    s.createCabinetFromPreset(0);
    const w2 = s.addWall();
    const cbB = s.createCabinetFromPreset(0);
    s.selectWall(w2.id);
    return { ok: true, walls: s.wallCount, w2Id: w2.id, cbBId: cbB ? cbB.id : null, selType: s.selection && s.selection.type };
  });
  await page.keyboard.press('Delete');
  await page.waitForTimeout(500);
  const dkAfter = await run(() => {
    const s = window.__design;
    return {
      ok: true,
      walls: s.wallCount,
      cabs: (s.room.cabinets || []).length,
      mode: s.canvasMode,
      selType: s.selection && s.selection.type,
    };
  });
  ok('G5.19 选中墙体按 Delete → 级联删除该墙（walls-1）',
    gOk(dkPre) && gOk(dkAfter) && dkAfter.walls === dkPre.walls - 1,
    gErr(dkAfter) || show({ before: dkPre && dkPre.walls, after: dkAfter && dkAfter.walls }));
  ok('G5.20 Delete 删墙后该墙柜体消失、只剩首墙柜体',
    gOk(dkPre) && gOk(dkAfter) && dkAfter.cabs === 1,
    gErr(dkAfter) || show({ cabs: dkAfter && dkAfter.cabs }));
  ok('G5.21 Delete 删墙后 canvasMode 仍是 floorplan、选中态回到墙面',
    gOk(dkAfter) && dkAfter.mode === 'floorplan' && dkAfter.selType === 'wall',
    gErr(dkAfter) || show({ mode: dkAfter && dkAfter.mode, selType: dkAfter && dkAfter.selType }));

  /* (f) M2.2 墙体整面拖拽 moveWall + 端点吸附 */
  const mw = await run(() => {
    const s = window.__design;
    s.addCanvas();
    const w1 = s.room.walls[0];                        // (0,0) angle0 len4200
    const w2 = s.addWall();                            // start(4200,0) angle90 len3000
    /* 无吸附平移：移到远离所有端点处 */
    s.moveWall(w2.id, { x: 3700, y: 500 }, { noCommit: true });
    const noSnap = { x: w2.x, y: w2.y, len: w2.length, angle: w2.angle };
    /* 单端吸附：起点靠近 w1 终点 (4200,0)，应吸附过去 */
    s.moveWall(w2.id, { x: 4300, y: 100 }, { noCommit: true });
    const startSnap = { x: w2.x, y: w2.y, len: w2.length, angle: w2.angle };
    /* 两端吸附：w3 竖直长 3000，拖到 w1 终点与 w2 终点附近 → 按两点重定角度/长度 */
    const w3 = s.addWall();
    s.setWallProp(w3.id, 'x', 4100);
    s.setWallProp(w3.id, 'y', 250);
    s.setWallProp(w3.id, 'angle', 90);
    s.setWallProp(w3.id, 'length', 3000);
    const undo0 = s._undo.length;
    s.moveWall(w3.id, { x: 4140, y: 140 }, { noCommit: true });
    const undo1 = s._undo.length;
    const rad = ((Number(w3.angle) || 0) * Math.PI) / 180;
    const both = {
      x: w3.x, y: w3.y, angle: w3.angle, len: w3.length,
      end: { x: w3.x + w3.length * Math.cos(rad), y: w3.y + w3.length * Math.sin(rad) },
    };
    /* moveWallEndpoint 也吸附：w3 的 end 拖到 w2 终点附近 → 精确吸附到 (4200,3000) */
    s.moveWallEndpoint(w3.id, 'end', { x: 4250, y: 2950 }, { noCommit: true });
    const rad2 = ((Number(w3.angle) || 0) * Math.PI) / 180;
    const epSnap = {
      end: { x: w3.x + w3.length * Math.cos(rad2), y: w3.y + w3.length * Math.sin(rad2) },
      angle: w3.angle, len: w3.length,
    };
    return {
      ok: true,
      w1Id: w1.id, w2Id: w2.id, w3Id: w3.id,
      anchorA: { x: 4200, y: 0 },
      anchorB: { x: 4200, y: 3000 },
      noSnap, startSnap, both, epSnap, undo0, undo1,
      w3Start: { x: w3.x, y: w3.y },
    };
  });
  ok('G5.22 moveWall 无吸附平移：起点落到目标坐标、角度/长度不变',
    gOk(mw) && mw.noSnap.x === 3700 && mw.noSnap.y === 500
      && mw.noSnap.len === 3000 && mw.noSnap.angle === 90,
    gErr(mw) || show({ noSnap: mw && mw.noSnap }));
  ok('G5.23 moveWall 起点吸附到其它墙端点（±1mm）',
    gOk(mw) && Math.hypot(mw.startSnap.x - mw.anchorA.x, mw.startSnap.y - mw.anchorA.y) <= 1,
    gErr(mw) || show({ got: mw && mw.startSnap, anchor: mw && mw.anchorA }));
  ok('G5.24 moveWall 两端都吸附时按两点重定角度/长度（90° / 3000 / 终点吸附）',
    gOk(mw) && mw.both.angle === 90 && Math.abs(mw.both.len - 3000) <= 2
      && Math.hypot(mw.both.end.x - mw.anchorB.x, mw.both.end.y - mw.anchorB.y) <= 2,
    gErr(mw) || show({ both: mw && mw.both, anchor: mw && mw.anchorB }));
  ok('G5.25 moveWall({noCommit:true}) 不进撤销栈',
    gOk(mw) && mw.undo0 === mw.undo1, gErr(mw) || show({ undo0: mw && mw.undo0, undo1: mw && mw.undo1 }));
  ok('G5.26 moveWallEndpoint 端点吸附：end 拖到其它墙端点附近 → 精确吸附',
    gOk(mw) && Math.hypot(mw.epSnap.end.x - mw.anchorB.x, mw.epSnap.end.y - mw.anchorB.y) <= 2,
    gErr(mw) || show({ got: mw && mw.epSnap, anchor: mw && mw.anchorB }));

  /* ================= #6 G6 平面图拖柜体圆角（M2.2：仅 br/bl 两角） =================
   * M2.2 删除顶视图：异形圆角改在平面图直接拖选中柜体的「前侧两角」；
   * 贴墙侧 tl/tr 不允许圆角（store 必须拒绝），保证贴墙那一面始终平直。 */
  const g6 = await run(async () => {
    const s = window.__design;
    const rnd = await import('/src/core/render2d.js');
    const geo = await import('/src/core/geometry.js');
    s.addCanvas();
    const cb = s.createCabinetFromPreset(0);           // 衣柜 1800×2400×600
    if (!cb) return { ok: false, err: '柜体创建失败' };
    s.switchActiveWall(0);
    s.setCanvasMode('floorplan');                      // M2.2：单墙也允许
    const svgPlain = String(rnd.renderFloorplanSVG(s.room, s.theme, null, s.styleIdx, {}));
    const svgSel = String(rnd.renderFloorplanSVG(s.room, s.theme, { type: 'cabinet', id: cb.id }, s.styleIdx, {}));
    const corners = [...svgSel.matchAll(/data-cab-corner="([^"]+)"/g)].map((m) => m[1]);
    const undo0 = s._undo.length;
    const r1 = s.setCabinetCornerRadius(cb.id, 'br', 150);
    const set1 = {
      cornerR: cb.cornerR ? { ...cb.cornerR } : null,
      rawLen: Array.isArray(cb.outline) ? cb.outline.length : -1,
      brR: Array.isArray(cb.outline) && cb.outline[2] ? cb.outline[2].r : null,
      pts: Array.isArray(cb.outline) ? geo.outlinePoints(cb.outline).length : -1,
      area: Array.isArray(cb.outline) ? geo.outlineArea(cb.outline) : -1,
      wd: cb.w * cb.d,
    };
    const outlineAfterBr = JSON.stringify(cb.outline || null);
    const rTl = s.setCabinetCornerRadius(cb.id, 'tl', 120);   // 贴墙侧：必须拒绝
    const rTr = s.setCabinetCornerRadius(cb.id, 'tr', 120);   // 贴墙侧：必须拒绝
    const outlineAfterReject = JSON.stringify(cb.outline || null);
    const cornerR2 = cb.cornerR ? { ...cb.cornerR } : null;
    const undo1 = s._undo.length;
    s.setCabinetCornerRadius(cb.id, 'bl', 80, { noCommit: true });
    const undo2 = s._undo.length;
    s.setSelection({ type: 'cabinet', id: cb.id });
    return {
      ok: true,
      cbId: cb.id,
      mode: s.canvasMode,
      modeRet: s.canvasMode,
      plainCorners: (svgPlain.match(/data-cab-corner=/g) || []).length,
      corners,
      undo0, undo1, undo2,
      r1: !!r1,
      rTl: rTl,
      rTr: rTr,
      tlRejected: rTl === null || rTl === undefined,
      trRejected: rTr === null || rTr === undefined,
      set1,
      cornerR2,
      outlineUnchanged: outlineAfterBr === outlineAfterReject,
    };
  });
  await page.waitForTimeout(600);
  const g6dom = await run(() => ({
    ok: true,
    mode: window.__design.canvasMode,
    corners: [...document.querySelectorAll('.canvas-stage [data-cab-corner]')].map((el) => el.getAttribute('data-cab-corner')),
    tl: document.querySelectorAll('.canvas-stage [data-cab-corner="tl"]').length,
    tr: document.querySelectorAll('.canvas-stage [data-cab-corner="tr"]').length,
  }));
  ok('G6.1 平面图选中柜体只有 2 个角手柄，且仅 br/bl（无 tl/tr）',
    gOk(g6) && g6.corners.length === 2 && g6.corners.indexOf('br') >= 0 && g6.corners.indexOf('bl') >= 0
      && g6.corners.indexOf('tl') < 0 && g6.corners.indexOf('tr') < 0,
    gErr(g6) || show({ corners: g6 && g6.corners }));
  ok('G6.2 未选中柜体时平面图无角手柄（对照）',
    gOk(g6) && g6.plainCorners === 0, gErr(g6) || show({ plain: g6 && g6.plainCorners }));
  ok('G6.3 setCabinetCornerRadius("br",150) 生效：cornerR.br=150、outline 的 br 顶点带 r',
    gOk(g6) && g6.r1 === true && !!g6.set1.cornerR && g6.set1.cornerR.br === 150
      && g6.set1.rawLen === 4 && g6.set1.brR === 150 && g6.set1.pts > 4,
    gErr(g6) || show({ cornerR: g6 && g6.set1 && g6.set1.cornerR, brR: g6 && g6.set1 && g6.set1.brR }));
  ok('G6.4 圆角后平面轮廓面积 < 柜体 w×d',
    gOk(g6) && g6.set1.area > 0 && g6.set1.area < g6.set1.wd,
    gErr(g6) || show({ area: g6 && g6.set1 && g6.set1.area, wd: g6 && g6.set1 && g6.set1.wd }));
  ok('G6.5 贴墙侧 tl/tr 圆角必须被拒绝（返回 null、cornerR 保持 0、outline 不变）',
    gOk(g6) && g6.tlRejected === true && g6.trRejected === true
      && g6.cornerR2 && g6.cornerR2.tl === 0 && g6.cornerR2.tr === 0 && g6.outlineUnchanged === true,
    gErr(g6) || show({ tl: g6 && g6.tlRejected, tr: g6 && g6.trRejected, cornerR: g6 && g6.cornerR2 }));
  ok('G6.6 平面图 DOM 恰好 2 个 [data-cab-corner]（br/bl），tl/tr 手柄为 0',
    gOk(g6dom) && g6dom.mode === 'floorplan' && g6dom.corners.length === 2
      && g6dom.corners.indexOf('br') >= 0 && g6dom.corners.indexOf('bl') >= 0
      && g6dom.tl === 0 && g6dom.tr === 0,
    gErr(g6dom) || show(g6dom));
  ok('G6.7 setCabinetCornerRadius({noCommit:true}) 不进撤销栈',
    gOk(g6) && g6.undo1 === g6.undo2, gErr(g6) || show({ undo1: g6 && g6.undo1, undo2: g6 && g6.undo2 }));

  /* ================= #7 G7 顶封板三面围合 ================= */
  const g7 = await run(async () => {
    const s = window.__design;
    const partsMod = await import('/src/core/parts.js');
    const rnd = await import('/src/core/render2d.js');
    const exp = await import('/src/core/exporters.js');
    s.addCanvas();
    s.setCanvasMode('elevation');
    const cb = s.createCabinetFromPreset(0);            // 衣柜 1800×2400×600
    if (!cb) return { ok: false, err: '柜体创建失败' };
    s.extendTo(cb, 'top');
    s.setCabinetGap(cb, 'top', 120);
    s.setPartSpec(cb, 'topFill', 'board');
    const parts = partsMod.buildParts(cb);
    const pick = (role) => parts.filter((p) => p.role === role);
    const front = pick('topFill')[0] || null;
    const left = pick('topFillL')[0] || null;
    const right = pick('topFillR')[0] || null;
    const side = pick('sideL')[0] || null;
    const roles = [...new Set(parts.map((p) => p.role))];
    const groups = partsMod.PART_GROUPS || {};
    const groupOf = Object.values(groups).find((arr) => Array.isArray(arr) && arr.indexOf('topFillL') >= 0 && arr.indexOf('topFillR') >= 0 && arr.indexOf('topFill') >= 0) || null;
    const bom = s.bom;
    const bomRoles = [...new Set(((bom && bom.parts) || []).map((p) => p.role))];
    /* 2D / 三视图文案（board 模式时抓） */
    const wallSvg = String(rnd.renderWallSVG(s.wall, s.theme, null, s.styleIdx));
    let threeSvg = '';
    try { threeSvg = String(exp.buildThreeViewSVG(s.wall, s.styleIdx || 0)); } catch (e) { threeSvg = ''; }
    const txt2d = wallSvg.indexOf('顶封板') >= 0;
    const txt3v = threeSvg.indexOf('顶封板') >= 0;
    const sum = (front ? front.L * front.W : 0) + (left ? left.L * left.W : 0) + (right ? right.L * right.W : 0);
    const solid = (Number(cb.w) || 0) * (side ? side.W : 0);
    /* 暗影线：只出前板，不出侧板 */
    s.setPartSpec(cb, 'topFill', 'shadow');
    const partsShadow = partsMod.buildParts(cb);
    const shadowRoles = [...new Set(partsShadow.map((p) => p.role))];
    return {
      ok: true,
      cbId: cb.id,
      cbW: cb.w,
      cbD: cb.d,
      top: cb.specs ? cb.specs.top : null,
      front: front ? { L: front.L, W: front.W, T: front.T, label: front.label } : null,
      left: left ? { L: left.L, W: left.W, T: left.T, label: left.label } : null,
      right: right ? { L: right.L, W: right.W, T: right.T, label: right.label } : null,
      sideW: side ? side.W : null,
      roles,
      groupOk: !!groupOf,
      bomRoles,
      sum,
      solid,
      txt2d,
      txt3v,
      shadowRoles,
    };
  });
  ok('G7.1 开料单仍含前板 topFill = 柜身宽 × 顶留空高（1800×120）',
    gOk(g7) && !!g7.front && g7.front.L === g7.cbW && g7.front.W === 120,
    gErr(g7) || show(g7 && g7.front));
  ok('G7.2 开料单新增左右侧板 topFillL / topFillR',
    gOk(g7) && !!g7.left && !!g7.right && g7.roles.indexOf('topFillL') >= 0 && g7.roles.indexOf('topFillR') >= 0,
    gErr(g7) || show({ roles: g7 && g7.roles }));
  ok('G7.3 左右侧板尺寸 = 柜身深（侧板同深）× 顶留空高',
    gOk(g7) && g7.left.L === g7.sideW && g7.right.L === g7.sideW
      && g7.left.W === 120 && g7.right.W === 120 && g7.left.L > g7.left.W,
    gErr(g7) || show({ left: g7 && g7.left, right: g7 && g7.right, sideW: g7 && g7.sideW }));
  ok('G7.4 三块面积和 < 全宽整块面积（三面围合省料）',
    gOk(g7) && g7.sum > 0 && g7.sum < g7.solid,
    gErr(g7) || show({ sum: g7 && g7.sum, solid: g7 && g7.solid }));
  ok('G7.5 三块板厚一致（= 板厚 18）',
    gOk(g7) && g7.front.T === 18 && g7.left.T === 18 && g7.right.T === 18,
    gErr(g7) || show({ frontT: g7 && g7.front && g7.front.T, leftT: g7 && g7.left && g7.left.T }));
  ok('G7.6 收口封板分组包含 topFill / topFillL / topFillR',
    gOk(g7) && g7.groupOk === true, gErr(g7) || 'PART_GROUPS 未把三块归入同一收口封板组');
  ok('G7.7 buildBOM（整墙开料单）含三块顶封板',
    gOk(g7) && g7.bomRoles.indexOf('topFill') >= 0 && g7.bomRoles.indexOf('topFillL') >= 0
      && g7.bomRoles.indexOf('topFillR') >= 0,
    gErr(g7) || show({ bomRoles: g7 && g7.bomRoles }));
  ok('G7.8 暗影线（shadow）只出前板、不出左右侧板',
    gOk(g7) && g7.shadowRoles.indexOf('topFill') >= 0
      && g7.shadowRoles.indexOf('topFillL') < 0 && g7.shadowRoles.indexOf('topFillR') < 0,
    gErr(g7) || show({ shadowRoles: g7 && g7.shadowRoles }));
  ok('G7.9 2D 立面文案仍含「顶封板」',
    gOk(g7) && g7.txt2d === true, gErr(g7) || 'renderWallSVG 中未出现顶封板文案');
  ok('G7.10 三视图文案仍含「顶封板」',
    gOk(g7) && g7.txt3v === true, gErr(g7) || 'buildThreeViewSVG 中未出现顶封板文案');

  /* ================= 全程零 pageerror ================= */
  ok('G8.1 全程零 pageerror', errs.length === 0, errs.slice(0, 3).join(' / '));

  return log;
}
