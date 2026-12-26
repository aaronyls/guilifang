<script setup>
import { computed } from 'vue';
import { useDesignStore } from '../store/design.js';
import { ElMessage } from 'element-plus';

const store = useDesignStore();
const visible = computed({
  get: () => !!store.guideVisible,
  set: (v) => { store.guideVisible = !!v; },
});

const STEPS = [
  {
    n: 1, title: '起方案',
    text: '右下「场景」选整墙模板（衣柜墙 / 橱柜 / 电视柜 / 书柜墙 / 玄关柜），一键铺满当前墙面；也可以用「柜体」预置放单个柜。选中柜体后，右侧「柜内布局」可按柜身尺寸一键重排分格。',
  },
  {
    n: 2, title: '调细节',
    text: '切到「3D 效果」：选中柜体，门板前会出现蓝色抓手，横条上下拖挪层板、竖条左右拖挪中竖板；「开门」滑杆看内部，抽屉会同步抽出。右侧属性可改尺寸、材质、门板造型（平板 / 回字框 / 玻璃框 / 长虹 / 百叶 / 格栅）与把手。',
  },
  {
    n: 3, title: '换装与交付',
    text: '顶部「换装」一键统一整套空间的饰面 / 门板造型 / 把手；「体检」提示门过宽、挂衣净高不足、层板跨度超限、柜体越墙等不合理尺寸；「导出」出设计师方案包、平面布置图、三视图与 3D 效果图。',
  },
];

function loadSample() {
  store.guideVisible = false;
  store.viewMode = '2d';
  if (store.canvasMode !== 'floorplan' && typeof store.setCanvasMode === 'function') store.setCanvasMode('floorplan');
  const made = store.applyScene('wardrobe-wall');
  if (made && made.length) {
    store.setSelection({ type: 'wall' });
    ElMessage.success(`已铺好示例衣柜墙（${made.length} 组柜体）：可试换装、拖 3D 抓手、点体检`);
  }
}
function goCheck() {
  store.guideVisible = false;
  store.checkVisible = true;
}
function goHelp() {
  store.guideVisible = false;
  store.helpVisible = true;
}
</script>

<template>
  <el-dialog v-model="visible" title="三步上手 · 柜立方" width="620px" append-to-body top="10vh" class="guide-dlg">
    <div class="gd">
      <div v-for="s in STEPS" :key="s.n" class="gd-step">
        <span class="gd-n">{{ s.n }}</span>
        <div class="gd-tx">
          <b>{{ s.title }}</b>
          <p>{{ s.text }}</p>
        </div>
      </div>
      <p class="gd-tip">随时按 Ctrl+Z 回退一步；右上角「?」里有完整使用说明。</p>
    </div>
    <template #footer>
      <span class="gd-foot">
        <el-button text size="small" @click="goHelp">看完整说明</el-button>
        <el-button size="small" @click="goCheck">直接体检当前方案</el-button>
        <el-button type="primary" size="small" @click="loadSample">先套用示例衣柜墙</el-button>
      </span>
    </template>
  </el-dialog>
</template>

<style scoped>
.gd { display: flex; flex-direction: column; gap: 12px; }
.gd-step { display: flex; gap: 10px; align-items: flex-start; }
.gd-n {
  flex: 0 0 24px;
  height: 24px;
  border-radius: 50%;
  background: var(--primary);
  color: var(--on-primary);
  font-size: 12px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-top: 1px;
}
.gd-tx b { font-size: 13px; color: var(--text); }
.gd-tx p { margin: 3px 0 0; font-size: 12px; line-height: 1.65; color: var(--text-2); }
.gd-tip { margin: 2px 0 0; font-size: 11px; color: var(--text-3); }
.gd-foot { display: flex; align-items: center; justify-content: flex-end; gap: 6px; }
</style>
