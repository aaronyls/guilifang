/* P2/P3 视觉留档：离线单文件版 3D 里真实 GLB 模型的渲染效果
   产物：qa/v25-p23-models.png */
async (page) => {
  const shot = 'D:/ProgramData/WorkBuddy/2026-11-05-18-07-16/guilifang/qa/v25-p23-models.png';
  const url = 'file:///D:/ProgramData/WorkBuddy/2026-11-05-18-07-16/guilifang/dist/'
    + encodeURIComponent('柜立方-离线单文件版.html');
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2300);
  await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200; s.wall.h = 2800;
    const cb = s.createCabinetFromPreset(2);
    const items = [
      ['vase', 200, 350, 200], ['kettle', 200, 250, 180],
      ['tableLamp', 250, 450, 250], ['fruitBowl', 300, 150, 300],
      ['microwave', 500, 300, 350], ['clayPot', 220, 240, 220],
      ['bookRow', 400, 280, 200], ['alarmClock', 140, 160, 90],
    ];
    items.forEach(([id, w, h, d], i) => {
      s.addDecor(cb, { id, name: id, w, h, d },
        { x: 320 + (i % 4) * 900, y: 600 + Math.floor(i / 4) * 850 });
    });
    s.selection = null;   /* 清掉选中态，避免快捷条挡住模型 */
    s.viewMode = '3d';
  });
  await page.waitForFunction(() => {
    const st = window.__decorModelState ? window.__decorModelState() : {};
    const v = Object.values(st);
    return v.length >= 8 && v.every((x) => x.state === 'ready' || x.state === 'failed');
  }, null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(1200);
  await page.screenshot({ path: shot, animations: 'disabled' });
  const st = await page.evaluate(() => window.__decorModelState ? window.__decorModelState() : {});
  const v = Object.values(st);
  return ['截图 ' + shot,
    'ready=' + v.filter((x) => x.state === 'ready').length + '/' + v.length];
}
