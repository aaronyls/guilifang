<script setup>
import { ref, computed, watch } from 'vue';
import { useDesignStore } from '../store/design.js';
import DimInput from './DimInput.vue';

const store = useDesignStore();

const visible = computed({
  get: () => !!store.genTargetId,
  set: (v) => { if (!v) store.genTargetId = null; },
});

const thick = ref(18);
const back = ref('9mm 背板');
const inset = ref(20);
const depth = ref(600);
const bottom = ref(100);
const top = ref(0);
const topStyle = ref('side');
const plinthH = ref(100);
const plinthBack = ref(60);
const backMode = ref('overlay');
const shelfType = ref('adjustable');

watch(visible, (v) => {
  if (v) {
    const b = store.genTargetId ? store.blockById(store.genTargetId) : null;
    thick.value = 18;
    back.value = '9mm 背板';
    inset.value = 20;
    bottom.value = store.defaults.bottom;
    top.value = store.defaults.top;
    topStyle.value = 'side';
    backMode.value = 'overlay';
    shelfType.value = 'adjustable';
    plinthH.value = store.defaults.bottom;
    plinthBack.value = 60;
    depth.value = b ? b.d : 600;
  }
});

/* 踢脚线高度是「空间高」，脚线板不能超过它 —— 改小踢脚线时自动跟随 */
watch(bottom, (v) => {
  if (plinthH.value > v) plinthH.value = v;
});

const blockH = computed(() => {
  const b = store.genTargetId ? store.blockById(store.genTargetId) : null;
  return b ? b.h : 2400;
});
const bodyH = computed(() => Math.max(100, blockH.value - (bottom.value || 0) - (top.value || 0)));
/* 柜身离地就要有底座；踢脚板是其中可选的一件 */
const hasBase = computed(() => (bottom.value || 0) > 0);
const hasKick = computed(() => hasBase.value && (plinthH.value || 0) > 0);

function confirm() {
  if (!store.genTargetId) return;
  const specs = {
    thick: thick.value,
    back: back.value,
    inset: inset.value || 0,
    bottom: bottom.value || 0,
    top: top.value || 0,
    depth: depth.value || 600,
    topStyle: topStyle.value,
    plinthH: Math.min(bottom.value || 0, plinthH.value || 0),
    plinthBack: plinthBack.value || 0,
    backMode: backMode.value,
    shelfType: shelfType.value,
    kick: 0,
  };
  store.generateCabinet(store.genTargetId, specs);
  /* 下次生成沿用这次的收口尺寸（替代原来墙面属性里的「新柜体默认留空」） */
  store.defaults.bottom = specs.bottom;
  store.defaults.top = specs.top;
  store.genTargetId = null;
}
</script>

<template>
  <el-dialog v-model="visible" title="生成柜子" width="560px" :close-on-click-modal="false"
    append-to-body class="gen-dlg">
    <div class="g-row">
      <div class="field"><label>柜体板厚</label>
        <el-radio-group v-model="thick">
          <el-radio-button :value="18">18 mm</el-radio-button>
          <el-radio-button :value="25">25 mm</el-radio-button>
        </el-radio-group>
      </div>
      <div class="field"><label>柜深<span class="unit">mm</span></label>
        <DimInput v-model="depth" :min="100" :max="1200" :step="10" />
      </div>
    </div>

    <div class="g-row">
      <div class="field"><label>背板安装</label>
        <el-radio-group v-model="backMode" :disabled="back === '无背板'">
          <el-radio-button value="overlay">外盖</el-radio-button>
          <el-radio-button value="groove">进槽</el-radio-button>
        </el-radio-group>
      </div>
      <div class="field"><label>背板</label>
        <el-select v-model="back" style="width: 100%">
          <el-option label="9 mm" value="9mm 背板" />
          <el-option label="5 mm" value="5mm 背板" />
          <el-option label="无背板" value="无背板" />
        </el-select>
      </div>
    </div>

    <div class="g-div">收口（柜体轮廓与柜身之间）</div>
    <div class="g-row">
      <div class="field"><label>顶板工艺</label>
        <el-radio-group v-model="topStyle">
          <el-radio-button value="side">侧盖顶</el-radio-button>
          <el-radio-button value="top">顶盖侧</el-radio-button>
        </el-radio-group>
      </div>
      <div class="field"><label>顶封板高<span class="unit">mm</span></label>
        <DimInput v-model="top" :min="0" :max="300" :step="10" />
      </div>
    </div>
    <div class="g-row">
      <div class="field"><label>踢脚线高<span class="unit">mm</span></label>
        <DimInput v-model="bottom" :min="0" :max="300" :step="10" />
      </div>
      <div class="field"><label>脚线板高<span class="unit">mm</span></label>
        <DimInput v-model="plinthH" :min="0" :max="bottom" :step="10" :disabled="!bottom" />
      </div>
    </div>
    <div class="g-row">
      <div class="field"><label>脚线后退<span class="unit">mm</span></label>
        <DimInput v-model="plinthBack" :min="0" :max="Math.max(0, depth - 150)" :step="10" :disabled="!bottom || !plinthH" />
      </div>
      <div class="field"><label>层板默认</label>
        <el-radio-group v-model="shelfType">
          <el-radio-button value="adjustable">活动</el-radio-button>
          <el-radio-button value="fixed">固定</el-radio-button>
        </el-radio-group>
      </div>
    </div>

    <div class="g-sum">
      柜身净高 <b>{{ bodyH }}</b> mm ＝ 块高 {{ blockH }} − 顶封 {{ top || 0 }} − 踢脚 {{ bottom || 0 }}
      <template v-if="hasBase">
        · 底座：侧板 ×2 ＋ 支撑板<template v-if="hasKick"> ＋ 踢脚板 {{ Math.min(bottom, plinthH) }}</template><template v-else>（踢脚线留空，不装踢脚板）</template>
      </template>
    </div>

    <template #footer>
      <el-button @click="store.genTargetId = null">取消</el-button>
      <el-button type="primary" @click="confirm">生成柜子</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.g-row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 12px; margin-bottom: 10px; }
.field { min-width: 0; }
.field label { display: block; font-size: 12px; color: var(--text-2); margin-bottom: 5px; }
.field label .unit { float: right; color: var(--text-3); font-weight: 400; }
.field :deep(.el-radio-group) { display: flex; flex-wrap: wrap; gap: 4px 0; }
.field :deep(.el-radio-button__inner) { padding: 6px 9px; font-size: 11.5px; }
.field :deep(.el-select), .field :deep(.dim) { width: 100%; min-width: 0; }

.g-div {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 12px 0 9px;
  color: var(--text-3);
  font-size: 11px;
}
.g-div::after { content: ''; flex: 1; height: 1px; background: var(--border); }
.g-sum {
  margin-top: 4px;
  padding: 7px 10px;
  border-radius: var(--radius-sm);
  background: var(--bg);
  font-size: 11.5px;
  color: var(--text-2);
  line-height: 1.5;
}
.g-sum b { color: var(--primary); font-size: 12.5px; }
</style>
