/* =============================================================
 * 把手几何单测（纯 node，不需要浏览器）：node qa/unit-handle.mjs
 *
 * 覆盖 v1.8 修掉的两个越界 Bug：
 *   1) 双开门右扇：x 曾用绝对坐标又叠加 leafX，把手飘到柜子外面
 *   2) 单开门条形把手：端点距边 55mm 但杆长可到 256mm，末端伸出板边
 * 判定口径：把手（含杆径/杆长）必须完整落在「本扇门板」矩形内。
 * ============================================================= */
import { handleList, doorLeaves, HANDLE_SPEC } from 'file:///D:/ProgramData/WorkBuddy/2026-11-05-18-07-16/guilifang/src/core/handles.js';

const log = [];
const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);

let checked = 0;
const bad = [];

const WIDTHS = [180, 220, 260, 320, 400, 480, 520, 600, 700, 900, 1200, 1500];
const HEIGHTS = [120, 180, 240, 380, 700, 1200, 1900, 2400];

for (const type of ['door', 'drawer', 'flapUp', 'flapDown']) {
  for (const leaves of [1, 2]) {
    for (const hinge of ['left', 'right']) {
      for (const handle of ['bar', 'dot']) {
        for (const w of WIDTHS) {
          for (const h of HEIGHTS) {
            const cell = { type, x: 0, y: 0, w, h, leaves, hinge, handle };
            const lv = doorLeaves(cell);
            const list = handleList(cell);
            if (!list.length) continue;
            if (list.length !== lv.length) bad.push(['扇数不符', JSON.stringify({ type, leaves, w, h })]);
            list.forEach((g) => {
              checked++;
              const leaf = lv[g.leaf];
              const halfX = g.vertical ? g.dia / 2 : (g.kind === 'dot' ? g.dia / 2 : g.len / 2);
              const halfY = g.vertical ? g.len / 2 : g.dia / 2;
              const l = leaf.x, r = leaf.x + leaf.w;
              if (g.x - halfX < l - 0.01 || g.x + halfX > r + 0.01) {
                bad.push(['横向越界', JSON.stringify({ type, leaves, hinge, handle, w, h, x: +g.x.toFixed(1), halfX })]);
              }
              if (g.y - halfY < -0.01 || g.y + halfY > h + 0.01) {
                bad.push(['竖向越界', JSON.stringify({ type, leaves, hinge, handle, w, h, y: +g.y.toFixed(1), halfY })]);
              }
            });
          }
        }
      }
    }
  }
}
ok('全部把手完整落在本扇门板内', bad.length === 0, `${checked} 个把手，${bad.length} 处越界`);
if (bad.length) bad.slice(0, 5).forEach((b) => log.push(`      └ ${b[0]} ${b[1]}`));

/* 双开门：两扇把手都贴中缝、左右对称（不再飘到柜外） */
{
  const cell = { type: 'door', x: 0, y: 0, w: 1000, h: 2000, leaves: 2, hinge: 'left', handle: 'bar' };
  const [h0, h1] = handleList(cell);
  const seam = 500;
  ok('双开门左扇把手贴中缝', Math.abs(h0.x - seam) <= 40, `x=${h0.x.toFixed(1)}`);
  ok('双开门右扇把手贴中缝', Math.abs(h1.x - seam) <= 40, `x=${h1.x.toFixed(1)}`);
  ok('双开门把手左右对称', Math.abs((seam - h0.x) - (h1.x - seam)) < 1.2, `${h0.x.toFixed(1)} / ${h1.x.toFixed(1)}`);
}

/* 单开门：左开时把手在右（自由边），右开时在左 */
{
  const L = handleList({ type: 'door', x: 0, y: 0, w: 600, h: 2000, leaves: 1, hinge: 'left', handle: 'bar' })[0];
  const R = handleList({ type: 'door', x: 0, y: 0, w: 600, h: 2000, leaves: 1, hinge: 'right', handle: 'bar' })[0];
  ok('左开门把手在自由边（右侧）', L.x > 300, `x=${L.x.toFixed(1)}`);
  ok('右开门把手在自由边（左侧）', R.x < 300, `x=${R.x.toFixed(1)}`);
  ok('单开/双开的把手长度一致（同一档）', L.len === handleList({ type: 'door', x: 0, y: 0, w: 600, h: 2000, leaves: 2, hinge: 'left', handle: 'bar' })[0].len);
}

/* 小门板：杆长必须缩到「板宽 − 两侧余量」以内，不能硬塞 */
{
  const small = handleList({ type: 'door', x: 0, y: 0, w: 300, h: 300, leaves: 1, hinge: 'left', handle: 'bar' })[0];
  ok('300mm 小门板杆长不越界', small.len + 2 * 26 <= 300, `len=${small.len}`);
  const tiny = handleList({ type: 'door', x: 0, y: 0, w: 180, h: 180, leaves: 2, hinge: 'left', handle: 'bar' })[0];
  ok('90mm 单扇也能放下杆（自动缩到极限）', tiny.len + 2 * 26 <= 90, `len=${tiny.len}`);
  const dot = handleList({ type: 'door', x: 0, y: 0, w: 200, h: 700, leaves: 1, hinge: 'left', handle: 'dot' })[0];
  ok('圆点把手用标准直径', dot.dia === HANDLE_SPEC.dot.dia && dot.kind === 'dot');
}

/* 竖拉手：长度不超门高，且竖向居中 */
{
  const H = 2400, W = 400;
  const g = handleList({ type: 'door', x: 0, y: 0, w: W, h: H, leaves: 1, hinge: 'left', handle: 'bar' })[0];
  ok('高门自动用竖拉手', g.vertical === true);
  ok('竖拉手长度不超门高', g.len <= H - 2 * 26, `len=${g.len}`);
  ok('竖拉手竖向居中', Math.abs(g.y - H / 2) < 0.01);
}

console.log(log.join('\n'));
const pass = log.filter((x) => x.startsWith('PASS')).length;
const fail = log.filter((x) => x.startsWith('FAIL')).length;
console.log(`\nhandle => ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
