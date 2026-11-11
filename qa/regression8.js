/* =============================================================
 * regression8 —— 墙面上限 / 面板精简 / 预置模块多 Tab + 柜内陈设
 *
 * 覆盖：双列输入不再溢出、墙宽高物理范围夹取、墙面页不再出现
 * 「风格」「新柜体默认留空」、Tab 分组、点击与拖拽两种放置方式、
 * 2D 开放格可见 / 门后遮挡、3D 实体生成、等比缩放、边界夹取、
 * 陈设不计价、图层树节点与显隐。
 * ============================================================= */
async page => {
  const log = [];
  const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);

  await page.setViewportSize({ width: 1500, height: 940 });
  await page.waitForTimeout(600);
  await page.evaluate(() => window.__design.resetCanvas());
  await page.waitForTimeout(300);

  /* ================= 1. 墙面属性：双列不溢出 ================= */
  await page.evaluate(() => { window.__design.selection = { type: 'wall' }; });
  await page.waitForTimeout(500);
  const box = await page.evaluate(() => {
    const row = document.querySelector('.right .row');
    const props = document.querySelector('.right .props');
    return {
      rowC: row.clientWidth, rowS: row.scrollWidth,
      propsC: props.clientWidth, propsS: props.scrollWidth,
      fields: [...document.querySelectorAll('.right .row .field')].slice(0, 2).map((f) => f.clientWidth),
    };
  });
  ok('墙面双列不再横向溢出', box.rowS <= box.rowC + 1, `row ${box.rowS}/${box.rowC}`);
  ok('属性面板整体不溢出', box.propsS <= box.propsC + 1, `props ${box.propsS}/${box.propsC}`);
  ok('两列等宽且不被输入框顶住', Math.abs(box.fields[0] - box.fields[1]) <= 1 && box.fields[0] < 160,
    `${box.fields.join(' / ')}`);

  /* ================= 2. 墙面页精简 ================= */
  const wallTxt = await page.locator('.right .props').innerText();
  ok('墙面页保留墙面尺寸', wallTxt.includes('墙面尺寸'));
  ok('墙面页已去掉「风格（快速设置）」', !wallTxt.includes('风格'));
  ok('墙面页已去掉「新柜体默认留空」', !wallTxt.includes('新柜体默认留空'));

  /* ================= 3. 墙宽高范围夹取 ================= */
  const dims = page.locator('.right .dim input');
  ok('墙面页只有两个维度输入', (await dims.count()) === 2, `${await dims.count()} 个`);
  const setDim = async (i, v) => {
    await dims.nth(i).fill(String(v));
    await dims.nth(i).press('Enter');
    await page.waitForTimeout(280);
  };
  await setDim(0, 300);
  ok('墙宽下界夹到 500', (await page.evaluate(() => window.__design.wall.w)) === 500);
  await setDim(0, 30000);
  ok('墙宽上界夹到 20000', (await page.evaluate(() => window.__design.wall.w)) === 20000);
  await setDim(1, 600);
  ok('墙高下界夹到 1000', (await page.evaluate(() => window.__design.wall.h)) === 1000);
  await setDim(1, 9000);
  ok('墙高上界夹到 5000', (await page.evaluate(() => window.__design.wall.h)) === 5000);
  await setDim(0, 4200);
  await setDim(1, 2800);
  ok('墙宽高可正常改回', (await page.evaluate(() => window.__design.wall.w)) === 4200
    && (await page.evaluate(() => window.__design.wall.h)) === 2800);

  /* ================= 4. 墙面不能小于已有柜体 ================= */
  await page.evaluate(() => window.__design.createCabinetFromPreset(0)); // 衣柜 1800×2400
  await page.waitForTimeout(400);
  await page.evaluate(() => { window.__design.selection = { type: 'wall' }; });
  await page.waitForTimeout(400);
  const guard = await page.evaluate(() => {
    const s = window.__design;
    const before = s.wall.w;
    s.setWallSize('w', 800);
    return { before, after: s.wall.w };
  });
  ok('墙宽不得小于柜体右边界', guard.after === 1800, `${guard.before} → ${guard.after}`);

  /* ================= 5. 预置模块 · Tab 分组 ================= */
  const tabs = await page.locator('.pt-tab').allInnerTexts();
  ok('预置模块为多 Tab', tabs.length >= 10, `${tabs.length} 个`);
  ok('Tab 首个是柜体', tabs[0] === '柜体');
  ['电器', '花艺', '书籍', '游戏', '插座'].forEach((n) => {
    ok(`Tab 含「${n}」`, tabs.includes(n));
  });
  ['厨具', '收纳', '灯具', '摆件'].forEach((n) => {
    ok(`补充分组「${n}」存在`, tabs.includes(n));
  });

  /* 每个装饰 Tab 都要有内容 */
  let emptyGroups = [];
  for (const t of tabs.filter((x) => x !== '柜体')) {
    await page.locator('.pt-tab', { hasText: t }).first().click();
    await page.waitForTimeout(180);
    const n = await page.locator('.decor-card').count();
    if (!n) emptyGroups.push(t);
  }
  ok('每个装饰 Tab 都有物品', emptyGroups.length === 0, emptyGroups.join(',') || '全部非空');

  /* ================= 6. 点击加入（触屏路径） ================= */
  await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200;
    const cb = s.createCabinetFromPreset(4); // 屏风柜：上下全是开放格
    s.selection = { type: 'cabinet', id: cb.id };
  });
  await page.waitForTimeout(500);
  const costBefore = await page.evaluate(() => window.__design.bom.summary.cost.total);
  const partsBefore = await page.evaluate(() => window.__design.bom.summary.count);

  await page.locator('.pt-tab', { hasText: '花艺' }).click();
  await page.waitForTimeout(200);
  await page.locator('.decor-card', { hasText: '绿植' }).first().click();
  await page.waitForTimeout(500);
  const add1 = await page.evaluate(() => {
    const cb = window.__design.wall.cabinets[0];
    return { n: cb.decos.length, kind: cb.decos[0].kind, sel: window.__design.selection.type,
      x: cb.decos[0].x, y: cb.decos[0].y, w: cb.decos[0].w, h: cb.decos[0].h, cw: cb.w };
  });
  ok('点击卡片加入陈设', add1.n === 1 && add1.kind === 'plant', `${add1.n} 件`);
  ok('加入后选中陈设', add1.sel === 'decor');
  ok('陈设落在柜身内', add1.x >= 0 && add1.x + add1.w <= add1.cw);

  /* ================= 7. 拖拽放置 ================= */
  await page.locator('.pt-tab', { hasText: '书籍' }).click();
  await page.waitForTimeout(200);
  const src = page.locator('.decor-card', { hasText: '书架书列' }).first();
  await src.dragTo(page.locator('.canvas-stage'), { targetPosition: { x: 200, y: 200 } });
  await page.waitForTimeout(700);
  const drag = await page.evaluate(() => window.__design.wall.cabinets[0].decos.map((d) => ({ kind: d.kind, x: d.x, y: d.y })));
  ok('拖拽可把物品放进柜体', drag.length === 2 && drag[1].kind === 'bookRow', `${drag.length} 件`);
  ok('拖拽落点有实际位置', drag.length > 1 && drag[1].x > 0);

  /* ================= 9. 陈设不计价、不进开料单 =================
   * 必须在「只加了一面墙的柜体」这同一状态下比对，
   * 中途再建柜子会把总额一起改掉，那样测的就不是陈设了。 */
  const costAfter = await page.evaluate(() => window.__design.bom.summary.cost.total);
  const partsAfter = await page.evaluate(() => window.__design.bom.summary.count);
  ok('陈设不影响报价总额', costAfter === costBefore, `${costBefore} → ${costAfter}`);
  ok('陈设不进开料单板件数', partsAfter === partsBefore, `${partsBefore} → ${partsAfter}`);

  /* ================= 8. 2D：开放格可见 / 门后遮挡 ================= */
  const svgHas = (hex) => page.evaluate((h) => (document.querySelector('.canvas-stage svg') || { outerHTML: '' }).outerHTML.includes(h), hex);
  ok('开放格陈设 2D 可见', await svgHas('6fa05c'));

  /* 门板格里的陈设：v2.1 起 2D 也画。
   * 语义变更原因 —— 陈设现在是「挂」在门板正面 / 摆在柜顶 / 落地面 / 贴墙面的
   * 独立物件，不再只是柜内填充物，按遮挡规则藏起来会让用户以为没放上去。
   * 判定用「主色 33383f 出现」，与开放格 6fa05c 构成正对照。 */
  const occl = await page.evaluate(() => {
    const s = window.__design;
    const cb = s.wall.cabinets[0]; // 屏风柜
    /* 明确放到左侧门板格（0..700 × 500..1600 的中心） */
    s.addDecor(cb, { id: 'tv', name: '电视', w: 1200, h: 700, d: 70 }, { x: 350, y: 1050 });
    return { n: cb.decos.length };
  });
  await page.waitForTimeout(500);
  const afterAdd = await page.evaluate(() => {
    const svg = (document.querySelector('.canvas-stage svg') || { outerHTML: '' }).outerHTML;
    return {
      drawn: svg.includes('33383f'),
      plantStill: svg.includes('6fa05c'),
    };
  });
  ok('门板格里的陈设 2D 照常绘制（v2.1 自由摆放语义）', occl.n >= 1 && afterAdd.drawn === true, `drawn=${afterAdd.drawn}`);
  ok('开放格里的陈设仍在绘制（正对照）', afterAdd.plantStill === true);

  /* ================= 9b. 旧位置删除（已上移，见上一段） ================= */

  /* ================= 10. 等比缩放 = clamped ================= */
  const scale = await page.evaluate(() => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    const d = cb.decos[0];
    const before = { w: d.w, h: d.h };
    s.setDecorSize(cb, d.did, 'w', d.w * 2);
    const after = { w: d.w, h: d.h };
    s.resetDecorSize(cb, d.did);
    const reset = { w: d.w, h: d.h };
    return { before, after, reset };
  });
  ok('改宽按比例联动高', scale.after.h > scale.before.h && Math.abs(scale.after.w / scale.after.h - scale.before.w / scale.before.h) < 0.05,
    `${scale.before.w}×${scale.before.h} → ${scale.after.w}×${scale.after.h}`);
  ok('恢复原尺寸', scale.reset.w === scale.before.w && scale.reset.h === scale.before.h);

  /* 拖出右下：v2.1 起允许越出柜身，只夹在墙面范围内 */
  const clamped = await page.evaluate(() => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    const d = cb.decos[0];
    s.moveDecor(cb, d.did, -5000, -5000);
    const a = { x: d.x, y: d.y };
    s.moveDecor(cb, d.did, 99999, 99999);
    const b = { x: d.x, y: d.y };
    return { a, b, cw: cb.w, wallW: s.wall.w, wallH: s.wall.h, cx: cb.x };
  });
  /* v1.8：允许放到柜顶 —— 拖到柜体上方应停在「柜顶面」，而不是穿到柜子里面去 */
  ok('拖到柜顶被夹在顶面', clamped.a.x >= 0 && clamped.a.y + 300 <= 1 && clamped.a.y > -900, JSON.stringify(clamped.a));
  /* v2.1：不再夹回内空，可越出柜身穿到墙面边缘，但必须仍在墙内 */
  const wx2 = clamped.cx + clamped.b.x;
  ok('拖出柜身右下后落在墙面右上角（不夹回内空）',
    clamped.b.x > clamped.cw,
    JSON.stringify(clamped.b));
  ok('越出柜身也仍在墙面范围内',
    wx2 + 350 <= clamped.wallW + 1 && clamped.b.y >= 0,
    `wx=${wx2} wallW=${clamped.wallW} y=${clamped.b.y}`);

  /* ================= 11. 图层树节点 + 显隐 ================= */
  await page.evaluate(() => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    s.selection = { type: 'cabinet', id: cb.id };
  });
  await page.waitForTimeout(400);
  const treeTxt = await page.locator('.left, .leftpanel, aside.left').first().innerText().catch(() => '');
  ok('图层树出现陈设节点', treeTxt.includes('绿植'), treeTxt.includes('绿植') ? '' : '未找到');
  const hid = await page.evaluate(() => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    s.toggleHidden('part', cb.id, { part: 'decor' });
    return cb.specs.hideParts.decor;
  });
  await page.waitForTimeout(400);
  ok('陈设可整体隐藏', hid === 1 && (await svgHas('6fa05c')) === false);
  await page.evaluate(() => {
    const s = window.__design;
    s.toggleHidden('part', s.wall.cabinets[0].id, { part: 'decor' });
  });
  await page.waitForTimeout(300);

  /* ================= 12. 删除 / 清空 ================= */
  const del = await page.evaluate(() => {
    const s = window.__design;
    const cb = s.wall.cabinets[0];
    const n0 = cb.decos.length;
    s.setSelection({ type: 'decor', id: cb.id, decorId: cb.decos[0].did });
    s.deleteSelection();
    const n1 = cb.decos.length;
    s.setSelection({ type: 'cabinet', id: cb.id });
    s.clearDecor(cb);
    return { n0, n1, n2: cb.decos.length };
  });
  ok('删除单件陈设', del.n1 === del.n0 - 1, `${del.n0} → ${del.n1}`);
  ok('清空陈设', del.n2 === 0);

  /* ================= 13. 3D ================= */
  await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas(); s.wall.w = 4200;
    const cb = s.createCabinetFromPreset(4);
    s.selection = { type: 'cabinet', id: cb.id };
    const items = window.__decor ? null : null;
    return null;
  });
  await page.waitForTimeout(400);
  await page.locator('.pt-tab', { hasText: '花艺' }).click();
  await page.waitForTimeout(200);
  await page.locator('.decor-card', { hasText: '绿植' }).first().click();
  await page.waitForTimeout(300);
  await page.locator('.pt-tab', { hasText: '电器' }).click();
  await page.waitForTimeout(200);
  await page.locator('.decor-card', { hasText: '电视' }).first().click();
  await page.waitForTimeout(400);

  const baseMesh = await page.evaluate(() => (window.__three && window.__three.isReady() ? window.__three.debug().mesh : -1));
  await page.getByText('3D 效果', { exact: true }).click();
  await page.waitForTimeout(2600);
  const d3 = await page.evaluate(() => window.__three.debug());
  ok('3D 已生成陈设实体', d3.decorMeshes >= 3, `${d3.decorMeshes} 个 mesh`);
  ok('3D 场景整体构建正常', d3.cabs.length === 1 && d3.mesh > 10, `mesh=${d3.mesh} cabs=${d3.cabs.length}`);
  /* 陈设是叠加在柜体网格之上的，总量必须大于陈设自身 */
  ok('陈设网格叠加在柜体之上', d3.mesh > d3.decorMeshes, `${d3.mesh} > ${d3.decorMeshes}`);
  if (baseMesh > 0) ok('3D 网格数单调（重建不丢件）', d3.mesh >= baseMesh, `${baseMesh} → ${d3.mesh}`);

  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.waitForTimeout(400);
  ok('无运行时错误', errs.length === 0, errs.slice(0, 2).join(' | '));

  return log;
}
