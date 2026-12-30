/* =============================================================
 * 设计师方案包（R1 起 · M9/T4.2 升级为多墙体交付闭环）
 * 一键导出自包含、可打印的 HTML：
 *   平面布置图（空间关系）
 *   + 各墙面**按面拆分**的展开立面（side=±1 分开出图）
 *   + 柜体参数与分格明细（含旋转角 / 圆弧 R）
 *   + 3D 效果图
 *   + 材料粗估汇总
 * 定位：给专业设计师做工程图与精确报价的「沟通参考包」，
 * 报价只做粗估，页面内明确「最终以设计师报价为准」。
 * ============================================================= */
import {
  cabinetCellRows, downloadText, stamp,
  buildFloorplanExportSVG, buildWallFaceSVG, buildCounterCutoutSVG, buildUtilityPointsSVG,
  wallFaceViews, cabinetTagMap, planShapeText,
} from './exporters.js';
import { fixtureSchedule } from './fixtures.js';
import { buildBOM, cabinetFootprintArea, roomPlanFootprintArea } from './parts.js';
import { roomInterferences } from './planGeom.js';
import { BOARD_TYPES, boardUnitPrice } from '../data/prices.js';
import { prefs, fmtMoney } from './prefs.js';
import { UTILITY_WHERE_NAMES } from '../data/fixtures.js';
import { getThreeApi } from './sceneBridge.js';
import { CABICUBE_LOGO_URI as brandLogo } from '../brand/logo.js';

const esc = (v) => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/* 默认 CNY 保持与旧版一致的「¥ 1,234」格式；切换币种后按参考汇率换算 */
const money = (n) => (prefs.currency === 'CNY'
  ? '¥ ' + Math.round(Number(n) || 0).toLocaleString('zh-CN')
  : fmtMoney(n));

/* 单个柜体的参数行 + 分格明细（编号走全空间映射，与平面图/立面图一致） */
function cabinetTableRows(room, tags) {
  const walls = (room && room.walls) || [];
  const nameOf = (id) => {
    const w = walls.find((x) => x.id === id);
    return w ? (w.name || w.id) : '—';
  };
  return (room.cabinets || []).filter((c) => !c.hidden)
    .slice()
    .sort((a, b) => (tags.get(a.id) || '').localeCompare(tags.get(b.id) || '', 'zh', { numeric: true }))
    .map((cb) => {
      const sp = cb.specs || {};
      const cells = cabinetCellRows(cb);
      const types = {};
      cells.forEach((r) => { types[r.type] = (types[r.type] || 0) + 1; });
      const summary = Object.entries(types).map(([k, v]) => k + '×' + v).join('、') || '—';
      const side = Number(cb.side) < 0 ? '背面' : '正面';
      return {
        no: tags.get(cb.id) || 'G',
        name: cb.name || '',
        where: `${nameOf(cb.wallId)} · ${side}`,
        shape: planShapeText(cb),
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
  /* M27：报价计价方式（net 板件净面积 / projection 投影面积） */
  const pricingMode = store.pricingMode === 'projection' ? 'projection' : 'net';
  const isProjection = pricingMode === 'projection';

  const rooms = store.canvases.map((room, i) => {
    const tags = cabinetTagMap(room);
    const views = wallFaceViews(room);
    return {
      idx: i + 1,
      room,
      tags,
      plan: buildFloorplanExportSVG(room, { tags }),
      faces: views.map((v) => ({
        ...v,
        svg: buildWallFaceSVG(room, v, store.styleIdx, { ...(opts.sheet || {}), tags }),
      })),
      cabinets: cabinetTableRows(room, tags),
      /* M19：功能位与水电点位表 + 台面开孔图（与 store.scheduleOf / 3D 台面同源） */
      fx: (room.walls || []).flatMap((w) => fixtureSchedule(w, room.cabinets || []).rows),
      cutSheet: buildCounterCutoutSVG(room),
      pointsSheet: buildUtilityPointsSVG(room),
      pointsOn: (room.walls || []).some((w) => (w.points || []).length > 0),
      fxOn: (room.walls || []).some((w) => (w.counter && w.counter.on) || (w.fixtures || []).length),
      bom: buildBOM(room, { boardBody, boardDoor, boardPrices: store.boardPrices || {} }),
      proj: cabinetFootprintArea(room) || 0,
      planArea: roomPlanFootprintArea(room) || 0,
      /* T4.1：转角处两个直柜各占一块深度的重叠，交付时必须点名（设计方要按转角柜/收口处理） */
      clash: roomInterferences(room).filter((x) => x.kind === 'crossFace'),
      wallCount: (room.walls || []).length,
    };
  });

  /* 全方案汇总（所有空间合计）。
   * 投影面积 = 各墙面「柜体投影到墙面的面积」之和（同一面墙重叠按并集只算一次，
   * 不同墙分别并集后相加）；占地 = 平面 footprint 并集。
   * 板件净面积是展开用料口径，三者不能混用 —— 早期把净面积标成投影面积，
   * 出现过「墙 11㎡ 柜子却占 24㎡」的荒谬数字。 */
  const totals = rooms.reduce((a, r) => {
    const s = r.bom.summary || {};
    a.pieces += s.pieces || 0;
    a.sheets += s.sheets || 0;
    a.area += s.area || 0;
    a.proj += r.proj;
    a.plan += r.planArea;
    a.bandM += s.bandM || 0;
    a.material += (s.cost && s.cost.material) || 0;
    a.netTotal += (s.cost && s.cost.total) || 0;
    a.projTotal += (s.projection && s.projection.total) || 0;
    a.cabs += r.cabinets.length;
    a.walls += r.wallCount;
    a.faces += r.faces.length;
    a.fx += r.fx.length;
    a.cuts += (r.bom.cutouts || []).length;
    a.counter += (r.bom.counter && r.bom.counter.total) || 0;
    return a;
  }, { pieces: 0, sheets: 0, area: 0, proj: 0, plan: 0, bandM: 0, material: 0, netTotal: 0, projTotal: 0, total: 0,
    cabs: 0, walls: 0, faces: 0, fx: 0, cuts: 0, counter: 0 });
  /* M27：粗估价格跟随当前计价方式（净面积逐房合计 / 投影面积综合单价逐房合计） */
  totals.total = isProjection ? totals.projTotal : totals.netTotal;
  const r2 = (v) => Math.round(v * 100) / 100;
  totals.area = r2(totals.area);
  totals.proj = r2(totals.proj);
  totals.plan = r2(totals.plan);

  const bodyName = BOARD_TYPES[boardBody].name;
  const doorName = BOARD_TYPES[boardDoor].name;
  const bodyPrice = boardUnitPrice(boardBody, store.boardPrices);
  const doorPrice = boardUnitPrice(boardDoor, store.boardPrices);

  const today = new Date().toLocaleDateString('zh-CN');

  /* ---- HTML ---- */
  let h = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>柜立方 CabiCube · 设计方案包 - ${esc(store.wall.name)} - ${today}</title>
<style>
  :root { --ink:#26292f; --ink2:#5a6068; --line:#e2e5ea; --accent:#2563eb; }
  * { box-sizing: border-box; }
  body { font-family: "Microsoft YaHei","PingFang SC",Arial,sans-serif; color:var(--ink); margin:0; background:#f5f6f8; }
  .page { max-width: 1080px; margin: 0 auto; padding: 36px 40px 80px; background:#fff; min-height: 100vh; }
  h1 { font-size: 22px; margin: 0 0 4px; }
  .brandbar { display: flex; align-items: center; gap: 12px; margin-bottom: 6px; }
  .brandbar img { width: 42px; height: 42px; border-radius: 10px; object-fit: contain; border: 1px solid var(--line); background: #fff; }
  .brandbar .b-en { font-size: 11px; font-weight: 600; letter-spacing: 2px; color: var(--ink2); margin-left: 4px; }
  h2 { font-size: 17px; margin: 40px 0 12px; padding-bottom: 8px; border-bottom: 2px solid var(--ink); }
  h3 { font-size: 13.5px; margin: 22px 0 8px; color:#3a4048; }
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
  .hint { color: var(--ink2); font-size: 12px; margin: 6px 0 10px; }
  .nobreak { page-break-inside: avoid; }
  .toolbar { position: sticky; top: 0; background:#fff; border-bottom:1px solid var(--line); padding: 10px 0; margin-bottom: 24px; z-index: 10; }
  .toolbar button { background: var(--accent); color:#fff; border:0; border-radius:5px; padding: 8px 22px; font-size: 13px; cursor: pointer; }
  .toolbar .tip { color: var(--ink2); font-size: 12px; margin-left: 12px; }
  @media print {
    body { background: #fff; }
    .page { padding: 0; max-width: none; }
    .toolbar, .no-print { display: none !important; }
    h2 { page-break-after: avoid; }
    h3 { page-break-after: avoid; }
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

  <div class="brandbar">
    <img src="${brandLogo}" alt="柜立方 CabiCube" />
    <h1>柜立方 <span class="b-en">CabiCube</span> · 定制柜设计方案包</h1>
  </div>
  <div class="meta">
    方案：<b>${esc(store.wall.name)}</b> ｜ 导出日期：<b>${today}</b> ｜ 空间：<b>${rooms.length}</b> ｜ 墙面：<b>${totals.walls}</b> ｜ 展开立面：<b>${totals.faces}</b> ｜ 柜体：<b>${totals.cabs}</b>
  </div>

  <div class="sumgrid nobreak">
    <div class="sumcard"><div class="k">柜体总数</div><div class="v">${totals.cabs}</div></div>
    <div class="sumcard"><div class="k">投影面积（墙面）</div><div class="v">${totals.proj} ㎡</div></div>
    <div class="sumcard"><div class="k">占地（平面并集）</div><div class="v">${totals.plan} ㎡</div></div>
    <div class="sumcard"><div class="k">板件净面积</div><div class="v">${totals.area} ㎡</div></div>
    <div class="sumcard"><div class="k">板件数</div><div class="v">${totals.pieces}</div></div>
    <div class="sumcard"><div class="k">约需板材</div><div class="v">${totals.sheets} 张</div></div>
    <div class="sumcard"><div class="k">封边用量</div><div class="v">${totals.bandM} m</div></div>
    <div class="sumcard"><div class="k">板材类型</div><div class="v" style="font-size:14px">柜体 ${bodyName} ${fmtMoney(bodyPrice)}/㎡<br>柜门 ${doorName} ${fmtMoney(doorPrice)}/㎡</div></div>
    <div class="sumcard"><div class="k">粗估价格（${isProjection ? '按投影面积' : '按板件净面积'}）</div><div class="v">${money(totals.total)}</div></div>
    ${totals.fx ? `<div class="sumcard"><div class="k">功能位 / 台面孔</div><div class="v">${totals.fx} / ${totals.cuts}</div></div>
    <div class="sumcard"><div class="k">台面参考项</div><div class="v">${money(totals.counter)}</div></div>` : ''}
  </div>
  <div class="hint">投影面积 = 柜体投影到所在墙面的面积（同一面墙重叠只算一次，各墙分别并集后相加）；
    占地 = 平面轮廓并集（转角 / 旋转柜真实占的地面）。两者口径不同，不能互相比较。
    ${isProjection ? '预估报价按投影面积计价：投影面积 × 综合单价（由所选柜体 / 柜门板材单价折算，含封边 / 五金 / 人工 / 利润）。' : '预估报价按板件净面积计价：材料成本（板材 + 封边 + 五金）× 综合系数。'}</div>
`;

  /* 每个空间：平面图 + 柜体参数 + 分格明细 + 各墙面展开立面 */
  rooms.forEach((r) => {
    const sizeTxt = (r.room.walls || []).map((w) => `${esc(w.name || w.id)} ${Math.round(w.length)}`).join(' ／ ');
    h += `<h2>空间 ${r.idx} · ${esc(r.room.name)}（${r.wallCount} 面墙 · ${r.cabinets.length} 组柜）</h2>
    <div class="hint">墙长（输入长度）：${sizeTxt} mm　｜　投影 ${r.proj} ㎡　｜　占地 ${r.planArea} ㎡</div>
    <h3>平面布置图</h3>
    <div class="sheet nobreak">${r.plan}</div>`;

    /* P1 / M25：水电点位图（墙面立面展开 + 点位表；不依赖柜体，放在空房间早退之前） */
    if (r.pointsOn) {
      h += `<h3>水电点位图</h3><div class="sheet nobreak" data-role="utility-points">${r.pointsSheet}</div>`;
    }

    if (!r.cabinets.length) {
      h += `<p style="color:var(--ink2);font-size:12.5px">该空间暂无柜体。</p>`;
      return;
    }

    if (r.clash.length) {
      const list = r.clash.map((c) => `${r.tags.get(c.a) || c.a} ↔ ${r.tags.get(c.b) || c.b}（${c.area} ㎡）`).join('、');
      h += `<div class="note">⚠️ 检测到 <b>${r.clash.length}</b> 处柜体平面重叠：${esc(list)}。
        常见于转角两侧各放直柜（双方都占满了转角那块深度）—— 需改用转角柜、缩短一侧柜深或现场收口处理。</div>`;
    }

    h += `<h3>柜体参数清单</h3>
    <table>
      <tr><th>编号</th><th>名称</th><th>所在墙面</th><th>平面轮廓</th><th>沿墙 x</th><th>宽×高×深</th><th>柜身</th><th>留空</th><th>收口</th><th>板厚</th><th>背板</th><th>格配置</th></tr>`;
    r.cabinets.forEach((row) => {
      h += `<tr><td><span class="tag">${esc(row.no)}</span></td><td>${esc(row.name)}</td>
        <td>${esc(row.where)}</td><td>${esc(row.shape)}</td>
        <td class="num">${row.pos}</td><td class="num">${esc(row.size)}</td><td>${esc(row.body)}</td>
        <td>${esc(row.gap)}</td><td>${esc(row.seal)}</td><td>${esc(row.thick)}</td><td>${esc(row.back)}</td><td>${esc(row.summary)}</td></tr>`;
    });
    h += `</table>`;

    h += `<h3>分格净尺寸明细（编号对应各立面图）</h3>
    <table>
      <tr><th>柜编号</th><th>格号</th><th>类型</th><th>净宽</th><th>净高</th><th>材质</th></tr>`;
    r.cabinets.forEach((row) => {
      row.cells.forEach((cell, j) => {
        h += `<tr><td>${esc(row.no)}</td><td class="num">${j + 1}</td><td>${esc(cell.type)}</td>
          <td class="num">${cell.netW}</td><td class="num">${cell.netH}</td><td>${esc(cell.mat)}</td></tr>`;
      });
    });
    h += `</table>`;

    /* M19 / T10：功能位与水电点位表 + 台面开孔图 */
    if (r.fxOn) {
      h += `<h3>功能位与水电点位表（共 ${r.fx.length} 处）</h3>`;
      if (!r.fx.length) {
        h += `<p style="color:var(--ink2);font-size:12.5px">已开启台面，暂无功能位。</p>`;
      } else {
        h += `<table data-role="fixture-schedule">
          <tr><th>编号</th><th>功能件</th><th>所在墙</th><th>距墙左</th><th>下沿离地</th><th>面板尺寸</th><th>机体 W×H×D</th><th>台面开孔</th><th>净空要求</th><th>水电点位</th><th>备注</th></tr>`;
        r.fx.forEach((f) => {
          const pts = f.utilities.map((u) => `${u.no} ${u.name} 离地 ${u.h}（${UTILITY_WHERE_NAMES[u.where] || u.where}）`).join('；') || '—';
          h += `<tr><td><span class="tag">${esc(f.no)}</span></td><td>${esc(f.name)}</td><td>${esc(f.wallName)}</td>
            <td class="num">${f.x}</td><td class="num">${f.bottom}</td><td class="num">${esc(f.panel)}</td>
            <td class="num">${esc(f.body)}</td><td class="num">${esc(f.cut)}</td><td>${esc(f.niche)}</td>
            <td>${esc(pts)}</td><td>${esc(f.note)}</td></tr>`;
        });
        h += `</table>`;
        h += `<div class="hint">点位高度为离地 mm，位置口径：${esc(Object.values(UTILITY_WHERE_NAMES).join(' / '))}。
          水电点位仅供与设计师/水电工沟通，最终以现场定位与厂家安装说明为准。</div>`;
      }
      h += `<h3>台面开孔图（俯视）</h3><div class="sheet nobreak">${r.cutSheet}</div>`;
      if (r.bom.counter && r.bom.counter.items.length) {
        h += `<table data-role="counter-reference"><tr><th>参考项</th><th>数量</th><th>单位</th><th>单价</th><th>金额</th><th>说明</th></tr>`;
        r.bom.counter.items.forEach((it) => {
          h += `<tr><td>${esc(it.label)}</td><td class="num">${it.qty}</td><td>${esc(it.unit)}</td>
            <td class="num">${money(it.price)}</td><td class="num">${money(it.amount)}</td><td>${esc(it.note)}</td></tr>`;
        });
        const roomQuote = isProjection
          ? ((r.bom.summary.projection && r.bom.summary.projection.total) || 0)
          : ((r.bom.summary.cost && r.bom.summary.cost.total) || 0);
        h += `</table><div class="hint">台面 / 挡水 / 开孔加工费为<b>参考项</b>，不计入上方${isProjection ? '' : '板材'}粗估价格（${money(roomQuote)}），最终以台面厂报价为准。</div>`;
      }
    }

    /* 各墙面展开立面：一面墙可能有正 / 背两面，分开出图 */
    h += `<h3>各墙面展开立面（共 ${r.faces.length} 张）</h3>`;
    h += `<div class="hint">正面 = 墙的内法线侧（side +1）；背面 = 墙的另一侧（side −1）。
      两面共用同一沿墙坐标原点（x 从左端起算），尺寸可对照平面图核对。</div>`;
    if (!r.faces.length) h += `<p style="color:var(--ink2);font-size:12.5px">该空间暂无立面。</p>`;
    r.faces.forEach((f) => {
      const ww = f.wall.w, hh = f.wall.h;
      h += `<h3>${esc(f.wallName)} · ${f.side < 0 ? '背面（墙另一侧）' : '正面（室内侧）'} — ${ww} × ${hh} mm · ${f.cabinets.length} 组柜</h3>
      <div class="sheet nobreak">${f.svg}</div>`;
    });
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
