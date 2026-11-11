/* =============================================================
 * v2.4 离线单文件版统一验证（唯一的交付文件）
 *
 *   playwright-cli open --persistent --idle-timeout 0 "about:blank"
 *   playwright-cli run-code "$(cat qa/verify-offline.mjs)"
 *
 * 覆盖：启动 Loading、零外部依赖、首屏不碰 3D 资源、建柜 / 陈设 / 3D 渲染、
 *       P1~P4 全量 61 件 WebP+Draco GLB 解码就绪、尺寸归一、零报错
 *
 * 注意：61 件按分组预取 + 并发上限 2，Draco 解码耗时较长，
 *       用轮询等模型状态收敛，别写死一个短 waitForTimeout。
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
  const boot = await page.evaluate(() => {
    const el = document.getElementById('glf-boot');
    return {
      exists: !!el,
      width: el ? el.getBoundingClientRect().width : 0,
      text: el ? (document.getElementById('glf-boot-text') || {}).textContent : '',
      status: window.__GLF_BOOT ? window.__GLF_BOOT.status() : null,
    };
  });
  ok('打开时启动 Loading 可见', boot.exists && boot.width > 0, JSON.stringify(boot));
  ok('Loading 带进度状态', !!boot.status && typeof boot.status.progress === 'number', JSON.stringify(boot.status));

  await page.waitForTimeout(2200);
  const after = await page.evaluate(() => ({
    gone: !document.getElementById('glf-boot'),
    ui: !!document.querySelector('.canvas-stage svg, canvas'),
    design: !!window.__design,
    three: typeof window.THREE,
    scene: !!window.__three,
    glbParsed: !!window.__GLB_BLOB,
    inlineData: !!document.getElementById('glf-inline-models'),
    inlineThree: !!document.getElementById('glf-vendor-three'),
    inlineGltf: !!document.getElementById('glf-vendor-gltf'),
    inlineDraco: !!document.getElementById('glf-vendor-draco'),
  }));
  ok('Loading 自动淡出移除', after.gone, JSON.stringify(after));
  ok('2D 工作台可用', after.ui && after.design);
  ok('three / 加载器 / 模型都内联为惰性文本',
    after.inlineData && after.inlineThree && after.inlineGltf && after.inlineDraco);
  ok('首屏未执行 three.js、未建 3D 场景', after.three === 'undefined' && !after.scene);
  ok('首屏未解析内联模型数据（惰性）', after.glbParsed === false);
  ok('首屏零外部资源请求', !reqs.some((u) => /\/(assets|vendors|models)\//.test(u)),
    JSON.stringify(reqs.filter((u) => /\/(assets|vendors|models)\//.test(u)).slice(0, 3)));

  /* 建柜 → 放陈设（覆盖全部 9 个分组 / P1~P4，让按分组预取把 61 件全排进队列）→ 切 3D */
  const r = await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200; s.wall.h = 2800;
    const cb = s.createCabinetFromPreset(0);
    const items = [
      ['vase', 200, 350, 200],        // P1 floral
      ['microwave', 500, 300, 350],   // P2 appliance
      ['clayPot', 220, 240, 220],     // P2 floral
      ['potSet', 350, 250, 350],      // P2 kitchen
      ['bookRow', 400, 280, 200],     // P3 book
      ['throwPillow', 400, 120, 400], // P3 storage
      ['wallLamp', 220, 300, 160],    // P3 light
      ['alarmClock', 140, 160, 90],   // P3 deco
      ['console', 350, 90, 250],      // P4 game
      ['socket5', 86, 86, 12],        // P4 outlet
    ];
    items.forEach(([id, w, h, d], i) => {
      s.addDecor(cb, { id, name: id, w, h, d },
        { x: 220 + (i % 5) * 780, y: 520 + Math.floor(i / 5) * 900 });
    });
    s.viewMode = '3d';
    return { cabs: s.wall.cabinets.length, decos: cb.decos.length };
  });
  ok('单文件版可建柜放陈设（9 组 / P1~P4）', r.cabs === 1 && r.decos === 10, JSON.stringify(r));

  await page.waitForTimeout(5200);
  const d3 = await page.evaluate(() => (window.__three ? window.__three.debug() : null));
  ok('3D 场景正常渲染', !!d3 && d3.mesh > 20, JSON.stringify(d3 && { mesh: d3.mesh }));
  ok('切 3D 后按需执行内联 three.js', await page.evaluate(() => typeof window.THREE === 'object'));

  /* ---- 模型规范（v2.6：DECOR_ITEMS 61 件 100% 覆盖） ---- */
  const spec = await page.evaluate(() => (window.__glfModelSpec ? window.__glfModelSpec() : null));
  ok('模型规范 61 件 / P1 6 + P2 19 + P3 18 + P4 18',
    !!spec && spec.total === 61 && spec.phases.P1 === 6 && spec.phases.P2 === 19
    && spec.phases.P3 === 18 && spec.phases.P4 === 18,
    JSON.stringify(spec && { total: spec.total, phases: spec.phases }));
  ok('模型规范 9 个分组齐全',
    !!spec && Object.keys(spec.groups).length === 9 &&
    Object.values(spec.groups).reduce((a, b) => a + b, 0) === 61,
    JSON.stringify(spec && spec.groups));
  ok('电器 / 游戏 / 插座三大缺口品类已登记',
    !!spec && ['tv', 'monitor', 'fridge', 'console', 'controller', 'socket5', 'floorSocket']
      .every((k) => spec.kinds.includes(k)),
    JSON.stringify(spec && spec.kinds.filter((k) => /^(tv|monitor|fridge|console|socket)/.test(k))));
  ok('KTX2 变体登记 61 件（仅公网使用，离线不加载）', !!spec && spec.ktx2 === 61,
    `ktx2=${spec && spec.ktx2}`);
  ok('离线内联资产守住 4MB 预算', !!spec && spec.inlineKB <= 4096, `${spec && spec.inlineKB} KB`);

  const blob = await page.evaluate(() => {
    const b = window.__GLF_BOOT;
    const u = b && b.blobUrl ? b.blobUrl('dracoDecoder') : null;
    return { isBlob: !!u && /^blob:/.test(u), url: u ? u.slice(0, 32) : null };
  });
  ok('Draco 解码器以 Blob URL 提供（file:// 下零外部请求）', blob.isBlob, JSON.stringify(blob));

  /* 61 件按并发上限 2 逐个解码，轮询等状态收敛（别写死短等待） */
  await page.waitForFunction(() => {
    const st = window.__decorModelState ? window.__decorModelState() : {};
    const v = Object.values(st);
    return v.length >= 61 && v.every((x) => x.state === 'ready' || x.state === 'failed');
  }, null, { timeout: 90000 }).catch(() => {});

  const st = await page.evaluate(() => ({
    models: window.__decorModelState ? window.__decorModelState() : {},
    blobKeys: window.__GLB_BLOB ? Object.keys(window.__GLB_BLOB).length : 0,
  }));
  const values = Object.values(st.models);
  const ready = values.filter((v) => v.state === 'ready').length;
  const failed = values.filter((v) => v.state === 'failed').length;
  ok('P1~P4 全量 61 件 GLB 解码就绪（非占位）', ready === 61 && failed === 0,
    `ready=${ready} failed=${failed} 条目=${values.length}`);
  const sizes = values.filter((v) => v.state === 'ready').map((v) => v.size);
  ok('真模型包围盒尺寸有效', sizes.length === 61 && sizes.every((s) => s && s.x > 0 && s.y > 0 && s.z > 0),
    JSON.stringify(sizes.slice(0, 2)));
  const fits = values.filter((v) => v.state === 'ready').map((v) => v.fit);
  ok('尺寸归一记录齐全（native / target / group）',
    fits.length === 61 && fits.every((f) => f && f.native && f.native.x > 0 &&
      f.target && f.target.w > 0 && f.target.h > 0 && f.target.d > 0 && !!f.group),
    JSON.stringify(fits.slice(0, 1)));
  ok('模型数据按需解析（61 件全在）', st.blobKeys === 61, `keys=${st.blobKeys}`);
  ok('切 3D / 解码 61 件模型后仍零外部资源请求',
    !reqs.some((u) => /\/(assets|vendors|models)\//.test(u)),
    JSON.stringify(reqs.filter((u) => /\/(assets|vendors|models)\//.test(u)).slice(0, 3)));
  ok('全程零 pageerror / console error', errs.length === 0, errs.slice(0, 2).join(' / '));
  return log;
}
