/* =============================================================
 * M10 回归：3D 直接拖分格（层板线 / 中竖板线）
 *
 * 背景：v3.7 下线 2D 立面后，分格只能靠属性面板填数字；
 * M10 把「直接拖」补回 3D —— 选中柜体时每条分格线前沿有一根抓手：
 *   水平线（层板）上下拖、竖直线（中竖板）左右拖，松手才写数据（一次 commit，可 undo）。
 *
 * 判定要点：
 *   1) 抓手数量 = cabinetDividerSegments 的 h + v 条数（不选柜体时为 0）
 *   2) 拖动方向正确：向上拖 → 分格线坐标变小（cell 坐标向下为正）
 *   3) 拖动后单元格仍然自洽（总高不变、每格 ≥ MIN_CELL）
 *   4) 一次拖动只进一次 undo，undo 能完整回退
 *   5) 旋转柜（90°）同样能拖（坐标走 cabPlanToWall，世界朝向无关）
 *
 * 运行：node qa/_runner.mjs qa/regression31-m10.mjs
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

  /* ---------- 种子：一面 3000 墙 + 一个 1800×2400 衣柜，横分两格 ---------- */
  const seed = await run(async () => {
    const s = window.__design;
    const r = s.room;
    r.walls.splice(1);
    Object.assign(r.walls[0], { id: 'w1', name: '墙 A', length: 3000, height: 2700, angle: 0, x: 0, y: 0, thickness: 120 });
    r.activeWallIdx = 0; r.w = 3000; r.h = 2700;
    r.cabinets.splice(0);
    const cb = s.createCabinetFromPreset(0);
    cb.x = 300; cb.y = 200;
    cb.specs.bottom = 0;
    cb.specs.top = 0;
    /* 预置自带 9 格 → 收敛成一个整格，后面才能精确断言「1 条分格线」 */
    cb.cells = [{ x: 0, y: 0, w: cb.w, h: cb.h, type: 'open', mat: 'cream' }];
    s.setSelection({ type: 'cabinet', id: cb.id });
    s.split = { visible: true, axis: 'h', count: 2 };
    s.applySplit(2);                       /* 横分两格 → 一条水平分格线 */
    s.viewMode = '3d';
    return { ok: true, id: cb.id, h: cb.h, cells: (cb.cells || []).length };
  });
  ok('G0.1 种子：整格衣柜横分两格（1 条水平分格线）', !!(seed.ok && seed.cells === 2), JSON.stringify(seed));
  await page.waitForFunction(() => !!window.__three, null, { timeout: 25000 });
  await page.waitForTimeout(1200);

  /* 选中柜体（切到选择状态等面板稳定，再抓坐标） */
  await page.evaluate((id) => window.__design.setSelection({ type: 'cabinet', id }), seed.id);
  await page.waitForTimeout(700);

  const handles = await run(() => {
    const t = window.__three;
    const s = window.__design;
    const cb = s.cabinetById(s.selection.id);
    const el = document.querySelector('canvas');
    const r = el.getBoundingClientRect();
    const list = t.divHandles();
    const screen = list.map((h, i) => ({ i, ...t.divHandleScreen(i) }))
      .filter((p) => p.x > r.left + 8 && p.x < r.right - 8 && p.y > r.top + 8 && p.y < r.bottom - 8);
    return { ok: true, list, screen, w: cb.w, oh: cb.h - cb.specs.top - (cb.specs.bottom || 0) };
  });
  ok('G1.1 选中柜体后出现分格抓手', !!(handles.ok && handles.list.length === 1), JSON.stringify(handles.list));
  ok('G1.2 抓手方向为水平（层板线）', handles.list[0] && handles.list[0].dir === 'h', JSON.stringify(handles.list[0]));
  ok('G1.3 抓手跨满柜宽（a=0, b=1800）',
    handles.list[0] && Math.round(handles.list[0].a) === 0 && Math.round(handles.list[0].b) === 1800,
    JSON.stringify(handles.list[0]));
  ok('G1.4 抓手投影落在画布内（可点）', handles.screen.length >= 1, JSON.stringify(handles.screen[0]));

  /* ---------- G2 水平线：向上拖 → 坐标变小 ---------- */
  const before = await run(() => {
    const s = window.__design;
    const cb = s.cabinetById(s.selection.id);
    return {
      ok: true, pos: window.__three.divHandles()[0].pos,
      oh: cb.h - (cb.specs.top || 0) - (cb.specs.bottom || 0),
      cells: JSON.stringify(cb.cells.map((c) => [c.y, c.h])),
    };
  });
  const hpt = handles.screen.find((p) => p.dir === 'h');
  await page.mouse.move(hpt.x, hpt.y);
  await page.mouse.down();
  const armed = await run(() => window.__three.divDragInfo());
  ok('G2.1 按下即命中抓手（进入分格拖动）', !!(armed && armed.dir === 'h'), JSON.stringify(armed));
  await page.mouse.move(hpt.x, hpt.y - 60, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(600);

  const after = await run(() => {
    const s = window.__design;
    const cb = s.cabinetById(s.selection.id);
    const hs = window.__three.divHandles();
    return {
      ok: true, list: hs, sel: s.selection,
      cells: JSON.stringify(cb.cells.map((c) => [c.y, c.h])),
      sum: cb.cells.reduce((a, c) => a + c.h, 0),
    };
  });
  ok('G2.2 向上拖 → 分格线坐标变小',
    after.list[0] && after.list[0].pos < before.pos - 50, `${before.pos} → ${after.list[0] && after.list[0].pos}`);
  ok('G2.3 单元格随之改变', before.cells !== after.cells);
  ok('G2.4 拖后总高不变（格子仍然自洽）', Math.abs(after.sum - before.oh) <= 1, `sum=${after.sum} oh=${before.oh}`);
  ok('G2.5 选中态变成分格线（属性面板可继续改数字）',
    after.sel && after.sel.type === 'divider' && after.sel.dir === 'h', JSON.stringify(after.sel));

  /* ---------- G3 undo 一次回退 ---------- */
  const undo = await run(() => {
    const s = window.__design;
    s.undo();
    const cb = s.cabinetById(s.room.cabinets[0].id);
    return { ok: true, cells: JSON.stringify((cb.cells || []).map((c) => [c.y, c.h])), pos: (window.__three.divHandles()[0] || {}).pos };
  });
  ok('G3.1 一次拖动只进一次 undo，undo 完整回退', undo.cells === before.cells, `${undo.cells} vs ${before.cells}`);
  await page.waitForTimeout(500);

  /* ---------- G4 竖线：左右拖（先把柜体收敛回整格，只留一条竖线） ---------- */
  const vSeed = await run(async () => {
    const s = window.__design;
    const cb = s.cabinetById(s.room.cabinets[0].id);
    cb.specs.bottom = 0;
    cb.cells = [{ x: 0, y: 0, w: cb.w, h: cb.h, type: 'open', mat: 'cream' }];
    s.setSelection({ type: 'cabinet', id: cb.id });
    s.split = { visible: true, axis: 'v', count: 2 };
    s.applySplit(2);                       /* 竖分两格 → 只有竖线 */
    return { ok: true, n: (window.__three.divHandles() || []).length };
  });
  await page.waitForTimeout(700);
  const vinfo = await run(() => {
    const t = window.__three;
    const el = document.querySelector('canvas');
    const r = el.getBoundingClientRect();
    const list = t.divHandles();
    let pick = null;
    list.forEach((h, i) => {
      const p = t.divHandleScreen(i);
      if (h.dir === 'v' && p && p.x > r.left + 8 && p.x < r.right - 8 && p.y > r.top + 8 && p.y < r.bottom - 8) {
        if (!pick) pick = { ...p, pos: h.pos };
      }
    });
    return { ok: true, pick, n: list.length, dirs: list.map((h) => h.dir) };
  });
  ok('G4.1 竖分后出现竖直抓手', !!(vinfo.ok && vinfo.pick), JSON.stringify(vinfo));

  if (vinfo.pick) {
    const vBefore = await run(() => ({ ok: true, cells: JSON.stringify(window.__design.cabinetById(window.__design.room.cabinets[0].id).cells.map((c) => [c.x, c.w])) }));
    await page.mouse.move(vinfo.pick.x, vinfo.pick.y);
    await page.mouse.down();
    await page.mouse.move(vinfo.pick.x + 70, vinfo.pick.y, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(600);
    const vAfter = await run(() => {
      const s = window.__design;
      const cb = s.cabinetById(s.room.cabinets[0].id);
      const hs = window.__three.divHandles();
      return {
        ok: true, cells: JSON.stringify(cb.cells.map((c) => [c.x, c.w])),
        vpos: (hs.filter((h) => h.dir === 'v')[0] || {}).pos,
      };
    });
    ok('G4.2 向右拖 → 竖线坐标变大', vAfter.vpos > vinfo.pick.pos + 30, `${vinfo.pick.pos} → ${vAfter.vpos}`);
    ok('G4.3 竖线拖动后单元格改变', vAfter.cells !== vBefore.cells);
  }

  /* ---------- G5 旋转柜：坐标仍成立 ---------- */
  const rot = await run(async () => {
    const s = window.__design;
    const cb = s.cabinetById(s.room.cabinets[0].id);
    s.setCabinetRotation(cb.id, 90);
    return { ok: true };
  });
  await page.waitForTimeout(800);
  const rotH = await run(() => {
    const t = window.__three;
    const el = document.querySelector('canvas');
    const r = el.getBoundingClientRect();
    const list = t.divHandles();
    /* 当前只有一条竖线（G4 竖分），旋转后仍然要能投影到画布内 */
    const p = list.length ? t.divHandleScreen(0) : null;
    return {
      ok: true, n: list.length, p, dirs: list.map((x) => x.dir),
      inCanvas: p ? (p.x > r.left && p.x < r.right && p.y > r.top && p.y < r.bottom) : false,
    };
  });
  ok('G5.1 柜体旋转 90° 后抓手仍然生成并落在画布内',
    !!(rotH.ok && rotH.n > 0 && rotH.inCanvas), JSON.stringify(rotH));

  /* ---------- G6 不选柜体时不留抓手 ---------- */
  await page.evaluate(() => window.__design.setSelection({ type: 'wall' }));
  await page.waitForTimeout(500);
  const cleared = await run(() => ({ ok: true, n: (window.__three.divHandles() || []).length }));
  ok('G6.1 选中墙面时抓手清空', cleared.ok && cleared.n === 0, `n=${cleared.n}`);

  ok('G7.1 全程零 pageerror', errs.length === 0, errs.slice(0, 3).join(' / '));
  return log;
}
