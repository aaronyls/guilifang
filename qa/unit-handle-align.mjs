/* =============================================================
 * M14 单测：把手对齐（预设 / 柜内布局 / 场景模板）
 *   node qa/unit-handle-align.mjs
 *
 * 锁三条不变量（都是「看起来齐不齐」的硬标准）：
 *   R1 同顶边门板：把手中心同一水平线、朝向一致（横/竖一致）
 *   R2 同排相邻单开门：开向序列规整（全同向 / 两两成对 左开+右开 / 末尾单扇）；
 *      成对的两只把手离中缝距离相等（对称贴缝）
 *   R3 对称柜体（6 个预置全部左右对称）：每只把手都能在镜像位置找到对应把手
 * ============================================================= */
import { PRESETS } from '../src/data/presets.js';
import { LAYOUTS, SCENES, buildLayoutCells, buildSceneBays } from '../src/core/layouts.js';
import { handleList } from '../src/core/handles.js';

const log = [];
const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);

/* 与 store.ensureCell / createCabinetFromPreset 同一套默认值 */
function normCell(c, presetRule = false) {
  const n = { ...c };
  if (!n.type) n.type = 'open';
  if (!n.mat) n.mat = 'cream';
  if (!n.handle) n.handle = n.type === 'open' ? 'none' : 'bar';
  if (!n.hinge) n.hinge = 'left';
  if (n.type === 'door') {
    if (presetRule) {
      if (n.leaves == null || (n.w > 700 && n.leaves === 1)) n.leaves = n.w > 700 ? 2 : 1;
    } else if (n.leaves == null) {
      n.leaves = n.w > 700 ? 2 : 1;
    }
  } else n.leaves = 1;
  return n;
}

/** 预置单元格：柜身净高按 createCabinetFromPreset 的 k 等比压回 */
function presetCells(p) {
  const k = (p.h - (p.bottom || 0) - (p.top || 0)) / p.h;
  return p.cells.map((c) => normCell({ ...c, y: Math.round(c.y * k), h: Math.round(c.h * k) }, true));
}

/** 通用审查：返回问题清单（空 = 对齐） */
function audit(rawCells, W, tag, opts = {}) {
  const issues = [];
  const doors = [];
  rawCells.forEach((raw) => {
    const c = normCell(raw, opts.presetRule);
    if (c.type !== 'door') return;
    const hs = handleList(c).map((h) => ({ x: c.x + h.x, y: c.y + h.y, vertical: h.vertical, len: h.len }));
    if (!hs.length) issues.push(`${tag}: 门板没有把手`);
    doors.push({ c, hs });
  });

  /* R1 同顶边门板：把手同高同向 */
  const byTop = new Map();
  doors.forEach((d) => {
    const k = Math.round(d.c.y);
    if (!byTop.has(k)) byTop.set(k, []);
    byTop.get(k).push(d);
  });
  byTop.forEach((list, top) => {
    if (list.length < 2) return;
    const h0 = list[0].hs[0];
    list.forEach((d) => {
      const h = d.hs[0];
      if (Math.abs(h.y - h0.y) > 1.5) issues.push(`${tag}: 同顶边 y=${top} 把手高度不齐（${h.y.toFixed(0)} vs ${h0.y.toFixed(0)}）`);
      if (h.vertical !== h0.vertical) issues.push(`${tag}: 同顶边 y=${top} 把手朝向不一致（横/竖混用）`);
    });
  });

  /* R2 同排相邻单开门：开向规整 + 成对对称 */
  const bands = new Map();
  doors.forEach((d) => {
    const k = `${Math.round(d.c.y)}:${Math.round(d.c.h)}`;
    if (!bands.has(k)) bands.set(k, []);
    bands.get(k).push(d);
  });
  bands.forEach((list, band) => {
    list.sort((a, b) => a.c.x - b.c.x);
    let run = [];
    const flush = () => {
      if (run.length >= 2) {
        const doubles = run.filter((d) => d.c.leaves === 2).length;
        if (doubles === 0) {
          const seq = run.map((d) => (d.c.hinge === 'right' ? 'R' : 'L')).join('');
          /* 允许：整排同向 / 成对（LR 重复，前后可各带单扇）；禁止 R 后接 L（两只把手背对中缝） */
          if (!/^(L*|R*|L*R*(LR)+L?R?)$/.test(seq)) issues.push(`${tag}: 同排 y=${band} 门开向序列不规整（${seq}）`);
          for (let i = 0; i + 1 < run.length; i++) {
            const a = run[i], b = run[i + 1];
            if (Math.abs(b.c.x - (a.c.x + a.c.w)) > 1) continue;
            if (a.c.hinge === 'left' && b.c.hinge === 'right') {
              const seam = b.c.x;
              const da = Math.abs(seam - a.hs[0].x);
              const db = Math.abs(b.hs[0].x - seam);
              if (Math.abs(da - db) > 1.5) issues.push(`${tag}: 成对门把手离缝不等（${da.toFixed(0)} vs ${db.toFixed(0)}）@y${band}`);
            }
          }
        } else if (doubles !== run.length) {
          issues.push(`${tag}: 同排 y=${band} 混用单开门与对开门`);
        }
      }
      run = [];
    };
    list.forEach((d) => {
      if (run.length && Math.abs(d.c.x - (run[run.length - 1].c.x + run[run.length - 1].c.w)) > 1) flush();
      run.push(d);
    });
    flush();
  });

  /* R3 左右对称 */
  if (opts.symmetric) {
    const all = doors.flatMap((d) => d.hs);
    all.forEach((h) => {
      const hit = all.some((o) => Math.abs(o.x - (W - h.x)) <= 2.5 && Math.abs(o.y - h.y) <= 2.5);
      if (!hit) issues.push(`${tag}: 把手左右不对称（x=${h.x.toFixed(0)}, y=${h.y.toFixed(0)}）`);
    });
  }
  return issues;
}

/* ================= 1. 预置柜（6 个）：对齐 + 左右对称 ================= */
let bad = [];
PRESETS.forEach((p) => {
  const cells = presetCells(p);
  audit(cells, p.w, p.name, { presetRule: true, symmetric: true }).forEach((x) => bad.push(x));
});
ok(`6 个预置柜：同排把手同高同向 / 成对对称 / 整体左右对称`, bad.length === 0, bad.slice(0, 4).join(' ; '));

/* 预置具体牌面（防以后改错数据）：衣柜=两组 900 对开门；电视柜顶柜 6 门成对 */
const wd = presetCells(PRESETS.find((p) => p.id === 'wardrobe'));
ok('衣柜：两组 900 对开门（每扇门 2 只把手、以 450/1350 为中线成对）',
  wd.filter((c) => c.type === 'door').every((c) => c.leaves === 2 && c.w === 900)
  && wd.filter((c) => c.type === 'door').length === 4);
const tv = presetCells(PRESETS.find((p) => p.id === 'tvwall'));
const tvTop = tv.filter((c) => c.type === 'door' && c.y === 0).sort((a, b) => a.x - b.x);
ok('电视柜顶柜：6 扇 600 单开门，开向 L,R,L,R,L,R（三对）',
  tvTop.length === 6 && tvTop.map((c) => (c.hinge === 'right' ? 'R' : 'L')).join('') === 'LRLRLR',
  tvTop.map((c) => c.hinge).join(','));
const tvMid = tv.filter((c) => c.type === 'door' && c.y > 0 && c.y < 1000).sort((a, b) => a.x - b.x);
ok('电视柜电视位两侧高柜：左门左开 / 右门右开（把手都朝电视）',
  tvMid.length === 2 && tvMid[0].hinge === 'left' && tvMid[1].hinge === 'right');
const sc = presetCells(PRESETS.find((p) => p.id === 'screen'));
const scRight = sc.filter((c) => c.type === 'door' && c.x === 1500);
ok('屏风柜：右侧两扇门都右开（与左侧镜像，把手朝中间开放格）',
  scRight.length === 2 && scRight.every((c) => c.hinge === 'right'));

/* ================= 2. 柜内布局：任意柜身尺寸下都不乱 ================= */
bad = [];
LAYOUTS.forEach((L) => {
  [[600, 2300], [600, 2600], [900, 2400], [1800, 2400]].forEach(([ow, oh]) => {
    const cells = buildLayoutCells(ow, oh, L.id);
    if (!cells) return;
    audit(cells, ow, `${L.name}@${ow}x${oh}`).forEach((x) => bad.push(x));
  });
});
ok(`10 个布局 × 4 种柜身尺寸：同排把手同高同向 / 开向规整`, bad.length === 0, bad.slice(0, 4).join(' ; '));

/* 跨布局对齐（同一面墙上混排时，顶柜 / 主门的把手仍应在同一水平线） */
const topYs = {};
const mainYs = {};
['wardrobe', 'hanging', 'shelves', 'shoes'].forEach((id) => {
  const cells = buildLayoutCells(600, 2300, id).map((c) => normCell(c));
  const top = cells.find((c) => c.type === 'door');
  const hs = handleList(top);
  topYs[id] = Math.round(top.y + hs[0].y);
  const main = cells.find((c) => c.type === 'door' && c.y > 100);
  if (main) {
    const mh = handleList(main);
    mainYs[id] = { y: Math.round(main.y + mh[0].y), vertical: mh[0].vertical };
  }
});
ok('衣柜 / 挂衣 / 层板 / 鞋柜：顶柜门把手在同一水平线',
  new Set(Object.values(topYs)).size === 1, JSON.stringify(topYs));
ok('衣柜 / 挂衣：主门竖拉手在同一水平线且都是竖拉手',
  mainYs.wardrobe && mainYs.hanging
  && mainYs.wardrobe.y === mainYs.hanging.y && mainYs.wardrobe.vertical && mainYs.hanging.vertical,
  JSON.stringify(mainYs));

/* ================= 3. 场景模板：整墙排布跨跨对齐 ================= */
const sceneSizes = [[3600, 2700], [2400, 2700], [6000, 2700], [4200, 2700], [1800, 2700], [1200, 2700]];
bad = [];
SCENES.forEach((scn) => {
  sceneSizes.forEach(([W, H]) => {
    const bays = buildSceneBays(scn.id, W, H);
    if (!bays) return;
    /* 同「行」的柜体（y/h/留空一致）拼成整墙一排再审查 —— 跨与跨之间同样要对齐 */
    const rows = new Map();
    bays.forEach((b) => {
      const key = `${b.y}:${b.h}:${b.bottom || 0}:${b.top || 0}`;
      if (!rows.has(key)) rows.set(key, []);
      rows.get(key).push(b);
    });
    rows.forEach((list, key) => {
      const merged = [];
      list.forEach((b) => {
        const oh = b.h - (b.top || 0) - (b.bottom || 0);
        const cells = buildLayoutCells(b.w, oh, b.layout, { mat: 'cream', hinge: b.hinge });
        if (!cells) { bad.push(`${scn.name}@${W}: ${b.name} 布局生成失败`); return; }
        cells.forEach((c) => merged.push(normCell({ ...c, x: c.x + b.x })));
      });
      audit(merged, W, `${scn.name}@${W}[${key}]`).forEach((x) => bad.push(x));
    });
  });
});
ok(`5 个场景 × ${sceneSizes.length} 种墙宽（含奇数跨 / 小跨）：整墙同排把手同高同向 / 成对贴缝`, bad.length === 0, bad.slice(0, 4).join(' ; '));

/* 整面衣柜墙：顶柜 / 主门 跨跨同高；相邻两跨成对贴缝 */
const ww = buildSceneBays('wardrobe-wall', 3600, 2700);
const wwCells = [];
ww.forEach((b) => {
  const oh = b.h - b.bottom - (b.top || 0);
  buildLayoutCells(b.w, oh, b.layout, { hinge: b.hinge }).forEach((c) => wwCells.push(normCell({ ...c, x: c.x + b.x })));
});
const wwTop = wwCells.filter((c) => c.type === 'door' && c.y === 0);
const wwMain = wwCells.filter((c) => c.type === 'door' && c.y > 100);
ok('整面衣柜墙：所有顶柜门把手 y 完全一致',
  wwTop.length === 6 && new Set(wwTop.map((c) => Math.round(c.y + handleList(c)[0].y))).size === 1,
  JSON.stringify([...new Set(wwTop.map((c) => Math.round(c.y + handleList(c)[0].y)))]));
ok('整面衣柜墙：所有主门竖拉手 y 完全一致',
  wwMain.length === 5
  && new Set(wwMain.map((c) => Math.round(c.y + handleList(c)[0].y))).size === 1
  && wwMain.every((c) => handleList(c)[0].vertical),
  JSON.stringify(wwMain.map((c) => [Math.round(c.x), Math.round(c.y)])));

/* 电视柜：地柜两端抽屉、中间门成对；吊柜左右交替成对 */
const tw = buildSceneBays('tv-wall', 3600, 2700);
const twBase = tw.filter((b) => b.name === '地柜');
ok('满墙电视柜 6 跨：两端抽屉 + 中间 4 门（L/R 成对）',
  twBase.length === 6 && twBase[0].layout === 'drawer' && twBase[5].layout === 'drawer'
  && twBase.slice(1, 5).map((b) => b.hinge).join(',') === 'left,right,left,right',
  twBase.map((b) => b.layout + ':' + (b.hinge || '-')).join(' '));

const fails = log.filter((l) => l.startsWith('FAIL'));
log.forEach((l) => console.log(l));
console.log(`### ${fails.length ? 'FAIL' : 'OK'} total=${log.length} fail=${fails.length}`);
process.exit(fails.length ? 1 : 0);
