<script setup>
import { ref, computed } from 'vue';
import { ElMessage } from 'element-plus';
import { useDesignStore } from '../store/design.js';
import { downloadText, stamp } from '../core/exporters.js';
import { partsToCSV, PART_GROUPS } from '../core/parts.js';
import { MATERIALS } from '../data/index.js';
import { MATERIAL_PRICE, BAND_PRICE_PER_M, HARDWARE_PRICE, thickFactor, BOARD_TYPES, boardUnitPrice } from '../data/prices.js';
import { COST_CAT_NAMES } from '../core/parts.js';
import { fmtMoney } from '../core/prefs.js';

const store = useDesignStore();
const tab = ref('detail');
const cabFilter = ref('all');
const groupFilter = ref('all');

const visible = computed({
  get: () => store.bomVisible,
  set: (v) => { store.bomVisible = v; },
});

const bom = computed(() => store.bom);
const canvasName = computed(() => (store.room && store.room.name) || (store.wall && store.wall.name) || '');
const summary = computed(() => bom.value.summary);
/* M27：报价计价方式（net 板件净面积 / projection 投影面积）—— BOM 明细本身始终按板件净面积 */
const isProjection = computed(() => store.pricingMode === 'projection');
const projQuote = computed(() => summary.value.projection || { area: 0, unit: 0, total: 0 });
const activeTotal = computed(() => (isProjection.value ? projQuote.value.total : summary.value.cost.total));

const rows = computed(() => {
  let list = bom.value.parts;
  if (cabFilter.value !== 'all') list = list.filter((p) => p.cabId === cabFilter.value);
  if (groupFilter.value !== 'all') {
    const roles = PART_GROUPS[groupFilter.value] || [];
    list = list.filter((p) => roles.includes(p.role));
  }
  return list;
});

/* 板材类型单价（与 summarizeParts 同口径）：特殊面材按饰面价，门板类按柜门板材 */
const bodyUnit = computed(() => boardUnitPrice(store.boardBody, store.boardPrices));
const doorUnit = computed(() => boardUnitPrice(store.boardDoor, store.boardPrices));
const DOOR_ROLES = ['door', 'drawer', 'flip'];
const rowCost = (p) => {
  const unit = ['glass', 'mirror', 'metal'].includes(p.mat)
    ? (MATERIAL_PRICE[p.mat] || 168)
    : (DOOR_ROLES.includes(p.role) ? doorUnit.value : bodyUnit.value);
  return Math.round(p.area * unit * thickFactor(p.T));
};

const hardwareRows = computed(() => {
  const hw = summary.value.hardware || {};
  const names = { hinge: '铰链', bar: '条形拉手', dot: '圆点拉手', slide: '抽屉滑轨', pin: '层板销' };
  return Object.keys(names).map((k) => ({
    key: k,
    name: names[k],
    qty: hw[k] || 0,
    price: HARDWARE_PRICE[k] || 0,
    amount: (hw[k] || 0) * (HARDWARE_PRICE[k] || 0),
  })).filter((r) => r.qty > 0);
});

const fmt = (n) => Number(n || 0).toLocaleString('zh-CN');
const money = (n) => fmtMoney(n);

function onExportCSV() {
  if (!rows.value.length) { ElMessage.warning('没有可导出的板件'); return; }
  const csv = partsToCSV(rows.value, { wallName: canvasName.value, summary: summary.value });
  const base = `柜立方-开料单-${canvasName.value.replace(/[\\/:*?"<>|\s]/g, '')}-${stamp()}`;
  // 带 BOM 头，Excel 直接双击不乱码
  downloadText('\uFEFF' + csv, `${base}.csv`, 'text/csv;charset=utf-8');
  ElMessage.success(`已导出 ${rows.value.length} 行板件`);
}

const cabinetOptions = computed(() => [
  { value: 'all', label: `全部柜体（${bom.value.parts.length} 行）` },
  ...bom.value.byCab.map((c) => ({ value: c.id, label: `${c.name}（${c.count} 行 / ${c.pieces} 块）` })),
]);

const GROUP_KEYS = Object.keys(PART_GROUPS);
</script>

<template>
  <el-dialog v-model="visible" title="开料单 · BOM" width="980px" top="5vh" append-to-body class="bom-dlg">
    <div class="sum">
      <div class="card">
        <span class="k">板件</span>
        <b class="v">{{ fmt(summary.pieces) }}</b>
        <span class="u">块 / {{ summary.rows }} 行</span>
      </div>
      <div class="card">
        <span class="k">板材</span>
        <b class="v">{{ fmt(summary.sheets) }}</b>
        <span class="u">张（1220×2440，利用率 82%）</span>
      </div>
      <div class="card">
        <span class="k">净面积</span>
        <b class="v">{{ summary.area.toFixed(2) }}</b>
        <span class="u">㎡</span>
      </div>
      <div class="card">
        <span class="k">封边</span>
        <b class="v">{{ summary.bandM.toFixed(1) }}</b>
        <span class="u">m</span>
      </div>
      <div class="card total">
        <span class="k">预估报价{{ isProjection ? ' · 投影面积' : '' }}</span>
        <b class="v">{{ money(activeTotal) }}</b>
        <span class="u" v-if="isProjection">投影 {{ projQuote.area }} ㎡ × 综合单价 {{ money(projQuote.unit) }}/㎡（含封边/五金/人工/利润）</span>
        <span class="u" v-else>材料 {{ money(summary.cost.material) }} × {{ summary.cost.factor }}（含加工/人工/利润）</span>
      </div>
    </div>

    <div class="bar">
      <el-radio-group v-model="tab" size="small">
        <el-radio-button value="detail">板件明细</el-radio-button>
        <el-radio-button value="board">板材与成本</el-radio-button>
        <el-radio-button value="hw">五金</el-radio-button>
      </el-radio-group>
      <div class="sp"></div>
      <template v-if="tab === 'detail'">
        <el-select v-model="cabFilter" size="small" style="width: 190px">
          <el-option v-for="o in cabinetOptions" :key="o.value" :value="o.value" :label="o.label" />
        </el-select>
        <el-select v-model="groupFilter" size="small" style="width: 120px">
          <el-option value="all" label="全部分组" />
          <el-option v-for="g in GROUP_KEYS" :key="g" :value="g" :label="g" />
        </el-select>
      </template>
      <el-button size="small" type="primary" plain @click="onExportCSV">导出 CSV</el-button>
    </div>

    <el-table v-if="tab === 'detail'" :data="rows" height="416" size="small" border stripe>
      <el-table-column prop="code" label="编号" width="70" />
      <el-table-column prop="cabName" label="柜体" width="76" show-overflow-tooltip />
      <el-table-column prop="label" label="板件" width="84" />
      <el-table-column label="材质" width="72">
        <template #default="{ row }">{{ (MATERIALS[row.mat] || {}).name || row.mat }}</template>
      </el-table-column>
      <el-table-column prop="T" label="厚" width="44" align="right" />
      <el-table-column label="成品 长×宽" width="104" align="right">
        <template #default="{ row }">{{ row.L }} × {{ row.W }}</template>
      </el-table-column>
      <el-table-column label="净锯 长×宽" width="104" align="right">
        <template #default="{ row }"><b>{{ row.netL }} × {{ row.netW }}</b></template>
      </el-table-column>
      <el-table-column label="封边" width="64" align="center">
        <template #default="{ row }">
          <span :class="['band', { on: row.banded }]">{{ row.banded ? row.bandM + 'm' : '—' }}</span>
        </template>
      </el-table-column>
      <el-table-column prop="qty" label="数量" width="48" align="right" />
      <el-table-column label="面积㎡" width="68" align="right">
        <template #default="{ row }">{{ row.area.toFixed(3) }}</template>
      </el-table-column>
      <el-table-column label="金额" width="70" align="right">
        <template #default="{ row }">{{ money(rowCost(row)) }}</template>
      </el-table-column>
      <el-table-column prop="note" label="备注" min-width="120" show-overflow-tooltip />
    </el-table>

    <el-table v-else-if="tab === 'board'" :data="summary.groups" height="416" size="small" border stripe>
      <el-table-column label="计价类别" width="96">
        <template #default="{ row }">{{ COST_CAT_NAMES[row.cat] || '板材' }}</template>
      </el-table-column>
      <el-table-column label="材质" width="110">
        <template #default="{ row }">{{ (MATERIALS[row.mat] || {}).name || row.mat }}</template>
      </el-table-column>
      <el-table-column prop="T" label="板厚" width="70" align="right" />
      <el-table-column prop="rows" label="规格行数" width="90" align="right" />
      <el-table-column prop="pieces" label="块数" width="70" align="right" />
      <el-table-column label="净面积㎡" width="100" align="right">
        <template #default="{ row }">{{ row.area.toFixed(2) }}</template>
      </el-table-column>
      <el-table-column prop="sheets" label="板材张数" width="90" align="right" />
      <el-table-column prop="unit" label="单价" width="100" align="right">
        <template #default="{ row }">{{ fmtMoney(row.unit) }}</template>
      </el-table-column>
      <el-table-column label="金额" width="100" align="right">
        <template #default="{ row }">{{ money(row.cost) }}</template>
      </el-table-column>
      <el-table-column label="说明" min-width="180">
        <template #default="{ row }">按 1220×2440 标准板、利用率 82% 估算；张数已向上取整</template>
      </el-table-column>
    </el-table>

    <el-table v-else :data="hardwareRows" height="416" size="small" border stripe>
      <el-table-column prop="name" label="五金" width="140" />
      <el-table-column prop="qty" label="数量" width="100" align="right" />
      <el-table-column label="单价" width="100" align="right">
        <template #default="{ row }">{{ money(row.price) }}</template>
      </el-table-column>
      <el-table-column label="金额" width="120" align="right">
        <template #default="{ row }">{{ money(row.amount) }}</template>
      </el-table-column>
      <el-table-column label="计取规则" min-width="260">
        <template #default="{ row }">
          {{ row.key === 'hinge' ? '门板每扇 2 个，高 >1000 取 3 个，>1600 取 4 个'
            : row.key === 'pin' ? '每条横层板 4 个层板销'
              : row.key === 'slide' ? '每个抽屉一副滑轨'
                : '每个门扇 / 抽面一件（按面板把手设置）' }}
        </template>
      </el-table-column>
    </el-table>

    <div class="tip">
      计价板材：柜体 {{ summary.boardTypes.bodyName }} / 柜门 {{ summary.boardTypes.doorName }}（面板贴皮饰面不计价差；玻璃 / 镜面 / 金属按饰面单价）。
      <template v-if="isProjection">
        当前预估报价按投影面积计价（投影 {{ projQuote.area }} ㎡ × 综合单价 {{ money(projQuote.unit) }}/㎡）；下方板件明细与金额仍按板件净面积汇总，可在报价弹窗切换计价方式。
      </template>
      <template v-else>
        净锯尺寸 = 成品 − 两侧封边；报价 =（板材 + 封边 + 五金）× {{ summary.cost.factor }}。
      </template>
      <template v-if="summary.shelves && summary.shelves.total">
        活动层板 {{ summary.shelves.adjustable }}（32mm 排钻 · 销 4/层）· 固定 {{ summary.shelves.fixed }}<template v-if="summary.rails"> · 拉条 {{ summary.rails }}</template>。
      </template>
    </div>

    <template #footer>
      <el-button @click="store.bomVisible = false">关闭</el-button>
      <el-button type="primary" @click="onExportCSV">导出 CSV</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.sum { display: flex; gap: 10px; margin-bottom: 12px; flex-wrap: wrap; }
.card {
  flex: 1;
  min-width: 130px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius);
  padding: 9px 11px;
  background: var(--bg);
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.card .k { font-size: 11px; color: var(--text-3); }
.card .v { font-size: 20px; color: var(--text); font-weight: 700; line-height: 1.25; letter-spacing: -0.3px; }
.card .u { font-size: 10px; color: var(--text-3); }
.card.total { flex: 1.7; }
.card.total .v { color: var(--primary); }
.bar { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
.bar .sp { flex: 1; }
.band { color: var(--text-3); }
.band.on { color: #67c23a; }
.tip { font-size: 11px; color: var(--text-3); line-height: 1.65; margin-top: 10px; background: var(--surface-2); border: 1px solid var(--border); border-radius: 8px; padding: 9px 11px; }
</style>
