/* =============================================================
 * M26 回归（v4.16）：3D 选中轮廓 / 翻门开合 / 翻门把手 / 墙体选中
 *
 *   G1 开放格 / 面板选中轮廓对齐柜身顶（带底部离地 / 顶部留空的柜体不再下移）
 *   G2 上翻门 / 下翻门把手：长柜也横装，贴近开启边（下翻贴顶边、上翻贴底边）
 *   G3 上翻门 / 下翻门 3D 开合动画：绕水平合页轴（下翻 +x、上翻 −x），把手随门扇
 *   G4 选中墙体：3D 蓝框轮廓 + 快捷条锚点 / 标签（单墙 & 多墙 L 型）
 *   G5 全流程零报错
 *
 * 运行：node qa/_runner.mjs qa/regression46-m26.mjs
 * ============================================================= */
async (page) => {
  const BASE = process.env.QA_BASE || 'http://127.0.0.1:5183';
  const log = [];
  const ok = (m, c, d) => log.push(`${c ? 'PASS' : 'FAIL'} | ${m}${d ? ' | ' + d : ''}`);
  const run = (fn, a) => page.evaluate(fn, a).catch((e) => ({ ok: false, err: String(e).slice(0, 300) }));
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror:' + String((e && e.message) || e).slice(0, 200)));
  const near = (a, b, tol) => Math.abs(a - b) <= tol;

  await page.setViewportSize({ width: 1500, height: 940 });
  await page.goto(BASE + '/?fresh=1', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__design, null, { timeout: 20000 });
  await page.waitForTimeout(400);

  /* 种子：3600×2700 单墙；一个 600×2200 柜体，bottom=200 / top=100 → 柜身 600×1900
   * 下格 下翻门（600×1700）、上格 上翻门（600×200），均为条形把手 */
  const seed = await run(() => {
    const s = window.__design;
    s.resetCanvas();
    const w = s.activeWall;
    w.length = 3600; w.height = 2700; s.room.w = 3600; s.room.h = 2700;
    const cb = s.createCabinetFromPreset(0);
    cb.x = 400; cb.y = 300; cb.w = 600; cb.h = 2200; cb.d = 400;
    cb.specs.bottom = 200; cb.specs.top = 100;
    cb.cells = [
      { x: 0, y: 0, w: 600, h: 1700, type: 'flapDown', mat: 'cream', handle: 'bar' },
      { x: 0, y: 1700, w: 600, h: 200, type: 'flapUp', mat: 'cream', handle: 'bar' },
    ];
    s.setDoorOpen(0);
    s.viewMode = '3d';
    s.setSelection({ type: 'board', id: cb.id, boardIndex: 0 });
    return { ok: true, id: cb.id, wallId: w.id };
  });
  ok('G0 种子：带底部离地 200 / 顶部留空 100 的柜体 + 上下翻门两格',
    !!(seed.ok && seed.id && seed.wallId), JSON.stringify(seed));
  await page.waitForFunction(() => window.__three && window.__three.isReady(), null, { timeout: 30000 });
  await page.waitForTimeout(1300);

  /* ================= G1 选中轮廓对齐柜身顶 ================= */
  const g1a = await run(() => {
    const t = window.__three;
    return { ok: true, o: t.debugOutline(), sel: window.__design.selection };
  });
  const b1 = g1a.ok ? g1a.o.selBox : null;
  /* 期望：墙高 27；柜 y=300 → 柜顶 y=24；柜身顶 = 24 − top(1) = 23；
   * 底 = 24 − 22 + bottom(2) = 4；下格 1700 高 → 顶 23、底 6、中心 14.5；x 中心 −18 + 4 + 3 = −11 */
  ok('G1.1 选中下翻门格：轮廓框已画出且宽深正确',
    !!(g1a.ok && g1a.o.sel && b1 && near(b1.w, 6, 0.02) && near(b1.h, 17, 0.02) && near(b1.d, 4, 0.02)),
    JSON.stringify(g1a.ok ? g1a.o : g1a));
  ok('G1.2 轮廓框顶边对齐柜身顶（y=23），不再因底部离地整体下移',
    !!(b1 && near(b1.cy + b1.h / 2, 23, 0.03) && near(b1.cy, 14.5, 0.03)),
    JSON.stringify(b1 ? { top: +(b1.cy + b1.h / 2).toFixed(3), cy: b1.cy } : null));
  ok('G1.3 轮廓框中心沿墙位置正确（x=−11，z=2）',
    !!(b1 && near(b1.cx, -11, 0.03) && near(b1.cz, 2, 0.03)), JSON.stringify(b1));

  const g1b = await run(() => {
    const s = window.__design;
    const id = s.room.cabinets[0].id;
    s.setSelection({ type: 'board', id, boardIndex: 1 });
    return { ok: true };
  });
  await page.waitForTimeout(420);
  const g1c = await run(() => ({ ok: true, o: window.__three.debugOutline() }));
  const b2 = g1c.ok ? g1c.o.selBox : null;
  /* 上格 200 高：顶 6、底 4、中心 5 */
  ok('G1.4 选中上翻门小格：轮廓框贴合该格（中心 5、高 2，顶边接分格线 y=6）',
    !!(g1b.ok && g1c.ok && b2 && near(b2.cy, 5, 0.03) && near(b2.h, 2, 0.02) && near(b2.cy + b2.h / 2, 6, 0.03)),
    JSON.stringify(b2));

  /* ================= G2 翻门把手（长柜也横装） ================= */
  const g2 = await run(async () => {
    const m = await import('/src/core/handles.js');
    const down = m.handleList({ type: 'flapDown', w: 600, h: 1700, handle: 'bar' })[0];
    const up = m.handleList({ type: 'flapUp', w: 600, h: 1700, handle: 'bar' })[0];
    const upShort = m.handleList({ type: 'flapUp', w: 600, h: 200, handle: 'bar' })[0];
    const downDot = m.handleList({ type: 'flapDown', w: 600, h: 1700, handle: 'dot' })[0];
    const narrow = m.handleList({ type: 'flapDown', w: 320, h: 1700, handle: 'bar' })[0];
    const door = m.handleList({ type: 'door', w: 600, h: 2000, hinge: 'left', handle: 'bar' })[0];
    return { ok: true, down, up, upShort, downDot, narrow, door };
  });
  ok('G2.1 长柜下翻门（600×1700）条形把手横装、居中、贴顶边（y=60）',
    !!(g2.ok && g2.down && g2.down.vertical === false && near(g2.down.y, 60, 0.01) && near(g2.down.x, 300, 0.01)
      && near(g2.down.len, 256, 0.01)),
    JSON.stringify(g2.down));
  ok('G2.2 长柜上翻门条形把手横装、居中、贴底边（y=h−60=1640）',
    !!(g2.ok && g2.up && g2.up.vertical === false && near(g2.up.y, 1640, 0.01) && near(g2.up.x, 300, 0.01)),
    JSON.stringify(g2.up));
  ok('G2.3 矮上翻门（200 高）把手贴开启边且不压板边',
    !!(g2.ok && g2.upShort && g2.upShort.vertical === false && g2.upShort.y <= 200 - 26 - 6 + 0.01 && g2.upShort.y >= 26 + 6 - 0.01),
    JSON.stringify(g2.upShort));
  ok('G2.4 翻门圆点把手位置同样贴开启边', !!(g2.ok && g2.downDot && g2.downDot.kind === 'dot' && near(g2.downDot.y, 60, 0.01)),
    JSON.stringify(g2.downDot));
  ok('G2.5 窄翻门（320 宽）把手缩短后完整落在板内',
    !!(g2.ok && g2.narrow && g2.narrow.vertical === false
      && g2.narrow.x - g2.narrow.len / 2 >= 26 - 0.01 && g2.narrow.x + g2.narrow.len / 2 <= 320 - 26 + 0.01),
    JSON.stringify(g2.narrow));
  ok('G2.6 普通长门板（600×2000）仍为竖拉手（未误伤平开门）',
    !!(g2.ok && g2.door && g2.door.vertical === true), JSON.stringify(g2.door && { v: g2.door.vertical, len: g2.door.len }));

  /* ================= G3 翻门 3D 开合动画 ================= */
  const g3a = await run(() => {
    const d = window.__three.debug();
    return { ok: true, flaps: d.flaps, flapX: d.flapX, flapParts: d.flapParts, doors: d.doors, angle: d.doorAngle };
  });
  ok('G3.1 3D 建出 2 个翻门枢轴（不计入平开门 doors），把手随枢轴（每枢轴 ≥4 子件：门扇+杆+2 支座）',
    !!(g3a.ok && g3a.flaps === 2 && g3a.doors === 0 && g3a.flapParts.every((n) => n >= 4)),
    JSON.stringify(g3a));
  ok('G3.2 关门状态：翻门枢轴角度为 0',
    !!(g3a.ok && g3a.flapX.length === 2 && g3a.flapX.every((a) => Math.abs(a) < 0.001)), JSON.stringify(g3a.flapX));

  await page.evaluate(() => window.__design.setDoorOpen(1));
  await page.waitForTimeout(1600);
  const g3b = await run(() => {
    const d = window.__three.debug();
    return { ok: true, flaps: d.flaps, flapX: d.flapX, angle: d.doorAngle, target: d.doorTarget };
  });
  ok('G3.3 开门 100%：下翻门绕底边正向转、上翻门绕顶边负向转，幅度 = DOOR_MAX(≈1.4875)',
    !!(g3b.ok && g3b.angle > 1.42 && g3b.angle < 1.56 && g3b.flapX.length === 2
      && near(g3b.flapX[0], 1.4875, 0.06) && near(g3b.flapX[1], -1.4875, 0.06)),
    JSON.stringify(g3b));

  await page.evaluate(() => window.__design.setDoorOpen(0.5));
  await page.waitForTimeout(900);
  const g3h = await run(() => {
    const d = window.__three.debug();
    return { ok: true, flapX: d.flapX, angle: d.doorAngle };
  });
  ok('G3.4 开门 50%：翻门角度约为满开的一半',
    !!(g3h.ok && g3h.flapX.length === 2 && g3h.flapX[0] > 0.55 && g3h.flapX[0] < 1.0 && g3h.flapX[1] < -0.55 && g3h.flapX[1] > -1.0),
    JSON.stringify(g3h));

  await page.evaluate(() => window.__design.setDoorOpen(0));
  await page.waitForTimeout(1500);
  const g3c = await run(() => {
    const d = window.__three.debug();
    return { ok: true, flapX: d.flapX };
  });
  ok('G3.5 关门：翻门枢轴回到 0', !!(g3c.ok && g3c.flapX.every((a) => Math.abs(a) < 0.03)), JSON.stringify(g3c.flapX));

  /* ================= G4 选中墙体：3D 轮廓 + 标记 ================= */
  /* 先在 3D 里点空白墙面 → 选中墙体并出现轮廓 */
  const hitPt = await run((wid) => {
    const t = window.__three;
    const cand = [];
    for (const x of [2900, 3100, 2700, 3300]) {
      for (const y of [900, 1300, 1700, 500]) {
        const p = t.screenOf(wid, x, y, 0);
        if (!p) continue;
        const hits = t.pickAt(p.pageX, p.pageY);
        if (hits && hits[0] && hits[0].kind === 'wall') return { ok: true, pt: p, first: hits[0].kind };
        cand.push([x, y, hits && hits[0] && hits[0].kind]);
      }
    }
    return { ok: false, cand };
  }, seed.wallId);
  if (hitPt.ok && hitPt.pt) {
    await page.mouse.click(hitPt.pt.pageX, hitPt.pt.pageY);
    await page.waitForTimeout(600);
  }
  const g4a = await run(() => {
    const s = window.__design;
    const o = window.__three.debugOutline();
    const anchor = window.__threeAnchor();
    const tag = (document.querySelector('.ctx-tag') || {}).innerText || '';
    return { ok: true, sel: s.selection, o, anchor, tag };
  });
  const wb = g4a.ok ? g4a.o.selBox : null;
  ok('G4.1 3D 点击空白墙面 → 选中墙体（type=wall）', !!(hitPt.ok && g4a.ok && g4a.sel && g4a.sel.type === 'wall'),
    JSON.stringify({ hit: hitPt && hitPt.first, sel: g4a.ok && g4a.sel }));
  ok('G4.2 选中墙体出现 3D 蓝色轮廓框（覆盖整墙 36×27×1.2，中心 y=13.5 / z=−0.6）',
    !!(g4a.ok && g4a.o.sel && wb && near(wb.w, 36, 0.03) && near(wb.h, 27, 0.03) && near(wb.d, 1.2, 0.03)
      && near(wb.cx, 0, 0.03) && near(wb.cy, 13.5, 0.03) && near(wb.cz, -0.6, 0.03)),
    JSON.stringify({ hit: !!hitPt.ok, o: g4a.ok ? g4a.o : null }));
  ok('G4.3 选中墙体有快捷条锚点（投影到墙）与「墙面」标签',
    !!(g4a.ok && g4a.anchor && g4a.anchor.width > 20 && /墙面/.test(g4a.tag)),
    JSON.stringify({ anchor: g4a.ok && g4a.anchor && { w: g4a.anchor.width, t: g4a.anchor.top }, tag: g4a.ok && g4a.tag }));

  /* 多墙：追加一面 90° 墙（L 型），选中新墙 → 轮廓宽 30、旋转 −90° */
  const g4m = await run(() => {
    const s = window.__design;
    const w2 = s.addWall({ length: 3000, angle: 90 });
    s.viewMode = '3d';
    s.setSelection({ type: 'wall', wallId: w2.id });
    return { ok: true, wid: w2.id };
  });
  await page.waitForTimeout(1400);
  const g4b = await run(() => {
    const o = window.__three.debugOutline();
    const anchor = window.__threeAnchor();
    const tag = (document.querySelector('.ctx-tag') || {}).innerText || '';
    return { ok: true, o, anchor, tag };
  });
  const wb2 = g4b.ok ? g4b.o.selBox : null;
  ok('G4.4 多墙 L 型：墙包围盒覆盖两面墙，选中 90° 墙的轮廓跟着旋转（rot=−π/2，长 30+接头外延 1.2=31.2，高 27）',
    !!(g4m.ok && g4b.ok && g4b.o.wallBounds === 2 && g4b.o.sel && near(g4b.o.selRot, -Math.PI / 2, 0.02)
      && wb2 && near(wb2.w, 31.2, 0.05) && near(wb2.h, 27, 0.03)),
    JSON.stringify({ m: g4m, o: g4b.ok ? g4b.o : null }));
  ok('G4.5 多墙下选中墙同样有快捷条锚点与标签',
    !!(g4b.ok && g4b.anchor && g4b.anchor.width > 20 && /墙面/.test(g4b.tag)),
    JSON.stringify({ anchor: g4b.ok && g4b.anchor && { w: g4b.anchor.width }, tag: g4b.ok && g4b.tag }));

  /* ================= G5 零报错 ================= */
  ok('G5 全流程零报错', errs.length === 0, errs.slice(0, 3).join(' / '));
  return log;
}
