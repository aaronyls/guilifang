/* =============================================================
 * R20 · 柜立方 M1 数据地基专项回归（多墙体 / 异形字段 / 迁移幂等）
 *
 * 覆盖 13 组契约（M1 改完后必须全绿；当前旧代码上大量红属预期）：
 *  G1  单墙身份：wall === room === canvases[currentCanvas]
 *  G2  单墙 room 形状：walls[0].length/height、activeWallIdx、字段齐全、thickness=120
 *  G3  新建对象归属：柜体 wallId/outline/rotation、预留块 wallId
 *  G4  多墙：addWall / switchActiveWall / 立面合成视图 wallId 过滤 / room 合计
 *  G5  undo/redo：单墙与多墙都走 room 快照，撤销后单墙 wall 仍是 room 本体
 *  G6  尺寸同步：setWallSize 双写；直写 wall.w + commit 反推 walls[].length
 *  G7  命名同步：renameCanvas → room.name + walls[0].name
 *  G8  迁移：schema 2 旧工程 → SCHEMA=3，补 walls/wallId
 *  G9  迁移幂等：已有 walls 只补 wallId，不重建不覆盖 name/angle/thickness
 *  G10 往返不丢字段：outline/rotation/wallId；非法 outline 归 null
 *  G11 导出：buildProjectJSON 的 schema 跟随 SCHEMA，含 defaults/boardBody/boardDoor
 *  G12 多墙不炸：store.bom / cabinetFootprintArea(store.wall)
 *  G13 全程零 pageerror
 *  G14 创建点归属补充：generateCabinet / duplicateSelection / 多墙 paste 的 wallId
 *      （C3 三个创建点里 createCabinetFromPreset 在 G3，其余三个在 G14）
 *
 * 运行（默认端口 5183，与手册 §2/§6 其它回归脚本一致；可用 QA_BASE 覆盖）：
 *   node node_modules/vite/bin/vite.js --port 5183 --host 127.0.0.1
 *   node qa/_runner.mjs qa/regression20-m1.mjs --channel chromium
 *
 * 说明：每个 page.evaluate 独立 try/catch，未实现的 action / 缺失字段只让
 *       对应断言变红，不会中断整套脚本（便于统计红/绿分布）。
 * ============================================================= */
async (page) => {
  const BASE = process.env.QA_BASE || 'http://127.0.0.1:5183';
  const log = [];
  const ok = (n, c, e) => log.push((c ? 'PASS' : 'FAIL') + ' | ' + n + (e ? ' | ' + e : ''));
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror:' + String((e && e.message) || e).slice(0, 200)));

  /* 页面内执行 helper：任何异常都折成 { ok:false, err }，不让单组中断整套脚本 */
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
    try { return JSON.stringify(v).slice(0, 260); } catch (e) { return String(v); }
  };
  const miss = (g, keys) => {
    if (!g || !Array.isArray(g.fields)) return '';
    const m = keys.filter((k) => g.fields.indexOf(k) < 0);
    return m.length ? '缺少字段: ' + m.join(',') : '';
  };

  /* ---------- 引导：干净单墙 room ---------- */
  try {
    await page.setViewportSize({ width: 1500, height: 940 });
    await page.goto(BASE + '/?fresh=1', { waitUntil: 'load' });
    await page.waitForTimeout(1800);
    await page.waitForFunction(() => !!window.__design, null, { timeout: 15000 });
  } catch (e) {
    ok('G0 页面加载与调试钩子', false, '无法加载 ' + BASE + ' 或 window.__design 未挂载：' + String((e && e.message) || e).slice(0, 160));
    return log;
  }

  /* ================= G1 单墙身份（187 零破坏的根） ================= */
  const g1 = await run(() => {
    const s = window.__design;
    if (!s) return { ok: false, err: 'window.__design 未挂载' };
    const room = s.room;
    const canvas = s.canvases[s.currentCanvas];
    const aw = s.activeWall;
    return {
      ok: true,
      hasRoom: !!room,
      hasWall: !!s.wall,
      hasActive: !!aw,
      wallEqRoom: s.wall === room,
      roomEqCanvas: room === canvas,
      activeEqWalls0: !!(room && Array.isArray(room.walls) && room.walls[0] && aw === room.walls[0]),
    };
  });
  ok('G1.1 单墙身份：store.wall === store.room', gOk(g1) && g1.wallEqRoom,
    gErr(g1) || show({ hasWall: g1 && g1.hasWall, hasRoom: g1 && g1.hasRoom }));
  ok('G1.2 单墙身份：store.room === store.canvases[store.currentCanvas]', gOk(g1) && g1.roomEqCanvas,
    gErr(g1) || show({ hasRoom: g1 && g1.hasRoom }));
  ok('G1.3 单墙身份：store.activeWall === room.walls[0]', gOk(g1) && g1.hasActive && g1.activeEqWalls0,
    gErr(g1) || show({ hasActive: g1 && g1.hasActive }));

  /* ================= G2 房间形状 ================= */
  const WALL_FIELDS = ['id', 'name', 'angle', 'x', 'y', 'curve', 'thickness'];
  const g2 = await run(() => {
    const s = window.__design;
    const r = s.room || {};
    const walls = Array.isArray(r.walls) ? r.walls : [];
    const w0 = walls[0] || {};
    const has = (k) => Object.prototype.hasOwnProperty.call(w0, k);
    return {
      ok: true,
      wallsLen: walls.length,
      activeIdx: r.activeWallIdx,
      lenEqW: w0.length === r.w,
      heightEqH: w0.height === r.h,
      fields: ['id', 'name', 'angle', 'x', 'y', 'curve', 'thickness'].filter(has),
      thickness: w0.thickness,
      length: w0.length,
      roomW: r.w,
      roomH: r.h,
    };
  });
  ok('G2.1 单墙 room：walls.length === 1', gOk(g2) && g2.wallsLen === 1,
    gErr(g2) || show({ wallsLen: g2 && g2.wallsLen }));
  ok('G2.2 单墙 room：activeWallIdx === 0', gOk(g2) && g2.activeIdx === 0,
    gErr(g2) || show({ activeWallIdx: g2 && g2.activeIdx }));
  ok('G2.3 单墙 room：walls[0].length === room.w（真相源/镜像一致）', gOk(g2) && g2.lenEqW,
    gErr(g2) || show({ length: g2 && g2.length, roomW: g2 && g2.roomW }));
  ok('G2.4 单墙 room：walls[0].height === room.h', gOk(g2) && g2.heightEqH,
    gErr(g2) || show({ roomH: g2 && g2.roomH }));
  ok('G2.5 墙段字段齐全：id/name/angle/x/y/curve/thickness', gOk(g2) && g2.fields.length === WALL_FIELDS.length,
    gErr(g2) || miss(g2, WALL_FIELDS));
  ok('G2.6 墙厚默认 120mm', gOk(g2) && g2.thickness === 120,
    gErr(g2) || show({ thickness: g2 && g2.thickness }));

  /* ================= G3 新建对象归属 ================= */
  const g3 = await run(() => {
    const s = window.__design;
    s.resetCanvas();
    const r = s.room;
    const wallId0 = r.walls && r.walls[0] ? r.walls[0].id : 'NO_WALL';
    const cb = s.createCabinetFromPreset(0);
    const block = s.addBlock();
    return {
      ok: true,
      wallId0,
      cab: !!cb,
      cabWallId: cb ? (cb.wallId === undefined ? 'undefined' : cb.wallId) : 'NO_CAB',
      cabOutline: cb ? (cb.outline === undefined ? 'undefined' : cb.outline) : 'NO_CAB',
      cabRotation: cb ? (cb.rotation === undefined ? 'undefined' : cb.rotation) : 'NO_CAB',
      blockIsObj: !!block && typeof block === 'object',
      blockWallId: block ? (block.wallId === undefined ? 'undefined' : block.wallId) : 'NO_BLOCK',
      blocksLen: r.blocks ? r.blocks.length : -1,
      cabsLen: r.cabinets ? r.cabinets.length : -1,
    };
  });
  ok('G3.1 createCabinetFromPreset(0) 后柜体 wallId === walls[0].id', gOk(g3) && g3.cab && g3.cabWallId === g3.wallId0,
    gErr(g3) || show({ want: g3 && g3.wallId0, got: g3 && g3.cabWallId }));
  ok('G3.2 新柜 outline === null（矩形柜默认）', gOk(g3) && g3.cab && g3.cabOutline === null,
    gErr(g3) || show({ outline: g3 && g3.cabOutline }));
  ok('G3.3 新柜 rotation === 0', gOk(g3) && g3.cab && g3.cabRotation === 0,
    gErr(g3) || show({ rotation: g3 && g3.cabRotation }));
  ok('G3.4 addBlock() 返回的 block 带 wallId === walls[0].id', gOk(g3) && g3.blockIsObj && g3.blockWallId === g3.wallId0,
    gErr(g3) || show({ ret: g3 && g3.blockWallId, blocksLen: g3 && g3.blocksLen }));

  /* ================= G7 命名同步 ================= */
  const g7 = await run(() => {
    const s = window.__design;
    s.renameCanvas(0, '厨房');
    const r = s.room;
    return {
      ok: true,
      roomName: r.name,
      wallName: r.walls && r.walls[0] ? r.walls[0].name : 'NO_WALL',
    };
  });
  ok('G7.1 renameCanvas(0,"厨房") 后 room.name === "厨房"', gOk(g7) && g7.roomName === '厨房',
    gErr(g7) || show({ roomName: g7 && g7.roomName }));
  ok('G7.2 renameCanvas(0,"厨房") 后 walls[0].name === "厨房"', gOk(g7) && g7.wallName === '厨房',
    gErr(g7) || show({ wallName: g7 && g7.wallName }));

  /* ================= G6 尺寸同步（单墙） ================= */
  const g6 = await run(() => {
    const s = window.__design;
    s.setWallSize('w', 6000);
    const r1 = s.room;
    const i1 = r1.activeWallIdx || 0;
    const afterSet = {
      roomW: r1.w,
      wallLen: r1.walls && r1.walls[i1] ? r1.walls[i1].length : 'NO_WALL',
    };
    /* 镜像反推：直写兼容缓存 room.w(=wall.w)，commit 后应回写真相源 walls[].length */
    s.wall.w = 5555;
    s.commit();
    const r2 = s.room;
    const i2 = r2.activeWallIdx || 0;
    return {
      ok: true,
      afterSet,
      afterCommit: {
        roomW: r2.w,
        wallLen: r2.walls && r2.walls[i2] ? r2.walls[i2].length : 'NO_WALL',
      },
    };
  });
  ok('G6.1 setWallSize("w",6000) 后 room.w === 6000', gOk(g6) && g6.afterSet.roomW === 6000,
    gErr(g6) || show(g6 && g6.afterSet));
  ok('G6.2 setWallSize("w",6000) 后 walls[active].length === 6000（真相源）', gOk(g6) && g6.afterSet.wallLen === 6000,
    gErr(g6) || show(g6 && g6.afterSet));
  ok('G6.3 直写 store.wall.w=5555 再 commit() 后 walls[active].length === 5555（镜像反推）', gOk(g6) && g6.afterCommit.wallLen === 5555,
    gErr(g6) || show(g6 && g6.afterCommit));

  /* ================= G5-a undo/redo：单墙 room 快照 ================= */
  const g5a = await run(() => {
    const s = window.__design;
    s.createCabinetFromPreset(0);
    const before = s.room.cabinets.length;
    s.undo();
    const r1 = s.room;
    const afterUndo = {
      count: r1.cabinets.length,
      wallsLen: Array.isArray(r1.walls) ? r1.walls.length : -1,
      wallIsRoom: s.wall === s.room,
    };
    s.redo();
    return { ok: true, before, afterUndo, afterRedo: s.room.cabinets.length };
  });
  ok('G5.1 单墙 undo() 回退新增柜（room 快照生效）', gOk(g5a) && g5a.before >= 2 && g5a.afterUndo.count === g5a.before - 1,
    gErr(g5a) || show(g5a && { before: g5a.before, after: g5a.afterUndo }));
  ok('G5.2 单墙 undo() 后 store.wall 仍是 room 本体', gOk(g5a) && g5a.afterUndo.wallIsRoom && g5a.afterUndo.wallsLen === 1,
    gErr(g5a) || show(g5a && g5a.afterUndo));
  ok('G5.3 单墙 redo() 前滚恢复柜体', gOk(g5a) && g5a.afterRedo === g5a.before,
    gErr(g5a) || show({ before: g5a && g5a.before, after: g5a && g5a.afterRedo }));

  /* ================= G4 多墙：addWall / switchActiveWall ================= */
  const g4 = await run(() => {
    const s = window.__design;
    const baseCabs = s.room.cabinets.length;
    s.addWall();
    const r1 = s.room;
    const afterAdd = {
      wallsLen: r1.walls ? r1.walls.length : -1,
      activeIdx: r1.activeWallIdx,
      roomW: r1.w,
      wall1Len: r1.walls && r1.walls[1] ? r1.walls[1].length : 'NO_WALL',
      wall0Id: r1.walls && r1.walls[0] ? r1.walls[0].id : 'NO_WALL',
    };
    s.switchActiveWall(1);
    const wallBId = s.activeWall ? s.activeWall.id : 'NO_ACTIVE';
    const newCab = s.createCabinetFromPreset(0);
    const viewB = s.wall;
    const cabIdsB = viewB && Array.isArray(viewB.cabinets) ? viewB.cabinets.map((c) => c.id) : [];
    s.switchActiveWall(0);
    const r3 = s.room;
    const viewA = s.wall;
    const cabIdsA = viewA && Array.isArray(viewA.cabinets) ? viewA.cabinets.map((c) => c.id) : [];
    const wallAId = r3.walls && r3.walls[0] ? r3.walls[0].id : 'NO_WALL';
    const roomCabIdsA = r3.cabinets.filter((c) => c.wallId === wallAId).map((c) => c.id);
    const i3 = r3.activeWallIdx || 0;
    return {
      ok: true,
      baseCabs,
      afterAdd,
      wallBId,
      newCabId: newCab ? newCab.id : 'NO_CAB',
      newCabWallId: newCab ? (newCab.wallId === undefined ? 'undefined' : newCab.wallId) : 'NO_CAB',
      cabIdsB,
      roomCabCount: r3.cabinets.length,
      afterSwitch: {
        activeIdx: i3,
        activeWallId: s.activeWall ? s.activeWall.id : 'NO_ACTIVE',
        wallAId,
        viewALen: cabIdsA.length,
        roomW: r3.w,
        wall0Len: r3.walls && r3.walls[0] ? r3.walls[0].length : 'NO_WALL',
      },
      cabIdsA,
      roomCabIdsA,
    };
  });
  ok('G4.1 addWall() 后 walls.length === 2', gOk(g4) && g4.afterAdd.wallsLen === 2,
    gErr(g4) || show(g4 && g4.afterAdd));
  ok('G4.2 addWall() 后 activeWallIdx === 1（自动切到新墙）', gOk(g4) && g4.afterAdd.activeIdx === 1,
    gErr(g4) || show({ activeIdx: g4 && g4.afterAdd.activeIdx }));
  ok('G4.3 addWall() 后 room.w === walls[1].length（镜像）', gOk(g4) && g4.afterAdd.roomW === g4.afterAdd.wall1Len,
    gErr(g4) || show({ roomW: g4 && g4.afterAdd.roomW, wall1Len: g4 && g4.afterAdd.wall1Len }));
  ok('G4.4 新柜只挂新墙：cabinet.wallId === walls[1].id', gOk(g4) && g4.newCabId !== 'NO_CAB' && g4.newCabWallId === g4.wallBId,
    gErr(g4) || show({ want: g4 && g4.wallBId, got: g4 && g4.newCabWallId }));
  ok('G4.5 新墙立面视图 store.wall.cabinets 只含新墙的柜', gOk(g4) && g4.cabIdsB.length === 1 && g4.cabIdsB[0] === g4.newCabId,
    gErr(g4) || show({ want: g4 && g4.newCabId, got: g4 && g4.cabIdsB }));
  ok('G4.6 switchActiveWall(0) 后 activeWallIdx / activeWall 指向墙 A', gOk(g4) && g4.afterSwitch.activeIdx === 0 && g4.afterSwitch.activeWallId === g4.afterSwitch.wallAId,
    gErr(g4) || show(g4 && g4.afterSwitch));
  ok('G4.7 切到墙 A 后 store.wall.cabinets 只含墙 A 的柜（wallId 过滤生效）',
    gOk(g4) && g4.afterSwitch.viewALen === g4.baseCabs && g4.afterSwitch.viewALen === g4.roomCabIdsA.length,
    gErr(g4) || show({ viewALen: g4 && g4.afterSwitch.viewALen, wallACabs: g4 && g4.roomCabIdsA.length, baseCabs: g4 && g4.baseCabs }));
  ok('G4.8 room.cabinets 为两墙合计（不被合成视图截断）', gOk(g4) && g4.roomCabCount === g4.baseCabs + 1,
    gErr(g4) || show({ roomCabCount: g4 && g4.roomCabCount, baseCabs: g4 && g4.baseCabs }));
  ok('G4.9 切墙后 room.w 跟随活动墙（=== walls[0].length）', gOk(g4) && g4.afterSwitch.roomW === g4.afterSwitch.wall0Len,
    gErr(g4) || show({ roomW: g4 && g4.afterSwitch.roomW, wall0Len: g4 && g4.afterSwitch.wall0Len }));

  /* ================= G5-b undo/redo：多墙 room 快照 ================= */
  const g5b = await run(() => {
    const s = window.__design;
    const r0 = s.room;
    if (!r0 || !r0.walls || r0.walls.length < 2) return { ok: false, err: '多墙状态未建立（依赖 G4）' };
    const wallAId = r0.walls[0].id;
    const wallBId = r0.walls[1].id;
    const baseA = r0.cabinets.filter((c) => c.wallId === wallAId).length;
    const cabB = r0.cabinets.find((c) => c.wallId === wallBId) || null;
    s.undo();
    const r1 = s.room;
    const view1 = s.wall;
    const afterUndo = {
      wallsLen: r1.walls ? r1.walls.length : -1,
      activeIdx: r1.activeWallIdx,
      activeWallId: s.activeWall ? s.activeWall.id : 'NO_ACTIVE',
      roomCabs: r1.cabinets.length,
      cabBStillThere: !!(cabB && r1.cabinets.some((c) => c.id === cabB.id)),
      viewWallId: view1 ? view1.id : 'NO_VIEW',
      viewCabLen: view1 && Array.isArray(view1.cabinets) ? view1.cabinets.length : -1,
      baseA,
      wallAId,
      wallBId,
    };
    s.redo();
    const r2 = s.room;
    const cabB2 = r2.cabinets.find((c) => c.wallId === wallBId) || null;
    const afterRedo = {
      wallsLen: r2.walls ? r2.walls.length : -1,
      activeIdx: r2.activeWallIdx,
      roomCabs: r2.cabinets.length,
      cabBBack: !!cabB2,
      cabBWallId: cabB2 ? cabB2.wallId : 'NO_CAB',
      wallBId,
    };
    return { ok: true, afterUndo, afterRedo };
  });
  ok('G5.4 多墙 undo()：walls 数保持 2（加墙不被误撤销）', gOk(g5b) && g5b.afterUndo.wallsLen === 2,
    gErr(g5b) || show({ walls: g5b && g5b.afterUndo.wallsLen }));
  ok('G5.5 多墙 undo()：activeWallIdx 回到加柜前的 1', gOk(g5b) && g5b.afterUndo.activeIdx === 1,
    gErr(g5b) || show({ activeIdx: g5b && g5b.afterUndo.activeIdx }));
  ok('G5.6 多墙 undo()：新墙柜体移除、墙 A 柜不受影响',
    gOk(g5b) && !g5b.afterUndo.cabBStillThere && g5b.afterUndo.roomCabs === g5b.afterUndo.baseA && g5b.afterUndo.viewCabLen === 0,
    gErr(g5b) || show({ still: g5b && g5b.afterUndo.cabBStillThere, cabs: g5b && g5b.afterUndo.roomCabs, baseA: g5b && g5b.afterUndo.baseA }));
  ok('G5.7 多墙 redo() 前滚恢复柜体（合计 +1、walls 仍 2）',
    gOk(g5b) && g5b.afterRedo.wallsLen === 2 && g5b.afterRedo.roomCabs === g5b.afterUndo.baseA + 1,
    gErr(g5b) || show({ walls: g5b && g5b.afterRedo.wallsLen, cabs: g5b && g5b.afterRedo.roomCabs }));
  ok('G5.8 多墙 redo() 后柜体归属仍是墙 B', gOk(g5b) && g5b.afterRedo.cabBBack && g5b.afterRedo.cabBWallId === g5b.afterRedo.wallBId,
    gErr(g5b) || show({ back: g5b && g5b.afterRedo.cabBBack, wallId: g5b && g5b.afterRedo.cabBWallId }));

  /* ================= G12 多墙状态下 BOM / 报价不炸 ================= */
  const g12 = await run(async () => {
    const s = window.__design;
    const out = { ok: true, wallsLen: s.room.walls ? s.room.walls.length : -1 };
    try {
      const b = s.bom;
      out.bomParts = b && Array.isArray(b.parts) ? b.parts.length : -1;
      out.bomErr = '';
    } catch (e) {
      out.bomErr = String((e && e.message) || e);
      out.bomParts = -1;
    }
    try {
      const { cabinetFootprintArea } = await import('/src/core/parts.js');
      const area = cabinetFootprintArea(s.wall);
      out.area = area;
      out.areaOk = Number.isFinite(area) && area > 0;
      out.areaErr = '';
    } catch (e) {
      out.areaErr = String((e && e.message) || e);
      out.areaOk = false;
    }
    return out;
  });
  ok('G12.1 多墙状态下 store.bom 可计算（不抛错且有板件）',
    gOk(g12) && g12.wallsLen === 2 && !g12.bomErr && g12.bomParts > 0,
    gErr(g12) || show({ walls: g12 && g12.wallsLen, err: g12 && g12.bomErr, parts: g12 && g12.bomParts }));
  ok('G12.2 多墙状态下 cabinetFootprintArea(store.wall) 不抛错且面积 > 0',
    gOk(g12) && !g12.areaErr && g12.areaOk === true,
    gErr(g12) || show({ err: g12 && g12.areaErr, area: g12 && g12.area }));

  /* ================= G11 导出侧 schema / 字段 ================= */
  const g11 = await run(async () => {
    const s = window.__design;
    const { buildProjectJSON } = await import('/src/core/exporters.js');
    const { SCHEMA } = await import('/src/core/persist.js');
    const parsed = JSON.parse(buildProjectJSON(s));
    const canv = (parsed.canvases || [])[s.currentCanvas] || {};
    return {
      ok: true,
      schema: parsed.schema,
      SCHEMA,
      hasDefaults: !!(parsed.defaults && typeof parsed.defaults === 'object'),
      hasBoardBody: typeof parsed.boardBody === 'string' && parsed.boardBody.length > 0,
      hasBoardDoor: typeof parsed.boardDoor === 'string' && parsed.boardDoor.length > 0,
      boardBodyEq: parsed.boardBody === s.boardBody,
      boardDoorEq: parsed.boardDoor === s.boardDoor,
      wallsLen: Array.isArray(canv.walls) ? canv.walls.length : -1,
      roomWallsLen: s.room.walls ? s.room.walls.length : -1,
      activeIdxEq: canv.activeWallIdx === s.room.activeWallIdx,
    };
  });
  ok('G11.1 buildProjectJSON(store).schema === SCHEMA（3）', gOk(g11) && g11.schema === g11.SCHEMA,
    gErr(g11) || show({ got: g11 && g11.schema, want: g11 && g11.SCHEMA }));
  ok('G11.2 工程 JSON 含 defaults（顶部/底部留空）', gOk(g11) && g11.hasDefaults,
    gErr(g11) || show({ defaults: g11 && g11.hasDefaults }));
  ok('G11.3 工程 JSON 含 boardBody / boardDoor 且与 store 一致',
    gOk(g11) && g11.hasBoardBody && g11.hasBoardDoor && g11.boardBodyEq && g11.boardDoorEq,
    gErr(g11) || show({ body: g11 && g11.hasBoardBody, door: g11 && g11.hasBoardDoor }));
  ok('G11.4 工程 JSON 保留 room.walls / activeWallIdx（多墙可往返）',
    gOk(g11) && g11.wallsLen === g11.roomWallsLen && g11.wallsLen === 2 && g11.activeIdxEq,
    gErr(g11) || show({ walls: g11 && g11.wallsLen, roomWalls: g11 && g11.roomWallsLen }));

  /* ================= G8 旧工程迁移（SCHEMA 2 → 3） ================= */
  const oldPayload = {
    app: 'guifang',
    schema: 2,
    canvases: [{
      id: 'c1', name: '旧', w: 3000, h: 2600, blocks: [],
      cabinets: [{
        id: 'cb1', x: 0, y: 0, w: 900, h: 2400, d: 600,
        cells: [{ x: 0, y: 0, w: 900, h: 2300, type: 'open' }],
      }],
    }],
  };
  const g8 = await run(async (payload) => {
    const { normalizeProject, SCHEMA } = await import('/src/core/persist.js');
    const res = normalizeProject(payload);
    if (!res || !res.ok) return { ok: false, err: 'normalizeProject 失败: ' + (res && res.reason) };
    const r = res.data.canvases[0];
    const walls = Array.isArray(r.walls) ? r.walls : [];
    const w0 = walls[0] || {};
    const cb = (r.cabinets || [])[0] || {};
    return {
      ok: true,
      SCHEMA,
      wallsLen: walls.length,
      activeIdx: r.activeWallIdx,
      w0len: w0.length,
      w0height: w0.height,
      w0thick: w0.thickness,
      roomW: r.w,
      roomH: r.h,
      roomName: r.name,
      cbWallId: cb.wallId,
      wallId: w0.id,
    };
  }, oldPayload);
  ok('G8.1 SCHEMA === 3', gOk(g8) && g8.SCHEMA === 3,
    gErr(g8) || show({ SCHEMA: g8 && g8.SCHEMA }));
  ok('G8.2 旧工程迁移后 room 有 walls 且为 1 面', gOk(g8) && g8.wallsLen === 1,
    gErr(g8) || show({ wallsLen: g8 && g8.wallsLen }));
  ok('G8.3 迁移后 activeWallIdx === 0', gOk(g8) && g8.activeIdx === 0,
    gErr(g8) || show({ activeIdx: g8 && g8.activeIdx }));
  ok('G8.4 迁移墙尺寸取旧 canvas 的 w/h（length=3000 / height=2600）', gOk(g8) && g8.w0len === 3000 && g8.w0height === 2600,
    gErr(g8) || show({ length: g8 && g8.w0len, height: g8 && g8.w0height }));
  ok('G8.5 迁移后 room.w/h 镜像旧尺寸 3000/2600', gOk(g8) && g8.roomW === 3000 && g8.roomH === 2600,
    gErr(g8) || show({ roomW: g8 && g8.roomW, roomH: g8 && g8.roomH }));
  ok('G8.6 迁移墙厚默认 120mm', gOk(g8) && g8.w0thick === 120,
    gErr(g8) || show({ thickness: g8 && g8.w0thick }));
  ok('G8.7 旧柜体补 wallId === walls[0].id', gOk(g8) && g8.wallsLen === 1 && g8.cbWallId === g8.wallId,
    gErr(g8) || show({ want: g8 && g8.wallId, got: g8 && g8.cbWallId }));

  /* ================= G9 迁移幂等（已有 walls 只补 wallId） ================= */
  const g9 = await run(async (payload) => {
    const { normalizeProject } = await import('/src/core/persist.js');
    const a = normalizeProject(payload);
    if (!a || !a.ok) return { ok: false, err: '首次 normalizeProject 失败: ' + (a && a.reason) };
    const first = JSON.parse(JSON.stringify(a.data));
    const w0 = first.canvases[0].walls[0];
    const origId = w0.id;
    /* 手动改墙段字段，验证二次 normalize 不会被迁移逻辑重建/覆盖 */
    w0.name = '旧墙改名';
    w0.angle = 90;
    w0.thickness = 200;
    const cbWallId0 = first.canvases[0].cabinets[0].wallId;
    const b = normalizeProject(first);
    if (!b || !b.ok) return { ok: false, err: '二次 normalizeProject 失败: ' + (b && b.reason) };
    const r = b.data.canvases[0];
    const w = (r.walls || [])[0] || {};
    return {
      ok: true,
      wallsLen: (r.walls || []).length,
      origId,
      id: w.id,
      idSame: w.id === origId,
      name: w.name,
      angle: w.angle,
      thickness: w.thickness,
      cbWallId: (r.cabinets || [])[0] ? (r.cabinets || [])[0].wallId : 'NO_CAB',
      cbWallId0,
    };
  }, oldPayload);
  ok('G9.1 二次 normalize 后 walls 仍为 1（不重建）', gOk(g9) && g9.wallsLen === 1,
    gErr(g9) || show({ wallsLen: g9 && g9.wallsLen }));
  ok('G9.2 二次 normalize 后 walls[0].id 不变', gOk(g9) && g9.idSame,
    gErr(g9) || show({ orig: g9 && g9.origId, got: g9 && g9.id }));
  ok('G9.3 二次 normalize 不覆盖 wall.name', gOk(g9) && g9.name === '旧墙改名',
    gErr(g9) || show({ name: g9 && g9.name }));
  ok('G9.4 二次 normalize 保留 wall.angle=90', gOk(g9) && g9.angle === 90,
    gErr(g9) || show({ angle: g9 && g9.angle }));
  ok('G9.5 二次 normalize 保留 wall.thickness=200', gOk(g9) && g9.thickness === 200,
    gErr(g9) || show({ thickness: g9 && g9.thickness }));
  ok('G9.6 二次 normalize 保留柜体 wallId', gOk(g9) && g9.cbWallId === g9.cbWallId0,
    gErr(g9) || show({ want: g9 && g9.cbWallId0, got: g9 && g9.cbWallId }));

  /* ================= G10 往返不丢字段 / 非法 outline 归 null ================= */
  const outline65 = [];
  for (let i = 0; i < 65; i++) outline65.push({ x: i * 10, y: 0 });
  const outlinePayload = {
    app: 'guifang',
    schema: 3,
    canvases: [{
      id: 'c3', name: '轮廓测试', w: 3600, h: 2800, activeWallIdx: 0,
      walls: [{ id: 'wA', name: '墙 A', length: 3600, height: 2800, angle: 0, x: 0, y: 0, curve: null, thickness: 120 }],
      blocks: [],
      cabinets: [
        {
          id: 'cbOK', name: '异形柜', x: 0, y: 0, w: 900, h: 2400, d: 600,
          wallId: 'wA', rotation: 45,
          outline: [{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 600, y: 600, r: 100 }],
          cells: [{ x: 0, y: 0, w: 900, h: 2300, type: 'open' }],
        },
        {
          id: 'cbEmpty', name: '空轮廓', x: 1500, y: 0, w: 900, h: 2400, d: 600,
          wallId: 'wA', rotation: 0, outline: [],
          cells: [{ x: 0, y: 0, w: 900, h: 2300, type: 'open' }],
        },
        {
          id: 'cbTooMany', name: '点太多', x: 0, y: 0, w: 900, h: 2400, d: 600,
          wallId: 'wA', rotation: 0, outline: outline65,
          cells: [{ x: 0, y: 0, w: 900, h: 2300, type: 'open' }],
        },
        {
          id: 'cbNoY', name: '缺 y', x: 0, y: 0, w: 900, h: 2400, d: 600,
          wallId: 'wA', rotation: 0, outline: [{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 600 }],
          cells: [{ x: 0, y: 0, w: 900, h: 2300, type: 'open' }],
        },
      ],
    }],
  };
  const g10 = await run(async (payload) => {
    const { normalizeProject } = await import('/src/core/persist.js');
    const res = normalizeProject(payload);
    if (!res || !res.ok) return { ok: false, err: 'normalizeProject 失败: ' + (res && res.reason) };
    const r = res.data.canvases[0];
    const byId = {};
    (r.cabinets || []).forEach((c) => { byId[c.id] = c; });
    const okCb = byId.cbOK || {};
    const ol = okCb.outline;
    return {
      ok: true,
      wallsLen: Array.isArray(r.walls) ? r.walls.length : -1,
      outlineIsArray: Array.isArray(ol),
      outlineLen: Array.isArray(ol) ? ol.length : -1,
      p0: Array.isArray(ol) && ol[0] ? { x: ol[0].x, y: ol[0].y } : null,
      p2: Array.isArray(ol) && ol[2] ? { x: ol[2].x, y: ol[2].y, r: ol[2].r === undefined ? 'undefined' : ol[2].r } : null,
      rotation: okCb.rotation === undefined ? 'undefined' : okCb.rotation,
      wallId: okCb.wallId === undefined ? 'undefined' : okCb.wallId,
      wallAId: r.walls && r.walls[0] ? r.walls[0].id : null,
      emptyIsNull: !!(byId.cbEmpty && byId.cbEmpty.outline === null),
      tooManyIsNull: !!(byId.cbTooMany && byId.cbTooMany.outline === null),
      noYIsNull: !!(byId.cbNoY && byId.cbNoY.outline === null),
      emptyVal: byId.cbEmpty ? String(byId.cbEmpty.outline) : 'MISSING',
      tooManyVal: byId.cbTooMany && Array.isArray(byId.cbTooMany.outline) ? 'array[' + byId.cbTooMany.outline.length + ']' : String(byId.cbTooMany && byId.cbTooMany.outline),
      noYVal: byId.cbNoY ? String(byId.cbNoY.outline) : 'MISSING',
    };
  }, outlinePayload);
  ok('G10.1 合法 outline 往返保留且为 3 点', gOk(g10) && g10.outlineIsArray && g10.outlineLen === 3,
    gErr(g10) || show({ isArray: g10 && g10.outlineIsArray, len: g10 && g10.outlineLen }));
  ok('G10.2 outline 顶点坐标往返保留（x/y）',
    gOk(g10) && !!g10.p0 && !!g10.p2 && g10.p0.x === 0 && g10.p0.y === 0 && g10.p2.x === 600 && g10.p2.y === 600,
    gErr(g10) || show({ p0: g10 && g10.p0, p2: g10 && g10.p2 }));
  ok('G10.3 outline 顶点圆角 r=100 往返保留', gOk(g10) && !!g10.p2 && g10.p2.r === 100,
    gErr(g10) || show({ r: g10 && g10.p2 && g10.p2.r }));
  ok('G10.4 rotation=45 往返保留', gOk(g10) && g10.rotation === 45,
    gErr(g10) || show({ rotation: g10 && g10.rotation }));
  ok('G10.5 wallId 往返保留', gOk(g10) && g10.wallId === 'wA',
    gErr(g10) || show({ wallId: g10 && g10.wallId }));
  ok('G10.6 非法 outline：[] → null', gOk(g10) && g10.emptyIsNull,
    gErr(g10) || show({ got: g10 && g10.emptyVal }));
  ok('G10.7 非法 outline：点数 > 64 → null', gOk(g10) && g10.tooManyIsNull,
    gErr(g10) || show({ got: g10 && g10.tooManyVal }));
  ok('G10.8 非法 outline：顶点缺 y → null', gOk(g10) && g10.noYIsNull,
    gErr(g10) || show({ got: g10 && g10.noYVal }));

  /* ================= G14 创建点归属补充（C3 其余三个创建点） ================= */
  /* 前置：G5b 的 redo() 会把 activeWallIdx 还原成「撤销前」状态（= 墙 A，G4 结束时切到了墙 A），
   * 这里显式切到墙 B（空位充足），验证创建点归属跟随当前活动墙。G14.3 会 addWall 出墙 C。 */
  const g14a = await run(() => {
    const s = window.__design;
    s.switchActiveWall(1);
    const activeId = s.activeWall ? s.activeWall.id : 'NO_ACTIVE';
    const block = s.addBlock();
    if (!block) return { ok: false, err: 'addBlock 返回 null（活动墙无空位）' };
    const cb = s.generateCabinet(block.id, { depth: 600 });
    return {
      ok: true,
      activeId,
      blockWallId: block.wallId === undefined ? 'undefined' : block.wallId,
      cb: !!cb,
      cbWallId: cb ? (cb.wallId === undefined ? 'undefined' : cb.wallId) : 'NO_CAB',
      cbOutline: cb ? (cb.outline === undefined ? 'undefined' : cb.outline) : 'NO_CAB',
      cbRotation: cb ? (cb.rotation === undefined ? 'undefined' : cb.rotation) : 'NO_CAB',
    };
  });
  ok('G14.1 addBlock() → generateCabinet() 后柜体 wallId === 当前活动墙 id',
    gOk(g14a) && g14a.cb && g14a.cbWallId === g14a.activeId,
    gErr(g14a) || show({ want: g14a && g14a.activeId, got: g14a && g14a.cbWallId, block: g14a && g14a.blockWallId }));

  const g14b = await run(() => {
    const s = window.__design;
    const activeId = s.activeWall ? s.activeWall.id : 'NO_ACTIVE';
    const onWall = s.room.cabinets.filter((c) => c.wallId === activeId);
    const src = onWall[onWall.length - 1];
    if (!src) return { ok: false, err: '活动墙上没有可复制的柜体' };
    /* M2 起 addWall() 默认长 3000（链式 L 型），墙 B 可能已被 G4/G14.1 占满 →
     * 复制会按设计返回 []（「墙面已没有足够空位」）。这里先把活动墙加长，保证有空位。 */
    if (typeof s.setWallProp === 'function') s.setWallProp(activeId, 'length', 9000);
    s.setSelection({ type: 'cabinet', id: src.id });
    /* 先给原件一个 rotation=45：验证副本继承 rotation，同时 outline 仍保持 null */
    if (typeof s.setCabinetRotation === 'function') s.setCabinetRotation(src.id, 45);
    const srcRotation = src.rotation;
    const made = s.duplicateSelection();
    const copy = Array.isArray(made) && made.length ? made[0] : null;
    return {
      ok: true,
      activeId,
      srcId: src.id,
      srcRotation: srcRotation === undefined ? 'undefined' : srcRotation,
      madeLen: Array.isArray(made) ? made.length : -1,
      copyId: copy ? copy.id : 'NO_COPY',
      copyWallId: copy ? (copy.wallId === undefined ? 'undefined' : copy.wallId) : 'NO_COPY',
      copyOutline: copy ? (copy.outline === undefined ? 'undefined' : copy.outline) : 'NO_COPY',
      copyRotation: copy ? (copy.rotation === undefined ? 'undefined' : copy.rotation) : 'NO_COPY',
    };
  });
  ok('G14.2 duplicateSelection() 副本 wallId === 活动墙 id 且 outline:null / rotation 保留',
    gOk(g14b) && g14b.copyId !== 'NO_COPY' && g14b.copyWallId === g14b.activeId
      && g14b.copyOutline === null && g14b.srcRotation === 45 && g14b.copyRotation === 45,
    gErr(g14b) || show({
      activeId: g14b && g14b.activeId, got: g14b && g14b.copyWallId,
      outline: g14b && g14b.copyOutline, rot: g14b && g14b.copyRotation,
    }));

  const g14c = await run(() => {
    const s = window.__design;
    const srcWallId = s.activeWall ? s.activeWall.id : 'NO_ACTIVE'; // 复制源所在墙 = 墙 B
    const onWall = s.room.cabinets.filter((c) => c.wallId === srcWallId);
    const src = onWall[onWall.length - 1];
    if (!src) return { ok: false, err: '活动墙上没有可复制的柜体' };
    s.setSelection({ type: 'cabinet', id: src.id });
    const copied = s.copySelection();
    s.addWall();                                                    // 新墙 C，active 切到新墙
    const newActiveId = s.activeWall ? s.activeWall.id : 'NO_ACTIVE';
    const made = s.paste();                                         // 粘贴到新活动墙
    const copy = Array.isArray(made) && made.length ? made[0] : null;
    return {
      ok: true,
      copied,
      srcWallId,
      newActiveId,
      wallsLen: s.room.walls ? s.room.walls.length : -1,
      activeIdx: s.room.activeWallIdx,
      madeLen: Array.isArray(made) ? made.length : -1,
      copyId: copy ? copy.id : 'NO_COPY',
      copyWallId: copy ? (copy.wallId === undefined ? 'undefined' : copy.wallId) : 'NO_COPY',
    };
  });
  ok('G14.3 多墙 paste()：副本 wallId === 新活动墙 id（跟随活动墙，而非原件墙）',
    gOk(g14c) && g14c.copied > 0 && g14c.newActiveId !== 'NO_ACTIVE' && g14c.copyId !== 'NO_COPY'
      && g14c.copyWallId === g14c.newActiveId && g14c.copyWallId !== g14c.srcWallId,
    gErr(g14c) || show({
      newActive: g14c && g14c.newActiveId, srcWall: g14c && g14c.srcWallId,
      got: g14c && g14c.copyWallId, made: g14c && g14c.madeLen, walls: g14c && g14c.wallsLen,
    }));

  /* ================= G13 全程零 pageerror ================= */
  ok('G13.1 全程零 pageerror', errs.length === 0, errs.slice(0, 3).join(' / '));

  return log;
}
