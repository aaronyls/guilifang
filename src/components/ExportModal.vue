<script setup>
import { ref, computed } from 'vue';
import { ElMessage } from 'element-plus';
import { useDesignStore } from '../store/design.js';
import { getThreeApi } from '../core/sceneBridge.js';
import { renderWallSVG } from '../core/render2d.js';
import {
  buildThreeViewSVG, buildProjectJSON, buildFloorplanExportSVG, buildCounterCutoutSVG, buildUtilityPointsSVG,
  svgToPngDataUrl, downloadDataUrl, downloadText, stamp,
} from '../core/exporters.js';
import { fixtureSchedule } from '../core/fixtures.js';
import { partsToCSV } from '../core/parts.js';
import { downloadDesignerPack } from '../core/designerPack.js';

const store = useDesignStore();
const checks = ref(['designPack', 'plan', 'cutout', 'utility', 'points', 'effect', 'views', 'project']);
const scale = ref(2);
const exporting = ref(false);

const visible = computed({
  get: () => store.exportVisible,
  set: (v) => { store.exportVisible = v; },
});

const OPTIONS = [
  { key: 'designPack', name: '设计师方案包', desc: '一个文件全打包：标注立面图 + 参数与分格明细 + 3D 效果图 + 粗估汇总，可打印或发设计师', tag: 'HTML', hot: true },
  { key: 'plan', name: '平面布置图', desc: '多墙体空间俯视图：墙段 / 柜体占位 / 旋转与圆弧半径标注，带外形总尺寸，可打印', tag: 'PNG' },
  { key: 'cutout', name: '台面开孔图', desc: '台面俯视图：自动孔 / 自留孔尺寸、圆角 R、距段左与左右余量，给设计师和台面厂核对', tag: 'PNG' },
  { key: 'utility', name: '水电点位图', desc: '墙面立面展开：插座 / 角阀 / 排水等点位符号、编号与离地高，附点位表，给水电工定位', tag: 'PNG' },
  { key: 'points', name: '功能位与水电点位表', desc: '编号 / 功能件 / 面板与机体尺寸 / 净空 / 开孔 / 水电点位高度与位置，交给水电工', tag: 'CSV' },
  { key: 'effect', name: '3D 渲染效果图', desc: '当前视角的立体效果，PNG 位图', tag: 'PNG' },
  { key: 'views', name: '施工三视图', desc: '含柜门 / 无柜门各一张（无门版暴露内部格局），每格中心标注净宽×高，带尺寸标尺，可打印深化', tag: 'PNG' },
  { key: 'elevation', name: '2D 立面图', desc: '当前墙面的立面排版图，无网格背景', tag: 'PNG' },
  { key: 'project', name: '工程文件', desc: '完整方案数据（墙体 / 柜体 / 分格 / 材质），可再次导入继续编辑', tag: 'JSON' },
  { key: 'bom', name: '开料单', desc: '逐块板件的成品 / 净锯尺寸、封边、数量与金额，工厂可直接用于开料与报价', tag: 'CSV' },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function doExport() {
  if (!checks.value.length) { ElMessage.warning('请至少选择一项导出内容'); return; }
  exporting.value = true;
  const base = `柜立方-${store.wall.name.replace(/[\\/:*?"<>|\s]/g, '')}-${stamp()}`;
  const has = (k) => checks.value.includes(k);
  let ok = 0;
  try {
    if (has('designPack')) {
      await downloadDesignerPack(store, { scale: scale.value });
      ok++; await sleep(260);
    }
    if (has('plan')) {
      /* M9/T4.2：多墙体之后，平面图是交付里交代空间关系的第一张图 */
      const svg = buildFloorplanExportSVG(store.room, { scale: 0.22 });
      const png = await svgToPngDataUrl(svg, scale.value);
      downloadDataUrl(png, `${base}-平面布置图.png`);
      ok++; await sleep(260);
    }
    if (has('cutout')) {
      /* M19：台面开孔图与方案包内嵌的是同一张（同源派生） */
      const svg = buildCounterCutoutSVG(store.room, { title: '台面开孔图' });
      const png = await svgToPngDataUrl(svg, scale.value);
      downloadDataUrl(png, `${base}-台面开孔图.png`);
      ok++; await sleep(260);
    }
    if (has('utility')) {
      /* P1：水电点位图（与方案包内嵌同源） */
      const hasPts = (store.room.walls || []).some((w) => (w.points || []).length > 0);
      if (!hasPts) {
        ElMessage.warning('当前空间没有水电点位，已跳过点位图');
      } else {
        const svg = buildUtilityPointsSVG(store.room, { title: store.room.name || store.wall.name });
        const png = await svgToPngDataUrl(svg, scale.value);
        downloadDataUrl(png, `${base}-水电点位图.png`);
        ok++; await sleep(260);
      }
    }
    if (has('points')) {
      const rows = (store.room.walls || []).flatMap((w) => fixtureSchedule(w, store.room.cabinets || []).rows);
      if (!rows.length) {
        ElMessage.warning('当前空间没有功能位，已跳过点位表');
      } else {
        const head = ['编号', '功能件', '所在墙', '距墙左mm', '下沿离地mm', '面板宽x高', '机体W×H×D',
          '台面开孔', '净空要求', '水电点位', '备注'];
        const q = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
        const lines = [head.map(q).join(',')];
        rows.forEach((f) => lines.push([
          f.no, f.name, f.wallName, f.x, f.bottom, f.panel, f.body, f.cut, f.niche,
          f.utilities.map((u) => `${u.no} ${u.name} 离地${u.h} ${u.where}`).join('；'), f.note,
        ].map(q).join(',')));
        downloadText('\uFEFF' + lines.join('\r\n'), `${base}-功能位与水电点位表.csv`, 'text/csv;charset=utf-8');
        ok++; await sleep(260);
      }
    }
    if (has('effect')) {
      const api = getThreeApi();
      if (!api || !api.isReady()) {
        ElMessage.warning('3D 引擎尚未就绪，已跳过效果图');
      } else {
        const url = api.capture(scale.value);
        if (url) { downloadDataUrl(url, `${base}-效果图.png`); ok++; await sleep(260); }
      }
    }
    if (has('views')) {
      /* R2：含柜门 / 无柜门两个版本 —— 含门版看门板排布，无门版核对内部格局 */
      const variants = [
        ['含柜门', buildThreeViewSVG(store.wall, store.styleIdx, { showDoors: true })],
        ['无柜门', buildThreeViewSVG(store.wall, store.styleIdx, { showDoors: false })],
      ];
      for (const [tag, svg] of variants) {
        const png = await svgToPngDataUrl(svg, scale.value);
        downloadDataUrl(png, `${base}-三视图-${tag}.png`);
        ok++; await sleep(260);
      }
    }
    if (has('elevation')) {
      const svg = renderWallSVG(store.wall, 'light', null, store.styleIdx, { grid: false, background: '#ffffff' });
      const png = await svgToPngDataUrl(svg, scale.value);
      downloadDataUrl(png, `${base}-立面图.png`);
      ok++; await sleep(260);
    }
    if (has('project')) {
      downloadText(buildProjectJSON(store), `${base}.json`);
      ok++;
    }
    if (has('bom')) {
      const bom = store.bom;
      if (!bom.parts.length) {
        ElMessage.warning('画布没有柜体，已跳过开料单');
      } else {
        const csv = partsToCSV(bom.parts, { wallName: (store.room && store.room.name) || store.wall.name, summary: bom.summary });
        downloadText('\uFEFF' + csv, `${base}-开料单.csv`, 'text/csv;charset=utf-8');
        ok++; await sleep(260);
      }
    }
    if (ok) {
      ElMessage.success(`已导出 ${ok} 个文件`);
      store.exportVisible = false;
    }
  } catch (e) {
    ElMessage.error('导出失败：' + (e && e.message ? e.message : e));
  } finally {
    exporting.value = false;
  }
}
</script>

<template>
  <el-dialog v-model="visible" title="导出" width="860px" top="3vh" :close-on-click-modal="false" append-to-body class="export-dlg">
    <div class="sub">勾选需要导出的内容，可多选，将分别下载到浏览器默认目录。</div>

    <div class="options">
      <label v-for="o in OPTIONS" :key="o.key" class="opt" :class="{ on: checks.includes(o.key) }" :title="o.desc">
        <el-checkbox v-model="checks" :value="o.key" />
        <div class="txt">
          <div class="nm">{{ o.name }}<span class="tag">{{ o.tag }}</span><span v-if="o.hot" class="hot">推荐</span></div>
          <div class="ds">{{ o.desc }}</div>
        </div>
      </label>
    </div>

    <div class="row">
      <label class="lbl">图片精度</label>
      <el-radio-group v-model="scale" size="small">
        <el-radio-button :value="1">标准 1x</el-radio-button>
        <el-radio-button :value="2">高清 2x</el-radio-button>
        <el-radio-button :value="3">超清 3x</el-radio-button>
      </el-radio-group>
    </div>

    <template #footer>
      <el-button @click="store.exportVisible = false">取消</el-button>
      <el-button type="primary" :loading="exporting" @click="doExport">开始导出</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.sub { font-size: 12px; color: var(--text-2); margin-bottom: 8px; line-height: 1.5; }
.options { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; }
.opt {
  display: flex;
  align-items: center;
  gap: 10px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius);
  padding: 6px 12px;
  cursor: pointer;
  transition: 0.15s;
}
.opt :deep(.el-checkbox) { height: 20px; }
.opt:hover { border-color: var(--primary-light); }
.opt.on { border-color: var(--primary); background: var(--card-active-bg); }
.opt .txt { flex: 1; min-width: 0; display: flex; align-items: center; gap: 12px; }
.opt .nm { font-size: 13px; color: var(--text); font-weight: 600; display: flex; align-items: center; gap: 6px; flex: 0 0 196px; white-space: nowrap; }
.opt .tag {
  font-size: 10px;
  color: var(--text-3);
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  padding: 0 4px;
  line-height: 15px;
}
.opt .ds { flex: 1; min-width: 0; font-size: 11px; color: var(--text-3); margin-top: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.5; }
.opt .hot {
  font-size: 10px;
  color: #fff;
  background: var(--primary, #2563eb);
  border-radius: 4px;
  padding: 0 6px;
  line-height: 15px;
}
.row { display: flex; align-items: center; gap: 12px; margin-bottom: 4px; }
.row .lbl { font-size: 12px; color: var(--text-2); }
.tip {
  font-size: 11px;
  color: var(--text-3);
  line-height: 1.65;
  background: var(--bg);
  border-radius: var(--radius-sm);
  padding: 8px 10px;
}
</style>
