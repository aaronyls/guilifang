<script setup>
/* 顶栏设置按钮 + 悬停下滑抽屉：语言 / 计价货币 / 长度单位
 * 偏好由 core/prefs.js 统一管理（localStorage 保存），不改工程数据、不进撤销栈。 */
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import {
  prefs, setPref, LANGS, CURRENCIES, LENGTH_UNITS,
} from '../core/prefs.js';

const open = ref(false);
let closeTimer = 0;

function clearTimer() { if (closeTimer) { clearTimeout(closeTimer); closeTimer = 0; } }
function show() { clearTimer(); open.value = true; }
function hide() { clearTimer(); open.value = false; }
function scheduleHide() {
  clearTimer();
  closeTimer = setTimeout(() => { open.value = false; closeTimer = 0; }, 180);
}
function toggle() { clearTimer(); open.value = true; }

function onDocDown(e) {
  if (!open.value) return;
  const el = document.querySelector('[data-role="settings-wrap"]');
  if (el && e.target && el.contains(e.target)) return;
  /* 抽屉是 fixed 定位、在 wrap 的 DOM 内（仍会被 contains 命中） */
  if (e.target && e.target.closest && e.target.closest('.settings-drawer')) return;
  hide();
}
function onKey(e) { if (e.key === 'Escape') hide(); }

onMounted(() => {
  window.addEventListener('pointerdown', onDocDown, true);
  window.addEventListener('keydown', onKey);
});
onBeforeUnmount(() => {
  clearTimer();
  window.removeEventListener('pointerdown', onDocDown, true);
  window.removeEventListener('keydown', onKey);
});

const isEn = computed(() => prefs.lang === 'en');
const langLabel = (l) => (isEn.value ? l.name : l.name);
const curLabel = (c) => (isEn.value ? `${c.en} (${c.code} ${c.symbol})` : `${c.name} (${c.code} ${c.symbol})`);
const unitLabel = (u) => (isEn.value ? `${u.en} (${u.code})` : `${u.name} (${u.code})`);

function pickLang(v) { setPref('lang', v); }
function pickCurrency(v) { setPref('currency', v); }
function pickUnit(v) { setPref('unit', v); }
</script>

<template>
  <div class="settings-wrap" data-role="settings-wrap" @mouseenter="show" @mouseleave="scheduleHide">
    <button
      class="ibtn set-btn"
      :class="{ on: open }"
      type="button"
      data-role="btn-settings"
      :title="isEn ? 'Settings' : '设置'"
      :aria-label="isEn ? 'Settings' : '设置'"
      :aria-expanded="open ? 'true' : 'false'"
      @click="toggle"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
        <circle cx="12" cy="12" r="3.2" />
        <path d="M19.4 15a1.7 1.7 0 00.34 1.87l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.7 1.7 0 00-1.87-.34 1.7 1.7 0 00-1.03 1.56V21a2 2 0 11-4 0v-.09a1.7 1.7 0 00-1.11-1.56 1.7 1.7 0 00-1.87.34l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.7 1.7 0 00.34-1.87 1.7 1.7 0 00-1.56-1.03H3a2 2 0 110-4h.09A1.7 1.7 0 004.65 9a1.7 1.7 0 00-.34-1.87l-.06-.06a2 2 0 112.83-2.83l.06.06a1.7 1.7 0 001.87.34H9a1.7 1.7 0 001.03-1.56V3a2 2 0 114 0v.09a1.7 1.7 0 001.03 1.56 1.7 1.7 0 001.87-.34l.06-.06a2 2 0 112.83 2.83l-.06.06a1.7 1.7 0 00-.34 1.87V9a1.7 1.7 0 001.56 1.03H21a2 2 0 110 4h-.09A1.7 1.7 0 0019.4 15z" />
      </svg>
    </button>

    <transition name="set-slide">
      <div v-show="open" class="settings-drawer" data-role="settings-drawer"
        @mouseenter="show" @mouseleave="scheduleHide">
        <div class="sd-title">{{ isEn ? 'Settings' : '设置' }}</div>

        <div class="sd-row" data-role="set-lang">
          <label>{{ isEn ? 'Language' : '语言' }}</label>
          <div class="sd-seg">
            <button v-for="l in LANGS" :key="l.id" type="button" :class="{ on: prefs.lang === l.id }"
              :data-role="'set-lang-' + l.id" @click="pickLang(l.id)">
              {{ l.tag === 'zh' ? '中文' : 'English' }}
            </button>
          </div>
        </div>

        <div class="sd-row" data-role="set-currency">
          <label>{{ isEn ? 'Currency' : '计价货币' }}</label>
          <select :value="prefs.currency" data-role="set-currency-select" @change="pickCurrency($event.target.value)">
            <option v-for="c in CURRENCIES" :key="c.id" :value="c.id">{{ curLabel(c) }}</option>
          </select>
        </div>

        <div class="sd-row" data-role="set-unit">
          <label>{{ isEn ? 'Length unit' : '长度单位' }}</label>
          <select :value="prefs.unit" data-role="set-unit-select" @change="pickUnit($event.target.value)">
            <option v-for="u in LENGTH_UNITS" :key="u.id" :value="u.id">{{ unitLabel(u) }}</option>
          </select>
        </div>
      </div>
    </transition>
  </div>
</template>

<style scoped>
.settings-wrap { position: relative; display: flex; align-items: center; }
/* 子组件根不是 button：不能依赖 TopBar 的 .ibtn scoped 样式（父 scope 只作用到子组件根节点） */
.set-btn {
  width: 30px;
  height: 30px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-2);
  cursor: pointer;
  flex-shrink: 0;
  transition: background var(--dur-1) var(--ease), color var(--dur-1) var(--ease);
}
.set-btn svg { width: 15px; height: 15px; }
.set-btn:hover { background: var(--hover-bg); color: var(--text); }
.set-btn.on { color: var(--primary); background: var(--hover-bg); }
@media (max-width: 1180px) {
  .set-btn { width: 28px; height: 28px; }
}

.settings-drawer {
  position: fixed;
  top: calc(var(--topbar-h) + 8px);
  right: 14px;
  width: 288px;
  z-index: 60;
  padding: 13px 14px 14px;
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: 14px;
  box-shadow: 0 1px 2px rgba(16, 24, 40, 0.06), 0 18px 44px -16px rgba(16, 24, 40, 0.32);
  display: flex;
  flex-direction: column;
  gap: 11px;
}
:global(:root[data-theme='dark']) .settings-drawer {
  background: var(--surface-2);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.4), 0 18px 46px -14px rgba(0, 0, 0, 0.7);
}
.sd-title { font-size: 12px; font-weight: 650; color: var(--text); letter-spacing: 0.04em; }
.sd-row { display: flex; align-items: center; gap: 10px; }
.sd-row > label {
  flex: 0 0 64px;
  font-size: 11.5px;
  color: var(--text-2);
  white-space: nowrap;
}
.sd-row select {
  flex: 1;
  min-width: 0;
  height: 30px;
  padding: 0 8px;
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  background: var(--input-bg);
  color: var(--text);
  font-size: 11.5px;
  outline: none;
  cursor: pointer;
}
.sd-row select:focus { border-color: var(--primary); }
.sd-seg {
  flex: 1;
  display: flex;
  gap: 3px;
  padding: 3px;
  border-radius: 9px;
  background: var(--surface-2);
  border: 1px solid var(--border);
}
.sd-seg button {
  flex: 1;
  height: 24px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-2);
  font-size: 11.5px;
  cursor: pointer;
  transition: background var(--dur-1) var(--ease), color var(--dur-1) var(--ease);
}
.sd-seg button:hover { color: var(--text); }
.sd-seg button.on {
  background: var(--panel);
  color: var(--primary);
  font-weight: 650;
  box-shadow: 0 1px 2px rgba(16, 24, 40, 0.12);
}

.set-slide-enter-active, .set-slide-leave-active {
  transition: opacity 0.16s ease, transform 0.18s cubic-bezier(0.22, 0.8, 0.36, 1);
}
.set-slide-enter-from, .set-slide-leave-to {
  opacity: 0;
  transform: translateY(-10px);
}
</style>
