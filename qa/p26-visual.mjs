/* v2.6 视觉留档：61 件全量模型 + 旋转效果
   产物：qa/v26-models-rotation.png */
async (page) => {
  const log = [];
  const ok = (name, cond, extra = '') =>
    log.push((cond ? 'PASS' : 'FAIL') + ' | ' + name + (extra ? ' — ' + extra : ''));

  await page.setViewportSize({ width: 1500, height: 940 });
  await page.goto('http://127.0.0.1:5183/?fresh=1', { waitUntil: 'load' });
  await page.waitForTimeout(1800);

  /* 放一批代表性陈设（覆盖新增品类），并给部分设置旋转角 */
  const r = await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4800; s.wall.h = 2900;
    const cb = s.createCabinetFromPreset(0);
    const items = [
      ['tv', 1200, 700, 90, 0], ['fridge', 700, 1800, 650, 0], ['toyCar', 260, 110, 130, 35],
      ['vrHeadset', 240, 160, 220, 0], ['gamepad', 180, 60, 120, 20], ['photoFrame', 260, 320, 40, 90],
      ['sculpture', 220, 380, 220, 0], ['speaker', 220, 380, 240, 0], ['plantTall', 420, 1200, 420, 45],
      ['mirror', 500, 1400, 60, 0], ['usbSocket', 90, 140, 40, 0], ['throwPillow', 400, 120, 400, 30],
    ];
    items.forEach(([id, w, h, d, rot], i) => {
      const dec = s.addDecor(cb, { id, name: id, w, h, d },
        { x: 220 + (i % 6) * 760, y: i < 6 ? 560 : 1560 });
      if (rot && dec) s.setDecorRotation(cb, dec.did, rot);
    });
    s.viewMode = '3d';
    return { decos: cb.decos.length, rots: cb.decos.map(k => k.rotY || 0) };
  });
  ok('陈设放置与旋转设置', r.decos === 12, JSON.stringify(r.rots));
  await page.waitForTimeout(6500);

  const st = await page.evaluate(() => {
    const m = window.__decorModelState ? window.__decorModelState() : {};
    const vals = Object.values(m);
    const t = window.__three;
    const rots = t && t.decorRotations ? t.decorRotations() : {};
    return {
      ready: vals.filter(v => v.state === 'ready').length,
      failed: vals.filter(v => v.state === 'failed').length,
      rotated: Object.values(rots).filter(v => v.deg !== 0).length,
      rots,
    };
  });
  ok('模型就绪无失败', st.ready >= 12 && st.failed === 0,
    'ready=' + st.ready + ' failed=' + st.failed);
  ok('3D 旋转枢轴生效（4 件带角度）', st.rotated >= 4,
    JSON.stringify(st.rots));

  await page.waitForTimeout(900);
  await page.screenshot({ path: 'D:/ProgramData/WorkBuddy/2026-11-05-18-07-16/guilifang/qa/v26-models-rotation.png' });
  ok('截图已保存', true, 'qa/v26-models-rotation.png');
  return log;
}
