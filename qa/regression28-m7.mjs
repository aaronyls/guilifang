/* =============================================================
 * R28 · v3.8 墙长口径回归「边缘贴合」+ 墙体端点可接在任意墙的任意位置
 *
 * #1 墙长恢复「含相交位置」的口径：wall.length 是输入长度（量到对方中心线），
 *    2D 显示时按**宿主墙厚/2** 缩回 → 两面墙边缘相互贴合，不再交叉、不再补墙柱。
 * #2 画墙工具：可以从墙上任意位置起笔拉出新墙，也可以从空白处画一面墙接到
 *    现有墙的任意位置（T 型接头）。
 * #3 接头落在宿主墙中段时，平面图显示「端点到两边的距离」。
 *
 * 运行：node qa/_runner.mjs qa/regression28-m7.mjs --channel chromium
 *       （dev server 默认 5193，可用 QA_BASE 覆盖，例如 QA_BASE=http://127.0.0.1:5183）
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
    await page.waitForTimeout(1200);
    await page.waitForFunction(() => !!window.__design, null, { timeout: 15000 });
  } catch (e) {
    ok('G0.1 页面加载与 __design 就绪', false, String((e && e.message) || e).slice(0, 160));
    ok('G7.1 全程零 pageerror', false, errs.slice(0, 3).join(' / '));
    return log;
  }
  ok('G0.1 页面加载与 __design 就绪', true);

  /* 平面图 SVG 里「墙带的可见长度」（line 元素端点距离） */
  const wallLens = () => run(() => {
    const svg = document.querySelector('.canvas-stage svg');
    if (!svg) return { ok: false, err: 'no svg' };
    const gs = [...svg.querySelectorAll('g[data-wall]')];
    const len = (g) => {
      const l = g.querySelector('line');
      if (!l) return -1;
      return Math.round(Math.hypot(+l.getAttribute('x2') - +l.getAttribute('x1'), +l.getAttribute('y2') - +l.getAttribute('y1')));
    };
    return {
      ok: true,
      ids: gs.map((g) => g.getAttribute('data-wall')),
      lens: gs.map(len),
      caps: svg.querySelectorAll('[data-joint-caps]').length,
      tmarks: [...svg.querySelectorAll('g[data-tjoint] [data-tmark]')].map((m) => ({
        d1: +m.getAttribute('data-d1'), d2: +m.getAttribute('data-d2'),
      })),
    };
  });

  /* 平面图 mm 坐标 → 视口像素坐标（经 CTM，考虑 zoom 与保持比例） */
  const toScreen = (mx, my) => run(([x, y]) => {
    const svg = document.querySelector('.canvas-stage svg');
    if (!svg) return { ok: false, err: 'no svg' };
    const p = svg.createSVGPoint();
    p.x = x; p.y = y;
    const q = p.matrixTransform(svg.getScreenCTM());
    return { ok: true, x: q.x, y: q.y };
  }, [mx, my]);

  /* 搭一个 L 型（w1 水平 3000，w2 从 w1 终点向上 2400，墙厚 120） */
  const setupL = () => run(() => {
    const s = window.__design;
    const r = s.room;
    r.walls.splice(1);
    const w1 = r.walls[0];
    Object.assign(w1, { x: 0, y: 0, length: 3000, angle: 0, thickness: 120, height: 2600 });
    const w2 = JSON.parse(JSON.stringify(w1));
    Object.assign(w2, { id: 'w2', name: '墙 B', x: 3000, y: 0, length: 2400, angle: 90 });
    r.walls.push(w2);
    r.activeWallIdx = 0;
    r.w = 3000; r.h = 2600;
    r.cabinets = []; r.blocks = [];
    s.setWallDraw(false);
    s.setSelection({ type: 'wall' });
    s.viewMode = '2d';
    s.setCanvasMode('floorplan');
    return { ok: true, n: r.walls.length };
  });

  /* ================= G1 边缘贴合（墙长口径） ================= */
  const g1 = await setupL();
  ok('G1.0 搭出 L 型两面墙（120 墙厚，3000 / 2400）', gOk(g1) && g1.n === 2, gErr(g1) || show(g1));
  await page.waitForTimeout(700);

  const g1b = await wallLens();
  ok('G1.1 水平墙绘制长度 3060（v3.9 延展宿主墙厚/2 = 60）',
    gOk(g1b) && near(g1b.lens[0], 3060), gErr(g1b) || show(g1b && g1b.lens));
  ok('G1.2 竖墙绘制长度 2460（同样延展 60）',
    gOk(g1b) && near(g1b.lens[1], 2460), gErr(g1b) || show(g1b && g1b.lens));
  ok('G1.3 墙柱已下线（2D 无 data-joint-caps）', gOk(g1b) && g1b.caps === 0, show(g1b && g1b.caps));

  const g1c = await run(() => {
    const r = window.__design.room;
    return { ok: true, lens: r.walls.map((w) => Math.round(w.length)), th: r.walls.map((w) => w.thickness) };
  });
  ok('G1.4 数据层 wall.length 仍是输入长度（3000 / 2400，不裁）',
    gOk(g1c) && g1c.lens[0] === 3000 && g1c.lens[1] === 2400, show(g1c));

  /* ================= G2 从墙上任意位置拉出新墙（T 型） ================= */
  const g2a = await run(() => {
    const s = window.__design;
    s.setWallDraw(true);
    return { ok: true, on: s.wallDraw };
  });
  ok('G2.1 画墙模式可开启', gOk(g2a) && g2a.on === true, gErr(g2a) || show(g2a));
  await page.waitForTimeout(250);

  const pa = await toScreen(1500, 8);
  const pb = await toScreen(1500, 900);
  const pMid = await toScreen(1500, 450);
  await page.mouse.move(pa.x, pa.y);
  await page.mouse.down();
  await page.mouse.move(pMid.x, pMid.y, { steps: 6 });
  await page.mouse.move(pb.x, pb.y, { steps: 8 });
  await page.waitForTimeout(150);

  const g2b = await run(() => {
    const svg = document.querySelector('.canvas-stage svg');
    const df = svg && svg.querySelector('[data-wall-draft]');
    return {
      ok: !!df,
      tmarks: df ? df.querySelectorAll('[data-tmark]').length : -1,
      d1: df && df.querySelector('[data-tmark]') ? +df.querySelector('[data-tmark]').getAttribute('data-d1') : null,
      d2: df && df.querySelector('[data-tmark]') ? +df.querySelector('[data-tmark]').getAttribute('data-d2') : null,
    };
  });
  ok('G2.2 拖拽中显示画墙草稿', gOk(g2b), gErr(g2b) || show(g2b));
  ok('G2.3 草稿吸附到宿主墙中段并显示「到两边距离 1500 / 1500」',
    gOk(g2b) && g2b.tmarks === 1 && g2b.d1 === 1500 && g2b.d2 === 1500, show(g2b));

  await page.mouse.up();
  await page.waitForTimeout(600);
  const g2c = await run(() => {
    const r = window.__design.room;
    const w = r.walls[r.walls.length - 1];
    return {
      ok: true, n: r.walls.length,
      seg: { x: w.x, y: w.y, len: Math.round(w.length), ang: w.angle },
      draw: window.__design.wallDraw,
    };
  });
  ok('G2.4 松手落墙：新墙起点精确落在宿主墙中线（1500, 0）',
    gOk(g2c) && g2c.n === 3 && g2c.seg.x === 1500 && g2c.seg.y === 0, gErr(g2c) || show(g2c));
  ok('G2.5 新墙长 900、角度 90°，画墙模式保持开启',
    gOk(g2c) && g2c.seg.len === 900 && g2c.seg.ang === 90 && g2c.draw === true, show(g2c && g2c.seg));
  await page.waitForTimeout(400);

  const g2d = await wallLens();
  ok('G2.6 宿主墙不裁（3060），T 墙延展 60（900 → 960，端面贴到宿主外表面）',
    gOk(g2d) && near(g2d.lens[0], 3060) && near(g2d.lens[2], 960), gErr(g2d) || show(g2d && g2d.lens));
  ok('G2.7 落墙后平面图留着 T 型接头标注（1500 / 1500）',
    gOk(g2d) && g2d.tmarks.length === 1 && g2d.tmarks[0].d1 === 1500 && g2d.tmarks[0].d2 === 1500,
    show(g2d && g2d.tmarks));

  /* ================= G3 从外部画一面墙接到任意位置 ================= */
  const pc = await toScreen(2400, 2600);
  const pd = await toScreen(3020, 1200);
  await page.mouse.move(pc.x, pc.y);
  await page.mouse.down();
  await page.mouse.move(pd.x, pd.y, { steps: 10 });
  await page.waitForTimeout(150);
  const g3a = await run(() => {
    const svg = document.querySelector('.canvas-stage svg');
    const df = svg && svg.querySelector('[data-wall-draft]');
    const m = df && df.querySelector('[data-tmark]');
    return { ok: !!df, d1: m ? +m.getAttribute('data-d1') : null, d2: m ? +m.getAttribute('data-d2') : null };
  });
  ok('G3.1 空白起笔、终点吸附到竖墙中段 → 显示 1200 / 1200',
    gOk(g3a) && g3a.d1 === 1200 && g3a.d2 === 1200, gErr(g3a) || show(g3a));

  await page.mouse.up();
  await page.waitForTimeout(600);
  const g3b = await run(() => {
    const r = window.__design.room;
    const w = r.walls[r.walls.length - 1];
    const ex = Math.round(w.x + w.length * Math.cos((w.angle * Math.PI) / 180));
    const ey = Math.round(w.y + w.length * Math.sin((w.angle * Math.PI) / 180));
    return { ok: true, n: r.walls.length, end: { x: ex, y: ey }, start: { x: w.x, y: w.y } };
  });
  ok('G3.2 外部画过来的墙终点精确落在竖墙中线（3000, 1200）',
    gOk(g3b) && g3b.n === 4 && near(g3b.end.x, 3000, 2) && near(g3b.end.y, 1200, 2), gErr(g3b) || show(g3b));
  await page.waitForTimeout(400);
  const g3c = await wallLens();
  ok('G3.3 平面图同时存在两个 T 型接头标注',
    gOk(g3c) && g3c.tmarks.length === 2, show(g3c && g3c.tmarks));

  /* 退出画墙，避免后续点击变成画墙 */
  await run(() => { window.__design.setWallDraw(false); return { ok: true }; });
  await page.waitForTimeout(300);

  /* ================= G4 拖端点也能吸到墙中段 ================= */
  const g4a = await run(() => {
    const s = window.__design;
    const r = s.room;
    /* 只留 w1 + 一面自由墙 w4（起点在空白） */
    r.walls.splice(1);
    s.setSelection({ type: 'wall', wallId: 'w1' });
    const seg = s.addWallDrawn({ x1: 600, y1: 1800, x2: 600, y2: 2600 });
    s.setSelection({ type: 'wall', wallId: seg.id });
    return { ok: true, n: r.walls.length, id: seg.id };
  });
  ok('G4.0 准备一面悬空墙（起点在空白）', gOk(g4a) && g4a.n === 2, gErr(g4a) || show(g4a));
  await page.waitForTimeout(500);
  const g4b = await run(([id]) => {
    const s = window.__design;
    const seg = s.room.walls.find((w) => w.id === id);
    /* 把「起点」拖到 w1 中线上（x=2100，y 距离中线 80mm → 吸附范围内） */
    s.commit();
    s.moveWallEndpoint(id, 'start', { x: 2100, y: 80 }, { noCommit: true });
    return {
      ok: true,
      x: seg.x, y: seg.y, ang: seg.angle, len: Math.round(seg.length),
      endX: Math.round(seg.x + seg.length * Math.cos((seg.angle * Math.PI) / 180)),
      endY: Math.round(seg.y + seg.length * Math.sin((seg.angle * Math.PI) / 180)),
    };
  }, [g4a.id]);
  ok('G4.1 拖起点靠近墙中线 → 精确吸附到中线（y=0）',
    gOk(g4b) && g4b.y === 0 && g4b.x === 2100, gErr(g4b) || show(g4b));
  ok('G4.2 吸附后终点位置不变（只改起点侧）',
    gOk(g4b) && g4b.endX === 600 && g4b.endY === 2600, show(g4b));
  await page.waitForTimeout(400);
  const g4c = await wallLens();
  ok('G4.3 拖出来的 T 接头同样标注 2100 / 900',
    gOk(g4c) && g4c.tmarks.length === 1 && g4c.tmarks[0].d1 === 2100 && g4c.tmarks[0].d2 === 900,
    show(g4c && g4c.tmarks));

  /* ================= G5 移动宿主墙：依附墙不动（当前口径） ================= */
  const g5a = await run(([id]) => {
    const s = window.__design;
    const before = s.room.walls.find((w) => w.id === id);
    const b = { x: before.x, y: before.y };
    s.moveWall('w1', { x: 0, y: 300 }, { noCommit: true });
    const after = s.room.walls.find((w) => w.id === id);
    const w1 = s.room.walls.find((w) => w.id === 'w1');
    return { ok: true, b, host: { x: w1.x, y: w1.y }, child: { x: after.x, y: after.y } };
  }, [g4a.id]);
  ok('G5.1 拖动宿主墙只动它自己（各墙独立，接头靠坐标重合，拖远了自然断开）',
    gOk(g5a) && near(g5a.host.y, 300) && near(g5a.child.y, g5a.b.y), gErr(g5a) || show(g5a));
  await page.waitForTimeout(400);
  await run(() => {
    const s = window.__design;
    s.moveWall('w1', { x: 0, y: 0 }, { noCommit: true });
    return { ok: true };
  });
  await page.waitForTimeout(300);

  /* ================= G6 3D：整段墙 + 无墙柱 ================= */
  const g6a = await run(() => {
    window.__design.viewMode = '3d';
    return { ok: true };
  });
  let ready = true;
  try {
    await page.waitForFunction(() => window.__three && window.__three.isReady(), null, { timeout: 25000 });
  } catch (e) {
    ready = false;
  }
  await page.waitForTimeout(2600);
  ok('G6.1 3D 场景就绪（多墙 + T 接头不炸）', gOk(g6a) && ready);

  const g6b = await run(() => {
    if (!window.__three || !window.__three.debug) return { ok: false, err: 'no __three' };
    const d = window.__three.debug();
    return { ok: true, joints: d.jointMeshes, walls: d.wallMeshes, groups: d.wallGroups };
  });
  ok('G6.2 3D 无墙柱网格（jointMeshes = 0）', gOk(g6b) && g6b.joints === 0, gErr(g6b) || show(g6b));
  ok('G6.3 3D 每面墙一块实体（墙数 = 2）', gOk(g6b) && g6b.walls === 2, show(g6b));

  const g6c = await run(() => {
    const s = window.__design;
    const r = s.room;
    r.walls.forEach((w) => { if (w.id === 'w1') { w.length = 3000; } });
    return { ok: true };
  });
  await page.waitForTimeout(500);

  /* ================= G7 收尾 ================= */
  await page.waitForTimeout(400);
  const bad = errs.filter((e) => !/favicon/i.test(e));
  ok('G7.1 全程零 pageerror', bad.length === 0, bad.slice(0, 3).join(' / '));
  return log;
}
