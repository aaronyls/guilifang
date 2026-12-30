<script setup>
import { computed, ref, watch, nextTick } from 'vue';
import { useDesignStore } from '../store/design.js';
import { MATERIALS, MATERIAL_KEYS, PRESETS, PRESET_SVGS, TYPE_NAMES, PANEL_TYPES, DOOR_STYLES } from '../data/index.js';
import { DECOR_TABS, decorOf, decorCardSvg } from '../data/decor.js';
import { matSwatchBg } from '../utils/color.js';
import { bodyOf, plinthOf, shelfTypeOf, railsOf, mergeCandidates, MIN_CELL } from '../core/cabinet.js';
import { LAYOUTS, SCENES } from '../core/layouts.js';
import { openingName, openingSizeText } from '../core/openings.js';
/* M19：功能件目录 / 台面参数 / 点位表 */
import {
  FIXTURES, FIXTURE_CATS, COUNTER_MATS, fixtureGlyphSvg, fixtureNicheText,
  UTILITY_NAMES, UTILITY_WHERE_NAMES,
} from '../data/fixtures.js';
import { fixtureSpec, fixtureName, fixtureSchedule, fixtureCutouts, normalizeCounter } from '../core/fixtures.js';
/* P1：水电点位图例 + 场景可选件 */
import { POINT_TYPES } from '../data/points.js';
import { decorZoneOf, MOUNT_NAMES } from '../store/design.js';
import DimInput from './DimInput.vue';
import { HANDLE_TYPES } from '../core/handles.js';
import { buildParts, summarizeParts } from '../core/parts.js';
import { BAND_OPTIONS, TOP_FILL_TYPES } from '../data/prices.js';
import { ElMessage } from 'element-plus';
import { unitCode, fmtLength, fmtDims, fmtMoney } from '../core/prefs.js';

const store = useDesignStore();
const uCode = computed(() => unitCode());

/* 墙面尺寸边界。住宅墙面 0.5–20 m 宽、1–5 m 高足够覆盖；
 * 上限存在的意义是「手滑多打一个 0」时不会把画布撑到缩放成一根线。 */
const WALL_MIN = { w: 500, h: 1000 };
const WALL_MAX = { w: 20000, h: 5000 };

/* 柜体属性的分组：基础 / 收口 / 门板 / 其他
 * 面板总高有限，十几段全摊开要滚三四屏 —— 分组后每屏只留当前关心的那几项。 */
const CAB_TABS = [
  ['basic', '基础'],
  ['seal', '收口'],
  ['door', '门板'],
  ['more', '其他'],
];
const cabTab = ref('basic');

/* 预置模块：柜体 Tab + 各陈设 Tab */
const tab = ref('cabinet');
const decorList = computed(() => decorOf(tab.value));

/* 底部标签栏单行横向滚动：鼠标按住可拖动平移，滚轮映射为横向。
 * 拖动超过阈值就吞掉这一次 click，避免「拖着找标签」误切分类。 */
const tabStrip = ref(null);
let tabDrag = null;
let tabDragMoved = false;
function onTabsPointerDown(e) {
  const el = tabStrip.value;
  if (!el || e.button !== 0 || e.pointerType === 'touch') return; // 触屏交给原生横滑
  tabDrag = { x: e.clientX, left: el.scrollLeft, id: e.pointerId };
  tabDragMoved = false;
  /* 不在容器上 setPointerCapture：捕获会让 Chrome 把 click 派发给容器而不是标签，
   * 标签就点不动了。改用 window 监听，拖出条外也能继续平移。 */
  window.addEventListener('pointermove', onTabsPointerMove);
  window.addEventListener('pointerup', onTabsPointerUp);
  window.addEventListener('pointercancel', onTabsPointerUp);
}
function onTabsPointerMove(e) {
  const el = tabStrip.value;
  if (!tabDrag || !el || e.pointerId !== tabDrag.id) return;
  const dx = e.clientX - tabDrag.x;
  if (Math.abs(dx) > 4) { tabDragMoved = true; el.classList.add('dragging'); }
  if (tabDragMoved) el.scrollLeft = tabDrag.left - dx;
}
function onTabsPointerUp() {
  const el = tabStrip.value;
  if (el) el.classList.remove('dragging');
  window.removeEventListener('pointermove', onTabsPointerMove);
  window.removeEventListener('pointerup', onTabsPointerUp);
  window.removeEventListener('pointercancel', onTabsPointerUp);
  tabDrag = null;
  /* click 在 pointerup 之后派发，故延到下一个宏任务再复位 */
  if (tabDragMoved) setTimeout(() => { tabDragMoved = false; }, 0);
}
function onTabsClickCapture(e) {
  if (!tabDragMoved) return;
  tabDragMoved = false;
  e.preventDefault();
  e.stopPropagation();
}
function onTabsWheel(e) {
  const el = tabStrip.value;
  if (!el || el.scrollWidth <= el.clientWidth + 1) return;
  const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  const before = el.scrollLeft;
  el.scrollLeft += d;
  if (el.scrollLeft !== before) e.preventDefault();
}

const selType = computed(() => store.selection && store.selection.type);
/* M18：活动墙（墙厚 / 门窗洞口都挂在墙段上；单墙 room 时 store.wall 是 room 本体，没有 thickness） */
const activeWall = computed(() => store.activeWall || store.wall || null);
const wallThk = computed(() => Math.round(Number((activeWall.value && activeWall.value.thickness) || 120)));
const wallOpenings = computed(() => ((activeWall.value && activeWall.value.openings) || []));
const selOpening = computed(() => store.curOpening || null);
const selOpeningWall = computed(() => {
  const sel = store.selection;
  if (!sel || sel.type !== 'opening') return null;
  const walls = (store.room && store.room.walls) || [];
  return walls.find((w) => w.id === sel.wallId) || activeWall.value;
});
function setWallThickness(v) {
  const wid = (activeWall.value && activeWall.value.id) || store.activeWallId;
  if (wid) store.setWallProp(wid, 'thickness', v);
}
function addOpening(kind) {
  const wid = (activeWall.value && activeWall.value.id) || store.activeWallId;
  store.addOpening(kind, { wallId: wid });
}
function selectOpening(op) {
  const wid = (activeWall.value && activeWall.value.id) || store.activeWallId;
  store.setSelection({ type: 'opening', wallId: wid, id: op.id });
}
function removeOpeningRow(op) {
  const wid = (activeWall.value && activeWall.value.id) || store.activeWallId;
  store.removeOpening(wid, op.id);
}
function updOpening(key, v) {
  const sel = store.selection;
  if (!sel || sel.type !== 'opening') return;
  store.updateOpening(sel.wallId || store.activeWallId, sel.id, { [key]: v });
}
function delOpening() {
  const sel = store.selection;
  if (!sel || sel.type !== 'opening') return;
  store.removeOpening(sel.wallId || store.activeWallId, sel.id);
}
/* ---------------- M19：功能位 / 台面 ---------------- */
const fxCat = ref('kitchen');
const fxWall = computed(() => (store.selection && store.selection.type === 'fixture' && store.selection.wallId)
  ? store._wallSeg(store.selection.wallId) : store.activeWall);
const fxWallId = computed(() => (fxWall.value && fxWall.value.id) || store.activeWallId);
const wallFixtures = computed(() => (fxWall.value && fxWall.value.fixtures) || []);
const selFx = computed(() => store.curFixture ? store.curFixture() : null);
const fxSpec = computed(() => (selFx.value ? fixtureSpec(selFx.value) : null));
const fxPoints = computed(() => {
  if (!selFx.value || !fxWall.value) return [];
  const row = fixtureSchedule(fxWall.value, store.room.cabinets).rows.find((r) => r.id === selFx.value.id);
  return row ? row.utilities : [];
});
const fxCuts = computed(() => (fxWall.value ? fixtureCutouts(fxWall.value, store.room.cabinets).filter((c) => c.fid === (selFx.value && selFx.value.id)) : []));
const counterCfg = computed(() => normalizeCounter(fxWall.value && fxWall.value.counter));
const manualCuts = computed(() => (fxWall.value && fxWall.value.cutouts) || []);
function updFx(key, v) {
  const sel = store.selection;
  if (!sel || sel.type !== 'fixture') return;
  store.updateFixture(sel.wallId || fxWallId.value, sel.id, { [key]: v });
}
function delFx() {
  const sel = store.selection;
  if (sel && sel.type === 'fixture') store.removeFixture(sel.wallId || fxWallId.value, sel.id);
}
function addFx(kind) {
  store.addFixture(kind, { wallId: fxWallId.value });
}
/* P1 / M24：把宿主柜宽 / 高 / 深对齐到功能位的标准模数 */
function autoFitSel() {
  const sel = store.selection;
  if (!sel || sel.type !== 'fixture') return;
  const res = store.autoFitFixture(sel.wallId || fxWallId.value, sel.id);
  if (res && res.changed) ElMessage.success(res.notes.length ? '已对齐模数：' + res.notes.join('；') : '已对齐模数');
  else ElMessage.info('尺寸已符合，无需调整');
}
function setCounter(patch) { store.setCounter(fxWallId.value, patch); }
/* P1：手工开孔可编辑（形状 / 尺寸 / 位置 / 圆角） */
const cutEditId = ref('');
function addManualCut() {
  const id = store.addCutout(fxWallId.value, { label: '自留孔' });
  if (id) { cutEditId.value = id.id || ''; ElMessage.success('已添加手挖孔（自留盆 / 自留灶）'); }
}
function updCut(id, patch) {
  store.updateCutout(fxWallId.value, id, patch);
}
/* P1：水电点位（图例库） */
const pointType = ref('socket10');
const selPoint = computed(() => (store.curPoint ? store.curPoint() : null));
const wallPoints = computed(() => (fxWall.value && fxWall.value.points) || []);
function addPoint() { store.addPoint(pointType.value, { wallId: fxWallId.value }); }
function updPoint(key, v) {
  const sel = store.selection;
  if (!sel || sel.type !== 'point') return;
  store.updatePoint(sel.wallId || fxWallId.value, sel.id, { [key]: v });
}
function delPoint() {
  const sel = store.selection;
  if (sel && sel.type === 'point') store.removePoint(sel.wallId || fxWallId.value, sel.id);
}
/* P1：厨房场景可选件（洗碗机 / 蒸烤箱 / 冰箱） */
const sceneOpts = ref({ dishwasher: true, steamOven: false, fridge: true });
function applyScene(sc, opts) {
  if (sc === 'kitchen-wall') { store.applyScene(sc, { ...sceneOpts.value }); return; }
  store.applyScene(sc, opts);
}
/* P1：贴地地柜 → 台面抬高快捷（底边仍贴地，台面由 counterRuns 实时派生） */
const cbIsFloor = computed(() => {
  if (!cb.value) return false;
  const H = Number((store.wall && store.wall.h) || 2800);
  return Math.abs((Number(cb.value.y) || 0) + (Number(cb.value.h) || 0) - H) <= 5;
});
function bumpTop(d) {
  if (!cb.value) return;
  if (!store.bumpCabinetTop(cb.value.id, d)) ElMessage.warning('台面抬高失败：柜体已超出墙面或尺寸过小');
}
function fxGlyph(id) { return fixtureGlyphSvg(id); }

const cb = computed(() => store.curCabinet);
const body = computed(() => (cb.value ? bodyOf(cb.value) : null));
const selCell = computed(() => {
  if (!cb.value || !store.selection || store.selection.type !== 'board') return null;
  return cb.value.cells[store.selection.boardIndex] || null;
});
const isOpenCell = computed(() => !!selCell.value && selCell.value.type === 'open');
const isDoor = computed(() => !!selCell.value && selCell.value.type === 'door');
const cellIdx = computed(() => (store.selection && store.selection.boardIndex) || 0);

/* 跨格门板：选中态 + 可合并的相邻开放格 */
const selPanel = computed(() => {
  const sel = store.selection;
  if (!cb.value || !sel || sel.type !== 'panel') return null;
  return (cb.value.panels || []).find((p) => p.pid === sel.pid) || null;
});
const mergeOpts = computed(() => {
  if (!cb.value || !isOpenCell.value) return [];
  return mergeCandidates(cb.value, cellIdx.value);
});
function setPanelCfg(key, v) {
  if (!cb.value || !selPanel.value) return;
  store.setPanelProp(cb.value, selPanel.value.pid, key, v);
}
/* 换到别的选中对象时，Tab 回到「基础」，避免停在「门板」却看不到东西 */
watch(() => store.selection && store.selection.type, (t) => {
  if (t === 'cabinet') cabTab.value = 'basic';
});

/* 多选批量 */
const multiCount = computed(() => store.multiIds.length);
const multiCabCount = computed(() => store.selectedObjects.filter((o) => Array.isArray(o.cells)).length);

function setBoardMat(m) { store.setCellProp(cellIdx.value, 'mat', m); }
function setBoardDoorStyle(id) { store.setCellDoorStyle(cellIdx.value, id); }
function setCabMat(m) {
  if (!cb.value) return;
  store.commit();
  cb.value.cells.forEach((c) => (c.mat = m));
  cb.value.specs.bodyMat = m; // 柜身板材（侧板/顶底板/层板）同步
}
function setBoardType(t) { store.setCellType(cellIdx.value, t); }
function setBoardHandle(h) { store.setCellProp(cellIdx.value, 'handle', h); }
/* M20：开放格宽高直改（贴外轮廓的格联动柜体尺寸，内部格改分隔线） */
const boardSizeKey = ref(0);
function setBoardSize(key, v) {
  store.resizeCell(cellIdx.value, key, v);
  /* 被墙边/相邻柜体拒绝或被邻格夹取时，强制回显真实值 */
  nextTick(() => { boardSizeKey.value++; });
}
function setDoorCfg(key, v) { store.setDoorConfig(cellIdx.value, key, v); }
function setCabSize(key, v) { store.setCabinetSize(cb.value, key, v); }
function setGap(key, v) { store.setCabinetGap(cb.value, key, v); }
/* 收口件 / 封边 / 柜身板材 */
function setPart(key, v) { store.setPartSpec(cb.value, key, v); }
/* M13：柜内布局模板一键套用 / 左右镜像 */
function applyLayout(id) { if (cb.value) store.applyLayout(cb.value.id, id); }
function mirrorCab() { if (cb.value) store.mirrorCabinet(cb.value.id); }

/* 朝向说明（v3.6）：把角度翻成人话，避免用户只看到一堆数字 */
const cabFacing = computed(() => {
  const deg = ((Math.round(Number(cb.value && cb.value.rotation) || 0) % 360) + 360) % 360;
  if (deg === 0) return '背板贴墙 · 朝房间';
  if (deg === 180) return '背朝房间 · 掉头';
  if (deg === 90) return '左侧贴墙 · 向房间伸出';
  if (deg === 270) return '右侧贴墙 · 向房间伸出';
  return `斜放 ${deg}°`;
});

/* 当前柜体的板件与开料汇总 */
const cabParts = computed(() => (cb.value ? buildParts(cb.value) : []));
const cabSum = computed(() => summarizeParts(cabParts.value));
/* 板件显隐（与图层树同一份数据） */
function partHidden(c, p) { return !!(c && c.specs && c.specs.hideParts && c.specs.hideParts[p]); }
/* 底座：脚线参数与支撑板数量 */
const plinthInfo = computed(() => (cb.value ? plinthOf(cb.value) : { plinthH: 0, plinthBack: 0, hasPlinth: false }));
/* 拉条清单 */
const railList = computed(() => (cb.value ? railsOf(cb.value) : []));
/* 当前选中层板的类型（固定 / 活动） */
const divShelfType = computed(() => {
  const sel = store.selection;
  if (!cb.value || !sel || sel.type !== 'divider' || sel.dir !== 'h') return null;
  return shelfTypeOf(cb.value, sel.pos);
});
const shelfStat = computed(() => cabSum.value.shelves || { fixed: 0, adjustable: 0, total: 0 });
const supportQty = computed(() => cabParts.value.filter((p) => p.role === 'support').reduce((a, p) => a + p.qty, 0));

/* 当前柜体的陈设清单 */
const cabDecor = computed(() => (cb.value && Array.isArray(cb.value.decos) ? cb.value.decos : []));
/* 当前选中的陈设（selection.id 是柜体 id，decorId 是物品 id） */
const selDecor = computed(() => {
  const sel = store.selection;
  if (!cb.value || !sel || sel.type !== 'decor') return null;
  return cabDecor.value.find((d) => d.did === sel.decorId) || null;
});
/* 陈设的深度（离墙距离）信息 —— 面板显示 + 输入范围 */
const decorDepth = computed(() => {
  if (!cb.value || !selDecor.value) return null;
  return store.decorDepthOf(cb.value, selDecor.value.did);
});

/* 从面板拖出：自定义 MIME，避免和浏览器拖链接/文本打架 */
function onDecorDrag(ev, item) {
  ev.dataTransfer.setData('application/x-decor', item.id);
  ev.dataTransfer.setData('text/plain', item.id);
  ev.dataTransfer.effectAllowed = 'copy';
}
/* 点击直接放进当前柜体：触屏没有 HTML5 拖拽，这是平板上唯一能用的路径 */
function quickAddDecor(item) {
  const target = store.curCabinet || store.wall.cabinets.find((c) => !c.hidden);
  if (!target) {
    ElMessage.warning('请先在画布上放一个柜体，再把陈设放进去');
    return;
  }
  store.addDecor(target, item);
}

/* 批量：门板开向 / 把手 */
function allDoors(key, v) {
  if (!cb.value) return;
  store.commit();
  cb.value.cells.forEach((c) => {
    if (c.type === 'door') c[key] = v;
  });
}
/* 所有门板把手是否统一 —— 统一时单选显示该值，不统一则都不亮 */
const allHandleVal = computed(() => {
  if (!cb.value) return '';
  const set = new Set(cb.value.cells.filter((c) => c.type !== 'open').map((c) => c.handle || 'bar'));
  return set.size === 1 ? [...set][0] : '';
});
function allHandles(v) {
  if (!cb.value) return;
  store.commit();
  cb.value.cells.forEach((c) => { if (c.type !== 'open') c.handle = v; });
}
</script>

<template>
  <aside class="right">
    <div class="part top">
      <div class="props">
        <!-- ===== 多选：批量设置 ===== -->
        <template v-if="selType === 'multi'">
          <div class="sec">
            <div class="sec-hd">
              <h3>已选 {{ multiCount }} 个对象</h3>
              <span class="badge">{{ multiCabCount }} 个柜体</span>
            </div>
            <div class="btn-row">
              <el-button size="small" :disabled="multiCabCount < 3" @click="store.distribute('x')">横向等分</el-button>
              <el-button size="small" :disabled="multiCabCount < 3" @click="store.distribute('y')">纵向等分</el-button>
            </div>
            <div class="btn-row" style="margin-top: 6px">
              <el-button size="small" @click="store.duplicateSelection()">复制一份</el-button>
              <el-button size="small" type="danger" plain @click="store.deleteSelection()">批量删除</el-button>
            </div>
          </div>

          <div class="sec">
            <h3>批量材质（所有面板）</h3>
            <div style="display: flex; flex-wrap: wrap; gap: 6px">
              <div v-for="m in MATERIAL_KEYS" :key="m" class="sw" :title="MATERIALS[m].name"
                :style="{ background: matSwatchBg(m) }" @click="store.batchSet('mat', m)"></div>
            </div>
          </div>

          <div class="sec">
            <h3>批量门板</h3>
            <div class="row">
              <div class="field"><label>类型</label>
                <el-select :model-value="''" size="small" placeholder="批量设为…" style="width: 100%"
                  @change="(v) => store.batchSet('type', v)">
                  <el-option v-for="t in ['door', 'drawer', 'flapUp', 'flapDown']" :key="t" :label="TYPE_NAMES[t]" :value="t" />
                </el-select>
              </div>
              <div class="field"><label>把手</label>
                <el-select :model-value="''" size="small" placeholder="批量设为…" style="width: 100%"
                  @change="(v) => store.batchSet('handle', v)">
                  <el-option v-for="(n, k) in HANDLE_TYPES" :key="k" :label="n" :value="k" />
                </el-select>
              </div>
            </div>
            <div class="btn-row four">
              <el-button size="small" @click="store.batchSet('leaves', 1)">全部单开</el-button>
              <el-button size="small" @click="store.batchSet('leaves', 2)">全部双开</el-button>
              <el-button size="small" @click="store.batchSet('hinge', 'left')">全左开</el-button>
              <el-button size="small" @click="store.batchSet('hinge', 'right')">全右开</el-button>
            </div>
          </div>
        </template>

        <!-- ===== 墙面 ===== -->
        <template v-else-if="selType === 'wall'">
          <div class="sec">
            <div class="sec-hd">
              <h3>墙面尺寸</h3>
            </div>
            <div class="row">
              <div class="field"><label>墙宽<span class="unit">{{ uCode }}</span></label>
                <DimInput :model-value="store.wall.w" :min="WALL_MIN.w" :max="WALL_MAX.w" :step="100"
                  @change="(v) => store.setWallSize('w', v)" />
              </div>
              <div class="field"><label>墙高<span class="unit">{{ uCode }}</span></label>
                <DimInput :model-value="store.wall.h" :min="WALL_MIN.h" :max="WALL_MAX.h" :step="100"
                  @change="(v) => store.setWallSize('h', v)" />
              </div>
            </div>
            <!-- M18：墙厚自定义（平面墙带 / 3D 墙身 / 柜体贴墙位置同步） -->
            <div class="field" style="margin-top: 8px" data-role="wall-thickness">
              <label>墙厚<span class="unit">{{ uCode }}</span></label>
              <DimInput :model-value="wallThk" :min="60" :max="400" :step="10" @change="setWallThickness" />
            </div>
          </div>

          <!-- M18：门窗洞口 -->
          <div class="sec">
            <div class="sec-hd">
              <h3>门窗洞口</h3>
              <span class="badge">{{ wallOpenings.length }} 个</span>
            </div>
            <div class="btn-row">
              <el-button size="small" data-role="add-door" @click="addOpening('door')">＋ 门洞</el-button>
              <el-button size="small" data-role="add-window" @click="addOpening('window')">＋ 窗洞</el-button>
            </div>
            <div v-if="wallOpenings.length" class="op-list">
              <button v-for="(op, oi) in wallOpenings" :key="op.id" class="op-row"
                :class="{ active: store.selection && store.selection.type === 'opening' && store.selection.id === op.id }"
                :data-opening-row="op.id" @click="selectOpening(op)">
                <span class="op-ico" :class="op.kind">{{ op.kind === 'window' ? '窗' : '门' }}</span>
                <span class="op-main">
                  <b>{{ openingName(op, oi) }}</b>
                  <em>{{ fmtLength(op.w) }} × {{ fmtLength(op.h) }} · {{ fmtLength(op.x) }}</em>
                </span>
                <span class="op-del" title="删除洞口" @click.stop="removeOpeningRow(op)">✕</span>
              </button>
            </div>
          </div>

          <!-- M19：台面参数（台面几何由地柜实时派生） -->
          <div class="sec" data-role="counter-config">
            <div class="sec-hd">
              <h3>台面</h3>
              <span class="badge">{{ counterCfg.on ? '已开启' : '未开启' }}</span>
            </div>
            <div class="btn-row">
              <el-button size="small" :type="counterCfg.on ? 'primary' : ''" @click="setCounter({ on: !counterCfg.on })">
                {{ counterCfg.on ? '关闭台面' : '开启台面' }}
              </el-button>
              <el-button size="small" @click="addManualCut">＋ 自留孔</el-button>
            </div>
            <div class="row" style="margin-top: 8px">
              <div class="field"><label>材质</label>
                <el-select :model-value="counterCfg.mat" size="small" style="width: 100%" @change="(v) => setCounter({ mat: v })">
                  <el-option v-for="(m, k) in COUNTER_MATS" :key="k" :label="m.name + ' ' + fmtMoney(m.price) + '/m'" :value="k" />
                </el-select>
              </div>
              <div class="field"><label>板厚<span class="unit">{{ uCode }}</span></label>
                <DimInput :model-value="counterCfg.thick" :min="10" :max="60" :step="5"
                  @change="(v) => setCounter({ thick: v })" />
              </div>
            </div>
            <div class="row" style="margin-top: 8px">
              <div class="field"><label>前伸<span class="unit">{{ uCode }}</span></label>
                <DimInput :model-value="counterCfg.overhang" :min="0" :max="80" :step="5"
                  data-role="counter-overhang" @change="(v) => setCounter({ overhang: v })" />
              </div>
              <div class="field"><label>后挡水<span class="unit">{{ uCode }}</span></label>
                <DimInput :model-value="counterCfg.back" :min="0" :max="200" :step="5"
                  data-role="counter-back" @change="(v) => setCounter({ back: v })" />
              </div>
            </div>
            <div class="row" style="margin-top: 8px">
              <div class="field"><label>前挡水<span class="unit">{{ uCode }}</span></label>
                <DimInput :model-value="counterCfg.front" :min="0" :max="100" :step="5"
                  data-role="counter-front" @change="(v) => setCounter({ front: v })" />
              </div>
              <div class="field"><label>台面圆角<span class="unit">{{ uCode }}</span></label>
                <DimInput :model-value="counterCfg.cornerR" :min="0" :max="150" :step="10"
                  data-role="counter-corner" @change="(v) => setCounter({ cornerR: v })" />
              </div>
            </div>
            <div v-if="manualCuts.length" class="op-list" style="margin-top: 8px">
              <div v-for="c in manualCuts" :key="c.id" class="cut-item" :data-cut-row="c.id">
                <div class="op-row cut-head" @click="cutEditId = cutEditId === c.id ? '' : c.id">
                  <span class="op-ico">孔</span>
                  <span class="op-main"><b>{{ c.label || '自留孔' }}</b><em>{{ c.shape === 'circle' ? 'Ø' + fmtLength(c.w) : fmtLength(c.w) + ' × ' + fmtLength(c.h) }} · {{ fmtLength(c.x) }} · {{ fmtLength(c.y) }}</em></span>
                  <span class="op-del" title="删除" @click.stop="store.removeCutout(fxWallId, c.id)">✕</span>
                </div>
                <div v-if="cutEditId === c.id" class="cut-edit" :data-cut-edit="c.id">
                  <div class="field"><label>名称</label>
                    <el-input :model-value="c.label" size="small" @change="(v) => updCut(c.id, { label: v })" />
                  </div>
                  <div class="field"><label>形状</label>
                    <el-radio-group :model-value="c.shape || 'rect'" size="small" @change="(v) => updCut(c.id, { shape: v })">
                      <el-radio-button value="rect">圆角矩形</el-radio-button>
                      <el-radio-button value="circle">圆形</el-radio-button>
                    </el-radio-group>
                  </div>
                  <div class="row">
                    <div class="field"><label>{{ c.shape === 'circle' ? '直径' : '宽' }}<span class="unit">{{ uCode }}</span></label>
                      <DimInput :model-value="c.w" :min="40" :max="3000" :step="10"
                        @change="(v) => updCut(c.id, c.shape === 'circle' ? { w: v, h: v, r: Math.round(v / 2) } : { w: v })" />
                    </div>
                    <div class="field" v-if="c.shape !== 'circle'"><label>深<span class="unit">{{ uCode }}</span></label>
                      <DimInput :model-value="c.h" :min="40" :max="1200" :step="10" @change="(v) => updCut(c.id, { h: v })" />
                    </div>
                  </div>
                  <div class="row">
                    <div class="field"><label>沿墙 X<span class="unit">{{ uCode }}</span></label>
                      <DimInput :model-value="c.x" :min="0" :max="Math.max(40, ((fxWall && fxWall.length) || 4200) - c.w)" :step="10" @change="(v) => updCut(c.id, { x: v })" />
                    </div>
                    <div class="field"><label>进深 Y<span class="unit">{{ uCode }}</span></label>
                      <DimInput :model-value="c.y" :min="0" :max="800" :step="10" @change="(v) => updCut(c.id, { y: v })" />
                    </div>
                  </div>
                  <div class="row" v-if="c.shape !== 'circle'">
                    <div class="field"><label>圆角 R<span class="unit">{{ uCode }}</span></label>
                      <DimInput :model-value="c.r" :min="0" :max="Math.min(c.w, c.h) / 2" :step="5" @change="(v) => updCut(c.id, { r: v })" />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- P1：水电点位图例库（独立于功能位，可增删 / 沿墙拖动 / 改离地高） -->
          <div class="sec" data-role="point-section">
            <div class="sec-hd">
              <h3>水电点位</h3>
              <span class="badge">{{ wallPoints.length }} 个</span>
            </div>
            <div class="row">
              <div class="field"><label>点位类型</label>
                <el-select v-model="pointType" size="small" style="width: 100%" data-role="point-type">
                  <el-option v-for="(t, k) in POINT_TYPES" :key="k" :label="t.name" :value="k" />
                </el-select>
              </div>
              <div class="field"><label>操作</label>
                <el-button size="small" style="width: 100%" data-role="add-point" @click="addPoint">＋ 添加点位</el-button>
              </div>
            </div>
            <div v-if="wallPoints.length" class="op-list">
              <button v-for="(pt, pi) in wallPoints" :key="pt.id" class="op-row" :data-point-row="pt.id"
                :class="{ active: store.selection && store.selection.type === 'point' && store.selection.id === pt.id }"
                @click="store.setSelection({ type: 'point', wallId: fxWallId, id: pt.id })">
                <span class="op-ico" :style="{ background: (POINT_TYPES[pt.type] || POINT_TYPES.socket10).color }">{{ (POINT_TYPES[pt.type] || POINT_TYPES.socket10).short }}</span>
                <span class="op-main"><b>{{ (POINT_TYPES[pt.type] || POINT_TYPES.socket10).name }}</b><em>P{{ pi + 1 }} · 沿墙 {{ fmtLength(pt.x) }} · 离地 {{ fmtLength(pt.h) }}</em></span>
                <span class="op-del" title="删除点位" @click.stop="store.removePoint(fxWallId, pt.id)">✕</span>
              </button>
            </div>
          </div>

          <!-- M19：功能位列表 -->
          <div class="sec" data-role="fixture-list">
            <div class="sec-hd"><h3>功能位与水电点位</h3><span class="badge">{{ wallFixtures.length }} 个</span></div>
            <div v-if="wallFixtures.length" class="op-list">
              <button v-for="(f, fi) in wallFixtures" :key="f.id" class="op-row" :data-fixture-row="f.id" @click="store.setSelection({ type: 'fixture', wallId: fxWallId, id: f.id })">
                <span class="op-ico fx">F{{ fi + 1 }}</span>
                <span class="op-main"><b>{{ fixtureName(f) }}</b><em>距左 {{ f.x }} · {{ Math.round(f.w) }}×{{ Math.round(f.h) }} · 净空 {{ fixtureNicheText(f) }}</em></span>
                <span class="op-del" title="删除功能位" @click.stop="store.removeFixture(fxWallId, f.id)">✕</span>
              </button>
            </div>
          </div>
        </template>

        <!-- ===== M19：功能位属性 ===== -->
        <template v-else-if="selType === 'fixture' && selFx">
          <div class="sec">
            <div class="sec-hd">
              <h3>{{ fixtureName(selFx) }}</h3>
              <span class="badge">功能位 · {{ fxSpec.install }}</span>
            </div>
            <div class="field"><label>功能件类型</label>
              <el-select :model-value="selFx.kind" size="small" style="width: 100%" @change="(v) => updFx('kind', v)">
                <el-option v-for="it in FIXTURES" :key="it.id" :label="it.name" :value="it.id" />
              </el-select>
            </div>
            <div class="row">
              <div class="field"><label>距墙左<span class="unit">{{ uCode }}</span></label>
                <DimInput :model-value="selFx.x" :min="0" :max="20000" :step="10" @change="(v) => updFx('x', v)" />
              </div>
              <div class="field"><label>宽<span class="unit">{{ uCode }}</span></label>
                <DimInput :model-value="selFx.w" :min="200" :max="20000" :step="10" @change="(v) => updFx('w', v)" />
              </div>
            </div>
            <div class="row">
              <div class="field"><label>距墙顶<span class="unit">{{ uCode }}</span></label>
                <DimInput :model-value="selFx.y" :min="0" :max="5000" :step="10" @change="(v) => updFx('y', v)" />
              </div>
              <div class="field"><label>高<span class="unit">{{ uCode }}</span></label>
                <DimInput :model-value="selFx.h" :min="0" :max="5000" :step="10" @change="(v) => updFx('h', v)" />
              </div>
            </div>
            <div class="row">
              <div class="field"><label>安装面</label>
                <el-radio-group :model-value="selFx.side" size="small" @change="(v) => updFx('side', v)">
                  <el-radio-button :value="1">正面</el-radio-button>
                  <el-radio-button :value="-1">背面</el-radio-button>
                </el-radio-group>
              </div>
              <div class="field"><label>门板处理</label>
                <el-select :model-value="selFx.front" size="small" style="width: 100%" @change="(v) => updFx('front', v)">
                  <el-option label="同饰面门" value="panel" /><el-option label="自带面板" value="own" /><el-option label="无面板" value="none" />
                </el-select>
              </div>
            </div>
            <div class="field"><label>备注（进点位表）</label>
              <el-input :model-value="selFx.note" size="small" placeholder="型号 / 安装要求" @change="(v) => updFx('note', v)" />
            </div>
            <div class="field"><label>需净空<span class="unit">{{ uCode }}</span></label>
              <div class="flat">{{ fixtureNicheText(selFx) }}</div>
            </div>
          </div>

          <div class="sec" v-if="fxCuts.length">
            <div class="sec-hd"><h3>台面开孔</h3><span class="badge">{{ fxCuts.length }} 个</span></div>
            <div v-for="c in fxCuts" :key="c.id" class="flat">{{ fmtLength(c.w) }} × {{ fmtLength(c.h) }} · R{{ fmtLength(c.r) }} · {{ fmtLength(c.x) }}</div>
          </div>

          <div class="sec">
            <div class="sec-hd"><h3>水电点位</h3><span class="badge">{{ fxPoints.length }} 个</span></div>
            <div v-for="p in fxPoints" :key="p.no" class="flat">{{ p.no }} · {{ p.name }} · 离地 {{ p.h }} · {{ UTILITY_WHERE_NAMES[p.where] || p.where }}</div>
          </div>

          <div class="sec">
            <el-button size="small" style="width: 100%; margin-bottom: 6px" data-role="fx-autofit" @click="autoFitSel">对齐模数（自动调整柜体）</el-button>
            <el-button type="danger" plain style="width: 100%" size="small" @click="delFx">删除该功能位（恢复原柜体）</el-button>
          </div>
        </template>

        <!-- ===== P1：水电点位属性 ===== -->
        <template v-else-if="selType === 'point' && selPoint">
          <div class="sec">
            <div class="sec-hd">
              <h3>{{ (POINT_TYPES[selPoint.type] || POINT_TYPES.socket10).name }}</h3>
              <span class="badge">水电点位</span>
            </div>
            <div class="field"><label>点位类型</label>
              <el-select :model-value="selPoint.type" size="small" style="width: 100%" @change="(v) => updPoint('type', v)">
                <el-option v-for="(t, k) in POINT_TYPES" :key="k" :label="t.name" :value="k" />
              </el-select>
            </div>
            <div class="row">
              <div class="field"><label>沿墙 X<span class="unit">{{ uCode }}</span></label>
                <DimInput :model-value="selPoint.x" :min="0" :max="Math.max(0, ((fxWall && fxWall.length) || 4200))" :step="10"
                  data-role="point-x" @change="(v) => updPoint('x', v)" />
              </div>
              <div class="field"><label>离地高<span class="unit">{{ uCode }}</span></label>
                <DimInput :model-value="selPoint.h" :min="0" :max="Math.max(0, ((fxWall && fxWall.height) || 2800))" :step="10"
                  data-role="point-h" @change="(v) => updPoint('h', v)" />
              </div>
            </div>
            <div class="field"><label>安装面</label>
              <el-radio-group :model-value="selPoint.side" size="small" @change="(v) => updPoint('side', v)">
                <el-radio-button :value="1">正面</el-radio-button>
                <el-radio-button :value="-1">背面</el-radio-button>
              </el-radio-group>
            </div>
          </div>
          <div class="sec">
            <el-button type="danger" plain style="width: 100%" size="small" data-role="point-del" @click="delPoint">删除该点位</el-button>
          </div>
        </template>

        <!-- ===== 门窗洞口（选中后编辑） ===== -->
        <template v-else-if="selType === 'opening' && selOpening">
          <div class="sec">
            <div class="sec-hd">
              <h3>{{ selOpening.kind === 'window' ? '窗洞' : '门洞' }} · {{ Math.round(selOpening.w) }} × {{ Math.round(selOpening.h) }}</h3>
              <span class="badge">{{ (selOpeningWall && selOpeningWall.name) || '墙面' }}</span>
            </div>
            <div class="field"><label>洞口类型</label>
              <el-radio-group :model-value="selOpening.kind" @change="(v) => updOpening('kind', v)">
                <el-radio-button value="door">门洞</el-radio-button>
                <el-radio-button value="window">窗洞</el-radio-button>
              </el-radio-group>
            </div>
            <div class="row">
              <div class="field"><label>洞宽<span class="unit">{{ uCode }}</span></label>
                <DimInput :model-value="selOpening.w" :min="300"
                  :max="Math.min(4000, (selOpeningWall && selOpeningWall.length) || 4000)" :step="10"
                  @change="(v) => updOpening('w', v)" />
              </div>
              <div class="field"><label>洞高<span class="unit">{{ uCode }}</span></label>
                <DimInput :model-value="selOpening.h" :min="300"
                  :max="Math.max(300, ((selOpeningWall && selOpeningWall.height) || 2800) - selOpening.sill)" :step="10"
                  @change="(v) => updOpening('h', v)" />
              </div>
            </div>
            <div class="row" style="margin-top: 8px">
              <div class="field"><label>距墙起点<span class="unit">{{ uCode }}</span></label>
                <DimInput :model-value="selOpening.x" :min="0"
                  :max="Math.max(0, ((selOpeningWall && selOpeningWall.length) || 4200) - selOpening.w)" :step="10"
                  @change="(v) => updOpening('x', v)" />
              </div>
              <div class="field"><label>离地高（窗台）<span class="unit">{{ uCode }}</span></label>
                <DimInput :model-value="selOpening.sill" :min="0"
                  :max="Math.max(0, ((selOpeningWall && selOpeningWall.height) || 2800) - selOpening.h)" :step="10"
                  :disabled="selOpening.kind === 'door'" @change="(v) => updOpening('sill', v)" />
              </div>
            </div>
            <template v-if="selOpening.kind === 'door'">
              <div class="field" style="margin-top: 8px"><label>门扇合页</label>
                <el-radio-group :model-value="selOpening.hinge || 'left'" @change="(v) => updOpening('hinge', v)">
                  <el-radio-button value="left">左开</el-radio-button>
                  <el-radio-button value="right">右开</el-radio-button>
                </el-radio-group>
              </div>
              <div class="field"><label>开启侧</label>
                <el-radio-group :model-value="Number(selOpening.swing) < 0 ? -1 : 1" @change="(v) => updOpening('swing', v)">
                  <el-radio-button :value="1">正面（室内）</el-radio-button>
                  <el-radio-button :value="-1">背面</el-radio-button>
                </el-radio-group>
              </div>
            </template>
            <div class="btn-row" style="margin-top: 10px">
              <el-button size="small" type="danger" plain style="flex: 1" @click="delOpening">删除洞口</el-button>
            </div>
          </div>
        </template>

        <!-- ===== 预留块 ===== -->
        <template v-else-if="selType === 'block' && store.curBlock">
          <div class="sec">
            <h3>预留块（占位矩形）</h3>
            <div class="row">
              <div class="field"><label>宽<span class="unit">{{ uCode }}</span></label>
                <DimInput v-model="store.curBlock.w" :min="100" :step="10" />
              </div>
              <div class="field"><label>高<span class="unit">{{ uCode }}</span></label>
                <DimInput v-model="store.curBlock.h" :min="100" :step="10" />
              </div>
            </div>
            <div class="field"><label>位置</label>
              <div class="flat">x {{ fmtLength(store.curBlock.x) }} · y {{ fmtLength(store.curBlock.y) }}</div>
            </div>
            <!-- v3.7：墙有两个面 -->
            <div class="field"><label>所在面</label>
              <el-radio-group :model-value="store.curBlock.side || 1"
                @change="(v) => store.setObjectSide('block', store.curBlock.id, v)">
                <el-radio-button :value="1">正面</el-radio-button>
                <el-radio-button :value="-1">背面</el-radio-button>
              </el-radio-group>
            </div>

          </div>
        </template>

        <!-- ===== 柜体 ===== -->
        <template v-else-if="selType === 'cabinet' && cb">
          <div class="sec tabs-sec">
            <div class="sec-hd">
              <h3>柜体 · {{ cb.name }}</h3>
              <span class="badge">柜身 {{ Math.round(body.oh) }} × {{ Math.round(body.ow) }}</span>
            </div>
            <div class="ptabs">
              <button v-for="t in CAB_TABS" :key="t[0]" class="ptab" :class="{ active: cabTab === t[0] }"
                @click="cabTab = t[0]">{{ t[1] }}</button>
            </div>
          </div>

          <!-- ---------- 基础：尺寸 / 柜体规格 / 材质 ---------- -->
          <template v-if="cabTab === 'basic'">
            <div class="sec">
              <h3>尺寸</h3>
              <div class="row">
                <div class="field"><label>宽<span class="unit">{{ uCode }}</span></label>
                  <DimInput :model-value="cb.w" :min="100" :step="10" @change="(v) => setCabSize('w', v)" />
                </div>
                <div class="field"><label>高<span class="unit">{{ uCode }}</span></label>
                  <DimInput :model-value="cb.h" :min="100" :step="10" @change="(v) => setCabSize('h', v)" />
                </div>
              </div>
              <div class="row">
                <div class="field"><label>深<span class="unit">{{ uCode }}</span></label>
                  <DimInput v-model="cb.d" :min="100" :step="10" />
                </div>
                <div class="field"><label>板厚<span class="unit">{{ uCode }}</span></label>
                  <DimInput :model-value="cb.specs.thick" :min="9" :max="30" :step="1"
                    @change="(v) => { store.commit(); cb.specs.thick = v; }" />
                </div>
              </div>
            </div>

            <!-- P1：高低台快捷（贴地地柜抬高柜顶 = 抬高该段台面；台面由 counterRuns 实时分段） -->
            <div class="sec" v-if="cbIsFloor && counterCfg.on" data-role="counter-bump">
              <h3>台面抬高</h3>
              <div class="btn-row">
                <el-button size="small" data-role="bump-plus20" @click="bumpTop(20)">＋20</el-button>
                <el-button size="small" data-role="bump-plus60" @click="bumpTop(60)">＋60</el-button>
                <el-button size="small" data-role="bump-minus20" @click="bumpTop(-20)">−20</el-button>
              </div>
            </div>

            <!-- M13：柜内布局模板（按当前柜身净尺寸重排分格，一键套用） -->
            <div class="sec">
              <div class="sec-hd">
                <h3>柜内布局</h3>
                <span class="badge">柜身 {{ Math.round(body.ow) }} × {{ Math.round(body.oh) }}</span>
              </div>
              <div class="ly-grid">
                <button v-for="l in LAYOUTS" :key="l.id" class="ly-btn" :title="l.desc + '（按柜身尺寸自适应，可撤销）'"
                  @click="applyLayout(l.id)">{{ l.name }}</button>
              </div>
            </div>

            <!-- 朝向：绕柜体轮廓中心旋转（v3.6）。0=背板贴墙；90/270=一侧贴墙向房间伸出；180=掉头 -->
            <div class="sec">
              <h3>朝向</h3>
              <!-- v3.7：一面墙两个面 —— 柜子可以挂在任意一面 -->
              <div class="field"><label>所在面</label>
                <el-radio-group :model-value="cb.side || 1"
                  @change="(v) => store.setObjectSide('cabinet', cb.id, v)">
                  <el-radio-button :value="1">正面</el-radio-button>
                  <el-radio-button :value="-1">背面</el-radio-button>
                </el-radio-group>
              </div>
              <div class="row">
                <div class="field"><label>旋转<span class="unit">°</span></label>
                  <DimInput :model-value="cb.rotation || 0" :min="0" :max="359" :step="15" :integer="true" unitless
                    @change="(v) => store.setCabinetRotation(cb.id, v)" />
                </div>
                <div class="field"><label>摆放</label>
                  <div class="flat">{{ cabFacing }}</div>
                </div>
              </div>
              <div class="btn-row" style="margin-top: 6px">
                <el-button v-for="a in [0, 90, 180, 270]" :key="a" size="small"
                  :type="((cb.rotation || 0) === a) ? 'primary' : ''"
                  @click="store.setCabinetRotation(cb.id, a)">{{ a }}°</el-button>
              </div>
              <div class="btn-row" style="margin-top: 6px">
                <el-button size="small" title="逆时针转 90°" @click="store.rotateCabinet(cb.id, -90)">↶ 转</el-button>
                <el-button size="small" title="顺时针转 90°" @click="store.rotateCabinet(cb.id, 90)">↷ 转</el-button>
                <el-button size="small" @click="store.setCabinetRotation(cb.id, 0)">朝向归零</el-button>
                <el-button size="small" title="左右镜像：门开向 / 抽屉 / 圆角 / 陈设一起翻" @click="mirrorCab()">⇋ 镜像</el-button>
              </div>
            </div>

            <div class="sec">
              <h3>柜体规格</h3>
              <div class="row">
                <div class="field"><label>背板</label>
                  <el-select :model-value="cb.specs.back" style="width: 100%" @change="(v) => setPart('back', v)">
                    <el-option value="无背板" label="无背板" />
                    <el-option value="5mm 背板" label="5mm 背板" />
                    <el-option value="9mm 背板" label="9mm 背板" />
                    <el-option value="18mm 背板" label="18mm 背板" />
                  </el-select>
                </div>
                <div class="field"><label>层板前缩<span class="unit">{{ uCode }}</span></label>
                  <DimInput :model-value="cb.specs.inset" :min="0" :max="60" :step="5" @change="(v) => setPart('inset', v)" />
                </div>
              </div>
              <div class="field"><label>背板安装</label>
                <el-radio-group :model-value="cb.specs.backMode || 'overlay'" @change="(v) => setPart('backMode', v)">
                  <el-radio-button value="overlay">外盖贴背</el-radio-button>
                  <el-radio-button value="groove">四边进槽</el-radio-button>
                </el-radio-group>
              </div>
            </div>

            <div class="sec">
              <h3>材质</h3>
              <div class="swatches">
                <div v-for="m in MATERIAL_KEYS" :key="m" class="sw"
                  :class="{ active: cb.cells[0] && cb.cells[0].mat === m }"
                  :style="{ background: matSwatchBg(m) }" @click="setCabMat(m)">
                  <span class="lbl">{{ MATERIALS[m].name }}</span>
                </div>
              </div>
            </div>
          </template>

          <!-- ---------- 收口：顶封 / 脚线 / 封边 / 侧收口 ---------- -->
          <template v-else-if="cabTab === 'seal'">
            <div class="sec">
              <h3>顶封</h3>
              <div class="row">
                <div class="field"><label>顶封板高<span class="unit">{{ uCode }}</span></label>
                  <DimInput :model-value="cb.specs.top" :min="0" :max="300" :step="10" @change="(v) => setGap('top', v)" />
                </div>
                <div class="field"><label>顶板工艺</label>
                  <el-radio-group :model-value="cb.specs.topStyle || 'side'" @change="(v) => setPart('topStyle', v)">
                    <el-radio-button value="side">侧盖顶</el-radio-button>
                    <el-radio-button value="top">顶盖侧</el-radio-button>
                  </el-radio-group>
                </div>
              </div>
              <div class="field" v-if="cb.specs.top > 0"><label>顶部收口</label>
                <el-radio-group :model-value="cb.specs.topFill || 'none'" @change="(v) => setPart('topFill', v)">
                  <el-radio-button v-for="t in TOP_FILL_TYPES" :key="t[0]" :value="t[0]">{{ t[1] }}</el-radio-button>
                </el-radio-group>
              </div>
            </div>

            <div class="sec">
              <h3>脚线</h3>
              <div class="row">
                <div class="field"><label>踢脚线高<span class="unit">{{ uCode }}</span></label>
                  <DimInput :model-value="cb.specs.bottom" :min="0" :max="300" :step="10" @change="(v) => setGap('bottom', v)" />
                </div>
                <div class="field"><label>脚线板高<span class="unit">{{ uCode }}</span></label>
                  <DimInput :model-value="cb.specs.plinthH" :min="0" :max="body.bottom" :step="10"
                    :disabled="!body.bottom" @change="(v) => store.setPlinth(cb, 'plinthH', v)" />
                </div>
              </div>
              <div class="row">
                <div class="field"><label>脚线后退<span class="unit">{{ uCode }}</span></label>
                  <DimInput :model-value="cb.specs.plinthBack" :min="0" :max="cb.d - 150" :step="10"
                    :disabled="!body.bottom" @change="(v) => store.setPlinth(cb, 'plinthBack', v)" />
                </div>
                <div class="field"><label>底部构造</label>
                  <div class="flat">{{ body.bottom > 0 ? (plinthInfo.hasPlinth ? '底座三件' : '纯悬空') : '落地' }}</div>
                </div>
              </div>
            </div>

            <div class="sec">
              <h3>封边与收口</h3>
              <div class="row">
                <div class="field"><label>左侧收口<span class="unit">{{ uCode }}</span></label>
                  <DimInput :model-value="cb.specs.fillL" :min="0" :max="60" :step="5" @change="(v) => setPart('fillL', v)" />
                </div>
                <div class="field"><label>右侧收口<span class="unit">{{ uCode }}</span></label>
                  <DimInput :model-value="cb.specs.fillR" :min="0" :max="60" :step="5" @change="(v) => setPart('fillR', v)" />
                </div>
              </div>
              <div class="field"><label>封边厚度</label>
                <el-select :model-value="cb.specs.band" style="width: 100%" @change="(v) => setPart('band', v)">
                  <el-option v-for="b in BAND_OPTIONS" :key="b" :value="b" :label="b === 0 ? '不封边' : b + ' mm'" />
                </el-select>
              </div>
              <div class="btn-row">
                <el-button size="small" @click="store.extendTo(cb, 'top')">顶到天花</el-button>
                <el-button size="small" @click="store.extendTo(cb, 'bottom')">落到地面</el-button>
                <el-button size="small" @click="store.clearGaps(cb)">留空清零</el-button>
              </div>
            </div>
          </template>

          <!-- ---------- 门板：把手 / 跨格门板 ---------- -->
          <template v-else-if="cabTab === 'door'">
            <div class="sec">
              <h3>把手</h3>
              <div class="field"><label>所有门板把手</label>
                <el-radio-group :model-value="allHandleVal" @change="allHandles">
                  <el-radio-button v-for="h in HANDLE_TYPES" :key="h[0]" :value="h[0]">{{ h[1] }}</el-radio-button>
                </el-radio-group>
              </div>
              <div class="field"><label>所有门板开向</label>
                <div class="btn-row">
                  <el-button size="small" style="flex: 1" @click="allDoors('leaves', 1)">单开</el-button>
                  <el-button size="small" style="flex: 1" @click="allDoors('leaves', 2)">双开</el-button>
                  <el-button size="small" style="flex: 1" @click="allDoors('hinge', 'left')">左开</el-button>
                  <el-button size="small" style="flex: 1" @click="allDoors('hinge', 'right')">右开</el-button>
                </div>
              </div>
            </div>

            <div class="sec">
              <div class="sec-hd">
                <h3>跨格门板</h3>
                <span class="badge">{{ (cb.panels || []).length }} 块</span>
              </div>
              <div class="flat" v-if="!(cb.panels || []).length">选中开放格后可合并相邻格</div>
              <div v-else class="panel-rows">
                <button v-for="p in cb.panels" :key="p.pid" class="panel-row"
                  :class="{ active: store.selection.type === 'panel' && store.selection.pid === p.pid }"
                  @click="store.setSelection({ type: 'panel', id: cb.id, pid: p.pid })">
                  <span class="pr-dot" :style="{ background: matSwatchBg(p.mat) }"></span>
                  <span class="pr-nm">{{ Math.round(p.w) }} × {{ Math.round(p.h) }}</span>
                  <span class="pr-tag">{{ p.leaves === 2 ? '双开' : (p.hinge === 'right' ? '右开' : '左开') }}</span>
                </button>
              </div>
            </div>
          </template>

          <!-- ---------- 其他：开料 / 拉条 / 陈设 ---------- -->
          <template v-else>
            <div class="sec">
              <h3>开料与板件</h3>
              <div class="flat">
                板件 <b>{{ cabSum.pieces }}</b> 块（{{ cabSum.rows }} 种规格）· 板材 <b>{{ cabSum.sheets }}</b> 张 ·
                封边 <b>{{ cabSum.bandM.toFixed(1) }}</b> m
                <template v-if="shelfStat.total">
                  <br>层板 活动 <b>{{ shelfStat.adjustable }}</b> / 固定 <b>{{ shelfStat.fixed }}</b>
                  <template v-if="railList.length"> · 拉条 {{ railList.length }}</template>
                </template>
              </div>
              <div class="row" style="margin-top: 8px">
                <el-button size="small" style="flex: 1" @click="store.setAllShelfType(cb, 'adjustable')">层板全活动</el-button>
                <el-button size="small" style="flex: 1" @click="store.setAllShelfType(cb, 'fixed')">层板全固定</el-button>
              </div>
              <el-button type="primary" plain style="width: 100%; margin-top: 8px" @click="store.openBom()">查看开料单 / BOM</el-button>
            </div>

            <div class="sec">
              <div class="sec-hd">
                <h3>结构加强 · 拉条</h3>
                <span class="badge">{{ railList.length }} 根</span>
              </div>
              <div v-for="r in railList" :key="r.id" class="rail-row">
                <span class="rail-tag" :class="r.dir">{{ r.name }}</span>
                <div class="rail-fields">
                  <div class="field"><label>位置<span class="unit">{{ uCode }}</span></label>
                    <DimInput :model-value="r.pos" :min="0" :max="r.maxPos" :step="10" size="small"
                      @change="(v) => store.setRail(cb, r.id, 'pos', v)" />
                  </div>
                  <div class="field"><label>宽度<span class="unit">{{ uCode }}</span></label>
                    <DimInput :model-value="r.width" :min="30" :max="200" :step="10" size="small"
                      @change="(v) => store.setRail(cb, r.id, 'width', v)" />
                  </div>
                </div>
                <button class="rail-del" title="删除该拉条" @click="store.removeRail(cb, r.id)">✕</button>
              </div>
              <div class="btn-row" :style="{ marginTop: railList.length ? '6px' : '0' }">
                <el-button size="small" @click="store.addRail(cb, 'h')">＋ 横拉条</el-button>
                <el-button size="small" @click="store.addRail(cb, 'v')">＋ 竖拉条</el-button>
              </div>
            </div>

            <div class="sec">
              <div class="sec-hd">
                <h3>柜内陈设</h3>
                <span class="badge" v-if="cabDecor.length">{{ cabDecor.length }} 件</span>
              </div>
              <div v-if="cabDecor.length" class="decor-chips">
                <span v-for="d in cabDecor" :key="d.did" class="decor-chip"
                  :class="{ active: selDecor && selDecor.did === d.did }"
                  @click="store.setSelection({ type: 'decor', id: cb.id, decorId: d.did })">{{ d.name }}</span>
              </div>
              <div class="btn-row" v-if="cabDecor.length" style="margin-top: 8px">
                <el-button size="small" type="danger" plain @click="store.clearDecor(cb)">清空陈设</el-button>
              </div>
            </div>
          </template>
        </template>

        <!-- ===== 单元格 ===== -->
        <template v-else-if="selType === 'board' && cb && selCell">
          <div class="sec">
            <h3>面板 · {{ TYPE_NAMES[selCell.type] }} {{ cellIdx + 1 }}<span v-if="selCell.hidden" class="badge-dim">已隐藏</span></h3>
            <div class="row" data-role="cell-size">
              <div class="field"><label>宽<span class="unit">{{ uCode }}</span></label>
                <DimInput :key="'w' + boardSizeKey" :model-value="selCell.w" :min="MIN_CELL" :step="10" :disabled="!isOpenCell"
                  @change="(v) => setBoardSize('w', v)" />
              </div>
              <div class="field"><label>高<span class="unit">{{ uCode }}</span></label>
                <DimInput :key="'h' + boardSizeKey" :model-value="selCell.h" :min="MIN_CELL" :step="10" :disabled="!isOpenCell"
                  @change="(v) => setBoardSize('h', v)" />
              </div>
            </div>
            <div class="field"><label>面板类型</label>
              <el-radio-group :model-value="selCell.type" @change="setBoardType">
                <el-radio-button v-for="t in PANEL_TYPES" :key="t" :value="t">{{ TYPE_NAMES[t] }}</el-radio-button>
              </el-radio-group>
            </div>
            <div class="field switch-row">
              <label>显示面板</label>
              <el-switch :model-value="!selCell.hidden" size="small"
                @change="store.toggleHidden('cell', cb.id, { index: cellIdx })" />
              <span class="switch-hint">{{ selCell.hidden ? '已隐藏' : '显示中' }}</span>
            </div>
          </div>

          <div class="sec" v-if="isDoor">
            <h3>门板开向</h3>
            <div class="field"><label>门扇</label>
              <el-radio-group :model-value="selCell.leaves === 2 ? 2 : 1" @change="(v) => setDoorCfg('leaves', v)">
                <el-radio-button :value="1">单门板</el-radio-button>
                <el-radio-button :value="2">双门板</el-radio-button>
              </el-radio-group>
            </div>
            <div class="field" v-if="selCell.leaves !== 2"><label>开启方向（合页位置）</label>
              <el-radio-group :model-value="selCell.hinge === 'right' ? 'right' : 'left'" @change="(v) => setDoorCfg('hinge', v)">
                <el-radio-button value="left">左开</el-radio-button>
                <el-radio-button value="right">右开</el-radio-button>
              </el-radio-group>
            </div>
            <div class="field"><label>门板造型 <span class="unit">按扇绘制</span></label>
              <div class="ly-grid">
                <button v-for="ds in DOOR_STYLES" :key="ds.id" class="ly-btn" :class="{ on: (selCell.doorStyle || 'flat') === ds.id }"
                  :title="ds.desc" @click="setBoardDoorStyle(ds.id)">{{ ds.name }}</button>
              </div>
            </div>
          </div>

          <div class="sec">
            <h3>材质与五金</h3>
            <div class="field"><label>材质 / 颜色（单板变更）</label>
              <div class="swatches">
                <div v-for="m in MATERIAL_KEYS" :key="m" class="sw" :class="{ active: selCell.mat === m }" :style="{ background: matSwatchBg(m) }" @click="setBoardMat(m)">
                  <span class="lbl">{{ MATERIALS[m].name }}</span>
                </div>
              </div>
            </div>
            <div class="field"><label>把手</label>
              <el-radio-group :model-value="selCell.handle || 'none'" :disabled="isOpenCell" @change="setBoardHandle">
                <el-radio-button v-for="h in HANDLE_TYPES" :key="h[0]" :value="h[0]">{{ h[1] }}</el-radio-button>
              </el-radio-group>
            </div>
          </div>

          <!-- 两个开放格共用一块门板：上下或左右贴边的格都能合 -->
          <div class="sec" v-if="isOpenCell && mergeOpts.length">
            <h3>合并门板</h3>
            <div class="btn-row">
              <el-button v-for="o in mergeOpts" :key="o.index" size="small"
                @click="store.mergePanel(cb, cellIdx, o.index)">
                ＋ {{ o.dir === 'h' ? '左右' : '上下' }}共用 · {{ Math.round(o.rect.w) }}×{{ Math.round(o.rect.h) }}
              </el-button>
            </div>
          </div>
        </template>

        <!-- ===== 跨格门板 ===== -->
        <template v-else-if="selType === 'panel' && cb && selPanel">
          <div class="sec">
            <div class="sec-hd">
              <h3>合并门板</h3>
              <span class="badge">{{ fmtDims(selPanel.w, selPanel.h) }}</span>
            </div>
            <div class="field"><label>门扇</label>
              <el-radio-group :model-value="selPanel.leaves === 2 ? 2 : 1" @change="(v) => setPanelCfg('leaves', v)">
                <el-radio-button :value="1">单门板</el-radio-button>
                <el-radio-button :value="2">双门板</el-radio-button>
              </el-radio-group>
            </div>
            <div class="field" v-if="selPanel.leaves !== 2"><label>开启方向</label>
              <el-radio-group :model-value="selPanel.hinge === 'right' ? 'right' : 'left'" @change="(v) => setPanelCfg('hinge', v)">
                <el-radio-button value="left">左开</el-radio-button>
                <el-radio-button value="right">右开</el-radio-button>
              </el-radio-group>
            </div>
            <div class="field"><label>把手</label>
              <el-radio-group :model-value="selPanel.handle || 'bar'" @change="(v) => setPanelCfg('handle', v)">
                <el-radio-button v-for="h in HANDLE_TYPES" :key="h[0]" :value="h[0]">{{ h[1] }}</el-radio-button>
              </el-radio-group>
            </div>
            <div class="field"><label>门板造型</label>
              <div class="ly-grid">
                <button v-for="ds in DOOR_STYLES" :key="ds.id" class="ly-btn" :class="{ on: (selPanel.doorStyle || 'flat') === ds.id }"
                  :title="ds.desc" @click="setPanelCfg('doorStyle', ds.id)">{{ ds.name }}</button>
              </div>
            </div>
            <div class="field"><label>面板材质</label>
              <div class="swatches">
                <div v-for="m in MATERIAL_KEYS" :key="m" class="sw" :class="{ active: selPanel.mat === m }"
                  :style="{ background: matSwatchBg(m) }" @click="setPanelCfg('mat', m)">
                  <span class="lbl">{{ MATERIALS[m].name }}</span>
                </div>
              </div>
            </div>
            <div class="field switch-row">
              <label>显示门板</label>
              <el-switch :model-value="!partHidden(cb, 'spanPanels')" size="small"
                @change="store.toggleHidden('part', cb.id, { part: 'spanPanels' })" />
              <span class="switch-hint">{{ partHidden(cb, 'spanPanels') ? '已隐藏' : '显示中' }}</span>
            </div>
            <el-button type="danger" plain style="width: 100%; margin-top: 10px"
              @click="store.splitPanel(cb, selPanel.pid)">拆回两个开放格</el-button>
          </div>
        </template>

        <!-- ===== 柜内陈设 ===== -->
        <template v-else-if="selType === 'decor' && cb && selDecor">
          <div class="sec">
            <div class="sec-hd">
              <h3>陈设 · {{ selDecor.name }}</h3>
              <span class="badge">{{ cb.name }}</span>
            </div>
            <div class="row">
              <div class="field"><label>宽<span class="unit">{{ uCode }}</span></label>
                <DimInput :model-value="selDecor.w" :min="40" :max="cb.w" :step="10"
                  @change="(v) => store.setDecorSize(cb, selDecor.did, 'w', v)" />
              </div>
              <div class="field"><label>高<span class="unit">{{ uCode }}</span></label>
                <DimInput :model-value="selDecor.h" :min="30" :max="cb.h" :step="10"
                  @change="(v) => store.setDecorSize(cb, selDecor.did, 'h', v)" />
              </div>
            </div>
            <div class="row">
              <div class="field"><label>进深<span class="unit">{{ uCode }}</span></label>
                <DimInput :model-value="selDecor.d" :min="10" :max="cb.d" :step="10"
                  @change="(v) => store.setDecorSize(cb, selDecor.did, 'd', v)" />
              </div>
              <div class="field"><label>位置</label>
                <div class="flat">{{ MOUNT_NAMES[decorZoneOf(cb, selDecor)] || '柜内' }} · x {{ selDecor.x }} · y {{ selDecor.y }}</div>
              </div>
            </div>
            <!-- 离墙距离：把物品沿深度轴（Z）前后移动，并吸附到墙面 / 柜体表面 -->
            <div class="field" v-if="decorDepth">
              <label>离墙距离<span class="unit">{{ uCode }}</span></label>
              <DimInput :model-value="decorDepth.z" :min="decorDepth.baseZ" :max="decorDepth.baseZ + decorDepth.max" :step="10"
                @change="(v) => store.setDecorDepth(cb, selDecor.did, v, { absolute: true, snap: true })" />
            </div>
            <!-- 朝向：绕 Y 轴旋转，枢轴是模型几何中心（位置 / 拾取口径不变） -->
            <div class="field">
              <label>朝向<span class="unit">°</span></label>
              <DimInput :model-value="selDecor.rotY || 0" :min="0" :max="359" :step="15" :integer="true" unitless
                @change="(v) => store.setDecorRotation(cb, selDecor.did, v)" />
              <div class="btn-row" style="margin-top: 6px">
                <el-button v-for="a in [0, 90, 180, 270]" :key="a" size="small"
                  :type="(selDecor.rotY || 0) === a ? 'primary' : ''"
                  @click="store.setDecorRotation(cb, selDecor.did, a)">{{ a }}°</el-button>
              </div>
            </div>
            <div class="btn-row" style="margin-top: 8px">
              <el-button size="small" @click="store.resetDecorSize(cb, selDecor.did)">恢复原尺寸</el-button>
              <el-button size="small" @click="store.setDecorRotation(cb, selDecor.did, 0)">朝向归零</el-button>
              <el-button size="small" type="danger" plain @click="store.removeDecor(cb, selDecor.did)">删除</el-button>
            </div>
          </div>
        </template>

        <!-- ===== 分格线 ===== -->
        <template v-else-if="selType === 'divider' && cb">
          <div class="sec">
            <h3>{{ store.selection.dir === 'h' ? '层板（横向分隔）' : '中竖板（纵向分隔）' }}</h3>
            <div class="field"><label>位置<span class="unit">{{ uCode }}</span></label>
              <DimInput :model-value="store.selection.pos" disabled />
            </div>
            <div class="field"><label>板厚<span class="unit">{{ uCode }}</span></label>
              <DimInput :model-value="cb.specs.thick" disabled />
            </div>
            <div class="field" v-if="store.selection.dir === 'h'"><label>层板类型</label>
              <el-radio-group :model-value="divShelfType" @change="(v) => store.setShelfType(cb, store.selection.pos, v)">
                <el-radio-button value="adjustable">活动层板</el-radio-button>
                <el-radio-button value="fixed">固定层板</el-radio-button>
              </el-radio-group>
            </div>
            <div class="field"><label>操作</label>
              <el-button type="danger" plain style="width: 100%" @click="store.deleteSelection()">删除该{{ store.selection.dir === 'h' ? '层板' : '中竖板' }}</el-button>
            </div>
          </div>
        </template>
      </div>
    </div>

    <div class="part bottom">
      <div class="preset-tabs" ref="tabStrip"
        @pointerdown="onTabsPointerDown" @click.capture="onTabsClickCapture" @wheel="onTabsWheel">
        <button class="pt-tab" :class="{ active: tab === 'scene' }" @click="tab = 'scene'">场景</button>
        <button class="pt-tab" :class="{ active: tab === 'fixture' }" @click="tab = 'fixture'">功能件</button>
        <button v-for="t in DECOR_TABS" :key="t.id" class="pt-tab" :class="{ active: tab === t.id }"
          @click="tab = t.id">{{ t.name }}</button>
      </div>

      <template v-if="tab === 'scene'">
        <div class="scene-opts" data-role="scene-opts">
          <el-checkbox v-model="sceneOpts.dishwasher" size="small" data-role="scene-opt-dishwasher">洗碗机</el-checkbox>
          <el-checkbox v-model="sceneOpts.steamOven" size="small" data-role="scene-opt-steam">蒸烤箱</el-checkbox>
          <el-checkbox v-model="sceneOpts.fridge" size="small" data-role="scene-opt-fridge">冰箱</el-checkbox>
        </div>
        <div class="scenes">
          <button v-for="sc in SCENES" :key="sc.id" class="scene-card" :title="sc.desc"
            @click="applyScene(sc.id)">
            <b>{{ sc.name }}</b>
          </button>
        </div>
      </template>

      <template v-else-if="tab === 'fixture'">
        <div class="fx-cats">
          <button v-for="c in FIXTURE_CATS" :key="c.id" class="fx-cat" :class="{ active: fxCat === c.id }" @click="fxCat = c.id">{{ c.name }}</button>
        </div>
        <div class="decors">
          <div v-for="it in FIXTURES.filter(f => f.cat === fxCat)" :key="it.id" class="decor-card"
            :title="`${it.name} · 面板 ${it.panel.w}×${it.panel.h} · 净空 ${it.niche.w}×${it.niche.h}×${it.niche.d} mm`"
            @click="addFx(it.id)">
            <span class="dc-ico" v-html="fxGlyph(it.id)"></span>
            <span class="dc-name">{{ it.name }}</span>
          </div>
        </div>
      </template>

      <template v-else-if="tab === 'cabinet'">
        <div class="presets">
          <div v-for="(p, i) in PRESETS" :key="p.id" class="preset-card" @click="store.createCabinetFromPreset(i)">
            <svg viewBox="0 0 48 44" v-html="PRESET_SVGS[p.id]"></svg>
            <span>{{ p.name }}</span>
          </div>
        </div>
      </template>

      <template v-else>
        <div class="decors">
          <div v-for="it in decorList" :key="it.id" class="decor-card" draggable="true"
            :title="`${it.name} ${it.w}×${it.h}×${it.d} mm —— 拖进柜子，或点一下放进当前柜体`"
            @dragstart="onDecorDrag($event, it)" @click="quickAddDecor(it)">
            <span class="dc-ico" v-html="decorCardSvg(it)"></span>
            <span class="dc-name">{{ it.name }}</span>
          </div>
        </div>
      </template>
    </div>
  </aside>
</template>

<style scoped>
.right {
  width: var(--right-w);
  background: var(--panel);
  border-left: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  box-shadow: -1px 0 0 rgba(16, 24, 40, 0.02);
  transition: background 0.25s;
}
.part.top { flex: 1; overflow-y: auto; border-bottom: 1px solid var(--border); }
/* 底部预置区：给标签栏 + 分类 + 卡片留出稳定的可视高度，内容各自独立滚动 */
.part.bottom { height: 34%; min-height: 196px; display: flex; flex-direction: column; }
.props { padding: 0 16px 16px; }
.sec { border-bottom: 1px solid var(--border); padding: 12px 0; }
.sec:last-child { border-bottom: none; }
.sec-hd { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
.sec-hd h3 { margin-bottom: 0; }
h3 {
  font-size: 11px;
  color: var(--text-3);
  font-weight: 700;
  margin-bottom: 10px;
  letter-spacing: 0.08em;
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  white-space: nowrap;
}
h3::before {
  content: '';
  width: 3px;
  height: 11px;
  border-radius: 2px;
  background: var(--accent);
  opacity: 0.85;
  flex-shrink: 0;
}
.badge {
  display: inline-block;
  font-size: 10px;
  color: var(--text-3);
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  padding: 2px 8px;
  white-space: nowrap;
  line-height: 1.4;
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
}
.field { margin-bottom: 9px; }
.field:last-child { margin-bottom: 0; }
.field label { display: block; font-size: 12px; color: var(--text-2); margin-bottom: 5px; }
.field label .unit { float: right; color: var(--text-3); font-weight: 400; font-size: 10.5px; }
.row { display: flex; gap: 8px; }
/* flex 子项默认 min-width:auto，会被输入框的固有宽度顶住 —— 两列并排时
 * 直接撑出 100px 溢出（墙宽/墙高那对最明显）。必须显式放开下限。 */
.row .field { flex: 1; min-width: 0; }
.row .field :deep(.dim), .row .field :deep(.el-input), .row .field :deep(.el-select) { min-width: 0; }
.flat {
  font-size: 11.5px;
  color: var(--text-2);
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 7px;
  padding: 6px 9px;
  line-height: 1.55;
}
.field :deep(.el-radio-group) { flex-wrap: wrap; gap: 4px 0; }
.field :deep(.el-radio-button__inner) { padding: 6px 9px; font-size: 11px; }
.btn-row { display: flex; gap: 6px; flex-wrap: wrap; }
.btn-row :deep(.el-button) { margin-left: 0; }
.btn-row.four { gap: 5px; flex-wrap: nowrap; }
.btn-row.four :deep(.el-button) {
  flex: 1;
  min-width: 0;
  padding-left: 2px;
  padding-right: 2px;
  font-size: 11.5px;
}

/* 拉条清单 */
.rail-row {
  display: flex;
  align-items: flex-end;
  gap: 6px;
  padding: 8px 9px;
  margin-bottom: 6px;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: var(--surface-2);
}
.rail-tag {
  flex-shrink: 0;
  align-self: center;
  padding: 2px 7px;
  border-radius: 5px;
  font-size: 10px;
  color: #fff;
  background: #7C93AD;
  font-weight: 600;
  letter-spacing: 0.04em;
}
.rail-tag.v { background: #6E88A3; }
.rail-fields { flex: 1; display: flex; gap: 6px; min-width: 0; }
.rail-fields .field { flex: 1; margin-bottom: 0; min-width: 0; }
.rail-fields .field label { font-size: 10.5px; margin-bottom: 3px; }
.rail-del {
  flex-shrink: 0;
  width: 22px;
  height: 22px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--panel);
  color: var(--text-3);
  font-size: 10px;
  line-height: 1;
  cursor: pointer;
  transition: color var(--dur-1) var(--ease), border-color var(--dur-1) var(--ease);
}
.rail-del:hover { color: var(--danger); border-color: var(--danger); }

/* 柜体属性 Tab：分段控件 */
.tabs-sec {
  position: sticky;
  top: 0;
  z-index: 5;
  background: var(--panel);
  margin: 0 -16px;
  padding: 12px 16px 10px;
  border-bottom: 1px solid var(--border);
}
.ptabs {
  display: flex;
  gap: 2px;
  padding: 3px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 10px;
}
.ptab {
  flex: 1;
  padding: 5px 0;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--text-2);
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1.45;
  cursor: pointer;
  transition: background var(--dur-1) var(--ease), color var(--dur-1) var(--ease),
    box-shadow var(--dur-1) var(--ease);
}
.ptab:hover { color: var(--text); }
.ptab.active {
  background: var(--panel);
  color: var(--text);
  font-weight: 600;
  box-shadow: 0 1px 2px rgba(16, 24, 40, 0.08), 0 0 0 1px var(--border);
}

.panel-rows { display: flex; flex-direction: column; gap: 5px; }
.panel-row {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 9px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--input-bg);
  color: var(--text-2);
  font-size: 11.5px;
  text-align: left;
  cursor: pointer;
  transition: border-color var(--dur-1) var(--ease), background var(--dur-1) var(--ease);
}
.panel-row:hover { border-color: var(--ink-300); }
.panel-row.active { border-color: var(--accent); background: var(--card-active-bg); color: var(--text); }
.panel-row .pr-dot { width: 12px; height: 12px; border-radius: 3px; flex-shrink: 0; box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.12); }
.panel-row .pr-nm { flex: 1; }
.panel-row .pr-tag { font-size: 10px; color: var(--text-3); }
.panel-row.active .pr-tag { color: var(--accent); }

.switch-row { display: flex; align-items: center; gap: 8px; }
.switch-row label { margin-bottom: 0; flex: 1; }
.switch-hint { font-size: 11px; color: var(--text-3); }
.badge-dim {
  margin-left: 6px;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--surface-2);
  color: var(--text-3);
  font-size: 10px;
  font-weight: 400;
  letter-spacing: 0;
}

/* 材质色块 */
.swatches { display: flex; gap: 7px; flex-wrap: wrap; }
.sw {
  width: 36px;
  height: 36px;
  border-radius: 9px;
  border: 2px solid transparent;
  cursor: pointer;
  position: relative;
  transition: transform var(--dur-1) var(--ease), box-shadow var(--dur-1) var(--ease),
    border-color var(--dur-1) var(--ease);
  overflow: hidden;
  box-shadow: 0 1px 2px rgba(16, 24, 40, 0.08);
}
.sw:hover { transform: translateY(-1px); box-shadow: 0 4px 10px -2px rgba(16, 24, 40, 0.22); }
.sw.active {
  border-color: var(--panel);
  box-shadow: 0 0 0 1.5px var(--primary), 0 2px 6px rgba(16, 24, 40, 0.18);
}
.sw::after { content: ''; position: absolute; inset: 0; box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.08); border-radius: 7px; }
.sw .lbl {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  font-size: 8px;
  color: rgba(0, 0, 0, 0.52);
  background: rgba(255, 255, 255, 0.62);
  text-align: center;
  line-height: 1.25;
  z-index: 1;
  backdrop-filter: blur(2px);
}
:global(:root[data-theme='dark']) .sw .lbl { color: rgba(255, 255, 255, 0.82); background: rgba(0, 0, 0, 0.4); }

/* 底部预置区 */
.part-hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-2);
}
.presets {
  flex: 1;
  min-height: 0;
  padding: 8px 10px 10px;
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 8px;
  overflow-y: auto;
  align-content: start;
}

/* ---------- 预置模块：Tab ---------- */
.preset-tabs {
  display: flex;
  flex-wrap: nowrap;
  gap: 4px;
  padding: 9px 10px 8px;
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: thin;
  scroll-behavior: auto;
  cursor: grab;
  user-select: none;
  -webkit-user-select: none;
  touch-action: pan-x;
}
.preset-tabs::-webkit-scrollbar { height: 5px; }
.preset-tabs::-webkit-scrollbar-thumb { background: var(--ink-300); border-radius: 3px; }
.preset-tabs.dragging { cursor: grabbing; }
.pt-tab {
  flex: 0 0 auto;
  white-space: nowrap;
  padding: 4px 10px;
  border: 1px solid transparent;
  border-radius: var(--radius-pill);
  background: var(--surface-2);
  color: var(--text-2);
  font-size: 11px;
  font-weight: 500;
  line-height: 1.5;
  cursor: pointer;
  transition: background var(--dur-1) var(--ease), color var(--dur-1) var(--ease),
    border-color var(--dur-1) var(--ease), box-shadow var(--dur-1) var(--ease);
}
.pt-tab:hover { color: var(--text); background: var(--active-bg); }
.pt-tab.active {
  background: var(--primary);
  border-color: var(--primary);
  color: var(--on-primary);
  font-weight: 600;
  box-shadow: 0 1px 2px rgba(16, 24, 40, 0.18);
}

/* ---------- 预置模块：陈设卡片 ---------- */
.decors {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 9px 10px 10px;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 7px;
  align-content: start;
}
.decor-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 7px 5px 6px;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: var(--input-bg);
  cursor: grab;
  transition: border-color var(--dur-1) var(--ease), box-shadow var(--dur-1) var(--ease),
    transform var(--dur-1) var(--ease);
  user-select: none;
}
.decor-card:hover {
  border-color: var(--ink-300);
  box-shadow: 0 4px 12px -4px rgba(16, 24, 40, 0.18);
  transform: translateY(-1px);
}
.decor-card:active { cursor: grabbing; transform: scale(0.97); }
.decor-card .dc-ico { display: block; width: 100%; height: 34px; }
.decor-card .dc-ico :deep(svg) { width: 100%; height: 100%; display: block; }
.decor-card .dc-name { font-size: 10px; color: var(--text-2); line-height: 1.3; text-align: center; }

/* 柜体属性里的陈设清单 */
.decor-chips { display: flex; flex-wrap: wrap; gap: 5px; }
.decor-chip {
  padding: 3px 9px;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: var(--input-bg);
  font-size: 11px;
  color: var(--text-2);
  cursor: pointer;
  transition: border-color var(--dur-1) var(--ease), color var(--dur-1) var(--ease),
    background var(--dur-1) var(--ease);
}
.decor-chip:hover { border-color: var(--ink-300); color: var(--text); }
.decor-chip.active { border-color: var(--accent); background: var(--card-active-bg); color: var(--text); font-weight: 600; }
.preset-card {
  border: 1px solid var(--border);
  border-radius: 9px;
  padding: 7px 6px 6px;
  cursor: pointer;
  text-align: center;
  background: var(--input-bg);
  transition: border-color var(--dur-1) var(--ease), box-shadow var(--dur-1) var(--ease),
    transform var(--dur-1) var(--ease), background var(--dur-1) var(--ease);
}
.preset-card:hover {
  border-color: var(--ink-300);
  background: var(--panel);
  box-shadow: 0 4px 12px -4px rgba(16, 24, 40, 0.18);
  transform: translateY(-1px);
}
.preset-card svg { width: 100%; height: 44px; display: block; margin-bottom: 3px; }
.preset-card span { font-size: 10px; color: var(--text-2); }

/* M13：柜内布局模板按钮 */
/* M18：门窗洞口列表 */
.op-list { display: flex; flex-direction: column; gap: 5px; margin-top: 8px; }
.op-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 7px 8px;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: var(--input-bg);
  color: var(--text-2);
  text-align: left;
  cursor: pointer;
  transition: border-color var(--dur-1) var(--ease), background var(--dur-1) var(--ease);
}
.op-row:hover { border-color: var(--ink-300); }
.op-row.active { border-color: var(--accent); background: var(--card-active-bg); color: var(--text); }
/* P1：手工开孔可展开编辑 */
.cut-item { display: flex; flex-direction: column; gap: 4px; }
.cut-edit {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 9px 10px;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: var(--surface-2);
}
.cut-edit .field { margin-bottom: 0; }
.op-ico {
  flex-shrink: 0;
  width: 24px;
  height: 24px;
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 700;
  color: #fff;
  background: #b98a4d;
}
.op-ico.window { background: #5b8fbf; }
/* M19：功能位列表 / 功能件分类 */
.op-ico.fx { background: #3f7f74; font-size: 10px; letter-spacing: -0.3px; }
.fx-cats {
  display: flex;
  flex-wrap: nowrap;
  gap: 4px;
  padding: 8px 10px;
  flex-shrink: 0;
  overflow-x: auto;
  scrollbar-width: thin;
  touch-action: pan-x;
}
.fx-cats::-webkit-scrollbar { height: 4px; }
.fx-cats::-webkit-scrollbar-thumb { background: var(--ink-300); border-radius: 3px; }
.fx-cat {
  flex: 0 0 auto;
  white-space: nowrap;
  padding: 4px 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: var(--surface-2);
  color: var(--text-2);
  font-size: 11px;
  line-height: 1.5;
  cursor: pointer;
  transition: background var(--dur-1) var(--ease), color var(--dur-1) var(--ease),
    border-color var(--dur-1) var(--ease);
}
.fx-cat:hover { color: var(--text); background: var(--active-bg); }
.fx-cat.active {
  background: var(--primary);
  border-color: var(--primary);
  color: var(--on-primary);
  font-weight: 600;
}
.op-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.op-main b { font-size: 12px; font-weight: 600; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.op-main em { font-style: normal; font-size: 10.5px; color: var(--text-3); font-variant-numeric: tabular-nums; }
.op-del {
  flex-shrink: 0;
  width: 20px;
  height: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 5px;
  font-size: 11px;
  color: var(--text-3);
}
.op-del:hover { background: var(--danger-soft); color: var(--danger); }

.ly-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.ly-btn {
  height: 30px;
  border-radius: 7px;
  border: 1px solid var(--border-strong);
  background: var(--input-bg);
  color: var(--text-2);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  transition: border-color var(--dur-1) var(--ease), color var(--dur-1) var(--ease),
    background var(--dur-1) var(--ease), box-shadow var(--dur-1) var(--ease);
}
.ly-btn:hover {
  border-color: var(--ink-300);
  color: var(--text);
  background: var(--surface-2);
}
.ly-btn.on {
  border-color: var(--accent);
  color: var(--text);
  background: var(--card-active-bg);
  font-weight: 600;
  box-shadow: inset 0 0 0 1px rgba(156, 101, 8, 0.16);
}

/* M13：场景模板卡片 */
.scenes { flex: 1; min-height: 0; padding: 9px 10px 10px; display: flex; flex-direction: column; gap: 7px; overflow-y: auto; }
/* P1：场景可选件（厨房勾选 洗碗机 / 蒸烤箱 / 冰箱） */
.scene-opts { display: flex; flex-wrap: wrap; gap: 2px 12px; padding: 8px 12px 0; }
.scene-opts :deep(.el-checkbox) { margin-right: 0; height: 22px; }
.scene-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 9px 11px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--input-bg);
  cursor: pointer;
  text-align: left;
  transition: border-color var(--dur-1) var(--ease), box-shadow var(--dur-1) var(--ease),
    transform var(--dur-1) var(--ease), background var(--dur-1) var(--ease);
}
.scene-card:hover {
  border-color: var(--ink-300);
  background: var(--panel);
  box-shadow: 0 4px 12px -4px rgba(16, 24, 40, 0.18);
  transform: translateY(-1px);
}
.scene-card b { font-size: 12.5px; color: var(--text); font-weight: 600; }
</style>
