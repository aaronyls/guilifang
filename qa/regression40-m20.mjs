/* =============================================================
 * M20 回归：界面三处修复（分层弹窗按钮错位 / 开放格宽高可改 / 拖层板实时读数）
 *
 * 1) 分层设置弹窗：2/3/4/5 份快捷按钮单行不换行（高 28px，按钮文字一行）
 * 2) 开放格宽高可手改：
 *    - 整格开放格改宽/高 → 柜体 w/h 联动（左上角锚定，向右/下长）
 *    - 多格柜里内部格改宽 → 只挪分隔线，柜体宽度不变
 *    - 贴外轮廓的格改宽 → 柜体宽度联动
 *    - 门板格仍禁用；越界/重叠被拒后输入框回显真实值
 * 3) 3D 拖层板：拖动过程中右栏「位置」实时跟随（数据仍未 commit），松手才落库
 *
 * 运行：node qa/_runner.mjs qa/regression40-m20.mjs
 * ============================================================= */
async (page) => {
  const BASE = process.env.QA_BASE || 'http://127.0.0.1:5183';
  const log = [];
  const ok = (m, c, d) => log.push(`${c ? 'PASS' : 'FAIL'} | ${m}${d ? ' | ' + d : ''}`);
  const run = (fn, a) => page.evaluate(fn, a).catch((e) => ({ ok: false, err: String(e).slice(0, 260) }));
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror:' + String((e && e.message) || e).slice(0, 200)));

  await page.goto(BASE + '/?fresh=1', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__design, null, { timeout: 20000 });

  /* ---------- G1 分层弹窗快捷按钮不换行 ---------- */
  await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas();
    const cb = s.createCabinetFromPreset(0);
    s.setSelection({ type: 'cabinet', id: cb.id });
    s.openSplit('h');
  });
  await page.waitForSelector('.quick button', { timeout: 8000 });
  await page.waitForTimeout(300);
  const g1 = await run(() => {
    const btns = [...document.querySelectorAll('.quick button')];
    return {
      ok: true,
      n: btns.length,
      items: btns.map((b) => {
        const r = b.getBoundingClientRect();
        const cs = getComputedStyle(b);
        return {
          text: b.textContent.trim(), h: Math.round(r.height), w: Math.round(r.width), top: Math.round(r.top),
          ws: cs.whiteSpace, sh: b.scrollHeight, ch: b.clientHeight,
        };
      }),
    };
  });
  ok('G1.1 分层弹窗有 4 个快捷按钮', !!(g1.ok && g1.n === 4), JSON.stringify(g1).slice(0, 200));
  ok('G1.2 快捷按钮高度 28px 且单行（不换行、不溢出）',
    g1.items && g1.items.every((b) => b.h === 28 && b.ws === 'nowrap' && b.sh <= b.ch + 1),
    JSON.stringify(g1.items || []));
  ok('G1.3 四个按钮同一水平行', g1.items && new Set(g1.items.map((b) => b.top)).size === 1,
    JSON.stringify((g1.items || []).map((b) => b.top)));
  await page.evaluate(() => window.__design.closeSplit());
  await page.waitForTimeout(250);

  /* ---------- G2 开放格宽高可手改、联动柜体 ---------- */
  const seed = await run(() => {
    const s = window.__design;
    s.resetCanvas();
    const cb = s.createCabinetFromPreset(0);
    cb.x = 200; cb.y = 100; cb.w = 800; cb.h = 1600;
    cb.specs.top = 0; cb.specs.bottom = 0;
    cb.cells = [{ x: 0, y: 0, w: 800, h: 1600, type: 'open', mat: 'cream', handle: 'none' }];
    s.setSelection({ type: 'board', id: cb.id, boardIndex: 0 });
    return { ok: true, id: cb.id, w: cb.w, h: cb.h };
  });
  ok('G2.0 种子：整格开放格柜 800×1600', !!(seed.ok && seed.w === 800 && seed.h === 1600), JSON.stringify(seed));
  await page.waitForTimeout(500);

  const g2panel = await run(() => {
    const row = document.querySelector('.right [data-role="cell-size"]');
    const ins = row ? [...row.querySelectorAll('input')] : [];
    return { ok: true, n: ins.length, disabled: ins.map((i) => i.disabled) };
  });
  ok('G2.1 开放格「宽/高」两个输入框可编辑', !!(g2panel.ok && g2panel.n === 2 && g2panel.disabled.every((d) => d === false)),
    JSON.stringify(g2panel));

  const cellInputs = page.locator('.right [data-role="cell-size"] input');
  await cellInputs.nth(0).click();
  await cellInputs.nth(0).fill('1000');
  await cellInputs.nth(0).press('Enter');
  await page.waitForTimeout(500);
  const g2w = await run(() => {
    const s = window.__design; const cb = s.curCabinet; const c = cb.cells[0];
    return { ok: true, cw: cb.w, ch: cb.h, w: c.w, h: c.h, text: document.querySelectorAll('.right [data-role="cell-size"] input')[0].value };
  });
  ok('G2.2 改宽 1000 → 格宽与柜体宽同步变大（高不变）',
    !!(g2w.ok && g2w.cw === 1000 && g2w.w === 1000 && g2w.ch === 1600 && g2w.h === 1600), JSON.stringify(g2w));
  ok('G2.3 输入框回显 1000', g2w.text === '1000', g2w.text);

  await page.evaluate(({ id }) => {
    const s = window.__design;
    s.undo();
    /* undo 恢复快照后选区可能被重置，重新选中该开放格再继续断言 */
    s.setSelection({ type: 'board', id, boardIndex: 0 });
  }, { id: seed.id });
  await page.waitForTimeout(400);
  const g2undo = await run(({ id }) => {
    const cb = window.__design.cabinetById(id);
    return { ok: true, cw: cb.w, w: cb.cells[0].w };
  }, { id: seed.id });
  ok('G2.4 撤销一次柜体宽恢复 800', !!(g2undo.ok && g2undo.cw === 800 && g2undo.w === 800), JSON.stringify(g2undo));

  await cellInputs.nth(1).click();
  await cellInputs.nth(1).fill('2000');
  await cellInputs.nth(1).press('Enter');
  await page.waitForTimeout(500);
  const g2h = await run(() => {
    const cb = window.__design.curCabinet; const c = cb.cells[0];
    return { ok: true, cw: cb.w, ch: cb.h, w: c.w, h: c.h };
  });
  ok('G2.5 改高 2000 → 格高与柜体高同步变大（宽不变）',
    !!(g2h.ok && g2h.ch === 2000 && g2h.h === 2000 && g2h.cw === 800 && g2h.w === 800), JSON.stringify(g2h));

  /* 内部格：左右两列，左格改宽 → 只挪分隔线，柜体不变 */
  const g2split = await run(() => {
    const s = window.__design; const cb = s.curCabinet;
    cb.h = 1600; cb.cells = [{ x: 0, y: 0, w: 800, h: 1600, type: 'open', mat: 'cream', handle: 'none' }];
    s.setSelection({ type: 'board', id: cb.id, boardIndex: 0 });
    s.split = { visible: true, axis: 'v', count: 2 };
    s.applySplit(2);
    s.setSelection({ type: 'board', id: cb.id, boardIndex: 0 });
    return { ok: true, id: cb.id, cells: JSON.parse(JSON.stringify(cb.cells)), cw: cb.w };
  });
  await page.waitForTimeout(400);
  ok('G2.6 竖分两列：两格各 400 宽', g2split.ok && g2split.cells.length === 2 && g2split.cells.every((c) => c.w === 400), JSON.stringify(g2split.cells));
  await cellInputs.nth(0).click();
  await cellInputs.nth(0).fill('500');
  await cellInputs.nth(0).press('Enter');
  await page.waitForTimeout(500);
  const g2inner = await run(() => {
    const cb = window.__design.curCabinet;
    return { ok: true, cw: cb.w, cells: cb.cells.map((c) => [c.x, c.w]) };
  });
  ok('G2.7 内部格改宽 400→500：只挪分隔线，柜体宽仍 800',
    !!(g2inner.ok && g2inner.cw === 800 && g2inner.cells[0][1] === 500 && g2inner.cells[1][1] === 300 && g2inner.cells[1][0] === 500),
    JSON.stringify(g2inner));

  /* 右列贴外轮廓：改宽 → 柜体宽联动 */
  await page.evaluate(() => window.__design.setSelection({ type: 'board', id: window.__design.curCabinet.id, boardIndex: 1 }));
  await page.waitForTimeout(350);
  await cellInputs.nth(0).click();
  await cellInputs.nth(0).fill('500');
  await cellInputs.nth(0).press('Enter');
  await page.waitForTimeout(500);
  const g2outer = await run(() => {
    const cb = window.__design.curCabinet;
    return { ok: true, cw: cb.w, cells: cb.cells.map((c) => [c.x, c.w]) };
  });
  ok('G2.8 右列贴外轮廓改宽 300→500：柜体宽 800→1000',
    !!(g2outer.ok && g2outer.cw === 1000 && g2outer.cells[1][1] === 500 && g2outer.cells[0][1] === 500),
    JSON.stringify(g2outer));

  /* 门板格输入框仍禁用 */
  const g2door = await run(() => {
    const s = window.__design; const cb = s.curCabinet;
    s.setCellType(0, 'door');
    s.setSelection({ type: 'board', id: cb.id, boardIndex: 0 });
    return { ok: true };
  });
  await page.waitForTimeout(400);
  const g2doorDis = await run(() => ({
    ok: true, disabled: [...document.querySelectorAll('.right [data-role="cell-size"] input')].map((i) => i.disabled),
  }));
  ok('G2.9 门板格的宽/高仍为只读', !!(g2door.ok && g2doorDis.disabled.every((d) => d === true)), JSON.stringify(g2doorDis));

  /* 越界（贴墙右边）被拒 → 柜体不变、输入框回显真实值 */
  await run(() => {
    const s = window.__design; const cb = s.curCabinet;
    cb.cells[0].type = 'open';
    const wall = s.wall;
    cb.x = wall.w - cb.w;          /* 贴墙右边，再往右长不动 */
    cb.y = 100;
    s.setSelection({ type: 'board', id: cb.id, boardIndex: 1 });
    return { ok: true, cw: cb.w, wallW: wall.w };
  });
  await page.waitForTimeout(400);
  await cellInputs.nth(0).click();
  await cellInputs.nth(0).fill('900');
  await cellInputs.nth(0).press('Enter');
  await page.waitForTimeout(500);
  const g2rej = await run(() => {
    const cb = window.__design.curCabinet;
    return { ok: true, cw: cb.w, w: cb.cells[1].w, text: document.querySelectorAll('.right [data-role="cell-size"] input')[0].value };
  });
  ok('G2.10 越界被拒：柜体宽不变且输入框回显真实值（500 → 回显 500）',
    !!(g2rej.ok && g2rej.cw === 1000 && g2rej.w === 500 && g2rej.text === '500'), JSON.stringify(g2rej));

  /* ---------- G3 3D 拖层板：位置实时跟随，松手才落库 ---------- */
  const seed3 = await run(() => {
    const s = window.__design;
    const r = s.room;
    r.walls.splice(1);
    Object.assign(r.walls[0], { id: 'w1', name: '墙 A', length: 3000, height: 2700, angle: 0, x: 0, y: 0, thickness: 120 });
    r.activeWallIdx = 0; r.w = 3000; r.h = 2700;
    r.cabinets.splice(0);
    const cb = s.createCabinetFromPreset(0);
    cb.x = 300; cb.y = 200;
    cb.w = 1800; cb.h = 2400;
    cb.specs.top = 0; cb.specs.bottom = 0;
    cb.cells = [{ x: 0, y: 0, w: 1800, h: 2400, type: 'open', mat: 'cream', handle: 'none' }];
    s.setSelection({ type: 'cabinet', id: cb.id });
    s.split = { visible: true, axis: 'h', count: 2 };
    s.applySplit(2);
    s.viewMode = '3d';
    return { ok: true, id: cb.id };
  });
  ok('G3.0 种子：3D 衣柜横分两格', !!seed3.ok, JSON.stringify(seed3));
  await page.waitForFunction(() => !!window.__three, null, { timeout: 25000 });
  await page.waitForTimeout(1200);
  await page.evaluate((id) => window.__design.setSelection({ type: 'cabinet', id }), seed3.id);
  await page.waitForTimeout(700);

  const gun = await run(() => {
    const t = window.__three;
    const el = document.querySelector('canvas');
    const r = el.getBoundingClientRect();
    const list = t.divHandles();
    const pts = list.map((h, i) => ({ ...t.divHandleScreen(i), dir: h.dir }))
      .filter((p) => p.dir === 'h' && p.x > r.left + 8 && p.x < r.right - 8 && p.y > r.top + 8 && p.y < r.bottom - 8);
    return { ok: true, list, pt: pts[0], cells: JSON.parse(JSON.stringify(window.__design.curCabinet.cells)) };
  });
  ok('G3.1 出现 1 条水平分格线抓手且可点', !!(gun.ok && gun.list.length === 1 && gun.pt), JSON.stringify(gun).slice(0, 240));

  const beforeCells = JSON.stringify(gun.cells.map((c) => [c.y, c.h]));
  await page.evaluate((c) => { window.__cellsBefore = c; }, beforeCells);
  await page.mouse.move(gun.pt.x, gun.pt.y);
  await page.mouse.down();
  await page.mouse.move(gun.pt.x, gun.pt.y - 70, { steps: 8 });
  await page.waitForTimeout(250);

  const middrag = await run(() => {
    const s = window.__design;
    const cb = s.curCabinet;
    const info = window.__three.divDragInfo();
    const ins = [...document.querySelectorAll('.right .el-input-number input')];
    return {
      ok: true,
      drag: info ? { cur: info.cur, orig: info.orig } : null,
      sel: s.selection,
      cellsSame: JSON.stringify((cb.cells || []).map((c) => [c.y, c.h])) === window.__cellsBefore,
      domVals: ins.map((i) => i.value),
    };
  });
  ok('G3.2 拖动中：选区位置实时变化（selection.pos = 拖动当前值）',
    !!(middrag.ok && middrag.drag && middrag.sel && middrag.sel.type === 'divider'
      && Math.abs(middrag.sel.pos - middrag.drag.cur) <= 0.5 && middrag.sel.pos !== middrag.drag.orig
      && middrag.sel.pos < middrag.drag.orig - 50),
    JSON.stringify(middrag).slice(0, 260));
  ok('G3.3 拖动中：右栏「位置」输入框同步显示新值',
    !!(middrag.ok && middrag.domVals.length >= 1 && Number(middrag.domVals[0]) === Math.round(middrag.sel.pos)),
    JSON.stringify(middrag.domVals));
  ok('G3.4 拖动中：柜体数据尚未改动（松手才落库）', !!(middrag.ok && middrag.cellsSame === true), JSON.stringify(middrag.cellsSame));

  await page.mouse.up();
  await page.waitForTimeout(700);
  const after = await run(() => {
    const s = window.__design;
    const cb = s.cabinetById(s.selection && s.selection.id);
    return {
      ok: true, sel: s.selection,
      cells: JSON.stringify((cb.cells || []).map((c) => [c.y, c.h])),
      dom: [...document.querySelectorAll('.right .el-input-number input')].map((i) => i.value),
    };
  });
  ok('G3.5 松手后落库：单元格变化且位置与显示一致',
    after.ok && after.cells !== beforeCells && after.sel && Math.abs(Number(after.dom[0]) - after.sel.pos) <= 0.5,
    JSON.stringify(after).slice(0, 260));

  ok('G0.1 全程零 pageerror', errs.length === 0, errs.join(' | ').slice(0, 300));
  return log;
}
