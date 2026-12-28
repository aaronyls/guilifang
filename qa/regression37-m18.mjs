/* =============================================================
 * M18 回归：墙厚自定义 + 门窗洞口（store / 2D 平面图 / 3D 开洞 / 右栏 / 导出 / 持久化）
 *
 * 判定要点：
 *   G1 墙厚：store 夹取 60–400；右栏输入框可改；2D 墙带宽度与 3D thick3d 同步
 *   G2 洞口 UI：墙面面板「＋门洞 / ＋窗洞」落库并选中；图层树有行有删除按钮
 *   G3 2D：门扇/开启弧、窗三线、点选洞口、沿墙拖动、撤销恢复
 *   G4 约束：宽/高/窗台夹取；缩短墙长 / 降墙高后洞口自动夹回；重置画布清空洞口
 *   G5 3D：墙身分块数（门 3 / 窗 4 / 两洞 6）、门窗套件数、窗玻璃 1；墙厚变化同步
 *   G6 持久化 / 导出：工程 JSON 往返保留墙厚与洞口；平面导出 data-opening、立面含门窗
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
  await page.waitForTimeout(500);

  /* ================= G1 墙厚：store + 右栏输入 + 2D ================= */
  const g1 = await run(() => {
    const s = window.__design;
    s.resetCanvas();
    const wid = s.activeWallId;
    s.setSelection({ type: 'wall', wallId: wid });
    s.setWallProp(wid, 'thickness', 240);
    const t240 = s.activeWall.thickness;
    s.setWallProp(wid, 'thickness', 999);
    const tMax = s.activeWall.thickness;
    s.setWallProp(wid, 'thickness', 10);
    const tMin = s.activeWall.thickness;
    s.setWallProp(wid, 'thickness', 200);
    return { ok: true, wid, t240, tMax, tMin, now: s.activeWall.thickness };
  });
  ok('G1.1 墙厚可改：240 生效，夹取 60–400', g1.ok && g1.t240 === 240 && g1.tMax === 400 && g1.tMin === 60, JSON.stringify(g1));
  ok('G1.2 改回 200 生效', g1.ok && g1.now === 200, JSON.stringify(g1.now));
  await page.waitForTimeout(450);
  const g1dom = await run(() => {
    const svg = document.querySelector('.canvas-stage svg');
    const wallLine = svg && svg.querySelector('[data-wall] line');
    const input = document.querySelector('[data-role="wall-thickness"] input');
    const bar = document.querySelector('.statusbar');
    return {
      ok: true,
      stroke: wallLine ? Number(wallLine.getAttribute('stroke-width')) : null,
      hasInput: !!input,
      inputVal: input ? input.value : null,
      status: bar ? bar.textContent : '',
      fields: [...document.querySelectorAll('[data-role="wall-thickness"] label')].map((l) => l.textContent.trim()),
    };
  });
  ok('G1.3 右栏出现「墙厚」输入框（当前值 200）', g1dom.ok && g1dom.hasInput && g1dom.inputVal === '200' && g1dom.fields.some((t) => t.includes('墙厚')),
    JSON.stringify({ inputVal: g1dom.inputVal, fields: g1dom.fields }));
  ok('G1.4 2D 平面图墙带宽度 = 墙厚 200', g1dom.ok && g1dom.stroke === 200, String(g1dom.stroke));
  ok('G1.5 状态栏显示墙厚', g1dom.ok && /墙厚 200 mm/.test(g1dom.status), g1dom.status.slice(0, 120));

  /* 通过右栏输入框改墙厚（用户真实路径） */
  const thkInput = page.locator('[data-role="wall-thickness"] input');
  await thkInput.fill('280');
  await thkInput.press('Enter');
  await page.waitForTimeout(400);
  const g1ui = await run(() => ({ ok: true, t: window.__design.activeWall.thickness }));
  ok('G1.6 右栏输入 280 回车 → wall.thickness = 280', g1ui.ok && g1ui.t === 280, JSON.stringify(g1ui));

  /* ================= G2 墙面面板添加洞口（UI） ================= */
  await run(() => { const s = window.__design; s.setSelection({ type: 'wall', wallId: s.activeWallId }); });
  await page.waitForTimeout(350);
  await page.locator('[data-role="add-door"]').click();
  await page.waitForTimeout(450);
  const g2a = await run(() => {
    const s = window.__design;
    const op = s.curOpening;
    return { ok: true, sel: s.selection, op, n: s.activeWall.openings.length, rows: document.querySelectorAll('[data-opening-row]').length };
  });
  ok('G2.1 点「＋门洞」→ 落库一个门洞并切到该洞口选中态',
    g2a.ok && g2a.n === 1 && g2a.op && g2a.op.kind === 'door' && g2a.op.w === 900 && g2a.op.h === 2100 && g2a.op.sill === 0
    && g2a.sel && g2a.sel.type === 'opening', JSON.stringify({ sel: g2a.sel, op: g2a.op }));
  ok('G2.2 选中洞口后面板显示洞口编辑区（洞口类型 门洞/窗洞）',
    g2a.ok && (await page.locator('.right .el-radio-button', { hasText: '门洞' }).count()) > 0
    && (await page.locator('.right .el-radio-button', { hasText: '窗洞' }).count()) > 0);

  await run(() => { const s = window.__design; s.setSelection({ type: 'wall', wallId: s.activeWallId }); });
  await page.waitForTimeout(350);
  await page.locator('[data-role="add-window"]').click();
  await page.waitForTimeout(450);
  const g2b = await run(() => {
    const s = window.__design;
    const w = s.activeWall;
    const wn = w.openings.find((o) => o.kind === 'window');
    const treeRows = [...document.querySelectorAll('.layer-tree .row.op-row')].map((el) => el.textContent.trim().replace(/\s+/g, ' '));
    const delCnt = document.querySelectorAll('.layer-tree .row.op-row .del').length;
    return { ok: true, n: w.openings.length, wn, treeRows, delCnt, sel: s.selection };
  });
  ok('G2.3 再点「＋窗洞」→ 共 2 个洞口；窗默认 1200×1500、窗台 900',
    g2b.ok && g2b.n === 2 && g2b.wn && g2b.wn.w === 1200 && g2b.wn.h === 1500 && g2b.wn.sill === 900, JSON.stringify(g2b.wn));
  ok('G2.4 图层树出现 2 行洞口，每行都有删除按钮',
    g2b.ok && g2b.treeRows.length === 2 && g2b.delCnt === 2 && g2b.treeRows.some((t) => t.includes('门洞')) && g2b.treeRows.some((t) => t.includes('窗洞')),
    JSON.stringify(g2b.treeRows));

  /* ================= G3 2D 平面图：符号 + 点选 + 拖动 + 撤销 ================= */
  await run(() => { const s = window.__design; s.setSelection({ type: 'wall', wallId: s.activeWallId }); });
  await page.waitForTimeout(450);
  const g3dom = await run(() => {
    const s = window.__design;
    const w = s.activeWall;
    const d = w.openings.find((o) => o.kind === 'door');
    const wn = w.openings.find((o) => o.kind === 'window');
    const gD = document.querySelector(`[data-opening="${d.id}"][data-opening-wall="${w.id}"]`);
    const gW = document.querySelector(`[data-opening="${wn.id}"][data-opening-wall="${w.id}"]`);
    return {
      ok: true, wallId: w.id, dId: d.id, wId: wn.id,
      total: document.querySelectorAll('[data-opening]').length,
      doorArc: gD ? gD.querySelectorAll('path').length : 0,
      doorLeaf: gD ? gD.querySelectorAll('line').length : 0,
      winLines: gW ? gW.querySelectorAll('line').length : 0,
      winRect: gW ? gW.querySelectorAll('rect').length : 0,
      svgHas: !!document.querySelector('.canvas-stage svg'),
    };
  });
  ok('G3.1 平面图渲染 2 个洞口符号（门：门扇线+开启弧；窗：窗框+中线）',
    g3dom.ok && g3dom.total === 2 && g3dom.doorArc >= 1 && g3dom.doorLeaf >= 2 && g3dom.winLines >= 1 && g3dom.winRect >= 1,
    JSON.stringify(g3dom));

  /* 真实点击门洞的墙带矩形 → 选中该洞口 */
  await run(() => { const s = window.__design; s.setSelection({ type: 'wall', wallId: s.activeWallId }); });
  await page.waitForTimeout(300);
  const doorRect = page.locator(`[data-opening="${g3dom.dId}"][data-opening-wall="${g3dom.wallId}"] rect`).first();
  const db = await doorRect.boundingBox();
  if (db) await page.mouse.click(db.x + db.width / 2, db.y + db.height / 2);
  await page.waitForTimeout(450);
  const g3sel = await run(() => {
    const s = window.__design;
    return { ok: true, sel: s.selection, cur: s.curOpening && s.curOpening.id };
  });
  ok('G3.2 在平面图点门洞 → 选中该洞口（selection.type = opening）',
    g3sel.ok && g3sel.sel && g3sel.sel.type === 'opening' && g3sel.sel.id === g3dom.dId, JSON.stringify(g3sel.sel));

  /* 拖动窗洞沿墙左移 80px → x 变小；Ctrl+Z 撤销恢复 */
  const winRect = page.locator(`[data-opening="${g3dom.wId}"][data-opening-wall="${g3dom.wallId}"] rect`).first();
  const before = await run(() => {
    const s = window.__design;
    const w = s.activeWall;
    const wn = w.openings.find((o) => o.kind === 'window');
    return { ok: true, x: wn.x };
  });
  await run(() => { const s = window.__design; s.setSelection({ type: 'wall', wallId: s.activeWallId }); });
  await page.waitForTimeout(300);
  const wb = await winRect.boundingBox();
  if (wb) {
    const cx = wb.x + wb.width / 2;
    const cy = wb.y + wb.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx - 60, cy, { steps: 8 });
    await page.mouse.up();
  }
  await page.waitForTimeout(450);
  const dragged = await run(() => {
    const s = window.__design;
    const w = s.activeWall;
    const wn = w.openings.find((o) => o.kind === 'window');
    return { ok: true, x: wn.x, sel: s.selection };
  });
  ok('G3.3 平面图拖动窗洞 → 沿墙移动（x 变小，选中窗口）',
    dragged.ok && dragged.x < before.x && dragged.sel && dragged.sel.type === 'opening' && dragged.sel.id === g3dom.wId,
    JSON.stringify({ before: before.x, after: dragged.x }));

  await page.keyboard.press('Control+z');
  await page.waitForTimeout(450);
  const undone = await run(() => {
    const s = window.__design;
    const w = s.activeWall;
    return { ok: true, x: w.openings.find((o) => o.kind === 'window').x };
  });
  ok('G3.4 Ctrl+Z 撤销拖动 → 窗洞回到原位置', undone.ok && undone.x === before.x, JSON.stringify({ before: before.x, undo: undone.x }));

  /* ================= G4 右栏洞口编辑 + 约束 + 重置 ================= */
  await run(() => {
    const s = window.__design;
    const wn = s.activeWall.openings.find((o) => o.kind === 'window');
    s.setSelection({ type: 'opening', wallId: s.activeWallId, id: wn.id });
  });
  await page.waitForTimeout(450);
  const g4ui = await run(() => {
    const s = window.__design;
    const wn = s.activeWall.openings.find((o) => o.kind === 'window');
    /* 面板字段（宽 / 高 / 距墙起点 / 离地高） */
    const inputs = [...document.querySelectorAll('.right .props input')].map((el) => el.value);
    return { ok: true, inputs, x: wn.x, w: wn.w, h: wn.h, sill: wn.sill };
  });
  ok('G4.1 选中窗洞后面板显示 宽/高/距墙起点/离地高 四个输入框',
    g4ui.ok && g4ui.inputs.length >= 4 && g4ui.inputs.includes(String(g4ui.w)) && g4ui.inputs.includes(String(g4ui.sill)),
    JSON.stringify(g4ui.inputs));

  /* 通过 store 更新（等价于面板 @change）：宽度夹取 / 类型切换 / 开向 */
  const g4 = await run(() => {
    const s = window.__design;
    const wid = s.activeWallId;
    const w = s.activeWall;
    const wn = w.openings.find((o) => o.kind === 'window');
    const d = w.openings.find((o) => o.kind === 'door');
    const a = s.updateOpening(wid, wn.id, { w: 1500, h: 1200, sill: 1000 });
    const b = s.updateOpening(wid, wn.id, { x: 99999 });
    const c = s.updateOpening(wid, d.id, { hinge: 'right', swing: -1 });
    const e = s.updateOpening(wid, wn.id, { kind: 'door' });
    const f = s.updateOpening(wid, e.id, { kind: 'window' });
    return { ok: true, a, bx: b.x, bTotal: b.x + b.w, c, e, f };
  });
  ok('G4.2 改窗洞宽高与窗台生效', g4.ok && g4.a.w === 1500 && g4.a.h === 1200 && g4.a.sill === 1000, JSON.stringify(g4.a));
  ok('G4.3 x 越界夹回墙内（x + w ≤ 墙长）', g4.ok && g4.bTotal <= 4200 && g4.bx === 2700, JSON.stringify({ x: g4.bx, total: g4.bTotal }));
  ok('G4.4 门洞左右开向与开启侧可改', g4.ok && g4.c.hinge === 'right' && g4.c.swing === -1, JSON.stringify({ hinge: g4.c.hinge, swing: g4.c.swing }));
  ok('G4.5 类型切换：窗→门窗台归 0；门→窗自动给默认窗台 900', g4.ok && g4.e.sill === 0 && g4.f.sill === 900, JSON.stringify([g4.e.sill, g4.f.sill]));

  const g4b = await run(() => {
    const s = window.__design;
    const wid = s.activeWallId;
    const w = s.activeWall;
    /* 把窗推到最右，再缩墙长 → 洞口被夹回 */
    const wn = w.openings.find((o) => o.kind === 'window');
    s.updateOpening(wid, wn.id, { x: 99999, w: 1200 });
    const xBefore = s.activeWall.openings.find((o) => o.id === wn.id).x;
    s.setWallSize('w', 2000);
    const afterLen = s.activeWall.openings.find((o) => o.id === wn.id);
    /* 降墙高 → 窗台/洞高夹回 */
    s.setWallProp(wid, 'height', 1500);
    const afterH = s.activeWall.openings.find((o) => o.id === wn.id);
    const okLen = afterLen.x + afterLen.w <= 2000;
    const okH = afterH.sill + afterH.h <= 1500;
    return {
      ok: true, xBefore, afterLen, afterH, okLen, okH,
      thk: s.activeWall.thickness, len: s.activeWall.length, hgt: s.activeWall.height,
    };
  });
  ok('G4.6 墙长缩到 2000 → 洞口 x/w 夹回墙内', g4b.ok && g4b.okLen, JSON.stringify(g4b.afterLen));
  ok('G4.7 墙高降到 1500 → 窗台 + 窗高 ≤ 墙高', g4b.ok && g4b.okH, JSON.stringify(g4b.afterH));
  ok('G4.8 改墙尺寸不影响已设墙厚 280', g4b.ok && g4b.thk === 280, JSON.stringify({ thk: g4b.thk }));

  /* 重置画布清空活动墙洞口 */
  await run(() => { window.__design.resetCanvas(); });
  await page.waitForTimeout(350);
  const g4c = await run(() => {
    const s = window.__design;
    return { ok: true, n: (s.activeWall.openings || []).length, len: s.activeWall.length, h: s.activeWall.height, t: s.activeWall.thickness };
  });
  ok('G4.9 resetCanvas：清空洞口、尺寸回 4200×2800、墙厚保留',
    g4c.ok && g4c.n === 0 && g4c.len === 4200 && g4c.h === 2800 && g4c.t === 280, JSON.stringify(g4c));

  /* 删除单个洞口（面板按钮）+ undo */
  await run(() => {
    const s = window.__design;
    s.setWallProp(s.activeWallId, 'thickness', 240);
    s.setWallProp(s.activeWallId, 'length', 4800);
    /* 高度改回 2800 */
    s.setWallProp(s.activeWallId, 'height', 2800);
    s.addOpening('door', { wallId: s.activeWallId, x: 900, w: 900, h: 2100 });
    s.addOpening('window', { wallId: s.activeWallId, x: 2700, w: 1200, h: 1500, sill: 900 });
  });
  await page.waitForTimeout(500);
  const beforeDel = await run(() => {
    const s = window.__design;
    const w = s.activeWall;
    s.setSelection({ type: 'opening', wallId: w.id, id: w.openings[0].id });
    return { ok: true, n: w.openings.length, id: w.openings[0].id };
  });
  await page.waitForTimeout(400);
  await page.locator('.right .el-button', { hasText: '删除洞口' }).click();
  await page.waitForTimeout(450);
  const afterDel = await run(() => {
    const s = window.__design;
    return { ok: true, n: s.activeWall.openings.length, sel: s.selection.type };
  });
  ok('G4.10 面板「删除洞口」→ 洞口数 2→1 且回到墙面选中态',
    beforeDel.ok && beforeDel.n === 2 && afterDel.ok && afterDel.n === 1 && afterDel.sel === 'wall', JSON.stringify({ before: beforeDel.n, after: afterDel.n, sel: afterDel.sel }));
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(400);
  const undoDel = await run(() => ({ ok: true, n: window.__design.activeWall.openings.length }));
  ok('G4.11 撤销删除 → 洞口恢复为 2 个', undoDel.ok && undoDel.n === 2, JSON.stringify(undoDel));

  /* ================= G5 3D 开洞 + 墙厚 ================= */
  await run(() => {
    const s = window.__design;
    s.resetCanvas();
    s.setWallProp(s.activeWallId, 'length', 4800);
    s.setWallProp(s.activeWallId, 'thickness', 240);
    s.addOpening('door', { wallId: s.activeWallId, x: 1200, w: 900, h: 2100 });
    s.addOpening('window', { wallId: s.activeWallId, x: 2800, w: 1200, h: 1500, sill: 900 });
    s.viewMode = '3d';
  });
  await page.waitForFunction(() => window.__three && window.__three.isReady(), null, { timeout: 30000 });
  await page.waitForTimeout(1800);
  const g5 = await run(() => {
    const t = window.__three;
    const d = t.debug();
    return {
      ok: true,
      frames: d.wallFrames,
      framesCnt: d.openingFrames,
      glassCnt: d.openingGlass,
      info: t.openingInfo(),
      solids: t.wallSolids(),
    };
  });
  const info = g5.ok ? g5.info : [];
  const doorI = info.find((x) => x.kind === 'door');
  const winI = info.find((x) => x.kind === 'window');
  ok('G5.1 3D 就绪：2 个洞口都进入 3D 场景',
    g5.ok && info.length === 2 && !!doorI && !!winI, JSON.stringify(info));
  ok('G5.2 门洞：整墙拆 6 块（门 3 + 窗 4 合并整高墙垛后），门框套 3 件、无玻璃',
    !!doorI && doorI.wallPieces === 6 && doorI.frameMeshes === 3 && doorI.glassMeshes === 0, JSON.stringify(doorI));
  ok('G5.3 窗洞：同一面墙 6 块，窗框套 5 件（含中梃）+ 1 片玻璃',
    !!winI && winI.wallPieces === 6 && winI.frameMeshes === 5 && winI.glassMeshes === 1, JSON.stringify(winI));
  ok('G5.4 debug 门窗构件计数一致（框 8 件 / 玻璃 1 片）', g5.ok && g5.framesCnt === 8 && g5.glassCnt === 1, JSON.stringify({ f: g5.framesCnt, g: g5.glassCnt }));
  ok('G5.5 3D 墙厚跟随自定义 240（wallFrames.thick3d）',
    g5.ok && g5.frames[0] && g5.frames[0].thick3d === 240 && g5.frames[0].len3d === 4800, JSON.stringify(g5.frames && g5.frames[0]));
  ok('G5.6 墙身分块仍是挤出体（ExtrudeGeometry），共 6 块',
    g5.ok && g5.solids.length === 5 + 1 && g5.solids.every((x) => x.geo === 'ExtrudeGeometry'),
    JSON.stringify(g5.ok ? g5.solids.map((x) => x.geo) : []));

  /* 3D 里再改墙厚 → 自动重建并更新 thick3d */
  await run(() => { window.__design.setWallProp(window.__design.activeWallId, 'thickness', 300); });
  await page.waitForTimeout(1500);
  const g5b = await run(() => {
    const t = window.__three;
    const d = t.debug();
    return { ok: true, thick: d.wallFrames[0] && d.wallFrames[0].thick3d, info: t.openingInfo() };
  });
  ok('G5.7 3D 下改墙厚 300 → 墙身重建 thick3d = 300，洞口分块保持',
    g5b.ok && g5b.thick === 300 && g5b.info.length === 2 && g5b.info[0].wallPieces === 6, JSON.stringify({ t: g5b.thick, n: g5b.info.length }));

  /* 删掉窗洞 → 玻璃与窗框从 3D 消失 */
  await run(() => {
    const s = window.__design;
    const wn = s.activeWall.openings.find((o) => o.kind === 'window');
    s.removeOpening(s.activeWallId, wn.id);
  });
  await page.waitForTimeout(1500);
  const g5c = await run(() => {
    const d = window.__three.debug();
    const info = window.__three.openingInfo();
    return { ok: true, glass: d.openingGlass, frames: d.openingFrames, info };
  });
  ok('G5.8 删除窗洞 → 3D 只剩 1 个门洞（玻璃 0、框 3）',
    g5c.ok && g5c.info.length === 1 && g5c.glass === 0 && g5c.frames === 3, JSON.stringify({ glass: g5c.glass, frames: g5c.frames }));

  /* ================= G6 持久化 / 导出 ================= */
  const g6 = await run(async () => {
    const s = window.__design;
    s.viewMode = '2d';
    s.resetCanvas();
    s.setWallProp(s.activeWallId, 'length', 4800);
    s.setWallProp(s.activeWallId, 'thickness', 200);
    s.addOpening('door', { wallId: s.activeWallId, x: 1200, w: 900, h: 2100, hinge: 'right', swing: -1 });
    s.addOpening('window', { wallId: s.activeWallId, x: 2800, w: 1200, h: 1500, sill: 900 });
    const E = await import('/src/core/exporters.js');
    /* 工程文件要求至少有一个柜体/预留块才能通过导入校验 → 先落一个柜 */
    s.createCabinetFromPreset(0);
    const json = E.buildProjectJSON(s);
    const hasThk = /"thickness":\s*200/.test(json);
    const hasOps = /"openings":\s*\[/.test(json) && /"kind":\s*"window"/.test(json);
    const plan = E.buildFloorplanExportSVG(s.room, {});
    const planOps = (plan.match(/data-opening=/g) || []).length;
    const planWin = plan.includes('窗 ');
    const views = E.wallFaceViews(s.room);
    const face = views.length ? E.buildWallFaceSVG(s.room, views[0], s.styleIdx) : '';
    const faceOps = /门 \d+×\d+/.test(face) && /窗 \d+×\d+/.test(face);
    /* 导入回 store：往返保留 */
    const res = s.importProjectText(json);
    const w2 = s.room.walls[0];
    return {
      ok: true, hasThk, hasOps, planOps, planWin, views: views.length, faceOps, importOk: res && res.ok,
      rt: { thk: w2.thickness, n: (w2.openings || []).length, hinge: (w2.openings || [])[0] && w2.openings[0].hinge, swing: (w2.openings || [])[0] && w2.openings[0].swing },
    };
  });
  ok('G6.1 工程 JSON 含墙厚 200 与 openings（门/窗）', g6.ok && g6.hasThk && g6.hasOps, JSON.stringify({ thk: g6.hasThk, ops: g6.hasOps }));
  ok('G6.2 平面导出图含 2 个洞口符号（含门开启弧与窗标注）', g6.ok && g6.planOps === 2 && g6.planWin, JSON.stringify({ ops: g6.planOps, win: g6.planWin }));
  ok('G6.3 展开立面导出含门/窗标注', g6.ok && g6.views > 0 && g6.faceOps, JSON.stringify({ views: g6.views, face: g6.faceOps }));
  ok('G6.4 工程 JSON 导入往返：墙厚 200、2 个洞口、门开向都保留',
    g6.ok && g6.importOk && g6.rt.thk === 200 && g6.rt.n === 2 && g6.rt.hinge === 'right' && g6.rt.swing === -1, JSON.stringify(g6.rt));

  ok('G7.1 全程零 pageerror', errs.length === 0, errs.slice(0, 4).join(' / '));
  return log;
}
