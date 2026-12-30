/* =============================================================
 * M13 回归（R2 搭建效率）：柜内布局一键生成 / 场景模板 / 镜像柜体
 *
 * 判定要点：
 *   1) 场景：整墙排满、不越界、不重叠、每跨单元格铺满柜身；一次 applyScene = 一步 undo
 *   2) 布局：按柜身净尺寸重排，宽衣柜三列 / 窄衣柜单列，放不下不改数据
 *   3) 镜像：单元格 x 翻转 + 单开门铰链互换 + 跨格门板 / 竖拉条 / 圆角与轮廓 / 陈设；
 *      镜像两次回到原样
 *   4) 界面入口：底部「场景」Tab、右侧「柜内布局」按钮、快捷条「⇋ 镜像」
 *
 * 运行：node qa/_runner.mjs qa/regression33-m13.mjs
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

  /* 墙面重置工具（单墙） */
  const resetWall = (W, H) => run(async ({ W, H }) => {
    const s = window.__design;
    const r = s.room;
    r.walls.splice(1);
    Object.assign(r.walls[0], { id: 'w1', name: '墙 A', length: W, height: H, angle: 0, x: 0, y: 0, thickness: 120 });
    r.activeWallIdx = 0; r.w = W; r.h = H;
    r.cabinets.splice(0); r.blocks.splice(0);
    s.setSelection({ type: 'wall' });
    return { ok: true };
  }, { W, H });

  /* 页面内通用的几何校验：柜体是否互相重叠 / 每柜 cells 是否铺满柜身 */
  const checkRoomy = () => run(() => {
    const s = window.__design;
    const cabs = s.room.cabinets;
    const ov = [];
    for (let i = 0; i < cabs.length; i++) {
      for (let j = i + 1; j < cabs.length; j++) {
        const a = cabs[i], b = cabs[j];
        if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) ov.push([a.name, b.name]);
      }
    }
    const cellBad = [];
    cabs.forEach((cb) => {
      const top = cb.specs.top || 0, bottom = cb.specs.bottom || 0;
      const oh = cb.h - top - bottom;
      let area = 0;
      for (const c of cb.cells) {
        if (c.w < 100 - 0.01 || c.h < 100 - 0.01 || c.x < -0.01 || c.y < -0.01 || c.x + c.w > cb.w + 0.01 || c.y + c.h > oh + 0.01) {
          cellBad.push(`${cb.name}:${c.x},${c.y},${c.w},${c.h}`);
        }
        area += c.w * c.h;
      }
      if (Math.abs(area - cb.w * oh) > 1) cellBad.push(`${cb.name}: 面积 ${area} ≠ ${cb.w * oh}`);
    });
    return {
      ok: true, n: cabs.length, overlaps: ov, cellBad,
      x0: Math.min(...cabs.map((c) => c.x)), x1: Math.max(...cabs.map((c) => c.x + c.w)),
    };
  });

  /* ================= G1 整面衣柜墙 ================= */
  await resetWall(3600, 2700);
  const g1 = await run(() => {
    const s = window.__design;
    const made = s.applyScene('wardrobe-wall');
    return {
      ok: true, n: made.length, ids: made.map((c) => c.id),
      sel: s.selection && s.selection.type,
      names: made.map((c) => c.name),
      layouts: made.map((c) => c.cells.map((x) => x.type).join('/')),
      y: made.map((c) => c.y), h: made.map((c) => c.h), d: made.map((c) => c.d),
      total: s.room.cabinets.length,
    };
  });
  ok('G1.1 整面衣柜墙 3600：生成 6 跨柜体', g1.ok && g1.n === 6 && g1.total === 6, JSON.stringify(g1).slice(0, 200));
  ok('G1.2 触发后进入多选状态（可整体移动/删除）', g1.ok && g1.sel === 'multi', String(g1.sel));
  ok('G1.3 通高直达天花（y=0 h=2700 d=600）', g1.ok && g1.y.every((v) => v === 0) && g1.h.every((v) => v === 2700) && g1.d.every((v) => v === 600));
  ok('G1.4 首跨「衣柜」4 格 = 门/门/抽屉/抽屉', g1.ok && g1.layouts[0] === 'door/door/drawer/drawer', g1.layouts && g1.layouts[0]);
  ok('G1.5 第二跨「挂衣区」4 格 = 门/门/开放/开放（与衣柜同一套行带）', g1.ok && g1.layouts[1] === 'door/door/open/open', g1.layouts && g1.layouts[1]);
  const g1geo = await checkRoomy();
  ok('G1.6 6 跨排满 [0,3600] 且互不重叠', g1geo.ok && g1geo.x0 === 0 && g1geo.x1 === 3600 && g1geo.overlaps.length === 0, JSON.stringify(g1geo.overlaps));
  ok('G1.7 每跨单元格铺满柜身（面积守恒 / ≥100mm / 不越界）', g1geo.ok && g1geo.cellBad.length === 0, JSON.stringify(g1geo.cellBad).slice(0, 200));

  const g1undo = await run(() => { const s = window.__design; s.undo(); return { ok: true, n: s.room.cabinets.length }; });
  ok('G1.8 一次 applyScene 只进一次 undo，undo 整墙回退', g1undo.ok && g1undo.n === 0, `n=${g1undo.n}`);

  /* ================= G2 场景失败分支：墙面被占 / 墙太小 ================= */
  const g2a = await run(() => {
    const s = window.__design;
    s.createCabinetFromPreset(0);
    const before = s.room.cabinets.length;
    const made = s.applyScene('wardrobe-wall');
    return { ok: true, before, made: made.length, after: s.room.cabinets.length };
  });
  ok('G2.1 墙面已有柜体 → 场景拒绝落位，不改数据', g2a.ok && g2a.before === 1 && g2a.made === 0 && g2a.after === 1, JSON.stringify(g2a));

  await resetWall(500, 1000);
  const g2b = await run(() => {
    const s = window.__design;
    const made = s.applyScene('wardrobe-wall');
    return { ok: true, made: made.length, n: s.room.cabinets.length };
  });
  ok('G2.2 小墙 500×1000 → 放不下，不新增柜体', g2b.ok && g2b.made === 0 && g2b.n === 0, JSON.stringify(g2b));

  /* ================= G3 整面橱柜 / 满墙电视柜 ================= */
  await resetWall(3600, 2700);
  const g3 = await run(() => {
    const s = window.__design;
    const made = s.applyScene('kitchen-wall');
    const base = made.filter((c) => c.name === '地柜');
    const top = made.filter((c) => c.name === '吊柜');
    return {
      ok: true, n: made.length,
      baseN: base.length, topN: top.length,
      baseY: base.map((c) => c.y).join(','), baseH: base[0] && base[0].h, baseHinge: base.map((c) => c.cells.some((x) => x.hinge === 'right')),
      topY: top.map((c) => c.y).join(','), topH: top[0] && top[0].h,
      baseTypes: base[0] && base[0].cells.map((c) => c.type).join('/'),
      sel: s.selection && s.selection.type,
    };
  });
  ok('G3.1 整面橱柜：6 地柜 + 6 吊柜', g3.ok && g3.n === 12 && g3.baseN === 6 && g3.topN === 6, JSON.stringify({ n: g3.n, b: g3.baseN, t: g3.topN }));
  /* M19：吊柜改为「台面完成面上方 700 净空」，顶 y = H − 2240 = 460 */
  ok('G3.2 地柜贴地（y=1880 h=820），吊柜挂台面上方（y=460 h=700）',
    g3.ok && g3.baseY === '1880,1880,1880,1880,1880,1880' && g3.baseH === 820 && g3.topY === '460,460,460,460,460,460' && g3.topH === 700,
    `${g3.baseY} / ${g3.topY}`);
  ok('G3.3 地柜布局 = 抽屉/抽屉/门', g3.ok && g3.baseTypes === 'drawer/drawer/door', String(g3.baseTypes));
  const g3geo = await checkRoomy();
  ok('G3.4 地柜与吊柜不重叠、各自铺满柜身', g3geo.ok && g3geo.overlaps.length === 0 && g3geo.cellBad.length === 0,
    JSON.stringify([g3geo.overlaps, g3geo.cellBad]).slice(0, 200));

  await resetWall(3600, 2700);
  const g3tv = await run(() => {
    const s = window.__design;
    const made = s.applyScene('tv-wall');
    const base = made.filter((c) => c.name === '地柜');
    const top = made.filter((c) => c.name === '吊柜');
    return {
      ok: true, n: made.length,
      baseY: base[0] && base[0].y, baseH: base[0] && base[0].h,
      topY: top[0] && top[0].y, topH: top[0] && top[0].h,
      gap: base[0].y - (top[0].y + top[0].h),
    };
  });
  ok('G3.5 满墙电视柜：12 组，中间留出 1830 电视位',
    g3tv.ok && g3tv.n === 12 && g3tv.baseY === 2280 && g3tv.baseH === 420 && g3tv.topH === 450 && g3tv.gap === 1830,
    JSON.stringify(g3tv));
  const g3tvgeo = await checkRoomy();
  ok('G3.6 电视柜不重叠、单元格铺满', g3tvgeo.ok && g3tvgeo.overlaps.length === 0 && g3tvgeo.cellBad.length === 0);

  /* ================= G4 柜内布局模板 ================= */
  await resetWall(4200, 2800);
  const g4 = await run(() => {
    const s = window.__design;
    const cb = s.createCabinetFromPreset(0);
    const oldN = cb.cells.length;
    s.setSelection({ type: 'cabinet', id: cb.id });
    const n = s.applyLayout(cb.id, 'wardrobe');
    const xs = [...new Set(cb.cells.map((c) => c.x))].sort((a, b) => a - b);
    return { ok: true, id: cb.id, oldN, n, cells: cb.cells.length, xs, ws: cb.cells.map((c) => c.w).join(','), types: cb.cells.map((c) => c.type).join('/'), hinge: cb.cells[0].hinge, sel: s.selection.type };
  });
  ok('G4.1 预置衣柜 1800×2400（柜身 1800×2300）套用「衣柜」→ 宽柜三列 12 格',
    g4.ok && g4.n === 12 && g4.cells === 12 && g4.xs.length === 3 && g4.ws.startsWith('600,600,600'), JSON.stringify({ n: g4.n, xs: g4.xs }));
  ok('G4.2 三列等宽 600（把手档位与离缝一致），首列铰链左开', g4.ok && g4.ws === '600,600,600,600,600,600,600,600,600,600,600,600' && g4.hinge === 'left', `${g4.ws} hinge=${g4.hinge}`);
  const g4undo = await run((id) => {
    const s = window.__design;
    s.undo();
    const cb = s.cabinetById(id);
    return { ok: true, n: cb.cells.length };
  }, g4.id);
  ok('G4.3 undo 一次恢复原预置分格', g4undo.ok && g4undo.n === g4.oldN, `${g4undo.n} vs ${g4.oldN}`);

  const g4b = await run((id) => {
    const s = window.__design;
    const cb = s.cabinetById(id);
    const n = s.applyLayout(cb.id, 'bookshelf');
    return { ok: true, n, cells: cb.cells.length, allOpen: cb.cells.every((c) => c.type === 'open') };
  }, g4.id);
  ok('G4.4 套用「书柜」→ 5 格全开放', g4b.ok && g4b.n === 5 && g4b.allOpen, JSON.stringify(g4b));

  /* 窄柜单列 + 放不下不改数据 */
  const g4c = await run(() => {
    const s = window.__design;
    const cb = s.room.cabinets[0];
    cb.w = 600;
    const n1 = s.applyLayout(cb.id, 'wardrobe');
    const narrow = { n: n1, cols: [...new Set(cb.cells.map((c) => c.x))].length, types: cb.cells.map((c) => c.type).join('/') };
    /* 改成 400×500 的矮柜（柜身 400×500）：地柜布局 3 行放不下 */
    cb.w = 400; cb.h = 500; cb.specs.bottom = 0; cb.specs.top = 0;
    const before = JSON.stringify(cb.cells.map((c) => [c.x, c.y, c.w, c.h, c.type]));
    const n2 = s.applyLayout(cb.id, 'kitchen');
    const after = JSON.stringify(cb.cells.map((c) => [c.x, c.y, c.w, c.h, c.type]));
    const n3 = s.applyLayout(cb.id, 'nope');
    return { ok: true, narrow, n2, unchanged: before === after, n3 };
  });
  ok('G4.5 窄柜（600）衣柜 → 单列 4 行', g4c.ok && g4c.narrow.n === 4 && g4c.narrow.cols === 1 && g4c.narrow.types === 'door/door/drawer/drawer', JSON.stringify(g4c.narrow));
  ok('G4.6 柜身 400×500 放不下「地柜」→ 返回 0 且不改分格', g4c.ok && g4c.n2 === 0 && g4c.unchanged, JSON.stringify({ n2: g4c.n2, same: g4c.unchanged }));
  ok('G4.7 未知布局 id → 返回 0', g4c.ok && g4c.n3 === 0, String(g4c.n3));

  /* ================= G5 镜像柜体 ================= */
  await resetWall(4200, 2800);
  const g5seed = await run(() => {
    const s = window.__design;
    const cb = s.createCabinetFromPreset(0);
    /* 1800 × 2400，柜身 bottom=100 → 1740×2300 实际用的是 1800 宽 × 2300 高 */
    cb.cells = [
      { x: 0, y: 0, w: 600, h: 800, type: 'door', mat: 'cream', hinge: 'left', leaves: 1 },
      { x: 600, y: 0, w: 1200, h: 800, type: 'drawer', mat: 'cream' },
      { x: 0, y: 800, w: 1800, h: 1500, type: 'open', mat: 'cream' },
    ];
    cb.cornerR = { tl: 0, tr: 0, br: 200, bl: 0 };
    cb.outline = [{ x: 0, y: 0 }, { x: 1800, y: 0 }, { x: 1800, y: 600, r: 200 }, { x: 0, y: 600 }];
    cb.panels = [{ pid: 'pn1', x: 0, y: 800, w: 700, h: 1500, leaves: 1, hinge: 'left', mat: 'cream' }];
    cb.specs.rails = [{ id: 'r1', dir: 'v', pos: 100, width: 60 }, { id: 'r2', dir: 'h', pos: 50, width: 60 }];
    cb.decos = [{ did: 'dc1', name: '书', x: 50, y: 0, w: 300, h: 200, d: 150, rotY: 30, dz: null, mount: 'top' }];
    cb.specs.labels = { 'div:v:600': '左格', 'part:top': '顶板' };
    s.setSelection({ type: 'cabinet', id: cb.id });
    const snap = () => JSON.stringify({
      cells: cb.cells.map((c) => [c.x, c.y, c.w, c.h, c.type, c.hinge || '']),
      cornerR: [cb.cornerR.tl, cb.cornerR.tr, cb.cornerR.br, cb.cornerR.bl],
      outline: (cb.outline || []).map((p) => [p.x, p.y, p.r || 0]).sort((a, b) => a[0] - b[0] || a[1] - b[1]),
      panels: cb.panels.map((p) => [p.x, p.hinge]),
      rails: cb.specs.rails.map((r) => [r.id, r.dir, r.pos, r.width]),
      decos: cb.decos.map((d) => [d.x, d.rotY]), labels: cb.specs.labels,
    });
    return { ok: true, id: cb.id, before: snap() };
  });
  const g5a = await run((id) => {
    const s = window.__design;
    const cb = s.cabinetById(id);
    const r = s.mirrorCabinet(cb.id);
    const out = {
      ok: true, r,
      c0: { ...cb.cells[0] }, c1: { ...cb.cells[1] },
      cornerR: { ...cb.cornerR },
      outline: cb.outline.map((p) => ({ ...p })),
      panel: { ...cb.panels[0] },
      rails: cb.specs.rails.map((x) => ({ ...x })),
      deco: { ...cb.decos[0] },
      labels: Object.keys(cb.specs.labels),
    };
    s.mirrorCabinet(cb.id);
    out.after2 = JSON.stringify({
      cells: cb.cells.map((c) => [c.x, c.y, c.w, c.h, c.type, c.hinge || '']),
      cornerR: [cb.cornerR.tl, cb.cornerR.tr, cb.cornerR.br, cb.cornerR.bl],
      outline: (cb.outline || []).map((p) => [p.x, p.y, p.r || 0]).sort((a, b) => a[0] - b[0] || a[1] - b[1]),
      panels: cb.panels.map((p) => [p.x, p.hinge]),
      rails: cb.specs.rails.map((r) => [r.id, r.dir, r.pos, r.width]),
      decos: cb.decos.map((d) => [d.x, d.rotY]), labels: cb.specs.labels,
    });
    return out;
  }, g5seed.id);
  ok('G5.1 镜像：门板格 x 0→1200，单开门铰链左→右',
    g5a.ok && g5a.c0.x === 1200 && g5a.c0.hinge === 'right', JSON.stringify(g5a.c0));
  ok('G5.2 镜像：抽屉格 x 600→0（整块搬左）', g5a.ok && g5a.c1.x === 0, JSON.stringify(g5a.c1));
  ok('G5.3 镜像：平面圆角右前→左前（br 200 → bl 200）',
    g5a.ok && g5a.cornerR.br === 0 && g5a.cornerR.bl === 200, JSON.stringify(g5a.cornerR));
  ok('G5.4 镜像：轮廓点 x 翻转（圆角点跟着到左侧 x=0）',
    g5a.ok && Array.isArray(g5a.outline) && g5a.outline.some((p) => p.x === 0 && p.r === 200) && g5a.outline.every((p) => p.x >= 0 && p.x <= 1800),
    JSON.stringify(g5a.outline).slice(0, 160));
  ok('G5.5 镜像：跨格门板 x 0→1100 且铰链左→右',
    g5a.ok && g5a.panel.x === 1100 && g5a.panel.hinge === 'right', JSON.stringify(g5a.panel));
  ok('G5.6 镜像：竖拉条 pos 100→1640，横拉条不动',
    g5a.ok && g5a.rails[0].pos === 1640 && g5a.rails[1].pos === 50, JSON.stringify(g5a.rails));
  ok('G5.7 镜像：陈设 x 50→1450，朝向 30°→330°',
    g5a.ok && g5a.deco.x === 1450 && g5a.deco.rotY === 330, JSON.stringify([g5a.deco.x, g5a.deco.rotY]));
  ok('G5.8 镜像：竖分格线标签 div:v:600 → div:v:1200（part 标签保留）',
    g5a.ok && g5a.labels.includes('div:v:1200') && g5a.labels.includes('part:top') && !g5a.labels.includes('div:v:600'),
    JSON.stringify(g5a.labels));
  ok('G5.9 镜像两次回到原样（自反）', g5a.ok && g5a.after2 === g5seed.before, 'diff=' + (g5a.after2 !== g5seed.before));

  /* ================= G6 界面入口 ================= */
  await resetWall(3600, 2700);
  await page.waitForTimeout(400);
  /* 底部预设区：场景 Tab 在第一个；M19 新增「阳台洗衣柜」，P1（M25）新增「餐边水吧 / 浴室柜」→ 共 8 张场景卡 */
  const sceneTab = page.locator('.preset-tabs .pt-tab', { hasText: '场景' });
  ok('G6.1 底部预设区有「场景」Tab', (await sceneTab.count()) === 1, `n=${await sceneTab.count()}`);
  await sceneTab.first().click();
  await page.waitForTimeout(250);
  const sceneCards = await page.locator('.scene-card').count();
  ok('G6.2 场景 Tab 列出 8 个场景模板（含 M19 阳台洗衣柜 + P1 餐边水吧 / 浴室柜）', sceneCards === 8, `n=${sceneCards}`);
  await page.locator('.scene-card', { hasText: '整面衣柜墙' }).click();
  await page.waitForTimeout(500);
  const ui1 = await run(() => {
    const s = window.__design;
    return { ok: true, n: s.room.cabinets.length, sel: s.selection && s.selection.type, id: s.room.cabinets[0] && s.room.cabinets[0].id };
  });
  ok('G6.3 点「整面衣柜墙」→ 墙上出现 6 组柜体并自动多选', ui1.ok && ui1.n === 6 && ui1.sel === 'multi', JSON.stringify(ui1));

  /* 选中一跨 → 右侧出现 10 个布局按钮 + 镜像按钮 */
  await page.evaluate((id) => window.__design.setSelection({ type: 'cabinet', id }), ui1.id);
  await page.waitForTimeout(450);
  const lyBtns = page.locator('.ly-btn');
  ok('G6.4 右侧「柜内布局」给出 10 个布局模板按钮', (await lyBtns.count()) === 10, `n=${await lyBtns.count()}`);
  const lyMirror = page.locator('.props button', { hasText: '镜像' });
  ok('G6.5 右侧「朝向」区有 ⇋ 镜像按钮', (await lyMirror.count()) >= 1, `n=${await lyMirror.count()}`);

  await lyBtns.filter({ hasText: '衣柜' }).first().click();
  await page.waitForTimeout(400);
  const ui2 = await run(() => {
    const s = window.__design;
    const cb = s.cabinetById(s.selection.id);
    return { ok: true, n: cb.cells.length, hinge: cb.cells[0].hinge, types: cb.cells.map((c) => c.type).join('/') };
  });
  ok('G6.6 点「衣柜」→ 该跨套用 4 格布局（门/门/抽屉/抽屉，左开）',
    ui2.ok && ui2.n === 4 && ui2.types === 'door/door/drawer/drawer' && ui2.hinge === 'left', JSON.stringify(ui2));

  const ctxMirror = page.locator('.ctx button', { hasText: '镜像' });
  ok('G6.7 画布快捷条有 ⇋ 镜像', (await ctxMirror.count()) >= 1, `n=${await ctxMirror.count()}`);
  if (await ctxMirror.count()) {
    await ctxMirror.first().click();
    await page.waitForTimeout(400);
    const ui3 = await run(() => {
      const s = window.__design;
      const cb = s.cabinetById(s.selection.id);
      return { ok: true, hinge: cb.cells[0].hinge };
    });
    ok('G6.8 点快捷条镜像 → 单开门铰链翻成右开', ui3.ok && ui3.hinge === 'right', JSON.stringify(ui3));
  }

  ok('G7.1 全程零 pageerror', errs.length === 0, errs.slice(0, 3).join(' / '));
  return log;
}
