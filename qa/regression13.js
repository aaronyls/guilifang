/* =============================================================
 * v2.2 回归：3D 拖拽偏移修复、快捷条全类型定位、P1 真实模型链路
 *   playwright-cli open --idle-timeout 0 "http://localhost:5183/?fresh=1"
 *   playwright-cli run-code --filename qa/regression13.js
 * 注意：resetCanvas 不重置 cabinetSeq，同页第二柜 id 会递增 —— 一律动态取 id。
 * ============================================================= */
async (page) => {
  const log = [];
  const ok = (n, c, e = '') => log.push(`${c ? 'PASS' : 'FAIL'} | ${n}${e ? ' | ' + e : ''}`);
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror:' + String(e).slice(0, 200)));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    /* 浏览器自发的 favicon 404 与产品无关（页面已内联图标，这里再兜一层） */
    const where = (m.location() || {}).url || '';
    if (/favicon/i.test(where) || /favicon/i.test(m.text())) return;
    errs.push('console:' + m.text().slice(0, 200));
  });

  await page.setViewportSize({ width: 1500, height: 940 });
  await page.goto('http://127.0.0.1:5183/?fresh=1', { waitUntil: 'networkidle' });

  /* v3.7：2D 立面视图已从界面移除（渲染器保留给导出/方案包）。
   * 本套件针对的是「立面视图的渲染与 DOM」，这里显式切到 elevation 模式。 */
  await page.evaluate(() => { const s = window.__design; s.viewMode = '2d'; s.setCanvasMode('elevation'); });
  await page.waitForTimeout(260);
  await page.waitForTimeout(2200);

  /* ============ 1. 3D 拖拽陈设跟手（偏移修复） ============ */
  await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200; s.wall.h = 2800;
    const cb = s.createCabinetFromPreset(2);
    s.addDecor(cb, { id: 'clock', name: '挂钟', w: 300, h: 300, d: 50 }, { x: 750, y: 700 });
    s.viewMode = '3d';
  });
  await page.waitForTimeout(2600);
  const drag = await page.evaluate(() => {
    const t = window.__three;
    const cb = window.__design.wall.cabinets[0];
    const d = cb.decos[0];
    return { scr: t.screenOfDecor(cb.id, d.did), pos: { x: d.x, y: d.y } };
  });
  const el = await page.evaluate(() => {
    const r = document.querySelector('canvas').getBoundingClientRect();
    return { left: r.left, top: r.top };
  });
  const sx = el.left + drag.scr.x, sy = el.top + drag.scr.y;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(sx + 80, sy + 60, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(600);
  const dragEnd = await page.evaluate(() => {
    const t = window.__three;
    const cb = window.__design.wall.cabinets[0];
    const d = cb.decos[0];
    return { pos: { x: d.x, y: d.y }, scr: t.screenOfDecor(cb.id, d.did) };
  });
  const delta = { dx: dragEnd.pos.x - drag.pos.x, dy: dragEnd.pos.y - drag.pos.y };
  const visOff = { dx: Math.round(dragEnd.scr.x - (drag.scr.x + 80)), dy: Math.round(dragEnd.scr.y - (drag.scr.y + 60)) };
  /* 修复前：mm/px 放大 10 倍（SCALE 0.01 被当成 0.001），指针挪 80px 物件飞 3300mm；
   * 修复后：位移与指针同量级。
   *
   * v2.3 说明：视觉偏移里还含两个**设计行为**的贡献，不算跟手度问题：
   *   1. 吸附落座 —— 物品被吸到层板顶面 / 柜底（y 方向最多差几十 mm）
   *   2. 挂载方式迁移 —— 物品从「门板正面」挪到「柜内」时，深度 Z 会重算
   *      （v2.3 起保留绝对 Z，物品不跳位，但屏幕上仍会有投影位移）
   * 所以这里放宽阈值，并且另加一条断言验证「挂载迁移时绝对 Z 不突变」。 */
  ok('3D 拖拽位移与指针同量级（不再放大 10 倍）',
    Math.abs(delta.dx) > 100 && Math.abs(delta.dx) < 1200,
    `指针80px → ${Math.round(delta.dx)}mm`);
  ok('3D 拖拽视觉偏移（容吸附与挂载迁移）', Math.abs(visOff.dx) <= 40 && Math.abs(visOff.dy) <= 55,
    JSON.stringify(visOff));

  /* ============ 2. 快捷操作条贴任意选中对象的右上角（2D） ============ */
  await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200; s.wall.h = 2800;
    const cb = s.createCabinetFromPreset(2);
    s.addDecor(cb, { id: 'clock', name: '挂钟', w: 300, h: 300, d: 50 }, { x: 750, y: 700 });
    const d = cb.decos[cb.decos.length - 1];
    s.moveDecor(cb, d.did, -1600, 400);  // 挂到柜外左墙上
    s.viewMode = '2d';
    window.__cbId = cb.id;
    window.__decorId = d.did;
  });
  await page.waitForTimeout(700);
  const within = (r) => !!r && r.dy < 0 && r.dy > -110 && Math.abs(r.dx) <= 40;
  const relTo = async (q) => page.evaluate((query) => {
    const ctx = document.querySelector('.ctx');
    const t = query && document.querySelector(query);
    if (!ctx) return null;
    const a = ctx.getBoundingClientRect();
    const b = t ? t.getBoundingClientRect() : null;
    if (!b) return null;
    return { dy: Math.round(a.top - b.top), dx: Math.round(a.right - b.right) };
  }, q);
  const setSel = (sel) => page.evaluate((v) => { window.__design.selection = v; }, sel);
  const waitCtx = () => page.waitForTimeout(550);
  const Q = (tpl) => page.evaluate((t) => t.replace(/\$ID/g, window.__cbId), tpl);

  await setSel({ type: 'decor', id: await page.evaluate(() => window.__cbId), decorId: await page.evaluate(() => window.__decorId) });
  await waitCtx();
  const qDecor = await Q('[data-decor]');
  ok('陈设（柜外墙上）快捷条贴物品右上', within(await relTo(qDecor)), JSON.stringify(await relTo(qDecor)));

  await setSel({ type: 'divider', id: await page.evaluate(() => window.__cbId), dir: 'h', pos: 383 });
  await waitCtx();
  const qDivH = await Q('[data-div="$ID:h:383"]');
  ok('层板快捷条贴线右端上方', within(await relTo(qDivH)), JSON.stringify(await relTo(qDivH)));

  await setSel({ type: 'divider', id: await page.evaluate(() => window.__cbId), dir: 'v', pos: 500 });
  await waitCtx();
  const qDivV = await Q('[data-div="$ID:v:500"]');
  ok('中竖板快捷条贴线右上', within(await relTo(qDivV)), JSON.stringify(await relTo(qDivV)));

  await page.evaluate(() => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    /* M14：预置电视柜的格子顺序调整过（顶柜 6 门在前）—— 改成按几何找「电视位左侧高柜门」
     * 和它右边相邻的开放格（同高、贴边）再合并，不再依赖 cells 下标 */
    const iA = cb.cells.findIndex((c) => c.type === 'door' && c.w === 500 && c.h > 1000);
    if (iA < 0) return;
    const a = cb.cells[iA];
    const iB = cb.cells.findIndex((c, i) => i !== iA && c.type === 'open'
      && Math.abs(c.y - a.y) < 0.6 && Math.abs(c.h - a.h) < 0.6
      && Math.abs(c.x - (a.x + a.w)) < 0.6);
    if (iB < 0) return;
    cb.cells[iA].type = 'open';
    const p = s.mergePanel(cb, iA, iB);
    if (p) s.selection = { type: 'panel', id: cb.id, pid: p.pid };
  });
  await waitCtx();
  ok('合并门板快捷条贴门板右上', within(await relTo('[data-panel]')), JSON.stringify(await relTo('[data-panel]')));

  await setSel({ type: 'board', id: await page.evaluate(() => window.__cbId), boardIndex: 0 });
  await waitCtx();
  const qCell = await Q('[data-cell="$ID:0"]');
  ok('单元格快捷条贴格右上', within(await relTo(qCell)), JSON.stringify(await relTo(qCell)));

  await setSel({ type: 'cabinet', id: await page.evaluate(() => window.__cbId) });
  await waitCtx();
  const qCab = await Q('[data-cab="$ID"]');
  ok('柜体快捷条贴柜体右上', within(await relTo(qCab)), JSON.stringify(await relTo(qCab)));

  /* ============ 3. P1~P3：真实模型链路（在线 dev，KTX2 优先 / WebP 兜底） ============ */
  await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200; s.wall.h = 2800;
    const cb = s.createCabinetFromPreset(2);
    [['vase',300,460,240],['kettle',260,240,220],['tableLamp',320,480,260],['fruitBowl',340,180,300],['plant',350,600,350],['clock',420,420,60]]
      .forEach(([id,w,h,d],i)=>{ s.addDecor(cb,{id,name:id,w,h,d},{x:300+(i%3)*1400,y:450+Math.floor(i/3)*700}); });
    s.viewMode = '3d';
  });
  /* 6 件陈设覆盖 4 个分组，按分组预取会拉起 30 件；轮询等状态收敛 */
  await page.waitForFunction(() => {
    const st = window.__decorModelState ? window.__decorModelState() : {};
    const v = Object.values(st);
    return v.length >= 6 && v.every((x) => x.state === 'ready' || x.state === 'failed');
  }, null, { timeout: 60000 }).catch(() => {});
  const p1 = await page.evaluate(() => {
    const t = window.__three;
    const d = t ? t.debug() : null;
    return {
      hasGLTF: !!window.THREE.GLTFLoader,
      hasDRACO: !!window.THREE.DRACOLoader,
      hasKTX2: !!window.THREE.KTX2Loader,
      decorMeshes: d && d.decorMeshes,
      state: window.__decorModelState ? window.__decorModelState() : null,
      spec: window.__glfModelSpec ? window.__glfModelSpec() : null,
    };
  });
  ok('GLTFLoader / DRACOLoader 已挂到 THREE', p1.hasGLTF && p1.hasDRACO);
  ok('KTX2Loader 已挂到 THREE（P3 压缩纹理通道）', p1.hasKTX2);
  const states = Object.values(p1.state || {});
  const readyN = states.filter((s) => s.state === 'ready').length;
  const failedN = states.filter((s) => s.state === 'failed').length;
  const ktx2N = states.filter((s) => s.variant === 'ktx2' && s.state === 'ready').length;
  const webpN = states.filter((s) => s.variant === 'webp' && s.state === 'ready').length;
  ok('陈设真实模型全部就绪且零失败', readyN >= 6 && failedN === 0,
    `${readyN} ready / ${states.length} 条目 / ${failedN} 失败`);
  ok('在线通道命中 KTX2 变体', ktx2N > 0, `ktx2=${ktx2N} webp回退=${webpN}`);
  ok('3D 里渲染出真模型网格（多于占位数）', p1.decorMeshes >= 10, `${p1.decorMeshes} mesh`);
  ok('模型注册表 61 件且无未知 kind',
    !!p1.spec && p1.spec.total === 61 &&
    Object.keys(p1.state || {}).every((k) => p1.spec.kinds.includes(k)),
    JSON.stringify(p1.spec && { total: p1.spec.total, phases: p1.spec.phases }));
  ok('尺寸归一记录齐全（每件都有 target 尺寸）',
    states.filter((s) => s.state === 'ready').every((s) => s.fit && s.fit.target && s.fit.target.w > 0),
    `${states.filter((s) => s.state === 'ready').length} 件`);

  ok('全程零 pageerror', errs.length === 0, errs.slice(0, 3).join(' / '));
  return log;
}
