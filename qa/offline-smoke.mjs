/* v2.4 离线单文件版基础冒烟（唯一的交付文件）
 *
 *   playwright-cli open --persistent --idle-timeout 0 "about:blank"
 *   playwright-cli run-code "$(cat qa/offline-smoke.mjs)"
 */
async (page) => {
  const log = [];
  const ok = (n, c, e = '') => log.push(`${c ? 'PASS' : 'FAIL'} | ${n}${e ? ' | ' + e : ''}`);
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror:' + String(e).slice(0, 160)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errs.push('console:' + m.text().slice(0, 160)); });

  const url = 'file:///D:/ProgramData/WorkBuddy/2026-11-05-18-07-16/guilifang/dist/'
    + encodeURIComponent('柜立方-离线单文件版.html');
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  ok('启动 Loading 已渲染', await page.evaluate(() => {
    const el = document.getElementById('glf-boot');
    return !!el && el.getBoundingClientRect().width > 0;
  }));
  await page.waitForTimeout(2200);
  ok('Loading 自动收起', await page.evaluate(() => !document.getElementById('glf-boot')));
  ok('离线单文件可打开', await page.evaluate(() => !!document.querySelector('canvas, svg')));
  const base = await page.evaluate(() => !!window.__design);
  ok('store 已挂载', base);
  /* v2.4：three.js / GLTFLoader / GLB 全是惰性文本，首屏不执行、不建 3D 场景 */
  const noThreeAtFirst = await page.evaluate(() => typeof window.THREE === 'undefined' && !window.__three);
  ok('首屏未执行 3D 引擎（按需挂载）', noThreeAtFirst);

  /* 建柜 + 加陈设 + 切 3D */
  const run = await page.evaluate(async () => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200;
    const cb = s.createCabinetFromPreset(0);
    s.addDecor(cb, { id: 'vase', name: '花瓶', w: 260, h: 460, d: 220 }, { x: 300, y: 1200 });
    s.addDecor(cb, { id: 'tableLamp', name: '台灯', w: 300, h: 460, d: 240 }, { x: 900, y: 1200 });
    s.selection = { type: 'cabinet', id: cb.id };
    s.viewMode = '3d';
    return { cabs: s.wall.cabinets.length, decos: cb.decos.length };
  });
  await page.waitForTimeout(1800);
  ok('离线版可建柜并放陈设', run.cabs === 1 && run.decos === 2, JSON.stringify(run));
  const d3 = await page.evaluate(() => (window.__three ? window.__three.debug() : null));
  ok('离线版 3D 正常出网格', !!d3 && d3.mesh > 20, JSON.stringify({ mesh: d3 && d3.mesh, lathe: d3 && d3.latheMeshes }));
  ok('three.js 已从内联资源按需执行', await page.evaluate(() => typeof window.THREE === 'object'));
  /* 切回 2D（离线单文件是打包后的，不能再 import 源码模块） */
  const svgLen = await page.evaluate(() => {
    window.__design.viewMode = '2d';
    return document.querySelectorAll('.canvas-stage svg').length;
  });
  await page.waitForTimeout(600);
  ok('离线版 2D 正常渲染', svgLen >= 1, `${svgLen}`);
  ok('离线版零报错', errs.length === 0, errs.slice(0, 2).join(' / '));
  return log;
}
