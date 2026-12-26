/* =============================================================
 * M15 / R3 回归：门板样式库 + 一键换装 + 3D 视角预设
 *
 * 判定要点：
 *   1) 门板造型（cell.doorStyle / panel.doorStyle）可写、可撤销、2D 导出图按扇绘制造型
 *   2) 一键换装 applyMakeover：整空间饰面 / 造型 / 把手一次改完；特殊饰面门板（玻璃等）不被改色
 *   3) 工程文件往返保留 doorStyle 与风格序号；setRoomDoorStyle 只改造型
 *   4) 界面：顶部「换装」打开 StyleModal 点卡片生效；右侧单门板可选门板造型
 *   5) 3D：造型叠加件真的生成（doorStyleInfo 计数随造型切换）；视角预设按钮切换相机角度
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

  /* ================= G0 种子：3 米墙 + 预置衣柜（1800×2400） ================= */
  const seed = await run(() => {
    const s = window.__design;
    const r = s.room;
    r.walls.splice(1);
    Object.assign(r.walls[0], { id: 'w1', name: '墙 A', length: 3000, height: 2700, angle: 0, x: 0, y: 0, thickness: 120 });
    r.activeWallIdx = 0; r.w = 3000; r.h = 2700;
    r.cabinets.splice(0); r.blocks.splice(0);
    const cb = s.createCabinetFromPreset(0);
    return { ok: true, id: cb && cb.id, n: cb ? cb.cells.length : 0 };
  });
  ok('G0.1 预置衣柜落库（1800×2400，8 格）', seed.ok && !!seed.id && seed.n === 8, JSON.stringify(seed));

  /* ================= G1 门板造型：写入 / 2D 渲染 / 撤销 ================= */
  const g1 = await run(async () => {
    const s = window.__design;
    const cb = s.room.cabinets[0];
    const iDoor = cb.cells.findIndex((c) => c.type === 'door');
    const before = cb.cells[iDoor].doorStyle;
    s.setCellDoorStyle(iDoor, 'frame');
    const after = cb.cells[iDoor].doorStyle;
    const { buildDesignSheetSVG } = await import('/src/core/exporters.js');
    const svgFrame = buildDesignSheetSVG(s.wall, 0);
    const { DOOR_STYLES, DOOR_STYLE_IDS } = await import('/src/data/doorStyles.js');
    const out2d = {};
    for (const st of DOOR_STYLES) {
      s.setCellDoorStyle(iDoor, st.id);
      const svg = buildDesignSheetSVG(s.wall, 0);
      out2d[st.id] = {
        len: svg.length,
        frame: (svg.match(/opacity="0\.92"/g) || []).length,
        glass: (svg.match(/rgba\(190,214,232,0\.42\)/g) || []).length,
        flute: (svg.match(/stroke-width="1" opacity="0\.5"/g) || []).length,
        louver: (svg.match(/stroke-width="1\.2" opacity="0\.58"/g) || []).length,
        grille: (svg.match(/stroke-width="2\.2" opacity="0\.66"/g) || []).length,
      };
    }
    s.setCellDoorStyle(iDoor, 'frame');
    const svgBeforeUndo = buildDesignSheetSVG(s.wall, 0);
    s.undo();
    /* undo 会用快照替换 canvases → 必须重新取柜体，不能读旧引用 */
    const undone = s.room.cabinets[0].cells[iDoor].doorStyle;
    return { ok: true, before, after, undone, nStyles: DOOR_STYLE_IDS.length, out2d, lenFrame: svgFrame.length, svgBeforeUndoLen: svgBeforeUndo.length };
  });
  ok('G1.1 单格门板造型写入 doorStyle = frame', g1.ok && g1.after === 'frame' && g1.undone !== 'frame', JSON.stringify({ after: g1.after, undone: g1.undone }));
  ok('G1.2 6 种造型在 2D 导出图里各有对应叠层', g1.ok && g1.out2d.frame.frame >= 1 && g1.out2d.glass.glass >= 1
    && g1.out2d.flute.flute >= 3 && g1.out2d.louver.louver >= 3 && g1.out2d.grille.grille >= 1
    && g1.out2d.flat.frame === 0 && g1.out2d.flat.glass === 0,
    JSON.stringify(g1.out2d));

  /* ================= G2 跨格门板造型 ================= */
  const g2 = await run(async () => {
    const s = window.__design;
    const cb = s.room.cabinets[0];
    cb.panels.push({ pid: 'pn-test', x: 0, y: 0, w: 900, h: 400, leaves: 2, hinge: 'left', handle: 'bar', mat: 'cream', doorStyle: 'flat' });
    s.setPanelProp(cb, 'pn-test', 'doorStyle', 'grille');
    const { buildDesignSheetSVG } = await import('/src/core/exporters.js');
    const svg = buildDesignSheetSVG(s.wall, 0);
    const parts = (svg.match(/stroke-width="2\.2" opacity="0\.66"/g) || []).length;
    const ds = cb.panels.find((p) => p.pid === 'pn-test').doorStyle;
    /* 清理 */
    cb.panels = cb.panels.filter((p) => p.pid !== 'pn-test');
    return { ok: true, ds, parts };
  });
  ok('G2.1 跨格门板同样支持 doorStyle，2D 画出格栅叠层', g2.ok && g2.ds === 'grille' && g2.parts >= 2, JSON.stringify(g2));

  /* ================= G3 一键换装（整空间） ================= */
  const g3 = await run(() => {
    const s = window.__design;
    const cb = s.room.cabinets[0];
    /* 一个玻璃门：换装不应把它刷成木色 */
    const iGlass = cb.cells.findIndex((c) => c.type === 'door');
    cb.cells[iGlass].mat = 'glass';
    const before = { styleIdx: s.styleIdx, mat: cb.cells[iGlass].mat, body: cb.specs.bodyMat };
    const okMake = s.applyMakeover('japanese');
    const doors = cb.cells.filter((c) => c.type === 'door');
    const after = {
      styleIdx: s.styleIdx, body: cb.specs.bodyMat,
      glassKept: cb.cells[iGlass].mat === 'glass',
      woodDoors: doors.filter((c) => c.mat === 'oak').length,
      doorStyles: [...new Set(doors.map((c) => c.doorStyle))],
      handles: [...new Set(doors.map((c) => c.handle))],
    };
    /* 撤销应回到换装前（undo 替换 canvases → 之后都重新取柜体引用） */
    s.undo();
    const cur = () => s.room.cabinets[0];
    const undone = { styleIdx: s.styleIdx, mat: cur().cells[iGlass].mat, body: cur().specs.bodyMat };
    /* 通透玻璃方案：全部门板变 glass + glass 造型 */
    s.applyMakeover('glass');
    const doors2 = cur().cells.filter((c) => c.type === 'door');
    const glassPlan = {
      doorMats: [...new Set(doors2.map((c) => c.mat))],
      doorStyles: [...new Set(doors2.map((c) => c.doorStyle))],
      body: cur().specs.bodyMat,
    };
    /* setRoomDoorStyle 只改造型 */
    s.applyMakeover('cream');
    s.setRoomDoorStyle('flute');
    const doors3 = cur().cells.filter((c) => c.type === 'door');
    const onlyStyle = {
      doorStyles: [...new Set(doors3.map((c) => c.doorStyle))],
      doorMats: [...new Set(doors3.map((c) => c.mat))],
    };
    return { ok: true, before, okMake, after, undone, glassPlan, onlyStyle };
  });
  ok('G3.1 applyMakeover(japanese)：门板全部变橡木 / 柜身奶油 / 百叶造型 / 条形把手',
    g3.ok && g3.okMake && g3.after.styleIdx === 6 && g3.after.body === 'cream'
    && g3.after.woodDoors === 4 && g3.after.doorStyles.join() === 'louver' && g3.after.handles.join() === 'bar',
    JSON.stringify(g3.after));
  ok('G3.2 一键换装口径统一：原玻璃门也统一成方案饰面（不再单独保留）', g3.ok && g3.after.glassKept === false, JSON.stringify(g3.after));
  ok('G3.3 换装可一步撤销（styleIdx / 材质 / 柜身回到原样）',
    g3.ok && g3.undone.styleIdx === g3.before.styleIdx && g3.undone.mat === g3.before.mat && g3.undone.body === g3.before.body,
    JSON.stringify({ before: g3.before, undone: g3.undone }));
  ok('G3.4 通透玻璃方案：全部门板 glass 材质 + glass 造型',
    g3.ok && g3.glassPlan.doorMats.join() === 'glass' && g3.glassPlan.doorStyles.join() === 'glass', JSON.stringify(g3.glassPlan));
  ok('G3.5 setRoomDoorStyle 只改造型、不动材质', g3.ok && g3.onlyStyle.doorStyles.join() === 'flute' && g3.onlyStyle.doorMats.join() === 'cream',
    JSON.stringify(g3.onlyStyle));

  /* ================= G4 工程文件往返保留 doorStyle / styleIdx ================= */
  const g4 = await run(async () => {
    const s = window.__design;
    const { buildProjectJSON } = await import('/src/core/exporters.js');
    s.applyMakeover('french');
    const text = buildProjectJSON(s);
    const cb = s.room.cabinets[0];
    const idx = s.styleIdx;
    const ds0 = cb.cells.find((c) => c.type === 'door').doorStyle;
    s.applyMakeover('modern');           // 先改回别的
    const res = s.importProjectText(text);
    const cb2 = s.room.cabinets[0];
    const door2 = cb2.cells.find((c) => c.type === 'door');
    return {
      ok: true, imp: res && res.ok, idx, idx2: s.styleIdx,
      ds0, ds2: door2 && door2.doorStyle, hasField: !!door2 && 'doorStyle' in door2,
    };
  });
  ok('G4.1 工程文件往返后 styleIdx 与 doorStyle 保留',
    g4.ok && g4.imp && g4.idx2 === g4.idx && g4.hasField && g4.ds2 === g4.ds0 && g4.ds2 === 'frame',
    JSON.stringify(g4));

  /* ================= G5 界面：顶部「换装」弹窗 + 右侧单门板造型 ================= */
  await page.locator('.topbar button.btn', { hasText: '换装' }).first().click();
  await page.waitForSelector('.sm-card[data-style="lux"]', { state: 'visible', timeout: 5000 });
  ok('G5.1 顶部「换装」打开换装弹窗（8 套风格 + 6 种造型）',
    (await page.locator('.sm-card').count()) === 8 && (await page.locator('.sm-style').count()) === 6,
    `cards=${await page.locator('.sm-card').count()}`);
  await page.locator('.sm-card[data-style="lux"]').click();
  await page.waitForTimeout(300);
  const g5a = await run(() => {
    const s = window.__design;
    const cb = s.room.cabinets[0];
    return { ok: true, idx: s.styleIdx, body: cb.specs.bodyMat, ds: cb.cells.find((c) => c.type === 'door').doorStyle };
  });
  ok('G5.2 点「轻奢」卡片 → 整空间换装生效（炭灰 + 回字框）',
    g5a.ok && g5a.idx === 3 && g5a.body === 'dark' && g5a.ds === 'frame', JSON.stringify(g5a));
  await page.locator('.el-dialog .el-button', { hasText: '完成' }).click();
  await page.waitForTimeout(300);

  /* 选中一个门板格 → 右侧出现「门板造型」按钮组，点「百叶」生效 */
  const g5b0 = await run(() => {
    const s = window.__design;
    const cb = s.room.cabinets[0];
    const iDoor = cb.cells.findIndex((c) => c.type === 'door');
    s.setSelection({ type: 'board', id: cb.id, boardIndex: iDoor });
    return { ok: true, iDoor };
  });
  await page.waitForTimeout(400);
  const louverBtn = page.locator('.right button.ly-btn', { hasText: '百叶' }).first();
  let g5b = { ok: false };
  if (await louverBtn.count()) {
    await louverBtn.click();
    await page.waitForTimeout(300);
    g5b = await run((i) => {
      const s = window.__design;
      const cb = s.room.cabinets.find((c) => c.id === s.selection.id) || s.room.cabinets[0];
      return { ok: true, ds: cb.cells[i].doorStyle };
    }, g5b0.iDoor);
  }
  ok('G5.3 右侧单格面板「门板造型」点「百叶」→ 该格 doorStyle=louver', g5b.ok && g5b.ds === 'louver', JSON.stringify(g5b));

  /* ================= G6 3D：造型叠加件 + 视角预设 ================= */
  await run(() => { const s = window.__design; s.setRoomDoorStyle('frame'); s.viewMode = '3d'; return { ok: true }; });
  await page.waitForFunction(() => window.__three && window.__three.isReady(), null, { timeout: 30000 });
  await page.waitForTimeout(1500);

  const st = {};
  for (const sid of ['frame', 'flute', 'louver', 'grille', 'glass', 'flat']) {
    await run((id) => { window.__design.setRoomDoorStyle(id); return { ok: true }; }, sid);
    await page.waitForTimeout(700);
    st[sid] = await run(() => ({ ok: true, info: window.__three.doorStyleInfo() }));
  }
  ok('G6.1 3D：回字框生成造型件（每扇 4 条边框 × 门扇数）',
    st.frame.ok && st.frame.info.frame >= 4 * 4, JSON.stringify(st.frame.info));
  ok('G6.2 3D：长虹 / 百叶 / 格栅 / 玻璃框各有叠加件',
    st.flute.ok && (st.flute.info.flute || 0) >= 20
    && st.louver.ok && (st.louver.info.louver || 0) >= 20
    && st.grille.ok && (st.grille.info.grille || 0) >= 8
    && st.glass.ok && (st.glass.info.glass || 0) >= 20,
    JSON.stringify({ flute: st.flute.info, louver: st.louver.info, grille: st.grille.info, glass: st.glass.info }));
  ok('G6.3 3D：平板门不生成造型件（清零）', st.flat.ok && Object.keys(st.flat.info || {}).length === 0, JSON.stringify(st.flat.info));

  /* 视角预设：点「正面」→ preset=front 且 theta≈0；点「俯视」→ phi 变大；重置 → preset 清空 */
  const vFront = await page.locator('.d3-view-btn[data-view="front"]').click().then(() => page.waitForTimeout(350)).then(() => run(() => ({ ok: true, v: window.__three.viewInfo() })));
  const vTop = await page.locator('.d3-view-btn[data-view="top"]').click().then(() => page.waitForTimeout(350)).then(() => run(() => ({ ok: true, v: window.__three.viewInfo() })));
  const vReset = await page.locator('.d3-reset').click().then(() => page.waitForTimeout(350)).then(() => run(() => ({ ok: true, v: window.__three.viewInfo() })));
  ok('G6.4 视角预设「正面」→ theta≈0 / preset=front', vFront.ok && vFront.v.preset === 'front' && Math.abs(vFront.v.theta) < 0.1, JSON.stringify(vFront.v));
  ok('G6.5 视角预设「俯视」→ phi > 1.0（俯角更大）', vTop.ok && vTop.v.preset === 'top' && vTop.v.phi > 1.0, JSON.stringify(vTop.v));
  ok('G6.6 重置视角 → 回到斜视并清空 preset', vReset.ok && vReset.v.preset === '' && vReset.v.phi < 0.6, JSON.stringify(vReset.v));

  ok('G7.1 全程零 pageerror', errs.length === 0, errs.slice(0, 4).join(' / '));
  return log;
}
