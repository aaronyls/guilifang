<script setup>
import { computed, onMounted, onBeforeUnmount, watch } from 'vue';
import { ElMessage } from 'element-plus';
import zhCn from 'element-plus/es/locale/lang/zh-cn';
import enLocale from 'element-plus/es/locale/lang/en';
import { prefs } from './core/prefs.js';
import { initI18n } from './core/i18n.js';
import { useDesignStore } from './store/design.js';
import TopBar from './components/TopBar.vue';
import LeftPanel from './components/LeftPanel.vue';
import CanvasPanel from './components/CanvasPanel.vue';
import RightPanel from './components/RightPanel.vue';
import StatusBar from './components/StatusBar.vue';
import GenModal from './components/GenModal.vue';
import SplitModal from './components/SplitModal.vue';
import ExportModal from './components/ExportModal.vue';
import BomModal from './components/BomModal.vue';
import QuoteModal from './components/QuoteModal.vue';
import HelpModal from './components/HelpModal.vue';
import StyleModal from './components/StyleModal.vue';
import CheckModal from './components/CheckModal.vue';
import GuideModal from './components/GuideModal.vue';

const store = useDesignStore();
const epLocale = computed(() => (prefs.lang === 'en' ? enLocale : zhCn));

// 调试挂钩：便于在控制台或自动化脚本中检查数据模型
window.__design = store;

// 主题同步到 <html data-theme> 与 Element Plus 的 .dark 类
watch(() => store.theme, (t) => {
  document.documentElement.setAttribute('data-theme', t);
  document.documentElement.classList.toggle('dark', t === 'dark');
}, { immediate: true });

function isTyping(e) {
  const el = e.target;
  if (!el) return false;
  const tag = (el.tagName || '').toLowerCase();
  return tag === 'input' || tag === 'select' || tag === 'textarea' || el.isContentEditable;
}

// 全局快捷键
function onKeydown(e) {
  if (isTyping(e)) return;
  const mod = e.ctrlKey || e.metaKey;
  const key = (e.key || '').toLowerCase();

  if (e.key === 'Escape') {
    store.setSelection({ type: 'wall' });
    return;
  }
  if (key === 'delete' || key === 'backspace') {
    e.preventDefault();
    store.deleteSelection();
    return;
  }
  if (mod && key === 'z') {
    e.preventDefault();
    if (e.shiftKey) store.redo(); else store.undo();
    return;
  }
  if (mod && key === 'y') {
    e.preventDefault();
    store.redo();
    return;
  }
  /* 复制 / 粘贴 / 就地复制 / 全选 */
  if (mod && key === 'c') { e.preventDefault(); store.copySelection(); return; }
  if (mod && key === 'v') { e.preventDefault(); store.paste(); return; }
  if (mod && key === 'd') { e.preventDefault(); store.duplicateSelection(); return; }
  if (mod && key === 'a') {
    e.preventDefault();
    const ids = store.wall.cabinets.map((c) => c.id);
    if (!ids.length) return;
    store.selection = ids.length > 1
      ? { type: 'multi', id: ids[0], ids }
      : { type: 'cabinet', id: ids[0], ids };
  }
}

/* 任何状态变更都触发一次防抖自动保存（?fresh=1 时 store 内部会直接跳过） */
store.$subscribe(() => store.scheduleAutoSave(), { detached: true });

onMounted(() => {
  initI18n();
  document.addEventListener('keydown', onKeydown);
  if (store.restored) {
    ElMessage.success('已恢复上次的工程，可继续编辑');
  }
});
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown);
});
</script>

<template>
  <el-config-provider :locale="epLocale">
  <div class="app">
    <TopBar />
    <div class="main">
      <LeftPanel />
      <CanvasPanel />
      <RightPanel />
    </div>
    <StatusBar />
    <GenModal />
    <SplitModal />
    <ExportModal />
    <BomModal />
    <QuoteModal />
    <HelpModal />
    <StyleModal />
    <CheckModal />
    <GuideModal />
  </div>
  </el-config-provider>
</template>

<style scoped>
.app {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--bg);
  background-image: radial-gradient(1200px 400px at 50% 0%, rgba(255, 255, 255, 0.55), transparent 70%);
  color: var(--text);
  transition: background 0.25s, color 0.25s;
}
.main {
  flex: 1;
  display: flex;
  min-height: 0;
}
</style>
