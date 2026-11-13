/* =============================================================
 * M3 离线单文件专项：多墙 3D 在 file:// 下同样成立
 *
 * 验证点（6 条）：
 *  - 离线包能开、Loading 退场、__design 可用
 *  - 3D 引擎仍按需从内联 JSON 载入（首屏不执行 three）
 *  - 建 L 型墙面 → 切 3D → 2 个墙 group、柜体各挂各墙
 *  - 全程零外部请求（file:// 单文件自包含）、零 pageerror
 *
 * 运行：node qa/_runner.mjs qa/verify-offline-m3.mjs
 * ============================================================= */
async (page) => {
  const log = [];
  const ok = (n, c, e = '') => log.push(`${c ? 'PASS' : 'FAIL'} | ${n}${e ? ' | ' + e : ''}`);
  const errs = [];
  const reqs = [];
  page.on('pageerror', (e) => errs.push('pageerror:' + String(e).slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errs.push('console:' + m.text().slice(0, 200)); });
  page.on('request', (r) => reqs.push(r.url()));

  const name = '柜立方-离线单文件版.html';
  const url = 'file:///D:/ProgramData/WorkBuddy/2026-11-05-18-07-16/guilifang/dist/' + encodeURIComponent(name);

  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2400);
  const boot = await page.evaluate(() => ({
    gone: !document.getElementById('glf-boot'),
    design: !!window.__design,
    threeAtFirst: typeof window.THREE,
  }));
  ok('离线包打开后 Loading 退场、工作台可用', boot.gone && boot.design, JSON.stringify(boot));
  ok('首屏仍未执行 three.js（按需惰性载入）', boot.threeAtFirst === 'undefined', String(boot.threeAtFirst));

  const build = await page.evaluate(() => {
    const s = window.__design;
    s.createCabinetFromPreset(0);
    const w2 = s.addWall({ length: 2400, height: 2800 });
    s.selectWall(w2.id);
    s.createCabinetFromPreset(0);
    s.viewMode = '3d';
    return { ok: true, walls: s.room.walls.length, cabs: s.room.cabinets.map((c) => c.wallId), w2: w2.id };
  });
  ok('离线版可搭 L 型空间（2 面墙 / 每墙 1 柜）',
    build.ok && build.walls === 2 && build.cabs.length === 2, JSON.stringify(build));

  try {
    await page.waitForFunction(() => window.__three && window.__three.isReady(), null, { timeout: 25000 });
  } catch (e) {
    ok('离线版 3D 引擎可载入（内联 three + 解码器）', false, String((e && e.message) || e).slice(0, 160));
  }
  await page.waitForTimeout(1200);
  const d3 = await page.evaluate(() => {
    const t = window.__three;
    if (!t) return null;
    const d = t.debug();
    return { groups: d.wallGroups, frames: d.wallFrames, cabs: d.cabs, mesh: d.mesh };
  });
  ok('离线版 3D 引擎可载入并渲染', !!d3 && d3.mesh > 0, d3 ? 'mesh=' + d3.mesh : 'no __three');
  ok('离线版多墙 3D：2 个墙 group（绕 Y 旋转 −90° + 平移）',
    !!d3 && d3.groups === 2 && d3.frames.some((f) => Math.abs(f.rotY + Math.PI / 2) < 1e-3),
    d3 ? JSON.stringify(d3.frames) : '');
  ok('离线版两柜各挂各墙（柜体世界坐标已按墙变换）',
    !!d3 && d3.cabs.length === 2 && new Set(d3.cabs.map((c) => c[3])).size === 2,
    d3 ? JSON.stringify(d3.cabs) : '');
  ok('全程零外部请求（file:// 单文件自包含）',
    !reqs.some((u) => /^https?:/.test(u)), JSON.stringify(reqs.filter((u) => /^https?:/.test(u)).slice(0, 3)));
  ok('全程零 pageerror', errs.length === 0, errs.slice(0, 2).join(' / '));

  return log;
}
