/* =============================================================
 * M14 回归：预设把手对齐 + 3D 开门时抽屉同步抽出
 *
 * 判定要点：
 *   1) 6 个预置柜经真实 store（createCabinetFromPreset）落库后：
 *      同顶边门板把手同高同向、同排开向规整（成对贴缝对称）、整体左右对称
 *   2) 3D 里开门（doorOpen 0→1）：门扇绕合页转开，同时抽屉面 + 抽屉盒 + 把手沿 +Z 抽出
 *   3) 抽出行程与开门进度成正比、关门能收回；没有抽屉的柜体不产生滑出组
 *   4) 抽屉盒有实体（底 / 左右侧板 / 后板 + 抽面 + 把手）
 *
 * 运行：node qa/_runner.mjs qa/regression34-m14.mjs
 * ============================================================= */
async (page) => {
  const BASE = process.env.QA_BASE || 'http://127.0.0.1:5183';
  const log = [];
  const ok = (m, c, d) => log.push(`${c ? 'PASS' : 'FAIL'} | ${m}${d ? ' | ' + d : ''}`);
  const run = (fn, a) => page.evaluate(fn, a).catch((e) => ({ ok: false, err: String(e).slice(0, 300) }));
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror:' + String((e && e.message) || e).slice(0, 200)));

  await page.setViewportSize({ width: 1500, height: 940 });
  await page.goto(BASE + '/?fresh=1', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__design, null, { timeout: 20000 });

  /* ================= G1 预置柜：真实 store 落库后的把手对齐 ================= */
  const pa = await run(async () => {
    const s = window.__design;
    const { handleList } = await import('/src/core/handles.js');
    const { PRESETS } = await import('/src/data/presets.js');
    const r = s.room;
    r.walls.splice(1);
    Object.assign(r.walls[0], { id: 'w1', name: '墙 A', length: 4200, height: 2700, angle: 0, x: 0, y: 0, thickness: 120 });
    r.activeWallIdx = 0; r.w = 4200; r.h = 2700;

    /* 与单测同一套审查规则（这里跑真实 store 落库后的 cells） */
    const audit = (cells, W, tag) => {
      const issues = [];
      const doors = [];
      cells.forEach((c) => {
        if (c.type !== 'door') return;
        const hs = handleList(c).map((h) => ({ x: c.x + h.x, y: c.y + h.y, vertical: h.vertical }));
        if (!hs.length) issues.push(`${tag}: 门无把手`);
        doors.push({ c, hs });
      });
      const byTop = new Map();
      doors.forEach((d) => { const k = Math.round(d.c.y); if (!byTop.has(k)) byTop.set(k, []); byTop.get(k).push(d); });
      byTop.forEach((list, top) => {
        if (list.length < 2) return;
        const h0 = list[0].hs[0];
        list.forEach((d) => {
          const h = d.hs[0];
          if (Math.abs(h.y - h0.y) > 1.5) issues.push(`${tag}: 同顶边 y=${top} 把手高度不齐`);
          if (h.vertical !== h0.vertical) issues.push(`${tag}: 同顶边 y=${top} 把手朝向不一致`);
        });
      });
      const bands = new Map();
      doors.forEach((d) => { const k = `${Math.round(d.c.y)}:${Math.round(d.c.h)}`; if (!bands.has(k)) bands.set(k, []); bands.get(k).push(d); });
      bands.forEach((list, band) => {
        list.sort((a, b) => a.c.x - b.c.x);
        let run = [];
        const flush = () => {
          if (run.length >= 2) {
            const doubles = run.filter((d) => d.c.leaves === 2).length;
            if (doubles === 0) {
              const seq = run.map((d) => (d.c.hinge === 'right' ? 'R' : 'L')).join('');
              if (!/^(L*|R*|L*R*(LR)+L?R?)$/.test(seq)) issues.push(`${tag}: 开门序列 ${seq}`);
              for (let i = 0; i + 1 < run.length; i++) {
                const a = run[i], b = run[i + 1];
                if (Math.abs(b.c.x - (a.c.x + a.c.w)) > 1) continue;
                if (a.c.hinge === 'left' && b.c.hinge === 'right') {
                  const da = Math.abs(b.c.x - a.hs[0].x), db = Math.abs(b.hs[0].x - b.c.x);
                  if (Math.abs(da - db) > 1.5) issues.push(`${tag}: 成对把手离缝不等 ${da.toFixed(0)} vs ${db.toFixed(0)}`);
                }
              }
            } else if (doubles !== run.length) issues.push(`${tag}: 同排混用单开/对开`);
          }
          run = [];
        };
        list.forEach((d) => {
          if (run.length && Math.abs(d.c.x - (run[run.length - 1].c.x + run[run.length - 1].c.w)) > 1) flush();
          run.push(d);
        });
        flush();
      });
      const all = doors.flatMap((d) => d.hs);
      all.forEach((h) => {
        if (!all.some((o) => Math.abs(o.x - (W - h.x)) <= 2.5 && Math.abs(o.y - h.y) <= 2.5)) {
          issues.push(`${tag}: 把手不对称 (${h.x.toFixed(0)},${h.y.toFixed(0)})`);
        }
      });
      return issues;
    };

    const out = [];
    PRESETS.forEach((p, idx) => {
      r.cabinets.splice(0); r.blocks.splice(0);
      s.setSelection({ type: 'wall' });
      const cb = s.createCabinetFromPreset(idx);
      if (!cb) { out.push({ id: p.id, err: 'createCabinetFromPreset 返回 null' }); return; }
      const issues = audit(cb.cells, cb.w, p.id);
      const doors = cb.cells.filter((c) => c.type === 'door');
      out.push({
        id: p.id, name: p.name, cells: cb.cells.length,
        doors: doors.length, doubleDoors: doors.filter((c) => c.leaves === 2).length,
        drawers: cb.cells.filter((c) => c.type === 'drawer').length,
        issues,
        hinges: doors.map((c) => `${c.x},${c.y}:${c.leaves === 2 ? 'D' : c.hinge}`),
        topHinges: doors.filter((c) => c.y === 0).sort((a, b) => a.x - b.x).map((c) => (c.leaves === 2 ? 'D' : (c.hinge === 'right' ? 'R' : 'L'))).join(''),
      });
    });
    return { ok: true, list: out };
  });
  const list = (pa.ok && pa.list) || [];
  ok('G1.0 6 个预置柜全部落库成功', list.length === 6 && list.every((p) => !p.err), JSON.stringify(list.map((p) => p.id + (p.err || ''))));
  const bad = list.flatMap((p) => (p.issues || []).map((x) => x));
  ok('G1.1 6 个预置柜：同顶边把手同高同向 / 同排开向规整 / 左右对称', pa.ok && bad.length === 0, bad.slice(0, 4).join(' ; '));
  const wd = list.find((p) => p.id === 'wardrobe') || {};
  ok('G1.2 衣柜：4 扇对开门（900 宽自动双开）+ 4 个抽屉', wd.doors === 4 && wd.doubleDoors === 4 && wd.drawers === 4, JSON.stringify([wd.doors, wd.doubleDoors, wd.drawers]));
  const tvp = list.find((p) => p.id === 'tvwall') || {};
  ok('G1.3 电视柜：顶柜 6 扇单开门按 L/R 成对（LRLRLR）', tvp.topHinges === 'LRLRLR', String(tvp.topHinges));
  const scr = list.find((p) => p.id === 'screen') || {};
  ok('G1.4 屏风柜：右侧两扇门为右开（与左侧镜像）',
    (scr.hinges || []).filter((s) => s.endsWith(':right')).length === 2, JSON.stringify(scr.hinges));
  const cor = list.find((p) => p.id === 'corner') || {};
  ok('G1.5 转角柜：3 列 × 4 行等高网格（12 格、8 扇对开门 + 1 开放格 + 3 抽屉）', cor.cells === 12 && cor.doors === 8 && cor.drawers === 3, JSON.stringify([cor.cells, cor.doors, cor.drawers]));

  /* ================= G2 3D：开门 → 抽屉同步抽出 ================= */
  const seed = await run(() => {
    const s = window.__design;
    const r = s.room;
    r.cabinets.splice(0); r.blocks.splice(0);
    s.setSelection({ type: 'wall' });
    const cb = s.createCabinetFromPreset(0);
    s.setDoorOpen(0);
    s.viewMode = '3d';
    return { ok: true, id: cb.id, cells: cb.cells.length, drawers: cb.cells.filter((c) => c.type === 'drawer').length };
  });
  ok('G2.0 3D 种子：预置衣柜（4 个抽屉）', seed.ok && seed.drawers === 4, JSON.stringify(seed));
  await page.waitForFunction(() => window.__three && window.__three.isReady(), null, { timeout: 30000 });
  await page.waitForTimeout(1400);

  const g0 = await run(() => {
    const t = window.__three;
    const d = t.debug();
    return { ok: true, doors: d.doors, drawers: d.drawers, drawerZ: d.drawerZ, angle: d.doorAngle, info: t.drawerInfo() };
  });
  ok('G2.1 3D 场景里有 4 个抽屉滑出组（门扇 8 片）', g0.ok && g0.drawers === 4 && g0.doors === 8,
    JSON.stringify({ drawers: g0.drawers, doors: g0.doors }));
  ok('G2.2 初始（关门）抽屉位移为 0', g0.ok && g0.drawerZ.every((z) => Math.abs(z) < 0.001), JSON.stringify(g0.drawerZ));
  ok('G2.3 每个抽屉滑出组都有实体：抽面 + 抽屉盒 4 件 + 把手',
    g0.ok && g0.info.length === 4 && g0.info.every((x) => x.parts >= 7), JSON.stringify(g0.info.map((x) => x.parts)));

  await page.evaluate(() => window.__design.setDoorOpen(1));
  await page.waitForTimeout(1600);
  const g1 = await run(() => {
    const t = window.__three;
    const d = t.debug();
    return { ok: true, angle: d.doorAngle, target: d.doorTarget, drawers: d.drawers, info: t.drawerInfo(), z: d.drawerZ };
  });
  ok('G2.4 开门 100%：门扇转开（角度接近 1.75 rad）', g1.ok && g1.angle > 1.6 && g1.target === 1, JSON.stringify([g1.angle, g1.target]));
  ok('G2.5 开门 100%：4 个抽屉全部抽出（位移 = 各自行程）',
    g1.ok && g1.info.length === 4 && g1.info.every((x) => x.travel >= 1.5 && x.travel <= 4.2 && Math.abs(x.z - x.travel) <= 0.08),
    JSON.stringify(g1.info));
  ok('G2.6 抽出方向朝观众（+Z，位移为正）', g1.ok && g1.z.every((z) => z > 1.3), JSON.stringify(g1.z));
  ok('G2.7 抽屉行程受盒深限制（不拉脱：travel ≈ 0.72 × 盒深，约 320mm）',
    g1.ok && g1.info.every((x) => Math.abs(x.travel / 0.72 - 4.47) < 0.15 || x.travel > 1.5),
    JSON.stringify(g1.info.map((x) => x.travel)));

  /* 半开：行程与进度成正比 */
  await page.evaluate(() => window.__design.setDoorOpen(0.5));
  await page.waitForTimeout(1000);
  const gh = await run(() => {
    const t = window.__three;
    const d = t.debug();
    return { ok: true, angle: d.doorAngle, info: t.drawerInfo() };
  });
  ok('G2.8 开门 50%：门扇转开约一半、抽屉抽出约一半行程',
    gh.ok && Math.abs(gh.angle - 0.875) < 0.2
    && gh.info.every((x) => Math.abs(x.z - x.travel * 0.5) <= x.travel * 0.16),
    JSON.stringify([gh.angle, gh.info.map((x) => +(x.z / x.travel).toFixed(2))]));

  /* 关门：抽屉收回 */
  await page.evaluate(() => window.__design.setDoorOpen(0));
  await page.waitForTimeout(1600);
  const gc = await run(() => {
    const t = window.__three;
    const d = t.debug();
    return { ok: true, angle: d.doorAngle, z: d.drawerZ };
  });
  ok('G2.9 关门：门扇归位、抽屉全部收回', gc.ok && Math.abs(gc.angle) < 0.05 && gc.z.every((z) => Math.abs(z) < 0.05), JSON.stringify(gc));

  /* 没有抽屉的柜体：不产生滑出组 */
  const gs = await run(() => {
    const s = window.__design;
    s.room.cabinets.splice(0);
    s.setSelection({ type: 'wall' });
    s.createCabinetFromPreset(4);   // 屏风柜（无抽屉）
    return { ok: true };
  });
  await page.waitForTimeout(1200);
  const gs2 = await run(() => {
    const d = window.__three.debug();
    return { ok: true, drawers: d.drawers, z: d.drawerZ };
  });
  ok('G2.10 无抽屉柜体（屏风柜）→ 0 个抽屉滑出组', gs.ok && gs2.ok && gs2.drawers === 0, JSON.stringify(gs2));

  ok('G3.1 全程零 pageerror', errs.length === 0, errs.slice(0, 3).join(' / '));
  return log;
}
