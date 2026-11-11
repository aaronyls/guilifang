/* =============================================================
 * P2/P3 专项回归：KTX2 压缩纹理通道 + WebP 自动回退 + 体积守门
 *
 *   playwright-cli open --persistent --idle-timeout 0 "about:blank"
 *   playwright-cli run-code "$(cat qa/regression15-p23.mjs)"
 *
 * 本脚本自己 page.goto，不依赖 open 时的初始 URL（连跑多脚本时的老坑）。
 * 三段：资源可达性 → 正常 KTX2 命中 → 人为阻断 KTX2 后回退 WebP。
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
    /* 第 3 段会人为把 KTX2 请求打成 404，浏览器必然记一条资源错误，属 QA 噪音 */
    if (/models\/decor\/ktx2\//.test(where)) return;
    errs.push('console:' + m.text().slice(0, 200));
  });

  const URL_DEV = 'http://127.0.0.1:5183/';
  const seed = async (tag) => {
    await page.goto(URL_DEV + '?fresh=' + tag, { waitUntil: 'load' });
    await page.waitForTimeout(1400);
    await page.evaluate(() => {
      const s = window.__design;
      s.resetCanvas(); s.wall.w = 4200; s.wall.h = 2800;
      const cb = s.createCabinetFromPreset(0);
      s.addDecor(cb, { id: 'vase', name: 'vase', w: 200, h: 350, d: 200 }, { x: 320, y: 1200 });
      s.viewMode = '3d';
    });
    /* 按分组预取 floral 组，等该批模型状态全部收敛 */
    await page.waitForFunction(() => {
      const st = window.__decorModelState ? window.__decorModelState() : {};
      const v = Object.values(st);
      return v.length >= 10 && v.every((x) => x.state === 'ready' || x.state === 'failed');
    }, null, { timeout: 60000 }).catch(() => {});
  };
  const variants = async () => page.evaluate(() => {
    const st = window.__decorModelState ? window.__decorModelState() : {};
    const v = Object.values(st);
    return {
      total: v.length,
      ready: v.filter((x) => x.state === 'ready').length,
      failed: v.filter((x) => x.state === 'failed').length,
      ktx2: v.filter((x) => x.variant === 'ktx2').length,
      webp: v.filter((x) => x.variant === 'webp').length,
      errors: v.filter((x) => x.state === 'failed').map((x) => x.error).slice(0, 2),
    };
  });

  /* ---------- 1. 资源与规范 ---------- */
  await page.goto(URL_DEV + '?fresh=p23', { waitUntil: 'load' });
  await page.waitForTimeout(1200);
  const res = await page.evaluate(async () => {
    const head = async (u) => { try { return (await fetch(u, { method: 'HEAD' })).status; } catch (e) { return -1; } };
    return {
      spec: window.__glfModelSpec ? window.__glfModelSpec() : null,
      ktx2: await head('/models/decor/ktx2/vase.glb'),
      webp: await head('/models/decor/vase.glb'),
      loader: await head('/vendors/three/KTX2Loader.js'),
      wasm: await head('/vendors/three/basis/basis_transcoder.wasm'),
    };
  });
  ok('KTX2 变体 GLB 已部署', res.ktx2 === 200, `HTTP ${res.ktx2}`);
  ok('WebP 兜底 GLB 已部署', res.webp === 200, `HTTP ${res.webp}`);
  ok('KTX2Loader UMD 已部署', res.loader === 200, `HTTP ${res.loader}`);
  ok('Basis transcoder 已部署', res.wasm === 200, `HTTP ${res.wasm}`);
  ok('模型规范 61 件 / 9 组 / P1 6 + P2 19 + P3 18 + P4 18',
    !!res.spec && res.spec.total === 61 && Object.keys(res.spec.groups).length === 9 &&
    res.spec.phases.P1 === 6 && res.spec.phases.P2 === 19 &&
    res.spec.phases.P3 === 18 && res.spec.phases.P4 === 18,
    JSON.stringify(res.spec && { total: res.spec.total, phases: res.spec.phases }));
  ok('KTX2 61 件且离线内联资产守住 4MB',
    !!res.spec && res.spec.ktx2 === 61 && res.spec.inlineKB <= 4096,
    `ktx2=${res.spec && res.spec.ktx2} inline=${res.spec && res.spec.inlineKB} KB`);

  /* ---------- 2. 正常路径：在线优先命中 KTX2 ---------- */
  await seed('p23-ktx2');
  const normal = await variants();
  const hasKTX2 = await page.evaluate(() => !!window.THREE.KTX2Loader);
  ok('KTX2Loader 已挂到 THREE（detectSupport 走 renderer）', hasKTX2);
  ok('正常路径命中 KTX2 变体且零失败',
    normal.ktx2 > 0 && normal.failed === 0 && normal.ready === normal.total,
    JSON.stringify(normal));

  /* ---------- 3. 降级路径：阻断 KTX2，应自动回退 WebP ---------- */
  const errsBeforeFallback = errs.length;
  const blockKTX2 = (route) => route.fulfill({ status: 404, body: 'blocked for QA' });
  await page.route('**/models/decor/ktx2/**', blockKTX2);
  await seed('p23-fallback');
  const fb = await variants();
  await page.unroute('**/models/decor/ktx2/**', blockKTX2);
  ok('KTX2 全部 404 时自动回退 WebP 且零失败',
    fb.total >= 10 && fb.webp === fb.total && fb.ktx2 === 0 && fb.failed === 0,
    JSON.stringify(fb));
  ok('回退后真模型包围盒尺寸仍有效', await page.evaluate(() => {
    const v = Object.values(window.__decorModelState ? window.__decorModelState() : {});
    return v.length > 0 && v.every((x) => x.state === 'ready' && x.size && x.size.x > 0 && x.size.y > 0);
  }));
  /* 若浏览器把 404 的 location 报成页面地址（where 不含 ktx2），
     再按「拦截段之后且是 404」兜底剔除，其余真实错误一律不放过。 */
  const realErrs = errs.filter((e, i) => !(i >= errsBeforeFallback && /404/.test(e)));
  ok('全程零 pageerror（排除 QA 主动阻断 KTX2 的 404）',
    realErrs.length === 0, realErrs.slice(0, 3).join(' / '));
  return log;
}
