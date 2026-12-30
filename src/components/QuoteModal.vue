<script setup>
/* =============================================================
 * 报价弹窗（v1.6 重做样式）
 *
 * 旧版是一个 ElMessageBox 纯文本弹窗，长、密、没有层次。
 * 新版按「一眼看到总价——知道钱花在哪——能拿去报价」三段组织：
 *   hero   总价 + 折合单价 + 关键指标
 *   构成   板材 / 封边 / 五金 的堆叠占比条
 *   明细   分项金额与占比表（板材按材质+厚度合并）
 * ============================================================= */
import { computed } from 'vue';
import { ElMessage } from 'element-plus';
import { useDesignStore } from '../store/design.js';
import { MATERIALS } from '../data/index.js';
import { BOARD_TYPES, HARDWARE_PRICE, boardUnitPrice } from '../data/prices.js';
import { cabinetFootprintArea, roomPlanFootprintArea, COST_CAT_NAMES } from '../core/parts.js';
import { prefs, fmtMoney, currencySuffix, convertMoney, toCny } from '../core/prefs.js';

const store = useDesignStore();

const visible = computed({
  get: () => store.quoteVisible,
  set: (v) => { store.quoteVisible = v; },
});

const summary = computed(() => store.bom.summary);
/* 报价按当前画布（空间）统计与命名，不随活动墙体变化 */
const canvasName = computed(() => (store.room && store.room.name) || (store.wall && store.wall.name) || '');
/* M19：台面 / 挡水 / 开孔加工费是「参考项」，与板材 ×2.2 的主报价口径分离 */
const reference = computed(() => store.bom.counter || { on: false, items: [], total: 0 });

const money = (n) => fmtMoney(n);
const priceUnit = computed(() => currencySuffix());
const num = (n, d = 0) => Number(n || 0).toFixed(d);

const cabCount = computed(() => (store.room.cabinets || []).filter((c) => !c.hidden).length);
/* 投影面积：柜体投影到墙面所占的面积（重叠柜体按并集只算一次）
 * M9/T4.3：整个空间口径 —— 多墙时各面墙分别并集后相加（跨墙不能合并区间）；
 * 旋转柜的沿墙跨度由 cabinetPlanFrame 给出。 */
const projArea = computed(() => cabinetFootprintArea(store.room));
/* 占地：平面轮廓并集（转角柜/旋转柜真实占的地面，与投影面积是两个口径） */
const planArea = computed(() => roomPlanFootprintArea(store.room));

/* M20：板材单价自定义 —— 工程级覆盖（按基材 key 存），缺省用 BOARD_TYPES 默认价 */
const boardOptions = computed(() => Object.keys(BOARD_TYPES).map((k) => ({
  value: k,
  label: `${BOARD_TYPES[k].name}（${fmtMoney(boardUnitPrice(k, store.boardPrices))}/㎡）`,
})));
const boardBodySel = computed({
  get: () => store.boardBody,
  set: (v) => store.setBoardType('body', v),
});
const boardDoorSel = computed({
  get: () => store.boardDoor,
  set: (v) => store.setBoardType('door', v),
});
/* 单价输入按当前货币显示，落库仍为 CNY/㎡ */
function priceGet(key) {
  const v = convertMoney(boardUnitPrice(key, store.boardPrices));
  return Number.isInteger(v) ? v : Math.round(v * 100) / 100;
}
function priceSet(key, v) {
  store.setBoardPrice(key, Number(v) > 0 ? toCny(v) : v);
}
const bodyPrice = computed({
  get: () => priceGet(store.boardBody),
  set: (v) => priceSet(store.boardBody, v),
});
const doorPrice = computed({
  get: () => priceGet(store.boardDoor),
  set: (v) => priceSet(store.boardDoor, v),
});
const bodyCustom = computed(() => !!(store.boardPrices && store.boardPrices[store.boardBody] != null));
const doorCustom = computed(() => !!(store.boardPrices && store.boardPrices[store.boardDoor] != null));

const cost = computed(() => summary.value.cost);
const material = computed(() => cost.value.material || 0);

/* M27：计价方式 —— net 按板件净面积（现口径）/ projection 按投影面积（投影面积 × 综合单价） */
const pricingMode = computed(() => (store.pricingMode === 'projection' ? 'projection' : 'net'));
const isProjection = computed(() => pricingMode.value === 'projection');
const projQuote = computed(() => summary.value.projection || {
  area: projArea.value, unit: 0, total: 0, bodyUnit: 0, doorUnit: 0,
  bodyShare: 0.7, doorShare: 0.3, coef: 3.6, factor: 2.2,
});
const activeTotal = computed(() => (isProjection.value ? projQuote.value.total : cost.value.total));

/* 三档成本构成（板材 / 封边 / 五金） */
const segs = computed(() => {
  const s = summary.value;
  const m = material.value || 1;
  const list = [
    { key: 'board', name: '板材', amount: s.cost.board, color: '#2F3640' },
    { key: 'band', name: '封边', amount: s.cost.band, color: '#A16207' },
    { key: 'hardware', name: '五金', amount: s.cost.hardware, color: '#9AA4AF' },
  ];
  return list.map((x) => ({ ...x, pct: Math.round((x.amount / m) * 1000) / 10 }));
});

const hwNames = { hinge: '铰链', bar: '条形拉手', dot: '圆点拉手', slide: '抽屉滑轨', pin: '层板销' };

const costRows = computed(() => {
  const s = summary.value;
  const rows = [];
  s.groups.forEach((g) => {
    rows.push({
      kind: 'board',
      name: COST_CAT_NAMES[g.cat] || '板材',
      spec: `${(MATERIALS[g.mat] || {}).name || g.mat}饰面 · ${(g.cat === 'special')
        ? '特殊面材，按饰面计价'
        : (g.cat === 'door' ? s.boardTypes.doorName : s.boardTypes.bodyName)} · ${g.T}mm`,
      qty: `${g.pieces} 块 / ${g.sheets} 张`,
      base: g.cost,
    });
  });
  rows.push({ kind: 'band', name: '封边', spec: 'PVC / ABS 同档', qty: `${num(s.bandM, 1)} m`, base: s.cost.band });
  Object.keys(hwNames).forEach((k) => {
    const q = (s.hardware || {})[k] || 0;
    if (!q) return;
    rows.push({
      kind: 'hardware',
      name: '五金',
      spec: `${hwNames[k]} · 单价 ${money(HARDWARE_PRICE[k] || 0)}`,
      qty: `${q} 件`,
      base: q * (HARDWARE_PRICE[k] || 0),
    });
  });
  const m = material.value || 1;
  rows.forEach((r) => {
    r.pct = Math.round((r.base / m) * 1000) / 10;
    r.quoted = Math.round(r.base * (cost.value.factor || 1));
  });
  return rows;
});

/* 折合单价：按投影面积（客户最熟悉的口径）与板件净面积各给一个（跟随当前计价方式的总价） */
const perProj = computed(() => (projArea.value ? activeTotal.value / projArea.value : 0));
const perNet = computed(() => (summary.value.area ? activeTotal.value / summary.value.area : 0));

const shelfLine = computed(() => {
  const s = summary.value.shelves || {};
  const bits = [];
  if (s.adjustable) bits.push(`活动层板 ${s.adjustable} 块（32mm 排钻）`);
  if (s.fixed) bits.push(`固定层板 ${s.fixed} 块`);
  if (summary.value.rails) bits.push(`拉条 ${summary.value.rails} 根`);
  return bits.join(' · ');
});

function quoteText() {
  const s = summary.value;
  const proj = projQuote.value;
  const lines = [
    `柜立方 CabiCube · 报价单（${canvasName.value}）`,
    `计价方式：${isProjection.value ? '按投影面积' : '按板件净面积'} ｜ 柜体 ${cabCount.value} 组 ｜ 板件 ${s.pieces} 块（${s.rows} 种规格）｜ 板材 ${s.sheets} 张 ｜ 净面积 ${num(s.area, 2)} ㎡ ｜ 封边 ${num(s.bandM, 1)} m`,
    `板材类型：柜体 ${s.boardTypes.bodyName}（${fmtMoney(s.boardTypes.bodyUnit)}/㎡） ｜ 柜门 ${s.boardTypes.doorName}（${fmtMoney(s.boardTypes.doorUnit)}/㎡）（面板贴皮饰面不计价差）`,
  ];
  if (shelfLine.value) lines.push(`工艺：${shelfLine.value}`);
  if (isProjection.value) {
    lines.push(`投影面积 ${num(proj.area, 2)} ㎡ × 综合单价 ${money(proj.unit)}/㎡ ＝ 预估报价：${money(proj.total)}（综合单价 =（柜体板价 × ${Math.round(proj.bodyShare * 100)}% ＋ 柜门板价 × ${Math.round(proj.doorShare * 100)}%）× 展开系数 ${proj.coef} × 综合系数 ${proj.factor}，已含封边 / 五金 / 开料加工 / 人工 / 利润）`);
    lines.push(`材料成本（按板件净面积明细参考）：板材 ${money(s.cost.board)}（柜体 ${money(s.cost.boardBody)} / 柜门 ${money(s.cost.boardDoor)}${s.cost.special ? ' / 特殊面板 ' + money(s.cost.special) : ''}）＋ 封边 ${money(s.cost.band)} ＋ 五金 ${money(s.cost.hardware)} ＝ ${money(s.cost.material)}，× ${s.cost.factor} ≈ ${money(s.cost.total)}`);
  } else {
    lines.push(`材料成本：板材 ${money(s.cost.board)}（柜体 ${money(s.cost.boardBody)} / 柜门 ${money(s.cost.boardDoor)}${s.cost.special ? ' / 特殊面板 ' + money(s.cost.special) : ''}）＋ 封边 ${money(s.cost.band)} ＋ 五金 ${money(s.cost.hardware)} ＝ ${money(s.cost.material)}`);
    lines.push(`预估报价：${money(s.cost.total)}（材料 × ${s.cost.factor}，含开料加工 / 封边人工 / 运输 / 利润）`);
  }
  lines.push(`折合：投影面积 ${money(perProj.value)}/㎡（投影 ${num(projArea.value, 2)} ㎡） ｜ 板件净面积 ${money(perNet.value)}/㎡`);
  if (reference.value.items.length) {
    lines.push(`参考项（不计入报价）：${reference.value.items.map((it) => `${it.label} ${it.qty}${it.unit} ${money(it.amount)}`).join(' ＋ ')} ＝ ${money(reference.value.total)}`);
  }
  lines.push('注：台面 / 后挡水 / 开孔加工费仅列为参考项，不参与主报价公式；不含五金升级、现场安装与运输上楼，实际以工厂复尺及台面厂报价为准。');
  return lines.join('\n');
}

async function copyQuote() {
  const text = quoteText();
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    ElMessage.success('报价已复制，可直接粘贴给客户');
  } catch (e) {
    ElMessage.warning('浏览器未允许复制，请手动选择文本');
  }
}

function openBom() {
  store.quoteVisible = false;
  store.openBom();
}
</script>

<template>
  <el-dialog
    v-model="visible"
    width="780px"
    top="5vh"
    append-to-body
    class="quote-dlg"
    :show-close="true"
    title=""
  >
    <template #header>
      <div class="q-head">
        <h2>报价估算</h2>
        <span class="q-head-sub">{{ canvasName }} · {{ cabCount }} 组柜体</span>
      </div>
    </template>

    <!-- M27：计价方式（板件净面积 / 投影面积） -->
    <div class="q-mode" data-role="pricing-mode">
      <span class="q-mode-lbl">计价方式</span>
      <el-radio-group :model-value="pricingMode" size="small" data-role="pricing-group"
        @change="(v) => store.setPricingMode(v)">
        <el-radio-button value="net" data-role="pricing-net">按板件净面积</el-radio-button>
        <el-radio-button value="projection" data-role="pricing-projection">按投影面积</el-radio-button>
      </el-radio-group>
    </div>

    <!-- 总价区 -->
    <div class="q-hero">
      <div class="q-hero-main">
        <div class="q-eyebrow">预估报价{{ isProjection ? ' · 按投影面积' : '' }}</div>
        <div class="q-total">{{ money(activeTotal) }}</div>
        <div class="q-caption" v-if="isProjection">
          投影 {{ num(projArea, 2) }} ㎡ × 综合单价 {{ money(projQuote.unit) }}/㎡（含封边 / 五金 / 人工 / 利润）
        </div>
        <div class="q-caption" v-else>
          材料 {{ money(cost.material) }} × {{ cost.factor }}（含开料加工 / 封边人工 / 运输 / 利润）
        </div>
      </div>
      <div class="q-hero-side">
        <div class="q-metric">
          <span>折合投影（{{ num(projArea, 2) }} ㎡）</span>
          <b>{{ money(perProj) }}<i>/㎡</i></b>
        </div>
        <div class="q-metric">
          <span>板件净面积单价</span>
          <b>{{ money(perNet) }}<i>/㎡</i></b>
        </div>
        <div class="q-metric">
          <span>板件 / 板材</span>
          <b>{{ summary.pieces }}<i>块</i> · {{ summary.sheets }}<i>张</i></b>
        </div>
        <div class="q-metric">
          <span>占地（平面轮廓并集）</span>
          <b>{{ num(planArea, 2) }}<i>㎡</i></b>
        </div>
      </div>
    </div>

    <!-- 板材选择 -->
    <div class="q-block">
      <div class="q-block-hd">
        <span>板材类型</span>
        <span class="q-block-hint">定制柜基材为非实木板材，面板贴皮饰面只影响花色不计价差</span>
      </div>
      <div class="q-board-row">
        <label class="q-board-lbl">柜体板材</label>
        <el-select v-model="boardBodySel" size="small" class="q-board-sel q-board-sel--body">
          <el-option v-for="o in boardOptions" :key="o.value" :value="o.value" :label="o.label" />
        </el-select>
        <label class="q-board-lbl">单价</label>
        <el-input-number v-model="bodyPrice" :min="1" :max="9999" :step="1" size="small"
          controls-position="right" class="q-price-in" data-role="board-price-body" />
        <span class="q-price-unit">{{ priceUnit }}</span>
        <button class="q-price-reset" :disabled="!bodyCustom" title="恢复默认单价"
          data-role="board-price-reset-body" @click="store.resetBoardPrice(store.boardBody)">恢复默认</button>
      </div>
      <div class="q-board-row" style="margin-top: 8px">
        <label class="q-board-lbl">柜门板材</label>
        <el-select v-model="boardDoorSel" size="small" class="q-board-sel q-board-sel--door">
          <el-option v-for="o in boardOptions" :key="o.value" :value="o.value" :label="o.label" />
        </el-select>
        <label class="q-board-lbl">单价</label>
        <el-input-number v-model="doorPrice" :min="1" :max="9999" :step="1" size="small"
          controls-position="right" class="q-price-in" data-role="board-price-door" />
        <span class="q-price-unit">{{ priceUnit }}</span>
        <button class="q-price-reset" :disabled="!doorCustom" title="恢复默认单价"
          data-role="board-price-reset-door" @click="store.resetBoardPrice(store.boardDoor)">恢复默认</button>
      </div>
      <div class="q-note dim" v-if="!isProjection">玻璃、镜面、金属拉丝等特殊门板不是板材，按饰面单价单独计价；切换板材后下方明细与报价即时重算。</div>
      <div class="q-note dim" v-else>投影面积计价按综合单价整包估算，封边 / 五金 / 人工已含；特殊门板不单独加价，台面仍列参考项。</div>
    </div>

    <!-- 成本构成（按板件净面积） -->
    <div class="q-block" v-if="!isProjection">
      <div class="q-block-hd">
        <span>材料成本构成</span>
        <span class="q-block-val">{{ money(cost.material) }}</span>
      </div>
      <div class="q-bar">
        <div
          v-for="s in segs"
          :key="s.key"
          class="q-seg"
          :style="{ width: Math.max(s.pct, 0.5) + '%', background: s.color }"
          :title="`${s.name} ${money(s.amount)}（${s.pct}%）`"
        >
          <span v-if="s.pct >= 10">{{ s.pct }}%</span>
        </div>
      </div>
      <div class="q-legend">
        <span v-for="s in segs" :key="s.key" class="q-legend-item">
          <i :style="{ background: s.color }"></i>
          {{ s.name }}
          <b>{{ money(s.amount) }}</b>
          <em>{{ s.pct }}%</em>
        </span>
      </div>
    </div>

    <!-- 投影面积计价（M27） -->
    <div class="q-block" v-else data-role="projection-quote">
      <div class="q-block-hd">
        <span>投影面积计价</span>
        <span class="q-block-val">{{ money(projQuote.total) }}</span>
      </div>
      <div class="q-proj">
        <div class="q-proj-cell">
          <span>投影面积</span>
          <b>{{ num(projQuote.area, 2) }}<i>㎡</i></b>
        </div>
        <span class="q-proj-op">×</span>
        <div class="q-proj-cell">
          <span>综合单价</span>
          <b>{{ money(projQuote.unit) }}<i>/㎡</i></b>
        </div>
        <span class="q-proj-op">=</span>
        <div class="q-proj-cell total">
          <span>预估报价</span>
          <b>{{ money(projQuote.total) }}</b>
        </div>
      </div>
      <div class="q-note dim">
        综合单价 =（柜体 {{ summary.boardTypes.bodyName }} {{ money(projQuote.bodyUnit) }} × {{ Math.round((projQuote.bodyShare || 0.7) * 100) }}%
        ＋ 柜门 {{ summary.boardTypes.doorName }} {{ money(projQuote.doorUnit) }} × {{ Math.round((projQuote.doorShare || 0.3) * 100) }}%）
        × 展开系数 {{ projQuote.coef }} × 综合系数 {{ projQuote.factor }}；已含封边、五金、开料加工与利润。
      </div>
    </div>

    <!-- 明细表（按板件净面积） -->
    <div class="q-block" v-if="!isProjection">
      <div class="q-block-hd">
        <span>分项明细</span>
        <span class="q-block-hint">分项金额 × {{ cost.factor }} = 报价</span>
      </div>
      <el-table :data="costRows" size="small" class="q-table" max-height="252" border>
        <el-table-column label="类别" width="86">
          <template #default="{ row }">
            <span class="q-kind" :class="row.kind">{{ row.name }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="spec" label="规格 / 说明" min-width="190" show-overflow-tooltip />
        <el-table-column prop="qty" label="数量" width="120" align="right" />
        <el-table-column label="材料成本" width="100" align="right">
          <template #default="{ row }">{{ money(row.base) }}</template>
        </el-table-column>
        <el-table-column label="占比" width="72" align="right">
          <template #default="{ row }"><span class="q-pct">{{ row.pct }}%</span></template>
        </el-table-column>
        <el-table-column label="计入报价" width="104" align="right">
          <template #default="{ row }"><b>{{ money(row.quoted) }}</b></template>
        </el-table-column>
      </el-table>
      <div class="q-sum">
        <span>材料合计 <b>{{ money(cost.material) }}</b></span>
        <span class="q-sum-op">× {{ cost.factor }}</span>
        <span class="q-sum-total">预估报价 <b>{{ money(cost.total) }}</b></span>
      </div>
    </div>

    <!-- M19：参考项（台面 / 挡水 / 开孔加工），只列示、不进主报价 -->
    <div class="q-block" v-if="reference.items.length" data-role="counter-reference">
      <div class="q-block-hd">
        <span>参考项 · 台面与开孔加工（不计入上方报价）</span>
        <span class="q-block-val">{{ money(reference.total) }}</span>
      </div>
      <el-table :data="reference.items" size="small" class="q-table" border>
        <el-table-column prop="label" label="项目" min-width="150" />
        <el-table-column label="数量" width="92" align="right">
          <template #default="{ row }">{{ row.qty }} {{ row.unit }}</template>
        </el-table-column>
        <el-table-column label="参考单价" width="100" align="right">
          <template #default="{ row }">{{ money(row.price) }}</template>
        </el-table-column>
        <el-table-column label="金额" width="100" align="right">
          <template #default="{ row }"><b>{{ money(row.amount) }}</b></template>
        </el-table-column>
        <el-table-column prop="note" label="说明" min-width="160" show-overflow-tooltip />
      </el-table>
      <div class="q-note dim">
        台面按贴地地柜实时派生的分段长度计延米，开孔加工按孔数计；仅作方案阶段粗估参考，由台面厂单独报价，{{ isProjection ? '不参与投影面积综合单价' : `不参与板材 × ${cost.factor} 公式` }}。
      </div>
    </div>

    <div class="q-note" v-if="shelfLine">工艺构成：{{ shelfLine }}</div>
    <div class="q-note dim" v-if="!isProjection">
      计价口径：板件按净锯面积（成品尺寸 − 封边厚度）× 所选板材类型单价 × 厚度系数；柜体 / 柜门板材分开计价，面板贴皮饰面不另计价；
      板材按 1220×2440、利用率 82% 折算张数。投影面积 = 柜体投影到墙面所占的面积（同一面墙重叠部分只算一次）；
      占地 = 平面 footprint 并集（转角 / 旋转柜真实占的地面），两者口径不同，不能互相比较。
      不含台面、五金升级、现场安装与上楼费，实际以工厂复尺报价为准。
    </div>
    <div class="q-note dim" v-else>
      计价口径：投影面积 = 柜体投影到墙面所占的面积（同一面墙重叠部分只算一次，各墙分别并集后相加）× 综合单价；
      综合单价由柜体 / 柜门板材单价按 70% / 30% 加权 × 展开系数 {{ projQuote.coef }} × 综合系数 {{ projQuote.factor }} 折算，已含封边、五金、开料加工、人工与利润。
      不含台面、五金升级、现场安装与上楼费，实际以工厂复尺报价为准。
    </div>

    <template #footer>
      <div class="q-foot">
        <el-button @click="copyQuote">复制报价单</el-button>
        <el-button @click="openBom">查看开料单</el-button>
        <el-button type="primary" @click="store.quoteVisible = false">完成</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
/* ---------- 头部 ---------- */
.q-head { display: flex; align-items: baseline; gap: 10px; }
.q-head h2 { margin: 0; font-size: 15px; font-weight: 600; color: var(--text); }
.q-head-sub { font-size: 11.5px; color: var(--text-3); }

/* M27：计价方式 */
.q-mode { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; }
.q-mode-lbl { font-size: 12px; color: var(--text-2); white-space: nowrap; }

/* 投影面积计价 */
.q-proj {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface-2);
}
.q-proj-cell { display: flex; flex-direction: column; gap: 2px; min-width: 110px; }
.q-proj-cell span { font-size: 11px; color: var(--text-3); }
.q-proj-cell b { font-size: 18px; color: var(--text); font-variant-numeric: tabular-nums; }
.q-proj-cell b i { font-size: 10px; font-style: normal; color: var(--text-3); margin-left: 1px; }
.q-proj-cell.total { margin-left: auto; text-align: right; }
.q-proj-cell.total b { color: var(--primary); font-size: 20px; }
.q-proj-op { font-size: 14px; color: var(--text-3); }

/* ---------- 总价 ---------- */
.q-hero {
  display: flex;
  gap: 18px;
  padding: 16px 18px;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--surface-2);
  box-shadow: var(--shadow-inset);
}
.q-hero-main { flex: 1; min-width: 0; }
.q-eyebrow { font-size: 11.5px; color: var(--text-3); letter-spacing: 0.6px; }
.q-total {
  font-size: 36px;
  font-weight: 700;
  line-height: 1.1;
  margin: 4px 0 6px;
  color: var(--text);
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.9px;
}
.q-caption { font-size: 11.5px; color: var(--text-3); line-height: 1.5; }
.q-hero-side {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding-left: 16px;
  border-left: 1px dashed var(--border-strong);
  min-width: 208px;
}
.q-metric { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.q-metric span { font-size: 11px; color: var(--text-3); white-space: nowrap; }
.q-metric b { font-size: 14px; color: var(--text); font-variant-numeric: tabular-nums; }
.q-metric b i { font-size: 10px; font-style: normal; color: var(--text-3); margin-left: 1px; }

/* ---------- 区块 ---------- */
.q-block { margin-top: 16px; }
.q-block-hd {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 8px;
  font-size: 12px;
  color: var(--text-2);
  font-weight: 600;
}
.q-block-val { font-size: 13px; color: var(--text); font-variant-numeric: tabular-nums; }
.q-block-hint { font-weight: 400; font-size: 11px; color: var(--text-3); }

/* 堆叠占比条 */
.q-bar {
  display: flex;
  height: 14px;
  border-radius: var(--radius-pill);
  overflow: hidden;
  background: var(--surface-2);
  box-shadow: inset 0 0 0 1px var(--border);
}
.q-seg {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 9.5px;
  color: #fff;
  transition: width 0.3s ease;
}
.q-legend { display: flex; gap: 18px; margin-top: 8px; flex-wrap: wrap; }
.q-legend-item { display: flex; align-items: center; gap: 5px; font-size: 11.5px; color: var(--text-2); }
.q-legend-item i { width: 8px; height: 8px; border-radius: 2px; }
.q-legend-item b { font-variant-numeric: tabular-nums; color: var(--text); }
.q-legend-item em { font-style: normal; font-size: 10.5px; color: var(--text-3); }

/* 板材选择 */
.q-board-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.q-board-lbl { font-size: 12px; color: var(--text-2); white-space: nowrap; }
.q-board-sel { width: 220px; }
.q-price-in { width: 112px; }
.q-price-unit { font-size: 11px; color: var(--text-3); white-space: nowrap; margin-left: -4px; }
.q-price-reset {
  height: 24px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--input-bg);
  color: var(--text-2);
  font-size: 11px;
  white-space: nowrap;
  cursor: pointer;
}
.q-price-reset:hover:not(:disabled) { border-color: var(--ink-300); color: var(--text); }
.q-price-reset:disabled { opacity: 0.42; cursor: default; }

/* 表格 */
.q-table { border-radius: var(--radius); overflow: hidden; }
.q-table :deep(.el-table__cell) { padding: 5px 0; }
.q-table :deep(.el-table__header th) {
  background: var(--bg);
  color: var(--text-3);
  font-weight: 600;
  font-size: 11px;
}
.q-kind {
  display: inline-block;
  padding: 1px 8px;
  border-radius: var(--radius-pill);
  font-size: 10.5px;
  background: var(--surface-2);
  color: var(--text-2);
  border: 1px solid var(--border);
}
.q-kind.board { color: #337ecc; border-color: rgba(64, 158, 255, 0.35); background: rgba(64, 158, 255, 0.08); }
.q-kind.band { color: #4e9a2f; border-color: rgba(103, 194, 58, 0.35); background: rgba(103, 194, 58, 0.08); }
.q-kind.hardware { color: #b0781f; border-color: rgba(230, 162, 60, 0.35); background: rgba(230, 162, 60, 0.08); }
.q-pct { color: var(--text-3); font-variant-numeric: tabular-nums; }

/* 合计行 */
.q-sum {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  margin-top: 10px;
  padding: 10px 14px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface-2);
  font-size: 12px;
  color: var(--text-2);
}
.q-sum b { color: var(--text); font-variant-numeric: tabular-nums; }
.q-sum-op { color: var(--text-3); }
.q-sum-total { padding-left: 12px; border-left: 1px solid var(--border-strong); }
.q-sum-total b { color: var(--primary); font-size: 15px; }

/* 说明 */
.q-note {
  margin-top: 12px;
  font-size: 11px;
  line-height: 1.65;
  color: var(--text-2);
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 9px;
  padding: 9px 11px;
}
.q-note.dim { color: var(--text-3); margin-top: 6px; }

.q-foot { display: flex; justify-content: flex-end; gap: 8px; }
</style>
