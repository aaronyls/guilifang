/* =============================================================
 * 柜体平面摆放单测（node qa/unit-cabrot.mjs）
 *
 * v3.6 让柜体支持旋转（朝向）。所有换算收敛到 cabinet.js 的 cabinetPlanFrame：
 *   本地 (u=沿墙 0..w, v=深度 0..d) → 摆放后（仍在墙局部平面坐标里）
 *     = 绕轮廓中心旋转 rot + 平移，使「沿墙最小 = 0、深度最小 = 0」
 * 于是：
 *   · cb.x 永远是 footprint 的沿墙左边缘（平面图拖拽 / 夹取口径不随角度漂移）
 *   · 柜体永远在墙内侧，不会转进墙里
 *   · 0° 时恒等（与旧行为逐像素一致）
 * ============================================================= */
import { cabinetPlanFrame } from '../src/core/cabinet.js';

const log = [];
const ok = (name, cond, extra = '') => log.push(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);
const near = (a, b, eps = 0.5) => Math.abs(a - b) <= eps;

const cb = (w, d, rotation) => ({ w, d, rotation });

/* ---- 1. 0°：恒等变换 ---- */
{
  const fr = cabinetPlanFrame(cb(1800, 600, 0));
  const a = fr.place(0, 0);
  const b = fr.place(1800, 600);
  const c = fr.place(900, 300);
  ok('0° 左下角原位', near(a.u, 0) && near(a.v, 0), `${a.u},${a.v}`);
  ok('0° 右上角原位', near(b.u, 1800) && near(b.v, 600), `${b.u},${b.v}`);
  ok('0° 中心原位', near(c.u, 900) && near(c.v, 300), `${c.u},${c.v}`);
  const e = fr.extent;
  ok('0° footprint = 宽 × 深', near(e.u0, 0) && near(e.u1, 1800) && near(e.v0, 0) && near(e.v1, 600),
    JSON.stringify(e));
  ok('0° rotated = false', fr.rotated === false);
}

/* ---- 2. 90°：一侧贴墙、向房间伸出 ---- */
{
  const fr = cabinetPlanFrame(cb(1800, 600, 90));
  const e = fr.extent;
  ok('90° 沿墙占深（600）', near(e.u0, 0) && near(e.u1, 600), `${e.u0}..${e.u1}`);
  ok('90° 进深占柜宽（1800）', near(e.v0, 0) && near(e.v1, 1800), `${e.v0}..${e.v1}`);
  /* 左侧板（u=0 那条边）应贴在墙面上（v=0） */
  const l0 = fr.place(0, 0);
  const l1 = fr.place(0, 600);
  ok('90° 左侧板贴墙（两端 v=0）', near(l0.v, 0) && near(l1.v, 0), `${l0.v},${l1.v}`);
  ok('90° 左侧板沿墙横跨 0..600', near(Math.min(l0.u, l1.u), 0) && near(Math.max(l0.u, l1.u), 600),
    `${l0.u},${l1.u}`);
  /* 背板（v=0 那条边）变成垂直于墙的直线 */
  const b0 = fr.place(0, 0);
  const b1 = fr.place(1800, 0);
  ok('90° 背板垂直于墙（u 恒定）', near(b0.u, b1.u, 1), `${b0.u},${b1.u}`);
}

/* ---- 3. 180° / 270° 的不变量 ---- */
[0, 90, 180, 270, 45, 137].forEach((deg) => {
  const fr = cabinetPlanFrame(cb(1800, 600, deg));
  const e = fr.extent;
  ok(`${deg}° 沿墙最小 = 0`, near(e.u0, 0), String(e.u0));
  ok(`${deg}° 深度最小 = 0（不钻墙）`, near(e.v0, 0), String(e.v0));
});

/* ---- 4. 面积守恒 + 逆变换往返 ---- */
[0, 90, 180, 270, 30].forEach((deg) => {
  const fr = cabinetPlanFrame(cb(1800, 600, deg));
  const p = fr.place(0, 0);
  const q = fr.place(1800, 0);
  const r = fr.place(1800, 600);
  const s = fr.place(0, 600);
  const area = Math.abs((q.u - p.u) * (r.v - p.v) - (r.u - p.u) * (q.v - p.v));
  ok(`${deg}° 旋转后面积不变（1800×600）`, near(area, 1800 * 600, 1), String(Math.round(area)));
  const fw = fr.place(1234, 432);
  const back = fr.unplace(fw.u, fw.v);
  ok(`${deg}° place/unplace 往返一致`, near(back.u, 1234, 0.01) && near(back.v, 432, 0.01),
    `${back.u.toFixed(2)},${back.v.toFixed(2)}`);
});

/* ---- 5. 旋转后包围盒 ---- */
{
  const e0 = cabinetPlanFrame(cb(1800, 600, 0)).extent;
  const e90 = cabinetPlanFrame(cb(1800, 600, 90)).extent;
  ok('0° → 90° 包围盒宽深互换', near(e0.u1, 1800) && near(e0.v1, 600)
    && near(e90.u1, 600) && near(e90.v1, 1800), `${e90.u1}×${e90.v1}`);
  const e45 = cabinetPlanFrame(cb(1000, 1000, 45)).extent;
  ok('45° 正方形包围盒放大 √2 倍', near(e45.u1, Math.SQRT2 * 1000, 1), String(Math.round(e45.u1)));
}

/* ---- 6. 脏数据兜底 ---- */
{
  const a = cabinetPlanFrame({ w: 0, d: 0, rotation: 0 });
  ok('宽深为 0 时不产生 NaN', Number.isFinite(a.extent.u1) && Number.isFinite(a.extent.v1),
    JSON.stringify(a.extent));
  const b = cabinetPlanFrame({ w: 800, d: 400, rotation: 360 });
  ok('360° 等价 0°', b.deg === 0 && near(b.place(0, 0).u, 0), String(b.deg));
  const c = cabinetPlanFrame({ w: 800, d: 400, rotation: -90 });
  ok('-90° 归一成 270°', c.deg === 270, String(c.deg));
  const d = cabinetPlanFrame({ w: 800, d: 400, rotation: 'abc' });
  ok('非法角度按 0 处理', d.deg === 0, String(d.deg));
  ok('缺省 rotation（undefined）按 0 处理', cabinetPlanFrame({ w: 800, d: 400 }).deg === 0);
}

const fails = log.filter((l) => l.startsWith('FAIL'));
log.forEach((l) => console.log(l));
console.log(`### TALLY PASS=${log.length - fails.length} FAIL=${fails.length}`);
if (fails.length) process.exit(1);
