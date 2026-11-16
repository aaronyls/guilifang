/* =============================================================
 * v2.6 专项：陈设绕 Y 轴旋转（朝向）
 *
 *   playwright-cli open --persistent --idle-timeout 0 "about:blank"
 *   playwright-cli run-code "$(cat qa/regression16-rotation.mjs)"
 *
 * 覆盖：默认字段 / action 语义与角度归一化 / 2D 角标 / 导出导入往返 /
 *       撤销重做 / 3D 枢轴真实旋转 / 选中框跟随 / 快捷条 ±90°。
 * 本脚本自己 page.goto，不依赖 open 时的初始 URL。
 * ============================================================= */
async (page) => {
  const log = [];
  const ok = (n, c, e = '') => log.push(`${c ? 'PASS' : 'FAIL'} | ${n}${e ? ' | ' + e : ''}`);
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror:' + String(e).slice(0, 200)));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const where = (m.location() || {}).url || '';
    if (/favicon/i.test(where) || /favicon/i.test(m.text())) return;
    errs.push('console:' + m.text().slice(0, 200));
  });

  await page.setViewportSize({ width: 1500, height: 940 });
  await page.goto('http://127.0.0.1:5183/?fresh=rot', { waitUntil: 'load' });

  /* v3.7：2D 立面视图已从界面移除（渲染器保留给导出/方案包）。
   * 本套件针对的是「立面视图的渲染与 DOM」，这里显式切到 elevation 模式。 */
  await page.evaluate(() => { const s = window.__design; s.viewMode = '2d'; s.setCanvasMode('elevation'); });
  await page.waitForTimeout(260);
  await page.waitForTimeout(1400);

  /* ---------- 1. 新建陈设的默认朝向 ---------- */
  const setup = await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200; s.wall.h = 2800;
    const cb = s.createCabinetFromPreset(2);
    s.addDecor(cb, { id: 'toyCar', name: '车模', w: 250, h: 100, d: 100 }, { x: 500, y: 1100 });
    s.addDecor(cb, { id: 'tv', name: '电视', w: 1200, h: 700, d: 70 }, { x: 1800, y: 1100 });
    return {
      cabId: cb.id,
      decos: cb.decos.map((d) => ({ did: d.did, kind: d.kind, rotY: d.rotY })),
    };
  });
  ok('新建陈设自带 rotY 默认 0',
    setup.decos.length === 2 && setup.decos.every((d) => d.rotY === 0),
    JSON.stringify(setup.decos));
  ok('车模 / 电视两件都已进入陈设库',
    setup.decos.map((d) => d.kind).join(',') === 'toyCar,tv');

  /* ---------- 2. action 语义 ---------- */
  const act = await page.evaluate(() => {
    const s = window.__design, cb = s.wall.cabinets[0], did = cb.decos[0].did;
    s.setDecorRotation(cb, did, 90);                         const a = cb.decos[0].rotY;
    s.setDecorRotation(cb, did, 45, { relative: true });     const b = cb.decos[0].rotY;
    s.setDecorRotation(cb, did, -30);                        const c = cb.decos[0].rotY;
    s.nudgeDecorRotation(cb, did, 15);                       const d = cb.decos[0].rotY;
    return { a, b, c, d };
  });
  ok('绝对 / 相对 / 负角归一化 / 拖拽增量都正确',
    act.a === 90 && act.b === 135 && act.c === 330 && act.d === 345,
    JSON.stringify(act));

  /* ---------- 3. 2D 朝向角标 ---------- */
  const svg = await page.evaluate(() =>
    (document.querySelector('.canvas-stage svg') || {}).outerHTML || '');
  ok('2D 立面出现朝向角标', /data-rot=/.test(svg) && /345°/.test(svg),
    `svgLen=${svg.length}`);
  ok('2D 的 data-decor 定位标记未被破坏', /data-decor=/.test(svg));

  /* ---------- 4. 导出 → 导入往返（顺带验证 dz 白名单修复） ---------- */
  const rt = await page.evaluate(async () => {
    const s = window.__design, cb = s.wall.cabinets[0], d = cb.decos[0];
    const ex = await import('/src/core/exporters.js');
    s.setDecorDepth(cb, d.did, 180, { absolute: true, snap: false });
    s.setDecorRotation(cb, d.did, 135);
    const before = { rotY: d.rotY, dz: d.dz };
    const res = s.importProjectText(ex.buildProjectJSON(s));
    const after = s.wall.cabinets[0].decos[0];
    return { ok: res.ok, before, after: { rotY: after.rotY, dz: after.dz } };
  });
  ok('工程文件可重新导入', rt.ok === true, JSON.stringify(rt));
  ok('导出→导入保留朝向 rotY',
    rt.before.rotY === 135 && rt.after.rotY === 135,
    JSON.stringify(rt));
  ok('导出→导入保留离墙距离 dz（白名单已补齐）',
    rt.before.dz != null && rt.after.dz === rt.before.dz,
    JSON.stringify(rt));

  /* ---------- 5. 撤销 / 重做 ---------- */
  const undo = await page.evaluate(() => {
    const s = window.__design, cb = s.wall.cabinets[0], did = cb.decos[0].did;
    s.setDecorRotation(cb, did, 270);
    const a = cb.decos[0].rotY;
    s.undo(); const b = s.wall.cabinets[0].decos[0].rotY;
    s.redo(); const c = s.wall.cabinets[0].decos[0].rotY;
    return { a, b, c };
  });
  ok('撤销 / 重做能还原朝向',
    undo.a === 270 && undo.b === 135 && undo.c === 270, JSON.stringify(undo));

  /* ---------- 6. 3D：枢轴真的转了 ---------- */
  await page.evaluate(() => {
    const s = window.__design, cb = s.wall.cabinets[0];
    s.selection = { type: 'decor', id: cb.id, decorId: cb.decos[0].did };
    s.viewMode = '3d';
  });
  await page.waitForTimeout(4000);
  const d3 = await page.evaluate(() => {
    const t = window.__three, s = window.__design;
    const cb = s.wall.cabinets[0];
    return {
      rots: t && t.decorRotations ? t.decorRotations() : {},
      outline: t && t.debugOutline ? t.debugOutline() : null,
      did0: cb.decos[0].did, rot0: cb.decos[0].rotY,
      did1: cb.decos[1].did, rot1: cb.decos[1].rotY,
      mesh: t && t.debug ? t.debug().mesh : 0,
    };
  });
  ok('3D 旋转枢轴角度与数据完全一致',
    !!d3.rots[d3.did0] && d3.rots[d3.did0].deg === d3.rot0,
    JSON.stringify({ want: d3.rot0, got: d3.rots[d3.did0] }));
  ok('未设置朝向的陈设保持 0°',
    !!d3.rots[d3.did1] && d3.rots[d3.did1].deg === 0,
    JSON.stringify(d3.rots[d3.did1]));
  ok('选中外轮廓跟随模型一起旋转',
    !!d3.outline && d3.outline.sel &&
    Math.abs(d3.outline.selRot - d3.rot0 * Math.PI / 180) < 0.001,
    JSON.stringify(d3.outline));
  ok('3D 场景正常渲染', d3.mesh > 20, `mesh=${d3.mesh}`);

  /* ---------- 7. 快捷条 ±90° ---------- */
  const beforeBtn = await page.evaluate(() => window.__design.wall.cabinets[0].decos[0].rotY);
  const btn = page.locator('button[title*="顺时针旋转"]');
  const hasBtn = await btn.count();
  let afterBtn = null;
  if (hasBtn) {
    await btn.first().click();
    await page.waitForTimeout(500);
    afterBtn = await page.evaluate(() => window.__design.wall.cabinets[0].decos[0].rotY);
  }
  ok('快捷条提供旋转按钮且点击生效',
    hasBtn > 0 && afterBtn === (beforeBtn + 90) % 360,
    `btn=${hasBtn} ${beforeBtn}→${afterBtn}`);

  const d3b = await page.evaluate(() => {
    const t = window.__three, s = window.__design;
    const cb = s.wall.cabinets[0];
    return { rot: cb.decos[0].rotY, pivot: t.decorRotations()[cb.decos[0].did] };
  });
  ok('快捷条改角后 3D 枢轴同步更新',
    !!d3b.pivot && d3b.pivot.deg === d3b.rot, JSON.stringify(d3b));

  ok('全程零 pageerror / console error', errs.length === 0, errs.slice(0, 3).join(' / '));
  return log;
}
