/* =============================================================
 * v2.3 回归：选中/悬停外轮廓、Z 轴深度移动与吸附、
 *            2D 物品全局可选中、3D 快捷条跟随对象、模型动态加载
 *
 *   playwright-cli open --persistent --idle-timeout 0 "http://127.0.0.1:5183/?fresh=1"
 *   playwright-cli run-code "$(cat qa/regression14.js)"
 * ============================================================= */
async (page) => {
  const log = [];
  const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror:' + String(e).slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errs.push('console:' + m.text().slice(0, 200)); });

  await page.setViewportSize({ width: 1500, height: 940 });
  await page.goto('http://127.0.0.1:5183/?fresh=1', { waitUntil: 'load' });

  /* v3.7：2D 立面视图已从界面移除（渲染器保留给导出/方案包）。
   * 本套件针对的是「立面视图的渲染与 DOM」，这里显式切到 elevation 模式。 */
  await page.evaluate(() => { const s = window.__design; s.viewMode = '2d'; s.setCanvasMode('elevation'); });
  await page.waitForTimeout(260);
  await page.waitForTimeout(2200);
  ok('页面加载零报错', errs.length === 0, errs.slice(0, 2).join(' / '));

  /* ============ 准备：建柜 + 各类陈设 ============ */
  const setup = await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas();
    s.wall.w = 4200; s.wall.h = 2800;
    const cb = s.createCabinetFromPreset(0);
    const items = [
      { id: 'vase', name: '花瓶', w: 260, h: 460, d: 220 },
      { id: 'plant', name: '绿植', w: 350, h: 600, d: 350 },
      { id: 'socket5', name: '五孔插座', w: 86, h: 86, d: 12 },
    ];
    items.forEach((it, i) => s.addDecor(cb, it, { x: 300 + i * 600, y: 1200 }));
    /* 把插座挪到柜体轮廓之外（墙面上）—— 这正是以前选不中的那类物品 */
    const sock = cb.decos.find((d) => d.kind === 'socket5');
    sock.x = -400; sock.y = 300;
    return {
      cbId: cb.id,
      decos: cb.decos.map((d) => ({ did: d.did, kind: d.kind, x: d.x, y: d.y })),
    };
  });
  ok('建柜 + 放 3 件陈设', setup.decos.length === 3, JSON.stringify(setup.decos.map((d) => d.kind)));

  /* ============ 1. 2D：全局拾取（柜外物品也要能选中） ============ */
  const outside = await page.evaluate(() => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    const sock = cb.decos.find((d) => d.kind === 'socket5');
    /* 插座在柜体轮廓外：x=-400（柜宽之外） */
    const bo = { x: cb.x, y: cb.y + (cb.specs.top || 0) };
    const inCab = sock.x >= 0 && sock.x < cb.w;
    return { did: sock.did, sockX: sock.x, inCab };
  });
  ok('测试用例：插座确实在柜体轮廓外', outside.inCab === false, JSON.stringify(outside));

  /* 用真实鼠标点击该物品的位置（2D 画布坐标 → 屏幕坐标） */
  const clickPt = await page.evaluate((did) => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    const d = cb.decos.find((x) => x.did === did);
    const S = 0.16, PAD = 70;
    const bo = { x: PAD + cb.x * S, y: PAD + (cb.y + (cb.specs.top || 0)) * S };
    const cx = bo.x + (d.x + d.w / 2) * S;
    const cy = bo.y + (d.y + d.h / 2) * S;
    const stage = document.querySelector('.canvas-stage');
    const svg = stage.querySelector('svg');
    const r = svg.getBoundingClientRect();
    const vbW = s.wall.w * S + PAD * 2, vbH = s.wall.h * S + PAD * 2;
    return {
      x: r.left + (cx / vbW) * r.width,
      y: r.top + (cy / vbH) * r.height,
    };
  }, outside.did);
  await page.mouse.move(clickPt.x, clickPt.y);
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(500);
  const selAfterClick = await page.evaluate(() => {
    const s = window.__design;
    return s.selection ? { type: s.selection.type, decorId: s.selection.decorId } : null;
  });
  ok('2D：柜外物品也能点中选中', selAfterClick && selAfterClick.type === 'decor' && selAfterClick.decorId === outside.did,
    JSON.stringify(selAfterClick));

  /* ============ 2. 2D：悬停出现浅色轮廓 ============ */
  const hoverRes = await page.evaluate(() => {
    const s = window.__design;
    return { hover: s.hover, type: s.hover && s.hover.type };
  });
  ok('2D：悬停被记录到 store.hover', hoverRes.type === 'decor', JSON.stringify(hoverRes.hover));

  /* 悬停到「另一个」物品上（已选中的那个不再重复画 hover 轮廓），
     才能验证浅色轮廓确实被画出来 */
  const otherPt = await page.evaluate(() => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    const d = cb.decos.find((x) => x.kind === 'plant');
    const S = 0.16, PAD = 70;
    const bo = { x: PAD + cb.x * S, y: PAD + (cb.y + (cb.specs.top || 0)) * S };
    const cx = bo.x + (d.x + d.w / 2) * S;
    const cy = bo.y + (d.y + d.h / 2) * S;
    const svg = document.querySelector('.canvas-stage svg');
    const r = svg.getBoundingClientRect();
    const vbW = s.wall.w * S + PAD * 2, vbH = s.wall.h * S + PAD * 2;
    return { x: r.left + (cx / vbW) * r.width, y: r.top + (cy / vbH) * r.height, did: d.did };
  });
  await page.mouse.move(otherPt.x, otherPt.y);
  await page.waitForTimeout(600);
  const hoverSvg = await page.evaluate(() => {
    /* 浅色轮廓用的是 HOVER_COLOR (#7EA6DC) */
    const svg = document.querySelector('.canvas-stage svg');
    return svg ? (svg.outerHTML.includes('#7EA6DC') || svg.outerHTML.includes('#7ea6dc')) : false;
  });
  ok('2D：悬停画出浅色轮廓线', hoverSvg === true, String(hoverSvg));

  /* ============ 3. Z 轴：可调、吸附、夹取 ============ */
  const z1 = await page.evaluate(() => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    const v = cb.decos.find((d) => d.kind === 'vase');
    const before = s.decorDepthOf(cb, v.did);
    s.setDecorDepth(cb, v.did, before.baseZ + 150, { absolute: true, snap: false });
    const after = s.decorDepthOf(cb, v.did);
    return { before, after };
  });
  ok('Z 轴：离墙距离可调', z1.after.z === z1.before.z + 150, JSON.stringify(z1.after));

  const z2 = await page.evaluate(() => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    const v = cb.decos.find((d) => d.kind === 'vase');
    /* 越界 → 必须夹回合法区间（防穿模） */
    s.setDecorDepth(cb, v.did, 999999, { absolute: true, snap: false });
    const clamped = s.decorDepthOf(cb, v.did);
    /* 吸附：拉到贴墙位（baseZ）附近应被吸到 baseZ */
    s.setDecorDepth(cb, v.did, clamped.baseZ + 5, { absolute: true, snap: true });
    const snapped = s.decorDepthOf(cb, v.did);
    return { clamped, snapped };
  });
  ok('Z 轴：越界被夹住（防穿模）', z2.clamped.z <= z2.clamped.baseZ + z2.clamped.max,
    `${z2.clamped.z} ≤ ${z2.clamped.baseZ + z2.clamped.max}`);
  ok('Z 轴：可吸附到墙面 / 柜体表面', z2.snapped.z === z2.snapped.baseZ,
    `${z2.snapped.z} vs base ${z2.snapped.baseZ}`);

  /* 切换挂载方式时 dz 要迁移（不能跳位 / 穿模） */
  const z3 = await page.evaluate(() => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    const v = cb.decos.find((d) => d.kind === 'vase');
    const before = s.decorDepthOf(cb, v.did);
    /* 拖到柜子外面 → 挂载方式从 face 变成 wall */
    s.moveDecor(cb, v.did, -800, v.y);
    const after = s.decorDepthOf(cb, v.did);
    return { before, after };
  });
  ok('Z 轴：切换挂载方式后 dz 迁移且不越界',
    z3.after.z >= z3.after.baseZ && z3.after.z <= z3.after.baseZ + z3.after.max,
    JSON.stringify({ before: z3.before.mount, after: z3.after.mount, z: z3.after.z }));

  /* ============ 4. 切 3D ============ */
  await page.evaluate(() => { window.__design.viewMode = '3d'; });
  await page.waitForTimeout(3000);
  const d3 = await page.evaluate(() => (window.__three ? window.__three.debug() : null));
  ok('3D 正常渲染', !!d3 && d3.mesh > 20, JSON.stringify(d3 && { mesh: d3.mesh }));

  /* 3D 选中装饰品 → 有外轮廓 */
  const ovSel = await page.evaluate(() => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    const v = cb.decos.find((d) => d.kind === 'plant');
    s.selection = { type: 'decor', id: cb.id, decorId: v.did };
    return v.did;
  });
  await page.waitForTimeout(600);
  const ov1 = await page.evaluate(() => window.__three.debugOutline());
  ok('3D：选中物品有外轮廓', ov1.total >= 1 && ov1.sel === true, JSON.stringify(ov1));

  /* 3D 悬停 → 浅色轮廓（悬停到「另一个」物品上） */
  const hoverPt = await page.evaluate(() => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    const d = cb.decos.find((x) => x.kind === 'vase');
    return window.__three.screenOfDecor(cb.id, d.did);
  });
  ok('3D：可算出装饰品屏幕坐标', !!hoverPt && typeof hoverPt.pageX === 'number', JSON.stringify(hoverPt));
  if (hoverPt && hoverPt.pageX) {
    await page.mouse.move(hoverPt.pageX, hoverPt.pageY);
    await page.waitForTimeout(600);
  }
  const ov2 = await page.evaluate(() => window.__three.debugOutline());
  ok('3D：悬停有浅色轮廓', ov2.hover === true, JSON.stringify(ov2));

  /* 3D 快捷条要贴着选中对象 */
  const bar = await page.evaluate(() => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    const v = cb.decos.find((d) => d.kind === 'plant');
    s.selection = { type: 'decor', id: cb.id, decorId: v.did };
    return true;
  });
  await page.waitForTimeout(900);
  const barInfo = await page.evaluate(() => {
    const el = document.querySelector('.ctx');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const area = document.querySelector('.canvas-area').getBoundingClientRect();
    const anchor = window.__threeAnchor ? window.__threeAnchor() : null;
    return {
      bar: { top: r.top, left: r.left, right: r.right, bottom: r.bottom },
      area: { top: area.top, left: area.left, right: area.right, bottom: area.bottom },
      anchor: anchor ? { pageLeft: anchor.pageLeft, pageTop: anchor.pageTop, pageRight: anchor.pageRight } : null,
    };
  });
  ok('3D：快捷条存在', !!barInfo, JSON.stringify(barInfo && barInfo.bar));
  const nearObject = barInfo && barInfo.anchor
    && Math.abs(barInfo.bar.right - barInfo.anchor.pageRight) < 220
    && Math.abs(barInfo.bar.top - barInfo.anchor.pageTop) < 220;
  ok('3D：快捷条靠近选中对象（不再停在画布右上角）', nearObject === true,
    JSON.stringify({ bar: barInfo && barInfo.bar, anchor: barInfo && barInfo.anchor }));

  /* ============ 5. 模型动态加载 ============ */
  const dyn = await page.evaluate(() => {
    const st = window.__decorModelState ? window.__decorModelState() : {};
    const vals = Object.values(st);
    return {
      ready: vals.filter((v) => v.state === 'ready').length,
      loading: vals.filter((v) => v.state === 'loading').length,
      failed: vals.filter((v) => v.state === 'failed').length,
      total: vals.length,
    };
  });
  ok('模型：按品类独立加载（ready / loading 分开计数）', dyn.total > 0, JSON.stringify(dyn));

  ok('全流程零报错', errs.length === 0, errs.slice(0, 3).join(' / '));
  return log;
}
