async page => {
  const log = [];
  const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);

  await page.setViewportSize({ width: 1500, height: 940 });
  await page.waitForTimeout(600);
  await page.evaluate(() => window.__design.resetCanvas());
  await page.waitForTimeout(300);

  /* ================= 1. 横向层板线段（v1.5 修复回归） ================= */
  const seg = await page.evaluate(async () => {
    const s = window.__design;
    s.resetCanvas();
    s.createCabinetFromPreset(0);           // 衣柜：3 列 × 多行
    const cb = s.wall.cabinets[0];
    const m = await import('/src/core/cabinet.js');
    const g = m.cabinetDividerSegments(cb);
    return {
      h: g.h.map((x) => x.pos),
      v: g.v.map((x) => x.pos),
      oh: m.bodyOf(cb).oh,
    };
  });
  ok('横向层板线段不为空', seg.h.length > 0, `h=${JSON.stringify(seg.h)}`);
  ok('衣柜有 4 条横向层板线', seg.h.length === 4, `${seg.h.length} 条`);
  ok('竖向分格线正常（3 列 → 2 条）', seg.v.length === 2, `${seg.v.length} 条`);

  /* 层板线段必须落在柜身内（不能超过 oh） */
  ok('层板线位置都在柜身内', seg.h.every((p) => p > 0 && p < seg.oh), `oh=${seg.oh}`);

  /* ================= 2. 开料单层板数量随线段走 ================= */
  const parts1 = await page.evaluate(async () => {
    const pm = await import('/src/core/parts.js');
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    const ps = pm.buildParts(cb);
    return {
      shelf: ps.filter((p) => p.role === 'shelf').reduce((a, p) => a + p.qty, 0),
      rows: ps.length,
      pieces: pm.summarizeParts(ps).pieces,
    };
  });
  ok('开料单里有层板', parts1.shelf > 0, `${parts1.shelf} 块`);
  ok('衣柜层板 4 块', parts1.shelf === 4, `${parts1.shelf} 块`);

  /* ================= 3. 顶板工艺：侧盖顶 vs 顶盖侧 ================= */
  const topCmp = await page.evaluate(async () => {
    const pm = await import('/src/core/parts.js');
    const s = window.__design;
    s.resetCanvas();
    s.wall.cabinets = [{
      id: 'cb1', name: 'T', x: 100, y: 400, w: 1000, h: 2400, d: 600,
      specs: { thick: 18, back: '9mm 背板', inset: 20, depth: 600, bottom: 100, top: 0, plinthH: 100, plinthBack: 60, topStyle: 'side', bodyMat: 'cream', band: 1 },
      cells: [{ x: 0, y: 0, w: 1000, h: 2300, type: 'open', mat: 'cream', cid: 'c1' }],
    }];
    const cb = s.wall.cabinets[0];
    const read = () => {
      const ps = pm.buildParts(cb);
      const side = ps.find((p) => p.role === 'sideL');
      const top = ps.find((p) => p.role === 'top');
      return { sideL: side.L, topL: top.L, topBand: top.banding };
    };
    const side = read();
    cb.specs.topStyle = 'top';
    const over = read();
    return { side, over };
  });
  ok('侧盖顶：侧板 = 柜身净高', topCmp.side.sideL === 2300, `${topCmp.side.sideL}`);
  ok('侧盖顶：顶板 = 柜宽 − 2 板厚', topCmp.side.topL === 964, `${topCmp.side.topL}`);
  ok('侧盖顶：顶板两端不封边', topCmp.side.topBand.l1 === 0 && topCmp.side.topBand.l2 === 0);
  ok('顶盖侧：侧板少一个板厚', topCmp.over.sideL === 2282, `${topCmp.over.sideL}`);
  ok('顶盖侧：顶板通长', topCmp.over.topL === 1000, `${topCmp.over.topL}`);
  ok('顶盖侧：顶板两端封边', topCmp.over.topBand.l1 === 1 && topCmp.over.topBand.l2 === 1);

  /* ================= 4. 底部底座：脚线高度 / 后退 / 三件板 ================= */
  const base = await page.evaluate(async () => {
    const pm = await import('/src/core/parts.js');
    const cm = await import('/src/core/cabinet.js');
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    cb.specs.topStyle = 'side';
    /* 脚线高度受底板离地约束，先把离地抬到 200 再设 150 */
    s.setCabinetGap(cb, 'bottom', 200);
    cb.specs.plinthH = 150;
    cb.specs.plinthBack = 90;
    const ps = pm.buildParts(cb);
    const pick = (r) => ps.filter((p) => p.role === r);
    return {
      plinth: cm.plinthOf(cb),
      bottomSide: pick('bottomSide').map((p) => ({ L: p.L, W: p.W, qty: p.qty })),
      support: pick('support').map((p) => ({ L: p.L, W: p.W, qty: p.qty })),
      kick: pick('kick').map((p) => ({ L: p.L, W: p.W })),
    };
  });
  ok('plinthOf 识别到底座', base.plinth.hasPlinth === true, JSON.stringify(base.plinth));
  ok('脚线高度 = 150', base.plinth.plinthH === 150, `${base.plinth.plinthH}`);
  ok('脚线后退 = 90', base.plinth.plinthBack === 90, `${base.plinth.plinthBack}`);
  ok('底部侧板 ×2，高 = 底板离地', base.bottomSide.length === 1 && base.bottomSide[0].qty === 2 && base.bottomSide[0].L === 200,
    JSON.stringify(base.bottomSide));
  ok('踢脚板高 = 脚线高度', base.kick.length === 1 && base.kick[0].W === 150, JSON.stringify(base.kick));
  ok('踢脚板长度 = 柜宽 − 2 板厚', base.kick.length === 1 && base.kick[0].L === 964, JSON.stringify(base.kick));
  ok('支撑板深度已扣除后退量', base.support.length === 0 || base.support[0].W === 591 - 90,
    JSON.stringify(base.support));

  /* ================= 5. 纯悬空：脚线 0 时不生成底座件 ================= */
  const noBase = await page.evaluate(async () => {
    const pm = await import('/src/core/parts.js');
    const cm = await import('/src/core/cabinet.js');
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    cb.specs.plinthH = 0;
    const ps = pm.buildParts(cb);
    return {
      hasPlinth: cm.plinthOf(cb).hasPlinth,
      bottomSide: ps.filter((p) => p.role === 'bottomSide').length,
      kick: ps.filter((p) => p.role === 'kick').length,
    };
  });
  /* v1.9：脚线板高 0 只是「不装踢脚板」，柜身离地就必须有底座托住它，
   * 所以底部侧板仍在、踢脚板不再出料（老断言把两者绑在一起，是旧行为）。 */
  ok('脚线 0 → 无踢脚板', noBase.hasPlinth === false && noBase.kick === 0,
    `kick=${noBase.kick}`);
  ok('脚线 0 → 仍生成底部侧板（柜子要落地）', noBase.bottomSide === 1,
    `bottomSide=${noBase.bottomSide}`);

  /* ================= 6. 2D 立面：底座实板与标注 ================= */
  await page.evaluate(async () => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    cb.specs.plinthH = 150;
    cb.specs.plinthBack = 90;
    cb.specs.bottom = 200;
    cb.cells = [{ x: 0, y: 0, w: 1000, h: 2200, type: 'open', mat: 'cream', cid: 'c1' }];
    s.selection = { type: 'wall' };
  });
  await page.waitForTimeout(500);
  const svg2d = await page.evaluate(() => {
    const el = document.querySelector('.canvas-stage svg');
    return el ? el.outerHTML : '';
  });
  ok('2D 立面画出踢脚板并标注后退', svg2d.includes('踢脚板 150') && svg2d.includes('退 90'),
    svg2d.includes('踢脚板') ? '有踢脚板标注' : '缺标注');

  /* ================= 7. 三视图：脚线后退跟着标注 ================= */
  const tv = await page.evaluate(async () => {
    const m = await import('/src/core/exporters.js');
    const svg = m.buildThreeViewSVG(window.__design.wall, 0);
    return { plinth: svg.includes('踢脚板'), back: svg.includes('踢脚退 90') };
  });
  ok('三视图正视标注踢脚板', tv.plinth);
  ok('三视图侧视标注脚线后退', tv.back);

  /* ================= 8. 3D：层板与底座 mesh 数 ================= */
  await page.evaluate(() => window.__design.resetCanvas());
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const s = window.__design;
    s.createCabinetFromPreset(0);
    s.setSelection({ type: 'wall' });
  });
  await page.waitForTimeout(400);
  await page.getByText('3D 效果', { exact: true }).click();
  await page.waitForTimeout(2800);
  const d3n = await page.evaluate(() => {
    const d = window.__three.debug();
    return { children: d.children, shadowCaster: d.shadowCaster, cabs: d.cabs.length };
  });
  ok('3D 场景已构建柜体', d3n.cabs === 1, `cabs=${d3n.cabs}`);
  /* 衣柜 24 块板 + 门/抽面 + 把手 + 接触阴影，应显著多于旧版（旧版缺 4 块层板） */
  ok('3D 网格数包含层板与底座件', d3n.shadowCaster >= 30, `mesh=${d3n.shadowCaster}`);
  await page.screenshot({ path: 'qa/v15-reg-3d.png' });

  /* ================= 9. 属性面板控件存在并能改 ================= */
  await page.getByText('2D 立面', { exact: true }).click();
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    const s = window.__design;
    s.setSelection({ type: 'cabinet', id: s.wall.cabinets[0].id });
  });
  await page.waitForTimeout(500);
  /* v1.8：柜体属性分 Tab，顶封/脚线都在「收口」页 */
  await page.locator('.ptab', { hasText: '收口' }).click();
  await page.waitForTimeout(350);
  const panel = await page.evaluate(() => {
    const t = document.querySelector('.right') ? document.querySelector('.right').innerText : '';
    return { topStyle: t.includes('顶板工艺'), plinthH: t.includes('脚线板高'), back: t.includes('脚线后退'), base: t.includes('底座') };
  });
  ok('属性面板有「顶板工艺」', panel.topStyle);
  ok('属性面板有「脚线高度 / 脚线后退」', panel.plinthH && panel.back);
  ok('属性面板显示底座摘要', panel.base);

  /* 点「顶盖侧」按钮，柜体 specs 应跟着变 */
  await page.evaluate(() => {
    const btns = [...document.querySelectorAll('.right .el-radio-button__inner')];
    const b = btns.find((x) => x.textContent.trim() === '顶盖侧');
    if (b) b.click();
  });
  await page.waitForTimeout(400);
  const changed = await page.evaluate(() => window.__design.wall.cabinets[0].specs.topStyle);
  ok('点「顶盖侧」写入 specs.topStyle', changed === 'top', `topStyle=${changed}`);

  /* ================= 10. 生成柜体弹窗带工艺参数 ================= */
  const gen = await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas();
    s.wall.blocks.push({ id: 'b1', name: '块', x: 200, y: 400, w: 900, h: 2200, d: 600 });
    s.genTargetId = 'b1';
    return s.genTargetId;
  });
  await page.waitForTimeout(600);
  const modalTxt = await page.evaluate(() => {
    const d = document.querySelector('.el-dialog');
    return d ? d.innerText : '';
  });
  /* v1.9：结构工艺并入收口分组（顶板工艺紧挨顶封板高），不再单独一段 */
  ok('生成弹窗有顶板工艺与脚线', modalTxt.includes('顶板工艺') && modalTxt.includes('脚线后退'));
  ok('生成弹窗有层板默认类型', modalTxt.includes('层板默认'), gen);
  await page.screenshot({ path: 'qa/v15-reg-gen.png' });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  /* ================= 11. 留空变化时脚线高度自动收敛 ================= */
  const clamp = await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas();
    s.createCabinetFromPreset(0);
    const cb = s.wall.cabinets[0];
    cb.specs.plinthH = 100;
    s.setCabinetGap(cb, 'bottom', 40);
    return { bottom: cb.specs.bottom, plinthH: cb.specs.plinthH };
  });
  ok('底板离地调小后脚线高度跟着收敛', clamp.plinthH <= clamp.bottom, JSON.stringify(clamp));

  return JSON.stringify(log);
}
