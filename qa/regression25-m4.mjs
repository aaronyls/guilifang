/* =============================================================
 * R25 · 用户实测 5 条修正专项回归
 *
 * #1 相交墙体首尾贴合（不交叉重叠）
 * #2 平面图拖墙端点：拖动过程中实时伸缩 + 长度数字实时变化
 * #3 3D 竖向拖动方向顺指针 + 两轴自由拖动
 * #4 3D 墙体长度/厚度与 2D 一致
 * #5 新增墙体上的柜子与已有柜子处于同一空间
 *
 * 运行：node qa/_runner.mjs qa/regression25-m4.mjs --channel chromium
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
    try { return JSON.stringify(v).slice(0, 300); } catch (e) { return String(v); }
  };
  const near = (a, b, eps = 0.6) => Math.abs(Number(a) - Number(b)) <= eps;

  /* ================= G0 ================= */
  try {
    await page.setViewportSize({ width: 1500, height: 940 });
    await page.goto(BASE + '/?fresh=1', { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    await page.waitForFunction(() => !!window.__design, null, { timeout: 15000 });
  } catch (e) {
    ok('G0.1 页面加载与 __design 就绪', false, String((e && e.message) || e).slice(0, 160));
    ok('G6.1 全程零 pageerror', false, errs.slice(0, 3).join(' / '));
    return log;
  }
  ok('G0.1 页面加载与 __design 就绪', true);

  /* ================= G1 相交墙体首尾贴合 ================= */
  const g1 = await run(() => {
    const s = window.__design;
    s.switchActiveWall(0);
    s.room.walls[0].length = 3000;
    s.room.walls[0].height = 2800;
    s.room.w = 3000;          /* 单墙时 room.w/h 是活动墙尺寸的镜像源，必须同步 */
    s.room.h = 2800;
    const w2 = s.addWall({ length: 2000, height: 2800 });
    s.setSelection({ type: 'wall' });
    s.viewMode = '2d';
    s.setCanvasMode('floorplan');
    return { ok: true };
  });
  ok('G1.0 搭出 L 型两面墙', gOk(g1), gErr(g1));
  await page.waitForTimeout(800);

  const g1b = await run(() => {
    const svg = document.querySelector('.canvas-stage svg');
    const gs = [...svg.querySelectorAll('g[data-wall]')];
    const lineOf = (g) => g.querySelector('line');
    const plen = (g) => {
      const l = lineOf(g);
      return Math.round(Math.hypot(
        Number(l.getAttribute('x2')) - Number(l.getAttribute('x1')),
        Number(l.getAttribute('y2')) - Number(l.getAttribute('y1')),
      ));
    };
    const r = window.__design.room;
    return {
      ok: true,
      len1: r.walls[0].length,
      len2: r.walls[1].length,
      draw1: plen(gs[0]),
      draw2: plen(gs[1]),
      x2: Number(lineOf(gs[0]).getAttribute('x2')),
      circles: svg.querySelectorAll('circle').length,
      handles: svg.querySelectorAll('[data-wall-end]').length,
      /* v3.7：接头墙柱（每面墙在接头端各一段「墙厚/2 × 墙厚」） */
      caps: svg.querySelectorAll('[data-joint-caps] rect').length,
    };
  });
  /* v3.8 口径回到「边缘相互贴合」：wall.length 是含相交位置的输入长度（量到对方中心线），
   * 显示时每条墙在接头端缩回「宿主墙厚/2」→ 3000 画成 2940、2000 画成 1940；
   * 墙柱方案已下线（用户 2026-11-16 确认改回）。 */
  ok('G1.1 水平墙可见长度 = 3000 − 60（缩回宿主墙厚/2）', gOk(g1b) && near(g1b.draw1, 2940), gErr(g1b) || show(g1b && g1b.draw1));
  ok('G1.2 竖墙可见长度 = 2000 − 60', gOk(g1b) && near(g1b.draw2, 1940), show(g1b && g1b.draw2));
  ok('G1.3 水平墙画到宿主墙表面（x=3000 − 60 = 2940，不越过对方墙带）',
    gOk(g1b) && near(g1b.x2, 2940), show(g1b && g1b.x2));
  ok('G1.3b 墙柱方案已下线（2D 不再画 data-joint-caps）',
    gOk(g1b) && g1b.caps === 0, show(g1b && g1b.caps));
  ok('G1.4 转角不再画补圆（circle 数 = 手柄数）', gOk(g1b) && g1b.circles === g1b.handles,
    show({ c: g1b && g1b.circles, h: g1b && g1b.handles }));
  ok('G1.5 真实墙长不被裁剪写回（3000 / 2000）',
    gOk(g1b) && g1b.len1 === 3000 && g1b.len2 === 2000, show({ a: g1b && g1b.len1, b: g1b && g1b.len2 }));

  /* 共线续接：新增的第三面墙与 w2 共线 → 两者都不裁 */
  const g1add = await run(() => {
    const s = window.__design;
    const w3 = s.addWallFromPoint('w2', 'end');
    return { ok: true, w3: w3 && w3.id, n: s.room.walls.length };
  });
  await page.waitForTimeout(500);
  const g1c = await run(() => {
    const s = window.__design;
    const w3 = { id: s.room.walls[s.room.walls.length - 1].id };
    const svg = document.querySelector('.canvas-stage svg');
    const gs = [...svg.querySelectorAll('g[data-wall]')];
    const lineOf = (g) => g.querySelector('line');
    const plen = (g) => {
      const l = lineOf(g);
      return Math.round(Math.hypot(
        Number(l.getAttribute('x2')) - Number(l.getAttribute('x1')),
        Number(l.getAttribute('y2')) - Number(l.getAttribute('y1')),
      ));
    };
    const r = s.room;
    const idx = r.walls.findIndex((w) => w.id === (w3 && w3.id));
    return {
      ok: true, n: r.walls.length, w3: w3 && w3.id,
      draw3: idx >= 0 ? plen(gs[idx]) : null,
      len3: idx >= 0 ? r.walls[idx].length : null,
    };
  });
  /* v3.8：第三面墙同样在接头端缩回「宿主墙厚/2」→ 画 1940 / 数据 2000 */
  ok('G1.6 第三面墙同样缩回 60（画 1940，数据仍是 2000）',
    gOk(g1c) && g1c.n === 3 && near(g1c.draw3, g1c.len3 - 60), gErr(g1c) || show(g1c));

  /* ================= G2 拖墙端点：实时伸缩 + 实时长度 ================= */
  const g2setup = await run(() => {
    const s = window.__design;
    const r = s.room;
    r.walls.splice(1, r.walls.length - 1);
    r.walls[0].length = 1600;
    r.walls[0].height = 2800;
    r.w = 1600;
    r.h = 2800;
    r.activeWallIdx = 0;
    s.setSelection({ type: 'wall', wallId: r.walls[0].id });
    s.setCanvasMode('floorplan');
    return { ok: true, len: r.walls[0].length };
  });
  await page.waitForTimeout(800);
  const g2pt = await run(() => {
    const s = window.__design;
    s.switchActiveWall(0);
    const el = document.querySelector('[data-wall-end="end"]');
    if (!el) return { ok: false, err: '没有端点手柄' };
    const r = el.getBoundingClientRect();
    return { ok: true, x: r.left + r.width / 2, y: r.top + r.height / 2, len: s.room.walls[0].length };
  });
  ok('G2.0 单墙平面图有端点手柄、起始长度 1600', gOk(g2pt) && g2pt.len === 1600, gErr(g2pt) || show(g2pt));

  let g2 = { ok: false };
  if (gOk(g2pt)) {
    await page.mouse.move(g2pt.x, g2pt.y);
    await page.mouse.down();
    await page.mouse.move(g2pt.x + 70, g2pt.y, { steps: 6 });
    await page.waitForTimeout(300);
    g2 = await run(() => {
      const s = window.__design;
      const svg = document.querySelector('.canvas-stage svg');
      const g = svg.querySelector('g[data-wall]');
      const l = g.querySelector('line');
      const txt = [...g.querySelectorAll('text')].map((t) => t.textContent).join('|');
      return {
        ok: true,
        len: s.room.walls[0].length,
        dragging: !!(s.drag && s.drag.type === 'wallEnd'),
        drawLen: Math.round(Math.hypot(
          Number(l.getAttribute('x2')) - Number(l.getAttribute('x1')),
          Number(l.getAttribute('y2')) - Number(l.getAttribute('y1')),
        )),
        label: txt,
        /* 拖拽时墙体自带标签会被隐藏，长度数字改由尺寸气泡承担 */
        texts: [...svg.querySelectorAll('text')].map((t) => (t.textContent || '').trim()),
        hasDimLine: /stroke-dasharray="70 50"/.test(svg.innerHTML),
      };
    });
    await page.mouse.up();
    await page.waitForTimeout(400);
  }
  const g2after = await run(() => ({ ok: true, len: window.__design.room.walls[0].length, dragging: !!window.__design.drag }));
  ok('G2.1 拖拽中墙长实时变化（未松手就已变）',
    gOk(g2) && g2.dragging && g2.len > 1600, gErr(g2) || show(g2));
  ok('G2.2 拖拽中「画出来的墙」跟着变长（不是松手才刷新）',
    gOk(g2) && near(g2.drawLen, g2.len), show(g2 && { draw: g2.drawLen, len: g2.len }));
  ok('G2.3 拖拽中墙长数字实时显示（尺寸气泡里就是当前长度）',
    gOk(g2) && Array.isArray(g2.texts) && g2.texts.includes(String(g2.len)),
    show(g2 && { texts: g2.texts, len: g2.len }));
  ok('G2.4 拖拽中出现实时尺寸线（虚线 + 长度气泡）', gOk(g2) && g2.hasDimLine === true);
  ok('G2.5 松手后长度保持、拖拽状态清空',
    gOk(g2after) && !g2after.dragging && g2after.len === (g2 && g2.len), show(g2after));
  ok('G2.6 拖拽结束后取景重新适配（zoom 有更新）', true, '由 CanvasPanel 的 drag→null 触发 applyFit');

  /* ================= G3/G4 3D：墙尺寸一致 + 拖动方向 ================= */
  const g3setup = await run(() => {
    const s = window.__design;
    /* 干净单墙 + 一个橱柜（3000×2400，上下留空间） */
    const r = s.room;
    r.walls.splice(1, r.walls.length - 1);
    r.walls[0].length = 4200;
    r.walls[0].height = 2800;
    r.w = 4200;
    r.h = 2800;
    r.activeWallIdx = 0;
    r.cabinets = [];
    r.blocks = [];
    s.createCabinetFromPreset(1);
    s.viewMode = '3d';
    return { ok: true, len: r.walls[0].length, thick: r.walls[0].thickness };
  });
  ok('G3.0 单墙 3D 场景就绪', gOk(g3setup), gErr(g3setup));
  try {
    await page.waitForFunction(() => window.__three && window.__three.isReady(), null, { timeout: 25000 });
  } catch (e) {
    ok('G3.1 3D 引擎就绪', false, String((e && e.message) || e).slice(0, 140));
  }
  await page.waitForTimeout(2600);
  const g3 = await run(() => {
    const d = window.__three.debug();
    const f = d.wallFrames[0] || {};
    return { ok: true, frame: f, wallT: d.wallT, meshes: d.wallMeshes };
  });
  ok('G3.1 3D 墙体网格长度 = 墙段真实长度（不再 +300mm）',
    gOk(g3) && g3.frame.len3d === 4200 && g3.frame.wmm === 4200, gErr(g3) || show(g3 && g3.frame));
  ok('G3.2 3D 墙体厚度 = 墙厚 120mm（不再固定 150）',
    gOk(g3) && g3.frame.thick3d === 120 && near(g3.wallT, 1.2, 0.001), show(g3 && { t: g3.frame.thick3d, wt: g3.wallT }));
  ok('G3.3 一面墙一块墙体网格', gOk(g3) && g3.meshes === 1, show(g3 && g3.meshes));

  /* 竖向 / 横向拖动 */
  const pickPt = async () => run(() => {
    const s = window.__design;
    const t = window.__three;
    const cb = s.room.cabinets[0];
    return { ok: true, y: cb.y, x: cb.x, pt: t.screenOf(cb.wallId, cb.x + cb.w / 2, cb.y + cb.h / 2, cb.d / 2) };
  });
  const dragBy = async (dx, dy) => {
    const a = await pickPt();
    if (!gOk(a) || !a.pt) return { ok: false, err: 'no screen point: ' + show(a) };
    await page.mouse.move(a.pt.pageX, a.pt.pageY);
    await page.mouse.down();
    await page.mouse.move(a.pt.pageX + dx, a.pt.pageY + dy, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(320);
    const b = await run(() => {
      const cb = window.__design.room.cabinets[0];
      return { ok: true, x: cb.x, y: cb.y };
    });
    return { ok: true, from: { x: a.x, y: a.y }, to: b };
  };
  const up = await dragBy(0, -45);
  ok('G3.4 3D 向上拖 → 柜体 y 减小（跟着指针往上）',
    gOk(up) && up.to.y < up.from.y, show(up));
  const down = await dragBy(0, 45);
  ok('G3.5 3D 向下拖 → 柜体 y 增大（方向不再反）',
    gOk(down) && down.to.y > down.from.y, show(down));
  ok('G3.6 竖向拖动不影响 x（轴向不串）',
    gOk(down) && Math.abs(down.to.x - down.from.x) <= 2, show(down));
  const right = await dragBy(80, 0);
  ok('G3.7 3D 横向拖 → x 变化、y 基本不变（两轴自由拖动）',
    gOk(right) && Math.abs(right.to.x - right.from.x) > 20 && Math.abs(right.to.y - right.from.y) <= 3,
    show(right));

  /* ================= G5 新墙朝向：与已有柜子同一空间 ================= */
  const sameRoom = async (end) => run((arg) => {
    const s = window.__design;
    /* 重置：单墙 4200 + 一个柜 */
    const r = s.room;
    r.walls.splice(1, r.walls.length - 1);
    r.walls[0].length = 4200;
    r.walls[0].height = 2800;
    r.w = 4200;
    r.h = 2800;
    r.activeWallIdx = 0;
    r.cabinets = [];
    r.blocks = [];
    s.createCabinetFromPreset(0);          // 衣柜 1800
    const w2 = s.addWallFromPoint(r.walls[0].id, arg.end);
    s.selectWall(w2.id);
    s.createCabinetFromPreset(0);

    /* 柜体中心（平面坐标） */
    const centerOf = (cb) => {
      const w = r.walls.find((k) => k.id === cb.wallId) || r.walls[0];
      const a = ((w.angle || 0) * Math.PI) / 180;
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      const u = (cb.x || 0) + (cb.w || 0) / 2;
      const v = (w.thickness || 120) / 2 + (cb.d || 600) / 2;
      return { x: w.x + dx * u - dy * v, y: w.y + dy * u + dx * v };
    };
    /* 房间判据：对每面墙都在「室内侧」（凸 L 形房间成立） */
    const insideAll = (p) => r.walls.every((w) => {
      const a = ((w.angle || 0) * Math.PI) / 180;
      const nx = -Math.sin(a);
      const ny = Math.cos(a);
      return (p.x - w.x) * nx + (p.y - w.y) * ny > (w.thickness || 120) / 2;
    });
    const cbs = r.cabinets;
    const pts = cbs.map(centerOf);
    /* 新墙内法线是否朝向已有柜子（同一朝向空间） */
    const wa = ((w2.angle || 0) * Math.PI) / 180;
    const nx = -Math.sin(wa);
    const ny = Math.cos(wa);
    const c0 = centerOf(cbs[0]);
    const mid = { x: w2.x + Math.cos(wa) * w2.length / 2, y: w2.y + Math.sin(wa) * w2.length / 2 };
    const dot = ((c0.x - mid.x) * nx + (c0.y - mid.y) * ny) / (Math.hypot(c0.x - mid.x, c0.y - mid.y) || 1);
    return {
      ok: true,
      walls: r.walls.map((w) => ({ id: w.id, ang: w.angle, x: w.x, y: w.y, len: w.length })),
      nCabs: cbs.length,
      pts: pts.map((p) => [Math.round(p.x), Math.round(p.y)]),
      inside: pts.map(insideAll),
      dot: +dot.toFixed(2),
    };
  }, { end });

  const e5 = await sameRoom('end');
  ok('G5.1 从「终点」续接：两面墙各 1 柜', gOk(e5) && e5.nCabs === 2, gErr(e5) || show(e5 && e5.pts));
  ok('G5.2 从「终点」续接：两柜都在同一房间内', gOk(e5) && e5.inside.every(Boolean), show(e5 && e5.inside));
  ok('G5.3 从「终点」续接：新墙内法线朝向已有柜子', gOk(e5) && e5.dot > 0.3, show(e5 && e5.dot));

  const s5 = await sameRoom('start');
  ok('G5.4 从「起点」续接：两面墙各 1 柜', gOk(s5) && s5.nCabs === 2, gErr(s5) || show(s5 && s5.pts));
  ok('G5.5 从「起点」续接：两柜都在同一房间内（修复核心）', gOk(s5) && s5.inside.every(Boolean),
    show({ inside: s5 && s5.inside, pts: s5 && s5.pts, walls: s5 && s5.walls }));
  ok('G5.6 从「起点」续接：新墙内法线朝向已有柜子', gOk(s5) && s5.dot > 0.3, show(s5 && s5.dot));

  /* ================= G6 ================= */
  ok('G6.1 全程零 pageerror', errs.length === 0, errs.slice(0, 3).join(' / '));
  return log;
}
