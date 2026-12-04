/* =============================================================
 * M11 回归：3D 墙身接头闭合（用户 2026-12-04 实测问题）
 *
 * 现象：350 的隔墙端头停在宿主墙内表面附近时，2D 平面图看着严丝合缝，
 *       3D 里却整体错开半个墙厚（隔墙端面与宿主墙面之间漏一条缝）。
 * 原因：2D 墙带以中心线对称、3D 墙身整个压在中线一侧，判定/延展口径不同。
 * 修法：3D 判定放宽到「端点在宿主墙带内」，延展到盖满宿主整条墙带。
 *
 * 断言重点是**量出来的墙身长度**（debug().wallFrames[].len3d / ext），
 * 不是「看起来差不多」。
 * ============================================================= */
async (page) => {
  const BASE = process.env.QA_BASE || 'http://127.0.0.1:5183';
  const log = [];
  const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);
  const near = (a, b, tol = 0.6) => Math.abs(Number(a) - Number(b)) <= tol;
  const show = (o) => { try { return JSON.stringify(o); } catch (e) { return String(o); } };
  const run = (fn, arg) => page.evaluate(fn, arg).catch((e) => ({ ok: false, err: String(e).slice(0, 240) }));
  const gOk = (r) => !!(r && r.ok);
  const gErr = (r) => (r && r.err ? r.err : '');
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror:' + String((e && e.message) || e).slice(0, 200)));

  await page.goto(BASE + '/?fresh=1', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__design, null, { timeout: 20000 });

  /* ---------- G1 种子：竖直墙 5（1270）+ 350 隔墙，右端停在内表面附近 ---------- */
  const seed = await run((shortBy) => {
    const s = window.__design;
    const r = s.room;
    r.walls.splice(1);
    Object.assign(r.walls[0], {
      x: 1486, y: 0, length: 1270, angle: 90, thickness: 120, height: 2700, name: '墙 5',
    });
    r.activeWallIdx = 0; r.w = 1270; r.h = 2700;
    r.cabinets.splice(0);
    r.blocks && r.blocks.splice(0);
    /* 隔墙：从 x=1076 起，350 长 → 终点 1426，离墙 5 中线 60mm（= 墙带外缘） */
    s.addWallDrawn({ x1: 1486 - shortBy, y1: 900, x2: 1486 - shortBy - 350, y2: 900 });
    const stub = r.walls.find((w) => w.id !== r.walls[0].id);
    Object.assign(stub, {
      angle: 0, x: 1486 - shortBy - 350, y: 900, length: 350, thickness: 120, name: '墙 8',
    });
    s.setSelection({ type: 'wall', wallId: stub.id });
    s.viewMode = '3d';
    return { ok: true, n: r.walls.length, stubId: stub.id, endX: stub.x + stub.length };
  }, 60);
  ok('G1.0 种子：墙 5 + 350 隔墙（右端离中线 60mm）', gOk(seed) && seed.n === 2, gErr(seed) || show(seed));

  await page.waitForFunction(() => window.__three && window.__three.isReady(), null, { timeout: 30000 });
  await page.waitForTimeout(2400);

  const d1 = await run(() => {
    const d = window.__three.debug();
    return { ok: true, frames: d.wallFrames };
  });
  const stub1 = gOk(d1) ? d1.frames.find((f) => f.wmm === 350) : null;
  const host1 = gOk(d1) ? d1.frames.find((f) => f.wmm === 1270) : null;
  ok('G1.1 3D 隔墙墙身 = 350 + 180 = 530（端头穿到宿主外表面）',
    !!stub1 && stub1.len3d === 530, show(stub1));
  ok('G1.2 延展量用宿主墙厚那一侧算：ext = [0, 180]',
    !!stub1 && stub1.ext[0] === 0 && stub1.ext[1] === 180, show(stub1 && stub1.ext));
  ok('G1.3 宿主墙本身不被拉长（T 型里贯穿墙保持整段）', !!host1 && host1.len3d === 1270, show(host1));
  ok('G1.4 墙厚不变（没被撑胖）', !!stub1 && stub1.thick3d === 120, show(stub1 && stub1.thick3d));

  /* 2D 口径不动：平面图里的墙段仍是输入长度（延展只在 3D 墙身里做） */
  const d2 = await run(() => {
    const svg = document.querySelector('.canvas-stage svg');
    if (!svg) return { ok: false, err: 'no svg' };
    const gs = [...svg.querySelectorAll('g[data-wall]')];
    return {
      ok: true,
      segs: gs.map((g) => {
        const l = g.querySelector('line');
        if (!l) return 0;
        return Math.round(Math.hypot(+l.getAttribute('x2') - +l.getAttribute('x1'),
          +l.getAttribute('y2') - +l.getAttribute('y1')));
      }),
    };
  }).catch(() => ({ ok: false, err: 'svg 只在平面图模式' }));

  /* ---------- G2 把端头拖回宿主中线 → 延展回到整厚 120 ---------- */
  const back = await run(() => {
    const s = window.__design;
    const r = s.room;
    const stub = r.walls.find((w) => w.id !== r.walls[0].id);
    Object.assign(stub, { x: 1486 - 350, length: 350 });
    s.moveWallEndpoint(stub.id, 'end', { x: 1486, y: 900 }, { noCommit: true });
    return { ok: true, x: stub.x, len: stub.length, endX: Math.round(stub.x + stub.length * Math.cos((stub.angle * Math.PI) / 180)) };
  });
  ok('G2.0 端头拖到墙 5 中线（x=1486）', gOk(back) && back.endX === 1486, gErr(back) || show(back));
  await page.waitForTimeout(1200);
  const d3 = await run(() => {
    const d = window.__three.debug();
    return { ok: true, frames: d.wallFrames };
  });
  const stub2 = gOk(d3) ? d3.frames.find((f) => f.wmm === (back && back.len)) : null;
  ok('G2.1 端头在中线上 → 延展仍是整厚 120（M8 口径没变）',
    !!stub2 && stub2.ext[1] === 120, show(stub2 && stub2.ext));
  ok('G2.2 墙身总长 = 输入长度 + 120', !!stub2 && stub2.len3d === stub2.wmm + 120,
    show(stub2 && { len3d: stub2.len3d, wmm: stub2.wmm }));

  /* ---------- G3 拉远到能看见接头 → 沿接头扫一条线，验证没有内凹空洞 ---------- */
  const geo = await run(() => {
    const s = window.__design;
    const r = s.room;
    const stub = r.walls.find((w) => w.id !== r.walls[0].id);
    const host = r.walls[0];
    const inBody = (w, ext, p) => {
      const a = ((Number(w.angle) || 0) * Math.PI) / 180;
      const L = Number(w.length) || 0;
      const t = Number(w.thickness) || 120;
      const c = { x: (Number(w.x) || 0) + (L / 2) * Math.cos(a), y: (Number(w.y) || 0) + (L / 2) * Math.sin(a) };
      const u = { x: Math.cos(a), y: Math.sin(a) };
      const n = { x: Math.sin(a), y: -Math.cos(a) };
      const dx = p.x - c.x;
      const dy = p.y - c.y;
      const su = dx * u.x + dy * u.y;
      const sd = dx * n.x + dy * n.y;
      return su >= -L / 2 - ext[0] - 0.5 && su <= L / 2 + ext[1] + 0.5 && sd >= -0.5 && sd <= t + 0.5;
    };
    const ext = (w) => {
      const ex = (window.__three.debug().wallFrames.find((f) => f.wallId === w.id) || {}).ext || [0, 0];
      return ex;
    };
    /* 沿宿主法线（水平方向）扫过隔墙中深处：找「有→无→有」的内凹空隙 */
    const y0 = 900 - 60;                       // 隔墙墙身中深处（墙身在中线上方 120 内）
    const xs = [];
    for (let x = 1050; x <= 1700; x += 2) xs.push(x);
    const hit = xs.map((x) => inBody(stub, ext(stub), { x, y: y0 }) || inBody(host, ext(host), { x, y: y0 }));
    let gap = 0, i = 0;
    while (i < hit.length) {
      if (!hit[i]) {
        let j = i;
        while (j < hit.length && !hit[j]) j++;
        if (i > 0 && j < hit.length) gap = Math.max(gap, (j - i) * 2);
        i = j;
      } else i++;
    }
    return { ok: true, gap, extStub: ext(stub), extHost: ext(host) };
  });
  ok('G3.1 接头处没有内凹空洞（可见缝 = 0）', gOk(geo) && geo.gap === 0, gErr(geo) || show(geo));

  /* ---------- G4 换到 L 角：接在宿主末端 ---------- */
  const lCorner = await run(() => {
    const s = window.__design;
    const r = s.room;
    const stub = r.walls.find((w) => w.id !== r.walls[0].id);
    Object.assign(stub, { x: 1486 - 350, y: 1270, length: 350, angle: 0 });
    return { ok: true, id: stub.id };
  });
  ok('G4.0 切到 L 角（隔墙接在墙 5 末端）', gOk(lCorner), gErr(lCorner));
  await page.waitForTimeout(1200);
  const d4 = await run(() => {
    const d = window.__three.debug();
    return { ok: true, frames: d.wallFrames };
  });
  const stub3 = gOk(d4) ? d4.frames.find((f) => f.wmm === 350) : null;
  ok('G4.1 L 角：隔墙延展整厚 120（总长 470）', !!stub3 && stub3.len3d === 470, show(stub3));

  /* ---------- G4.5 斜墙：正交墙不被拉长/削短，端边沿宿主外表面斜接 ---------- */
  const oblique = await run(() => {
    const s = window.__design;
    const r = s.room;
    r.walls.splice(1);
    Object.assign(r.walls[0], { x: 0, y: 0, length: 3000, angle: 0, thickness: 120, height: 2000, name: '底墙' });
    r.activeWallIdx = 0; r.w = 3000; r.h = 2000;
    const w2 = JSON.parse(JSON.stringify(r.walls[0]));
    Object.assign(w2, { id: 'w2', name: '右墙', x: 3000, y: 0, length: 1600, angle: 90 });
    r.walls.push(w2);
    const w3 = JSON.parse(JSON.stringify(r.walls[0]));
    /* 45° 斜墙：终点正好落在 L 角点 (3000,0) */
    Object.assign(w3, { id: 'w3', name: '斜墙', x: 2175, y: 825, length: 1167, angle: 315 });
    r.walls.push(w3);
    return { ok: true, n: r.walls.length };
  });
  ok('G4.5 斜墙场景建好（3 面墙）', gOk(oblique) && oblique.n === 3, gErr(oblique) || show(oblique));
  await page.waitForTimeout(1500);
  const dOb = await run(() => ({ ok: true, frames: window.__three.debug().wallFrames, solids: window.__three.wallSolids() }));
  const ob = gOk(dOb) ? dOb.frames : [];
  const f1 = ob.find((f) => f.wmm === 3000);
  const f2 = ob.find((f) => f.wmm === 1600);
  const f3 = ob.find((f) => f.wmm === 1167);
  ok('G4.6 正交墙不被斜墙带偏（仍是整厚 120 的延展）',
    !!f1 && f1.ext[1] === 120 && !!f2 && f2.ext[0] === 120,
    show({ a: f1 && f1.ext, b: f2 && f2.ext }));
  ok('G4.7 墙身绝不被削短（每面墙 len3d ≥ 输入长度）',
    ob.every((f) => f.len3d >= f.wmm), show(ob.map((f) => [f.wallId, f.wmm, f.len3d])));
  ok('G4.8 斜墙端头补到了墙带外表面（延展 169 = 120/sin45）',
    !!f3 && f3.ext[1] >= 165 && f3.ext[1] <= 172, show(f3 && f3.ext));
  ok('G4.9 墙身网格都是挤出体（斜接靠平面四边形，不是方盒子）',
    gOk(dOb) && dOb.solids.every((x) => x.geo === 'ExtrudeGeometry'),
    show(gOk(dOb) ? dOb.solids.map((x) => x.geo) : []));

  /* ---------- G5 显隐开关 / 零报错 ---------- */
  const hide = await run(() => {
    const s = window.__design;
    s.showWall3d = false;
    return { ok: true };
  });
  ok('G5.0 关掉墙体显示不报错', gOk(hide), gErr(hide));
  await page.waitForTimeout(700);
  const hid = await run(() => ({ ok: true, n: window.__three.debug().wallMeshes }));
  ok('G5.1 墙体网格归零（仍然每面墙一块）', gOk(hid) && hid.n === 0, show(hid));
  await run(() => { window.__design.showWall3d = true; return { ok: true }; });
  await page.waitForTimeout(700);
  const shown = await run(() => ({ ok: true, n: window.__three.debug().wallMeshes }));
  ok('G5.2 再打开恢复（每面墙一块）', gOk(shown) && shown.n === 3, show(shown));
  ok('G5.3 全程零 pageerror', errs.length === 0, errs.slice(0, 3).join(' / '));

  /* 与 r29~r31 一致：把 PASS/FAIL 行返回给 runner 统计（自己别 print，否则会重复计数） */
  return log;
}
