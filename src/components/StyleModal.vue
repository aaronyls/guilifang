<script setup>
import { computed } from 'vue';
import { useDesignStore } from '../store/design.js';
import { STYLES, DOOR_STYLES, DOOR_STYLE_IDS, MATERIALS } from '../data/index.js';
import { matSwatchBg } from '../utils/color.js';
import { ElMessage } from 'element-plus';

const store = useDesignStore();
const visible = computed({
  get: () => !!store.styleVisible,
  set: (v) => { store.styleVisible = !!v; },
});

/* 当前整套门板造型：所有门板造型一致时高亮，不一致则不高亮（点了就统一） */
const curDoorStyle = computed(() => {
  const set = new Set();
  (store.room.cabinets || []).forEach((cb) => {
    (cb.cells || []).forEach((c) => { if (c.type === 'door') set.add(c.doorStyle || 'flat'); });
    (cb.panels || []).forEach((p) => set.add(p.doorStyle || 'flat'));
  });
  return set.size === 1 ? [...set][0] : '';
});

/* 每个风格是否有特殊饰面（玻璃等）→ 卡片底色用实心材质色 */
function styleSwatch(mat, isDoor) {
  const m = MATERIALS[mat] || MATERIALS.cream;
  if (isDoor && (mat === 'glass' || mat === 'mirror')) return 'linear-gradient(135deg, #dbe8f4, #a9c3d8)';
  return matSwatchBg(mat);
}
const styleNameOf = (mat) => (MATERIALS[mat] && MATERIALS[mat].name) || mat;
const doorStyleName = (id) => {
  const s = DOOR_STYLES.find((x) => x.id === id);
  return s ? s.name : '平板';
};

function applyMakeover(s) {
  if (store.applyMakeover(s.id)) {
    ElMessage.success(`已换装为「${s.name}」：${styleNameOf(s.door)}门 + ${doorStyleName(s.doorStyle)}造型`);
  }
}
function applyRoomStyle(ds) {
  store.setRoomDoorStyle(ds.id);
  ElMessage.success(`全部门板造型改为「${ds.name}」`);
}
</script>

<template>
  <el-dialog v-model="visible" title="换装 · 门板样式" width="640px" append-to-body top="7vh" class="style-dlg">
    <div class="sm">
      <div class="sm-sec">
        <h4>整体风格 <span class="sm-hint">一次改完整个空间的饰面 / 门板造型 / 把手</span></h4>
        <div class="sm-grid">
          <button v-for="(s, i) in STYLES" :key="s.id" class="sm-card" :class="{ on: store.styleIdx === i }"
            :data-style="s.id" @click="applyMakeover(s)">
            <span class="sm-swatches">
              <i :style="{ background: styleSwatch(s.door, true) }"></i>
              <i :style="{ background: styleSwatch(s.body, false) }"></i>
              <i class="dot" :style="{ background: s.handle }"></i>
            </span>
            <b>{{ s.name }}</b>
            <span class="sm-desc">{{ styleNameOf(s.door) }}门 · {{ doorStyleName(s.doorStyle) }} · {{ s.handleType === 'dot' ? '圆点把手' : '条形把手' }}</span>
          </button>
        </div>
      </div>

      <div class="sm-sec">
        <h4>门板造型 <span class="sm-hint">只改造型，不改材质颜色</span></h4>
        <div class="sm-styles">
          <button v-for="ds in DOOR_STYLES" :key="ds.id" class="sm-style" :class="{ on: curDoorStyle === ds.id }"
            :data-dstyle="ds.id" :title="ds.desc" @click="applyRoomStyle(ds)">
            <b>{{ ds.name }}</b>
            <span>{{ ds.desc }}</span>
          </button>
        </div>
      </div>

      <p class="sm-foot">
        换装会统一所有柜体的门板 / 柜身饰面、门板造型与把手型式（含之前的玻璃门也会统一成方案饰面；想保留可在右侧单格改回材质）。
        开放格的格栅 / 玻璃背板等特殊内饰面保留原样。一次换装 = 一步撤销（Ctrl+Z 可回退）。
      </p>
    </div>
    <template #footer>
      <el-button type="primary" @click="visible = false">完成</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.sm { max-height: 64vh; overflow-y: auto; padding-right: 4px; }
.sm-sec { margin-bottom: 14px; }
.sm-sec h4 {
  margin: 0 0 8px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.sm-hint { font-size: 10.5px; font-weight: 400; color: var(--text-3); }
.sm-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
.sm-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  padding: 8px 10px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius);
  background: var(--input-bg);
  cursor: pointer;
  text-align: left;
  transition: 0.15s;
}
.sm-card:hover { border-color: var(--primary); background: var(--active-bg); }
.sm-card.on { border-color: var(--primary); background: var(--active-bg); box-shadow: inset 0 0 0 1px var(--primary); }
.sm-card b { font-size: 12px; color: var(--text); }
.sm-desc { font-size: 10px; color: var(--text-3); line-height: 1.4; }
.sm-swatches { display: flex; align-items: center; gap: 4px; }
.sm-swatches i {
  width: 18px;
  height: 18px;
  border-radius: 4px;
  border: 1px solid rgba(0, 0, 0, 0.12);
  display: block;
}
.sm-swatches i.dot { width: 10px; height: 10px; border-radius: 50%; margin-left: 2px; }
.sm-styles { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.sm-style {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 7px 10px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius);
  background: var(--input-bg);
  cursor: pointer;
  text-align: left;
  transition: 0.15s;
}
.sm-style:hover { border-color: var(--primary); background: var(--active-bg); }
.sm-style.on { border-color: var(--primary); background: var(--active-bg); box-shadow: inset 0 0 0 1px var(--primary); }
.sm-style b { font-size: 12px; color: var(--text); }
.sm-style span { font-size: 10px; color: var(--text-3); line-height: 1.4; }
.sm-foot { margin: 4px 0 0; font-size: 11px; line-height: 1.6; color: var(--text-3); }
</style>
