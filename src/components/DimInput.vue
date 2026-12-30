<script setup>
/* =============================================================
 * DimInput —— 支持四则运算的尺寸输入框
 *
 * 对标源木：输入框里直接写 3215-900*2，失焦 / 回车即得 1415。
 * - 聚焦时显示原始算式，失焦后显示结果（避免算式留在框里看不懂）
 * - 有算式时在下方浮出「= 1415」实时预览
 * - 上下箭头 / ↑↓ 键按 step 步进，行为与 el-input-number 一致
 * ============================================================= */
import { ref, computed, watch } from 'vue';
import { evalExpr } from '../utils/dim.js';
import { prefs, convertLength, toMm, lengthValue, unitCode } from '../core/prefs.js';

const props = defineProps({
  modelValue: { type: Number, default: 0 },
  min: { type: Number, default: null },
  max: { type: Number, default: null },
  step: { type: Number, default: 10 },
  disabled: { type: Boolean, default: false },
  integer: { type: Boolean, default: true },
  size: { type: String, default: 'default' },
  /* 非长度字段（角度等）：不参与长度单位换算 */
  unitless: { type: Boolean, default: false },
});
const emit = defineEmits(['update:modelValue', 'change']);

const inputEl = ref(null);
const focused = ref(false);
const bad = ref(false);

/* 显示单位：当前偏好单位（mm/cm/m/in/ft）；对外 v-model 永远是 mm */
const curUnit = computed(() => (props.unitless ? 'mm' : (prefs.unit || 'mm')));
function showValue(mm) {
  if (mm == null || mm === '') return '';
  if (props.unitless || curUnit.value === 'mm') return String(mm);
  return lengthValue(mm, curUnit.value);
}
const text = ref(showValue(props.modelValue));

const clamp = (v) => {
  let n = props.integer ? Math.round(v) : v;
  if (props.min != null) n = Math.max(props.min, n);
  if (props.max != null) n = Math.min(props.max, n);
  return n;
};

watch(() => props.modelValue, (v) => {
  if (focused.value) return;      // 聚焦期间不打断用户输入
  text.value = showValue(v);
  bad.value = false;
});
watch(curUnit, () => {
  if (!focused.value) text.value = showValue(props.modelValue);
});

/* 当前输入文本 → mm（支持四则运算，输入值按当前单位解释） */
function parseToMm(raw) {
  const v = evalExpr(raw);
  if (v == null) return null;
  if (props.unitless) {
    let n = Math.round(v);
    if (props.min != null) n = Math.max(props.min, n);
    if (props.max != null) n = Math.min(props.max, n);
    return n;
  }
  let mm = curUnit.value === 'mm' ? v : toMm(v, curUnit.value);
  mm = Math.round(mm);
  if (props.min != null) mm = Math.max(props.min, mm);
  if (props.max != null) mm = Math.min(props.max, mm);
  return mm;
}

const hint = computed(() => {
  if (!focused.value) return '';
  const s = String(text.value || '').trim();
  if (!s || !/[+\-*/()]/.test(s.replace(/^\s*-/, ''))) return '';
  const mm = parseToMm(s);
  if (mm == null) return '';
  return '= ' + showValue(mm) + (props.unitless ? '' : ' ' + unitCode());
});

function onFocus() {
  focused.value = true;
  bad.value = false;
}

function commit() {
  const v = parseToMm(text.value);
  if (v == null) {
    /* 解析失败：回退到上一个有效值，并短暂标红 */
    text.value = showValue(props.modelValue);
    bad.value = true;
    setTimeout(() => { bad.value = false; }, 900);
    return;
  }
  text.value = showValue(v);
  if (v !== props.modelValue) {
    emit('update:modelValue', v);
    emit('change', v);
  }
}

function onBlur() {
  commit();
  focused.value = false;
}

function onInput(e) {
  text.value = e.target.value;
}

function step(dir) {
  if (props.disabled) return;
  const raw = evalExpr(text.value);
  const base = raw == null ? Number(props.modelValue) || 0 : (curUnit.value === 'mm' ? raw : toMm(raw, curUnit.value));
  const v = clamp(Math.round(base) + dir * props.step);
  text.value = showValue(v);
  if (v !== props.modelValue) {
    emit('update:modelValue', v);
    emit('change', v);
  }
}

function onKeydown(e) {
  if (props.disabled) return;
  if (e.key === 'Enter') { commit(); e.target.blur(); return; }
  if (e.key === 'Escape') {
    text.value = showValue(props.modelValue);
    focused.value = false;
    e.target.blur();
    return;
  }
  if (e.key === 'ArrowUp') { e.preventDefault(); step(1); return; }
  if (e.key === 'ArrowDown') { e.preventDefault(); step(-1); }
}

function focusInput() {
  if (props.disabled || !inputEl.value) return;
  inputEl.value.focus();
  inputEl.value.select();
}
defineExpose({ focus: focusInput });
</script>

<template>
  <div
    class="dim"
    :class="[size, { focus: focused, disabled, bad }]"
    :title="disabled ? '' : '支持四则运算，例如 3215-900*2'"
    @click="focusInput"
  >
    <input
      ref="inputEl"
      :value="text"
      :disabled="disabled"
      type="text"
      inputmode="decimal"
      autocomplete="off"
      spellcheck="false"
      @focus="onFocus"
      @blur="onBlur"
      @input="onInput"
      @keydown="onKeydown"
    />
    <span v-if="hint" class="hint">{{ hint }}</span>
    <div v-if="!disabled" class="spins">
      <button type="button" tabindex="-1" @click.stop="step(1)">▲</button>
      <button type="button" tabindex="-1" @click.stop="step(-1)">▼</button>
    </div>
  </div>
</template>

<style scoped>
.dim {
  position: relative;
  display: flex;
  align-items: center;
  width: 100%;
  height: 32px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-sm);
  background: var(--input-bg);
  transition: border-color var(--dur-1) var(--ease), box-shadow var(--dur-1) var(--ease);
  overflow: visible;
}
.dim.small { height: 24px; }
.dim:hover:not(.disabled) { border-color: var(--ink-300); }
.dim.focus { border-color: var(--primary); box-shadow: 0 0 0 3px rgba(36, 43, 52, 0.1); }
.dim.bad { border-color: var(--danger); box-shadow: 0 0 0 3px rgba(180, 35, 24, 0.12); }
.dim.disabled { background: var(--hover-bg); cursor: not-allowed; }

.dim input {
  flex: 1;
  min-width: 0;
  height: 100%;
  padding: 0 8px;
  border: none;
  outline: none;
  background: transparent;
  color: var(--text);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  text-align: left;
}
.dim.small input { padding: 0 6px; font-size: 11px; }
.dim input:disabled { color: var(--text-3); cursor: not-allowed; }

.spins {
  display: flex;
  flex-direction: column;
  justify-content: center;
  width: 18px;
  height: 100%;
  border-left: 1px solid var(--border);
  flex-shrink: 0;
}
.spins button {
  height: 50%;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--text-3);
  font-size: 7px;
  line-height: 1;
  cursor: pointer;
}
.spins button:hover { color: var(--text); background: var(--surface-2); }

/* 算式预览：浮在输入框下方，不挤占布局 */
.hint {
  position: absolute;
  left: 0;
  top: calc(100% + 4px);
  padding: 2px 7px;
  border-radius: 5px;
  background: var(--primary);
  color: var(--on-primary);
  box-shadow: var(--shadow-1);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  pointer-events: none;
  z-index: 20;
}
</style>
