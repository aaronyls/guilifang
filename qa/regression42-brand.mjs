/* =============================================================
 * M22 品牌回归：产品名「柜立方 / CabiCube」+ 产品 LOGO 落位
 *
 * 判定要点：
 *   1) 文档标题 / favicon（data URI 图片）
 *   2) 左上角 LOGO：图片真实加载（naturalWidth>0，data URI）、品牌中英文「柜立方 / CabiCube」
 *   3) 加载页：跳动的 LOGO（glf-bounce 动画）+ 柜立方 + CabiCube + 副标题（阻止 main.js 保持遮罩）
 *   4) 方案包：标题 / h1 含中英文品牌、内嵌 LOGO（自包含），文件名仍为「柜立方-设计方案包-…」
 *   5) 使用/引导等品牌露出（三步上手弹窗标题）
 *
 * 运行：node qa/_runner.mjs qa/regression42-brand.mjs
 * ============================================================= */
async (page) => {
  const BASE = process.env.QA_BASE || 'http://127.0.0.1:5183';
  const log = [];
  const ok = (m, c, d) => log.push(`${c ? 'PASS' : 'FAIL'} | ${m}${d ? ' | ' + d : ''}`);
  const run = (fn, a) => page.evaluate(fn, a).catch((e) => ({ ok: false, err: String(e).slice(0, 260) }));
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror:' + String((e && e.message) || e).slice(0, 200)));

  await page.goto(BASE + '/?fresh=1', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__design, null, { timeout: 20000 });
  await page.waitForTimeout(900);

  /* ---------- G1 文档标题 / favicon / 顶栏品牌 ---------- */
  const g1 = await run(() => {
    const img = document.querySelector('.topbar .logo .mark img');
    const r = img ? img.getBoundingClientRect() : null;
    const icon = document.querySelector('link[rel="icon"]');
    return {
      ok: true,
      title: document.title,
      iconHref: icon ? icon.getAttribute('href').slice(0, 24) : '',
      imgOk: !!img && img.complete && img.naturalWidth > 0,
      imgData: !!img && /^data:image\/jpeg;base64,/.test(img.src),
      alt: img ? img.alt : '',
      w: r ? Math.round(r.width) : 0,
      h: r ? Math.round(r.height) : 0,
      name: (document.querySelector('.topbar .logo .name') || {}).textContent || '',
      en: (document.querySelector('.topbar .logo .en') || {}).textContent || '',
    };
  });
  ok('G1.1 文档标题含「柜立方」与「CabiCube」',
    !!(g1.ok && g1.title.includes('柜立方') && g1.title.includes('CabiCube')), g1.title);
  ok('G1.2 favicon 使用产品 LOGO（内联图片 data URI）',
    !!(g1.ok && /^data:image\/jpeg;base64,/.test(g1.iconHref)), g1.iconHref);
  ok('G1.3 左上角 LOGO 图片已加载（data URI，30×30）',
    !!(g1.ok && g1.imgOk && g1.imgData && g1.w === 30 && g1.h === 30), JSON.stringify({ ok: g1.imgOk, w: g1.w, h: g1.h }));
  ok('G1.4 顶栏品牌中英文：柜立方 / CabiCube',
    !!(g1.ok && g1.name === '柜立方' && g1.en === 'CabiCube' && /柜立方 CabiCube/.test(g1.alt)),
    JSON.stringify({ n: g1.name, e: g1.en, alt: g1.alt }));

  /* ---------- G2 加载页：跳动 LOGO + 中英文品牌 ---------- */
  const lp = await page.context().newPage();
  await lp.route('**/src/main.js', (r) => r.abort());
  await lp.setViewportSize({ width: 1200, height: 760 });
  await lp.goto(BASE + '/?fresh=1', { waitUntil: 'domcontentloaded' });
  await lp.waitForTimeout(450);
  const g2 = await lp.evaluate(() => {
    const img = document.querySelector('.glf-mark img');
    const mark = document.querySelector('.glf-mark');
    const cs = mark ? getComputedStyle(mark) : null;
    const r = mark ? mark.getBoundingClientRect() : null;
    return {
      boot: !!document.querySelector('#glf-boot'),
      imgOk: !!img && img.complete && img.naturalWidth > 0,
      imgData: !!img && /^data:image\/jpeg;base64,/.test(img.src),
      anim: cs ? cs.animationName : '',
      dur: cs ? cs.animationDuration : '',
      w: r ? Math.round(r.width) : 0,
      h: r ? Math.round(r.height) : 0,
      title: (document.querySelector('.glf-title') || {}).textContent || '',
      en: (document.querySelector('.glf-en') || {}).textContent || '',
      sub: (document.querySelector('.glf-sub') || {}).textContent || '',
      oldSvg: document.querySelectorAll('.glf-mark svg').length,
    };
  });
  await lp.close();
  ok('G2.1 加载页遮罩存在且改用 LOGO 图片（不再用旧 SVG）',
    !!(g2.boot && g2.imgOk && g2.imgData && g2.oldSvg === 0 && g2.w >= 77 && g2.w <= 80 && g2.h >= 77 && g2.h <= 80), JSON.stringify(g2));
  ok('G2.2 加载页图标有跳动动画（glf-bounce）',
    !!(g2.anim === 'glf-bounce' && /2\.2s/.test(g2.dur)), `${g2.anim} ${g2.dur}`);
  ok('G2.3 加载页品牌三行：柜立方 / CabiCube / 定制柜效果设计 · 离线工作台',
    !!(g2.title === '柜立方' && g2.en === 'CabiCube' && /定制柜效果设计/.test(g2.sub) && /离线工作台/.test(g2.sub)),
    JSON.stringify({ title: g2.title, en: g2.en, sub: g2.sub }));

  /* ---------- G3 方案包品牌 + LOGO ---------- */
  const g3 = await run(async () => {
    const { buildDesignerPackHTML } = await import('/src/core/designerPack.js');
    const out = await buildDesignerPackHTML(window.__design, { scale: 1 });
    return {
      ok: true,
      hasTitle: /<title>[^<]*柜立方[^<]*CabiCube[^<]*设计方案包/.test(out.html),
      hasH1: /<h1>柜立方[\s\S]{0,60}?CabiCube[\s\S]{0,60}?定制柜设计方案包<\/h1>/.test(out.html),
      hasLogo: out.html.includes('class="brandbar"') && /class="brandbar"[\s\S]{0,400}?<img src="data:image\/jpeg;base64,/.test(out.html),
      selfContained: !/src=["']https?:/.test(out.html) && !/href=["']https?:/.test(out.html),
      filename: out.filename,
    };
  });
  ok('G3.1 方案包标题与 h1 含「柜立方 CabiCube」',
    !!(g3.ok && g3.hasTitle && g3.hasH1), JSON.stringify({ t: g3.hasTitle, h: g3.hasH1 }));
  ok('G3.2 方案包页头内嵌 LOGO 且仍自包含（无外链）',
    !!(g3.ok && g3.hasLogo && g3.selfContained), JSON.stringify({ logo: g3.hasLogo, sc: g3.selfContained }));
  ok('G3.3 方案包文件名保持规范', !!(g3.ok && /^柜立方-设计方案包-\d{8}-\d{4}\.html$/.test(g3.filename)), g3.filename);

  /* ---------- G4 引导弹窗品牌 ---------- */
  await page.evaluate(() => { window.__design.guideVisible = true; });
  await page.waitForTimeout(500);
  const g4 = await run(() => {
    const t = document.querySelector('.guide-dlg .el-dialog__title');
    return { ok: true, title: t ? t.textContent.trim() : '' };
  });
  ok('G4.1 新手引导标题含「柜立方 CabiCube」',
    !!(g4.ok && g4.title.includes('柜立方') && g4.title.includes('CabiCube')), g4.title);
  await page.evaluate(() => { window.__design.guideVisible = false; });

  ok('G0.1 全程零 pageerror', errs.length === 0, errs.join(' | ').slice(0, 300));
  return log;
}
