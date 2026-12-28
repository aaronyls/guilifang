<script setup>
import { computed } from 'vue';
import { useDesignStore } from '../store/design.js';
import { TYPE_NAMES } from '../data/index.js';
import { bodyOf, plinthOf, shelfTypeOf, railsOf } from '../core/cabinet.js';
import { cabinetFootprintArea } from '../core/parts.js';

const store = useDesignStore();

const status = computed(() => {
  const wall = store.wall;
  const cb = store.curCabinet;
  const sel = store.selection;
  let selName = '墙面';
  let info = (wall.blocks.length || wall.cabinets.length) ? `${wall.blocks.length} 块 · ${wall.cabinets.length} 柜` : '画布为空';

  if (sel && sel.type === 'block') {
    const b = store.curBlock;
    selName = '预留块';
    info = b ? `${b.w} × ${b.h} mm` : '';
  } else if (sel && sel.type === 'cabinet' && cb) {
    const body = bodyOf(cb);
    const pl = plinthOf(cb, body.bottom);
    const styleName = (cb.specs && cb.specs.topStyle) === 'top' ? '顶盖侧' : '侧盖顶';
    selName = cb.name;
    const backMode = (cb.specs && cb.specs.backMode) === 'groove' ? '背板进槽' : '背板外盖';
    const railN = railsOf(cb).length;
    info = `外框 ${cb.w} × ${cb.h} × ${cb.d} mm ｜ 柜身 ${Math.round(body.oh)} mm ｜ 留空 顶 ${body.top} / 底 ${body.bottom}` +
      ` ｜ ${styleName}` + (pl.hasKick ? ` ｜ 脚线 ${pl.plinthH}(退 ${pl.plinthBack})` : (body.bottom > 0 ? ' ｜ 踢脚留空' : '')) +
      ` ｜ ${backMode}` + (railN ? ` ｜ 拉条 ${railN}` : '');
  } else if (sel && sel.type === 'board' && cb) {
    const c = cb.cells[sel.boardIndex];
    if (c) {
      const extra = c.type === 'door' ? (c.leaves === 2 ? ' · 双开' : (c.hinge === 'right' ? ' · 右开' : ' · 左开')) : '';
      const lbl = (cb.specs && cb.specs.labels && cb.specs.labels['cell:' + sel.boardIndex]) || '';
      selName = lbl || `${TYPE_NAMES[c.type]} ${sel.boardIndex + 1}`;
      info = `${c.w} × ${c.h} mm${extra}${c.hidden ? ' ｜ 已隐藏' : ''}`;
    }
  } else if (sel && sel.type === 'decor' && cb) {
    const d = (cb.decos || []).find((k) => k.did === sel.decorId);
    if (d) {
      selName = d.name || '陈设';
      const zone = d.y + d.h <= 0.5 ? '柜顶' : (d.y < 0 ? '贴面' : '柜内');
      info = `${d.w} × ${d.h} × ${d.d || 200} mm ｜ ${zone} ｜ x ${Math.round(d.x)} / y ${Math.round(d.y)}`;
    }
  } else if (sel && sel.type === 'panel' && cb) {
    const pn = (cb.panels || []).find((k) => k.pid === sel.pid);
    if (pn) {
      const lbl = (cb.specs && cb.specs.labels && cb.specs.labels['panel:' + pn.pid]) || '';
      selName = lbl || pn.name || '合并门板';
      info = `${Math.round(pn.w)} × ${Math.round(pn.h)} mm ｜ ${pn.leaves === 2 ? '双开' : (pn.hinge === 'right' ? '右开' : '左开')}`;
    }
  } else if (sel && sel.type === 'opening' && store.curOpening) {
    /* M18：门窗洞口 */
    const op = store.curOpening;
    selName = op.kind === 'window' ? '窗洞' : '门洞';
    info = `${Math.round(op.w)} × ${Math.round(op.h)} mm ｜ 距墙起点 ${Math.round(op.x)}` +
      (op.kind === 'door'
        ? ` ｜ ${op.hinge === 'right' ? '右开' : '左开'} · ${op.swing < 0 ? '背面开' : '正面开'}`
        : ` ｜ 窗台 ${Math.round(op.sill)} · 窗顶 ${Math.round(op.sill + op.h)}`);
  } else if (sel && sel.type === 'divider' && cb) {
    if (sel.dir === 'h') {
      const fixed = shelfTypeOf(cb, sel.pos) === 'fixed';
      selName = fixed ? '固定层板' : '活动层板';
      info = `位置 ${sel.pos} mm ｜ ${fixed ? '三合一 / 木销固定，不打排钻' : '32mm 排钻 · 每层 4 个层板销'}`;
    } else {
      selName = '中竖板';
      info = `位置 ${sel.pos} mm`;
    }
  }

  /* M18：墙面选中时带上墙厚（自定义墙厚在底栏一眼可见） */
  const aw = store.activeWall;
  if ((!sel || sel.type === 'wall') && aw) {
    info = `${info} ｜ 墙厚 ${Math.round(Number(aw.thickness) || 120)} mm`;
  }

  /* 投影面积：柜体投影到墙面所占的面积（重叠柜体按并集只算一次） */
  const area = cabinetFootprintArea(store.room);
  /* M9/T4.1：平面干涉（跨墙/跨面穿模）才提示，同墙同面压柜是正常做法 */
  const clash = (store.planInterferences || []).filter((x) => x.kind === 'crossFace');
  const planSnap = store.planSnap && store.planSnap.kind ? store.planSnap : null;
  const boards = wall.cabinets.reduce((a, c) => a + c.cells.length, 0);
  const bom = store.bom.summary;
  return { selName, info, area, boards, pieces: bom.pieces, sheets: bom.sheets, clash, planSnap };
});
</script>

<template>
  <footer class="statusbar">
    <span class="sel"><i class="live"></i>选中：<b>{{ status.selName }}</b></span>
    <span class="sep"></span>
    <span class="info">{{ status.info }}</span>
    <span class="status-right">
      <span>面板 <b>{{ status.boards }}</b></span>
      <span>板件 <b>{{ status.pieces }}</b> / 板材 <b>{{ status.sheets }}</b> 张</span>
      <span>投影面积 <b>{{ status.area.toFixed(2) }}</b> ㎡</span>
      <span v-if="status.clash.length" class="warn" :title="status.clash.map(c => c.a + ' ↔ ' + c.b).join('\n')">
        <i class="wdot"></i>平面干涉 {{ status.clash.length }} 处
      </span>
      <span v-else-if="status.planSnap" class="snap">
        已吸附{{ status.planSnap.kind === 'wallStart' ? '墙起点' : (status.planSnap.kind === 'wallEnd' ? '墙末端' : '相邻柜体') }}
      </span>
      <span class="vr"></span>
      <span>视图 {{ store.viewMode.toUpperCase() }}</span>
      <span>缩放 {{ Math.round(store.zoom * 100) }}%</span>
    </span>
  </footer>
</template>

<style scoped>
.statusbar {
  height: var(--statusbar-h);
  background: var(--panel);
  border-top: 1px solid var(--border);
  display: flex;
  align-items: center;
  padding: 0 14px;
  gap: 12px;
  font-size: 11px;
  color: var(--text-3);
  flex-shrink: 0;
  position: relative;
  z-index: 6;
  transition: background 0.25s;
}
.statusbar b {
  color: var(--text-2);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.sel { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.sel .live {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--success);
  box-shadow: 0 0 0 2px rgba(6, 118, 71, 0.14);
}
.sel b { color: var(--text); }
.sep { width: 1px; height: 11px; background: var(--border-strong); flex-shrink: 0; }
.info { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.status-right { margin-left: auto; display: flex; align-items: center; gap: 14px; flex-shrink: 0; }
.status-right > span { white-space: nowrap; }
.status-right .vr { width: 1px; height: 11px; background: var(--border-strong); }
.statusbar .warn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--warning);
  font-weight: 600;
}
.statusbar .wdot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--warning);
  animation: sbar-pulse 1.8s ease-in-out infinite;
}
@keyframes sbar-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.35; }
}
.statusbar .snap { color: var(--select); font-weight: 600; }
</style>
