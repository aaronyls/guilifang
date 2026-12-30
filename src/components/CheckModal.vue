<script setup>
import { computed } from 'vue';
import { ElMessage } from 'element-plus';
import { useDesignStore } from '../store/design.js';

const store = useDesignStore();
const visible = computed({
  get: () => !!store.checkVisible,
  set: (v) => { store.checkVisible = !!v; },
});
const report = computed(() => store.checkReport || { issues: [], summary: { warn: 0, tip: 0, total: 0 } });

/* 点一条提醒 → 选中对应柜体 / 格子 / 跨格门板，并回到平面图 */
function goto(it) {
  /* M19：功能位类提醒直接选中功能位（不落在某个柜体上） */
  if (it.fixtureId) {
    if (store.viewMode !== '2d') store.viewMode = '2d';
    store.setSelection({ type: 'fixture', wallId: it.wallId, id: it.fixtureId });
    store.checkVisible = false;
    return;
  }
  /* P1：台面类提醒（开孔边距 / 台面高度）没有具体功能位 → 选中所在墙面 */
  if (it.wallId && !it.cabId && it.rule && it.rule.startsWith('fx-counter')) {
    if (store.viewMode !== '2d') store.viewMode = '2d';
    store.setSelection({ type: 'wall', wallId: it.wallId });
    store.checkVisible = false;
    return;
  }
  const sel = it.cellIndex != null
    ? { type: 'board', id: it.cabId, boardIndex: it.cellIndex }
    : (it.pid ? { type: 'panel', id: it.cabId, pid: it.pid } : { type: 'cabinet', id: it.cabId });
  if (store.viewMode !== '2d') store.viewMode = '2d';
  store.setSelection(sel);
  store.checkVisible = false;
}

/* P1：自动调整 —— 把宿主柜宽 / 高 / 深对齐到功能位的标准模数（不关闭弹窗，改完立刻看结果） */
function autoFix(it) {
  const res = store.autoFitFixture(it.wallId, it.fixtureId);
  if (res && res.changed) {
    store.setSelection({ type: 'fixture', wallId: it.wallId, id: it.fixtureId });
    ElMessage.success(res.notes.length ? '已对齐模数：' + res.notes.join('；') : '已对齐模数');
  } else {
    ElMessage.info('当前尺寸已符合，无需调整');
  }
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
          <span v-if="it.fix === 'fixture'" class="ck-fix" data-role="check-autofix" @click.stop="autoFix(it)">自动调整</span>
          <span v-else class="ck-go">定位 →</span>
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
  flex-wrap: wrap;
  gap: 10px;
  padding: 11px 14px;
  border-radius: 10px;
  background: var(--warning-soft);
  border: 1px solid rgba(181, 71, 8, 0.16);
  color: var(--text);
  font-size: 12.5px;
  font-weight: 500;
  margin-bottom: 12px;
}
.ck-sum.ok {
  background: var(--success-soft);
  border-color: rgba(6, 118, 71, 0.16);
  color: var(--success);
}
.ck-sum b { font-size: 15px; color: var(--warning); font-weight: 700; }
.ck-sum.ok b { color: var(--success); }
.ck-sum .lv { font-size: 10.5px; padding: 2px 9px; border-radius: var(--radius-pill); font-weight: 600; }
.ck-sum .lv.warn { background: #FDE3C8; color: #9A4A06; }
.ck-sum .lv.tip { background: var(--select-soft); color: var(--select); }
:global(:root[data-theme='dark']) .ck-sum .lv.warn { background: #46311A; color: #F3B36A; }
.ck-list { display: flex; flex-direction: column; gap: 7px; }
.ck-item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
  padding: 9px 11px;
  border: 1px solid var(--border);
  border-left-width: 3px;
  border-radius: 9px;
  background: var(--input-bg);
  cursor: pointer;
  text-align: left;
  transition: border-color var(--dur-1) var(--ease), background var(--dur-1) var(--ease),
    box-shadow var(--dur-1) var(--ease), transform var(--dur-1) var(--ease);
}
.ck-item:hover {
  border-color: var(--ink-300);
  background: var(--panel);
  box-shadow: 0 4px 12px -5px rgba(16, 24, 40, 0.18);
  transform: translateX(1px);
}
.ck-item.warn { border-left-color: #D97706; }
.ck-item.tip { border-left-color: var(--select); }
.ck-lv {
  flex: 0 0 auto;
  margin-top: 1px;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.02em;
}
.ck-item.warn .ck-lv { background: #FDE3C8; color: #9A4A06; }
.ck-item.tip .ck-lv { background: var(--select-soft); color: var(--select); }
:global(:root[data-theme='dark']) .ck-item.warn .ck-lv { background: #46311A; color: #F3B36A; }
.ck-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.ck-head { display: flex; align-items: baseline; gap: 6px; }
.ck-head b { font-size: 12.5px; color: var(--text); font-weight: 600; }
.ck-head em { font-style: normal; font-size: 10.5px; color: var(--text-3); }
.ck-msg { font-size: 11.5px; line-height: 1.5; color: var(--text-2); }
.ck-go {
  flex: 0 0 auto;
  font-size: 10.5px;
  color: var(--text-3);
  white-space: nowrap;
  line-height: 1.5;
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--border);
  transition: color var(--dur-1) var(--ease), border-color var(--dur-1) var(--ease),
    background var(--dur-1) var(--ease);
}
.ck-item:hover .ck-go { color: var(--accent); border-color: var(--accent); background: var(--accent-soft); }
.ck-fix {
  flex: 0 0 auto;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--accent);
  white-space: nowrap;
  line-height: 1.5;
  padding: 2px 9px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--accent);
  background: var(--accent-soft);
  transition: background var(--dur-1) var(--ease), color var(--dur-1) var(--ease);
}
.ck-fix:hover { background: var(--accent); color: #fff; }
.ck-foot {
  margin: 12px 0 0;
  padding: 9px 11px;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: var(--surface-2);
  font-size: 11px;
  line-height: 1.65;
  color: var(--text-3);
}
</style>
