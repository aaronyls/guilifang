async page => {
  const log = [];
  const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);

  await page.setViewportSize({ width: 1500, height: 940 });
  await page.waitForTimeout(600);
  await page.evaluate(() => window.__design.resetCanvas());
  await page.waitForTimeout(300);

  /* ================= 1. 输入框四则运算（DimInput） ================= */
  await page.evaluate(() => {
    const s = window.__design;
    s.selection = { type: 'wall' };
    s.wall.w = 4200;
  });
  await page.waitForTimeout(400);
  const dimInputs = page.locator('.right .dim input');
  const dimCount = await dimInputs.count();
  ok('属性面板使用 DimInput', dimCount >= 2, `${dimCount} 个`);
  await dimInputs.first().fill('3215-900*2');
  await dimInputs.first().press('Enter');
  await page.waitForTimeout(400);
  const wallW = await page.evaluate(() => window.__design.wall.w);
  ok('输入 3215-900*2 得到 1415', wallW === 1415, `w=${wallW}`);
  await page.evaluate(() => { window.__design.wall.w = 4200; });
  await page.waitForTimeout(300);

  /* ================= 2. 层板 / 活动层板分离 ================= */
  const shelf = await page.evaluate(async () => {
    const pm = await import('/src/core/parts.js');
    const cm = await import('/src/core/cabinet.js');
    const s = window.__design;
    s.resetCanvas();
    s.createCabinetFromPreset(0);
    const cb = s.wall.cabinets[0];
    const seg = cm.cabinetDividerSegments(cb);
    const before = pm.buildParts(cb).filter((p) => p.role === 'shelf');
    const hwBefore = pm.cabinetHardware(cb);
    s.setShelfType(cb, seg.h[0].pos, 'fixed');
    const after = pm.buildParts(cb).filter((p) => p.role === 'shelf');
    const hwAfter = pm.cabinetHardware(cb);
    return {
      pos: seg.h[0].pos,
      defType: cm.shelfTypeOf(cb, seg.h[1].pos),
      labelsBefore: [...new Set(before.map((p) => p.label))],
      labelsAfter: [...new Set(after.map((p) => p.label))],
      adjAfter: after.filter((p) => p.shelfType !== 'fixed').reduce((a, p) => a + p.qty, 0),
      fixAfter: after.filter((p) => p.shelfType === 'fixed').reduce((a, p) => a + p.qty, 0),
      note: (after.find((p) => p.shelfType === 'fixed') || {}).note || '',
      adjNote: (after.find((p) => p.shelfType !== 'fixed') || {}).note || '',
      pinBefore: hwBefore.pin,
      pinAfter: hwAfter.pin,
      summary: pm.summarizeParts(after),
    };
  });
  ok('默认层板类型是活动层板', shelf.defType === 'adjustable', shelf.defType);
  ok('4 块层板默认都算活动层板', shelf.labelsBefore.join() === '活动层板', shelf.labelsBefore.join());
  ok('指定一块为固定后：3 活动 / 1 固定', shelf.adjAfter === 3 && shelf.fixAfter === 1,
    `adj=${shelf.adjAfter} fix=${shelf.fixAfter}`);
  ok('开料单标签区分为固定/活动', shelf.labelsAfter.includes('固定层板') && shelf.labelsAfter.includes('活动层板'),
    shelf.labelsAfter.join());
  ok('活动层板备注含 32mm 排钻', shelf.adjNote.includes('32mm'), shelf.adjNote);
  ok('固定层板备注说明不打排钻', shelf.note.includes('不打排钻'), shelf.note);
  ok('层板销随活动层板减少（16 → 12）', shelf.pinBefore === 16 && shelf.pinAfter === 12,
    `${shelf.pinBefore} → ${shelf.pinAfter}`);
  ok('汇总里区分活动/固定层板', shelf.summary.shelves.adjustable === 3 && shelf.summary.shelves.fixed === 1,
    JSON.stringify(shelf.summary.shelves));

  /* 2D 立面：活动层板虚线、固定层板实线 */
  const lineStyle = await page.evaluate(async () => {
    const s = window.__design;
    s.selection = { type: 'wall' };
    await new Promise((r) => setTimeout(r, 450));
    const svg = document.querySelector('.canvas-stage svg');
    const html = svg ? svg.outerHTML : '';
    /* 固定层板：无 dasharray 的层板线；活动层板：5 3 */
    return {
      dashed: (html.match(/stroke-dasharray="5 3"/g) || []).length,
      hasRailPattern: html.includes('p-rail'),
    };
  });
  ok('2D 立面里活动层板仍是虚线', lineStyle.dashed > 0, `${lineStyle.dashed} 条虚线`);

  /* ================= 3. 横/竖拉条 ================= */
  const rail = await page.evaluate(async () => {
    const pm = await import('/src/core/parts.js');
    const cm = await import('/src/core/cabinet.js');
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    s.setAllShelfType(cb, 'adjustable');
    const info = cm.bodyOf(cb);
    const h = s.addRail(cb, 'h');
    const v = s.addRail(cb, 'v');
    const list = cm.railsOf(cb);
    const ps = pm.buildParts(cb);
    const railH = ps.find((p) => p.role === 'railH');
    const railV = ps.find((p) => p.role === 'railV');
    s.setRail(cb, h.id, 'pos', 400);
    const moved = cm.railsOf(cb).find((r) => r.id === h.id);
    return {
      n: list.length,
      oh: Math.round(info.oh),
      ow: Math.round(info.ow),
      hSpan: railH && railH.L,
      hWidth: railH && railH.W,
      vSpan: railV && railV.L,
      vWidth: railV && railV.W,
      hNote: railH && railH.note,
      movedPos: moved && moved.pos,
      groups: Object.keys(pm.PART_GROUPS),
    };
  });
  ok('新增 2 根拉条', rail.n === 2, `${rail.n} 根`);
  ok('横拉条长度 = 柜身宽 − 2 板厚', rail.hSpan === rail.ow - 36, `L=${rail.hSpan} ow=${rail.ow}`);
  ok('横拉条宽 60mm', rail.hWidth === 60, `${rail.hWidth}`);
  ok('竖拉条长度 = 柜身高 − 2 板厚', rail.vSpan === rail.oh - 36, `L=${rail.vSpan} oh=${rail.oh}`);
  ok('竖拉条宽 60mm', rail.vWidth === 60, `${rail.vWidth}`);
  ok('拉条备注带位置与断面', /横拉条 60×18/.test(rail.hNote || ''), rail.hNote);
  ok('拉条位置可改并落到取值', rail.movedPos === 400, `${rail.movedPos}`);
  ok('开料单单独成「结构加强」分组', rail.groups.includes('结构加强'), rail.groups.join());

  /* ================= 4. 背板进槽 / 外盖 ================= */
  const back = await page.evaluate(async () => {
    const pm = await import('/src/core/parts.js');
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    s.resetCanvas();
    s.wall.cabinets = [{
      id: 'cb1', name: 'B', x: 100, y: 300, w: 1000, h: 2400, d: 600,
      specs: {
        thick: 18, back: '9mm 背板', inset: 20, depth: 600, bottom: 100, top: 0,
        plinthH: 100, plinthBack: 60, topStyle: 'side', bodyMat: 'cream', band: 1,
        backMode: 'overlay', shelfType: 'adjustable', shelfTypes: {}, rails: [],
      },
      cells: [
        { x: 0, y: 0, w: 1000, h: 1150, type: 'open', mat: 'cream', cid: 'c1' },
        { x: 0, y: 1150, w: 1000, h: 1150, type: 'open', mat: 'cream', cid: 'c2' },
      ],
    }];
    const c = s.wall.cabinets[0];
    const read = () => {
      const ps = pm.buildParts(c);
      const backP = ps.find((p) => p.role === 'back');
      const side = ps.find((p) => p.role === 'sideL');
      const shelf = ps.find((p) => p.role === 'shelf') || {};
      return {
        backL: backP.L, backW: backP.W, backNote: backP.note,
        sideDepth: side.W, shelfDepth: shelf.W,
      };
    };
    const over = read();
    c.specs.backMode = 'groove';
    const groove = read();
    return { over, groove };
  });
  ok('外盖：背板 = 内空 964 × 2264', back.over.backL === 964 && back.over.backW === 2264,
    `${back.over.backL}×${back.over.backW}`);
  ok('外盖：侧板深 = 柜深 − 背板厚 591', back.over.sideDepth === 591, `${back.over.sideDepth}`);
  ok('进槽：背板四边各 +6（976 × 2276）', back.groove.backL === 976 && back.groove.backW === 2276,
    `${back.groove.backL}×${back.groove.backW}`);
  ok('进槽：侧板通深 600', back.groove.sideDepth === 600, `${back.groove.sideDepth}`);
  ok('外盖：层板深度 = 柜深 − 背板 − 前缩（571）', back.over.shelfDepth === 571, `${back.over.shelfDepth}`);
  ok('进槽：层板深度再扣槽深（563）', back.groove.shelfDepth === 600 - 8 - 9 - 20, `${back.groove.shelfDepth}`);
  ok('进槽备注写清槽深与入槽量', back.groove.backNote.includes('进槽') && back.groove.backNote.includes('6'),
    back.groove.backNote);

  /* ================= 5. 三视图：层板线型 / 拉条 / 背板 ================= */
  const tv = await page.evaluate(async () => {
    const m = await import('/src/core/exporters.js');
    const s = window.__design;
    const svg = m.buildThreeViewSVG(s.wall, 0);
    return {
      svg,
      groove: svg.includes('背板进槽'),
      dashedShelf: /stroke-width="0.7" stroke-dasharray="4 2"/.test(svg),
    };
  });
  ok('三视图侧视标注背板进槽', tv.groove);
  ok('三视图活动层板画虚线', tv.dashedShelf);

  /* ================= 6. 3D：拉条建模 + 门板开合动画 ================= */
  await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas();
    s.createCabinetFromPreset(0);
    const cb = s.wall.cabinets[0];
    cb.specs.backMode = 'groove';
    s.addRail(cb, 'h');
    s.addRail(cb, 'v');
    s.setDoorOpen(0);
    s.setSelection({ type: 'wall' });
  });
  await page.waitForTimeout(500);
  await page.getByText('3D 效果', { exact: true }).click();
  await page.waitForTimeout(2800);
  const d3a = await page.evaluate(() => window.__three.debug());
  ok('3D 已构建柜体', d3a.cabs.length === 1, `cabs=${JSON.stringify(d3a.cabs)}`);
  ok('3D 有拉条与底座，网格数充足', d3a.shadowCaster >= 32, `mesh=${d3a.shadowCaster}`);
  ok('3D 门扇按 pivot 拆分（衣柜 4 扇门）', d3a.doors === 4, `doors=${d3a.doors}`);
  ok('门板初始关闭', d3a.doorAngle < 0.05, `angle=${d3a.doorAngle}`);

  await page.evaluate(() => window.__design.setDoorOpen(1));
  await page.waitForTimeout(1400);
  const d3b = await page.evaluate(() => window.__three.debug());
  ok('一键开门后门扇转到接近 100°', d3b.doorAngle > 1.5, `angle=${d3b.doorAngle}`);
  await page.screenshot({ path: 'qa/v16-doors-open.png' });

  await page.evaluate(() => window.__design.toggleDoors());
  await page.waitForTimeout(1400);
  const d3c = await page.evaluate(() => window.__three.debug());
  ok('再点一次关门回到 0°', d3c.doorAngle < 0.05, `angle=${d3c.doorAngle}`);

  /* ================= 7. 属性面板控件 ================= */
  await page.getByText('2D 立面', { exact: true }).click();
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    const s = window.__design;
    s.setSelection({ type: 'cabinet', id: s.wall.cabinets[0].id });
  });
  await page.waitForTimeout(500);
  /* v1.8：属性分 Tab —— 基础页有背板安装，其他页有拉条与层板统计 */
  const basicTxt = await page.evaluate(() => (document.querySelector('.right') || {}).innerText || '');
  await page.locator('.ptab', { hasText: '其他' }).click();
  await page.waitForTimeout(350);
  const moreTxt = await page.evaluate(() => (document.querySelector('.right') || {}).innerText || '');
  const panelTxt = basicTxt + '\n' + moreTxt;
  ok('面板有「结构加强 · 拉条」', moreTxt.includes('结构加强'));
  ok('面板有「背板安装」与进槽选项', basicTxt.includes('背板安装') && basicTxt.includes('四边进槽'));
  ok('面板显示层板活动/固定统计', moreTxt.includes('层板 活动'));

  /* 选中一条层板 → 层板类型单选出现 */
  const divPanel = await page.evaluate(async () => {
    const s = window.__design;
    const cm = await import('/src/core/cabinet.js');
    const cb = s.wall.cabinets[0];
    const seg = cm.cabinetDividerSegments(cb);
    s.setSelection({ type: 'divider', id: cb.id, dir: 'h', pos: seg.h[0].pos });
    await new Promise((r) => setTimeout(r, 350));
    const t = document.querySelector('.right') ? document.querySelector('.right').innerText : '';
    return { t, pos: seg.h[0].pos };
  });
  ok('选中层板后出现「层板类型」', divPanel.t.includes('层板类型'), `pos=${divPanel.pos}`);
  /* 点「固定层板」写入 specs */
  await page.evaluate(() => {
    const btns = [...document.querySelectorAll('.right .el-radio-button__inner')];
    const b = btns.find((x) => x.textContent.trim() === '固定层板');
    if (b) b.click();
  });
  await page.waitForTimeout(400);
  const savedFixed = await page.evaluate(async () => {
    const cm = await import('/src/core/cabinet.js');
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    return cm.shelfTypeOf(cb, s.selection.pos);
  });
  ok('点「固定层板」写入层板类型', savedFixed === 'fixed', savedFixed);

  /* ================= 8. 报价弹窗 ================= */
  await page.evaluate(() => window.__design.setSelection({ type: 'wall' }));
  await page.waitForTimeout(300);
  await page.getByText('报价', { exact: true }).click();
  await page.waitForTimeout(700);
  const quote = await page.evaluate(() => {
    const dlg = document.querySelector('.quote-dlg') || document.querySelector('.el-dialog');
    const t = dlg ? dlg.innerText : '';
    return {
      open: !!dlg,
      t,
      hero: !!document.querySelector('.q-hero'),
      bar: !!document.querySelector('.q-bar'),
      segs: document.querySelectorAll('.q-seg').length,
      rows: document.querySelectorAll('.q-table .el-table__row').length,
      total: document.querySelector('.q-total') ? document.querySelector('.q-total').innerText : '',
      hasLine: t.includes('预估报价') && t.includes('材料成本构成') && t.includes('分项明细'),
    };
  });
  ok('报价弹窗已打开', quote.open);
  ok('报价弹窗有总价 hero 区', quote.hero && /¥/.test(quote.total), quote.total);
  ok('成本构成堆叠条三段', quote.bar && quote.segs === 3, `segs=${quote.segs}`);
  ok('分项明细有数据行', quote.rows >= 4, `${quote.rows} 行`);
  ok('弹窗内容结构完整', quote.hasLine);
  /* 总价与 store 一致 */
  const quoteMatch = await page.evaluate(() => {
    const s = window.__design;
    const el = document.querySelector('.q-total');
    const txt = el ? el.innerText.replace(/[^\d]/g, '') : '';
    return { shown: Number(txt), real: s.bom.summary.cost.total };
  });
  ok('弹窗总价与开料单一致', quoteMatch.shown === quoteMatch.real,
    `${quoteMatch.shown} vs ${quoteMatch.real}`);
  await page.screenshot({ path: 'qa/v16-quote.png' });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  return JSON.stringify(log);
}
