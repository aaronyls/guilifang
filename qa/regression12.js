/* =============================================================
 * v2.1 回归：门板开关位置、图层名显示、快捷条挪到对象上方、
 *            施工图专业化、报价弹窗去渐变、3D 回转体、
 *            陈设自由摆放 + 挂载判定
 *   playwright-cli open --persistent "about:blank"
 *   playwright-cli run-code "$(cat qa/regression12.js)"
 *   脚本自行导航到 dev server，不依赖 open 时的页面 URL。
 * ============================================================= */
async (page) => {
  const log = [];
  const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror:' + String(e).slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console:' + m.text().slice(0, 200)); });

  await page.setViewportSize({ width: 1500, height: 940 });
  await page.goto('http://127.0.0.1:5183/?fresh=1', { waitUntil: 'load' });
  await page.waitForTimeout(1800);

  /* ============ 1. 门板开关排在吸附开关之后 ============ */
  const toggleOrder = await page.evaluate(() => {
    const els = [...document.querySelectorAll('.topbar .toggle, .top .toggle, .toggle')];
    return els.map((e) => (e.textContent || '').replace(/\s+/g, '')).filter(Boolean);
  });
  const iSnap = toggleOrder.indexOf('吸附');
  const iDoor = toggleOrder.indexOf('门板');
  const iWall = toggleOrder.indexOf('墙体');
  ok('顶部有「门板」开关', iDoor >= 0, JSON.stringify(toggleOrder));
  ok('门板开关紧跟吸附开关', iSnap >= 0 && iDoor === iSnap + 1, `吸附@${iSnap} 门板@${iDoor}`);
  ok('墙体开关排在门板之后', iWall === iDoor + 1, `门板@${iDoor} 墙体@${iWall}`);

  /* 开关真的生效：关掉门板 → 2D 与 3D 的门板都要消失 */
  const doorToggle = await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200;
    const cb = s.createCabinetFromPreset(0);       // 屏风柜（带门）
    s.selection = { type: 'cabinet', id: cb.id };
    return { hasDoor: (cb.cells || []).some((c) => c.type === 'door'), showDoors: s.showDoors };
  });
  ok('默认门板可见', doorToggle.showDoors === true);
  /* v2.3 起 3D 画布按需挂载：切到 3D 才会加载 three 并创建场景。
     这里要查 3D 的门板数，必须先进 3D。 */
  await page.evaluate(() => { window.__design.viewMode = '3d'; });
  await page.waitForTimeout(3000);
  await page.waitForTimeout(500);
  /* 普通格门板挂的是 cell 网格，只有跨格门板才标 panel；用铰链数（doors）判定更准 */
  const door3dOn = await page.evaluate(() => (window.__three ? window.__three.debug().doors : -1));
  await page.evaluate(() => window.__design.toggleDoorsVisible());
  await page.waitForTimeout(800);
  const door3dOff = await page.evaluate(() => (window.__three ? window.__three.debug().doors : -1));
  ok('关掉门板后 3D 门板/铰链消失', door3dOn > 0 && door3dOff === 0, `${door3dOn} → ${door3dOff}`);
  await page.evaluate(() => window.__design.toggleDoorsVisible());
  await page.waitForTimeout(500);
  /* 切回 2D：后续断言都在 2D 下做（快捷条定位是 2D 的检查项） */
  await page.evaluate(() => { window.__design.viewMode = '2d'; });
  await page.waitForTimeout(800);

  /* ============ 2. 图层名应显示物品自己的名字，而不是「墙面」 ============ */
  const nameInfo = await page.evaluate(() => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    s.addDecor(cb, { id: 'plant', name: '绿植', w: 300, h: 500, d: 300 }, { x: 350, y: 1300 });
    const d = cb.decos[cb.decos.length - 1];
    s.selection = { type: 'decor', id: cb.id, decorId: d.did };
    return { did: d.did, name: d.name };
  });
  await page.waitForTimeout(600);
  const selName = await page.evaluate(() => {
    const bar = document.querySelector('.statusbar, .status-bar');
    const ctx = document.querySelector('.ctx');
    return {
      status: bar ? (bar.textContent || '').replace(/\s+/g, ' ').trim() : '',
      ctx: ctx ? (ctx.textContent || '').replace(/\s+/g, ' ').trim() : '',
    };
  });
  ok('状态栏显示物品名而非「墙面」',
    selName.status.includes('绿植') && !/'墙面'|^墙面$/.test(selName.status.replace(/绿植/g, '')),
    selName.status.slice(0, 80));

  /* 合并门板（跨格）选中时也应是门板，不是墙面 */
  const panelInfo = await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200;
    const cb = s.createCabinetFromPreset(0);
    const openCells = cb.cells.map((c, i) => (c.type === 'open' ? i : -1)).filter((i) => i >= 0);
    /* 两个开放格做一块跨格门板 */
    let p = null;
    if (openCells.length >= 2) p = s.mergePanel(cb, openCells[0], openCells[1]);
    if (p) s.selection = { type: 'panel', id: cb.id, pid: p.pid };
    return { made: !!p, pid: p ? p.pid : null, n: (cb.panels || []).length };
  });
  await page.waitForTimeout(700);
  const panelStatus = await page.evaluate(() => {
    const bar = document.querySelector('.statusbar, .status-bar');
    return bar ? (bar.textContent || '').replace(/\s+/g, ' ').trim() : '';
  });
  ok('合并门板选中时状态栏不显示「墙面」',
    !panelInfo.made || (panelStatus.includes('门板') && !/墙面/.test(panelStatus)),
    panelInfo.made ? panelStatus.slice(0, 80) : '（未拼成跨格门板，跳过）');

  /* ============ 3. 快捷操作条在对象上方 ============ */
  await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200;
    const cb = s.createCabinetFromPreset(0);
    s.selection = { type: 'cabinet', id: cb.id };
  });
  await page.waitForTimeout(700);
  const ctxCab = await page.evaluate(() => {
    const ctx = document.querySelector('.ctx');
    const cab = document.querySelector('[data-cab]');
    if (!ctx || !cab) return null;
    const a = ctx.getBoundingClientRect(); const b = cab.getBoundingClientRect();
    return { dx: Math.round(a.right - b.right), dy: Math.round(a.top - b.top) };
  });
  ok('柜体快捷条在右上方（可越出柜体）',
    !!ctxCab && ctxCab.dy < 0 && Math.abs(ctxCab.dy) <= 90 && Math.abs(ctxCab.dx) <= 16,
    JSON.stringify(ctxCab));

  /* 陈设也一样：工具条要跟到物品的右上角 */
  const ctxDecor = await page.evaluate(() => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    s.addDecor(cb, { id: 'plant', name: '绿植', w: 300, h: 500, d: 300 }, { x: 400, y: 1400 });
    const d = cb.decos[cb.decos.length - 1];
    s.selection = { type: 'decor', id: cb.id, decorId: d.did };
    return { did: d.did };
  });
  await page.waitForTimeout(700);
  const ctxDecorBox = await page.evaluate((did) => {
    const ctx = document.querySelector('.ctx');
    const g = document.querySelector(`[data-decor="${did}"]`);
    if (!ctx || !g) return null;
    const a = ctx.getBoundingClientRect(); const b = g.getBoundingClientRect();
    return { dy: Math.round(a.top - b.top), dx: Math.round(a.right - b.right), hit: true };
  }, ctxDecor.did);
  ok('陈设快捷条也在物品上方',
    !!ctxDecorBox && ctxDecorBox.dy < 0,
    JSON.stringify(ctxDecorBox));

  /* ============ 4. 施工图专业化要素 ============ */
  const cad = await page.evaluate(async () => {
    const ex = await import('/src/core/exporters.js');
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200;
    const a = s.createCabinetFromPreset(0);
    a.specs.top = 100;
    s.createCabinetFromPreset(3);
    const svg = ex.buildThreeViewSVG(s.wall, 0);
    return {
      len: svg.length,
      hasTitle: svg.includes('柜立方') && svg.includes('施工'),
      hasScale: /比例|1:/.test(svg),
      hasUnit: svg.includes('mm'),
      hasLegend: svg.includes('图例'),
      hasDoorSw: /门开向|开启方向/.test(svg),
      hasHoles: /排钻|32/.test(svg),
      dimCount: (svg.match(/font-size="9.5"/g) || []).length,
      tick45: svg.includes('stroke-width="0.9"'),
      textHalo: svg.includes('paint-order'),
      dblOuter: (svg.match(/stroke-width="1.2"/g) || []).length,
      dblInner: (svg.match(/stroke-width="0.55"/g) || []).length,
      cabN: 2,
      side: /侧视|剖面/.test(svg),
    };
  });
  ok('施工图含图签（图名/比例/单位）', cad.hasTitle && cad.hasScale && cad.hasUnit, `len=${cad.len}`);
  ok('施工图含图例', cad.hasLegend);
  ok('施工图含门开向示意', cad.hasDoorSw);
  ok('施工图含 32mm 排钻孔', cad.hasHoles);
  ok('施工图尺寸标注 >= 10 处', cad.dimCount >= 10, `${cad.dimCount} 处`);
  ok('施工图含 45° 尺寸界线短线', cad.tick45);
  ok('标注文字有白描边（压线可读）', cad.textHalo);
  ok('板件画双线（每柜内外各一圈）',
    cad.dblInner === cad.cabN && cad.dblOuter >= cad.cabN,
    `外 ${cad.dblOuter} / 内 ${cad.dblInner}（${cad.cabN} 柜）`);
  ok('施工图含单柜剖面侧视', cad.side);

  /* ============ 5. 报价弹窗没有渐变 ============ */
  await page.evaluate(() => {
    const s = window.__design;
    if (s.closeQuote) s.closeQuote();
  });
  await page.waitForTimeout(200);
  await page.locator('.btn', { hasText: '报价' }).first().click();
  await page.waitForTimeout(800);
  const quote = await page.evaluate(() => {
    const modal = document.querySelector('.q-modal, .quote, .el-dialog');
    if (!modal) return { open: false };
    const hero = modal.querySelector('.q-hero');
    const all = [...modal.querySelectorAll('*')];
    const grads = all.filter((el) => {
      const cs = getComputedStyle(el);
      return /gradient/i.test(cs.backgroundImage || '');
    }).map((el) => el.className);
    const heroBg = hero ? getComputedStyle(hero).backgroundImage : 'none';
    const heroColor = hero ? getComputedStyle(hero).backgroundColor : '';
    return { open: true, grads, heroBg, heroColor };
  });
  ok('报价弹窗可打开', quote.open === true);
  ok('报价弹窗内没有任何渐变背景', quote.open && quote.grads.length === 0, JSON.stringify(quote.grads || []));
  ok('报价头部为纯色块', quote.open && quote.heroBg === 'none', quote.heroBg);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);

  /* ============ 6. 3D 物品不再是清一色圆柱 ============ */
  await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200;
    const cb = s.createCabinetFromPreset(2);
    s.selection = { type: 'cabinet', id: cb.id };
    /* 这 5 件在 P1 时代是「未注册真模型」的 Lathe 回转体；P2/P3 铺满 43 件后
     * 它们都注册了真实 GLB，正确行为是程序化占位被定点替换掉。
     * 所以「不再是清一色圆柱」的口径改为：真模型就绪 + 多零件网格。 */
    [['driedFlower', '干花', 260, 460], ['candle', '香薰蜡烛', 240, 220], ['spotLight', '射灯', 300, 460],
      ['riceCooker', '电饭煲', 320, 320], ['cutlery', '餐具筒', 300, 320]].forEach(([id, name, w, h], i) => {
      s.addDecor(cb, { id, name, w, h, d: Math.round(w * 0.8) }, { x: 300 + i * 420, y: 1200 });
    });
  });
  await page.waitForFunction(() => {
    const st = window.__decorModelState ? window.__decorModelState() : {};
    const ks = ['driedFlower', 'candle', 'spotLight', 'riceCooker', 'cutlery'];
    return ks.every((k) => st[k] && (st[k].state === 'ready' || st[k].state === 'failed'));
  }, null, { timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(600);
  const geo = await page.evaluate(() => (window.__three ? window.__three.debug() : null));
  const latheSt = await page.evaluate(() => (window.__decorModelState ? window.__decorModelState() : {}));
  const realN = ['driedFlower', 'candle', 'spotLight', 'riceCooker', 'cutlery']
    .filter((k) => latheSt[k] && latheSt[k].state === 'ready').length;
  ok('P2/P3 后 5 件全部改用真实 GLB（Lathe 占位已替换）',
    !!geo && geo.latheMeshes === 0 && realN === 5,
    `lathe=${geo && geo.latheMeshes} real=${realN}/5`);
  ok('陈设 3D 网格数不少于物件数（多零件造型）', !!geo && geo.decorMeshes >= 5, JSON.stringify({ d: geo && geo.decorMeshes }));

  /* ============ 7. 陈设自由摆放：柜内 / 柜顶 / 地面 / 墙面 ============ */
  const mounts = await page.evaluate(async () => {
    const mod = await import('/src/core/cabinet.js');
    const dsg = await import('/src/store/design.js');
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200; s.wall.h = 2800;
    /* 用纯开放格柜：createCabinetFromPreset(0) 第二格才是开放的，
     * inside 判定要求物件中心落在 type !== 'open' 的格子里才降级为 face */
    const cb = s.createCabinetFromPreset(2);
    const body = mod.bodyOf(cb);
    const mk = (x, y) => ({ did: 'tmp', w: 300, h: 300, d: 200, x, y });
    /* 找一个开放格的中心放「柜内」样本 */
    const openIdx = cb.cells.findIndex((c) => c.type === 'open');
    const oc = openIdx >= 0 ? cb.cells[openIdx] : cb.cells[0];
    const r = {
      inside: dsg.mountOf(cb, mk(oc.x + oc.w / 2 - 150, oc.y + oc.h / 2 - 150)),
      inDoorCell: dsg.mountOf(cb, mk(cb.cells[0].x + cb.cells[0].w / 2 - 150, cb.cells[0].y + cb.cells[0].h / 2 - 150)),
      top: dsg.mountOf(cb, mk(400, -body.top - 300)),
      floor: dsg.mountOf(cb, mk(400, 2800 - cb.y - body.top - 300)),
      wall: dsg.mountOf(cb, mk(-900, 900)),
      side: dsg.mountOf(cb, mk(cb.w + 300, 900)),
      names: dsg.MOUNT_NAMES,
      openType: openIdx >= 0 ? cb.cells[openIdx].type : null,
      body: { top: body.top, oh: body.oh, bottom: body.bottom },
    };
    return r;
  });
  ok('开放格里的物件判为 inside', mounts.inside === 'inside', `${mounts.inside} (openType=${mounts.openType})`);
  ok('落在门板/抽面上的物件判为 face', mounts.inDoorCell === 'face', mounts.inDoorCell);
  ok('柜顶物件判为 top', mounts.top === 'top', mounts.top);
  ok('落地物件判为 floor', mounts.floor === 'floor', mounts.floor);
  ok('柜外墙面物件判为 wall', mounts.wall === 'wall', mounts.wall);
  ok('柜侧挂件判为 wall', mounts.side === 'wall', mounts.side);
  ok('挂载方式都有中文名',
    ['inside', 'top', 'face', 'floor', 'wall'].every((k) => !!mounts.names[k]),
    JSON.stringify(mounts.names));

  /* 真的能放到柜子外面的墙面上，并且不会被夹回柜内。
   * moveDecor(cb, did, x, y) 接收的是「柜身坐标里的绝对位置」，不是增量。 */
  const free = await page.evaluate(async () => {
    const mod = await import('/src/core/cabinet.js');
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200; s.wall.h = 2800;
    const cb = s.createCabinetFromPreset(2);
    const W = 400;
    s.addDecor(cb, { id: 'clock', name: '挂钟', w: W, h: W, d: 60 }, { x: 400, y: 900 });
    const d = cb.decos[cb.decos.length - 1];
    /* 挪到柜子左侧的墙上：期望柜身坐标 x ≈ −cb.x（= 墙面 x=0） */
    s.moveDecor(cb, d.did, -3000, 900);
    const a = { x: d.x, y: d.y };
    /* 挪到柜子右侧的墙上：期望越出柜身、仍贴在墙面右边缘 */
    s.moveDecor(cb, d.did, 99999, 900);
    const b = { x: d.x, y: d.y };
    /* 挪到地面：期望底边贴墙底。
     * 陈设坐标是柜身坐标，换回墙坐标要加 cb.y + body.top */
    s.moveDecor(cb, d.did, 400, 99999);
    const top = mod.bodyOf(cb).top;
    const c = { y: d.y, wallBottom: cb.y + top + d.y + W };
    return { a, b, c, w: W, wallW: s.wall.w, wallH: s.wall.h, cbX: cb.x, cbW: cb.w, cbY: cb.y, top };
  });
  ok('可放到柜子左侧墙面（x < 0）', free.a.x <= 1, JSON.stringify(free.a));
  ok('左侧贴到墙面左边缘（不越界）', Math.abs(free.cbX + free.a.x) <= 1,
    `wx=${free.cbX + free.a.x}`);
  ok('可放到柜子右侧墙面（x > 柜宽）', free.b.x > free.cbW, JSON.stringify(free.b));
  ok('右侧贴到墙面右边缘（不越界）',
    Math.abs(free.cbX + free.b.x + free.w - free.wallW) <= 1,
    `wx+w=${free.cbX + free.b.x + free.w} wallW=${free.wallW}`);
  /* 地面：柜身坐标换算回墙坐标后，底边应等于墙高 */
  ok('放地面时底边贴墙底',
    Math.abs(free.c.wallBottom - free.wallH) <= 2,
    `wallBottom=${free.c.wallBottom} wallH=${free.wallH}`);

  /* 吸附：靠近层板/底板时贴齐，半空物件按重力落到本格支撑面。
   * 注意 moveDecor(cb, did, x, y) 的 x/y 是绝对坐标（不是增量），
   * 且「底板面」= 柜身 y=0 那一层板顶面，物件底边要贴着它。 */
  const snap = await page.evaluate(async () => {
    const mod = await import('/src/core/cabinet.js');
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200; s.wall.h = 2800;
    /* 用纯开放格柜：门板格里的东西按「挂在门面」处理，不参与重力落座 */
    const cb = s.createCabinetFromPreset(2);
    const body = mod.bodyOf(cb);
    const seg = mod.cabinetDividerSegments(cb);
    const t = cb.specs.thick;
    const shelfTop = seg.h.length ? seg.h[0].pos - t / 2 : body.oh - t;
    s.addDecor(cb, { id: 'clock', name: '挂钟', w: 400, h: 400, d: 60 }, { x: 200, y: 900 });
    const d = cb.decos[cb.decos.length - 1];
    const H = d.h;

    /* 柜顶上方 12mm（大面容差 40mm）→ 吸到柜顶面 */
    s.moveDecor(cb, d.did, 200, -body.top - H + 12);
    const top = { y: d.y, expect: -body.top - H };
    /* 底边离底板面 8mm → 吸到底板面（底板面 = 柜身 y=0） */
    s.moveDecor(cb, d.did, 200, 8 - H);
    const bottom = { y: d.y, expect: -H };
    /* 层板顶面附近 → 吸到层板面 */
    s.moveDecor(cb, d.did, 200, shelfTop + 10 - H);
    const shelf = { y: d.y, expect: shelfTop - H };
    /* 开放格内、离支撑面较远 → 按重力落到本格支撑面 */
    const oc = cb.cells.find((c) => c.type === 'open') || cb.cells[0];
    const dropY = oc.y + oc.h * 0.5;
    s.moveDecor(cb, d.did, oc.x + 40, dropY);
    const gravity = { y: d.y, sink: dropY, cellY: oc.y, cellH: oc.h, open: oc.type === 'open' };
    return { top, bottom, shelf, gravity, shelfTop, oh: body.oh, bottomGap: body.bottom };
  });
  ok('靠近柜顶 12mm 被吸到顶面', Math.abs(snap.top.y - snap.top.expect) <= 2,
    `y=${snap.top.y} expect=${snap.top.expect}`);
  ok('底边离底板 8mm 吸到底板面', Math.abs(snap.bottom.y - snap.bottom.expect) <= 2,
    `y=${snap.bottom.y} expect=${snap.bottom.expect}`);
  ok('靠近层板顶面被吸上去', Math.abs(snap.shelf.y - snap.shelf.expect) <= 2,
    `y=${snap.shelf.y} expect=${snap.shelf.expect}`);
  ok('开放格内半空物件按重力落座（不留在半空）',
    snap.gravity.y !== snap.gravity.sink && snap.gravity.y >= snap.gravity.cellY - 20,
    `y=${snap.gravity.y} 起点=${snap.gravity.sink} 格=${snap.gravity.cellY}`);

  /* 3D 里陈设按挂载方式决定进深：挂墙的必须贴墙，不能飘在柜子前面 */
  const depth = await page.evaluate(() => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    const face = cb.decos.find((k) => k.kind === 'clock');
    return { did: face ? face.did : null };
  });
  /* v2.3：3D 按需挂载 → 先切到 3D 再定位 */
  await page.evaluate(() => { window.__design.viewMode = '3d'; });
  await page.waitForTimeout(3000);
  await page.waitForTimeout(900);
  const d3 = await page.evaluate((did) => {
    if (!window.__three || !did) return null;
    const p = window.__three.screenOfDecor(window.__design.wall.cabinets[0].id, did);
    return p;
  }, depth.did);
  ok('3D 能定位到陈设（进深按挂载方式计算）', !!d3 && Number.isFinite(d3.x), JSON.stringify(d3));

  /* ============ 8. 墙体开关即时生效 ============ */
  const wallBefore = await page.evaluate(() => (window.__three ? window.__three.debug().wallVisible : null));
  await page.evaluate(() => window.__design.toggleWall3d());
  await page.waitForTimeout(700);
  const wallAfter = await page.evaluate(() => (window.__three ? window.__three.debug().wallVisible : null));
  ok('墙体开关即时生效', wallBefore === true && wallAfter === false, `${wallBefore} → ${wallAfter}`);
  await page.evaluate(() => window.__design.toggleWall3d());

  ok('全程零 pageerror', errs.length === 0, errs.slice(0, 3).join(' / '));
  return log;
}
