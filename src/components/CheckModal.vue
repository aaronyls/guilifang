<script setup>
import { computed } from 'vue';
import { useDesignStore } from '../store/design.js';

const store = useDesignStore();
const visible = computed({
  get: () => !!store.checkVisible,
  set: (v) => { store.checkVisible = !!v; },
});
const report = computed(() => store.checkReport || { issues: [], summary: { warn: 0, tip: 0, total: 0 } });

/* 点一条提醒 → 选中对应柜体 / 格子 / 跨格门板，并回到平面图 */
function goto(it) {
  const sel = it.cellIndex != null
    ? { type: 'board', id: it.cabId, boardIndex: it.cellIndex }
    : (it.pid ? { type: 'panel', id: it.cabId, pid: it.pid } : { type: 'cabinet', id: it.cabId });
  if (store.viewMode !== '2d') store.viewMode = '2d';
  store.setSelection(sel);
  store.checkVisible = false;
}
</script>

<template>
  <el-dialog v-model="visible" title="方案体检" width="640px" append-to-body top="8vh" class="check-dlg">
    <div class="ck">
      <div class="ck-sum" :class="{ ok: report.summary.total === 0 }">
        <template v-if="report.summary.total === 0">✓ 未发现明显问题：尺寸与摆放都在常规范围内。</template>
        <template v-else>
          共 <b>{{ report.summary.total }}</b> 项提醒：
          <span class="lv warn">警告 {{ report.summary.warn }}</span>
          <span class="lv tip">建议 {{ report.summary.tip }}</span>
        </template>
      </div>
      <div v-if="report.summary.total" class="ck-list">
        <button v-for="it in report.issues" :key="it.key" class="ck-item" :class="it.level"
          :data-rule="it.rule" @click="goto(it)">
          <span class="ck-lv">{{ it.level === 'warn' ? '警告' : '建议' }}</span>
          <span class="ck-body">
            <span class="ck-head"><b>{{ it.cabName }}</b><em>{{ it.ruleName }}</em></span>
            <span class="ck-msg">{{ it.message }}</span>
          </span>
          <span class="ck-go">定位 →</span>
        </button>
      </div>
      <p class="ck-foot">体检只做提醒，不会自动改你的方案；点任意一条会选中对应柜体 / 格子。挂衣净高按图层名（如「挂衣区」「长衣区」「短衣区」）识别。</p>
    </div>
    <template #footer>
      <el-button type="primary" @click="visible = false">知道了</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.ck { max-height: 62vh; overflow-y: auto; padding-right: 4px; }
.ck-sum {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: var(--radius);
  background: var(--warning-bg, #fff7e6);
  color: var(--text);
  font-size: 12.5px;
  margin-bottom: 10px;
}
.ck-sum.ok { background: var(--success-bg, #edf8f0); }
.ck-sum b { font-size: 14px; color: #b45309; }
.ck-sum .lv { font-size: 11px; padding: 1px 8px; border-radius: 9px; font-weight: 600; }
.ck-sum .lv.warn { background: #fde8d0; color: #b45309; }
.ck-sum .lv.tip { background: #e3eefb; color: #2563eb; }
.ck-list { display: flex; flex-direction: column; gap: 6px; }
.ck-item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-left-width: 3px;
  border-radius: var(--radius-sm);
  background: var(--input-bg);
  cursor: pointer;
  text-align: left;
  transition: 0.15s;
}
.ck-item:hover { border-color: var(--primary); background: var(--active-bg); }
.ck-item.warn { border-left-color: #d97706; }
.ck-item.tip { border-left-color: #3b82f6; }
.ck-lv {
  flex: 0 0 auto;
  margin-top: 1px;
  padding: 1px 7px;
  border-radius: 8px;
  font-size: 10.5px;
  font-weight: 600;
}
.ck-item.warn .ck-lv { background: #fde8d0; color: #b45309; }
.ck-item.tip .ck-lv { background: #e3eefb; color: #2563eb; }
.ck-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.ck-head { display: flex; align-items: baseline; gap: 6px; }
.ck-head b { font-size: 12px; color: var(--text); }
.ck-head em { font-style: normal; font-size: 10.5px; color: var(--text-3); }
.ck-msg { font-size: 11.5px; line-height: 1.5; color: var(--text-2); }
.ck-go { flex: 0 0 auto; font-size: 11px; color: var(--primary); white-space: nowrap; line-height: 1.5; }
.ck-foot { margin: 10px 0 0; font-size: 11px; line-height: 1.6; color: var(--text-3); }
</style>
