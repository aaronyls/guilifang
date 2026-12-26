/* =============================================================
 * M15 单测：门板造型库（数据口径 + 2D 渲染叠加层）
 *   node qa/unit-doorstyle.mjs
 *
 * 锁：
 *   - DOOR_STYLES 6 种造型、id 唯一、缺省/未知值回落 flat
 *   - 每种造型在 2D 渲染里都有对应叠层（按扇绘制：双开门两扇各一套）
 *   - 未知造型 id 不会让渲染报错（按平板处理）
 * ============================================================= */
import {
  DOOR_STYLES, DOOR_STYLE_IDS, DOOR_STYLE_DEFAULT, doorStyleOf, doorStyleId,
} from '../src/data/doorStyles.js';
import { renderCabinetSVG } from '../src/core/render2d.js';

const log = [];
const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);
const count = (s, re) => (s.match(re) || []).length;

/* ============ 1. 数据口径 ============ */
ok('6 种门板造型', DOOR_STYLES.length === 6 && DOOR_STYLE_IDS.length === 6, DOOR_STYLE_IDS.join(','));
ok('造型 id 唯一', new Set(DOOR_STYLE_IDS).size === DOOR_STYLE_IDS.length);
ok('必备造型齐全（平板/回字框/玻璃框/长虹/百叶/格栅）',
  ['flat', 'frame', 'glass', 'flute', 'louver', 'grille'].every((id) => DOOR_STYLE_IDS.includes(id)));
ok('缺省 = flat', DOOR_STYLE_DEFAULT === 'flat' && doorStyleOf(undefined).id === 'flat' && doorStyleOf(null).id === 'flat');
ok('未知 id 回落 flat', doorStyleOf('nope').id === 'flat' && doorStyleId('nope') === 'flat');
ok('合法 id 原样返回', doorStyleId('frame') === 'frame' && doorStyleOf({ doorStyle: 'flute' }).id === 'flute');

/* ============ 2. 2D 渲染：每种造型都有叠层 ============ */
const mk = (cells, panels = null) => ({
  id: 'cb1', name: '测试柜', x: 0, y: 0, w: 1200, h: 2400, d: 600,
  specs: { thick: 18, bottom: 100, top: 0, bodyMat: 'cream', shelfType: 'adjustable', shelfTypes: {}, rails: [], labels: {}, hideParts: {}, hideDividers: [] },
  cells,
  panels: panels || [],
  decos: [],
});
const single = (style) => mk([{ x: 0, y: 0, w: 1200, h: 2300, type: 'door', leaves: 1, hinge: 'left', handle: 'bar', mat: 'cream', doorStyle: style }]);
const dbl = (style) => mk([{ x: 0, y: 0, w: 1200, h: 2300, type: 'door', leaves: 2, hinge: 'left', handle: 'none', mat: 'cream', doorStyle: style }]);

const flatS = renderCabinetSVG(single('flat'), 0);
const flatD = renderCabinetSVG(dbl('flat'), 0);
ok('平板门不画造型叠层（与缺省输出一致）',
  !flatD.includes('opacity="0.92"') && !flatD.includes('rgba(190,214,232,0.42)') && !flatS.includes('opacity="0.92"'));

const frameD = renderCabinetSVG(dbl('frame'), 0);
ok('回字框：双开门两扇各画一套内框（外框线 2 条 + 内线 2 条）',
  count(frameD, /opacity="0\.92"/g) === 2 && count(frameD, /opacity="0\.55"/g) >= 2,
  `outer=${count(frameD, /opacity="0\.92"/g)} inner=${count(frameD, /opacity="0\.55"/g)}`);
ok('回字框相对平板确实多出内容', frameD.length > flatD.length + 200, `${flatD.length} → ${frameD.length}`);

const glassD = renderCabinetSVG(dbl('glass'), 0);
ok('玻璃框：两扇各一块玻璃芯 + 高光斜线',
  count(glassD, /rgba\(190,214,232,0\.42\)/g) === 2 && count(glassD, /rgba\(255,255,255,0\.82\)/g) === 2,
  `glass=${count(glassD, /rgba\(190,214,232,0\.42\)/g)}`);

const fluteS = renderCabinetSVG(single('flute'), 0);
const fluteLines = count(fluteS, /stroke-width="1" opacity="0\.5"/g);
ok('长虹：竖向细条纹 ≥ 10 条', fluteLines >= 10, `lines=${fluteLines}`);

const louverS = renderCabinetSVG(single('louver'), 0);
const louverLines = count(louverS, /stroke-width="1\.2" opacity="0\.58"/g);
ok('百叶：横向条纹 ≥ 4 条', louverLines >= 4, `lines=${louverLines}`);

const grilleS = renderCabinetSVG(single('grille'), 0);
const grilleLines = count(grilleS, /stroke-width="2\.2" opacity="0\.66"/g);
ok('格栅：竖向粗条 ≥ 2 条', grilleLines >= 2, `lines=${grilleLines}`);

ok('未知造型 id 按平板渲染（不报错、无叠层）', renderCabinetSVG(single('bogus'), 0).length === flatS.length);

/* ============ 3. 跨格门板同样支持造型 ============ */
const panelCab = (style) => mk(
  [{ x: 0, y: 0, w: 1200, h: 2300, type: 'open', handle: 'none', mat: 'cream' }],
  [{ pid: 'pn1', x: 0, y: 0, w: 1200, h: 2300, leaves: 2, hinge: 'left', handle: 'none', mat: 'cream', doorStyle: style }],
);
const pFlat = renderCabinetSVG(panelCab('flat'), 0);
const pFrame = renderCabinetSVG(panelCab('frame'), 0);
ok('跨格门板：doorStyle=frame 也画造型叠层（两扇）',
  count(pFrame, /opacity="0\.92"/g) === 2 && pFrame.length > pFlat.length + 150,
  `flat=${pFlat.length} frame=${pFrame.length}`);

/* ============ 4. 其它面板类型不受造型影响 ============ */
const drawerS = renderCabinetSVG(mk([
  { x: 0, y: 0, w: 1200, h: 2300, type: 'drawer', handle: 'bar', mat: 'cream', doorStyle: 'frame' },
]), 0);
ok('抽屉面不画门板造型（造型只作用于门扇）', !drawerS.includes('opacity="0.92"'));

const fails = log.filter((l) => l.startsWith('FAIL'));
log.forEach((l) => console.log(l));
console.log(`### ${fails.length ? 'FAIL' : 'OK'} total=${log.length} fail=${fails.length}`);
process.exit(fails.length ? 1 : 0);
