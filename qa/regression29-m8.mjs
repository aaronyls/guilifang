/* =============================================================
 * M8 回归：墙体接头「端面贴到对方侧面」+ 接墙时角度吸附（v3.9）
 *
 * 用户 2026-11-16 第二次实测：
 *   #1 两面墙相交应该是「一堵墙的侧边一面贴合在另一堵墙上」，
 *      不能只是「换一条边相交」—— 角部不能有 t×t 的缺口。
 *   #2 接墙时要有角度吸附（90° / 180°），否则手拖永远是歪的。
 *
 * 口径：
 *   - wall.length = 含相交位置的输入长度（量到对方中心线）
 *   - 绘制/建模时搭接方**向外延展「宿主墙厚/2」（2D）/「宿主墙厚」（3D）**
 *     → 端面正好落在宿主墙的外表面上；宿主墙不动
 *
 * 运行：node qa/_runner.mjs qa/regression29-m8.mjs
 *       （dev server 默认 5183，可用 QA_BASE 覆盖）
 * ============================================================= */
async (page) => {
  const BASE = process.env.QA_BASE || 'http://127.0.0.1:5183';
  const log = [];
  const ok = (m, c, d) => log.push(`${c ? 'PASS' : 'FAIL'} | ${m}${d ? ' | ' + d : ''}`);
  const show = (v) => (v === undefined ? '' : JSON.stringify(v));
  const near = (a, b, tol = 2) => Number.isFinite(a) && Math.abs(a - b) <= tol;
  const gOk = (g) => !!(g && g.ok && !g.err);
  const gErr = (g) => (g && g.err ? String(g.err).slice(0, 220) : '');
  const run = (fn, a) => page.evaluate(fn, a).catch((e) => ({ ok: false, err: String(e).slice(0, 300) }));

  await page.goto(BASE + '/?fresh=1', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__design, null, { timeout: 20000 });
  await page.waitForTimeout(800);

  /* ================= G1 2D：L 角端面贴合 ================= */
  const g1a = await run(() => {
    const s = window.__design;
    const r = s.room;
    r.walls.splice(1);
    const w1 = r.walls[0];
    Object.assign(w1, { x: 0, y: 0, length: 3000, angle: 0, thickness: 120, height: 2600 });
    const w2 = JSON.parse(JSON.stringify(w1));
    Object.assign(w2, { id: 'w2', name: '墙 B', x: 3000, y: 0, length: 2000, angle: 90 });
    r.walls.push(w2);
    r.activeWallIdx = 0; r.w = 3000; r.h = 2600;
    s.setWallDraw(false);
    s.setSelection({ type: 'wall' });
    s.viewMode = '2d'; s.setCanvasMode('floorplan');
    return { ok: true, n: r.walls.length };
  });
  ok('G1.0 搭出 L 型两面墙（3000 × 2000，厚 120）', gOk(g1a), gErr(g1a));
  await page.waitForTimeout(800);

  const g1b = await run(() => {
    const svg = document.querySelector('.canvas-stage svg');
    const gs = [...svg.querySelectorAll('g[data-wall]')];
    const seg = (g) => {
      const l = g.querySelector('line');
      return {
        x1: +l.getAttribute('x1'), y1: +l.getAttribute('y1'),
        x2: +l.getAttribute('x2'), y2: +l.getAttribute('y2'),
        len: Math.round(Math.hypot(+l.getAttribute('x2') - +l.getAttribute('x1'), +l.getAttribute('y2') - +l.getAttribute('y1'))),
        w: +l.getAttribute('stroke-width'),
      };
    };
    return { ok: true, w1: seg(gs[0]), w2: seg(gs[1]), n: gs.length };
  });
  ok('G1.1 水平墙绘制到 3060（3000 + 宿主墙厚/2 = 60）',
    gOk(g1b) && g1b.n === 2 && g1b.w1.len === 3060, gErr(g1b) || show(g1b && g1b.w1));
  ok('G1.2 竖墙绘制 2060，起点退到 -60（端面贴在水平墙外表面）',
    gOk(g1b) && g1b.w2.len === 2060 && near(g1b.w2.y1, -60), show(g1b && g1b.w2));
  ok('G1.3 两墙墙厚都是 120（带子宽度不变）',
    gOk(g1b) && near(g1b.w1.w, 120) && near(g1b.w2.w, 120), show(g1b && [g1b.w1.w, g1b.w2.w]));
  /* 角部无缺口：外角点 (3060, -60) 同时属于两面墙的绘制矩形 */
  const g1c = await run(() => {
    const svg = document.querySelector('.canvas-stage svg');
    const gs = [...svg.querySelectorAll('g[data-wall]')];
    const band = (g) => {
      const l = g.querySelector('line');
      const x1 = +l.getAttribute('x1'); const y1 = +l.getAttribute('y1');
      const x2 = +l.getAttribute('x2'); const y2 = +l.getAttribute('y2');
      const t = +l.getAttribute('stroke-width') / 2;
      const horiz = Math.abs(y2 - y1) < 1;
      return horiz
        ? { x0: Math.min(x1, x2), x1: Math.max(x1, x2), y0: y1 - t, y1: y1 + t }
        : { x0: x1 - t, x1: x1 + t, y0: Math.min(y1, y2), y1: Math.max(y1, y2) };
    };
    const A = band(gs[0]); const B = band(gs[1]);
    const inside = (r, x, y) => x >= r.x0 - 0.5 && x <= r.x1 + 0.5 && y >= r.y0 - 0.5 && y <= r.y1 + 0.5;
    /* 角部矩形（中心线往外 60mm 见方）取 5×5 网格：v3.8 的「各缩回一半」在这里会留缺口 */
    let miss = 0;
    for (let i = 0; i < 5; i++) {
      for (let j = 0; j < 5; j++) {
        const x = 2958 + i * 25;   /* 2958 … 3058 */
        const y = -58 + j * 29;    /* -58 … 58 */
        if (!inside(A, x, y) && !inside(B, x, y)) miss++;
      }
    }
    return { ok: true, A, B, miss };
  });
  ok('G1.4 角部无缺口（中心线外 60mm 见方内 25 个采样点全被覆盖）',
    gOk(g1c) && g1c.miss === 0, show(g1c && { miss: g1c.miss, A: g1c.A, B: g1c.B }));

  /* ================= G2 2D：T 型接头 ================= */
  const g2a = await run(() => {
    const s = window.__design;
    const r = s.room;
    r.walls.splice(1);
    const w1 = r.walls[0];
    Object.assign(w1, { x: 0, y: 0, length: 4000, angle: 0, thickness: 120, height: 2600 });
    r.activeWallIdx = 0; r.w = 4000; r.h = 2600;
    s.addWallDrawn({ x1: 1600, y1: 0, x2: 1600, y2: 900 });
    s.setSelection({ type: 'wall', wallId: 'w1' });
    return { ok: true, n: r.walls.length, ids: r.walls.map((w) => w.id) };
  });
  ok('G2.0 宿主墙 4000 + 中段接一条 900 的墙', gOk(g2a) && g2a.n === 2, gErr(g2a) || show(g2a));
  await page.waitForTimeout(800);

  const g2b = await run(() => {
    const svg = document.querySelector('.canvas-stage svg');
    const gs = [...svg.querySelectorAll('g[data-wall]')];
    const seg = (g) => {
      const l = g.querySelector('line');
      return {
        x1: +l.getAttribute('x1'), y1: +l.getAttribute('y1'),
        x2: +l.getAttribute('x2'), y2: +l.getAttribute('y2'),
        len: Math.round(Math.hypot(+l.getAttribute('x2') - +l.getAttribute('x1'), +l.getAttribute('y2') - +l.getAttribute('y1'))),
      };
    };
    const marks = [...svg.querySelectorAll('[data-tmark]')].map((m) => ({
      d1: m.getAttribute('data-d1'), d2: m.getAttribute('data-d2'),
    }));
    return { ok: true, host: seg(gs[0]), t: seg(gs[1]), marks };
  });
  ok('G2.1 宿主墙不延展（仍 4000，贯穿墙保持整段）',
    gOk(g2b) && g2b.host.len === 4000, show(g2b && g2b.host));
  ok('G2.2 T 墙延展 60（900 → 960），起点退到 -60 贴到宿主外表面',
    gOk(g2b) && g2b.t.len === 960 && near(g2b.t.y1, -60), show(g2b && g2b.t));
  ok('G2.3 T 型仍标出到两边的距离 1600 / 2400',
    gOk(g2b) && g2b.marks.length === 1 && g2b.marks[0].d1 === '1600' && g2b.marks[0].d2 === '2400',
    show(g2b && g2b.marks));

  /* ================= G3 3D：墙身长度同步 ================= */
  const g3a = await run(() => {
    const s = window.__design;
    const r = s.room;
    r.walls.splice(1);
    const w1 = r.walls[0];
    Object.assign(w1, { x: 0, y: 0, length: 3000, angle: 0, thickness: 120, height: 2600 });
    const w2 = JSON.parse(JSON.stringify(w1));
    Object.assign(w2, { id: 'w2', name: '墙 B', x: 3000, y: 0, length: 2000, angle: 90 });
    r.walls.push(w2);
    r.activeWallIdx = 0; r.w = 3000; r.h = 2600;
    s.viewMode = '3d';
    return { ok: true };
  });
  ok('G3.0 切到 3D', gOk(g3a), gErr(g3a));
  await page.waitForFunction(() => window.__three && window.__three.isReady(), null, { timeout: 30000 });
  await page.waitForTimeout(2600);
  const g3b = await run(() => {
    const d = window.__three.debug();
    return { ok: true, frames: d.wallFrames };
  });
  const f1 = gOk(g3b) ? g3b.frames.find((f) => f.wallId === 'w1') : null;
  const f2 = gOk(g3b) ? g3b.frames.find((f) => f.wallId === 'w2') : null;
  /* 3D 墙身整个在中心线**一侧**（z ∈ [-t, 0]），所以要穿过相邻墙到达它的外表面
   * 得延展整厚 120（2D 的墙带以中心线对称，只需 60）。两者视觉等价：都是端头贴外表面。 */
  ok('G3.1 3D 水平墙身 = 3120（3000 + 宿主墙厚 120，穿到相邻墙外表面）',
    !!f1 && f1.len3d === 3120, show(f1));
  ok('G3.2 3D 竖墙身 = 2120', !!f2 && f2.len3d === 2120, show(f2));
  ok('G3.3 3D 墙厚仍是 120（墙身没变胖）',
    !!f1 && f1.thick3d === 120 && !!f2 && f2.thick3d === 120, show({ a: f1 && f1.thick3d, b: f2 && f2.thick3d }));
  ok('G3.4 数据层墙长仍是输入长度（3000 / 2000）',
    !!f1 && f1.wmm === 3000 && !!f2 && f2.wmm === 2000, show({ a: f1 && f1.wmm, b: f2 && f2.wmm }));

  /* ================= G4 角度吸附：接墙拉直 ================= */
  const g4a = await run(() => {
    const s = window.__design;
    const r = s.room;
    r.walls.splice(1);
    const w1 = r.walls[0];
    Object.assign(w1, { x: 0, y: 0, length: 4000, angle: 0, thickness: 120, height: 2600 });
    r.activeWallIdx = 0; r.w = 4000; r.h = 2600;
    s.addWallDrawn({ x1: 1206, y1: 3600, x2: 1206, y2: 2400 });
    const w2 = r.walls.find((w) => w.id === 'w2');
    /* 起点偏 6mm（模拟手拖），把它拖到宿主中线上：方向应被拉成精确 270° */
    Object.assign(w2, { angle: 90, length: 1200, x: 1206, y: 2400 });
    s.moveWallEndpoint('w2', 'start', { x: 1200, y: 5 }, { noCommit: true });
    return {
      ok: true, angle: w2.angle, len: w2.length,
      x: w2.x, y: w2.y,
      endX: Math.round(w2.x + w2.length * Math.cos((w2.angle * Math.PI) / 180)),
      endY: Math.round(w2.y + w2.length * Math.sin((w2.angle * Math.PI) / 180)),
    };
  });
  ok('G4.1 拖起点接墙 → 角度精确拉直到 90°', gOk(g4a) && g4a.angle === 90, gErr(g4a) || show(g4a));
  ok('G4.2 拉直后起点精确落在宿主中线上（y = 0）', gOk(g4a) && g4a.y === 0, show(g4a && g4a.y));

  const g4b = await run(() => {
    const s = window.__design;
    const r = s.room;
    const w3 = s.addWallDrawn({ x1: 3400, y1: 2600, x2: 3400, y2: 400 });
    const w2 = r.walls.find((w) => w.id === 'w2');
    /* 墙 B 放平歪 2.2°，终点拖到墙 C 上 */
    Object.assign(w2, { x: 1200, y: 1500, angle: 2.2, length: 2100 });
    s.moveWallEndpoint('w2', 'end', { x: 3400, y: 1530 }, { noCommit: true });
    return { ok: true, w3: w3 && w3.id, angle: w2.angle, len: w2.length, x: w2.x, y: w2.y };
  });
  ok('G4.3 拖终点接另一面竖墙 → 角度拉直到 0°（歪 2.2° 被纠正）',
    gOk(g4b) && g4b.angle === 0, gErr(g4b) || show(g4b));
  ok('G4.4 拉直后终点仍落在墙 C 中线上（x + len = 3400）',
    gOk(g4b) && near(g4b.x + g4b.len, 3400), show(g4b && { x: g4b.x, len: g4b.len }));

  const g4c = await run(() => {
    const s = window.__design;
    const r = s.room;
    /* 共线续接：墙 B 从左侧歪 0.6° 接向宿主起点，方向应被校准到精确 0° */
    r.walls.splice(2);
    const w2 = r.walls.find((w) => w.id === 'w2');
    Object.assign(w2, { x: -1500, y: 0, angle: 0.6, length: 1500 });
    s.moveWallEndpoint('w2', 'end', { x: 0, y: -6 }, { noCommit: true });
    return { ok: true, angle: w2.angle, len: w2.length, x: w2.x, y: w2.y };
  });
  /* 共线续接时方向与宿主平行，没有交点 → 只校准角度（端点保持吸附点） */
  ok('G4.5 共线续接到墙端点 → 角度校准到 0°（不是 0.6°）',
    gOk(g4c) && g4c.angle === 0, gErr(g4c) || show(g4c));

  /* ================= G5 画墙草稿也拉直 ================= */
  const g5a = await run(() => {
    const s = window.__design;
    const r = s.room;
    r.walls.splice(1);
    const w1 = r.walls[0];
    Object.assign(w1, { x: 0, y: 0, length: 4000, angle: 0, thickness: 120, height: 2600 });
    r.activeWallIdx = 0; r.w = 4000; r.h = 2600;
    s.viewMode = '2d'; s.setCanvasMode('floorplan');
    s.setWallDraw(true);
    s.setSelection({ type: 'wall' });
    return { ok: true, draw: s.wallDraw };
  });
  ok('G5.0 切回平面图并打开画墙模式', gOk(g5a) && g5a.draw === true, gErr(g5a) || show(g5a));
  await page.waitForTimeout(1200);

  const toScreen = (mx, my) => page.evaluate(([x, y]) => {
    const svg = document.querySelector('.canvas-stage svg');
    if (!svg) return { x: -1, y: -1 };
    const p = svg.createSVGPoint();
    p.x = x; p.y = y;
    const q = p.matrixTransform(svg.getScreenCTM());
    return { x: q.x, y: q.y };
  }, [mx, my]);

  /* 只有一面水平墙时取景很扁（viewBox 高约 ±510mm），起点必须落在 y∈[-500,500] 内 */
  const a1 = await toScreen(1900, 420);
  const b1 = await toScreen(1893, 8);
  await page.mouse.move(a1.x, a1.y);
  await page.mouse.down();
  await page.mouse.move(a1.x + 40, a1.y + 120, { steps: 5 });
  await page.mouse.move(b1.x, b1.y, { steps: 8 });
  await page.waitForTimeout(200);
  const g5b = await run(() => {
    const d = window.__design.planDraft;
    return { ok: true, draft: d && { x1: d.x1, y1: d.y1, x2: d.x2, y2: d.y2 } };
  });
  const angDraft = gOk(g5b) && g5b.draft
    ? Math.round((Math.atan2(g5b.draft.y2 - g5b.draft.y1, g5b.draft.x2 - g5b.draft.x1) * 180 / Math.PI) * 100) / 100
    : null;
  ok('G5.1 画墙草稿：终点落到另一面墙上时角度被拉直（0° / 90° 整角）',
    angDraft != null && (Math.abs(angDraft % 90) < 0.01 || Math.abs(Math.abs(angDraft % 90) - 90) < 0.01),
    show({ angDraft, draft: g5b && g5b.draft }));
  await page.mouse.up();
  await page.waitForTimeout(400);
  await run(() => { window.__design.setWallDraw(false); return 1; });

  const fails = log.filter((l) => l.startsWith('FAIL'));
  return log;
}
