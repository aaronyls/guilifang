/* 视觉验证：截图确认外轮廓 / hover / Z 轴 / 3D 快捷条 */
async (page) => {
  const log = [];
  await page.setViewportSize({ width: 1500, height: 940 });
  await page.goto('http://127.0.0.1:5183/?fresh=1', { waitUntil: 'load' });
  await page.waitForTimeout(2500);

  await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200; s.wall.h = 2800;
    const cb = s.createCabinetFromPreset(0);
    s.addDecor(cb, { id: 'vase', name: '花瓶', w: 260, h: 460, d: 220 }, { x: 400, y: 1300 });
    s.addDecor(cb, { id: 'plant', name: '绿植', w: 350, h: 600, d: 350 }, { x: 1000, y: 1300 });
    s.addDecor(cb, { id: 'clock', name: '挂钟', w: 300, h: 300, d: 50 }, { x: 1700, y: 900 });
    s.addDecor(cb, { id: 'tableLamp', name: '台灯', w: 300, h: 460, d: 240 }, { x: 2200, y: 1300 });
    s.selection = { type: 'decor', id: cb.id, decorId: cb.decos[0].did };
    window.__cbId = cb.id;
  });
  await page.waitForTimeout(900);
  await page.screenshot({ path: 'qa/v23-2d-selected.png' });

  /* 悬停另一个物品 */
  const hovPt = await page.evaluate(() => {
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
    return { x: r.left + (cx / vbW) * r.width, y: r.top + (cy / vbH) * r.height };
  });
  await page.mouse.move(hovPt.x, hovPt.y);
  await page.waitForTimeout(700);
  await page.screenshot({ path: 'qa/v23-2d-hover.png' });
  log.push('INFO | 2D 截图完成');

  /* 切 3D */
  await page.evaluate(() => { window.__design.viewMode = '3d'; });
  await page.waitForTimeout(4000);
  await page.screenshot({ path: 'qa/v23-3d-selected.png' });

  /* 3D 悬停另一个物品 */
  const hov3d = await page.evaluate(() => {
    const t = window.__three;
    const cb = window.__design.wall.cabinets[0];
    const d = cb.decos.find((x) => x.kind === 'vase');
    return t.screenOfDecor(cb.id, d.did);
  });
  if (hov3d && hov3d.pageX) {
    await page.mouse.move(hov3d.pageX, hov3d.pageY);
    await page.waitForTimeout(800);
  }
  await page.screenshot({ path: 'qa/v23-3d-hover.png' });
  log.push('INFO | 3D 截图完成');

  /* Z 轴：把花瓶往前推 200mm，截图看深度变化 */
  const zInfo = await page.evaluate(() => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    const d = cb.decos.find((x) => x.kind === 'vase');
    const before = s.decorDepthOf(cb, d.did);
    s.setDecorDepth(cb, d.did, before.baseZ + 200, { absolute: true, snap: false });
    s.selection = { type: 'decor', id: cb.id, decorId: d.did };
    return { before, after: s.decorDepthOf(cb, d.did) };
  });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: 'qa/v23-3d-depth.png' });
  log.push('INFO | Z ' + JSON.stringify(zInfo.after));
  return log;
}
