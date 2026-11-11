async page => {
  const log = [];
  const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);

  await page.waitForTimeout(500);
  await page.evaluate(() => window.__design.resetCanvas());
  await page.waitForTimeout(300);

  /* ================= 1. 持久化：写入 / 读回 / 恢复 ================= */
  await page.evaluate(() => { window.__design.createCabinetFromPreset(0); });
  await page.waitForTimeout(400);
  const saved = await page.evaluate(async () => {
    const m = await import('/src/core/persist.js');
    const s = window.__design;
    /* fresh 模式下需要 force 才写盘，避免污染真实数据 */
    const okWrite = m.saveLocal({
      theme: s.theme, styleIdx: s.styleIdx, currentCanvas: s.currentCanvas,
      defaults: s.defaults, canvases: s.canvases,
    }, true);
    const raw = localStorage.getItem('guilifang.project.v1');
    return { okWrite, has: !!raw, size: raw ? raw.length : 0 };
  });
  ok('自动保存写入 localStorage', saved.has && saved.size > 200, `${saved.size} 字节`);

  const round = await page.evaluate(async () => {
    const m = await import('/src/core/persist.js');
    const d = m.loadLocal(true);
    return { ok: !!d, cabs: d ? d.canvases[0].cabinets.length : -1, name: d ? d.canvases[0].name : '' };
  });
  ok('loadLocal 能读回柜体', round.ok && round.cabs === 1, `柜体 ${round.cabs} 个`);

  const restored = await page.evaluate(async () => {
    const s = window.__design;
    const m = await import('/src/core/persist.js');
    const d = m.loadLocal(true);
    s.resetCanvas();
    s.applyProject(d);
    return { cabs: s.wall.cabinets.length, sel: s.selection.type, undo: s._undo.length };
  });
  ok('applyProject 复原画布并清空撤销栈', restored.cabs === 1 && restored.sel === 'wall' && restored.undo === 0,
    JSON.stringify(restored));

  /* ================= 2. 工程文件导出 / 导入 ================= */
  const exp = await page.evaluate(async () => {
    const e = await import('/src/core/exporters.js');
    const m = await import('/src/core/persist.js');
    const s = window.__design;
    const json = e.buildProjectJSON(s);
    const good = m.parseProjectFile(json);
    const bad = m.parseProjectFile('{oops');
    const alien = m.parseProjectFile('{"app":"other","canvases":[]}');
    return {
      len: json.length,
      ok: good.ok, cabs: good.ok ? good.stats.cabinets : -1,
      badOk: bad.ok, badMsg: bad.reason,
      alienOk: alien.ok,
    };
  });
  ok('工程 JSON 可被重新解析', exp.ok && exp.cabs === 1, `${exp.len} 字节 / ${exp.cabs} 个柜体`);
  ok('非法 JSON 被拒绝', exp.badOk === false, exp.badMsg);
  ok('非本产品工程被拒绝', exp.alienOk === false, 'app=other');

  const imported = await page.evaluate(async () => {
    const e = await import('/src/core/exporters.js');
    const s = window.__design;
    s.resetCanvas();
    const before = s.wall.cabinets.length;
    const json = e.buildProjectJSON({ ...s, wall: s.wall, canvases: [{ ...s.wall, cabinets: [], blocks: [] }] });
    // 用一份"有柜体"的工程文本导入
    const text = JSON.stringify({
      app: 'guilifang', schema: 2, currentCanvas: 0,
      canvases: [{
        id: 'c1', name: '导入的墙', w: 3000, h: 2400, blocks: [],
        cabinets: [{
          id: 'cb9', name: '导入柜', x: 100, y: 200, w: 900, h: 2200, d: 550,
          specs: { thick: 18, bottom: 80, top: 0 },
          cells: [{ x: 0, y: 0, w: 900, h: 2120, type: 'door', mat: 'oak', leaves: 1, hinge: 'right' }],
        }],
      }],
    });
    const res = s.importProjectText(text);
    return {
      before, ok: res.ok,
      cabs: s.wall.cabinets.length,
      name: s.wall.name,
      wallW: s.wall.w,
      mat: s.wall.cabinets[0] ? s.wall.cabinets[0].cells[0].mat : '',
      hinge: s.wall.cabinets[0] ? s.wall.cabinets[0].cells[0].hinge : '',
      bottom: s.wall.cabinets[0] ? s.wall.cabinets[0].specs.bottom : -1,
    };
  });
  ok('导入工程替换画布内容', imported.ok && imported.cabs === 1 && imported.name === '导入的墙',
    `${imported.before} → ${imported.cabs} 个柜体 / ${imported.wallW}mm`);
  ok('导入保留门板材质与开向', imported.mat === 'oak' && imported.hinge === 'right', `${imported.mat} / ${imported.hinge}`);
  ok('导入保留留空参数', imported.bottom === 80, `底部离地 ${imported.bottom}`);

  await page.evaluate(async () => {
    const m = await import('/src/core/persist.js');
    m.clearLocal();
  });

  /* ================= 3. 吸附对齐 ================= */
  await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas();
    s.wall.cabinets = [
      { id: 'cb1', name: 'A', x: 0, y: 0, w: 1000, h: 2000, d: 600, specs: {}, cells: [{ x: 0, y: 0, w: 1000, h: 2000, type: 'open' }] },
      { id: 'cb2', name: 'B', x: 0, y: 0, w: 800, h: 2000, d: 600, specs: {}, cells: [{ x: 0, y: 0, w: 800, h: 2000, type: 'open' }] },
    ];
  });
  const snap = await page.evaluate(async () => {
    const g = await import('/src/core/geometry.js');
    const s = window.__design;
    const B = s.wall.cabinets[1];
    return {
      left: g.snapMove(s.wall, B, 1030, 0),
      right: g.snapMove(s.wall, B, 3415, 0),
      free: g.snapMove(s.wall, B, 2000, 0),
      bottom: g.snapMove(s.wall, B, 0, 790),
    };
  });
  ok('左边缘吸到相邻柜体右边', snap.left.x === 1000, `x=1030 → ${snap.left.x}`);
  ok('右边缘吸到墙右边', snap.right.x === 3400, `x=3415 → ${snap.right.x}（800 宽贴 4200 墙）`);
  ok('超出阈值不吸附', snap.free.x === 2000, `x=2000 → ${snap.free.x}`);
  ok('底边吸到地面', snap.bottom.y === 800, `y=790 → ${snap.bottom.y}（2800−2000）`);
  ok('吸附返回参考线', snap.left.lines.some((l) => l.axis === 'x' && l.v === 1000), JSON.stringify(snap.left.lines));

  /* 参考线渲染链路 */
  await page.evaluate(() => window.__design.setSnapLines([{ axis: 'x', v: 1000 }, { axis: 'y', v: 800 }]));
  await page.waitForTimeout(250);
  const guide = await page.evaluate(() => {
    const svg = document.querySelector('.canvas-stage svg');
    return svg ? svg.querySelectorAll('line[stroke="#ff3d7f"]').length : -1;
  });
  await page.evaluate(() => window.__design.setSnapLines([]));
  ok('画布渲染吸附参考线', guide === 2, `画出 ${guide} 条`);

  /* 端到端：真实拖动到阈值内 */
  await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas();
    s.wall.cabinets = [
      { id: 'cb1', name: 'A', x: 0, y: 100, w: 1800, h: 2000, d: 600, specs: { thick: 18, bottom: 0, top: 0 }, cells: [{ x: 0, y: 0, w: 1800, h: 2000, type: 'open' }] },
      { id: 'cb2', name: 'B', x: 2000, y: 100, w: 800, h: 2000, d: 600, specs: { thick: 18, bottom: 0, top: 0 }, cells: [{ x: 0, y: 0, w: 800, h: 2000, type: 'open' }] },
    ];
    s.setSelection({ type: 'wall' });
    s.zoom = 1;
  });
  await page.waitForTimeout(400);
  const geo = await page.evaluate(() => {
    const svg = document.querySelector('.canvas-stage svg');
    const b = svg.getBoundingClientRect();
    return { x: b.x, y: b.y, w: b.width, h: b.height };
  });
  const VBW = 4200 * 0.16 + 140;
  const VBH = 2800 * 0.16 + 140;
  const toS = (sx, sy) => ({ x: geo.x + (sx * geo.w) / VBW, y: geo.y + (sy * geo.h) / VBH });
  // B 的顶边中点（落在边框带内 → 触发移动）
  const grab = toS(70 + 2400 * 0.16, 70 + 100 * 0.16 + 3);
  const drop = toS(70 + 2230 * 0.16, 70 + 100 * 0.16 + 3); // 左移到 1830：距 A 右边 30mm（>18 贴边阈值，<40 吸附阈值）
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  await page.mouse.move(drop.x, drop.y, { steps: 8 });
  await page.waitForTimeout(200);
  const during = await page.evaluate(() => ({
    x: window.__design.wall.cabinets[1].x,
    lines: window.__design.snapLines.length,
  }));
  await page.mouse.up();
  await page.waitForTimeout(200);
  const after = await page.evaluate(() => ({
    x: window.__design.wall.cabinets[1].x,
    lines: window.__design.snapLines.length,
  }));
  ok('拖动时精确吸附到相邻柜体边', during.x === 1800, `拖到 1830 → 落点 ${during.x}`);
  ok('拖动中显示参考线、松手清除', during.lines > 0 && after.lines === 0, `拖动 ${during.lines} 条 / 松开 ${after.lines} 条`);

  /* ================= 4. 复制 / 粘贴 / 就地复制 ================= */
  await page.evaluate(() => { const s = window.__design; s.resetCanvas(); s.createCabinetFromPreset(0); });
  await page.waitForTimeout(300);
  const dupBefore = await page.evaluate(() => window.__design.wall.cabinets.length);
  await page.evaluate(() => {
    const cb = window.__design.wall.cabinets[0];
    window.__design.setSelection({ type: 'cabinet', id: cb.id, ids: [cb.id] });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', ctrlKey: true, bubbles: true }));
  });
  await page.waitForTimeout(400);
  const dupAfter = await page.evaluate(() => {
    const s = window.__design;
    const a = s.wall.cabinets[0];
    const b = s.wall.cabinets[1];
    return {
      n: s.wall.cabinets.length,
      sharedCell: b ? b.cells[0] === a.cells[0] : null,
      sameCid: b ? b.cells[0].cid === a.cells[0].cid : null,
      name: b ? b.name : '',
      sel: s.selection.type,
    };
  });
  ok('Ctrl+D 就地复制柜体', dupBefore === 1 && dupAfter.n === 2, `${dupBefore} → ${dupAfter.n} 个`);
  ok('副本单元格是独立深拷贝', dupAfter.sharedCell === false && dupAfter.sameCid === false,
    `共引用=${dupAfter.sharedCell} 同 cid=${dupAfter.sameCid}`);
  ok('副本命名带「副本」', /副本/.test(dupAfter.name), dupAfter.name);

  const paste = await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas();
    s.createCabinetFromPreset(0);
    const cb = s.wall.cabinets[0];
    s.setSelection({ type: 'cabinet', id: cb.id, ids: [cb.id] });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true }));
    const n1 = s.wall.cabinets.length;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, bubbles: true }));
    return { n1, n2: s.wall.cabinets.length };
  });
  ok('Ctrl+C / Ctrl+V 复制粘贴', paste.n2 === paste.n1 + 1, `${paste.n1} → ${paste.n2} 个`);

  /* ================= 5. 多选 / 等分 / 批量操作 ================= */
  const multi = await page.evaluate(() => {
    const s = window.__design;
    s.resetCanvas();
    const mk = (id, x) => ({
      id, name: id, x, y: 0, w: 600, h: 2000, d: 600,
      specs: { thick: 18, back: '9mm 背板', inset: 20, depth: 600, bottom: 0, top: 0, kick: 0 },
      cells: [{ x: 0, y: 0, w: 600, h: 2000, type: 'door', mat: 'cream', cid: 'c_' + id }],
    });
    s.wall.cabinets = [mk('a', 0), mk('b', 700), mk('c', 2400)];
    s.setSelection({ type: 'cabinet', id: 'a', ids: ['a'] });
    s.toggleMulti('b');
    s.toggleMulti('c');
    const type = s.selection.type;
    const ids = s.multiIds.length;
    const okDist = s.distribute('x');
    const xs = s.wall.cabinets.map((c) => c.x);
    s.batchSet('mat', 'oak');
    const mats = s.wall.cabinets.map((c) => c.cells[0].mat);
    return { type, ids, okDist, xs, mats };
  });
  ok('Shift 多选进入 multi 态', multi.type === 'multi' && multi.ids === 3, `${multi.ids} 个`);
  ok('横向等分间距相等', multi.okDist && multi.xs.join(',') === '0,1200,2400', multi.xs.join(' / '));
  ok('批量改材质作用于所有柜体', multi.mats.every((m) => m === 'oak'), multi.mats.join(','));

  const del = await page.evaluate(() => {
    const s = window.__design;
    s.deleteSelection();
    return { n: s.wall.cabinets.length, sel: s.selection.type };
  });
  ok('批量删除清空所选柜体', del.n === 0 && del.sel === 'wall', `剩 ${del.n} 个`);

  /* ================= 6. PBR 材质三件套 ================= */
  const pbr = await page.evaluate(async () => {
    const m = await import('/src/core/textures3d.js');
    const T = window.THREE;
    return { wood: m.textureStats(T, 'oak'), stone: m.textureStats(T, 'slate'), fab: m.textureStats(T, 'fabric') };
  });
  ok('木纹有颜色 / 法线 / 粗糙度三张贴图',
    pbr.wood.hasMap && pbr.wood.hasNormal && pbr.wood.hasRough, `法线强度 ${pbr.wood.normalScale}`);
  ok('岩板与布纹同样具备三件套',
    pbr.stone.hasNormal && pbr.fab.hasNormal, `岩板 ${pbr.stone.normalScale} / 布纹 ${pbr.fab.normalScale}`);
  ok('贴图尺寸为程序化生成', pbr.wood.size === '256x256', pbr.wood.size);

  /* ================= 7. 3D 环境光照与接触阴影 ================= */
  await page.evaluate(() => { const s = window.__design; s.resetCanvas(); s.createCabinetFromPreset(0); s.setSelection({ type: 'wall' }); });
  await page.waitForTimeout(300);
  await page.getByText('3D 效果', { exact: true }).click();
  await page.waitForTimeout(3000);
  const d3 = await page.evaluate(() => (window.__three ? window.__three.debug() : null));
  ok('3D 已加载环境贴图（IBL）', !!(d3 && d3.env), `env=${d3 && d3.env}`);
  ok('3D 使用 ACES 色调映射', d3 && d3.toneMapping === 4, `toneMapping=${d3 && d3.toneMapping}`);
  ok('落地柜生成接触阴影平面', d3 && d3.contactPlanes >= 1, `${d3 && d3.contactPlanes} 个平面`);
  ok('柜体参与投影计算', d3 && d3.shadowCaster > 5, `${d3 && d3.shadowCaster} 个投影体`);
  await page.screenshot({ path: 'qa/v14-3d.png' });

  /* ================= 8. 平板适配 ================= */
  await page.getByText('2D 立面', { exact: true }).click();
  await page.waitForTimeout(400);
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.waitForTimeout(700);
  const pad = await page.evaluate(() => {
    const stage = document.querySelector('.canvas-stage');
    const scroll = document.querySelector('.canvas-scroll');
    return {
      zoom: window.__design.zoom,
      stageW: stage ? Math.round(stage.getBoundingClientRect().width) : -1,
      boxW: scroll ? Math.round(scroll.getBoundingClientRect().width) : -1,
      left: Math.round(document.querySelector('.left').getBoundingClientRect().width),
      right: Math.round(document.querySelector('.right').getBoundingClientRect().width),
    };
  });
  ok('平板下自动缩小画布以完整可见', pad.zoom < 1 && pad.stageW <= pad.boxW + 2,
    `zoom ${pad.zoom} · 画布 ${pad.stageW} / 容器 ${pad.boxW}`);
  ok('平板下左右面板让出空间', pad.left + pad.right <= 460, `左 ${pad.left} + 右 ${pad.right}`);
  await page.screenshot({ path: 'qa/v14-ipad.png' });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(500);
  const back = await page.evaluate(() => ({
    zoom: window.__design.zoom,
    stageW: Math.round(document.querySelector('.canvas-stage').getBoundingClientRect().width),
    boxW: Math.round(document.querySelector('.canvas-scroll').getBoundingClientRect().width),
  }));
  ok('回到桌面尺寸后恢复 100%', back.zoom === 1, `zoom ${back.zoom}`);

  return JSON.stringify(log);
}
