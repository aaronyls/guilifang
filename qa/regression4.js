async page => {
  const log = [];
  const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);

  /* 自导航：串跑多个 run-code 时页面可能停在别的 URL（动态 import 会失败） */
  await page.setViewportSize({ width: 1500, height: 940 });
  await page.goto('http://127.0.0.1:5183/?fresh=1', { waitUntil: 'load' });

  /* v3.7：2D 立面视图已从界面移除（渲染器保留给导出/方案包）。
   * 本套件针对的是「立面视图的渲染与 DOM」，这里显式切到 elevation 模式。 */
  await page.evaluate(() => { const s = window.__design; s.viewMode = '2d'; s.setCanvasMode('elevation'); });
  await page.waitForTimeout(260);
  await page.waitForTimeout(500);
  await page.evaluate(() => window.__design.resetCanvas());
  await page.waitForTimeout(300);
  await page.evaluate(() => { window.__design.createCabinetFromPreset(0); });
  await page.waitForTimeout(500);

  /* ---------- 1. 板件模型：cabinet → Part[] ---------- */
  const base = await page.evaluate(async () => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    const m = await import('/src/core/parts.js');
    const c = await import('/src/core/cabinet.js');
    const body = c.bodyOf(cb);
    const parts = m.buildParts(cb);
    const pick = (r) => parts.find((x) => x.role === r);
    return {
      cbW: cb.w, cbH: cb.h, oh: body.oh, ow: body.ow,
      rows: parts.length,
      roles: [...new Set(parts.map((p) => p.role))],
      side: pick('sideL'), top: pick('top'), back: pick('back'), shelf: pick('shelf'),
    };
  });
  ok('板件模型生成侧板 / 顶板 / 背板', !!(base.side && base.top && base.back), `共 ${base.rows} 行 · ${base.roles.join(',')}`);
  ok('侧板高 = 柜身净高', base.side && base.side.L === Math.round(base.oh), `${base.side && base.side.L} vs ${Math.round(base.oh)}`);
  ok('顶板长 = 柜宽 − 2×板厚', base.top && base.top.L === base.cbW - 36, `${base.top && base.top.L} / 柜宽 ${base.cbW}`);
  ok('板深 = 柜深 − 背板厚', base.side && base.side.W === 591, `${base.side && base.side.W}`);
  ok('背板薄板单独成行（9mm）', base.back && base.back.T === 9, `${base.back && base.back.T}`);

  /* ---------- 2. 封边扣减 → 净锯尺寸（QuadFurn） ---------- */
  const bn = await page.evaluate(async () => {
    const cb = window.__design.wall.cabinets[0];
    const m = await import('/src/core/parts.js');
    const parts = m.buildParts(cb);
    const pick = (r) => parts.find((x) => x.role === r);
    const d = pick('door'), s = pick('sideL'), sh = pick('shelf');
    return {
      door: [d.L, d.W, d.netL, d.netW, d.qty, d.banded],
      side: [s.L, s.W, s.netL, s.netW, s.bandM, s.banded],
      shelf: sh ? [sh.L, sh.W, sh.netL, sh.netW] : null,
    };
  });
  ok('门板四边封边 → 净锯各减 2mm', bn.door[0] - bn.door[2] === 2 && bn.door[1] - bn.door[3] === 2, JSON.stringify(bn.door));
  ok('侧板仅前沿封边 → 长不变、宽减 1mm', bn.side[0] === bn.side[2] && bn.side[1] - bn.side[3] === 1, JSON.stringify(bn.side));
  ok('封边米数按边长累计', Math.abs(bn.side[4] - bn.side[0] / 1000) < 0.02, `${bn.side[4]} m`);

  /* ---------- 3. 汇总与报价 ---------- */
  const sum = await page.evaluate(() => window.__design.bom.summary);
  ok('BOM 汇总：板材张数/净面积有效', sum.sheets >= 1 && sum.area > 0, `${sum.sheets} 张 · ${sum.area} ㎡`);
  ok('报价 = 材料 × 综合系数', sum.cost.total === Math.round(sum.cost.material * sum.cost.factor),
    `材料 ${sum.cost.material} × ${sum.cost.factor} = ${sum.cost.total}`);
  ok('五金统计含铰链', sum.hardware.hinge > 0, JSON.stringify(sum.hardware));

  /* ---------- 4. 收口件建模 ---------- */
  await page.evaluate(() => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    s.extendTo(cb, 'top');
    s.setCabinetGap(cb, 'top', 120);
    s.setPartSpec(cb, 'topFill', 'board');
    s.setPartSpec(cb, 'kick', 60);
    s.setPartSpec(cb, 'fillL', 20);
    s.setPartSpec(cb, 'fillR', 15);
  });
  await page.waitForTimeout(500);
  const seal = await page.evaluate(async () => {
    const cb = window.__design.wall.cabinets[0];
    const m = await import('/src/core/parts.js');
    const parts = m.buildParts(cb);
    const pick = (r) => parts.find((x) => x.role === r);
    const t = pick('topFill'), k = pick('kick'), l = pick('fillL'), r = pick('fillR');
    return {
      cbW: cb.w, cbH: cb.h,
      top: t && [t.L, t.W], kick: k && [k.L, k.W], fl: l && [l.L, l.W], fr: r && [r.L, r.W],
      rows: parts.length,
    };
  });
  ok('顶封板：满柜宽 × 顶留空高', !!seal.top && seal.top[0] === seal.cbW && seal.top[1] === 120, JSON.stringify(seal.top));
  ok('踢脚板：内宽 × 底板离地高', !!seal.kick && seal.kick[1] === 100, JSON.stringify(seal.kick));
  ok('左侧收口板：柜高 × 20', !!seal.fl && seal.fl[0] === seal.cbH && seal.fl[1] === 20, JSON.stringify(seal.fl));
  ok('右侧收口板：柜高 × 15', !!seal.fr && seal.fr[0] === seal.cbH && seal.fr[1] === 15, JSON.stringify(seal.fr));

  /* ---------- 5. 2D 立面渲染收口件 ---------- */
  const svg = await page.evaluate(() => document.querySelector('.canvas-stage svg').outerHTML);
  ok('2D 显示「顶封板 120」', svg.includes('顶封板 120'));
  ok('2D 显示「踢脚板 100」', svg.includes('踢脚板 100'));
  const sealFills = (svg.match(/#d5dae2/g) || []).length;
  ok('2D 画出 4 处收口实板（顶封/踢脚/左右收口）', sealFills >= 4, `实板填充 ${sealFills} 处`);
  await page.screenshot({ path: 'qa/v13-reg-seal.png' });

  /* ---------- 6. 开料单弹窗 ---------- */
  await page.getByRole('button', { name: '开料单', exact: true }).click();
  await page.waitForTimeout(900);
  const rows = await page.locator('.el-table__body tr').count();
  ok('开料单弹窗打开且有明细', rows >= 10, `${rows} 行`);
  const sumTxt = await page.locator('.sum').innerText();
  ok('弹窗显示板件/板材/报价三档汇总', sumTxt.includes('预估报价') && sumTxt.includes('板材') && sumTxt.includes('封边'), sumTxt.replace(/\n/g, ' ').slice(0, 80));
  await page.screenshot({ path: 'qa/v13-reg-bom.png' });

  await page.getByText('板材与成本', { exact: true }).click();
  await page.waitForTimeout(600);
  const boardRows = await page.locator('.el-table__body tr').count();
  ok('「板材与成本」页签有分组行', boardRows >= 1, `${boardRows} 组`);
  await page.getByText('五金', { exact: true }).click();
  await page.waitForTimeout(600);
  const hwRows = await page.locator('.el-table__body tr').count();
  ok('「五金」页签有统计行', hwRows >= 1, `${hwRows} 行`);
  await page.screenshot({ path: 'qa/v13-reg-hw.png' });

  /* ---------- 7. 导出开料单 CSV ---------- */
  const files = [];
  page.on('download', async (d) => {
    files.push(d.suggestedFilename());
    try { await d.saveAs('./qa/dl/' + d.suggestedFilename()); } catch (e) { /* ignore */ }
  });
  await page.getByRole('button', { name: '导出 CSV' }).first().click();
  await page.waitForTimeout(1600);
  ok('导出开料单 CSV', files.some((f) => f.endsWith('.csv')), JSON.stringify(files));

  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);

  /* ---------- 8. 三视图含收口件 ---------- */
  const tv = await page.evaluate(async () => {
    const m = await import('/src/core/exporters.js');
    return m.buildThreeViewSVG(window.__design.wall, 0);
  });
  ok('三视图标注顶封板 / 踢脚板', tv.includes('顶封板 120') && tv.includes('踢脚板 100'));
  ok('三视图标出侧收口', tv.includes('左20') || tv.includes('左 20') || tv.includes('收口'));

  /* ---------- 9. 3D 同步 ---------- */
  await page.getByText('3D 效果', { exact: true }).click();
  await page.waitForTimeout(2400);
  const d3 = await page.evaluate(async () => {
    const m = await import('/src/core/sceneBridge.js');
    return m.getThreeApi().debug();
  });
  ok('3D 正常渲染且柜体数量正确', d3 && d3.cabs && d3.cabs.length === 1, JSON.stringify(d3 && d3.cabs));
  await page.screenshot({ path: 'qa/v13-reg-3d.png' });

  return JSON.stringify(log);
}
