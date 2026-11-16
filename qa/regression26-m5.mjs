/* =============================================================
 * R26 · v3.6 用户实测 3 条
 *
 * #1 柜体支持旋转操作（改变面向方向）：数据 / 平面图 / 3D / 拾取四层一致
 * #2 顶部 Tab 顺序：平面图在最左
 * #3 圆弧柜的圆弧边「封顶」与「踢脚」要跟着轮廓走（原来圆弧段是空的）
 *
 * 运行：node qa/_runner.mjs qa/regression26-m5.mjs --channel chromium
 *       （dev server 默认 5193，可用 QA_BASE 覆盖）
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
  const gErr = (g) => (g && g.err ? '异常: ' + String(g.err).slice(0, 180) : '');
  const show = (v) => {
    try { return JSON.stringify(v).slice(0, 400); } catch (e) { return String(v); }
  };
  const near = (a, b, eps = 1) => Math.abs(Number(a) - Number(b)) <= eps;

  try {
    await page.setViewportSize({ width: 1500, height: 940 });
    await page.goto(BASE + '/?fresh=1', { waitUntil: 'load' });
    await page.waitForTimeout(1400);
    await page.waitForFunction(() => !!window.__design, null, { timeout: 15000 });
  } catch (e) {
    ok('G0.1 页面加载与 __design 就绪', false, String((e && e.message) || e).slice(0, 160));
    ok('G7.1 全程零 pageerror', false, errs.slice(0, 3).join(' / '));
    return log;
  }
  ok('G0.1 页面加载与 __design 就绪', true);

  /* ================= G1 顶部 Tab 顺序（平面图在最左） ================= */
  const g1 = await run(() => {
    const btns = [...document.querySelectorAll('.view-tabs button')];
    return { ok: true, labels: btns.map((b) => b.textContent.trim()), roles: btns.map((b) => b.getAttribute('data-role')) };
  });
  /* v3.7：2D 立面已移除 → 只剩「平面图 / 3D 效果」 */
  ok('G1.1 Tab = 平面图 / 3D 效果（2D 立面已移除）',
    gOk(g1) && JSON.stringify(g1.labels) === JSON.stringify(['平面图', '3D 效果']), show(g1 && g1.labels));
  ok('G1.2 最左按钮是平面图（data-role=tab-floorplan）',
    gOk(g1) && g1.roles[0] === 'tab-floorplan', show(g1 && g1.roles));
  /* 点最左按钮能进平面图 */
  const g1b = await run(() => {
    const b = document.querySelector('[data-role="tab-floorplan"]');
    b.click();
    return { ok: true, mode: window.__design.canvasMode, view: window.__design.viewMode };
  });
  await page.waitForTimeout(400);
  ok('G1.3 点最左按钮进入平面图', gOk(g1b) && g1b.mode === 'floorplan' && g1b.view === '2d', show(g1b));

  /* ================= G2 柜体旋转：store 层 ================= */
  const g2 = await run(() => {
    const s = window.__design;
    const r = s.room;
    r.walls[0].length = 3600; r.walls[0].height = 2600;
    r.w = 3600; r.h = 2600;
    r.walls[0].angle = 0; r.walls[0].x = 0; r.walls[0].y = 0;
    r.cabinets = []; r.blocks = [];
    r.activeWallIdx = 0;
    const cb = s.createCabinetFromPreset(0);   // 衣柜 1800×2400×600
    cb.x = 300; cb.y = 0;
    s.setCanvasMode('floorplan');
    return { ok: true, id: cb.id, rot: cb.rotation, w: cb.w, d: cb.d };
  });
  ok('G2.1 新建柜体默认朝向 0°', gOk(g2) && Number(g2.rot) === 0, show(g2));

  const g2b = await run((arg) => {
    const s = window.__design;
    s.rotateCabinet(arg.id, 90);
    const a = s.cabinetById(arg.id).rotation;
    s.rotateCabinet(arg.id, 270);
    const b = s.cabinetById(arg.id).rotation;
    s.setCabinetRotation(arg.id, -30);
    const c = s.cabinetById(arg.id).rotation;
    s.setCabinetRotation(arg.id, 450);
    const d = s.cabinetById(arg.id).rotation;
    s.setCabinetRotation(arg.id, 90);
    return { ok: true, a, b, c, d };
  }, g2);
  ok('G2.2 相对旋转 +90 → 90', gOk(g2b) && g2b.a === 90, show(g2b));
  ok('G2.3 再 +270 → 归 0（360 归一）', gOk(g2b) && g2b.b === 0, show(g2b));
  ok('G2.4 负角度归一（-30 → 330）', gOk(g2b) && g2b.c === 330, show(g2b));
  ok('G2.5 超 360 归一（450 → 90）', gOk(g2b) && g2b.d === 90, show(g2b));

  /* ================= G3 柜体旋转：平面图多边形 ================= */
  await page.waitForTimeout(500);
  const g3 = await run((arg) => {
    const g = document.querySelector(`g[data-cab="${arg.id}"]`);
    if (!g) return { ok: false, err: 'no cabinet polygon' };
    const poly = g.querySelector('polygon');
    const pts = poly.getAttribute('points').trim().split(/\s+/).map((s) => s.split(',').map(Number));
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    /* 世界 mm → 本地 mm：减去墙厚/2 与 cb.x，再用多边形面积与包围盒判形状 */
    const w = Math.max(...xs) - Math.min(...xs);
    const d = Math.max(...ys) - Math.min(...ys);
    const label = g.querySelector('text').textContent;
    return { ok: true, w: Math.round(w), d: Math.round(d), label, x0: Math.round(Math.min(...xs)) };
  }, g2);
  /* 90°：沿墙占深 600、进深占柜宽 1800 */
  ok('G3.1 旋转 90° 后平面图 footprint 宽深互换（600 × 1800）',
    gOk(g3) && near(g3.w, 600, 2) && near(g3.d, 1800, 2), show(g3));
  ok('G3.2 旋转柜体的平面图标签带 ↻90°',
    gOk(g3) && String(g3.label).includes('↻90°'), show(g3 && g3.label));

  /* 转回 0° → 恢复原尺寸，且左边缘不漂移（cb.x 仍是沿墙左边缘） */
  const g3b = await run((arg) => {
    const s = window.__design;
    s.setCabinetRotation(arg.id, 0);
    return { ok: true };
  }, g2);
  await page.waitForTimeout(450);
  const g3c = await run((arg) => {
    const g = document.querySelector(`g[data-cab="${arg.id}"]`);
    const poly = g.querySelector('polygon');
    const pts = poly.getAttribute('points').trim().split(/\s+/).map((s) => s.split(',').map(Number));
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    return {
      ok: true,
      w: Math.round(Math.max(...xs) - Math.min(...xs)),
      d: Math.round(Math.max(...ys) - Math.min(...ys)),
      x0: Math.round(Math.min(...xs)),
    };
  }, g2);
  ok('G3.3 转回 0° → footprint 恢复 1800 × 600', gOk(g3c) && near(g3c.w, 1800, 2) && near(g3c.d, 600, 2), show(g3c));
  /* cb.x 是「沿墙左边缘」，平面图世界 x 就等于 cb.x（墙厚只在深度方向 +t/2） */
  ok('G3.4 转回 0° → 沿墙左边缘不漂移（仍是 cb.x=300）', gOk(g3c) && near(g3c.x0, 300, 2), show(g3c));

  /* ================= G4 柜体旋转：3D ================= */
  const g4 = await run((arg) => {
    const s = window.__design;
    s.setCabinetRotation(arg.id, 90);
    s.setSelection({ type: 'wall' });
    s.viewMode = '3d';
    return { ok: true };
  }, g2);
  await page.waitForFunction(() => window.__three && window.__three.isReady(), null, { timeout: 25000 });
  await page.waitForTimeout(2600);
  const g4b = await run((arg) => {
    const t = window.__three;
    const d = t.debug();
    const h = (d.cabHolders || []).find((k) => k.id === arg.id);
    return { ok: true, h, holders: (d.cabHolders || []).length };
  }, g2);
  ok('G4.1 3D 里每个柜体一个旋转 holder', gOk(g4b) && g4b.holders === 1, show(g4b && g4b.holders));
  ok('G4.2 holder 绕 Y 转 −90°（plan +90° 对应 world −90°）',
    gOk(g4b) && g4b.h && near(g4b.h.rotY, -Math.PI / 2, 0.01), show(g4b && g4b.h));

  /* 选中框跟着柜体转（拾取口径） */
  const g4c = await run((arg) => {
    const s = window.__design;
    s.setSelection({ type: 'cabinet', id: arg.id });
    return { ok: true };
  }, g2);
  await page.waitForTimeout(420);
  const g4d = await run(() => {
    const o = window.__three.debugOutline();
    return { ok: true, sel: o.sel, selRot: o.selRot };
  });
  ok('G4.3 旋转柜体的选中框跟着转（不是轴对齐的旧盒子）',
    gOk(g4d) && g4d.sel === true && near(g4d.selRot, -Math.PI / 2, 0.02), show(g4d));

  /* 3D 点旋转后的柜体 → 能选中（拾取没跑偏） */
  /* 先切到「墙」属性面板并等布局稳定，再算投影点 —— 面板换内容会改画布尺寸 */
  await run(() => { window.__design.setSelection({ type: 'wall' }); return { ok: true }; });
  await page.waitForTimeout(600);
  const g4e = await run((arg) => {
    const s = window.__design;
    const cb = s.cabinetById(arg.id);
    const pt = window.__three.screenOf(cb.wallId, cb.x + 300, cb.y + 1200, 1500);
    return { ok: true, pt };
  }, g2);
  if (gOk(g4e) && g4e.pt) {
    await page.mouse.click(g4e.pt.pageX, g4e.pt.pageY);
    await page.waitForTimeout(300);
  }
  const g4f = await run(() => {
    const sel = window.__design.selection || {};
    return { ok: true, type: sel.type, id: sel.id };
  });
  ok('G4.4 3D 里点旋转后的柜体正中 → 选中该柜体',
    gOk(g4e) && g4f.type === 'cabinet' && g4f.id === g2.id, show({ pt: g4e && g4e.pt, sel: g4f }));

  /* ================= G5 圆弧柜：圆弧边的封顶 / 踢脚 ================= */
  const g5 = await run(() => {
    const s = window.__design;
    const r = s.room;
    r.cabinets = []; r.blocks = [];
    const cb = s.createCabinetFromPreset(0);
    cb.x = 400; cb.y = 0;
    cb.specs.top = 100; cb.specs.topFill = 'board';
    cb.specs.bottom = 100; cb.specs.plinthH = 80; cb.specs.plinthBack = 50;
    s.setCabinetCornerRadius(cb.id, 'br', 290);
    s.setCabinetCornerRadius(cb.id, 'bl', 290);
    s.setSelection({ type: 'wall' });
    s.viewMode = '3d';
    return { ok: true, id: cb.id, w: cb.w, d: cb.d, cornerR: JSON.parse(JSON.stringify(cb.cornerR)) };
  });
  ok('G5.0 造出「前两角 R290」的圆弧柜', gOk(g5) && Number(g5.cornerR.br) === 290 && Number(g5.cornerR.bl) === 290, show(g5));
  await page.waitForTimeout(2400);

  const g5b = await run((arg) => {
    const parts = window.__three.cabParts(arg.id);
    const pick = (k) => parts.filter((p) => p.m22 === k);
    const box = (k) => (pick(k)[0] ? pick(k)[0].box : null);
    return {
      ok: true,
      n: parts.length,
      topfill: box('topfill'),
      kick: box('kick'),
      base: box('base'),
      counts: { topfill: pick('topfill').length, kick: pick('kick').length, base: pick('base').length },
    };
  }, g5);
  /* 顶封板：环形 → 包围盒覆盖整圈轮廓（0..w × 0..d），不是原来那块只在中部的直板 */
  ok('G5.1 顶封板是环形板带（包围盒覆盖整个轮廓 1800×600）',
    gOk(g5b) && g5b.topfill
    && near(g5b.topfill[0], 0, 20) && near(g5b.topfill[1], g5.w, 20)
    && near(g5b.topfill[4], 0, 20) && near(g5b.topfill[5], g5.d, 20), show(g5b && g5b.topfill));
  ok('G5.2 顶封板在顶部留空里（y 2300..2400）',
    gOk(g5b) && g5b.topfill && near(g5b.topfill[2], 2300, 20) && near(g5b.topfill[3], 2400, 20),
    show(g5b && g5b.topfill));
  /* 踢脚板：环形 + 内退 plinthBack(50) */
  ok('G5.3 踢脚板是环形板带（沿轮廓内退 50mm）',
    gOk(g5b) && g5b.kick
    && near(g5b.kick[0], 50, 20) && near(g5b.kick[1], g5.w - 50, 20)
    && near(g5b.kick[4], 50, 20) && near(g5b.kick[5], g5.d - 50, 20), show(g5b && g5b.kick));
  ok('G5.4 踢脚板高度 = 脚线板高 80', gOk(g5b) && g5b.kick && near(g5b.kick[2], 0, 5) && near(g5b.kick[3], 80, 5),
    show(g5b && g5b.kick));
  /* 底座：跟着圆弧走（前后都到的板带，而不是两块方块 + 一块直板） */
  ok('G5.5 底座按轮廓挤出（跟随圆弧，maxZ = 柜深 − 板厚）',
    gOk(g5b) && g5b.base && near(g5b.base[1], g5.w, 20) && near(g5b.base[5], g5.d - 18, 25),
    show(g5b && g5b.base));

  /* 非圆角柜不能多出这些挤出件（保持原 box 路径，零性能/视觉变化） */
  const g5c = await run((arg) => {
    const s = window.__design;
    const cb = s.cabinetById(arg.id);
    s.setCabinetCornerRadius(cb.id, 'br', 0);
    s.setCabinetCornerRadius(cb.id, 'bl', 0);
    cb.outline = null;
    return { ok: true };
  }, g5);
  await page.waitForTimeout(2000);
  const g5d = await run((arg) => {
    const parts = window.__three.cabParts(arg.id);
    return {
      ok: true,
      n: parts.length,
      topfill: parts.filter((p) => p.m22 === 'topfill').length,
      kick: parts.filter((p) => p.m22 === 'kick').length,
      base: parts.filter((p) => p.m22 === 'base').length,
    };
  }, g5);
  ok('G5.6 圆角归零 → 退回矩形柜路径（不再有环形挤出件）',
    gOk(g5c) && gOk(g5d) && g5d.topfill === 0 && g5d.kick === 0 && g5d.base === 0, show(g5d));

  /* ================= G6 undo：旋转可回退 ================= */
  const g6 = await run((arg) => {
    const s = window.__design;
    s.setCabinetRotation(arg.id, 0);
    const before = s.cabinetById(arg.id).rotation;
    s.setCabinetRotation(arg.id, 90);
    const mid = s.cabinetById(arg.id).rotation;
    s.undo();
    const after = s.cabinetById(arg.id).rotation;
    return { ok: true, before, mid, after };
  }, g5);
  ok('G6.1 旋转进 undo 栈，undo 后回到 0°',
    gOk(g6) && g6.before === 0 && g6.mid === 90 && g6.after === 0, show(g6));

  ok('G7.1 全程零 pageerror', errs.length === 0, errs.slice(0, 3).join(' / '));
  return log;
}
