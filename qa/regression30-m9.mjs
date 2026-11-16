/* =============================================================
 * M9 回归：M4 交付闭环（T4.1 转角吸附/干涉 + T4.2 方案包 + T4.3 面积口径）
 *
 * 本轮把「搭得出来」收口成「交得出去」：
 *   T4.3 投影面积 = 同一面墙矩形/轮廓并集；多墙 = 各墙分别并集后**相加**
 *        （跨墙合并区间会把两面墙同位置的柜子误算成一个）
 *        旋转柜沿墙跨度 = footprint 的 u 跨度（90° 时 = 进深），不再是 cb.w
 *        新增「占地」= 平面 footprint 并集（outlineUnionArea）
 *   T4.2 方案包 = 平面布置图 + 每面墙**按正面/背面拆分**的展开立面 + 参数表（含旋转/圆角）
 *   T4.1 平面拖动吸附墙端/邻柜边缘；跨墙穿模检测（只报告，不改数据）
 *
 * 运行：node qa/_runner.mjs qa/regression30-m9.mjs
 * ============================================================= */
async (page) => {
  const BASE = process.env.QA_BASE || 'http://127.0.0.1:5183';
  const log = [];
  const ok = (m, c, d) => log.push(`${c ? 'PASS' : 'FAIL'} | ${m}${d ? ' | ' + d : ''}`);
  const near = (a, b, tol = 0.02) => Number.isFinite(a) && Math.abs(a - b) <= tol;
  const gOk = (g) => !!(g && g.ok && !g.err);
  const gErr = (g) => (g && g.err ? String(g.err).slice(0, 240) : '');
  const run = (fn, a) => page.evaluate(fn, a).catch((e) => ({ ok: false, err: String(e).slice(0, 300) }));

  await page.goto(BASE + '/?fresh=1', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__design, null, { timeout: 20000 });
  await page.waitForTimeout(700);

  /* ================= G1 面积口径（T4.3） ================= */
  const g1 = await run(async () => {
    const s = window.__design;
    const r = s.room;
    r.walls.splice(1);
    Object.assign(r.walls[0], { x: 0, y: 0, length: 3200, angle: 0, thickness: 120, height: 2700, name: '墙 A' });
    const w2 = JSON.parse(JSON.stringify(r.walls[0]));
    Object.assign(w2, { id: 'w2', name: '墙 B', x: 3200, y: 0, length: 2400, angle: 90 });
    r.walls.push(w2);
    r.activeWallIdx = 0; r.w = 3200; r.h = 2700;
    r.cabinets.splice(0);
    s.setWallDraw(false);
    s.viewMode = '2d'; s.setCanvasMode('floorplan');
    const base = s.createCabinetFromPreset(0);
    const mk = (o) => {
      const c = JSON.parse(JSON.stringify(base));
      Object.assign(c, o);
      c.cornerR = o.cornerR || { tl: 0, tr: 0, br: 0, bl: 0 };
      c.outline = null;
      r.cabinets.push(c);
      return c;
    };
    r.cabinets.splice(0);
    const A = mk({ id: 'cbA', name: '主柜', wallId: 'w1', x: 0, y: 300, w: 1800, h: 2400, d: 600, side: 1, rotation: 0 });
    const partsNS = await import('/src/core/parts.js');

    /* 1) 旋转感知 */
    const rot0 = partsNS.cabinetFacadeRect(A);
    A.rotation = 90;
    const rot90 = partsNS.cabinetFacadeRect(A);
    A.rotation = 0;

    /* 2) 单墙并集 / 重叠 */
    const oneWall = partsNS.wallProjectionArea({ cabinets: [A] });
    A.rotation = 90;
    const rotArea = partsNS.wallProjectionArea({ cabinets: [A] });
    A.rotation = 0;

    /* 3) 多墙：两面墙各一柜，跨墙不合并 */
    const B = mk({ id: 'cbB', name: '背柜', wallId: 'w2', x: 0, y: 300, w: 1800, h: 2400, d: 600, side: 1, rotation: 0 });
    const twoWall = partsNS.cabinetFootprintArea(r);
    const together = partsNS.wallProjectionArea({ cabinets: r.cabinets });
    const activeOnly = partsNS.cabinetFootprintArea(s.wall);   // 合成视图 = 只有活动墙

    /* 4) 占地（平面轮廓并集） */
    const plan = partsNS.roomPlanFootprintArea(r);

    return {
      ok: true,
      span0: rot0.x2 - rot0.x1, span90: rot90.x2 - rot90.x1,
      oneWall, rotArea, twoWall, together, activeOnly, plan,
      ids: r.cabinets.map((c) => c.id),
    };
  });
  ok('G1.0 搭出 L 型两面墙 + 两柜', gOk(g1), gErr(g1));
  ok('G1.1 rotation=0 投影矩形跨度 = 柜宽 1800', near(g1.span0, 1800), `span=${g1.span0}`);
  ok('G1.2 rotation=90 投影跨度变成进深 600（旋转感知）', near(g1.span90, 600), `span=${g1.span90}`);
  ok('G1.3 单柜投影面积 = 1.8 × 2.4 = 4.32 ㎡', near(g1.oneWall, 4.32), `${g1.oneWall}`);
  ok('G1.4 旋转柜按进深算投影（0.6 × 2.4 = 1.44 ㎡）', near(g1.rotArea, 1.44), `${g1.rotArea}`);
  ok('G1.5 多墙投影 = 各墙并集相加（2 × 4.32 = 8.64 ㎡）', near(g1.twoWall, 8.64), `${g1.twoWall}`);
  ok('G1.6 对照：跨墙合并区间会误算成 4.32 ㎡（本轮修正的 bug）',
    near(g1.together, 4.32) && g1.twoWall > g1.together + 1, `together=${g1.together}`);
  ok('G1.7 合成视图 store.wall 只含活动墙（4.32 ㎡）', near(g1.activeOnly, 4.32), `${g1.activeOnly}`);
  ok('G1.8 占地（平面轮廓并集）= 2 × 1.08 = 2.16 ㎡ < 投影 8.64 ㎡',
    near(g1.plan, 2.16) && g1.plan < g1.twoWall, `plan=${g1.plan}`);

  /* ================= G2 状态栏 / 报价弹窗口径 ================= */
  await page.waitForTimeout(400);
  const g2 = await run(() => {
    const txt = document.querySelector('.statusbar') ? document.querySelector('.statusbar').textContent : '';
    const m = /投影面积 ([\d.]+) ㎡/.exec(txt);
    return { ok: true, txt, area: m ? Number(m[1]) : null };
  });
  ok('G2.1 状态栏投影面积 = 整个空间（多墙合计 8.64 ㎡）', near(g2.area, 8.64), `area=${g2.area}`);

  const g2b = await run(async () => {
    const s = window.__design;
    s.quoteVisible = true;
    await new Promise((r) => setTimeout(r, 400));
    const txt = document.body.textContent || '';
    s.quoteVisible = false;
    return { ok: true, hasPlan: txt.includes('占地（平面轮廓并集）') || txt.includes('占地'), hasProj: txt.includes('折合投影') };
  });
  ok('G2.2 报价弹窗新增「占地」指标（与投影并列）', gOk(g2b) && g2b.hasPlan && g2b.hasProj, gErr(g2b) || JSON.stringify(g2b));

  /* ================= G3 转角吸附（T4.1） ================= */
  const g3 = await run(async () => {
    const { snapPlanX } = await import('/src/core/planGeom.js');
    const s = window.__design;
    const r = s.room;
    const A = r.cabinets.find((c) => c.id === 'cbA');
    const B = r.cabinets.find((c) => c.id === 'cbB');

    /* a) 距墙起点 30mm → 吸到 0 */
    const a = snapPlanX(r.walls, r.cabinets, A, 30);
    /* b) 距墙末端（3200-1800=1400）30mm → 吸到 1400 */
    const b = snapPlanX(r.walls, r.cabinets, A, 1370);
    /* c) 邻柜边缘：B 在墙 B(x=0)，把 A 拖到 1900 附近不该吸 */
    const c = snapPlanX(r.walls, r.cabinets, A, 1900);
    /* d) 同面邻柜：在墙 A 上再放一柜 x=1800，拖 A 到 1770 → 吸到 A 的右边缘贴住邻柜左边缘（1800-span=0 不是；应吸到 1800） */
    const twin = JSON.parse(JSON.stringify(A));
    Object.assign(twin, { id: 'cbT', x: 1800, w: 900, d: 600, rotation: 0, side: 1, wallId: 'w1' });
    r.cabinets.push(twin);
    const d = snapPlanX(r.walls, r.cabinets, A, 1770);
    const e = snapPlanX(r.walls, r.cabinets, A, 2650);      // 拖到邻柜右侧 → 吸到 1800+900=2700
    r.cabinets.pop();

    /* f) 实际拖动：默认吸附 vs noSnap 精确 */
    s.moveCabinetInPlan(A.id, { x: 25 });                    // 吸到 0
    const moved = A.x;
    const snapInfo = s.planSnap ? s.planSnap.kind : null;
    s.moveCabinetInPlan(A.id, { x: 25 }, { noSnap: true });
    const exact = A.x;
    s.moveCabinetInPlan(A.id, { x: 0 }, { noSnap: true });

    return {
      ok: true,
      a: { x: a.x, hit: a.hit }, b: { x: b.x, hit: b.hit },
      c: { x: c.x, hit: c.hit }, d: { x: d.x, hit: d.hit }, e: { x: e.x, hit: e.hit },
      moved, snapInfo, exact, spanB: B.w,
    };
  });
  ok('G3.0 吸附函数可用', gOk(g3), gErr(g3));
  ok('G3.1 距墙起点 30mm → 吸附到 0（wallStart）', g3.a && g3.a.x === 0 && g3.a.hit === 'wallStart', JSON.stringify(g3.a));
  ok('G3.2 距墙末端 30mm → 吸附到 1400（wallEnd）', g3.b && g3.b.x === 1400 && g3.b.hit === 'wallEnd', JSON.stringify(g3.b));
  ok('G3.3 远离吸附点（1900）不吸附', g3.c && g3.c.x === 1900 && g3.c.hit === null, JSON.stringify(g3.c));
  ok('G3.4 靠近同面邻柜左边缘 → 吸附贴住（x=1800）', g3.d && g3.d.x === 1800, JSON.stringify(g3.d));
  ok('G3.5 拖到邻柜右侧 → 吸附到邻柜右边缘（x=2700）', g3.e && g3.e.x === 2700 && g3.e.hit === 'cabinet', JSON.stringify(g3.e));
  ok('G3.6 moveCabinetInPlan 默认吸附（25 → 0）并记录 planSnap', g3.moved === 0 && g3.snapInfo === 'wallStart',
    `moved=${g3.moved} snap=${g3.snapInfo}`);
  ok('G3.7 noSnap=true 时精确落位（25 不被吸走）', g3.exact === 25, `exact=${g3.exact}`);

  /* ================= G4 转角 L 型贴合 + 干涉检测 ================= */
  const g4 = await run(async () => {
    const { roomInterferences } = await import('/src/core/planGeom.js');
    const s = window.__design;
    const r = s.room;
    const A = r.cabinets.find((c) => c.id === 'cbA');
    const B = r.cabinets.find((c) => c.id === 'cbB');
    /* L 型：A 贴墙 A 末端（3200-1800=1400），B 贴墙 B 起点（0） */
    s.moveCabinetInPlan(A.id, { wallId: 'w1', x: 1385, side: 1 });
    s.moveCabinetInPlan(B.id, { wallId: 'w2', x: 20, side: 1 });
    const aligned = { ax: A.x, bx: B.x };
    /* 两个 600 深的直柜各自占到墙角 → 转角那块 600×600 是双方都伸进去的死角，
     * 这正是「必须用转角柜 / 现场收口」的场景 —— 工具要做的是**报出来**，不是静默叠着。 */
    const corner = roomInterferences(r);
    /* 让 A 退到 600（贴住 B 的前沿外 140mm）→ 转角不再互相侵占，干涉清零 */
    s.moveCabinetInPlan(A.id, { wallId: 'w1', x: 600 }, { noSnap: true });
    const cleared = roomInterferences(r);
    /* 严重重叠：把 B 换成 1200 深，再让 A 回到墙角 → 重叠面积翻倍（0.72 ㎡） */
    const before = { d: B.d };
    B.d = 1200;
    s.moveCabinetInPlan(A.id, { wallId: 'w1', x: 1400 }, { noSnap: true });
    const dirty = roomInterferences(r);
    B.d = before.d;
    /* 同墙重叠：复制 A 完全叠上去 → sameFace（吊柜压立柜，属正常做法） */
    s.moveCabinetInPlan(A.id, { wallId: 'w1', x: 1400 }, { noSnap: true });
    const twin = JSON.parse(JSON.stringify(A));
    twin.id = 'cbT2'; twin.x = A.x; twin.side = A.side; twin.wallId = A.wallId;
    r.cabinets.push(twin);
    const same = roomInterferences(r);
    r.cabinets.pop();
    return { ok: true, aligned, corner, cleared, dirty, same };
  });
  ok('G4.0 干涉检测可用', gOk(g4), gErr(g4));
  ok('G4.1 转角 L 型贴合：两柜都吸到墙角（1400 / 0）',
    g4.aligned && g4.aligned.ax === 1400 && g4.aligned.bx === 0, JSON.stringify(g4.aligned));
  ok('G4.2 转角各占 600 深 → 报 0.36 ㎡ 跨面重叠（该用转角柜/收口）',
    g4.corner && g4.corner.some((x) => x.kind === 'crossFace' && Math.abs(x.area - 0.36) < 0.02),
    JSON.stringify(g4.corner));
  ok('G4.3 一方退让一个柜深后 → 跨面干涉清零',
    g4.cleared && g4.cleared.filter((x) => x.kind === 'crossFace').length === 0,
    JSON.stringify(g4.cleared));
  ok('G4.4 深柜（1200）时重叠面积翻倍（>0.36 ㎡）',
    g4.dirty && g4.dirty.some((x) => x.kind === 'crossFace' && x.area > 0.36), JSON.stringify(g4.dirty));
  ok('G4.5 同墙同面完全重叠 → sameFace（不当作穿模）',
    g4.same && g4.same.some((x) => x.kind === 'sameFace'), JSON.stringify(g4.same));

  /* ================= G5 方案包交付结构（T4.2） ================= */
  const g5 = await run(async () => {
    const { buildDesignerPackHTML } = await import('/src/core/designerPack.js');
    const { cabinetTagMap, wallFaceViews } = await import('/src/core/exporters.js');
    const s = window.__design;
    /* 补一个背面的柜，验证 side=-1 单独出图 */
    const r = s.room;
    const A = r.cabinets[0];
    const back = JSON.parse(JSON.stringify(A));
    Object.assign(back, { id: 'cbBack', name: '背柜', wallId: 'w2', x: 0, side: -1, w: 900, rotation: 0, cornerR: { tl: 0, tr: 0, br: 0, bl: 0 }, outline: null });
    r.cabinets.push(back);
    const tags = cabinetTagMap(r);
    const faces = wallFaceViews(r).map((f) => ({ wall: f.wallId, side: f.side, n: f.cabinets.length, name: f.wall.name }));
    const { html } = await buildDesignerPackHTML(s, { scale: 1 });
    return {
      ok: true, html, faces,
      tags: [...tags.entries()],
      hasPlan: html.includes('平面布置图'),
      hasBackFace: html.includes('背面（墙另一侧）'),
      hasFrontFace: html.includes('正面（室内侧）'),
      hasPlanSvgTag: /平面布置图<\/text>/.test(html),
      hasRotCol: html.includes('平面轮廓'),
      hasWhereCol: html.includes('所在墙面'),
      hasPlanArea: html.includes('占地（平面并集）'),
      selfContained: !/src=["']https?:/.test(html) && !/href=["']https?:/.test(html),
      gTagsInPlan: (html.match(/<text[^>]*font-weight="700">G\d</g) || []).length,
    };
  });
  ok('G5.0 方案包生成成功', gOk(g5), gErr(g5));
  ok('G5.1 含平面布置图（矢量图签）', g5.hasPlan && g5.hasPlanSvgTag);
  ok('G5.2 一面墙两个面 → 正/背面各出一张展开立面', g5.hasFrontFace && g5.hasBackFace
    && g5.faces.filter((f) => f.side === 1).length >= 1 && g5.faces.filter((f) => f.side === -1).length >= 1,
    JSON.stringify(g5.faces));
  ok('G5.3 参数表新增「所在墙面 / 平面轮廓」列', g5.hasWhereCol && g5.hasRotCol);
  ok('G5.4 汇总新增「占地（平面并集）」', g5.hasPlanArea);
  ok('G5.5 方案包零外部引用（自包含）', g5.selfContained);
  ok('G5.6 平面图里柜编号数量 = 柜体数量', g5.gTagsInPlan === g5.tags.length,
    `tags=${g5.gTagsInPlan} cabs=${g5.tags.length}`);
  ok('G5.7 编号连续 G1..Gn 且唯一',
    g5.tags.every(([, t], i) => t === 'G' + (i + 1)) && new Set(g5.tags.map((x) => x[1])).size === g5.tags.length,
    JSON.stringify(g5.tags.map((x) => x[1])));

  /* ================= G6 单墙房间零回归（面积口径护栏） ================= */
  const g6 = await run(async () => {
    const { cabinetFootprintArea, wallProjectionArea } = await import('/src/core/parts.js');
    const s = window.__design;
    s.addCanvas();
    await new Promise((r) => setTimeout(r, 200));
    const room = s.room;
    const wall = room.walls[0];
    Object.assign(wall, { length: 3000, height: 2800, x: 0, y: 0, angle: 0 });
    room.w = 3000; room.h = 2800;
    room.cabinets.splice(0);
    const base = s.createCabinetFromPreset(0);
    base.wallId = wall.id;
    const single = cabinetFootprintArea(room);
    const twin = JSON.parse(JSON.stringify(base));
    twin.id = 'cbDup';
    room.cabinets.push(twin);
    const dup = cabinetFootprintArea(room);
    room.cabinets.pop();
    return {
      ok: true, single, dup,
      same: Math.abs(single - wallProjectionArea({ cabinets: room.cabinets })) < 0.001,
      wallArea: (wall.length * wall.height) / 1000000,
      walls: (room.walls || []).length,
    };
  });
  ok('G6.0 单墙房间可建', gOk(g6), gErr(g6));
  ok('G6.1 单墙房间：cabinetFootprintArea = 单墙并集（口径未变）', g6.same);
  ok('G6.2 完全重叠柜不重复计面积', near(g6.dup, g6.single), `single=${g6.single} dup=${g6.dup}`);
  ok('G6.3 投影面积 ≤ 墙面积（不会出现「墙 11㎡ 柜 24㎡」）',
    g6.single > 0 && g6.single <= g6.wallArea, `proj=${g6.single} wall=${g6.wallArea}`);

  return log;
}
