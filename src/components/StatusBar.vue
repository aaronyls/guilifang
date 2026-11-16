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
    <span>选中：{{ status.selName }}</span>
    <span class="info">{{ status.info }}</span>
    <span class="status-right">
      <span>面板 {{ status.boards }}</span>
      <span>板件 {{ status.pieces }} / 板材 {{ status.sheets }} 张</span>
      <span>投影面积 {{ status.area.toFixed(2) }} ㎡</span>
      <span v-if="status.clash.length" class="warn" :title="status.clash.map(c => c.a + ' ↔ ' + c.b).join('\n')">
        平面干涉 {{ status.clash.length }} 处
      </span>
      <span v-else-if="status.planSnap" class="snap">
        已吸附{{ status.planSnap.kind === 'wallStart' ? '墙起点' : (status.planSnap.kind === 'wallEnd' ? '墙末端' : '相邻柜体') }}
      </span>
      <span>视图 {{ store.viewMode.toUpperCase() }}</span>
      <span>缩放 {{ Math.round(store.zoom * 100) }}%</span>
    </span>
  </footer>
</template>

<style scoped>
.statusbar .warn { color: #b45309; font-weight: 600; }
.statusbar .snap { color: var(--primary, #2563eb); }
.statusbar {
  height: var(--statusbar-h);
  background: var(--panel);
  border-top: 1px solid var(--border);
  display: flex;
  align-items: center;
  padding: 0 14px;
  gap: 20px;
  font-size: 11px;
  color: var(--text-3);
  flex-shrink: 0;
  transition: background 0.25s;
}
.info { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.status-right { margin-left: auto; display: flex; gap: 16px; flex-shrink: 0; }
</style>
