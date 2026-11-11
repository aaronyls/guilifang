/* =============================================================
 * 设计师方案包（R1 · 交付闭环）
 * 一键导出自包含、可打印的 HTML：带标注立面图（矢量） +
 * 每柜参数与分格明细 + 3D 效果图 + 材料粗估汇总。
 * 定位：给专业设计师做工程图与精确报价的「沟通参考包」，
 * 报价只做粗估，页面内明确「最终以设计师报价为准」。
 * ============================================================= */
import { buildDesignSheetSVG, cabinetCellRows, downloadText, stamp } from './exporters.js';
import { buildBOM, cabinetFootprintArea } from './parts.js';
import { BOARD_TYPES } from '../data/prices.js';
import { getThreeApi } from './sceneBridge.js';

const esc = (v) => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const money = (n) => '¥ ' + Math.round(Number(n) || 0).toLocaleString('zh-CN');

/* 单个柜体的参数行 + 分格明细 */
function cabinetTableRows(wall) {
  const vis = wall.cabinets.filter((c) => !c.hidden);
  return vis.map((cb, i) => {
    const sp = cb.specs || {};
    const cells = cabinetCellRows(cb);
    const types = {};
    cells.forEach((r) => { types[r.type] = (types[r.type] || 0) + 1; });
    const summary = Object.entries(types).map(([k, v]) => k + '×' + v).join('、') || '—';
    return {
      no: 'G' + (i + 1),
      name: cb.name || '',
      pos: Math.round(cb.x),
      size: `${Math.round(cb.w)}×${Math.round(cb.h)}×${Math.round(cb.d || 600)}`,
      body: `柜身 ${Math.round(cb.h - (sp.top || 0) - (sp.bottom || 0))} mm`,
      gap: `顶 ${Math.round(sp.top || 0)} / 底 ${Math.round(sp.bottom || 0)}`,
      seal: [sp.fillL ? '左封' : '', sp.fillR ? '右封' : '', (sp.top || 0) > 0 ? '顶封' : ''].filter(Boolean).join('、') || '—',
      thick: (sp.thick || 18) + 'mm',
      back: sp.back || '—',
      cells,
      summary,
    };
  });
}

/* 3D 效果图截图。
 * 3D 画布按需挂载（viewMode==='3d' 才存在），2D 模式下导出时场景还没建：
 * 临时切到 3D → 等场景就绪且模型不再加载 → 截图 → 切回原视图。 */
async function captureShot(store, scale) {
  let api = getThreeApi();
  if (api && api.capture) return api.capture(scale);

  const prev = store.viewMode;
  try {
    store.viewMode = '3d';
    const t0 = Date.now();
    while (Date.now() - t0 < 15000) {
      await new Promise((r) => setTimeout(r, 200));
      api = getThreeApi();
      if (!(api && api.capture)) continue;
      /* 模型按需懒加载：等加载队列清空再截，避免拍到半成品 */
      const st = (typeof window !== 'undefined' && window.__decorModelState) ? window.__decorModelState() : null;
      const loading = st && Object.values(st).some((v) => v && v.state === 'loading');
      if (loading) continue;
      await new Promise((r) => setTimeout(r, 350)); /* 留一帧给异步就位替换 */
      return api.capture(scale);
    }
    return api && api.capture ? api.capture(scale) : null;
  } finally {
    store.viewMode = prev;
  }
}

/* 组装方案包 HTML */
export async function buildDesignerPackHTML(store, opts = {}) {
  /* 3D 效果图：当前画布（2D 模式下会临时挂载 3D 场景） */
  const shot = await captureShot(store, opts.scale || 2);
  const shotWallName = store.wall && store.wall.name;

  const boardBody = BOARD_TYPES[store.boardBody] ? store.boardBody : 'particle';
  const boardDoor = BOARD_TYPES[store.boardDoor] ? store.boardDoor : 'particle';

  const canvases = store.canvases.map((wall, i) => ({
    idx: i + 1,
    wall,
    sheet: buildDesignSheetSVG(wall, store.styleIdx, opts.sheet || {}),
    cabinets: cabinetTableRows(wall),
    bom: buildBOM(wall, { boardBody, boardDoor }),
  }));

  /* 全方案汇总（所有画布合计）。
   * 投影面积 = 各墙面「柜体投影到墙面的面积」之和（重叠柜体按并集只算一次），
   * 板件净面积是展开用料口径，两者不能混用 —— 早期把净面积标成投影面积，
   * 出现过「墙 11㎡ 柜子却占 24㎡」的荒谬数字。 */
  const totals = canvases.reduce((a, c) => {
    const s = c.bom.summary || {};
    a.pieces += s.pieces || 0;
    a.sheets += s.sheets || 0;
    a.area += s.area || 0;
    a.proj += cabinetFootprintArea(c.wall) || 0;
    a.bandM += s.bandM || 0;
    a.material += (s.cost && s.cost.material) || 0;
    a.total += (s.cost && s.cost.total) || 0;
    a.cabs += c.cabinets.length;
    return a;
  }, { pieces: 0, sheets: 0, area: 0, proj: 0, bandM: 0, material: 0, total: 0, cabs: 0 });
  totals.area = Math.round(totals.area * 100) / 100;
  totals.proj = Math.round(totals.proj * 100) / 100;

  const bodyName = BOARD_TYPES[boardBody].name;
  const doorName = BOARD_TYPES[boardDoor].name;

  const today = new Date().toLocaleDateString('zh-CN');

  /* ---- HTML ---- */
  let h = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>柜立方 · 设计方案包 - ${esc(store.wall.name)} - ${today}</title>
<style>
  :root { --ink:#26292f; --ink2:#5a6068; --line:#e2e5ea; --accent:#2563eb; }
  * { box-sizing: border-box; }
  body { font-family: "Microsoft YaHei","PingFang SC",Arial,sans-serif; color:var(--ink); margin:0; background:#f5f6f8; }
  .page { max-width: 1080px; margin: 0 auto; padding: 36px 40px 80px; background:#fff; min-height: 100vh; }
  h1 { font-size: 22px; margin: 0 0 4px; }
  h2 { font-size: 17px; margin: 40px 0 12px; padding-bottom: 8px; border-bottom: 2px solid var(--ink); }
  h3 { font-size: 14px; margin: 22px 0 8px; }
  .meta { color: var(--ink2); font-size: 12.5px; margin-bottom: 22px; }
  .meta b { color: var(--ink); }
  .sheet { border: 1px solid var(--line); padding: 10px; overflow-x: auto; background: #fff; }
  .sheet svg { max-width: 100%; height: auto; display: block; }
  table { border-collapse: collapse; width: 100%; font-size: 12.5px; margin: 10px 0 18px; }
  th, td { border: 1px solid var(--line); padding: 6px 9px; text-align: left; vertical-align: top; }
  th { background: #f0f2f6; font-weight: 600; white-space: nowrap; }
  td.num { text-align: right; white-space: nowrap; }
  .tag { display:inline-block; background: var(--accent); color:#fff; border-radius:3px; padding:1px 7px; font-size:11px; font-weight:600; }
  .sumgrid { display:grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin: 14px 0; }
  .sumcard { border: 1px solid var(--line); border-radius: 6px; padding: 10px 14px; }
  .sumcard .k { font-size: 11.5px; color: var(--ink2); }
  .sumcard .v { font-size: 17px; font-weight: 700; margin-top: 2px; }
  .shot { max-width: 100%; border: 1px solid var(--line); }
  .note { background:#fff8e6; border:1px solid #ead9a8; border-radius:6px; padding:10px 14px; font-size:12.5px; color:#7a5c00; margin: 18px 0; }
  .nobreak { page-break-inside: avoid; }
  .toolbar { position: sticky; top: 0; background:#fff; border-bottom:1px solid var(--line); padding: 10px 0; margin-bottom: 24px; z-index: 10; }
  .toolbar button { background: var(--accent); color:#fff; border:0; border-radius:5px; padding: 8px 22px; font-size: 13px; cursor: pointer; }
  .toolbar .tip { color: var(--ink2); font-size: 12px; margin-left: 12px; }
  @media print {
    body { background: #fff; }
    .page { padding: 0; max-width: none; }
    .toolbar, .no-print { display: none !important; }
    h2 { page-break-after: avoid; }
    .sheet { page-break-inside: avoid; }
  }
</style>
</head>
<body>
<div class="page">
  <div class="toolbar no-print">
    <button onclick="window.print()">打印 / 另存为 PDF</button>
    <span class="tip">把本文件直接发给设计师即可，亦可打印成纸质方案</span>
  </div>

  <h1>柜立方 · 定制柜设计方案包</h1>
  <div class="meta">
    方案：<b>${esc(store.wall.name)}</b> ｜ 导出日期：<b>${today}</b> ｜ 墙面数：<b>${canvases.length}</b> ｜ 柜体总数：<b>${totals.cabs}</b>
  </div>

  <div class="sumgrid nobreak">
    <div class="sumcard"><div class="k">柜体总数</div><div class="v">${totals.cabs}</div></div>
    <div class="sumcard"><div class="k">投影面积</div><div class="v">${totals.proj} ㎡</div></div>
    <div class="sumcard"><div class="k">板件净面积</div><div class="v">${totals.area} ㎡</div></div>
    <div class="sumcard"><div class="k">板件数</div><div class="v">${totals.pieces}</div></div>
    <div class="sumcard"><div class="k">约需板材</div><div class="v">${totals.sheets} 张</div></div>
    <div class="sumcard"><div class="k">封边用量</div><div class="v">${totals.bandM} m</div></div>
    <div class="sumcard"><div class="k">板材类型</div><div class="v" style="font-size:14px">柜体 ${bodyName}<br>柜门 ${doorName}</div></div>
    <div class="sumcard"><div class="k">粗估价格</div><div class="v">${money(totals.total)}</div></div>
  </div>
`;

  /* 每面墙：标注立面图 + 柜体参数 + 分格明细 */
  canvases.forEach((c) => {
    const w = c.wall;
    h += `<h2>墙面 ${c.idx} · ${esc(w.name)}（${w.w} × ${w.h} mm）</h2>
    <div class="sheet nobreak">${c.sheet}</div>`;

    if (!c.cabinets.length) {
      h += `<p style="color:var(--ink2);font-size:12.5px">该墙面暂无柜体。</p>`;
      return;
    }

    h += `<h3>柜体参数清单</h3>
    <table>
      <tr><th>编号</th><th>名称</th><th>位置 x</th><th>宽×高×深</th><th>柜身</th><th>留空</th><th>收口</th><th>板厚</th><th>背板</th><th>格配置</th></tr>`;
    c.cabinets.forEach((r) => {
      h += `<tr><td><span class="tag">${esc(r.no)}</span></td><td>${esc(r.name)}</td>
        <td class="num">${r.pos}</td><td class="num">${r.size}</td><td>${esc(r.body)}</td>
        <td>${esc(r.gap)}</td><td>${esc(r.seal)}</td><td>${esc(r.thick)}</td><td>${esc(r.back)}</td><td>${esc(r.summary)}</td></tr>`;
    });
    h += `</table>`;

    h += `<h3>分格净尺寸明细（编号对应立面图）</h3>
    <table>
      <tr><th>柜编号</th><th>格号</th><th>类型</th><th>净宽</th><th>净高</th><th>材质</th></tr>`;
    c.cabinets.forEach((r) => {
      r.cells.forEach((cell, j) => {
        h += `<tr><td>${esc(r.no)}</td><td class="num">${j + 1}</td><td>${esc(cell.type)}</td>
          <td class="num">${cell.netW}</td><td class="num">${cell.netH}</td><td>${esc(cell.mat)}</td></tr>`;
      });
    });
    h += `</table>`;
  });

  /* 3D 效果图（当前墙面） */
  h += `<h2>3D 效果图${shotWallName ? ' · ' + esc(shotWallName) : ''}</h2>`;
  if (shot) {
    h += `<img class="shot nobreak" src="${shot}" alt="3D 效果图">`;
  } else {
    h += `<div class="note">未捕获到 3D 效果图 —— 请先切到 3D 视图（等待模型加载完成）后重新导出。</div>`;
  }

  h += `
</div>
</body>
</html>`;

  return { html: h, filename: `柜立方-设计方案包-${stamp()}.html` };
}

/* 生成并下载 */
export async function downloadDesignerPack(store, opts = {}) {
  const { html, filename } = await buildDesignerPackHTML(store, opts);
  downloadText(html, filename, 'text/html;charset=utf-8');
  return filename;
}
