/* =============================================================
 * R24 · 柜立方 M3 专项回归（多墙 3D + 异形柜挤出）  —— 约 46 条断言
 *
 * 覆盖 M3 口径：
 *  G1  单墙 3D 零变化：每面墙一个 group，单墙 group 为单位变换（identity）
 *  G2  多墙分组：L 型两面墙 → 2 个 group；90° 墙 rotY = −π/2、平移 = 墙段中心 − 空间锚点
 *  G3  柜体归属：各墙柜体挂在自己墙的 group 下，世界坐标贴各自墙面
 *  G4  相机取景：按整个空间包围盒居中 + 拉远（不再只框活动墙）
 *  G5  3D 拾取：点非活动墙的柜体也能选中（cabinetById 跨墙查找）
 *  G6  3D 拖动：非活动墙上的柜体拖动按「该墙」夹取，不跳到活动墙范围
 *  G7  点墙切墙：3D 点某面墙 → 该墙成为活动墙（2D 立面跟着走）
 *  G8  异形柜挤出：多墙下带圆角轮廓的柜体走 ExtrudeGeometry（壳体 + 顶底板）
 *  G9  墙体显隐：showWall3d=false → 每面墙的实体网格消失，但 group/柜体仍在
 *  G10 撤销/墙数变化：undo 回单墙 → 3D 回到 1 个 group
 *  G11 U 型三面墙：3 个 group、各墙柜体都在、包围盒覆盖三面
 *  G12 全程零 pageerror
 *
 * 运行（dev server 端口 5193，QA_BASE 可覆盖）：
 *   node qa/_runner.mjs qa/regression24-m3.mjs --channel chromium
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
    try { return JSON.stringify(v).slice(0, 300); } catch (e) { return String(v); }
  };
  const near = (a, b, eps = 0.02) => Math.abs(Number(a) - Number(b)) <= eps;
  const wait3d = async () => {
    await page.waitForFunction(() => window.__three && window.__three.isReady(), null, { timeout: 25000 });
    await page.waitForTimeout(900);
  };
  const dbg = () => run(() => ({ ok: true, d: window.__three.debug() }));

  /* ================= G0 引导 ================= */
  try {
    await page.setViewportSize({ width: 1500, height: 940 });
    await page.goto(BASE + '/?fresh=1', { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    await page.waitForFunction(() => !!window.__design, null, { timeout: 15000 });
  } catch (e) {
    ok('G0.1 页面加载与 window.__design 调试钩子', false,
      '无法加载 ' + BASE + ' 或 __design 未挂载：' + String((e && e.message) || e).slice(0, 160));
    ok('G12.1 全程零 pageerror', false, errs.slice(0, 3).join(' / '));
    return log;
  }
  ok('G0.1 页面加载与 window.__design 调试钩子', true);
  const g0 = await run(() => {
    const s = window.__design;
    return { ok: true, walls: s.room.walls.length, mode: s.viewMode, hasThree: !!window.__three };
  });
  ok('G0.2 初始单墙空间、默认 2D 视图、3D 按需挂载（未挂载）',
    gOk(g0) && g0.walls === 1 && g0.mode === '2d' && g0.hasThree === false,
    gErr(g0) || show(g0));

  /* ================= G1 单墙 3D：单位变换 ================= */
  const seed = await run(() => {
    const s = window.__design;
    s.createCabinetFromPreset(0);
    const cb = s.room.cabinets[0];
    s.viewMode = '3d';
    return { ok: true, cbId: cb.id, wallId: cb.wallId, wallLen: s.room.walls[0].length, wallH: s.room.walls[0].height };
  });
  ok('G1.0 单墙空间建柜成功', gOk(seed) && !!seed.cbId, gErr(seed) || show(seed));
  await wait3d();
  const g1 = await dbg();
  ok('G1.1 单墙 3D 就绪', gOk(g1) && g1.d.mesh > 0, gErr(g1));
  ok('G1.2 单墙只有 1 个墙 group', gOk(g1) && g1.d.wallGroups === 1, show(g1 && g1.d && g1.d.wallGroups));
  ok('G1.3 单墙 group 为单位变换（rotY=0、pos=(0,0)）',
    gOk(g1) && g1.d.wallFrames[0].rotY === 0 && near(g1.d.wallFrames[0].pos[0], 0)
      && near(g1.d.wallFrames[0].pos[1], 0),
    show(g1 && g1.d && g1.d.wallFrames));
  ok('G1.4 单墙取景沿用原口径（y=净高/2、x=0）',
    gOk(g1) && near(g1.d.target[0], 0) && near(g1.d.target[1], seed.wallH / 2 / 100, 0.3),
    show(g1 && g1.d && g1.d.target) + ' h=' + seed.wallH);
  ok('G1.5 柜体挂在唯一墙 group 下且标记 wallId',
    gOk(g1) && g1.d.cabs.length === 1 && g1.d.cabs[0][3] === seed.wallId,
    show(g1 && g1.d && g1.d.cabs));
  const singleDist = gOk(g1) ? g1.d.dist : 0;

  /* ================= G2/G3 多墙：L 型 ================= */
  const multi = await run(() => {
    const s = window.__design;
    const w2 = s.addWall({ length: 2400, height: 2800 });
    s.selectWall(w2.id);
    s.createCabinetFromPreset(0);
    const cbs = s.room.cabinets.map((c) => ({ id: c.id, wallId: c.wallId, x: c.x, y: c.y, w: c.w, h: c.h, d: c.d }));
    const w1 = s.room.walls[0];
    s.viewMode = '3d';
    return {
      ok: true, walls: s.room.walls.length, w1: { id: w1.id, len: w1.length, ang: w1.angle, x: w1.x, y: w1.y },
      w2: { id: w2.id, len: w2.length, ang: w2.angle, x: w2.x, y: w2.y }, cbs,
      activeId: s.activeWallId,
    };
  });
  ok('G2.0 L 型空间搭建成功（2 面墙 / 每墙 1 柜）',
    gOk(multi) && multi.walls === 2 && multi.cbs.length === 2, gErr(multi) || show(multi));
  await page.waitForFunction(() => window.__three && window.__three.debug().wallGroups === 2, null, { timeout: 15000 });
  await page.waitForTimeout(700);
  const g2 = await dbg();
  ok('G2.1 两面墙 → 2 个墙 group', gOk(g2) && g2.d.wallGroups === 2, show(g2 && g2.d && g2.d.wallGroups));
  const f1 = gOk(g2) ? g2.d.wallFrames.find((f) => f.wallId === multi.w1.id) : null;
  const f2 = gOk(g2) ? g2.d.wallFrames.find((f) => f.wallId === multi.w2.id) : null;
  ok('G2.2 水平墙 group 只平移不旋转（rotY=0，pos=(0,−墙心偏移)）',
    !!f1 && f1.rotY === 0 && near(f1.pos[0], 0) && near(f1.pos[1], -12, 0.01),
    show(f1));
  ok('G2.3 90° 墙 group rotY = −π/2',
    !!f2 && near(f2.rotY, -Math.PI / 2, 1e-4), show(f2));
  ok('G2.4 90° 墙 group 平移到墙角（x=21 世界单位）',
    !!f2 && near(f2.pos[0], 21, 0.01) && near(f2.pos[1], 0, 0.01), show(f2));
  ok('G2.5 每面墙 group 都带自己的墙体网格 + 柜体',
    !!f1 && !!f2 && f1.children > 0 && f2.children > 0, show({ c1: f1 && f1.children, c2: f2 && f2.children }));

  const g3 = await run((arg) => {
    const d = window.__three.debug();
    const byWall = {};
    (d.cabs || []).forEach((c) => { byWall[c[3]] = c; });
    const cb1 = arg.cbs[0];
    const cb2 = arg.cbs[1];
    return {
      ok: true, byWall, n: d.cabs.length,
      /* 柜体背面应贴在自己墙的 z=0 面上：世界坐标 z 就是墙心相对锚点的偏移 */
      expected1: [(cb1.x * 0.01 - (arg.w1.len * 0.01) / 2), 0, -12],
      expected2: [21, 0, -12],
      ids: [cb1.wallId, cb2.wallId],
    };
  }, multi);
  ok('G3.1 两面墙各 1 个柜体根节点（不是内部网格）',
    gOk(g3) && g3.n === 2, gErr(g3) || show(g3 && g3.n));
  ok('G3.2 柜体世界坐标挂在自己墙的 group 下（墙 1）',
    gOk(g3) && g3.byWall[multi.w1.id] && near(g3.byWall[multi.w1.id][0], g3.expected1[0], 0.05)
      && near(g3.byWall[multi.w1.id][2], g3.expected1[2], 0.05),
    show(g3 && g3.byWall));
  ok('G3.3 柜体世界坐标挂在自己墙的 group 下（墙 2，落在墙角）',
    gOk(g3) && g3.byWall[multi.w2.id] && near(g3.byWall[multi.w2.id][0], 21, 0.05)
      && near(g3.byWall[multi.w2.id][2], -12, 0.05),
    show(g3 && g3.byWall));
  ok('G3.4 两柜 world 深度不为 0（确实按墙变换过的）',
    gOk(g3) && Math.abs(g3.byWall[multi.w2.id][2]) > 0.1, show(g3 && g3.byWall));

  /* ================= G4 相机按整空间取景 ================= */
  const g4 = await dbg();
  ok('G4.1 多墙取景居中到空间包围盒（x≈0、z≈0）',
    gOk(g4) && near(g4.d.target[0], 0, 0.5) && near(g4.d.target[2], 0, 0.5),
    show(g4 && g4.d && g4.d.target));
  ok('G4.2 多墙观察距离比单墙远（自动拉远看全景）',
    gOk(g4) && g4.d.dist > singleDist + 1, `${singleDist} → ${g4 && g4.d && g4.d.dist}`);
  ok('G4.3 观察中心抬到净高一半', gOk(g4) && near(g4.d.target[1], 14, 0.6),
    show(g4 && g4.d && g4.d.target));

  /* ================= G5 跨墙拾取 ================= */
  const g5 = await run((arg) => {
    const s = window.__design;
    const t = window.__three;
    const cb2 = s.room.cabinets.find((c) => c.wallId === arg.w2.id);
    /* 选墙 1 为活动墙，制造「柜体不在活动墙上」的情形 */
    s.selectWall(arg.w1.id);
    const found = s.cabinetById(cb2.id);
    const pt = t.screenOf(arg.w2.id, cb2.x + cb2.w / 2, cb2.y + cb2.h / 2, cb2.d * 0.5);
    return { ok: true, activeId: s.activeWallId, found: !!found, foundWall: found && found.wallId, pt, cb2Id: cb2.id };
  }, multi);
  /* 切活动墙会换掉右侧属性面板（内容高度不同）→ 画布尺寸变，
   * 投影点必须等布局稳定后再算，否则点会偏 */
  await page.waitForTimeout(600);
  ok('G5.1 活动墙不是柜体所在墙时，cabinetById 仍能查到（跨墙查找）',
    gOk(g5) && g5.activeId === multi.w1.id && g5.found === true && g5.foundWall === multi.w2.id,
    gErr(g5) || show(g5));
  ok('G5.2 能算出非活动墙柜体的屏幕坐标（screenOf 探针）',
    gOk(g5) && !!g5.pt && isFinite(g5.pt.pageX) && isFinite(g5.pt.pageY), show(g5 && g5.pt));
  /* 找一个能命中「柜体本体」的屏幕点：柜体侧板 / 顶部，避开层板与门板 */
  const g5p = await run((arg) => {
    const s = window.__design;
    const t = window.__three;
    const cb = s.room.cabinets.find((c) => c.wallId === arg.wid);
    const cands = [
      [cb.x + 12, cb.y + cb.h / 2, cb.d * 0.5],
      [cb.x + cb.w - 12, cb.y + cb.h / 2, cb.d * 0.5],
      [cb.x + cb.w / 2, cb.y + 30, cb.d * 0.5],
    ];
    const res = cands.map(([x, y, z]) => {
      const pt = t.screenOf(arg.wid, x, y, z);
      const hits = pt ? t.pickAt(pt.pageX, pt.pageY) : null;
      return { pt, kind: hits && hits[0] ? hits[0].kind : null };
    });
    const best = res.find((r) => r.kind === 'cabinet') || res[0];
    return { ok: true, res, pt: best && best.pt, kind: best && best.kind, cb2Id: cb.id };
  }, { wid: multi.w2.id });
  ok('G5.3 非活动墙柜体在场景里可被射线命中（柜体/板件均可）',
    gOk(g5p) && !!g5p.kind && g5p.kind !== 'wall', gErr(g5p) || show(g5p && g5p.res));
  if (gOk(g5p) && g5p.pt) {
    await page.mouse.click(g5p.pt.pageX, g5p.pt.pageY);
    await page.waitForTimeout(260);
  }
  const g5b = await run(() => {
    const sel = window.__design.selection || {};
    return { ok: true, type: sel.type, id: sel.id, activeId: window.__design.activeWallId };
  });
  ok('G5.4 3D 点非活动墙上的柜体 → 选中该柜体（或其内部板件），且不改活动墙',
    gOk(g5b) && (g5b.type === 'cabinet' || g5b.type === 'board') && g5b.id === (g5 && g5.cb2Id)
      && g5b.activeId === multi.w1.id,
    show(g5b) + ' expect=' + (g5 && g5.cb2Id));

  /* ================= G6 非活动墙上的 3D 拖动夹取 ================= */
  const before = await run((arg) => {
    const s = window.__design;
    const cb = s.room.cabinets.find((c) => c.wallId === arg.w2.id);
    const pt = window.__three.screenOf(arg.w2.id, cb.x + cb.w / 2, cb.y + cb.h / 2, cb.d * 0.5);
    return { ok: true, x: cb.x, y: cb.y, w: cb.w, h: cb.h, id: cb.id, pt, activeId: s.activeWallId };
  }, multi);
  if (gOk(before) && before.pt) {
    await page.mouse.move(before.pt.pageX, before.pt.pageY);
    await page.mouse.down();
    await page.mouse.move(before.pt.pageX + 60, before.pt.pageY, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(350);
  }
  const afterDrag = await run((arg) => {
    const s = window.__design;
    const cb = s.room.cabinets.find((c) => c.id === arg.id);
    const w2 = s.room.walls.find((w) => w.id === arg.wid);
    return { ok: true, x: cb.x, y: cb.y, w: cb.w, h: cb.h, wallLen: w2.length, wallH: w2.height };
  }, { id: before && before.id, wid: multi && multi.w2.id });
  ok('G6.1 拖动非活动墙柜体 → 沿该墙移动（x 变化）',
    gOk(afterDrag) && Math.abs(afterDrag.x - before.x) > 20, `${before && before.x} → ${afterDrag && afterDrag.x}`);
  ok('G6.2 拖动按该墙尺寸夹取（0 ≤ x ≤ 墙长−柜宽、0 ≤ y ≤ 墙高−柜高）',
    gOk(afterDrag) && afterDrag.x >= 0 && afterDrag.x <= afterDrag.wallLen - afterDrag.w + 0.5
      && afterDrag.y >= 0 && afterDrag.y <= afterDrag.wallH - afterDrag.h + 0.5,
    show(afterDrag));
  ok('G6.3 拖动没有把它甩到活动墙的坐标系里（y 基本不变）',
    gOk(afterDrag) && Math.abs(afterDrag.y - before.y) <= 60, `${before && before.y} → ${afterDrag && afterDrag.y}`);

  /* ================= G7 3D 点墙切活动墙 ================= */
  await run((arg) => {
    window.__design.selectWall(arg.w2.id);
    return { ok: true };
  }, multi);
  await page.waitForTimeout(600);
  const g7 = await run((arg) => {
    const s = window.__design;
    const w1 = s.room.walls.find((w) => w.id === arg.w1.id);
    /* 取墙 1 靠左的一段（避开柜体）投影点 —— 布局已稳定，算完立刻点 */
    const pt = window.__three.screenOf(w1.id, 3000, 1400, 0);
    return { ok: true, pt, activeBefore: s.activeWallId, w1Id: w1.id };
  }, multi);
  if (gOk(g7) && g7.pt) {
    await page.mouse.click(g7.pt.pageX, g7.pt.pageY);
    await page.waitForTimeout(450);
  }
  const g7b = await run(() => ({
    ok: true,
    activeId: window.__design.activeWallId,
    selType: window.__design.selection && window.__design.selection.type,
    groups: window.__three.debug().wallGroups,
  }));
  ok('G7.1 3D 点另一面墙 → 该墙成为活动墙',
    gOk(g7b) && g7b.activeId === (multi && multi.w1.id) && g7b.selType === 'wall',
    show(g7b) + ' expect=' + (multi && multi.w1.id));
  ok('G7.2 切活动墙不改变墙 group 数量', gOk(g7b) && g7b.groups === 2, show(g7b && g7b.groups));

  /* ================= G8 异形柜挤出现在多墙下同样生效 ================= */
  const g8a = await run((arg) => {
    const s = window.__design;
    const cb = s.room.cabinets.find((c) => c.wallId === arg.w2.id);
    s.selectWall(arg.w2.id);
    s.setSelection({ type: 'cabinet', id: cb.id });
    const r = s.setCabinetCornerRadius(cb.id, 'br', 300);
    return { ok: true, id: cb.id, applied: !!r, cornerR: JSON.parse(JSON.stringify(cb.cornerR || {})), before: window.__three.debug().extrudeMeshes };
  }, multi);
  await page.waitForTimeout(1100);
  const g8b = await run(() => ({
    ok: true,
    extrude: window.__three.debug().extrudeMeshes,
    shells: window.__three.debug().roundShells,
    groups: window.__three.debug().wallGroups,
  }));
  /* v3.7：半径上限 = 短边长度，300 不再被夹 */
  ok('G8.1 平面图给柜体写入圆角（cornerR.br=300，上限=短边）',
    gOk(g8a) && g8a.applied === true && Number(g8a.cornerR.br) === 300, gErr(g8a) || show(g8a));
  ok('G8.2 多墙下异形柜仍走 ExtrudeGeometry（挤出网格增加）',
    gOk(g8b) && g8b.extrude > (g8a && g8a.before) && g8b.extrude > 0,
    `${g8a && g8a.before} → ${g8b && g8b.extrude}`);
  ok('G8.3 挤出壳体（U 形三面）出现在场景里', gOk(g8b) && g8b.shells > 0, show(g8b && g8b.shells));
  ok('G8.4 圆角柜仍归属它自己的墙 group（分组数不变）', gOk(g8b) && g8b.groups === 2, show(g8b && g8b.groups));

  /* ================= G9 墙体显隐 ================= */
  const g9a = await run(() => {
    const s = window.__design;
    const before = window.__three.debug();
    s.showWall3d = false;
    return { ok: true, before: { walls: before.wallMeshes, groups: before.wallGroups } };
  });
  await page.waitForTimeout(900);
  const g9b = await dbg();
  ok('G9.1 关墙体前：每面墙一块实体墙网格（2 块）',
    gOk(g9a) && g9a.before.walls === 2 && g9a.before.groups === 2, show(g9a && g9a.before));
  ok('G9.2 关墙体后实体墙面网格消失', gOk(g9b) && g9b.d.wallMeshes === 0, show(g9b && g9b.d && g9b.d.wallMeshes));
  ok('G9.3 关墙体不影响墙 group 与柜体（结构还在）',
    gOk(g9b) && g9b.d.wallGroups === 2 && g9b.d.cabs.length === 2, show(g9b && g9b.d && g9b.d.cabs));
  await run(() => { window.__design.showWall3d = true; });
  await page.waitForTimeout(800);

  /* ================= G10 撤销 → 回到单墙 ================= */
  const g10 = await run(() => {
    const s = window.__design;
    const c0 = s.room.walls.length;
    /* 连续撤销直到墙面回到 1 面（中间有建柜/改圆角的快照） */
    let guard = 0;
    while (s.room.walls.length > 1 && guard < 30) { s.undo(); guard++; }
    return { ok: true, from: c0, walls: s.room.walls.length, cabs: s.room.cabinets.length, guard };
  });
  await page.waitForTimeout(1100);
  const g10b = await dbg();
  ok('G10.1 撤销可以回到单墙空间',
    gOk(g10) && g10.from === 2 && g10.walls === 1, gErr(g10) || show(g10));
  ok('G10.2 3D 跟随撤销重建为 1 个墙 group',
    gOk(g10b) && g10b.d.wallGroups === 1, show(g10b && g10b.d && g10b.d.wallGroups));
  ok('G10.3 撤销后没有残留别墙的柜体',
    gOk(g10b) && g10b.d.cabs.every((c) => c[3] === (g10b.d.wallFrames[0] || {}).wallId),
    show(g10b && g10b.d && g10b.d.cabs));

  /* ================= G11 U 型三面墙 ================= */
  const g11a = await run(() => {
    const s = window.__design;
    const w2 = s.addWall({ length: 3000, height: 2800 });
    s.selectWall(w2.id);
    s.createCabinetFromPreset(0);
    const w3 = s.addWall({ length: 3000, height: 2800 });
    s.selectWall(w3.id);
    s.createCabinetFromPreset(0);
    s.viewMode = '3d';
    return { ok: true, walls: s.room.walls.length, ids: s.room.walls.map((w) => w.id), cabs: s.room.cabinets.length };
  });
  await page.waitForFunction(() => window.__three && window.__three.debug().wallGroups === 3, null, { timeout: 15000 })
    .catch(() => {});
  await page.waitForTimeout(900);
  const g11b = await dbg();
  ok('G11.1 三面墙 → 3 个墙 group',
    gOk(g11a) && g11a.walls === 3 && gok(g11b) && g11b.d.wallGroups === 3,
    gErr(g11a) || show({ w: g11a && g11a.walls, g: g11b && g11b.d && g11b.d.wallGroups }));
  const g11c = await run(() => {
    const d = window.__three.debug();
    const s = window.__design;
    const ids = s.room.walls.map((w) => w.id);
    const per = ids.map((id) => (d.wallFrames.find((f) => f.wallId === id) || {}).children || 0);
    return { ok: true, per, groups: d.wallGroups, cabs: d.cabs.length, angles: d.wallFrames.map((f) => f.angle) };
  });
  ok('G11.2 每面墙 group 都有自己的内容（墙 + 柜）',
    gOk(g11c) && g11c.per.length === 3 && g11c.per.every((n) => n > 0), show(g11c && g11c.per));
  ok('G11.3 U 型角度链 = 0 / 90 / 180',
    gOk(g11c) && JSON.stringify(g11c.angles) === JSON.stringify([0, 90, 180]), show(g11c && g11c.angles));
  ok('G11.4 三个柜体都在场景里且各挂各墙',
    gOk(g11c) && g11c.cabs === 3, show(g11c && g11c.cabs));

  /* ================= G12 零报错 ================= */
  ok('G12.1 全程零 pageerror', errs.length === 0, errs.slice(0, 3).join(' / '));
  return log;

  /* 小工具：g11b 那种「dbg 包装」结果的取值 */
  function gok(g) { return !!(g && g.ok === true && g.d); }
}
