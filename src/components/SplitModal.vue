<script setup>
import { computed, watch, ref } from 'vue';
import { useDesignStore } from '../store/design.js';

const store = useDesignStore();
const count = ref(2);

const visible = computed({
  get: () => store.split.visible,
  set: (v) => { if (!v) store.closeSplit(); },
});

const axisName = computed(() => (store.split.axis === 'h' ? '横向（层板）' : '纵向（中竖板）'));

const target = computed(() => {
  if (store.split.scope === 'cell') {
    const cb = store.curCabinet;
    const c = cb ? cb.cells[store.split.cellIndex] : null;
    return c ? `选中单元格 ${Math.round(c.w)} × ${Math.round(c.h)} mm` : '选中单元格';
  }
  const cb = store.curCabinet;
  return cb ? `整个柜体 ${Math.round(cb.w)} × ${Math.round(cb.h)} mm` : '整个柜体';
});

const partSize = computed(() => {
  const n = Math.max(2, Math.round(Number(count.value) || 2));
  let len = 0;
  const cb = store.curCabinet;
  if (cb) {
    if (store.split.scope === 'cell') {
      const c = cb.cells[store.split.cellIndex];
      len = c ? (store.split.axis === 'h' ? c.h : c.w) : 0;
    } else {
      len = store.split.axis === 'h' ? cb.h : cb.w;
    }
  }
  return Math.round(len / n);
});

watch(visible, (v) => {
  if (v) count.value = store.split.count || 2;
}, { immediate: true });

function confirm() {
  store.applySplit(count.value);
}
</script>

<template>
  <el-dialog v-model="visible" title="分层设置" width="380px" :close-on-click-modal="false" append-to-body>
    <div class="axis-tip">
      <span class="badge">{{ store.split.axis === 'h' ? '横' : '纵' }}</span>
      沿{{ axisName }}方向等分
    </div>

    <div class="field">
      <label>分层数量<span class="unit">份</span></label>
      <div class="count-row">
        <el-input-number v-model="count" :min="2" :max="20" :step="1" controls-position="right" style="width: 120px" />
        <div class="quick">
          <button v-for="n in [2, 3, 4, 5]" :key="n" :class="{ on: count === n }" @click="count = n">{{ n }} 份</button>
        </div>
      </div>
    </div>

    <div class="summary">
      <div class="line"><span>作用范围</span><b>{{ target }}</b></div>
      <div class="line"><span>每份尺寸</span><b>{{ partSize }} mm</b></div>
    </div>

    <template #footer>
      <el-button @click="store.closeSplit()">取消</el-button>
      <el-button type="primary" @click="confirm">确定分层</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.axis-tip {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--text-2);
  margin-bottom: 14px;
}
.badge {
  width: 20px;
  height: 20px;
  border-radius: 5px;
  background: var(--primary);
  color: var(--on-primary);
  font-size: 11px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.field { margin-bottom: 14px; }
.field label { display: block; font-size: 12px; color: var(--text-2); margin-bottom: 6px; }
.field label .unit { float: right; color: var(--text-3); font-weight: 400; }
.count-row { display: flex; align-items: center; gap: 10px; }
.quick { display: flex; gap: 4px; }
.quick button {
  height: 26px;
  padding: 0 9px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-strong);
  background: var(--input-bg);
  color: var(--text-2);
  font-size: 11px;
  cursor: pointer;
}
.quick button.on { border-color: var(--primary); color: var(--primary); background: var(--active-bg); }
.summary {
  background: var(--bg);
  border-radius: 7px;
  padding: 8px 10px;
  margin-bottom: 10px;
}
.summary .line { display: flex; justify-content: space-between; font-size: 12px; color: var(--text-2); padding: 2px 0; }
.summary .line b { color: var(--text); font-weight: 600; }
.hintbox { font-size: 11px; color: var(--text-3); line-height: 1.65; }
</style>
