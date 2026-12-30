<script setup>
import { computed, ref, nextTick } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { useDesignStore } from '../store/design.js';
import { cabinetDividers, shelfTypeOf, railsOf } from '../core/cabinet.js';
import { matFill } from '../utils/color.js';
import { TYPE_NAMES } from '../data/presets.js';
import { openingName, openingSizeText } from '../core/openings.js';
import { fmtDims, fmtLength } from '../core/prefs.js';

const store = useDesignStore();

const FIXED_PARTS = [
  ['left', '左侧板'],
  ['right', '右侧板'],
  ['top', '顶板'],
  ['bottom', '底板'],
  ['back', '背板'],
];

/* 展开状态：默认全部展开，独立于数据，撤销/重做不影响 */
const collapsed = ref({});
const allCollapsed = ref(false);

function isOpen(key) {
  return !allCollapsed.value && collapsed.value[key] !== true;
}
function toggle(key) {
  collapsed.value = { ...collapsed.value, [key]: !collapsed.value[key] };
}

/* ---- 画布重命名（双击就地编辑） ---- */
const editingIdx = ref(-1);
const editingName = ref('');

async function startRename(i) {
  editingIdx.value = i;
  editingName.value = store.canvases[i].name;
  await nextTick();
  const inp = document.querySelector('.canvas-item .rename input');
  if (inp) { inp.focus(); inp.select(); }
}
function commitRename() {
  if (editingIdx.value < 0) return;
  store.renameCanvas(editingIdx.value, editingName.value);
  editingIdx.value = -1;
}

/* ---- 画布菜单 ---- */
async function onCanvasCmd(cmd, i) {
  if (cmd === 'rename') { startRename(i); return; }
  if (cmd === 'clear') {
    try {
      await ElMessageBox.confirm('清空后本画布的柜体与预留块都会被移除（墙尺寸保留），可用 Ctrl+Z 撤销。', '清空画布', {
        confirmButtonText: '清空', cancelButtonText: '取消', type: 'warning',
      });
      store.clearCanvas();
      ElMessage.success('画布已清空');
    } catch (e) { /* 取消 */ }
    return;
  }
  if (cmd === 'reset') {
    try {
      await ElMessageBox.confirm('重置会清空柜体，并把墙尺寸恢复为 4200 × 2800 mm，可用 Ctrl+Z 撤销。', '重置画布', {
        confirmButtonText: '重置', cancelButtonText: '取消', type: 'warning',
      });
      store.resetCanvas();
      ElMessage.success('画布已重置');
    } catch (e) { /* 取消 */ }
  }
}

function dividersOf(cb) { return cabinetDividers(cb); }

function isBlockActive(b) {
  return store.selection && store.selection.type === 'block' && store.selection.id === b.id;
}
function isCabinetActive(cb) {
  return store.selection && store.selection.type === 'cabinet' && store.selection.id === cb.id;
}
function isBoardActive(cb, i) {
  return store.selection && store.selection.type === 'board' && store.selection.id === cb.id && store.selection.boardIndex === i;
}
function isDividerActive(cb, dir, pos) {
  return store.selection && store.selection.type === 'divider' && store.selection.id === cb.id && store.selection.dir === dir && Math.abs(store.selection.pos - pos) < 0.5;
}
function isDecorActive(cb, d) {
  const s = store.selection;
  return !!s && s.type === 'decor' && s.id === cb.id && s.decorId === d.did;
}
function isPanelActive(cb, p) {
  const s = store.selection;
  return !!s && s.type === 'panel' && s.id === cb.id && s.pid === p.pid;
}
/* M18：门窗洞口（挂在墙段上，选中态带 wallId） */
function isOpeningActive(wallId, op) {
  const s = store.selection;
  return !!s && s.type === 'opening' && s.id === op.id && (!s.wallId || s.wallId === wallId);
}
function removeOpeningOn(wallId, op) {
  ensureActiveWall(wallId);
  store.removeOpening(wallId, op.id);
}
function divHidden(cb, dir, pos) {
  return ((cb.specs && cb.specs.hideDividers) || []).includes(dir + ':' + Math.round(pos));
}
function partHidden(cb, p) {
  return !!(cb.specs && cb.specs.hideParts && cb.specs.hideParts[p]);
}

const empty = computed(() => {
  const r = store.room;
  return !r || ((r.blocks || []).length === 0 && (r.cabinets || []).length === 0);
});

/* ---------- M2.1：三级图层树（空间 → 墙体 → 该墙下的柜体/块） ----------
 * 空间行 = 顶部「画布列表」；这里负责「当前空间全部墙体 + 每面墙自己的对象」。
 * 墙体行不能用 .row、删除按钮不能用 .del：qa/regression10.js 按
 * 「.layer-tree .row 数 - 1」校验每行都有删除按钮，语义不同的行要独立类名。 */
const rootName = computed(() => {
  const r = store.room;
  return (r && r.name) || (store.wall && store.wall.name) || '画布';
});
function isActiveWall(wallId) {
  return store.activeWallId === wallId;
}
/* 非活动墙上的对象：先切到它所属的墙，再复用原有（依赖活动墙视图的）逻辑 */
function ensureActiveWall(wallId) {
  if (wallId && store.activeWallId !== wallId) store.selectWall(wallId);
}
function selectOnWall(wallId, sel) {
  ensureActiveWall(wallId);
  store.setSelection(sel);
}
function beginRenameOn(ev, wallId, key, target, fallback) {
  ensureActiveWall(wallId);
  beginRename(ev, key, target, fallback);
}
function delLayerOn(wallId, target, cb, cell) {
  ensureActiveWall(wallId);
  delLayer(target, cb, cell);
}
function toggleOn(wallId, kind, id, extra) {
  ensureActiveWall(wallId);
  store.toggleHidden(kind, id, extra);
}

/* ---------- M2.1：删除墙体（级联）/ 删除画布（空间） ---------- */
async function confirmDeleteWall(wallId) {
  if (store.wallCount <= 1) { ElMessage.info('至少保留一面墙'); return; }
  const grp = (store.wallsWithObjects || []).find((g) => g.wallId === wallId);
  const n = grp ? grp.cabinets.length + grp.blocks.length : 0;
  const nm = (grp && grp.wall && grp.wall.name) || '这面墙';
  try {
    await ElMessageBox.confirm(
      `「${nm}」下的 ${n} 个柜体 / 预留块会一起删除，可用 Ctrl+Z 撤销。`,
      '删除墙体',
      { confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning' },
    );
  } catch (e) { return; }
  if (typeof store.deleteWall === 'function' && store.deleteWall(wallId)) {
    ElMessage.success(`已删除「${nm}」`);
  }
}
async function confirmDeleteCanvas(i) {
  if (store.canvases.length <= 1) { ElMessage.info('至少保留一个画布'); return; }
  const c = store.canvases[i];
  if (!c) return;
  const n = (c.cabinets || []).length + (c.blocks || []).length;
  try {
    await ElMessageBox.confirm(
      `删除「${c.name}」后其中 ${n} 个柜体 / 预留块会一起删除，可用 Ctrl+Z 撤销。`,
      '删除画布',
      { confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning' },
    );
  } catch (e) { return; }
  if (typeof store.deleteCanvas === 'function' && store.deleteCanvas(i)) {
    ElMessage.success('画布已删除');
  }
}

/* ---------- 图层：更名 / 删除 ----------
 * 双击名称进入编辑（contenteditable），点击任意位置失焦即提交；
 * Enter 提交、Esc 放弃。板件/层板/单元格是派生的，名字存 specs.labels。 */
const editingKey = ref('');
/* 更名用「浮在行上的 input」而不是 contenteditable：
 * contenteditable 在中文输入法下会丢焦点，也会被列表重渲染打断。 */
const editing = ref(null);   // { key, target, name, left, top, width }
const renameInput = ref(null);
function labelOf(cb, key, fallback) {
  const map = (cb && cb.specs && cb.specs.labels) || {};
  return map[key] || fallback;
}
async function beginRename(ev, key, target, fallback) {
  ev.stopPropagation();
  const host = ev.currentTarget;
  const box = host.getBoundingClientRect();
  const tree = host.closest('.layer-tree').getBoundingClientRect();
  editingKey.value = key;
  editing.value = {
    key, target,
    name: String(fallback == null ? host.textContent : fallback).trim(),
    left: Math.max(0, box.left - tree.left - 2),
    top: box.top - tree.top - 2,
    width: Math.max(90, tree.right - box.left - 10),
  };
  await nextTick();
  const el = renameInput.value;
  if (el) { el.focus(); el.select(); }
  /* 画布上的 pointerdown 会 preventDefault（拖拽用），焦点不会自己移走，
   * 所以「点任意位置完成编辑」要自己监听一次捕获阶段。 */
  document.addEventListener('pointerdown', onDocPointer, true);
}
function onDocPointer(e) {
  const el = renameInput.value;
  if (el && (e.target === el || el.contains(e.target))) return;
  commitLayerRename();
}
function detachDocPointer() {
  document.removeEventListener('pointerdown', onDocPointer, true);
}
function commitLayerRename() {
  const cur = editing.value;
  if (!cur) return;
  const v = String(cur.name || '').replace(/\s+/g, ' ').trim();
  editing.value = null;
  editingKey.value = '';
  detachDocPointer();
  if (v) {
    /* 墙体名走 setWallProp（墙段名独立于画布名，不写 specs.labels） */
    if (cur.target && cur.target.kind === 'wall') store.setWallProp(cur.target.id, 'name', v);
    else store.renameLayer(cur.target, v);
  }
}
function cancelLayerRename() {
  editing.value = null;
  editingKey.value = '';
  detachDocPointer();
}
/* 删除按钮：板件=拆（隐藏）；开放格不可删；墙面不可删 */
function canDelLayer(target, cb, cell) {
  if (!target || target.kind === 'canvas') return false;
  if (target.kind === 'cell') return !!cell && cell.type !== 'open';
  return true;
}
function delTitle(target, cell) {
  if (target.kind === 'canvas') return '墙面不可删除';
  if (target.kind === 'part') return '移除该板件（等同隐藏 / 不出这块板）';
  if (target.kind === 'cell' && cell && cell.type === 'open') return '开放格不可删除，可先改为门板/抽屉';
  return '删除该图层';
}
function delLayer(target, cb, cell) {
  if (!canDelLayer(target, cb, cell)) return;
  store.deleteLayer(target);
}
</script>

<template>
  <aside class="left">
    <div class="part top">
      <div class="part-hd">
        <span>柜子画布</span>
        <button class="add" title="新增画布" @click="store.addCanvas()">+</button>
      </div>
      <div class="canvas-list">
        <div
          v-for="(c, i) in store.canvases"
          :key="c.id"
          class="canvas-item"
          :class="{ active: i === store.currentCanvas }"
          @click="store.switchCanvas(i)"
          @dblclick.stop="startRename(i)"
        >
          <div class="thumb">
            <i style="left: 4px; top: 4px; right: 8px; bottom: 6px; background: var(--thumb-b)"></i>
            <i style="left: 6px; top: 6px; right: 6px; bottom: 8px; background: var(--thumb-f)"></i>
          </div>
          <div class="meta">
            <div v-if="editingIdx === i" class="rename">
              <input
                v-model="editingName"
                maxlength="24"
                @click.stop
                @keydown.enter.prevent="commitRename"
                @keydown.esc="editingIdx = -1"
                @blur="commitRename"
              />
            </div>
            <b v-else :title="'双击重命名'">{{ c.name }}</b>
            <span>{{ fmtDims(c.w, c.h) }} · {{ c.cabinets.length }} 柜</span>
          </div>
          <button
            class="del2"
            :disabled="store.canvases.length <= 1"
            :title="store.canvases.length <= 1 ? '至少保留一个画布' : '删除该画布（空间）'"
            aria-label="删除画布"
            @click.stop="confirmDeleteCanvas(i)"
          >✕</button>
          <el-dropdown trigger="click" @command="(cmd) => onCanvasCmd(cmd, i)" @click.stop>
            <span class="more" @click.stop>⋯</span>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item command="rename">重命名</el-dropdown-item>
                <el-dropdown-item command="clear">清空画布</el-dropdown-item>
                <el-dropdown-item command="reset" divided>重置画布</el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </div>
      </div>
    </div>

    <div class="part bottom">
      <div class="part-hd">
        <span>图层</span>
        <button class="add mini" :title="allCollapsed ? '全部展开' : '全部收起'" @click="allCollapsed = !allCollapsed">
          {{ allCollapsed ? '⊞' : '⊟' }}
        </button>
      </div>
      <div class="layer-tree">
        <input
          v-if="editing"
          ref="renameInput"
          v-model="editing.name"
          class="layer-rename"
          :style="{ left: editing.left + 'px', top: editing.top + 'px', width: editing.width + 'px' }"
          maxlength="24"
          @click.stop
          @keydown.enter.prevent="commitLayerRename()"
          @keydown.esc.prevent="cancelLayerRename()"
          @blur="commitLayerRename()"
        />
        <!-- 墙面（画布）根节点 -->
        <div class="row lvl1">
          <span class="arrow" @click="allCollapsed = !allCollapsed">{{ allCollapsed ? '▸' : '▾' }}</span>
          <span class="ic wall"></span>
          <span class="nm" :title="rootName + ' · 双击重命名画布'" :class="{ editing: editingKey === 'canvas:' + store.currentCanvas }" @dblclick.stop="beginRename($event, 'canvas:' + store.currentCanvas, { kind: 'canvas', index: store.currentCanvas }, rootName)" @click="store.setSelection({ type: 'wall' })">{{ rootName }}</span>
          <span
            class="ey"
            :class="{ off: store.hiddenAll }"
            title="显示 / 隐藏当前墙全部对象"
            @click.stop="store.toggleHidden('all')"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
              <path v-if="!store.hiddenAll" d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6z" />
              <circle v-if="!store.hiddenAll" cx="12" cy="12" r="2.6" />
              <template v-else>
                <path d="M3 3l18 18M10.6 6.2A9.9 9.9 0 0112 6c6.4 0 10 6 10 6a17 17 0 01-3.2 3.8M6.3 7.9A16.8 16.8 0 002 12s3.6 6 10 6a9.6 9.6 0 003.4-.6" />
              </template>
            </svg>
          </span>
        </div>

        <template v-if="isOpen('root')">
          <!-- M2.1 三级图层树：空间（顶部画布列表） → 墙体 → 该墙下的柜体/预留块。
               墙体行用 .wall-row、删除按钮用 .wdel —— 旧回归 qa/regression10.js 按
               「.layer-tree .row 数 - 1」校验每行都有 .del，墙体行加 .row 会破坏断言。 -->
          <template v-for="grp in store.wallsWithObjects" :key="'wall:' + grp.wallId">
            <div
              class="wall-row"
              :data-wall-row="grp.wallId"
              :class="{ active: store.activeWallId === grp.wallId }"
              :title="grp.wall.name + ' · ' + Math.round(grp.wall.length) + ' mm（点击切换这面墙）'"
              @click="store.selectWall(grp.wallId)"
            >
              <span class="arrow" @click.stop="toggle('wall:' + grp.wallId)">{{ isOpen('wall:' + grp.wallId) ? '▾' : '▸' }}</span>
              <span class="ic wall"></span>
              <span
                class="nm"
                :title="(grp.wall.name || '墙面') + ' · 双击重命名'"
                :class="{ editing: editingKey === 'wall:' + grp.wallId }"
                @dblclick.stop="beginRename($event, 'wall:' + grp.wallId, { kind: 'wall', id: grp.wallId }, grp.wall.name)"
              >{{ grp.wall.name }}<i v-if="grp.wallId === store.activeWallId && store.wallCount > 1" class="first-tag">当前</i></span>
              <span class="len">{{ fmtLength(Math.round(grp.wall.length)) }}</span>
              <button
                class="wdel"
                :disabled="store.wallCount <= 1"
                :title="store.wallCount <= 1 ? '至少保留一面墙' : '删除墙体（连同其下柜体 / 预留块）'"
                aria-label="删除墙体"
                @click.stop="confirmDeleteWall(grp.wallId)"
              >✕</button>
            </div>

            <!-- 该墙下的柜体 / 预留块（第 3 级）：非活动墙对象置灰，点击先切墙再选中 -->
            <template v-if="isOpen('wall:' + grp.wallId)">
              <!-- M18 门窗洞口：独立一行（.row + .del，满足图层树「每行都有删除按钮」的旧断言） -->
              <div
                v-for="(op, oi) in (grp.wall.openings || [])"
                :key="'op:' + op.id"
                class="row op-row"
                :class="{ active: isOpeningActive(grp.wallId, op), offwall: !isActiveWall(grp.wallId) }"
                :title="(op.kind === 'window' ? '窗洞' : '门洞') + ' · ' + openingSizeText(op) + ' mm · 距墙起点 ' + op.x + ' mm'"
                @click="selectOnWall(grp.wallId, { type: 'opening', wallId: grp.wallId, id: op.id })"
              >
                <span class="ic" :style="{ background: op.kind === 'window' ? '#A9C7E0' : '#E3C08D' }"></span>
                <span class="nm">{{ openingName(op, oi) }} · {{ Math.round(op.w) }}×{{ Math.round(op.h) }}</span>
                <button class="del" title="删除该洞口" aria-label="删除洞口"
                  @click.stop="removeOpeningOn(grp.wallId, op)">✕</button>
              </div>

              <!-- 预留块 -->
              <div
                v-for="b in grp.blocks"
                :key="'b:' + grp.wallId + ':' + b.id"
                class="row obj-row"
                :class="{ active: isBlockActive(b), dim: b.hidden, offwall: !isActiveWall(grp.wallId) }"
                @click="selectOnWall(grp.wallId, { type: 'block', id: b.id })"
              >
                <span class="ic" style="background: rgba(64,158,255,0.25)"></span>
                <span class="nm" :title="b.name || ('预留块 ' + b.id)" :class="{ editing: editingKey === 'b:' + b.id }" @dblclick.stop="beginRenameOn($event, grp.wallId, 'b:' + b.id, { kind: 'block', id: b.id }, b.name || ('预留块 ' + b.id))">{{ b.name || ('预留块 ' + b.id) }}</span>
                <button class="del" :title="delTitle({ kind: 'block', id: b.id }, null)" :disabled="!canDelLayer({ kind: 'block', id: b.id }, null, null)" @click.stop="delLayerOn(grp.wallId, { kind: 'block', id: b.id }, null, null)" aria-label="删除图层">✕</button>
                <span class="ey" :class="{ off: b.hidden }" title="显示 / 隐藏" @click.stop="toggleOn(grp.wallId, 'block', b.id)">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                    <path v-if="!b.hidden" d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6z" />
                    <circle v-if="!b.hidden" cx="12" cy="12" r="2.6" />
                    <path v-else d="M3 3l18 18M10.6 6.2A9.9 9.9 0 0112 6c6.4 0 10 6 10 6a17 17 0 01-3.2 3.8M6.3 7.9A16.8 16.8 0 002 12s3.6 6 10 6a9.6 9.6 0 003.4-.6" />
                  </svg>
                </span>
              </div>

              <!-- 柜体 -->
              <template v-for="cb in grp.cabinets" :key="'cb:' + cb.id">
                <div
                  class="row obj-row"
                  :class="{ active: isCabinetActive(cb), dim: cb.hidden, offwall: !isActiveWall(grp.wallId) }"
                  @click="selectOnWall(grp.wallId, { type: 'cabinet', id: cb.id })"
                >
                  <span v-if="isActiveWall(grp.wallId)" class="arrow" @click.stop="toggle('cb' + cb.id)">{{ isOpen('cb' + cb.id) ? '▾' : '▸' }}</span>
                  <span v-else class="arrow"></span>
                  <span class="ic" style="background: #d9b98a"></span>
                  <span class="nm" :title="cb.name" :class="{ editing: editingKey === 'cb:' + cb.id }" @dblclick.stop="beginRenameOn($event, grp.wallId, 'cb:' + cb.id, { kind: 'cabinet', id: cb.id }, cb.name)">{{ cb.name }}</span>
                  <button class="del" :title="delTitle({ kind: 'cabinet', id: cb.id }, null)" :disabled="!canDelLayer({ kind: 'cabinet', id: cb.id }, cb, null)" @click.stop="delLayerOn(grp.wallId, { kind: 'cabinet', id: cb.id }, cb, null)" aria-label="删除图层">✕</button>
                  <span class="ey" :class="{ off: cb.hidden }" title="显示 / 隐藏柜体" @click.stop="toggleOn(grp.wallId, 'cabinet', cb.id)">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                      <path v-if="!cb.hidden" d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6z" />
                      <circle v-if="!cb.hidden" cx="12" cy="12" r="2.6" />
                      <path v-else d="M3 3l18 18M10.6 6.2A9.9 9.9 0 0112 6c6.4 0 10 6 10 6a17 17 0 01-3.2 3.8M6.3 7.9A16.8 16.8 0 002 12s3.6 6 10 6a9.6 9.6 0 003.4-.6" />
                    </svg>
                  </span>
                </div>

                <template v-if="isActiveWall(grp.wallId) && isOpen('cb' + cb.id)">
                  <!-- 固定板件 -->
                  <div
                    v-for="[p, name] in FIXED_PARTS"
                    :key="p"
                    class="row lvl3"
                    :class="{ dim: partHidden(cb, p) }"
                  >
                    <span class="ic" style="background: #e3e6ea"></span>
                    <span class="nm" :title="labelOf(cb, 'part:' + p, name)" :class="{ editing: editingKey === 'part:' + cb.id + ':' + p }" @dblclick.stop="beginRename($event, 'part:' + cb.id + ':' + p, { kind: 'part', cbId: cb.id, part: p }, name)">{{ labelOf(cb, 'part:' + p, name) }}</span>
                    <button class="del" :title="delTitle({ kind: 'part', cbId: cb.id, part: p }, null)" :disabled="!canDelLayer({ kind: 'part', cbId: cb.id, part: p }, cb, null)" @click.stop="delLayer({ kind: 'part', cbId: cb.id, part: p }, cb, null)" aria-label="删除图层">✕</button>
                    <span class="ey" :class="{ off: partHidden(cb, p) }" title="显示 / 隐藏" @click.stop="store.toggleHidden('part', cb.id, { part: p })">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                        <path v-if="!partHidden(cb, p)" d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6z" />
                        <circle v-if="!partHidden(cb, p)" cx="12" cy="12" r="2.6" />
                        <path v-else d="M3 3l18 18M10.6 6.2A9.9 9.9 0 0112 6c6.4 0 10 6 10 6a17 17 0 01-3.2 3.8M6.3 7.9A16.8 16.8 0 002 12s3.6 6 10 6a9.6 9.6 0 003.4-.6" />
                      </svg>
                    </span>
                  </div>

                  <!-- 层板 / 中竖板 -->
                  <div
                    v-for="y in dividersOf(cb).hLines"
                    :key="'h' + y"
                    class="row lvl3"
                    :class="{ active: isDividerActive(cb, 'h', y), dim: divHidden(cb, 'h', y) }"
                    @click="store.setSelection({ type: 'divider', id: cb.id, dir: 'h', pos: y })"
                  >
                    <span class="ic" style="background: #f0d9b0"></span>
                    <span class="nm" :title="labelOf(cb, 'div:h:' + y, shelfTypeOf(cb, y) === 'fixed' ? '固定层板 · ' + y + 'mm' : '活动层板 · ' + y + 'mm')" :class="{ editing: editingKey === 'div:h:' + cb.id + ':' + y }" @dblclick.stop="beginRename($event, 'div:h:' + cb.id + ':' + y, { kind: 'divider', cbId: cb.id, dir: 'h', pos: y }, shelfTypeOf(cb, y) === 'fixed' ? '固定层板 · ' + y + 'mm' : '活动层板 · ' + y + 'mm')">{{ labelOf(cb, 'div:h:' + y, shelfTypeOf(cb, y) === 'fixed' ? '固定层板 · ' + y + 'mm' : '活动层板 · ' + y + 'mm') }}</span>
                    <button class="del" :title="delTitle({ kind: 'divider', cbId: cb.id, dir: 'h', pos: y }, null)" :disabled="!canDelLayer({ kind: 'divider', cbId: cb.id, dir: 'h', pos: y }, cb, null)" @click.stop="delLayer({ kind: 'divider', cbId: cb.id, dir: 'h', pos: y }, cb, null)" aria-label="删除图层">✕</button>
                    <span class="ey" :class="{ off: divHidden(cb, 'h', y) }" title="显示 / 隐藏" @click.stop="store.toggleHidden('divider', cb.id, { dir: 'h', pos: y })">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                        <path v-if="!divHidden(cb, 'h', y)" d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6z" />
                        <circle v-if="!divHidden(cb, 'h', y)" cx="12" cy="12" r="2.6" />
                        <path v-else d="M3 3l18 18M10.6 6.2A9.9 9.9 0 0112 6c6.4 0 10 6 10 6a17 17 0 01-3.2 3.8M6.3 7.9A16.8 16.8 0 002 12s3.6 6 10 6a9.6 9.6 0 003.4-.6" />
                      </svg>
                    </span>
                  </div>
                  <div
                    v-for="x in dividersOf(cb).vLines"
                    :key="'v' + x"
                    class="row lvl3"
                    :class="{ active: isDividerActive(cb, 'v', x), dim: divHidden(cb, 'v', x) }"
                    @click="store.setSelection({ type: 'divider', id: cb.id, dir: 'v', pos: x })"
                  >
                    <span class="ic" style="background: #f0d9b0"></span>
                    <span class="nm" :title="labelOf(cb, 'div:v:' + x, '中竖板 · ' + x + 'mm')" :class="{ editing: editingKey === 'div:v:' + cb.id + ':' + x }" @dblclick.stop="beginRename($event, 'div:v:' + cb.id + ':' + x, { kind: 'divider', cbId: cb.id, dir: 'v', pos: x }, '中竖板 · ' + x + 'mm')">{{ labelOf(cb, 'div:v:' + x, '中竖板 · ' + x + 'mm') }}</span>
                    <button class="del" :title="delTitle({ kind: 'divider', cbId: cb.id, dir: 'v', pos: x }, null)" :disabled="!canDelLayer({ kind: 'divider', cbId: cb.id, dir: 'v', pos: x }, cb, null)" @click.stop="delLayer({ kind: 'divider', cbId: cb.id, dir: 'v', pos: x }, cb, null)" aria-label="删除图层">✕</button>
                    <span class="ey" :class="{ off: divHidden(cb, 'v', x) }" title="显示 / 隐藏" @click.stop="store.toggleHidden('divider', cb.id, { dir: 'v', pos: x })">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                        <path v-if="!divHidden(cb, 'v', x)" d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6z" />
                        <circle v-if="!divHidden(cb, 'v', x)" cx="12" cy="12" r="2.6" />
                        <path v-else d="M3 3l18 18M10.6 6.2A9.9 9.9 0 0112 6c6.4 0 10 6 10 6a17 17 0 01-3.2 3.8M6.3 7.9A16.8 16.8 0 002 12s3.6 6 10 6a9.6 9.6 0 003.4-.6" />
                      </svg>
                    </span>
                  </div>

                  <!-- 拉条（结构加强件） -->
                  <div
                    v-for="r in railsOf(cb)"
                    :key="r.id"
                    class="row lvl3"
                    :class="{ dim: partHidden(cb, 'rails') }"
                  >
                    <span class="ic" style="background: #c3cedd"></span>
                    <span class="nm" :title="labelOf(cb, 'rail:' + r.id, r.name + ' · ' + r.pos + 'mm')" :class="{ editing: editingKey === 'rail:' + cb.id + ':' + r.id }" @dblclick.stop="beginRename($event, 'rail:' + cb.id + ':' + r.id, { kind: 'rail', cbId: cb.id, id: r.id }, r.name + ' · ' + r.pos + 'mm')">{{ labelOf(cb, 'rail:' + r.id, r.name + ' · ' + r.pos + 'mm') }}</span>
                    <button class="del" :title="delTitle({ kind: 'rail', cbId: cb.id, id: r.id }, null)" :disabled="!canDelLayer({ kind: 'rail', cbId: cb.id, id: r.id }, cb, null)" @click.stop="delLayer({ kind: 'rail', cbId: cb.id, id: r.id }, cb, null)" aria-label="删除图层">✕</button>
                    <span class="ey" :class="{ off: partHidden(cb, 'rails') }" title="显示 / 隐藏全部拉条" @click.stop="store.toggleHidden('part', cb.id, { part: 'rails' })">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                        <path v-if="!partHidden(cb, 'rails')" d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6z" />
                        <circle v-if="!partHidden(cb, 'rails')" cx="12" cy="12" r="2.6" />
                        <path v-else d="M3 3l18 18M10.6 6.2A9.9 9.9 0 0112 6c6.4 0 10 6 10 6a17 17 0 01-3.2 3.8M6.3 7.9A16.8 16.8 0 002 12s3.6 6 10 6a9.6 9.6 0 003.4-.6" />
                      </svg>
                    </span>
                  </div>

                  <!-- 柜内陈设 -->
                  <div
                    v-for="d in (cb.decos || [])"
                    :key="d.did"
                    class="row lvl3"
                    :class="{ active: isDecorActive(cb, d), dim: partHidden(cb, 'decor') }"
                    @click="store.setSelection({ type: 'decor', id: cb.id, decorId: d.did })"
                  >
                    <span class="ic" style="background: #9db8a0"></span>
                    <span class="nm" :title="d.name + ' · ' + d.w + '×' + d.h" :class="{ editing: editingKey === 'decor:' + cb.id + ':' + d.did }" @dblclick.stop="beginRename($event, 'decor:' + cb.id + ':' + d.did, { kind: 'decor', cbId: cb.id, did: d.did }, d.name + ' · ' + d.w + '×' + d.h)">{{ d.name + ' · ' + d.w + '×' + d.h }}</span>
                    <button class="del" :title="delTitle({ kind: 'decor', cbId: cb.id, did: d.did }, null)" :disabled="!canDelLayer({ kind: 'decor', cbId: cb.id, did: d.did }, cb, null)" @click.stop="delLayer({ kind: 'decor', cbId: cb.id, did: d.did }, cb, null)" aria-label="删除图层">✕</button>
                    <span class="ey" :class="{ off: partHidden(cb, 'decor') }" title="显示 / 隐藏全部陈设" @click.stop="store.toggleHidden('part', cb.id, { part: 'decor' })">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                        <path v-if="!partHidden(cb, 'decor')" d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6z" />
                        <circle v-if="!partHidden(cb, 'decor')" cx="12" cy="12" r="2.6" />
                        <path v-else d="M3 3l18 18M10.6 6.2A9.9 9.9 0 0112 6c6.4 0 10 6 10 6a17 17 0 01-3.2 3.8M6.3 7.9A16.8 16.8 0 002 12s3.6 6 10 6a9.6 9.6 0 003.4-.6" />
                      </svg>
                    </span>
                  </div>

                  <!-- 跨格门板（两个开放格共用一块门板） -->
                  <div
                    v-for="p in (cb.panels || [])"
                    :key="p.pid"
                    class="row lvl3"
                    :class="{ active: isPanelActive(cb, p), dim: partHidden(cb, 'spanPanels') }"
                    @click="store.setSelection({ type: 'panel', id: cb.id, pid: p.pid })"
                  >
                    <span class="ic" :style="{ background: matFill(p.mat) }"></span>
                    <span class="nm" :title="labelOf(cb, 'panel:' + p.pid, '合并门板 · ' + Math.round(p.w) + '×' + Math.round(p.h))" :class="{ editing: editingKey === 'panel:' + cb.id + ':' + p.pid }" @dblclick.stop="beginRename($event, 'panel:' + cb.id + ':' + p.pid, { kind: 'panel', cbId: cb.id, pid: p.pid }, '合并门板 · ' + Math.round(p.w) + '×' + Math.round(p.h))">{{ labelOf(cb, 'panel:' + p.pid, '合并门板 · ' + Math.round(p.w) + '×' + Math.round(p.h)) }}</span>
                    <button class="del" :title="delTitle({ kind: 'panel', cbId: cb.id, pid: p.pid }, null)" :disabled="!canDelLayer({ kind: 'panel', cbId: cb.id, pid: p.pid }, cb, null)" @click.stop="delLayer({ kind: 'panel', cbId: cb.id, pid: p.pid }, cb, null)" aria-label="删除图层">✕</button>
                    <span class="ey" :class="{ off: partHidden(cb, 'spanPanels') }" title="显示 / 隐藏合并门板" @click.stop="store.toggleHidden('part', cb.id, { part: 'spanPanels' })">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                        <path v-if="!partHidden(cb, 'spanPanels')" d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6z" />
                        <circle v-if="!partHidden(cb, 'spanPanels')" cx="12" cy="12" r="2.6" />
                        <path v-else d="M3 3l18 18M10.6 6.2A9.9 9.9 0 0112 6c6.4 0 10 6 10 6a17 17 0 01-3.2 3.8M6.3 7.9A16.8 16.8 0 002 12s3.6 6 10 6a9.6 9.6 0 003.4-.6" />
                      </svg>
                    </span>
                  </div>

                  <!-- 面板 / 开放格 -->
                  <div
                    v-for="(c, i) in cb.cells"
                    :key="'cell' + i"
                    class="row lvl3"
                    :class="{ active: isBoardActive(cb, i), dim: c.hidden }"
                    @click="store.setSelection({ type: 'board', id: cb.id, boardIndex: i })"
                  >
                    <span class="ic" :style="{ background: matFill(c.mat) }"></span>
                    <span class="nm" :title="labelOf(cb, 'cell:' + i, TYPE_NAMES[c.type] + ' ' + (i + 1))" :class="{ editing: editingKey === 'cell:' + cb.id + ':' + i }" @dblclick.stop="beginRename($event, 'cell:' + cb.id + ':' + i, { kind: 'cell', cbId: cb.id, index: i }, TYPE_NAMES[c.type] + ' ' + (i + 1))">{{ labelOf(cb, 'cell:' + i, TYPE_NAMES[c.type] + ' ' + (i + 1)) }}</span>
                    <button class="del" :title="delTitle({ kind: 'cell', cbId: cb.id, index: i }, c)" :disabled="!canDelLayer({ kind: 'cell', cbId: cb.id, index: i }, cb, c)" @click.stop="delLayer({ kind: 'cell', cbId: cb.id, index: i }, cb, c)" aria-label="删除图层">✕</button>
                    <span class="ey" :class="{ off: c.hidden }" title="显示 / 隐藏" @click.stop="store.toggleHidden('cell', cb.id, { index: i })">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                        <path v-if="!c.hidden" d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6z" />
                        <circle v-if="!c.hidden" cx="12" cy="12" r="2.6" />
                        <path v-else d="M3 3l18 18M10.6 6.2A9.9 9.9 0 0112 6c6.4 0 10 6 10 6a17 17 0 01-3.2 3.8M6.3 7.9A16.8 16.8 0 002 12s3.6 6 10 6a9.6 9.6 0 003.4-.6" />
                      </svg>
                    </span>
                  </div>
                </template>
              </template>

            </template>
          </template>

          <div v-if="empty" class="empty">
            暂无对象<br />点画布右上角「＋ 添加柜体块」，或从右侧选预置柜子
          </div>
        </template>
      </div>
    </div>
  </aside>
</template>
<style scoped>
.left {
  width: var(--left-w);
  background: var(--panel);
  border-right: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  box-shadow: 1px 0 0 rgba(16, 24, 40, 0.02);
  transition: background 0.25s;
}
.part { display: flex; flex-direction: column; min-height: 0; }
.part.top { flex: 1; border-bottom: 1px solid var(--border); }
.part.bottom { height: 45%; }
.part-hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 14px 8px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--text-3);
}
.part-hd > span {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}
.part-hd > span::before {
  content: '';
  width: 3px;
  height: 11px;
  border-radius: 2px;
  background: var(--accent);
  opacity: 0.9;
}
.part-hd .add {
  width: 24px;
  height: 24px;
  border: 1px solid var(--border);
  border-radius: 7px;
  background: var(--surface-2);
  cursor: pointer;
  color: var(--text-2);
  font-size: 14px;
  line-height: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background var(--dur-1) var(--ease), border-color var(--dur-1) var(--ease),
    color var(--dur-1) var(--ease), box-shadow var(--dur-1) var(--ease);
}
.part-hd .add.mini { font-size: 12px; }
.part-hd .add:hover {
  border-color: var(--ink-300);
  color: var(--text);
  background: var(--panel);
  box-shadow: var(--shadow-1);
}

/* ---------- 画布列表 ---------- */
.canvas-list { padding: 2px 8px 10px; overflow-y: auto; }
.canvas-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 7px 5px 7px 7px;
  border-radius: 10px;
  cursor: pointer;
  border: 1px solid transparent;
  transition: background var(--dur-1) var(--ease), border-color var(--dur-1) var(--ease),
    box-shadow var(--dur-1) var(--ease);
  margin-bottom: 4px;
}
.canvas-item:hover { background: var(--surface-2); }
.canvas-item.active {
  background: linear-gradient(180deg, #FCF9F1 0%, #F7F0E1 100%);
  border-color: rgba(156, 101, 8, 0.26);
  box-shadow: var(--shadow-1), inset 2px 0 0 var(--accent);
}
:global(:root[data-theme='dark']) .canvas-item.active {
  background: var(--card-active-bg);
  border-color: #4A4028;
}
.canvas-item .thumb {
  width: 32px;
  height: 30px;
  border-radius: 7px;
  background: linear-gradient(180deg, #FFFFFF, #F1F4F7);
  border: 1px solid var(--border-strong);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.6), 0 1px 2px rgba(16, 24, 40, 0.06);
  flex-shrink: 0;
  position: relative;
  overflow: hidden;
}
:global(:root[data-theme='dark']) .canvas-item .thumb {
  background: linear-gradient(180deg, #262D35, #1E242B);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.04);
}
.canvas-item .thumb i { position: absolute; border-radius: 2px; }
.canvas-item .meta { flex: 1; min-width: 0; }
.canvas-item .meta b {
  display: block;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.canvas-item .meta span {
  display: block;
  font-size: 9.5px;
  color: var(--text-3);
  margin-top: 1px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.canvas-item .more {
  width: 16px;
  height: 20px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-3);
  font-size: 14px;
  line-height: 1;
  border-radius: 6px;
  cursor: pointer;
  transition: background var(--dur-1) var(--ease), color var(--dur-1) var(--ease);
}
.canvas-item .more:hover { color: var(--text); background: var(--panel); box-shadow: var(--shadow-1); }
/* 画布（空间）删除按钮：独立 .del2 —— 不能复用 .del（旧回归按 .layer-tree .row .del 计数） */
.canvas-item .del2 {
  width: 16px;
  height: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  background: transparent;
  color: var(--text-3);
  font-size: 11px;
  line-height: 1;
  border-radius: 6px;
  cursor: pointer;
  opacity: 0;
  transition: opacity var(--dur-1) var(--ease), color var(--dur-1) var(--ease),
    background var(--dur-1) var(--ease);
  flex-shrink: 0;
}
.canvas-item:hover .del2 { opacity: 1; }
.canvas-item .del2:hover:not(:disabled) { background: var(--danger-soft); color: var(--danger); }
.canvas-item .del2:disabled { cursor: not-allowed; opacity: 0; }
.canvas-item:hover .del2:disabled { opacity: 0.35; }
@media (pointer: coarse) {
  .canvas-item .del2 { opacity: 0.55; }
}
.canvas-item .rename { margin-bottom: 2px; }
.canvas-item .rename input {
  width: 100%;
  height: 22px;
  padding: 0 6px;
  font-size: 12px;
  color: var(--text);
  background: var(--input-bg);
  border: 1px solid var(--accent);
  border-radius: 6px;
  outline: none;
  box-shadow: 0 0 0 2px rgba(156, 101, 8, 0.14);
}

/* ---------- 图层树 ---------- */
.layer-tree { padding: 2px 8px 10px; overflow-y: auto; font-size: 12px; flex: 1; position: relative; }
.layer-tree .row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 27px;
  padding: 4px 7px;
  border-radius: 7px;
  cursor: pointer;
  color: var(--text-2);
  transition: background var(--dur-1) var(--ease), color var(--dur-1) var(--ease);
}
.layer-tree .row:hover { background: var(--hover-bg); color: var(--text); }
.layer-tree .row.active {
  background: var(--card-active-bg);
  color: var(--text);
  font-weight: 600;
  box-shadow: inset 2px 0 0 var(--accent);
}
.layer-tree .row.dim { opacity: 0.45; }
.layer-tree .row .arrow { width: 12px; text-align: center; color: var(--text-3); font-size: 10px; flex-shrink: 0; }
.layer-tree .row .ic {
  width: 12px;
  height: 12px;
  border-radius: 3.5px;
  border: 1px solid rgba(16, 24, 40, 0.14);
  background: #fff;
  flex-shrink: 0;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.5);
}
:global(:root[data-theme='dark']) .layer-tree .row .ic { border-color: rgba(255, 255, 255, 0.16); }
.layer-tree .row .ic.wall { background: linear-gradient(180deg, #D7DEE6, #B9C3CF); }
.layer-tree .row .nm { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.layer-tree .row .ey {
  width: 20px;
  height: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-3);
  flex-shrink: 0;
  border-radius: 5px;
  opacity: 0.7;
  transition: background var(--dur-1) var(--ease), opacity var(--dur-1) var(--ease),
    color var(--dur-1) var(--ease);
}
.layer-tree .row .ey svg { width: 13px; height: 13px; }
.layer-tree .row .ey:hover { background: var(--surface-3); color: var(--text); opacity: 1; }
.layer-tree .row .ey.off { color: var(--danger); opacity: 0.9; }

/* M2 墙面行：墙名 + 长度 mm，活动墙用选中态高亮。
 * 独立于 .row（见模板注释），样式对齐 .row.lvl2 的视觉 token。 */
.layer-tree .wall-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 27px;
  padding: 4px 7px 4px 20px;
  border-radius: 7px;
  cursor: pointer;
  color: var(--text-2);
  font-size: 12px;
  transition: background var(--dur-1) var(--ease), color var(--dur-1) var(--ease);
}
.layer-tree .wall-row:hover { background: var(--hover-bg); color: var(--text); }
.layer-tree .wall-row.active {
  background: var(--card-active-bg);
  color: var(--text);
  font-weight: 600;
  box-shadow: inset 2px 0 0 var(--accent);
}
.layer-tree .wall-row .ic {
  width: 12px;
  height: 12px;
  border-radius: 3.5px;
  border: 1px solid var(--border-strong);
  background: linear-gradient(180deg, #D7DEE6, #B9C3CF);
  flex-shrink: 0;
}
.layer-tree .wall-row .nm {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  border-radius: 3px;
  padding: 0 2px;
  margin: 0 -2px;
}
.layer-tree .wall-row .len {
  font-size: 10.5px;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}
.layer-tree .wall-row.active .len { color: var(--accent); }
.layer-tree .wall-row .first-tag {
  font-style: normal;
  font-size: 9px;
  line-height: 1;
  padding: 2px 4px;
  border-radius: 4px;
  background: var(--accent-soft);
  color: var(--accent);
  flex-shrink: 0;
}

/* 图层更名 / 删除：删除按 hover 出现，眼睛常驻（它是状态不是动作） */
.layer-tree .row .nm { border-radius: 3px; padding: 0 2px; margin: 0 -2px; outline: none; }
.layer-tree .row .nm.editing { color: transparent; }
.layer-rename {
  position: absolute;
  z-index: 6;
  height: 22px;
  padding: 0 6px;
  font-size: 12px;
  font-family: inherit;
  color: var(--text);
  background: var(--input-bg);
  border: 1px solid var(--accent);
  border-radius: var(--radius-sm);
  outline: none;
  box-shadow: var(--shadow-1), 0 0 0 2px rgba(156, 101, 8, 0.14);
}
.layer-tree .row .del {
  width: 20px;
  height: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  background: transparent;
  color: var(--text-3);
  font-size: 11px;
  line-height: 1;
  border-radius: 5px;
  cursor: pointer;
  opacity: 0;
  transition: opacity var(--dur-1) var(--ease), color var(--dur-1) var(--ease),
    background var(--dur-1) var(--ease);
  flex-shrink: 0;
}
.layer-tree .row:hover .del { opacity: 1; }
.layer-tree .row .del:hover:not(:disabled) { background: var(--danger-soft); color: var(--danger); }
.layer-tree .row .del:disabled { cursor: not-allowed; opacity: 0; color: var(--text-3); }
.layer-tree .row:hover .del:disabled { opacity: 0.35; }
@media (pointer: coarse) {
  .layer-tree .row .del { opacity: 0.55; }
}
/* M2.1 三级缩进：空间根(0) → 墙体(18px) → 对象(34px) → 柜体子项(50px) */
.layer-tree .lvl2 { padding-left: 18px; }
.layer-tree .row.obj-row { padding-left: 34px; }
/* M18：门窗洞口行与预留块/柜体同级缩进 */
.layer-tree .row.op-row { padding-left: 34px; }
.layer-tree .lvl3 { padding-left: 50px; }
/* 非活动墙上的对象置灰（点击会先切到它所属的墙） */
.layer-tree .row.offwall { opacity: 0.55; }
.layer-tree .row.offwall:hover { opacity: 0.85; }
/* 墙体行：展开箭头 + 悬停删除。删除按钮必须用 .wdel（旧回归按 .row .del 计数） */
.layer-tree .wall-row .arrow {
  width: 12px;
  text-align: center;
  color: var(--text-3);
  font-size: 10px;
  flex-shrink: 0;
}
.layer-tree .wall-row .wdel {
  width: 20px;
  height: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  background: transparent;
  color: var(--text-3);
  font-size: 11px;
  line-height: 1;
  border-radius: 5px;
  cursor: pointer;
  opacity: 0;
  transition: opacity var(--dur-1) var(--ease), color var(--dur-1) var(--ease),
    background var(--dur-1) var(--ease);
  flex-shrink: 0;
}
.layer-tree .wall-row:hover .wdel { opacity: 1; }
.layer-tree .wall-row .wdel:hover:not(:disabled) { background: var(--danger-soft); color: var(--danger); }
.layer-tree .wall-row .wdel:disabled { cursor: not-allowed; opacity: 0; color: var(--text-3); }
.layer-tree .wall-row:hover .wdel:disabled { opacity: 0.35; }
@media (pointer: coarse) {
  .layer-tree .wall-row .wdel { opacity: 0.55; }
}
.empty {
  margin: 10px 6px 0;
  padding: 22px 12px;
  border: 1px dashed var(--border-strong);
  border-radius: 10px;
  background: var(--surface-2);
  color: var(--text-3);
  font-size: 11.5px;
  text-align: center;
  line-height: 1.8;
}
</style>
