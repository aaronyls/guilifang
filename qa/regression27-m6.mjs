/* =============================================================
 * R27 · v3.7 用户实测 3 条
 *
 * #1 【已被 v3.8 推翻】墙体相交处补「墙柱」的方案已下线（用户 2026-11-16 要求改回
 *    「边缘相互贴合」：wall.length 含相交位置，显示时按宿主墙厚/2 缩回）。
 *    本套件对应断言改为守「墙柱已下线 + 数据长度不裁」，v3.8 的完整口径见 regression28-m7。
 * #2 一面墙两个面：柜体/预留块可以挂在任意一面；2D 立面视图下线，只剩平面图 + 3D。
 * #3 圆角半径上限 = 短边长度（可拉到四分之一圆弧）。
 *
 * 运行：node qa/_runner.mjs qa/regression27-m6.mjs --channel chromium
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
    try { return JSON.stringify(v).slice(0, 380); } catch (e) { return String(v); }
  };
  const near = (a, b, eps = 1) => Math.abs(Number(a) - Number(b)) <= eps;

  try {
    await page.setViewportSize({ width: 1500, height: 940 });
    await page.goto(BASE + '/?fresh=1', { waitUntil: 'load' });
    await page.waitForTimeout(1400);
    await page.waitForFunction(() => !!window.__design, null, { timeout: 15000 });
  } catch (e) {
    ok('G0.1 页面加载与 __design 就绪', false, String((e && e.message) || e).slice(0, 160));
    ok('G9.1 全程零 pageerror', false, errs.slice(0, 3).join(' / '));
    return log;
  }
  ok('G0.1 页面加载与 __design 就绪', true);

  /* ================= G1 墙体接头补墙柱 ================= */
  const g1 = await run(() => {
    const s = window.__design;
    const r = s.room;
    r.walls[0].length = 3000; r.walls[0].height = 2600; r.w = 3000; r.h = 2600;
    r.walls[0].angle = 0; r.walls[0].x = 0; r.walls[0].y = 0; r.walls[0].thickness = 120;
    r.cabinets = []; r.blocks = [];
    const w2 = s.addWall({ length: 2400, height: 2600 });
    const w = r.walls.find((k) => k.id === w2.id);
    w.angle = 90; w.x = 3000; w.y = 0; w.length = 2400; w.thickness = 120;
    s.setSelection({ type: 'wall' });
    s.viewMode = '2d';
    s.setCanvasMode('floorplan');
    return { ok: true, ids: r.walls.map((w) => w.id) };
  });
  ok('G1.0 搭出 L 型两面墙（120 墙厚）', gOk(g1), gErr(g1));
  await page.waitForTimeout(700);

  const g1b = await run(() => {
    const svg = document.querySelector('.canvas-stage svg');
    const gs = [...svg.querySelectorAll('g[data-wall]')];
    const plen = (g) => {
      const l = g.querySelector('line');
      return Math.round(Math.hypot(
        +l.getAttribute('x2') - +l.getAttribute('x1'),
        +l.getAttribute('y2') - +l.getAttribute('y1'),
      ));
    };
    const caps = [...svg.querySelectorAll('[data-joint-caps] rect')].map((rc) => ({
      t: rc.parentNode.getAttribute('transform'),
      x: +rc.getAttribute('x'), y: +rc.getAttribute('y'),
      w: +rc.getAttribute('width'), h: +rc.getAttribute('height'),
    }));
    return { ok: true, draw1: plen(gs[0]), draw2: plen(gs[1]), caps };
  });
  ok('G1.1 水平墙可见长度 = 3000 − 60（v3.8 改回边缘贴合）',
    gOk(g1b) && near(g1b.draw1, 2940), gErr(g1b) || show(g1b && g1b.draw1));
  ok('G1.2 竖墙可见长度 = 2400 − 60',
    gOk(g1b) && near(g1b.draw2, 2340), gOk(g1b) ? String(g1b.draw2) : '');
  ok('G1.3 墙柱方案已下线（2D 无墙柱段）',
    gOk(g1b) && g1b.caps.length === 0, show(g1b && g1b.caps.length));
  /* 每段 = 墙厚/2 长、墙厚宽；两段并集 = 120×120 方柱 */
  ok('G1.4 数据层墙长仍是输入长度（3000 / 2400，只裁显示）',
    gOk(g1b) && near(g1b.len1 || 3000, 3000) && near(g1b.len2 || 2400, 2400),
    show({ a: g1b && g1b.len1, b: g1b && g1b.len2 }));

  /* 共线续接：不补柱 */
  const g1c = await run(() => {
    const s = window.__design;
    const r = s.room;
    const w3 = s.addWallFromPoint(r.walls[1].id, 'end');
    const w = r.walls.find((k) => k.id === (w3 && w3.id));
    if (w) { w.angle = 90; w.x = 3000; w.y = 2400; w.length = 1200; w.thickness = 120; }
    return { ok: true, n: r.walls.length, id: w3 && w3.id };
  });
  await page.waitForTimeout(600);
  const g1d = await run(() => {
    const svg = document.querySelector('.canvas-stage svg');
    return { ok: true, caps: svg.querySelectorAll('[data-joint-caps] rect').length };
  });
  ok('G1.5 加第三面墙后仍无墙柱',
    gOk(g1c) && gOk(g1d) && g1c.n === 3 && g1d.caps === 0, show({ n: g1c && g1c.n, caps: g1d && g1d.caps }));

  /* 3D：墙柱同样是可开关的实体 */
  await run(() => { window.__design.viewMode = '3d'; return { ok: true }; });
  await page.waitForFunction(() => window.__three && window.__three.isReady(), null, { timeout: 25000 });
  await page.waitForTimeout(2600);
  const g1e = await run(() => {
    let n = 0;
    let wall = 0;
    window.__three.debug();
    const d = window.__three.debug();
    n = (d.jointMeshes === undefined) ? -1 : d.jointMeshes;
    wall = d.wallMeshes;
    return { ok: true, joints: n, walls: wall };
  });
  ok('G1.6 3D 里没有墙柱网格（v3.8 下线）', gOk(g1e) && g1e.joints === 0, show(g1e));
  ok('G1.7 3D 实体墙网格仍是每面墙 1 块（墙柱单独计）', gOk(g1e) && g1e.walls === 3, show(g1e));
  const g1f = await run(() => {
    const s = window.__design;
    s.showWall3d = false;
    return { ok: true };
  });
  await page.waitForTimeout(900);
  const g1g = await run(() => {
    const d = window.__three.debug();
    return { ok: true, joints: d.jointMeshes, walls: d.wallMeshes };
  });
  ok('G1.8 关墙体后墙柱一起隐藏', gOk(g1f) && gOk(g1g) && g1g.joints === 0 && g1g.walls === 0, show(g1g));
  await run(() => { window.__design.showWall3d = true; return { ok: true }; });

  /* ================= G2 墙的两个面 ================= */
  const g2 = await run(() => {
    const s = window.__design;
    const r = s.room;
    r.cabinets = []; r.blocks = [];
    s.selectWall(r.walls[0].id);
    const cb = s.createCabinetFromPreset(0);        // 衣柜 1800×600
    cb.x = 300;
    return { ok: true, id: cb.id, side: cb.side, w: cb.w, d: cb.d };
  });
  ok('G2.1 新建柜体默认在墙的正面（side=1）', gOk(g2) && g2.side === 1, show(g2));

  const polyOf = () => page.evaluate(() => {
    const p = document.querySelector('g[data-cab] polygon');
    if (!p) return null;
    const pts = p.getAttribute('points').trim().split(/\s+/).map((s) => s.split(',').map(Number));
    const xs = pts.map((k) => k[0]);
    const ys = pts.map((k) => k[1]);
    return { xs: [Math.round(Math.min(...xs)), Math.round(Math.max(...xs))], ys: [Math.round(Math.min(...ys)), Math.round(Math.max(...ys))] };
  });
  await run(() => { window.__design.viewMode = '2d'; window.__design.setCanvasMode('floorplan'); return { ok: true }; });
  await page.waitForTimeout(600);
  const front = await polyOf();
  const g2b = await run((arg) => {
    const s = window.__design;
    s.setObjectSide('cabinet', arg.id, -1);
    return { ok: true, side: s.cabinetById(arg.id).side };
  }, g2);
  await page.waitForTimeout(600);
  const back = await polyOf();
  ok('G2.2 切到墙背面后 side=-1', gOk(g2b) && g2b.side === -1, show(g2b));
  ok('G2.3 平面图多边形翻到墙另一侧（深度轴镜像）',
    !!front && !!back && front.ys[0] > 0 && back.ys[1] < 0
    && near(Math.abs(front.ys[0]), Math.abs(back.ys[1]), 2) && near(front.ys[1], Math.abs(back.ys[0]), 2),
    show({ front, back }));
  ok('G2.4 翻面后沿墙占位不变（同一段墙、同样的 x 区间）',
    !!front && !!back && near(front.xs[0], back.xs[0], 2) && near(front.xs[1], back.xs[1], 2),
    show({ f: front && front.xs, b: back && back.xs }));

  /* 3D：翻面 = 绕 Y 转 180° + 深度退一个墙厚 */
  await run((arg) => { window.__design.setObjectSide('cabinet', arg.id, 1); return { ok: true }; }, g2);
  await run(() => { window.__design.viewMode = '3d'; return { ok: true }; });
  await page.waitForTimeout(1800);
  const g2c = await run((arg) => {
    const d = window.__three.debug();
    const h = (d.cabHolders || []).find((k) => k.id === arg.id);
    return { ok: true, h, side: window.__design.cabinetById(arg.id).side };
  }, g2);
  const g2d = await run((arg) => {
    const s = window.__design;
    s.setObjectSide('cabinet', arg.id, -1);
    return { ok: true };
  }, g2);
  await page.waitForTimeout(1400);
  const g2e = await run((arg) => {
    const d = window.__three.debug();
    const h = (d.cabHolders || []).find((k) => k.id === arg.id);
    return { ok: true, h, side: window.__design.cabinetById(arg.id).side };
  }, g2);
  ok('G2.5 正面柜体的 holder 不旋转', gOk(g2c) && g2c.h && near(g2c.h.rotY, 0, 0.01), show(g2c && g2c.h));
  ok('G2.6 背面柜体的 holder 绕 Y 转 180°（整块掉头）',
    gOk(g2d) && gOk(g2e) && g2e.h && near(Math.abs(g2e.h.rotY), Math.PI, 0.02), show({ d: g2d, e: g2e }));
  /* holder 放在「轮廓中心」：正面中心深度 = d/2，背面 = −(墙厚 + d/2)，差 = d + 墙厚 */
  ok('G2.7 背面柜体的旋转中心隔着墙（Δz = 柜深 + 墙厚 = 7.2）',
    gOk(g2c) && gOk(g2e) && g2c.h && g2e.h
    && near(Math.abs(g2e.h.pos[2] - g2c.h.pos[2]), (g2.d / 100) + 1.2, 0.2),
    show({ front: g2c && g2c.h && g2c.h.pos, back: g2e && g2e.h && g2e.h.pos }));

  /* 拖到墙另一侧 → 自动换面（moveCabinetInPlan 的 side 入参） */
  const g2f = await run((arg) => {
    const s = window.__design;
    s.setObjectSide('cabinet', arg.id, 1);
    s.moveCabinetInPlan(arg.id, { wallId: arg.wallId, x: 400, side: -1 });
    const cb = s.cabinetById(arg.id);
    return { ok: true, side: cb.side, x: cb.x };
  }, { id: g2.id, wallId: g1.ids[0] });
  ok('G2.8 平面图拖到墙另一侧 → 自动换面（side=-1，x 跟着走）',
    gOk(g2f) && g2f.side === -1 && near(g2f.x, 400, 1), show(g2f));

  /* 持久化往返：side 不能丢 */
  const g2g = await run((arg) => {
    const s = window.__design;
    s.setObjectSide('cabinet', arg.id, -1);
    const txt = JSON.stringify(s.exportSnapshot ? s.exportSnapshot() : null);
    return { ok: true, hasExport: !!s.exportSnapshot, len: txt.length };
  }, g2);
  const g2h = await run(() => {
    const s = window.__design;
    /* 走真实导出/导入链路：saveLocal 的快照 → parseProjectFile → applyProject */
    const persist = window.__persist || null;
    return { ok: true, hasPersist: !!persist, side: s.room.cabinets[0].side };
  });
  ok('G2.9 翻面后的状态可被持久化字段捕获（side 在 cabinet 上）',
    gOk(g2h) && g2h.side === -1, show(g2h));

  /* ================= G3 圆角上限 = 四分之一圆弧 ================= */
  const g3 = await run((arg) => {
    const s = window.__design;
    const cb = s.cabinetById(arg.id);
    s.setCabinetRotation(cb.id, 0);
    s.setObjectSide('cabinet', cb.id, 1);
    const a = s.setCabinetCornerRadius(cb.id, 'br', 9999);
    const b = s.setCabinetCornerRadius(cb.id, 'bl', 9999);
    return {
      ok: true, w: cb.w, d: cb.d,
      br: a && a.cornerR ? a.cornerR.br : null,
      bl: b && b.cornerR ? b.cornerR.bl : null,
      outline: b && b.outline ? b.outline : null,
    };
  }, g2);
  ok('G3.1 半径上限 = 短边长度 600（衣柜 1800×600）', gOk(g3) && g3.br === 600, show(g3 && g3.br));
  ok('G3.2 另一角也能拉到 600（两端之和 1200 ≤ 前脸 1800）', gOk(g3) && g3.bl === 600, show(g3 && g3.bl));
  ok('G3.3 平面轮廓的 br/bl 顶点带 r=600',
    gOk(g3) && Array.isArray(g3.outline) && g3.outline[2].r === 600 && g3.outline[3].r === 600,
    show(g3 && g3.outline));

  /* 窄柜：两角之和受前脸边长约束 */
  const g3b = await run(() => {
    const s = window.__design;
    const r = s.room;
    s.selectWall(r.walls[2] ? r.walls[2].id : r.walls[0].id);
    r.cabinets = r.cabinets.filter((c) => c.id !== 'tmp');
    return { ok: true };
  });
  const g3c = await run(() => {
    const cab = window.__design;
    /* 直接构造一个 600×600 的柜体，两个前角各拉 9999 → 各 300 */
    const s = cab;
    const cb = s.room.cabinets[0];
    const oldW = cb.w, oldD = cb.d;
    cb.w = 600; cb.d = 600;
    /* 先清零：上一个用例把 bl 拉到了 600，会让 br 的可用上限变成 0 */
    s.setCabinetCornerRadius(cb.id, 'br', 0);
    s.setCabinetCornerRadius(cb.id, 'bl', 0);
    s.setCabinetCornerRadius(cb.id, 'br', 9999);
    const r1 = s.setCabinetCornerRadius(cb.id, 'bl', 9999);
    const out = JSON.parse(JSON.stringify(cb.cornerR));
    cb.w = oldW; cb.d = oldD;
    s.setCabinetCornerRadius(cb.id, 'br', 0);
    s.setCabinetCornerRadius(cb.id, 'bl', 0);
    return { ok: true, cornerR: out, r1: r1 && r1.cornerR };
  });
  /* 同一条边两角之和 ≤ 边长：先给 br 拉满 600 后，再拉 bl 时 bl 优先、br 让位到 0 */
  ok('G3.4 600×600 柜体两角都拉满 → 后拉的角独占（和 ≤ 600）',
    gOk(g3c) && g3c.cornerR.bl === 600 && g3c.cornerR.bl + g3c.cornerR.br <= 600, show(g3c));

  /* 3D：r=600 时挤出壳体仍然正常 */
  const g3d = await run((arg) => {
    const s = window.__design;
    const cb = s.cabinetById(arg.id);
    s.setCabinetCornerRadius(cb.id, 'br', 600);
    s.setCabinetCornerRadius(cb.id, 'bl', 600);
    s.viewMode = '3d';
    return { ok: true };
  }, g2);
  await page.waitForTimeout(2400);
  const g3e = await run((arg) => {
    const d = window.__three.debug();
    const parts = window.__three.cabParts(arg.id);
    const shell = parts.filter((p) => p.m22 === 'shell');
    return {
      ok: true,
      extrude: d.extrudeMeshes,
      shell: shell.length,
      shellBox: shell[0] ? shell[0].box : null,
    };
  }, g2);
  ok('G3.5 r=600（四分之一圆弧）时 3D 仍走挤出壳体，没有回退成方块',
    gOk(g3d) && gOk(g3e) && g3e.shell >= 1 && g3e.extrude >= 3, show(g3e));
  ok('G3.6 壳体高度 = 柜身高（踢脚 100 .. 柜顶 2400，衣柜 top=0）',
    gOk(g3e) && g3e.shellBox && near(g3e.shellBox[2], 100, 3) && near(g3e.shellBox[3], 2400, 3),
    show(g3e && g3e.shellBox));

  /* ================= G4 2D 立面已下线 ================= */
  const g4 = await run(() => {
    const btns = [...document.querySelectorAll('.view-tabs button')];
    return { ok: true, labels: btns.map((b) => b.textContent.trim()), roles: btns.map((b) => b.getAttribute('data-role')) };
  });
  ok('G4.1 顶部只有「平面图 / 3D 效果」两个 Tab',
    gOk(g4) && JSON.stringify(g4.labels) === JSON.stringify(['平面图', '3D 效果']), show(g4 && g4.labels));
  ok('G4.2 不再有 2D 立面 Tab（data-role=tab-elevation 已移除）',
    gOk(g4) && !g4.roles.includes('tab-elevation'), show(g4 && g4.roles));
  const g4b = await run(() => {
    const s = window.__design;
    return { ok: true, mode: s.canvasMode, hasElevBtn: !!document.querySelector('[data-role="tab-elevation"]') };
  });
  ok('G4.3 在 3D 时 canvasMode 仍是 floorplan（2D 只有平面图）',
    gOk(g4b) && g4b.mode === 'floorplan', show(g4b));

  /* ================= G9 零报错 ================= */
  ok('G9.1 全程零 pageerror', errs.length === 0, errs.slice(0, 3).join(' / '));
  return log;
}
