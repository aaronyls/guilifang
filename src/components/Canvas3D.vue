<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
import { useDesignStore, mountOf } from '../store/design.js';
import { STYLES, DOOR_STYLE_IDS } from '../data/index.js';
import { DECOR_BY_ID, DECOR_ITEMS } from '../data/decor.js';
import { cabinetDividerSegments, bodyOf, plinthOf, railsOf, panelAsCell, spanInset, cabinetPlanOutline, makePlanOutline, cabinetPlanFrame } from '../core/cabinet.js';
import { outlinePoints, wallJoinSolids } from '../core/geometry.js';
import { openingPieces, clampOpening } from '../core/openings.js';
import { handleList } from '../core/handles.js';
import { getMat, getMatSized, getInteriorMat, getDecorTexture } from '../core/textures3d.js';
import { registerThree, setThreeAnchor, getThreeAnchor } from '../core/sceneBridge.js';
import { getDecorModelSync, requestDecorModel, hasDecorModel, prefetchDecorModels, progressState, onProgress } from '../core/assets3d.js';
import { decorZOf, zFrameOf, dzOf, cabinetInnerZ } from '../core/decorPlace.js';
import { SCALE, roomAnchor, wallFrame, localToWorld, worldToLocal, spaceBounds, inwardNormal } from '../core/frame3d.js';
/* M19：台面派生 / 开孔 / 功能件目录 */
import { counterRuns, fixtureCutouts, normalizeCounter, fixtureRect, fixtureDrops } from '../core/fixtures.js';
import { fixtureSpec, fixtureName, COUNTER_MATS } from '../data/fixtures.js';
import { snapOpeningX, snapOpeningSill, snapFixtureX, snapFixtureY } from '../core/snapAlign.js';

const store = useDesignStore();


const container = ref(null);
const errorMsg = ref('');
/* 3D 引擎加载中（切到 3D 后才发生） */
const loadingEngine = ref(false);
/* 模型加载进度：{ loading, ready, failed, total, queued } */
const modelProgress = ref({ loading: 0, ready: 0, failed: 0, total: 0, queued: 0 });

let THREE = null;
let renderer = null;
let scene = null;
let camera = null;
let group = null;
let rafId = 0;
let disposed = false;
let rebuildQueued = false;
let ro = null;
let unsubProgress = null;

const WALL_T = 1.5;     // 实体墙厚度 = 150mm
const SCALE_TARGET = { x: 0, y: 0, z: 0 };
const MAT = {};         // 复用材质（墙/地/块/线框），避免重建时泄漏显存

/* ---------------- M3：多墙段 3D ----------------
 * 每面墙一个 THREE.Group（绕 Y 旋转 -angle + 平移到墙段中心），
 * 墙 / 柜体 / 预留块 / 陈设全部挂在**自己那面墙**的 group 下，
 * 内部几何仍用「墙段局部坐标」计算（= M2 的单墙公式），因此单墙空间零变化。
 * wallFrames: wallId → { frame, seg, ww, wh, group }（重建时刷新） */
const wallFrames = new Map();
const wallSolidMap = new Map(); // M12：每面墙的墙身平面四边形（斜接切割），debug 用
const wallBounds = new Map();   // M26：每面墙实体的世界包围盒（选中轮廓 / 快捷条锚点）
/* 正在构建的墙段：buildCabinet 里的包围盒登记靠它判断「在哪面墙上」 */
let buildSeg = null;
/* 空间内最大墙厚（世界单位）：墙面用各自的 thickness，取景/地面用最大值 */
function maxWallTW() {
  const list = roomWalls();
  let t = 0;
  list.forEach((w) => { t = Math.max(t, Number(w.thickness) || 120); });
  return Math.max(0.2, (t || 120) * SCALE);
}

/* 门板开合：门扇以合页为轴的 pivot，重建时清空、由 animate() 平滑驱动 */
const doorPivots = [];
/* M14：抽屉滑出组（抽面 + 抽屉盒 + 把手挂进同一个 group；开门时沿 +Z 滑出 travel） */
const drawerSlides = [];
/* M26：上翻门 / 下翻门枢轴（绕水平合页轴 rotation.x 开合；与平开门分开统计，避免旧口径被带偏） */
const flapPivots = [];
/* 最大开启角：以原 1.75rad（≈100°）的 85% 作为滑杆 100% —— 再大相邻门扇会互相穿模。
 * 抽屉行程不折算，100% 仍按 travel 全行程抽出。 */
const DOOR_ANGLE_FULL = 1.75;
const DOOR_MAX = DOOR_ANGLE_FULL * 0.85;   // ≈ 1.4875rad（≈85.2°）
let doorCur = 0;        // 当前开合进度 0..1

const view = { theta: 0.62, phi: 0.32, dist: 62 };
/* M15 / R3：3D 视角预设 —— 只改角度（保持当前伸缩距离），对准内容后适合截图 / 检查立面 */
const VIEW_PRESETS = [
  { id: 'front', name: '正面', theta: 0.02, phi: 0.05 },
  { id: 'left',  name: '左前', theta: -0.72, phi: 0.24 },
  { id: 'right', name: '右前', theta: 0.72, phi: 0.24 },
  { id: 'top',   name: '俯视', theta: 0.02, phi: 1.25 },
];
const viewPreset = ref('');
let orbit = null;       // { x, y }
let objDrag = null;     // { kind, id, start, orig, armed, px, py }
let pointer = { x: 0, y: 0 };
let _rc = null;
const raycaster = () => {
  if (!THREE) return null;
  if (!_rc) _rc = new THREE.Raycaster();
  return _rc;
};

/* ---------------- Three 加载 ---------------- */
function loadThree() {
  return new Promise((resolve) => {
    if (window.THREE) { THREE = window.THREE; resolve(); return; }
    /* 离线单文件版：three.js 以「惰性 JSON 文本」存在 HTML 里，
       首屏不编译它；第一次切到 3D 时才取出执行（file:// 下同样可用）。 */
    const boot = window.__GLF_BOOT;
    if (boot && boot.hasVendor('three') && boot.runVendor('three') && window.THREE) {
      THREE = window.THREE;
      resolve();
      return;
    }
    /* 开发 / 公网部署：从 public/vendors 动态加载 */
    const url = import.meta.env.BASE_URL + 'vendors/three/three.min.js';
    const script = document.createElement('script');
    script.src = url;
    script.onload = () => { THREE = window.THREE; resolve(); };
    script.onerror = () => {
      errorMsg.value = 'Three.js 本地库加载失败，请确认 public/vendors/three/three.min.js 存在（运行 npm install 后会自动复制）';
      resolve();
    };
    document.head.appendChild(script);
  });
}

/* ---------------- 几何辅助 ---------------- */
function addBox(parent, w, h, d, cx, cy, cz, material, userData) {
  const geo = new THREE.BoxGeometry(Math.max(0.001, w), Math.max(0.001, h), Math.max(0.001, d));
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(cx, cy, cz);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  if (userData) mesh.userData = userData;
  parent.add(mesh);
  return mesh;
}

/* M12：墙身实体 —— 平面四边形（可斜接）沿 Y 挤出。
 * quad 是局部坐标 [s, d]（s 沿墙、相对墙中心；d 进深 0..t），走 ExtrudeGeometry
 * 是为了让斜墙的端面能沿宿主外表面斜切：方头端面在斜角下必然一边漏缝、一边凸出。 */
function addWallPrism(parent, quad, thick, wh, material, userData, y0 = 0) {
  const shape = new THREE.Shape(quad.map(([ss, dd]) => new THREE.Vector2(ss * SCALE, dd * SCALE)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: wh, bevelEnabled: false, steps: 1 });
  /* Extrude 沿 +Z 出来 → 绕 X 转 -90° 立起来：(x,y,z) → (x, z, -y) */
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, material);
  /* M18：洞口分块时底标高不同（窗台高 / 门楣），整墙时 y0 = 0 零变化 */
  mesh.position.y = y0;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  if (userData) mesh.userData = userData;
  parent.add(mesh);
  return mesh;
}

/* M18：门窗套 —— 门洞 = 左/右/上三边框；窗洞 = 四边框 + 中梃（宽窗）+ 半透明玻璃。
 * 坐标全是墙段局部系（x 沿墙居中、y 自地面向上、z ∈ [−t, 0] 墙身厚度内）。 */
function addOpeningTrim(wg, seg, op, wallTW) {
  const L = Math.max(0, Number(seg.length) || 0);
  const x0 = (op.x - L / 2) * SCALE;
  const x1 = (op.x + op.w - L / 2) * SCALE;
  const y0 = op.sill * SCALE;
  const y1 = (op.sill + op.h) * SCALE;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const wW = Math.max(0.05, x1 - x0);
  const hH = Math.max(0.05, y1 - y0);
  const fw = Math.min(0.42, wW * 0.22, hH * 0.22);   // 框料宽 ≈42mm
  const depth = wallTW + 0.16;                         // 两侧各出 8mm 门窗套
  const zC = -wallTW / 2;
  const base = { kind: 'openingFrame', wallId: seg.id, openingId: op.id, openingKind: op.kind };
  addBox(wg, fw, hH, depth, x0 + fw / 2, cy, zC, MAT.openFrame, base);
  addBox(wg, fw, hH, depth, x1 - fw / 2, cy, zC, MAT.openFrame, base);
  addBox(wg, Math.max(0.05, wW - 2 * fw), fw, depth, cx, y1 - fw / 2, zC, MAT.openFrame, base);
  if (op.kind === 'window') {
    addBox(wg, Math.max(0.05, wW - 2 * fw), fw, depth, cx, y0 + fw / 2, zC, MAT.openFrame, base);
    if (wW >= 12) addBox(wg, fw * 0.7, Math.max(0.05, hH - 2 * fw), depth * 0.75, cx, cy, zC, MAT.openFrame, base);
    const gw = Math.max(0.05, wW - 2 * fw);
    const gh = Math.max(0.05, hH - 2 * fw);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(gw, gh), MAT.windowGlass);
    glass.position.set(cx, cy, zC);
    glass.castShadow = false;
    glass.receiveShadow = false;
    glass.userData = { kind: 'openingGlass', wallId: seg.id, openingId: op.id, openingKind: op.kind };
    wg.add(glass);
  }
  /* 不可见拾取面（整洞大小，略贴墙前表面）：让门洞中心也能点选/拖动 */
  const pick = new THREE.Mesh(new THREE.PlaneGeometry(wW, hH), MAT.openingHit);
  pick.position.set(cx, cy, 0.02);
  pick.castShadow = false;
  pick.receiveShadow = false;
  pick.userData = { kind: 'openingHit', wallId: seg.id, openingId: op.id, openingKind: op.kind };
  wg.add(pick);

  /* 选中轮廓 / 快捷条锚点用的世界包围盒 */
  const wp = toWorld(seg.id, cx, cy, 0);
  openingBounds.set(`${seg.id}:${op.id}`, {
    cx: wp.x, cy: wp.y, cz: wp.z,
    w: Math.max(0.05, wW), h: Math.max(0.05, hH), d: Math.max(0.1, wallTW),
    rot: rotOf(seg.id),
  });
}

function addCyl(parent, radius, height, material, userData) {
  const geo = new THREE.CylinderGeometry(radius, radius, Math.max(0.001, height), 20);
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  if (userData) mesh.userData = userData;
  parent.add(mesh);
  return mesh;
}

/* ---------------- 异形（平面圆角）柜体：挤出壳体 ---------------- */
/* 平面轮廓（x=沿墙、y=深度，0=贴墙，单位 mm）→ 3D 挤出用的 2D 路径。
 * 返回 null = 轮廓不是标准四边形（带圆角）→ 调用方回退到原矩形 box 路径。
 *   outerLoop：外轮廓整圈点列（顶 / 底板薄片用）
 *   band     ：左 + 后 + 右 三面围合带点列（前脸敞开，避免和门板 / 层板打架）
 * 三面带在 y = D − t 处截断：等价于「环形截面去掉前脸那一道假前板」。
 * 内轮廓 = 外轮廓向内缩一个板厚（圆角半径同步减 t），再平移到 (t, t)。
 */
function planExtrudeLoops(outline, W, D, t) {
  if (!Array.isArray(outline) || outline.length !== 4) return null;
  const rad = outline.map((p) => (p && Number(p.r) > 0 ? Number(p.r) : 0));
  const cutY = D - t;
  if (!(cutY > 0) || !(W > 2 * t) || !(D > 2 * t)) return null;
  const outerPts = outlinePoints(outline, 24);
  if (!outerPts || outerPts.length < 4) return null;
  const n = outerPts.length;
  const cross = (side) => {
    for (let i = 0; i < n; i++) {
      const a = outerPts[i];
      const b = outerPts[(i + 1) % n];
      if ((a.y <= cutY) === (b.y <= cutY)) continue;
      const k = (cutY - a.y) / (b.y - a.y);
      const x = a.x + (b.x - a.x) * k;
      if (side === 'L' ? x <= W / 2 : x > W / 2) return { i, x };
    }
    return null;
  };
  const cutL = cross('L');
  const cutR = cross('R');
  if (!cutL || !cutR) return null;
  const outer = [{ x: cutL.x, y: cutY }];
  for (let k = 1; k <= n + 1; k++) {
    const idx = (cutL.i + k) % n;
    outer.push({ x: outerPts[idx].x, y: outerPts[idx].y });
    if (idx === cutR.i) break;
  }
  outer.push({ x: cutR.x, y: cutY });
  const innerRaw = makePlanOutline(W - 2 * t, D - 2 * t, {
    tl: Math.max(0, rad[0] - t), tr: Math.max(0, rad[1] - t),
    br: Math.max(0, rad[2] - t), bl: Math.max(0, rad[3] - t),
  });
  const innerPts = outlinePoints(innerRaw, 24).map((p) => ({ x: p.x + t, y: p.y + t }));
  if (!innerPts || innerPts.length < 4) return null;
  const maxY = Math.max(...innerPts.map((p) => p.y));
  let iR = -1;
  let iL = -1;
  innerPts.forEach((p, i) => {
    if (Math.abs(p.y - maxY) > 1e-6) return;
    if (p.x > W / 2) iR = i; else iL = i;
  });
  if (iR < 0 || iL < 0) return null;
  const band = outer.map((p) => [p.x, p.y]);
  band.push([innerPts[iR].x, innerPts[iR].y]);
  for (let k = 1; k <= innerPts.length; k++) {
    const idx = (iR - k + innerPts.length) % innerPts.length;
    band.push([innerPts[idx].x, innerPts[idx].y]);
    if (idx === iL) break;
  }
  return { band, outerLoop: outerPts.map((p) => [p.x, p.y]) };
}

/* 2D 路径（已换算成世界米）→ THREE.Shape */
function makePlanShape(pts) {
  const shape = new THREE.Shape();
  pts.forEach(([x, y], i) => {
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();
  return shape;
}

/* 平面路径沿「世界 −Y」挤出 depth（shape +y 经 rotation.x=+90° 映射到世界 +Z，不镜像）：
 * 调用方把 mesh.position.y 设成该块板的上沿高度即可（板向下长）。 */
function extrudePlan(shape, depth, material, userData) {
  const geo = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.001, depth), bevelEnabled: false, curveSegments: 1 });
  const mesh = new THREE.Mesh(geo, material);
  mesh.rotation.x = Math.PI / 2;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  if (userData) mesh.userData = userData;
  return mesh;
}

/* 轮廓向内缩 d（mm）后的点列（圆角同步减 d）：顶封板 / 踢脚板 / 底座都靠它跟着圆弧走 */
function insetOutlinePts(outline, W, D, d) {
  const rad = outline.map((p) => (p && Number(p.r) > 0 ? Number(p.r) : 0));
  const raw = makePlanOutline(Math.max(1, W - 2 * d), Math.max(1, D - 2 * d), {
    tl: Math.max(0, rad[0] - d), tr: Math.max(0, rad[1] - d),
    br: Math.max(0, rad[2] - d), bl: Math.max(0, rad[3] - d),
  });
  return outlinePoints(raw, 24).map((p) => [p.x + d, p.y + d]);
}

/* 沿轮廓走一圈的「环形截面」（外轮廓 + 内缩 thick 的孔）→ 沿 −Y 挤出，
 * 就是一条跟着圆弧走的板带。insetOuter = 板带外表面相对柜体轮廓的内缩量（mm）。
 * 用途：圆弧柜的顶封板（insetOuter=0）、踢脚板（insetOuter=plinthBack）。 */
function planRingShape(outline, W, D, insetOuter, thick) {
  const o = Math.max(0, Number(insetOuter) || 0);
  const tk = Math.max(1, Number(thick) || 18);
  const outer = insetOutlinePts(outline, W, D, o);
  const inner = insetOutlinePts(outline, W, D, o + tk);
  if (!outer || outer.length < 4 || !inner || inner.length < 4) return null;
  const shape = makePlanShape(outer.map(([x, y]) => [x * SCALE, y * SCALE]));
  const hole = new THREE.Path();
  inner.forEach(([x, y], i) => {
    if (i === 0) hole.moveTo(x * SCALE, y * SCALE);
    else hole.lineTo(x * SCALE, y * SCALE);
  });
  hole.closePath();
  shape.holes.push(hole);
  return shape;
}

function clearGroup() {
  const stack = [...group.children];
  while (stack.length) {
    const o = stack.pop();
    if (o.children && o.children.length) stack.push(...o.children);
    if (o.geometry) o.geometry.dispose();
  }
  group.clear();
  doorPivots.length = 0;
  drawerSlides.length = 0;
  flapPivots.length = 0;
}

/* 把开合进度写进每个门扇的 rotation.y（合页在左 → 负角，在右 → 正角），
 * M14：同一进度也驱动抽屉沿 +Z 抽出（朝观众） */
function applyDoorAngle(v) {
  const a = v * DOOR_MAX;
  for (const d of doorPivots) d.pivot.rotation.y = d.sign * a;
  /* M26：翻门绕水平轴开合（合页在顶边 → rotation.x 负角，下沿朝 +Z 翻出；底边反之） */
  for (const d of flapPivots) d.pivot.rotation.x = d.sign * a;
  for (const d of drawerSlides) d.group.position.z = d.travel * v;
}

/* 向目标值缓动，得到「慢慢推开」而不是硬切。
 * 指数缓动按 dt 归一（基准：60fps 下每帧 0.16）——固定每帧步长在低帧率设备
 * （软件渲染 / 平板 / 弹窗开着）下会明显变慢甚至等不到目标值。 */
let lastDoorT = 0;
function stepDoors(dt) {
  const target = Math.max(0, Math.min(1, Number(store.doorOpen) || 0));
  if (Math.abs(doorCur - target) < 0.0005) return;
  const step = dt > 0 ? 1 - Math.pow(1 - 0.16, dt * 60) : 0.16;
  doorCur += (target - doorCur) * Math.max(0, Math.min(1, step));
  if (Math.abs(target - doorCur) < 0.002) doorCur = target;
  applyDoorAngle(doorCur);
}

function bodyMaterialKey() {
  const st = STYLES[store.styleIdx] || STYLES[0];
  return st.body || 'cream';
}

/* 静态材质（只创建一次，主题变化时改色） */
function ensureStaticMats() {
  const dark = store.theme === 'dark';
  if (!MAT.wall) {
    MAT.wall = new THREE.MeshStandardMaterial({ color: 0xf7f6f3, roughness: 0.98, metalness: 0 });
    MAT.floor = new THREE.MeshStandardMaterial({ color: 0xf2f3f6, roughness: 0.95 });
    MAT.block = new THREE.MeshStandardMaterial({ color: 0x409eff, transparent: true, opacity: 0.18, roughness: 0.6 });
    /* 洞口拾取面：透明不可见，覆盖整个门/窗洞，避免只能点细窗框（门洞中心是空的） */
    MAT.openingHit = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
    MAT.blockEdge = new THREE.LineBasicMaterial({ color: 0x409eff });
    MAT.blockEdgeSel = new THREE.LineBasicMaterial({ color: 0xffd04a });
    MAT.axis = new THREE.LineBasicMaterial({ color: 0xb9bec7 });
    MAT.outline = new THREE.LineBasicMaterial({ color: 0x2563eb });
    MAT.outlineHover = new THREE.LineBasicMaterial({ color: 0x7ea6dc, transparent: true, opacity: 0.85 });
    MAT.outlineDiv = new THREE.LineBasicMaterial({ color: 0xa16207 });
    MAT.handle = new THREE.MeshStandardMaterial({ color: 0x8f959e, roughness: 0.3, metalness: 0.78 });
    /* M10：3D 分格抓手（常态蓝 / 悬停亮蓝 / 拖动预览半透明琥珀） */
    MAT.divHandle = new THREE.MeshStandardMaterial({
      color: 0x3b82f6, roughness: 0.35, metalness: 0.05, transparent: true, opacity: 0.72,
      depthWrite: false,
    });
    MAT.divHandleHot = new THREE.MeshStandardMaterial({
      color: 0x93c5fd, roughness: 0.25, metalness: 0.05, transparent: true, opacity: 0.95,
      depthWrite: false,
    });
    MAT.divGhost = new THREE.MeshStandardMaterial({
      color: 0xd97706, roughness: 0.5, metalness: 0, transparent: true, opacity: 0.42,
      depthWrite: false, side: THREE.DoubleSide,
    });
    MAT.shadow = new THREE.MeshStandardMaterial({ color: 0x2b2d33, roughness: 0.95 });
    /* M18：门窗套（深灰铝合金）+ 窗玻璃（半透明，双面可见） */
    MAT.openFrame = new THREE.MeshStandardMaterial({ color: 0x5d646e, roughness: 0.5, metalness: 0.35 });
    MAT.windowGlass = new THREE.MeshStandardMaterial({
      color: 0xbcd7ea, roughness: 0.08, metalness: 0.0, transparent: true, opacity: 0.28,
      side: THREE.DoubleSide, depthWrite: false,
    });
    /* M19：台面 / 功能位简模（程序化，零 GLB 增量） */
    MAT.counter = new THREE.MeshStandardMaterial({ color: 0xeceae4, roughness: 0.42, metalness: 0.02 });
    MAT.counterEdge = new THREE.LineBasicMaterial({ color: 0x9b9488 });
    MAT.fx = {
      steel: new THREE.MeshStandardMaterial({ color: 0xc6cbd1, roughness: 0.28, metalness: 0.72 }),
      dark: new THREE.MeshStandardMaterial({ color: 0x23262c, roughness: 0.32, metalness: 0.25 }),
      glass: new THREE.MeshStandardMaterial({ color: 0x1c2733, roughness: 0.12, metalness: 0.45 }),
      white: new THREE.MeshStandardMaterial({ color: 0xf4f5f6, roughness: 0.5, metalness: 0.03 }),
      panel: new THREE.MeshStandardMaterial({ color: 0xe8dfd0, roughness: 0.7, metalness: 0 }),
      trim: new THREE.MeshStandardMaterial({ color: 0x8f959e, roughness: 0.3, metalness: 0.78 }),
    };
  }
  /* 台面材质按参数换色（石英石/岩板/不锈钢/亚克力） */
  if (MAT.counter) {
    const seg = store.activeWall;
    const matId = normalizeCounter(seg && seg.counter).mat;
    const palette = { quartz: 0xeceae4, sintered: 0x8c8f8e, stainless: 0xc6cbd1, acrylic: 0xf8f8f6 };
    MAT.counter.color.set(palette[matId] != null ? palette[matId] : palette.quartz);
    MAT.counter.metalness = matId === 'stainless' ? 0.68 : 0.02;
    MAT.counter.roughness = matId === 'stainless' ? 0.3 : 0.42;
  }
  // 墙面：浅色主题接近纯白，深色主题改成浅灰（否则一片黑看不出体量）
  MAT.wall.color.set(dark ? 0x44474e : 0xefede8);
  MAT.floor.color.set(dark ? 0x232428 : 0xe6e8ec);
  MAT.axis.color.set(dark ? 0x6b6e76 : 0xb9bec7);
  /* M15：把手颜色跟随当前风格（2D 用 STYLES[i].handle 描边；3D 杆体同色） */
  const stMix = STYLES[store.styleIdx] || STYLES[0];
  if (MAT.handle && stMix && stMix.handle) MAT.handle.color.set(stMix.handle);
}

/* ---------------- 把手（真实五金尺寸） ----------------
 * 门板会绕合页轴开合，所以门板上的把手要挂进同一块「门扇 pivot」，
 * 传入 off 给出 pivot 的世界坐标（mm→world 已换算）与扇号，坐标就写成相对值。
 */
function addHandles(g, cell, yTop, D, udCell, off) {
  const list = handleList(cell);
  if (!list.length) return;
  const hm = MAT.handle;
  const ox = off ? off.px : 0;
  const oy = off ? off.py : 0;
  const oz = off ? off.pz : 0;
  const only = off && off.leaf != null ? off.leaf : null;
  list.forEach((hg) => {
    if (only != null && hg.leaf !== only) return;
    const len = Math.max(0.04, hg.len * SCALE);
    const r = (hg.dia / 2) * SCALE;
    const standoff = hg.standoff * SCALE;
    const hx = (cell.x + hg.x) * SCALE - ox;
    const hy = yTop - (cell.y + hg.y) * SCALE - oy;
    const face = D - oz;

    if (hg.kind === 'dot') {
      // 圆点拉手：底座 + 球头
      const base = addCyl(g, r * 0.62, standoff * 0.55, hm, udCell);
      base.rotation.x = Math.PI / 2;
      base.position.set(hx, hy, face + standoff * 0.275);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 12), hm);
      knob.position.set(hx, hy, face + standoff);
      knob.castShadow = true;
      knob.userData = udCell;
      g.add(knob);
      return;
    }

    // 条形拉手：杆 + 两端支座（离门面 standoff）
    const bar = addCyl(g, r, len, hm, udCell);
    if (hg.vertical) {
      bar.position.set(hx, hy, face + standoff);
    } else {
      bar.rotation.z = Math.PI / 2;
      bar.position.set(hx, hy, face + standoff);
    }
    const postLen = standoff;
    const posts = hg.vertical ? [hy - len * 0.38, hy + len * 0.38] : [hy, hy];
    const px = hg.vertical ? [hx, hx] : [hx - len * 0.38, hx + len * 0.38];
    for (let i = 0; i < 2; i++) {
      const p = addCyl(g, r * 0.62, postLen, hm, udCell);
      p.rotation.x = Math.PI / 2;
      p.position.set(px[i], posts[i], face + postLen / 2);
    }
  });
}

/* M15：门板造型（3D 前脸细节）
 * 门扇/跨格门板建好之后，在同一父 group（pivot）里叠一层造型件 —— 与门板一起开合。
 * 局部坐标：x ∈ [x0, x1]（合页在左 → 0..leafW，合页在右 → −leafW..0），
 *           y 以门扇中心为 0，zFront = 门板前表面相对 pivot 原点的 z（0）。
 * 单位是世界单位（1mm = 0.01 world）。返回生成件数；flat / 未知返回 0。 */
function addDoorStyle3d(parent, styleId, o) {
  if (!styleId || styleId === 'flat' || !DOOR_STYLE_IDS.includes(styleId)) return 0;
  const { x0, x1, h, zFront = 0, mat, ud } = o;
  const W = x1 - x0;
  const cx = (x0 + x1) / 2;
  const part = (w, hh, dd, x, y, z, m) => {
    const mesh = addBox(parent, w, hh, dd, x, y, z, m || mat, { ...ud, doorStylePart: styleId });
    return mesh;
  };
  let n = 0;
  if (styleId === 'frame') {
    const fw = Math.max(0.18, Math.min(0.5, W * 0.22, h * 0.16));
    const fd = 0.05;
    const z = zFront + fd / 2;
    part(W, fw, fd, cx, h / 2 - fw / 2, z); n++;
    part(W, fw, fd, cx, -h / 2 + fw / 2, z); n++;
    part(fw, h - fw * 2, fd, x0 + fw / 2, 0, z); n++;
    part(fw, h - fw * 2, fd, x1 - fw / 2, 0, z); n++;
  } else if (styleId === 'glass') {
    const fw = Math.max(0.16, Math.min(0.36, W * 0.22, h * 0.16));
    const fd = 0.05;
    const z = zFront + fd / 2;
    part(W, fw, fd, cx, h / 2 - fw / 2, z); n++;
    part(W, fw, fd, cx, -h / 2 + fw / 2, z); n++;
    part(fw, h - fw * 2, fd, x0 + fw / 2, 0, z); n++;
    part(fw, h - fw * 2, fd, x1 - fw / 2, 0, z); n++;
    const gMat = getMat(THREE, 'glass');
    part(W - fw * 2, h - fw * 2, 0.02, cx, 0, zFront + 0.012, gMat); n++;
  } else if (styleId === 'flute') {
    const step = Math.max(0.35, W / 16);
    const count = Math.max(2, Math.round(W / step));
    const bw = Math.min(0.15, (W / count) * 0.52);
    const bh = Math.max(0.2, h - 0.12);
    for (let i = 0; i < count; i++) {
      part(bw, bh, 0.045, x0 + (W / count) * (i + 0.5), 0, zFront + 0.0225); n++;
    }
  } else if (styleId === 'louver') {
    const step = Math.max(0.4, h / 12);
    const count = Math.max(2, Math.round(h / step));
    const bh = Math.min(0.14, (h / count) * 0.45);
    const bw = Math.max(0.2, W - 0.1);
    for (let i = 0; i < count; i++) {
      part(bw, bh, 0.05, cx, -h / 2 + (h / count) * (i + 0.5), zFront + 0.025); n++;
    }
  } else if (styleId === 'grille') {
    const step = Math.max(0.7, W / 7);
    const count = Math.max(2, Math.round(W / step));
    const bw = Math.min(0.22, (W / count) * 0.42);
    const bh = Math.max(0.2, h - 0.06);
    for (let i = 0; i < count; i++) {
      part(bw, bh, 0.07, x0 + (W / count) * (i + 0.5), 0, zFront + 0.035); n++;
    }
  }
  return n;
}

/* =============================================================
 * 回转体轮廓（Lathe）：花瓶、水壶、灯罩这类东西用圆柱 = 一个桶。
 *
 * 这里按真实器型写归一化剖面（radius 0–1，height 0–1），用 LatheGeometry 旋成
 * 有收腰、有口沿、有圈足的实体 —— 顶点数只有几百，比引 glTF 模型省得多。
 * 需要更高精度时再换 GLB（见文档「3D 物品模型方案」）。
 * ============================================================= */
const LATHE = {
  vase: [[0, 0], [0.34, 0], [0.40, 0.05], [0.46, 0.34], [0.30, 0.68], [0.36, 0.88], [0.32, 0.96], [0.36, 1], [0, 1]],
  driedFlower: [[0, 0], [0.30, 0], [0.26, 0.10], [0.20, 0.55], [0.26, 0.9], [0.30, 1], [0, 1]],
  kettle: [[0, 0], [0.40, 0], [0.44, 0.06], [0.46, 0.55], [0.40, 0.86], [0.44, 1], [0, 1]],
  riceCooker: [[0, 0], [0.42, 0], [0.46, 0.10], [0.46, 0.72], [0.40, 0.92], [0.30, 1], [0, 1]],
  potSet: [[0, 0], [0.40, 0], [0.44, 0.08], [0.44, 0.82], [0.40, 1], [0, 1]],
  cutlery: [[0, 0], [0.36, 0], [0.38, 0.06], [0.38, 0.94], [0.34, 1], [0, 1]],
  laundryBin: [[0, 0], [0.36, 0], [0.46, 0.12], [0.50, 0.55], [0.46, 0.94], [0.42, 1], [0, 1]],
  tableLamp: [[0, 0], [0.30, 0], [0.34, 0.05], [0.32, 0.55], [0.20, 0.62], [0.50, 0.72], [0.52, 0.86], [0.30, 1], [0, 1]],
  candle: [[0, 0], [0.40, 0], [0.42, 0.05], [0.42, 0.92], [0.36, 1], [0, 1]],
  fruitBowl: [[0, 0], [0.22, 0], [0.30, 0.12], [0.50, 0.62], [0.54, 0.78], [0.48, 0.8], [0.40, 0.6], [0.24, 0.16], [0, 0.14]],
  clock: [[0, 0], [0.48, 0], [0.5, 0.12], [0.5, 0.88], [0.46, 1], [0, 1]],
  sculpture: [[0, 0], [0.36, 0], [0.30, 0.12], [0.44, 0.4], [0.34, 0.7], [0.42, 0.92], [0.20, 1], [0, 1]],
  spotLight: [[0, 0], [0.30, 0], [0.46, 0.35], [0.46, 1], [0, 1]],
  pot: [[0, 0], [0.34, 0], [0.44, 0.75], [0.48, 1], [0.44, 1], [0, 1]],
};

/* 归一化剖面 → 旋转体网格（底面在 y = 0，尺寸按 dw/dh/dd 缩放） */
function addLathe(g, id, dw, dh, dd, mat, ud) {
  const pts = LATHE[id];
  if (!pts || !THREE) return null;
  const geo = new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), 30);
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(dw / 2, dh, dd / 2);
  m.castShadow = true;
  m.receiveShadow = true;
  m.userData = ud;
  g.add(m);
  return m;
}

/* =============================================================
 * 真实模型 → 实例
 * 模型几何顶点不以中心为原点：渲染位置 = position + scale × 原始基准。
 * 目标是「底面中心落在 (px, py−dh/2, pz)」——与占位盒的定位口径一致，
 * screenOfDecor 投影点与 raycast 命中才能对上。
 * ============================================================= */
function cloneRealModel(realModel, dw, dh, dd, px, py, pz, udDec) {
  const inst = realModel.scene.clone(true);
  const s = realModel.size || { x: 0.2, y: 0.2, z: 0.2 };
  const raw = realModel.raw || { cx: 0, bottom: 0, cz: 0 };
  const sx = dw / s.x, sy = dh / s.y, sz = dd / s.z;
  inst.scale.set(sx, sy, sz);
  inst.position.set(
    px - sx * raw.cx,
    (py - dh / 2) - sy * raw.bottom,
    pz - sz * raw.cz,
  );
  inst.traverse((o) => {
    if (o.isMesh) {
      o.userData = udDec;
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return inst;
}

/* 待替换的占位件：kind → [{ dg, placeholders, dw, dh, dd, px, py, pz, udDec }]
   dg 是该陈设旋转枢轴下的内层容器，替换真模型时必须挂回去，否则朝向会丢。 */
const decorPending = new Map();

/**
 * 某个品类的真模型到位 → 把该品类所有占位件换成真模型。
 * 只动这一批对象，不重建整个场景。
 */
function upgradeDecorModels(kind) {
  const list = decorPending.get(kind);
  if (!list || !list.length) return;
  const realModel = getDecorModelSync(THREE, kind);
  if (!realModel) return;
  decorPending.delete(kind);
  list.forEach((it) => {
    /* 占位件可能已经被移除（柜体被删 / 场景重建），跳过 */
    if (!it.dg || !it.dg.parent) return;
    it.placeholders.forEach((ph) => {
      if (!ph || !ph.parent) return;
      ph.parent.remove(ph);
      if (ph.geometry) ph.geometry.dispose();
    });
    const inst = cloneRealModel(realModel, it.dw, it.dh, it.dd, it.px, it.py, it.pz, it.udDec);
    it.dg.add(inst);
  });
}

/* ---------------- M3：墙段上下文辅助 ----------------
 * 3D 内部一律用「墙段局部坐标」算，只在需要世界坐标（项目/拾取/包围盒）时
 * 通过 toWorld 过一次墙变换。单墙空间的 frame.identity=true → 原样返回。 */
function roomWalls() {
  const r = store.room;
  if (!r) return [];
  if (Array.isArray(r.walls) && r.walls.length) return r.walls;
  /* 极端兜底：room 没有 walls（旧快照）→ 用 room 尺寸造一面直墙 */
  return [{ id: 'w1', name: r.name || '墙面', length: r.w, height: r.h, angle: 0, x: 0, y: 0, thickness: 120 }];
}
function wallSegOf(obj) {
  const walls = roomWalls();
  const id = obj && obj.wallId;
  const hit = id ? walls.find((w) => w.id === id) : null;
  if (hit) return hit;
  const r = store.room;
  const ai = (r && r.activeWallIdx) || 0;
  return walls[ai] || walls[0] || null;
}
/** 构建期用的墙段：buildSeg 优先（多墙循环里逐面构建） */
function ctxSeg() {
  return buildSeg || store.activeWall || wallSegOf(null);
}
/** 构建期/活动墙的尺寸（mm）—— 取代原来直接读 store.wall.w/h */
function ctxSize() {
  const seg = ctxSeg();
  if (seg && seg.length != null) return { w: Number(seg.length) || 0, h: Number(seg.height) || 0 };
  const r = store.room;
  return { w: (r && r.w) || 0, h: (r && r.h) || 0 };
}
/** 局部（世界单位）→ 世界；单墙 / 无变换时原样返回 */
function toWorld(wallId, lx, ly, lz) {
  const m = wallId ? wallFrames.get(wallId) : null;
  if (!m || m.frame.identity) return { x: lx, y: ly, z: lz };
  return localToWorld(m.frame, lx, ly, lz);
}
/** 该墙的 group 旋转角（世界 Y 轴）——轮廓线框要跟着墙一起转 */
function rotOf(wallId) {
  const m = wallId ? wallFrames.get(wallId) : null;
  return m ? m.frame.rad : 0;
}
/** 柜体/块所在墙的 wallId（缺省归到第一面墙；构建期直接跟随当前墙） */
function wallIdOf(obj) {
  if (obj && !obj.wallId && buildSeg) return buildSeg.id;
  const seg = wallSegOf(obj);
  return seg ? seg.id : null;
}

/* ---------------- 柜体 ---------------- */
function buildCabinet(cb) {
  const g = new THREE.Group();
  const spec = cb.specs || {};
  const t = ((spec.thick) || 18) * SCALE;
  const W = cb.w * SCALE;
  const H = cb.h * SCALE;
  const D = cb.d * SCALE;
  const body = bodyOf(cb);
  const topGap = body.top * SCALE;
  const botGap = body.bottom * SCALE;
  const bH = body.oh * SCALE;
  const bTop = H - topGap;      // 柜身顶（局部 y）
  const backName = spec.back || '9mm 背板';
  const tb = (backName === '无背板' ? 0 : backName === '5mm 背板' ? 5 : 9) * SCALE;
  const bodyKey = spec.bodyMat || bodyMaterialKey();
  const ud = { kind: 'cabinet', id: cb.id, cellIndex: -1 };
  const hp = spec.hideParts || {};
  /* M19：功能位非破坏性适配（读时派生）；只在构建期墙段有 fixtures 时生效 */
  const drops = buildSeg && Array.isArray(buildSeg.fixtures) ? fixtureDrops(cb, buildSeg) : null;
  const segGone = (list, s) => list.some((d) => Math.abs(d.pos - s.pos) < 1 && Math.abs(d.a - s.a) < 1 && Math.abs(d.b - s.b) < 1);
  const hide = (k) => !!(drops && drops.hideParts[k]);

  /* M2.2 异形柜：平面轮廓（cabinetPlanOutline，x=沿墙 y=深度，顶点可带 r）有圆角时，
   * 3D 用「挤出壳体 + 顶底板薄片」表达；无圆角时下面全部走原 box 路径（行为完全不变）。 */
  const planOutline = cabinetPlanOutline(cb);
  const hasRound = Array.isArray(planOutline) && planOutline.some((p) => p && Number(p.r) > 0);
  const tMM = Math.max(9, Math.round(Number(spec.thick) || 18));
  const planLoops = hasRound ? planExtrudeLoops(planOutline, cb.w, cb.d, tMM) : null;
  const useShell = !!planLoops;   // 轮廓异常（非标准四边形）时安全回退到 box 路径
  const rads = useShell
    ? planOutline.map((p) => (p && Number(p.r) > 0 ? Number(p.r) : 0))
    : [0, 0, 0, 0];
  /* 挤出路径提前算好：柜身壳体 / 底座 / 顶封板 / 踢脚板 共用同一份轮廓 */
  const shellOuterShape = useShell
    ? makePlanShape(planLoops.outerLoop.map(([x, y]) => [x * SCALE, y * SCALE])) : null;
  const shellBandShape = useShell
    ? makePlanShape(planLoops.band.map(([x, y]) => [x * SCALE, y * SCALE])) : null;
  /* 圆角把前/后脸两侧吃进去：门/抽面/踢脚板/层板等构件按可用区间收窄。
   * EDGE_M = 板件与壳体外表面留 2mm，避免共面闪烁。 */
  const EDGE_M = 2;
  const sweep = (r) => Math.sqrt(Math.max(0, r * r - Math.max(0, r - tMM + EDGE_M) ** 2));
  const frontLimitFor = (r) => (r > tMM ? cb.d - r + sweep(r) : cb.d);
  const backLimitFor = (r) => (r > tMM ? r - sweep(r) : 0);
  const frontLimitMM = Math.min(frontLimitFor(rads[2]), frontLimitFor(rads[3]));
  const backLimitMM = Math.max(backLimitFor(rads[0]), backLimitFor(rads[1]));
  const xRangeAt = (zMM) => {
    let lo = 0;
    let hi = cb.w;
    const z = Number(zMM) || 0;
    if (rads[2] > 0 && z > cb.d - rads[2]) {
      const dy = z - (cb.d - rads[2]);
      hi = cb.w - rads[2] + Math.sqrt(Math.max(0, rads[2] * rads[2] - dy * dy));
    }
    if (rads[3] > 0 && z > cb.d - rads[3]) {
      const dy = z - (cb.d - rads[3]);
      lo = rads[3] - Math.sqrt(Math.max(0, rads[3] * rads[3] - dy * dy));
    }
    return [lo, hi];
  };

  // 柜身板件：背板贴墙，向 +Z 方向延伸柜深
  // topStyle：side=侧盖顶（侧板通到顶，顶板夹中间）| top=顶盖侧（顶板通长，侧板压在顶板下）
  const topOver = (spec.topStyle || 'side') === 'top';
  const sideH = topOver ? Math.max(0.001, bH - t) : bH;
  const sideY = botGap + sideH / 2;

  /* 背板安装方式（v1.6）：
   *   overlay 外盖贴背 → 背板在最后 [0, tb]，柜身板从 tb 起，深 D − tb
   *   groove  四边进槽 → 柜身板通深，背板嵌在距背 8mm 的槽内，四周各入槽 6mm
   */
  const backMode = spec.backMode === 'groove' ? 'groove' : 'overlay';
  const GROOVE = 8 * SCALE;
  const bodyZ0 = backMode === 'overlay' ? tb : 0;
  const bodyD = Math.max(0.02, D - bodyZ0);
  const bodyZc = bodyZ0 + bodyD / 2;
  const innerZ0 = backMode === 'overlay' ? tb : GROOVE + tb;

  /* 有圆角时原矩形侧板 / 顶底板 / 背板会戳出轮廓，改由下面的挤出壳体承担 */
  if (!hp.bottom && !hide('bottom') && !useShell) addBox(g, W - 2 * t, t, bodyD, W / 2, botGap + t / 2, bodyZc, getMatSized(THREE, bodyKey, W, bodyD), ud);
  if (!hp.top && !hide('top') && !useShell) addBox(g, topOver ? W : W - 2 * t, t, bodyD, W / 2, bTop - t / 2, bodyZc, getMatSized(THREE, bodyKey, W, bodyD), ud);
  if (!hp.left && !useShell) addBox(g, t, sideH, bodyD, t / 2, sideY, bodyZc, getMatSized(THREE, bodyKey, bodyD, sideH), ud);
  if (!hp.right && !useShell) addBox(g, t, sideH, bodyD, W - t / 2, sideY, bodyZc, getMatSized(THREE, bodyKey, bodyD, sideH), ud);
  if (!hp.back && !hide('back') && tb > 0 && !useShell) {
    const inG = backMode === 'groove' ? 2 * 6 * SCALE : 0;
    const backZ = backMode === 'groove' ? GROOVE + tb / 2 : tb / 2;
    addBox(g, W - 2 * t + inG, bH - 2 * t + inG, tb, W / 2, botGap + bH / 2, backZ,
      getInteriorMat(THREE, bodyKey, W, bH), ud);
  }

  /* M2.2 异形柜壳体（圆角平面轮廓在 3D 里可见）：
   *   shell  = 左 + 后 + 右三面围合带（内缩一个板厚）沿柜身高度挤出；前脸敞开；
   *   top/bottom = 外轮廓挤出的顶 / 底板薄片，圆角随形。
   * 映射：shape(x, y) = 平面 (沿墙, 深度)，rotation.x=+90° 后 → 世界 (X, Z)；
   *       挤出方向是世界 −Y，故 position.y 取该板的上沿（向下长）。 */
  if (useShell) {
    const outerShape = shellOuterShape;
    const bandShape = shellBandShape;
    const shellMat = getMatSized(THREE, bodyKey, W, Math.max(0.1, bH));
    const plateMat = getMatSized(THREE, bodyKey, W, Math.max(0.1, D));
    const shell = extrudePlan(bandShape, bH, shellMat, { ...ud, m22: 'shell' });
    shell.position.y = botGap + bH;             // 占 [botGap, bTop]
    g.add(shell);
    if (!hp.top && !hide('top')) {
      const plateTop = extrudePlan(outerShape, t, plateMat, { ...ud, m22: 'plate' });
      plateTop.position.y = botGap + bH;        // 向下 t：占 [bTop−t, bTop]
      g.add(plateTop);
    }
    if (!hp.bottom && !hide('bottom')) {
      const plateBottom = extrudePlan(outerShape, t, plateMat, { ...ud, m22: 'plate' });
      plateBottom.position.y = botGap + t;      // 向下 t：占 [botGap, botGap+t]
      g.add(plateBottom);
    }
  }

  // 层板 / 中竖板（按实际线段，局部层板也正确；深度减前缩让位，与开料单一致）
  const inset = Math.max(0, Number(spec.inset) || 0) * SCALE;
  let innerZStart = innerZ0;
  let innerD = Math.max(0.05, D - inset - innerZ0);
  let railFrontZ = D - inset;
  if (useShell) {
    /* 圆角让前后轮廓收窄：层板 / 竖板前后缘退到「轮廓仍够宽」的区间，避免戳出壳体 */
    const z0 = Math.max(innerZ0, backLimitMM * SCALE);
    const z1 = Math.min(D - inset, frontLimitMM * SCALE);
    innerZStart = z0;
    innerD = Math.max(0.05, z1 - z0);
    railFrontZ = Math.min(railFrontZ, z1);
  }
  const innerZ = innerZStart + innerD / 2;
  const seg = cabinetDividerSegments(cb);
  /* 层板 / 竖板必须让位给柜身板：贴外框的一端让一个板厚，接层板的一端让半个板厚 ——
   * 和开料单（parts.js 里的 lf/rt/up/dn）同一套口径。
   * 早先这里直接用线段全长，3D 里层板会顶穿侧板、竖板会顶穿顶底板。 */
  seg.h.forEach((s) => {
    if (drops && segGone(drops.shelves, s)) return;
    const sp = spanInset(cb, 'h', s.a, s.b);
    const len = Math.max(10, sp.len);
    addBox(g, len * SCALE, t, innerD, (sp.from + len / 2) * SCALE,
      bTop - s.pos * SCALE, innerZ, getInteriorMat(THREE, bodyKey, len * SCALE, D), ud);
  });
  seg.v.forEach((s) => {
    if (drops && segGone(drops.dividers, s)) return;
    const sp = spanInset(cb, 'v', s.a, s.b);
    const len = Math.max(10, sp.len);
    addBox(g, t, len * SCALE, innerD, s.pos * SCALE,
      bTop - (sp.from + len / 2) * SCALE, innerZ, getInteriorMat(THREE, bodyKey, D, len * SCALE), ud);
  });

  /* 拉条：贴前部内侧的结构加强条，断面 railW(宽) × t(厚)，与开料单同一口径 */
  if (!hp.rails) {
    railsOf(cb).forEach((r) => {
      if (r.dir === 'h') {
        addBox(g, r.span * SCALE, r.width * SCALE, t,
          (t + r.span / 2) * SCALE, bTop - (r.pos + r.width / 2) * SCALE, railFrontZ - t / 2,
          getInteriorMat(THREE, bodyKey, r.span * SCALE, r.width * SCALE), ud);
      } else {
        addBox(g, r.width * SCALE, r.span * SCALE, t,
          (r.pos + r.width / 2) * SCALE, bTop - (t + r.span / 2) * SCALE, railFrontZ - t / 2,
          getInteriorMat(THREE, bodyKey, r.width * SCALE, r.span * SCALE), ud);
      }
    });
  }

  /* 底部底座：底部侧板 ×2 + 踢脚板（内退 plinthBack）+ 支撑板（中竖板向下延伸）
   * 圆角柜：底座侧板前沿退到轮廓内（D − 前角半径），踢脚板宽度按该深度处的可用宽度收窄 */
  const plinth = plinthOf(cb, body.bottom);
  if (botGap > 0.02 && plinth.hasBase && !hide('plinth')) {
    const pH = Math.min(body.bottom, plinth.plinthH) * SCALE;
    const back = plinth.plinthBack * SCALE;
    if (useShell) {
      /* v3.6 圆弧柜底座：底板以下整圈按轮廓挤出（左 + 后 + 右跟着圆弧走），
       * 踢脚板改成「内退 plinthBack 的环形板带」—— 以前这里是两个方块 + 一块直板，
       * 圆弧那段直接空着，看起来就是「踢脚没画出来」。 */
      const baseBand = extrudePlan(shellBandShape, botGap, getMatSized(THREE, bodyKey, bodyD, botGap), { ...ud, m22: 'base' });
      baseBand.position.y = botGap;      // 占 [0, botGap]
      g.add(baseBand);
      if (pH > 0.005) {
        /* 至少内退 2mm：plinthBack=0 时踢脚板会和底座板带共面（闪烁） */
        const ring = planRingShape(planOutline, cb.w, cb.d, Math.max(2, plinth.plinthBack), tMM);
        if (ring) {
          const kick = extrudePlan(ring, pH, getMatSized(THREE, bodyKey, W, pH), { ...ud, m22: 'kick' });
          kick.position.y = pH;          // 占 [0, pH]
          g.add(kick);
        }
      }
    } else {
      const baseZ0 = bodyZ0;
      const baseDepth = Math.max(0.02, D - baseZ0);
      if (!hp.left) addBox(g, t, botGap, baseDepth, t / 2, botGap / 2, baseZ0 + baseDepth / 2, getMatSized(THREE, bodyKey, bodyD, botGap), ud);
      if (!hp.right) addBox(g, t, botGap, baseDepth, W - t / 2, botGap / 2, baseZ0 + baseDepth / 2, getMatSized(THREE, bodyKey, bodyD, botGap), ud);
      if (pH > 0.005) {
        const kw = Math.max(0, cb.w - 2 * t) * SCALE;
        if (kw > 0.01) {
          addBox(g, kw, pH, t, W / 2, pH / 2, D - back - t / 2,
            getMatSized(THREE, bodyKey, kw, pH), ud);
        }
      }
    }
    const sd = Math.max(0.02, D - innerZ0 - back - t);
    cabinetDividerSegments(cb).v.forEach((s) => {
      addBox(g, t, botGap, sd, s.pos * SCALE, botGap / 2, innerZ0 + sd / 2,
        getInteriorMat(THREE, bodyKey, sd, botGap), ud);
    });
  }

  // 顶封板 / 暗影线（填住顶部留空，吸收天花误差）
  const topFill = spec.topFill || 'none';
  if (topGap > 0.02 && topFill !== 'none') {
    if (topFill === 'board') {
      /* M2.1（用户确认 A 方案）：顶封板 = 前 + 左 + 右三面竖板围合、内部中空，靠墙一面不封。
       * 坐标口径与柜体一致：y 从柜身顶 bTop 到柜顶 H；z 从背板前 surface（bodyZ0）到前立面 D。
       *   前板：满柜宽 W，贴柜体前立面（与门板同一前平面，占 [D−t, D]）
       *   左右侧板：柜身深 bodyD，贴左右外沿（x = t/2 / W − t/2）
       * 三块板在柜角有 t×t 的搭接；统一内缩 EPS3（2mm 级）防止共面闪烁，不影响开料尺寸。 */
      const EPS3 = 0.002;
      const panelH = Math.max(0.001, topGap - EPS3);
      const panelY = bTop + topGap / 2;
      if (useShell) {
        /* v3.6 圆弧柜顶封板：三块直板拼不出圆弧，改成「沿轮廓的环形板带」整圈挤出
         *（外表面与柜体外轮廓齐平、板厚 = 柜身板厚）。以前圆弧那段是空的，
         * 从上/侧面能看进顶部留空的腔体 —— 就是「圆弧边封顶没画出来」。 */
        const ring = planRingShape(planOutline, cb.w, cb.d, 0, tMM - 1);
        if (ring) {
          const tf = extrudePlan(ring, panelH, getMatSized(THREE, bodyKey, W, topGap), { ...ud, m22: 'topfill' });
          tf.position.y = bTop + panelH;    // 向下长 panelH：占 [bTop, H−EPS3]
          g.add(tf);
        }
      } else {
        const tfW = Math.max(0.01, W - EPS3);
        addBox(g, tfW, panelH, t, W / 2, panelY, D - t / 2,
          getMatSized(THREE, bodyKey, tfW, topGap), ud);
        const sideD = Math.max(0.02, D - bodyZ0);
        addBox(g, t, panelH, sideD, t / 2, panelY, bodyZ0 + sideD / 2,
          getMatSized(THREE, bodyKey, bodyD, topGap), ud);
        addBox(g, t, panelH, sideD, W - t / 2, panelY, bodyZ0 + sideD / 2,
          getMatSized(THREE, bodyKey, bodyD, topGap), ud);
      }
      /* 中间区域不放任何实体 —— 保持中空 */
    } else {
      const hh = Math.min(18, body.top) * SCALE;
      addBox(g, W - 0.06, hh, bodyD * 0.82, W / 2, bTop + hh / 2 + 0.004, bodyZ0 + bodyD * 0.46, MAT.shadow, ud);
    }
  }

  // 侧封板：贴在柜体左右外沿，填与墙 / 相邻柜之间的竖缝（圆角柜前沿退到轮廓内）
  const fillL = Math.max(0, Number(spec.fillL) || 0) * SCALE;
  const fillR = Math.max(0, Number(spec.fillR) || 0) * SCALE;
  const fillZ0 = useShell ? Math.max(0, backLimitMM * SCALE) : 0;
  const fillFrontL = useShell ? Math.min(D, (cb.d - rads[3]) * SCALE) : D;
  const fillFrontR = useShell ? Math.min(D, (cb.d - rads[2]) * SCALE) : D;
  const fillDL = Math.max(0.02, fillFrontL - fillZ0);
  const fillDR = Math.max(0.02, fillFrontR - fillZ0);
  if (fillL > 0.002) {
    addBox(g, fillL, H, fillDL, fillL / 2, H / 2, fillZ0 + fillDL / 2, getMatSized(THREE, bodyKey, fillL, H), ud);
  }
  if (fillR > 0.002) {
    addBox(g, fillR, H, fillDR, W - fillR / 2, H / 2, fillZ0 + fillDR / 2, getMatSized(THREE, bodyKey, fillR, H), ud);
  }

  // 门板 / 抽屉面 / 翻门
  const GAP = 0.006; // 6mm 门缝
  cb.cells.forEach((c, i) => {
    if (c.hidden) return;
    if (drops && drops.cells.includes(i)) return;   // 功能位占位：不画原门/抽面
    /* 圆角柜：前脸两侧被圆角吃掉，面板按前脸可用 x 区间收窄（否则会穿出壳体） */
    let x0 = c.x;
    let x1 = c.x + c.w;
    if (useShell) {
      const rng = xRangeAt(cb.d);
      x0 = Math.max(x0, rng[0]);
      x1 = Math.min(x1, rng[1]);
      if (x1 - x0 < 20) return;   // 整格被圆角吃掉，不画面板（内部仍保留）
    }
    const cellX = x0;
    const cellW = Math.max(1, x1 - x0);
    /* 把手定位用的单元格：收窄后与门板同一宽度，避免把手悬空 */
    const hc = (useShell && (cellX !== c.x || cellW !== c.w)) ? { ...c, x: cellX, w: cellW } : c;
    const cw = cellW * SCALE;
    const ch = c.h * SCALE;
    const cx = (cellX + cellW / 2) * SCALE;
    const cy = bTop - (c.y + c.h / 2) * SCALE;
    const udCell = { kind: 'cell', id: cb.id, cellIndex: i };
    /* 登记单元格世界包围盒：选中面板 / 悬停时画外轮廓 */
    registerCellBounds(cb, c, i);

    if (c.type === 'open' || !store.showDoors) {
      // 开放格（或顶栏关掉门板）：内空背板贴一层同材质饰面，露出木纹 / 格栅
      addBox(g, cw - GAP, ch - GAP, 0.008, cx, cy, innerZ0 + 0.004,
        getMatSized(THREE, c.mat, cw, ch), udCell);
      return;
    }

    const mat = getMatSized(THREE, c.mat, cw, ch);
    /* 门板厚度 = 柜体板厚（原来硬编码 18mm，换 25mm 板时门看起来是「薄皮」）。
     * 门面仍贴齐柜体前平面 z = D，所以门体占 [D − t, D]，把手离面距离从 D 起算。 */
    const face = t;
    const zc = D - face / 2;
    const leaves = c.type === 'door' ? (c.leaves === 2 ? 2 : 1) : 1;
    const leafW = leaves === 2 ? (cw - GAP * 2) / 2 : cw - GAP;

    for (let k = 0; k < leaves; k++) {
      const offX = leaves === 2 ? (k === 0 ? -(cw / 4 + GAP / 4) : cw / 4 + GAP / 4) : 0;
      const leafCx = cx + offX;
      const leafLeft = leafCx - leafW / 2;

      if (c.type !== 'door') {
        if (c.type === 'drawer') {
          /* M14：抽屉 = 抽面 + 抽屉盒（底 / 左右侧板 / 后板）+ 把手，全挂进同一个 slide group；
           * 开门时按 doorOpen 进度沿 +Z 抽出 travel（盒深的 72%，拉出来不脱轨） */
          const slide = new THREE.Group();
          slide.userData = udCell;
          g.add(slide);
          addBox(slide, leafW, ch - GAP, face, leafCx, cy, zc, mat, udCell);
          const innerDepth = Math.max(0.8, D - innerZ0 - face);
          const boxD = Math.max(0.6, Math.min(innerDepth * 0.78, 5.2));
          const boxW = Math.max(0.2, leafW - 0.14);
          const boxH = Math.max(0.22, Math.min((ch - GAP) * 0.62, 2.2));
          const boxTop = cy + (ch - GAP) / 2 - 0.02;
          const boxBackZ = D - face;                     // 抽面背面 → 盒子从这儿往柜内伸
          const boxCz = boxBackZ - boxD / 2;
          const bt = Math.max(0.008, t * 0.75);           // 抽屉盒板厚（略薄于柜体板）
          const iMat = getInteriorMat(THREE, bodyKey, boxW, boxH);
          const boxUd = { ...udCell, drawerPart: 1 };
          addBox(slide, boxW, bt, boxD, leafCx, boxTop - boxH + bt / 2, boxCz, iMat, boxUd);
          addBox(slide, bt, boxH, boxD, leafCx - boxW / 2 + bt / 2, boxTop - boxH / 2, boxCz, iMat, boxUd);
          addBox(slide, bt, boxH, boxD, leafCx + boxW / 2 - bt / 2, boxTop - boxH / 2, boxCz, iMat, boxUd);
          addBox(slide, boxW, boxH, bt, leafCx, boxTop - boxH / 2, boxBackZ - boxD + bt / 2, iMat, boxUd);
          addHandles(slide, hc, bTop, D, udCell);
          drawerSlides.push({ group: slide, travel: +(boxD * 0.72).toFixed(4) });
        } else {
          /* M26：上翻门 / 下翻门 —— 绕水平合页轴开合（上翻合页在顶边、下翻合页在底边），
           * 门扇与把手挂进同一个 pivot，随 doorOpen 进度一起翻起。 */
          const isFlapUp = c.type === 'flapUp';
          const fh = ch - GAP;
          const hingeY = isFlapUp ? cy + fh / 2 : cy - fh / 2;
          const flap = new THREE.Group();
          flap.position.set(leafCx, hingeY, D);
          const fmesh = addBox(flap, leafW, fh, face, 0, isFlapUp ? -fh / 2 : fh / 2, -face / 2, mat, udCell);
          fmesh.userData = udCell;
          flap.userData = udCell;
          g.add(flap);
          /* 轴心在顶边：负角把下沿推向 +Z；轴心在底边：正角把上沿推向 +Z */
          flapPivots.push({ pivot: flap, sign: isFlapUp ? -1 : 1 });
          addHandles(flap, hc, bTop, D, udCell, { px: leafCx, py: hingeY, pz: D });
        }
        continue;
      }

      /* 门板绕合页轴开合：pivot 放在门扇的合页边、柜体前平面，
       * 把手挂进同一个 pivot，开门时随手一起转。 */
      const hinge = leaves === 2 ? (k === 0 ? 'left' : 'right') : (c.hinge === 'right' ? 'right' : 'left');
      const pivotX = hinge === 'left' ? leafLeft : leafLeft + leafW;
      const pivot = new THREE.Group();
      pivot.position.set(pivotX, cy, D);
      const leafStyle = c.doorStyle && c.doorStyle !== 'flat' ? c.doorStyle : '';
      const mesh = addBox(pivot, leafW, ch - GAP, face,
        hinge === 'left' ? leafW / 2 : -leafW / 2, 0, -face / 2, mat, udCell);
      mesh.userData = leafStyle ? { ...udCell, doorStyle: leafStyle } : udCell;
      pivot.userData = udCell;
      g.add(pivot);
      doorPivots.push({ pivot, sign: hinge === 'left' ? -1 : 1 });
      if (leafStyle) {
        /* M15：门板造型叠加件（回字框 / 玻璃框 / 长虹 / 百叶 / 格栅） */
        addDoorStyle3d(pivot, leafStyle, {
          x0: hinge === 'left' ? 0 : -leafW,
          x1: hinge === 'left' ? leafW : 0,
          h: ch - GAP, zFront: 0, mat, ud: udCell,
        });
      }
      addHandles(pivot, hc, bTop, D, udCell, { px: pivotX, py: cy, pz: D, leaf: k });
    }
  });

  /* M19：功能位同饰面装饰门（front:'panel'）—— 覆盖区原门被扣后补一整块 */
  if (drops && store.showDoors) {
    drops.decorDoors.forEach((dd) => {
      const dw = Math.max(0.02, dd.w * SCALE - 0.006);
      const dh = Math.max(0.02, dd.h * SCALE - 0.006);
      const cx = (dd.x + dd.w / 2) * SCALE;
      const cy = bTop - (dd.y + dd.h / 2) * SCALE;
      addBox(g, dw, dh, t, cx, cy, D - t / 2,
        getMatSized(THREE, dd.mat, dw, dh), { kind: 'fixtureDoor', id: cb.id, fid: dd.fid });
    });
  }

  /* 跨格门板：一块门板盖住两个相邻开放格（属性面板「合并门板」生成）。
   * 开合逻辑与单元格门板同一套：pivot 挂在合页边、柜体前平面，把手进同一个 pivot。 */
  if (!hp.spanPanels && store.showDoors) {
    (cb.panels || []).forEach((p) => {
      /* 圆角柜：跨格门板同样按前脸可用 x 区间收窄 */
      let qx0 = p.x;
      let qx1 = p.x + p.w;
      if (useShell) {
        const rng = xRangeAt(cb.d);
        qx0 = Math.max(qx0, rng[0]);
        qx1 = Math.min(qx1, rng[1]);
        if (qx1 - qx0 < 20) return;
      }
      const pc = (useShell && (qx0 !== p.x || qx1 !== p.x + p.w))
        ? { ...p, x: qx0, w: qx1 - qx0 }
        : p;
      const synth = panelAsCell(pc);
      const pw = pc.w * SCALE;
      const ph = pc.h * SCALE;
      const px0 = pc.x * SCALE;
      const pyc = bTop - (p.y + p.h / 2) * SCALE;
      const udP = { kind: 'panel', id: cb.id, pid: p.pid };
      const pmat = getMatSized(THREE, p.mat, pw, ph);
      const leaves = synth.leaves === 2 ? 2 : 1;
      const leafW = leaves === 2 ? (pw - GAP * 2) / 2 : pw - GAP;

      for (let k = 0; k < leaves; k++) {
        const offX = leaves === 2 ? (k === 0 ? -(pw / 4 + GAP / 4) : pw / 4 + GAP / 4) : 0;
        const leafCx = px0 + pw / 2 + offX;
        const leafLeft = leafCx - leafW / 2;
        const hinge = leaves === 2 ? (k === 0 ? 'left' : 'right') : (p.hinge === 'right' ? 'right' : 'left');
        const pivotX = hinge === 'left' ? leafLeft : leafLeft + leafW;
        const pivot = new THREE.Group();
        pivot.position.set(pivotX, pyc, D);
        const pStyle = p.doorStyle && p.doorStyle !== 'flat' ? p.doorStyle : '';
        const mesh = addBox(pivot, leafW, ph - GAP, t,
          hinge === 'left' ? leafW / 2 : -leafW / 2, 0, -t / 2, pmat, udP);
        mesh.userData = pStyle ? { ...udP, doorStyle: pStyle } : udP;
        pivot.userData = udP;
        g.add(pivot);
        doorPivots.push({ pivot, sign: hinge === 'left' ? -1 : 1 });
        if (pStyle) {
          addDoorStyle3d(pivot, pStyle, {
            x0: hinge === 'left' ? 0 : -leafW,
            x1: hinge === 'left' ? leafW : 0,
            h: ph - GAP, zFront: 0, mat: pmat, ud: udP,
          });
        }
        addHandles(pivot, synth, bTop, D, udP, { px: pivotX, py: pyc, pz: D, leaf: k });
      }
    });
  }

  /* 柜内陈设：只在 3D 里做简化实体（装饰品不进开料单、不进报价）。
   * 材质按物品主色缓存，重建柜体时不重复创建。 */
  if (!hp.decor && Array.isArray(cb.decos) && cb.decos.length) {
    const dMats = new Map();
    /* 陈设材质按类别分级：全用同一个 MeshStandard 会让电视、陶瓷花瓶、绿植
     * 看起来是同一种塑料。屏幕给一层自发光 + 清漆，家电烤漆给 clearcoat，
     * 绿植/布艺给高粗糙度。 */
    const dm = (hex, profile, texKey) => {
      const key = hex + '|' + profile + '|' + (texKey || '');
      if (dMats.has(key)) return dMats.get(key);
      let m;
      if (profile === 'screen') {
        m = new THREE.MeshPhysicalMaterial({
          color: hex, roughness: 0.12, metalness: 0.15,
          clearcoat: 1, clearcoatRoughness: 0.06,
          emissive: new THREE.Color(0x14304a), emissiveIntensity: 0.3,
        });
      } else if (profile === 'lamp') {
        m = new THREE.MeshPhysicalMaterial({
          color: hex, roughness: 0.42, metalness: 0.02,
          clearcoat: 0.4, clearcoatRoughness: 0.3,
          emissive: new THREE.Color(hex), emissiveIntensity: 0.42,
        });
      } else if (profile === 'gloss') {
        m = new THREE.MeshPhysicalMaterial({
          color: hex, roughness: 0.26, metalness: 0.1,
          clearcoat: 0.75, clearcoatRoughness: 0.16,
        });
      } else if (profile === 'metal') {
        m = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.3, metalness: 0.78 });
      } else if (profile === 'plant') {
        m = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.88, metalness: 0 });
      } else {
        m = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.64, metalness: 0.04 });
      }
      if ('envMapIntensity' in m) m.envMapIntensity = 1.05;
      /* 程序化贴图：书脊 / 屏幕 / 编织 / 布纹，Canvas 现场画，不增包体 */
      const tex = texKey ? getDecorTexture(THREE, texKey) : null;
      if (tex) { m.map = tex; m.needsUpdate = true; }
      dMats.set(key, m);
      return m;
    };
    /* 哪一类该贴哪张图（只有「表面信息比造型更重要」的才贴） */
    const texOf = (item, which) => {
      if (!item) return '';
      const id = item.id;
      if (which === 'screen') {
        return ['tv', 'monitor', 'microwave', 'oven'].includes(id) ? 'screen' : '';
      }
      if (id === 'bookRow') return 'bookRow';
      if (id === 'bookStack') return 'bookStack';
      if (id === 'basket' || id === 'laundryBin') return 'weave';
      if (id === 'tray' || id === 'box' || id === 'shoeRow') return 'fabric';
      return '';
    };
    /* 哪一类给哪种质感（c1 主体 / c2 面板或配件） */
    const profileOf = (item, shape, which) => {
      const g = item ? item.group : '';
      if (shape === 'sphere') return which === 'c1' ? 'plant' : 'gloss';
      if (g === 'floral') return 'plant';
      if (g === 'light') return which === 'c1' ? 'lamp' : 'metal';
      if (g === 'kitchen') return which === 'c1' ? 'metal' : 'gloss';
      if (g === 'appliance') return which === 'c2' ? 'screen' : 'gloss';
      if (g === 'outlet') return 'gloss';
      if (g === 'game') return which === 'c1' ? 'gloss' : 'metal';
      if (g === 'deco') return which === 'c1' ? 'gloss' : 'metal';
      return 'matte';
    };
    cb.decos.forEach((d) => {
      const item = DECOR_BY_ID[d.kind];
      const dw = Math.max(0.005, d.w * SCALE);
      const dh = Math.max(0.005, d.h * SCALE);
      const dd = Math.max(0.004, (d.d || 200) * SCALE);
      const px = (d.x + d.w / 2) * SCALE;
      const py = bTop - (d.y + d.h / 2) * SCALE;
      /* 按挂载方式决定进深：
       *   柜内 → 贴内空后沿；门板正面 → 贴柜体前脸；柜顶 → 顶面居中；
       *   地面 → 贴墙（或站在柜子前面时贴前脸）；墙面 → 贴墙。
       * dz 是用户可调的额外偏移（mm），用来把物品沿深度轴推远 / 拉近，
       * 并吸附到墙面 / 柜体表面。 */
      const mount = mountOf(cb, d);
      const zBack = decorZOf(cb, d, mount) * SCALE;   // 物品背面 Z
      const pz = zBack + dd / 2;                       // 物品中心 Z
      const udDec = { kind: 'decor', id: cb.id, decorId: d.did };
      const rot = ((Number(d.rotY) || 0) * Math.PI) / 180;   // 绕 Y 轴朝向（弧度）

      /* 旋转枢轴：pivot 放在**几何中心** (px,py,pz)，内层 inner 把坐标原点
       * 平移回去，于是下面所有 add*() 仍可沿用原先的绝对坐标公式：
       *   pivot × inner × v = R(rot) · (v − center) + center
       * 中心点不变 → screenOfDecor 投影 / raycast 拾取 / decorBounds 中心都不用改。
       * 真模型与程序化占位共用这一个枢轴，模型异步到位后旋转不会丢。 */
      const pivot = new THREE.Group();
      pivot.userData = { decorPivotId: d.did };
      pivot.position.set(px, py, pz);
      pivot.rotation.y = rot;
      const inner = new THREE.Group();
      inner.position.set(-px, -py, -pz);
      pivot.add(inner);
      g.add(pivot);
      const dg = inner;   // 本陈设所有几何的父节点

      /* 登记世界包围盒：选中 / 悬停时用它画外轮廓（带上旋转角） */
      registerDecorBounds(cb, d, px, py, pz, dw, dh, dd, rot);

      /* P1：真实 glTF 模型。已就绪 → 直接 clone 缩放复用；
       * 未就绪 → 先走程序化占位，同时排队下载，就绪后**只替换这一件**
       *（v2.3：以前每个模型就绪都 queueRebuild() 整场重建，
       *   6 个模型就是 6 次全量重建，场景一大就卡）。 */
      const realModel = getDecorModelSync(THREE, d.kind);
      if (realModel) {
        dg.add(cloneRealModel(realModel, dw, dh, dd, px, py, pz, udDec));
        return;
      }
      /* 占位件列表：模型到位后逐个撤掉，换成真模型 */
      const placeholders = [];
      if (hasDecorModel(d.kind)) {
        /* 记录待替换项，稍后模型到位时定点替换 */
        decorPending.set(d.kind, (decorPending.get(d.kind) || []).concat([
          { dg, placeholders, cb, d, dw, dh, dd, px, py, pz, udDec },
        ]));
        requestDecorModel(THREE, d.kind, (kind) => upgradeDecorModels(kind), { renderer });
      }

      const c1 = item ? item.c1 : 0xcfd6df;
      const c2 = item ? item.c2 : 0x8f9aa6;
      const shape = item ? item.shape : 'box';
      const m1 = dm(c1, profileOf(item, shape, 'c1'), texOf(item, 'body'));
      const m2 = dm(c2, profileOf(item, shape, 'c2'), texOf(item, 'screen'));

      if (shape === 'cyl') {
        /* 有真实器型就用回转体（花瓶收腰、水壶口沿、灯罩锥面），否则退回圆柱 */
        const lm = addLathe(dg, d.kind, dw, dh, dd, m1, udDec);
        if (lm) {
          lm.position.set(px, py - dh / 2, pz);
          placeholders.push(lm);
        }
        const m = addCyl(dg, Math.min(dw, dd) / 2, dh, m1, udDec);
        m.position.set(px, py, pz);
        m.castShadow = true;
        m.receiveShadow = true;
        placeholders.push(m);
      }
      if (shape === 'sphere') {
        /* 花艺 / 绿植：球冠 + 花器。THREE 里 +Y 向上，所以「底部」是 py − dh/2。 */
        const rad = Math.max(0.01, Math.min(dw, dh * 0.72, dd * 1.3) / 2);
        const potH = Math.max(0.006, dh * 0.3);
        const pot = addLathe(dg, 'pot', dw * 0.8, potH, dd * 0.8, m2, udDec);
        if (pot) pot.position.set(px, py - dh / 2, pz);
        else {
          const potc = addCyl(dg, Math.min(dw, dd) / 2 * 0.72, potH, m2, udDec);
          potc.position.set(px, py - dh / 2 + potH / 2, pz);
        }
        const m = new THREE.Mesh(new THREE.SphereGeometry(rad, 20, 14), m1);
        m.position.set(px, py - dh / 2 + potH + rad * 0.92, pz);
        m.castShadow = true;
        m.userData = udDec;
        dg.add(m);
        placeholders.push(pot, m);
      }
      const box = addBox(dg, dw, dh, dd, px, py, pz, m1, udDec);
      placeholders.push(box);
      /* tv：正面压一块深色屏，别让电视看起来像块砖 */
      if (shape === 'tv') {
        const scr = addBox(dg, dw * 0.94, dh * 0.88, 0.003, px, py, pz + dd / 2 + 0.001, m2, udDec);
        placeholders.push(scr);
      /* 电器才有「操作面板」；书堆、收纳筐这类整块的东西加面板会看成两个物体 */
      } else if (shape === 'box' && dd > 0.12 && dw > 0.12 && item && item.group === 'appliance') {
        const pan = addBox(dg, dw * 0.86, dh * 0.86, 0.004, px, py, pz + dd / 2 + 0.001, m2, udDec);
        placeholders.push(pan);
      }
    });
  }

  /* 接触阴影：落地柜在地面上压出一圈软影，视觉上才"坐得住" */
  if (cb.y + cb.h >= ctxSize().h - 2) {
    const sh = new THREE.Mesh(
      new THREE.PlaneGeometry(W * 1.55, Math.max(D * 2.4, 0.6)),
      new THREE.MeshBasicMaterial({
        map: contactShadowTexture(),
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      }),
    );
    sh.rotation.x = -Math.PI / 2;
    sh.position.set(W / 2, 0.008, D * 1.05);
    sh.renderOrder = 1;
    g.add(sh);
  }

  /* P1 / M24：柜内功能位适配的 3D 表现（水槽柜底板防水 / 烤箱背板散热槽 / 灶下通风孔 / 过管孔）。
   * 只做视觉提示，不参与拾取（raycast 置空），不改包围盒与 drops 口径。 */
  if (drops && drops.extras && drops.extras.length) {
    const extraUd = { kind: 'fixtureExtra' };
    const noPick = (m) => { if (m) m.raycast = () => {}; return m; };
    drops.hits.forEach((h) => {
      const types = drops.extras.filter((e) => e.fid === h.fx.id).map((e) => e.type);
      if (!types.length) return;
      const wIn = Math.max(0.06, Math.min(h.iw, cb.w) * SCALE);
      const cx = h.ix * SCALE + wIn / 2;
      const zIn0 = innerZ0 + 0.004;
      const zIn1 = Math.max(zIn0 + 0.05, D - inset - 0.004);
      const zMid = (zIn0 + zIn1) / 2;
      const zLen = Math.max(0.05, zIn1 - zIn0);
      if (types.includes('waterproof')) {
        noPick(addBox(g, Math.max(0.06, wIn - 0.04), 0.008, zLen, cx, botGap + t + 0.012, zMid, MAT.fx.steel, extraUd));
      }
      if (types.includes('ventSlot')) {
        const yc = bTop - (h.iy + h.ih / 2) * SCALE;
        const slotW = Math.max(0.08, wIn * 0.72);
        [-0.05, 0, 0.05].forEach((dy) => {
          noPick(addBox(g, slotW, 0.018, 0.006, cx, yc + dy, innerZ0 + 0.01, MAT.fx.dark, extraUd));
        });
      }
      if (types.includes('ventHole')) {
        const vw = Math.min(0.5, Math.max(0.2, wIn * 0.5));
        noPick(addBox(g, vw, 0.06, 0.008, cx, botGap + t * 0.5 + 0.06, Math.max(0.05, D - 0.02), MAT.fx.dark, extraUd));
      }
      if (types.includes('pipeHole')) {
        const px = Math.min(cx + wIn * 0.32, Math.max(0.08, W - 0.08));
        noPick(addBox(g, 0.1, 0.01, 0.1, Math.max(0.08, px), botGap + t + 0.01, zIn0 + 0.08, MAT.fx.dark, extraUd));
      }
    });
  }

  return g;
}

/* ---------------- 选中高亮 ---------------- */
function addOutline(cb) {
  const sel = store.selection;
  if (!sel || !sel.id || sel.id !== cb.id) return null;
  const body = bodyOf(cb);
  const W = cb.w * SCALE;
  const D = cb.d * SCALE;
  const topGap = body.top * SCALE;
  const botGap = body.bottom * SCALE;
  const bH = body.oh * SCALE;

  if (sel.type === 'cabinet') {
    const geo = new THREE.EdgesGeometry(new THREE.BoxGeometry(W + 0.02, bH + 0.02, D + 0.02));
    const line = new THREE.LineSegments(geo, MAT.outline);
    line.position.set(W / 2, botGap + bH / 2, D / 2);
    return line;
  }
  if (sel.type === 'divider') {
    const geo = new THREE.EdgesGeometry(new THREE.BoxGeometry(W + 0.02, bH + 0.02, D + 0.02));
    const line = new THREE.LineSegments(geo, MAT.outlineDiv);
    line.position.set(W / 2, botGap + bH / 2, D / 2);
    return line;
  }
  if (sel.type === 'panel') {
    const p = (cb.panels || []).find((k) => k.pid === sel.pid);
    if (!p) return null;
    const geo = new THREE.EdgesGeometry(new THREE.BoxGeometry(p.w * SCALE + 0.02, p.h * SCALE + 0.02, D + 0.02));
    const line = new THREE.LineSegments(geo, MAT.outline);
    line.position.set((p.x + p.w / 2) * SCALE, (body.bottom + body.oh) * SCALE - (p.y + p.h / 2) * SCALE, D / 2);
    return line;
  }
  if (sel.type === 'board') {
    const c = cb.cells[sel.boardIndex];
    if (!c || c.hidden) return null;
    const cw = c.w * SCALE, ch = c.h * SCALE;
    const geo = new THREE.EdgesGeometry(new THREE.BoxGeometry(cw, ch, D));
    const line = new THREE.LineSegments(geo, MAT.outline);
    line.position.set((c.x + c.w / 2) * SCALE, (cb.h - topGap) * SCALE - (c.y + c.h / 2) * SCALE, D / 2);
    return line;
  }
  return null;
}

/* =============================================================
 * 轮廓 overlay（v2.3）
 *
 * 以前的做法是在 rebuild() 里给选中的柜体/面板画一圈蓝线，
 * 代价是「每次选中都要整场重建」，而且装饰品根本没有轮廓。
 *
 * 现在把轮廓抽成独立的一层（overlay），只增删「线框」，
 * 不触发场景重建：
 *   - 选中：深蓝实线（和柜体选中一致）
 *   - 悬停：浅蓝虚线（更浅的一档）
 * 装饰品 / 面板 / 层板 / 柜体 / 预留块都能画。
 * ============================================================= */
/* 轮廓层独立于 group：重建场景时不会把它一起清掉。
 * 注意：THREE 是异步加载的，这里不能在模块顶层 new —— 延迟到 initScene 里创建。 */
let outlineRoot = null;

/* 记录每个可选对象在 3D 世界里的包围盒（中心 + 尺寸，单位 = 世界单位） */
const decorBounds = new Map();   // decorId -> {cx, cy, cz, w, h, d, rot}
const cellBounds = new Map();    // `${cabId}:${cellIndex}` -> {...}

/* v3.7：柜体本地平面 (uMM, vMM) → 墙局部坐标
 *   u = cb.x + 沿墙偏移（mm）；z = 深度（mm，正 = 墙面外，负 = 翻到墙背面之后）
 *   同时处理「柜体旋转」与「所在面 side」（反面 = 绕竖直轴转 180°：
 *   沿墙坐标镜像到同一占位区间、深度走 −z） */
function cabPlanToWall(cb, uMM, vMM) {
  const fr = cabinetPlanFrame(cb);
  const side = Number(cb.side) < 0 ? -1 : 1;
  const q = fr.place(uMM, vMM);
  const uu = side > 0 ? q.u : fr.extent.u1 - q.u;
  const twMM = maxWallTW() / SCALE;
  return {
    u: (Number(cb.x) || 0) + uu,
    z: side > 0 ? q.v : -(twMM + q.v),
    side,
    rad: fr.rad,
  };
}

/** 给装饰品登记世界包围盒（装饰品在 buildCabinet 里逐个建好时调用）
 *  M3：局部包围盒中心过墙变换 → 世界；rot = 墙角度 + 陈设朝向 */
function registerDecorBounds(cb, d, px, py, pz, dw, dh, dd, rot = 0) {
  /* px = 柜体本地沿墙坐标（mm 级世界单位），pz = 柜体本地深度；
   * v3.6：柜体可能旋转过 → 中心先过 cabinetPlanFrame */
  const { w: wwMM, h: whMM } = ctxSize();
  const ww = wwMM * SCALE;
  const wh = whMM * SCALE;
  const wid = wallIdOf(cb);
  const m = cabPlanToWall(cb, px / SCALE, pz / SCALE);
  const y0 = wh - (cb.y + cb.h) * SCALE;
  const wp = toWorld(wid, m.u * SCALE - ww / 2, y0 + py, m.z * SCALE);
  /* 存原始 w/h/d + 旋转角：轮廓线框随之旋转（贴合物体），
     快捷条锚点按旋转后的 8 个角点投影。中心点不变，拾取口径不变。 */
  decorBounds.set(d.did, {
    cx: wp.x, cy: wp.y, cz: wp.z,
    w: dw, h: dh, d: dd, rot: rot + rotOf(wid) - m.rad + (m.side < 0 ? Math.PI : 0),
  });
}

/** 单元格（面板）世界包围盒 */
function registerCellBounds(cb, c, i) {
  const body = bodyOf(cb);
  const { w: wwMM, h: whMM } = ctxSize();
  const ww = wwMM * SCALE;
  const wh = whMM * SCALE;
  const D = cb.d * SCALE;
  const x0 = cb.x * SCALE - ww / 2;
  const y0 = wh - (cb.y + cb.h) * SCALE;
  const wid = wallIdOf(cb);
  /* v3.6：面板跟着柜体一起转；v3.7：也要跟着换面 */
  const m = cabPlanToWall(cb, c.x + c.w / 2, cb.d / 2);
  /* 单元格 y 相对「柜身顶」起算，世界高度 = y0 + (底板离地 + 柜身高度) − 格内 y。
   * 曾误用 body.top（顶部留空）：带离地/留空的柜子选中框会整体下移（M26 修）。 */
  const wp = toWorld(wid, m.u * SCALE - ww / 2, y0 + (body.bottom + body.oh) * SCALE - (c.y + c.h / 2) * SCALE, m.z * SCALE);
  cellBounds.set(`${cb.id}:${i}`, {
    cx: wp.x, cy: wp.y, cz: wp.z,
    w: c.w * SCALE, h: c.h * SCALE, d: D,
    rot: rotOf(wid) - m.rad + (m.side < 0 ? Math.PI : 0),
  });
}

/** 取得某个可选对象的世界包围盒（中心 + 尺寸） */
function boundsOf(kind, id, extra) {
  if (kind === 'decor') return decorBounds.get(extra && extra.decorId) || null;
  if (kind === 'board') return cellBounds.get(`${id}:${extra && extra.boardIndex}`) || null;
  /* M26：墙体选中轮廓 / 快捷条锚点（墙身四边形包围盒，多墙下按 wallId 精确取） */
  if (kind === 'wall') {
    const wid = (extra && (extra.wallId || extra.id))
      || (store.selection && store.selection.wallId)
      || store.activeWallId
      || (store.activeWall && store.activeWall.id);
    return wid ? wallBounds.get(wid) || null : null;
  }
  /* M23：门窗洞口包围盒（选中轮廓 / 快捷条） */
  if (kind === 'opening') {
    const wid = (extra && extra.wallId) || (store.selection && store.selection.wallId) || (store.activeWall && store.activeWall.id);
    if (wid && openingBounds.has(`${wid}:${id}`)) return openingBounds.get(`${wid}:${id}`);
    for (const [k, b] of openingBounds) { if (k.endsWith(':' + id)) return b; }
    return null;
  }
  /* M19：功能位包围盒在构建时登记（世界坐标，含背面墙 π 旋转） */
  if (kind === 'fixture') {
    const wid = (extra && extra.wallId) || (store.selection && store.selection.wallId) || (store.activeWall && store.activeWall.id);
    if (wid && fixtureBounds.has(`${wid}:${id}`)) return fixtureBounds.get(`${wid}:${id}`);
    for (const [k, b] of fixtureBounds) { if (k.endsWith(':' + id)) return b; }
    return null;
  }
  const cb = store.cabinetById(id);
  const body = cb ? bodyOf(cb) : null;
  if (!cb || !body) return null;
  const { w: wwMM, h: whMM } = ctxSize();
  /* 尺寸必须取**该柜体所在墙**的，而不是活动墙的（多墙下选中非活动墙的柜体会错位） */
  const segOfCb = wallSegOf(cb);
  const ww = ((segOfCb && segOfCb.length != null ? segOfCb.length : wwMM) || 0) * SCALE;
  const wh = ((segOfCb && segOfCb.height != null ? segOfCb.height : whMM) || 0) * SCALE;
  const W = cb.w * SCALE, D = cb.d * SCALE, bH = body.oh * SCALE;
  const x0 = cb.x * SCALE - ww / 2;
  const y0 = wh - (cb.y + cb.h) * SCALE;
  const wid = wallIdOf(cb);
  /* v3.6：柜体可旋转 —— 包围盒中心过 cabinetPlanFrame，朝向也要减去柜体自转
   * v3.7：柜体可能贴在墙的另一面 → 中心过 cabPlanToWall，朝向再加 180° */
  const m0 = cabPlanToWall(cb, 0, 0);
  const rot = rotOf(wid) - m0.rad + (m0.side < 0 ? Math.PI : 0);
  if (kind === 'cabinet' || kind === 'divider') {
    const mc = cabPlanToWall(cb, cabinetPlanFrame(cb).cx, cabinetPlanFrame(cb).cy);
    const c = toWorld(wid, mc.u * SCALE - ww / 2, y0 + body.bottom * SCALE + bH / 2, mc.z * SCALE);
    return {
      cx: c.x, cy: c.y, cz: c.z,
      w: W + 0.02, h: bH + 0.02, d: D + 0.02, rot,
    };
  }
  if (kind === 'panel') {
    const p = (cb.panels || []).find((k) => k.pid === (extra && extra.pid));
    if (!p) return null;
    const mp = cabPlanToWall(cb, p.x + p.w / 2, (Number(cb.d) || 0) / 2);
    const c = toWorld(wid, mp.u * SCALE - ww / 2, y0 + (body.bottom + body.oh) * SCALE - (p.y + p.h / 2) * SCALE, mp.z * SCALE);
    return {
      cx: c.x, cy: c.y, cz: c.z,
      w: p.w * SCALE + 0.02, h: p.h * SCALE + 0.02, d: D + 0.02, rot,
    };
  }
  if (kind === 'block') {
    const b = store.blockById(id);
    if (!b) return null;
    /* 预留块可能挂在别的墙上：以它自己的 wallId 为准 */
    const bw = wallIdOf(b);
    const c = toWorld(bw, x0 + (b.w * SCALE) / 2, y0 + (b.h * SCALE) / 2, ((b.d || 600) * SCALE) / 2);
    return {
      cx: c.x, cy: c.y, cz: c.z,
      w: b.w * SCALE, h: b.h * SCALE, d: (b.d || 600) * SCALE,
      rot: rotOf(bw),
    };
  }
  return null;
}

/* 画一个包围盒线框 */
function makeOutlineBox(b, material, dashed) {
  if (!b) return null;
  const geo = new THREE.BoxGeometry(Math.max(0.01, b.w), Math.max(0.01, b.h), Math.max(0.01, b.d));
  const edges = new THREE.EdgesGeometry(geo);
  geo.dispose();
  const line = new THREE.LineSegments(edges, material);
  line.position.set(b.cx, b.cy, b.cz);
  line.rotation.y = b.rot || 0;   // 陈设朝向：选中 / 悬停框跟着模型一起转
  if (dashed) line.computeLineDistances();
  line.renderOrder = 999;
  return line;
}

/* 重建 overlay：选中（深）+ 悬停（浅） */
let outlineSel = null;
let outlineSelBox = null;
let outlineHover = null;
let hoverKey = '';

function refreshOutline() {
  if (!THREE || !outlineRoot) return;
  /* 清掉旧的 */
  [outlineSel, outlineHover].forEach((l) => {
    if (!l) return;
    outlineRoot.remove(l);
    if (l.geometry) l.geometry.dispose();
  });  outlineSel = null;
  outlineSelBox = null;
  outlineHover = null;

  const sel = store.selection;
  /* M26：选中墙体（{type:'wall'} / {type:'wall', wallId}）同样画蓝框 + 标记锚点 */
  if (sel && (sel.id || sel.type === 'wall')) {
    const b = boundsOf(sel.type, sel.id, sel);
    if (b) {
      outlineSel = makeOutlineBox(b, sel.type === 'divider' ? MAT.outlineDiv : MAT.outline, false);
      if (outlineSel) outlineRoot.add(outlineSel);
      outlineSelBox = { cx: b.cx, cy: b.cy, cz: b.cz, w: b.w, h: b.h, d: b.d, rot: b.rot || 0 };
    }
  }

  const hv = store.hover;
  const hk = hv ? `${hv.type}:${hv.id}:${hv.decorId || ''}:${hv.pid || ''}:${hv.boardIndex == null ? '' : hv.boardIndex}` : '';
  if (hk !== hoverKey) hoverKey = hk;
  /* 悬停对象与选中对象相同时不重复画 */
  const sameAsSel = hv && sel && hv.type === sel.type && hv.id === sel.id
    && (hv.decorId || null) === (sel.decorId || null)
    && (hv.pid || null) === (sel.pid || null)
    && (hv.boardIndex == null) === (sel.boardIndex == null);
  if (hv && !sameAsSel) {
    const b = boundsOf(hv.type, hv.id, hv);
    if (b) {
      outlineHover = makeOutlineBox(b, MAT.outlineHover, true);
      if (outlineHover) outlineRoot.add(outlineHover);
    }
  }
  /* M10：分格抓手跟着选中对象走（同一层 overlay，不触发场景重建） */
  refreshDivHandles();
  updateAnchor();
}

/* =============================================================
 * M10：3D 直改分格（拖层板线 / 拖中竖板线）
 *
 * 背景：v3.7 下线 2D 立面后，分格只能靠属性面板填数字 —— 这里把「直接拖」补回 3D。
 * 选中柜体时，在每条分格线（cabinetDividerSegments）的前沿画一根抓手：
 *   - 水平线（层板）→ 拖动手柄上下移动
 *   - 竖直线（中竖板）→ 拖动左右移动
 * 松手才写数据（store.dragDivider + 一次 commit），拖拽过程只移动抓手 + 半透明预览板，
 * 避免每帧整场重建。
 *
 * 坐标：柜体本地 (u = 沿柜宽, v = 进深) + 绝对高度 → 世界，
 *       与 decorWorldPos / 陈设摆放走同一套 cabPlanToWall + toWorld（旋转柜、墙背面都成立）。
 * 拖动量：把屏幕位移投影到「该轴在屏幕上的单位向量」再除以该轴的 px/mm ——
 *       斜视角下跟手，也不必往某个平面上反投影。
 * ============================================================= */
let divRoot = null;
const divHandles = [];     // { mesh, ghost, dir, pos, a, b, axis }
let divHover = null;
let divDrag = null;
let divGhost = null;      // 拖动中的半透明预览板（松手即销毁）

/** 柜体本地坐标 → 世界坐标（hAbsMM = 距地面高度 mm） */
function cabWorldAbs(cb, uMM, vMM, hAbsMM) {
  const seg = wallSegOf(cb);
  const ww = (Number(seg && seg.length) || 0) * SCALE;
  const m = cabPlanToWall(cb, uMM, vMM);
  return toWorld(seg ? seg.id : null, m.u * SCALE - ww / 2, hAbsMM * SCALE, m.z * SCALE);
}

/** 该点的三个轴向单位向量（世界）与位置 */
function cabAxes(cb, uMM, vMM, hAbsMM) {
  const p = cabWorldAbs(cb, uMM, vMM, hAbsMM);
  const u0 = cabWorldAbs(cb, uMM - 80, vMM, hAbsMM);
  const u1 = cabWorldAbs(cb, uMM + 80, vMM, hAbsMM);
  const v0 = cabWorldAbs(cb, uMM, vMM - 80, hAbsMM);
  const v1 = cabWorldAbs(cb, uMM, vMM + 80, hAbsMM);
  const dirU = new THREE.Vector3(u1.x - u0.x, u1.y - u0.y, u1.z - u0.z).normalize();
  const dirV = new THREE.Vector3(v1.x - v0.x, v1.y - v0.y, v1.z - v0.z).normalize();
  return { p: new THREE.Vector3(p.x, p.y, p.z), dirU, dirV };
}

/** 抓手朝向：X = 沿柜宽，Y = 世界竖直，Z = 进深 */
function orientDivBox(mesh, dirU) {
  const x = new THREE.Vector3(dirU.x, 0, dirU.z);
  if (x.lengthSq() < 1e-8) x.set(1, 0, 0);
  x.normalize();
  const y = new THREE.Vector3(0, 1, 0);
  const z = new THREE.Vector3().crossVectors(x, y).normalize();
  const m4 = new THREE.Matrix4().makeBasis(x, y, z);
  mesh.quaternion.setFromRotationMatrix(m4);
}

function clearDivHandles() {
  if (!divRoot) return;
  divHandles.forEach((h) => {
    divRoot.remove(h.mesh);
    if (h.mesh.geometry) h.mesh.geometry.dispose();
  });
  divHandles.length = 0;
  divHover = null;
}

/** 选中柜体时重建抓手层（不进场景 group，避免整场重建） */
function refreshDivHandles() {
  if (!THREE || !divRoot) return;
  clearDivHandles();
  const sel = store.selection;
  if (!sel || !sel.id) return;
  /* 选中柜体、面板、分格线时都显示 —— 调分格是这一层的共同目的 */
  const cb = store.cabinetById(sel.id);
  if (!cb || cb.hidden) return;

  const body = bodyOf(cb);
  const seg = wallSegOf(cb);
  const wallH = Number(seg && seg.height) || 0;
  const segs = cabinetDividerSegments(cb);
  const vFront = (Number(cb.d) || 600) + 12;      // 抓手贴在前脸外侧一点，门板也挡不住
  const tk = 0.22;                                 // 抓手厚度 22mm
  const dp = 0.34;

  const mk = (dir, pos, a, b) => {
    const lenMM = Math.max(30, b - a);
    const isH = dir === 'h';
    const hAbs = wallH - (Number(cb.y) || 0) - body.top - (isH ? pos : (a + b) / 2);
    const uMM = isH ? (a + b) / 2 : pos;
    /* 横竖两条线在「交叉点」处中心重合 → 竖线抓手再往外 10mm，
     * 交叉处点下去稳定拿到竖线；横线沿长度方向点即可，不会互相抢。 */
    const axes = cabAxes(cb, uMM, vFront + (isH ? 0 : 10), hAbs);
    /* 抓手几何：h = 沿柜宽的一根横条；v = 竖直的一根竖条 */
    const gw = (isH ? lenMM * SCALE : tk);
    const gh = (isH ? tk : lenMM * SCALE);
    const geo = new THREE.BoxGeometry(Math.max(0.04, gw), Math.max(0.04, gh), dp);
    const mesh = new THREE.Mesh(geo, MAT.divHandle);
    mesh.position.copy(axes.p);
    orientDivBox(mesh, axes.dirU);
    mesh.renderOrder = 990;
    mesh.userData = {
      kind: 'divHandle', id: cb.id, dir, pos, segA: a, segB: b,
    };
    divRoot.add(mesh);
    const item = { mesh, dir, pos, a, b, cbId: cb.id, axes, lenMM };
    divHandles.push(item);
    return item;
  };

  segs.h.forEach((s) => mk('h', s.pos, s.a, s.b));
  segs.v.forEach((s) => mk('v', s.pos, s.a, s.b));
}

/** 相邻两条线太近时优先取离光标近的（靠 raycaster 的最近命中即可） */
function pickDiv(e) {
  if (!THREE || !divRoot || !divRoot.children.length) return null;
  const rc = raycaster();
  if (!rc) return null;
  const p = ndcFromEvent(e);
  rc.setFromCamera(new THREE.Vector2(p.x, p.y), camera);
  const hits = rc.intersectObjects(divRoot.children, false);
  for (const h of hits) {
    const u = h.object.userData;
    if (u && u.kind === 'divHandle') return { ...u, object: h.object, point: h.point };
  }
  return null;
}

/** 悬停高亮：返回 true 表示命中了抓手（调用方据此改光标并跳过普通 hover） */
function setDivHover(hit) {
  const key = hit ? `${hit.id}:${hit.dir}:${hit.pos}` : '';
  const old = divHover ? `${divHover.id}:${divHover.dir}:${divHover.pos}` : '';
  if (key === old && !hit) return false;
  divHandles.forEach((h) => { h.mesh.material = MAT.divHandle; });
  divHover = hit ? { id: hit.id, dir: hit.dir, pos: hit.pos } : null;
  if (hit && hit.object) hit.object.material = MAT.divHandleHot;
  return !!hit;
}

/** 屏幕位移 → 轴向 mm：先把轴向单位长度投影到屏幕求 px/mm，再投影光标位移 */
function divDragAxis(cb, item, hAbs) {
  const isH = item.dir === 'h';
  const uMM = isH ? (item.a + item.b) / 2 : item.pos;
  const vFront = (Number(cb.d) || 600) + 12;
  const a0 = cabWorldAbs(cb, uMM, vFront, hAbs);
  /* 轴向：h 线沿世界竖直；v 线沿柜宽 */
  const a1 = isH
    ? { x: a0.x, y: a0.y + 0.1, z: a0.z }
    : cabWorldAbs(cb, uMM + 10, vFront, hAbs);
  const p0 = screenOf(a0);
  const p1 = screenOf(a1);
  let dx = p1.x - p0.x;
  let dy = p1.y - p0.y;
  const len = Math.hypot(dx, dy) || 1;
  const mmPerPx = 10 / len;      // 10mm 对应多少像素
  return { ux: dx / len, uy: dy / len, mmPerPx, p0 };
}

function screenOf(o) {
  const el = renderer.domElement;
  const W = el.clientWidth || 1;
  const H = el.clientHeight || 1;
  const v = new THREE.Vector3(o.x, o.y, o.z).project(camera);
  return { x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H };
}

function startDivDrag(e, hit) {
  const cb = store.cabinetById(hit.id);
  if (!cb) return;
  const body = bodyOf(cb);
  const seg = wallSegOf(cb);
  const wallH = Number(seg && seg.height) || 0;
  const hAbs = wallH - (Number(cb.y) || 0) - body.top - (hit.dir === 'h' ? hit.pos : (hit.segA + hit.segB) / 2);
  const item = divHandles.find((h) => h.mesh === hit.object) || {
    dir: hit.dir, pos: hit.pos, a: hit.segA, b: hit.segB, mesh: hit.object,
  };
  const axis = divDragAxis(cb, item, hAbs);
  store.setSelection({ type: 'divider', id: cb.id, dir: hit.dir, pos: hit.pos });
  divDrag = {
    id: cb.id, dir: hit.dir, orig: hit.pos, cur: hit.pos,
    a: hit.segA, b: hit.segB,
    px: e.clientX, py: e.clientY,
    ux: axis.ux, uy: axis.uy, mmPerPx: axis.mmPerPx,
    item, hAbs, moved: false,
  };
  renderer.domElement.style.cursor = hit.dir === 'h' ? 'ns-resize' : 'ew-resize';
}

function moveDivDrag(e) {
  const d = divDrag;
  const cb = store.cabinetById(d.id);
  if (!cb) return;
  const along = ((e.clientX - d.px) * d.ux + (e.clientY - d.py) * d.uy) * d.mmPerPx;
  /* 屏幕轴向 = 「竖直向上」/「沿柜宽正方向」，都要换算成 cell 坐标的增量 */
  const delta = d.dir === 'h' ? -along : along;
  const want = Math.round(d.orig + delta);
  d.cur = want;
  d.moved = Math.abs(want - d.orig) >= 1;
  /* M20：右栏「位置」读数实时跟随（只改选区显示值，柜体数据仍松手才写） */
  store.previewDividerPos(d.id, want);
  /* 只移动抓手（真实层板数据松手才改），并给一块半透明预览板 */
  const body = bodyOf(cb);
  const seg = wallSegOf(cb);
  const wallH = Number(seg && seg.height) || 0;
  const isH = d.dir === 'h';
  const hAbs = wallH - (Number(cb.y) || 0) - body.top - (isH ? want : (d.a + d.b) / 2);
  const uMM = isH ? (d.a + d.b) / 2 : want;
  const vFront = (Number(cb.d) || 600) + 12;
  const axes = cabAxes(cb, uMM, vFront, hAbs);
  if (d.item && d.item.mesh) {
    d.item.mesh.position.copy(axes.p);
    orientDivBox(d.item.mesh, axes.dirU);
  }
  if (!divGhost) {
    const geoH = new THREE.BoxGeometry(
      Math.max(0.04, isH ? Math.max(30, d.b - d.a) * SCALE : 0.18),
      Math.max(0.04, isH ? 0.18 : Math.max(30, d.b - d.a) * SCALE),
      Math.max(0.1, (Number(cb.d) || 600) * SCALE),
    );
    divGhost = new THREE.Mesh(geoH, MAT.divGhost);
    divGhost.renderOrder = 985;
    divRoot.add(divGhost);
  }
  divGhost.position.copy(axes.p);
  divGhost.position.addScaledVector(axes.dirV, -(Number(cb.d) || 600) * SCALE / 2);
  orientDivBox(divGhost, axes.dirU);
  divGhost.visible = true;
}

function endDivDrag() {
  const d = divDrag;
  divDrag = null;
  if (divGhost) { divRoot.remove(divGhost); if (divGhost.geometry) divGhost.geometry.dispose(); divGhost = null; }
  if (!d) return;
  if (d.moved && d.cur !== d.orig) {
    store.commit();
    const np = store.dragDivider(d.id, d.dir, d.orig, d.cur - d.orig);
    if (np !== d.orig) {
      store.setSelection({ type: 'divider', id: d.id, dir: d.dir, pos: np });
      queueRebuild();
    }
  }
  if (renderer) renderer.domElement.style.cursor = 'grab';
}


/* =============================================================
 * 把「当前选中的对象」的世界包围盒投影到屏幕坐标，
 * 给快捷操作条用（3D 模式下工具条要贴着对象，而不是贴在画布右上角）。
 *
 * 输出是画布容器内的相对像素坐标：{ left, top, right, bottom }。
 * ============================================================= */
const _projBox = { l: 0, t: 0, r: 0, b: 0 };
function updateAnchor() {
  if (!renderer || !camera || !container.value) return;
  const sel = store.selection;
  let b = null;
  if (sel && (sel.id || sel.type === 'wall')) b = boundsOf(sel.type, sel.id, sel);
  if (!b) { setThreeAnchor(null); return; }

  const el = renderer.domElement;
  const W = el.clientWidth || 1, H = el.clientHeight || 1;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const v = new THREE.Vector3();
  /* 陈设旋转后，包围盒 8 个角点要按同一个 Y 轴旋转矩阵变换再投影，
     否则 3D 快捷条会停在物件「没转之前」的位置上。 */
  const r = b.rot || 0, cs = Math.cos(r), sn = Math.sin(r);
  for (let i = 0; i < 8; i++) {
    const ox = (i & 1 ? b.w / 2 : -b.w / 2);
    const oz = (i & 4 ? b.d / 2 : -b.d / 2);
    v.set(
      b.cx + ox * cs + oz * sn,
      b.cy + (i & 2 ? b.h / 2 : -b.h / 2),
      b.cz - ox * sn + oz * cs,
    );
    v.project(camera);
    const sx = (v.x + 1) / 2 * W;
    const sy = (1 - v.y) / 2 * H;
    if (sx < minX) minX = sx;
    if (sx > maxX) maxX = sx;
    if (sy < minY) minY = sy;
    if (sy > maxY) maxY = sy;
  }
  /* 相机在对象背后时 project 会翻转，这里做个合理性裁剪 */
  if (!isFinite(minX) || !isFinite(maxX) || maxX < minX || maxY < minY) {
    setThreeAnchor(null);
    return;
  }
  _projBox.l = minX; _projBox.t = minY; _projBox.r = maxX; _projBox.b = maxY;
  setThreeAnchor({
    left: minX, top: minY, right: maxX, bottom: maxY,
    width: maxX - minX, height: maxY - minY,
    /* 容器坐标 → 页面坐标（CtxToolbar 用 page 坐标更稳） */
    pageLeft: el.getBoundingClientRect().left + minX,
    pageTop: el.getBoundingClientRect().top + minY,
    pageRight: el.getBoundingClientRect().left + maxX,
    pageBottom: el.getBoundingClientRect().top + maxY,
  });
}

/* ---------------- 场景重建 ---------------- */
let rebuildCount = 0;   // 调试：重建次数（排查「数据变了但 3D 没动」）
function rebuild() {
  if (!THREE || !group) return;
  rebuildQueued = false;
  if (rebuildRaf) { cancelAnimationFrame(rebuildRaf); rebuildRaf = 0; }
  if (rebuildTimer) { clearTimeout(rebuildTimer); rebuildTimer = 0; }
  rebuildCount++;
  clearGroup();
  ensureStaticMats();
  /* 旧占位项指向的是上一帧已被 clearGroup 摘掉的对象；
     不清空会随每次重建累积（旋转拖动时尤其明显）。 */
  decorPending.clear();
  /* 包围盒登记表每次重建都清空（装饰品 / 单元格尺寸可能变了） */
  decorBounds.clear();
  cellBounds.clear();
  fixtureBounds.clear();
  openingBounds.clear();

  const room = store.room;
  const walls = roomWalls();
  const single = walls.length <= 1;
  const anchor = roomAnchor(walls);
  wallFrames.clear();
  wallSolidMap.clear();
  wallBounds.clear();

  /* 单墙：沿用 M2 的取景/地面口径（像素级等价，既有回归零破坏） */
  const wall0 = walls[0] || { length: (room && room.w) || 0, height: (room && room.h) || 0 };
  const ww0 = (Number(wall0.length) || 0) * SCALE;
  const wh0 = (Number(wall0.height) || 0) * SCALE;

  /* 地面：单墙按墙尺寸铺；多墙按整个空间包围盒铺 */
  const sp = single ? null : spaceBounds(walls, { maxDepth: 6, wallT: maxWallTW() });
  const floorSize = single
    ? Math.max(ww0, wh0) * 2.2
    : Math.max(sp.size.x, sp.size.z, sp.size.y) * 1.8 + 4;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(floorSize, floorSize), MAT.floor);
  floor.rotation.x = -Math.PI / 2;
  if (single) floor.position.set(0, 0, floorSize / 2 - WALL_T);
  else floor.position.set(sp.center.x, 0, sp.center.z);
  floor.userData = { kind: 'floor' };
  floor.receiveShadow = true;
  group.add(floor);

  /* 逐墙构建：墙 group（绕 Y 旋转 -angle + 平移）→ 墙 / 预留块 / 柜体都挂进去 */
  let maxDepth = 0;
  const roomCabs = (room && room.cabinets) || [];
  const roomBlocks = (room && room.blocks) || [];
  const firstId = walls[0] ? walls[0].id : null;
  /* v3.9 / M11 / M12：墙身端头几何
   * 3D 墙身单侧压在中线一侧（d ∈ [0, t]），端头没越过宿主中线就会漏真缝；
   * 斜墙又必须**沿宿主外表面斜切**（方头端面在斜角下必然一边漏缝一边凸出）。
   * 统一由 wallJoinSolids 给出每面墙的平面四边形。 */
  const wallSolids = wallJoinSolids(walls);
  wallSolids.forEach((v, k) => wallSolidMap.set(k, v));
  walls.forEach((seg) => {
    const ww = (Number(seg.length) || 0) * SCALE;
    const wh = (Number(seg.height) || 0) * SCALE;
    const fr = wallFrame(seg, anchor);
    const wg = new THREE.Group();
    wg.position.set(fr.tx, 0, fr.tz);
    wg.rotation.y = fr.rad;
    wg.updateMatrix();
    wg.userData = { kind: 'wallGroup', wallId: seg.id, angle: Number(seg.angle) || 0 };
    group.add(wg);
    wallFrames.set(seg.id, { frame: fr, seg, ww, wh, group: wg });

    /* 实体墙面：**长度 = 墙段真实长度、厚度 = 墙厚**（M4 修正）。
     * 背面在 z<0、正面贴 z=0：墙身整个在「室内面」之后，柜体背板贴 z=0。
     * 早先两端各外扩 150mm，会让 3D 墙比 2D 长 300mm（用户实测反馈 #4）。
     *
     * v3.9（用户实测）：墙身整个在中心线一侧（z ∈ [-t, 0]），L 角两面墙的墙身
     * 各在「背离自己室内侧」的方向，角部会空出一个 t×t 的方块 → 看起来是两块端面
     * 错开一条缝。现在每个接头端再把墙身**向外延展「宿主墙厚」**，正好穿到相邻墙的
     * 外表面 —— 一面墙的端头整个贴在另一面墙的侧面上，角部实体闭合。 */
    const wallTW = Math.max(0.2, (Number(seg.thickness) || 120) * SCALE);
    const solid = wallSolids.get(seg.id);
    const quad = solid ? solid.quad : [[-ww / SCALE / 2, 0], [ww / SCALE / 2, 0], [ww / SCALE / 2, wallTW / SCALE], [-ww / SCALE / 2, wallTW / SCALE]];
    const sVals = quad.map((q) => q[0]);
    const dVals = quad.map((q) => q[1]);
    const lenMM = Math.round(Math.max(...sVals) - Math.min(...sVals));
    /* M26：墙身世界包围盒（取实际墙身四边形：含接头外延 / 斜接），选中轮廓与快捷条锚点共用 */
    {
      const s0 = Math.min(...sVals), s1 = Math.max(...sVals);
      const d0 = Math.min(...dVals), d1 = Math.max(...dVals);
      const wc = localToWorld(fr, ((s0 + s1) / 2) * SCALE, wh / 2, -((d0 + d1) / 2) * SCALE);
      wallBounds.set(seg.id, {
        cx: wc.x, cy: wc.y, cz: wc.z,
        w: Math.max(0.05, (s1 - s0) * SCALE),
        h: Math.max(0.05, wh),
        d: Math.max(0.05, (d1 - d0) * SCALE),
        rot: fr.rad,
      });
    }
    if (store.showWall3d) {
      /* M18：门窗洞口 → openingPieces 把墙身拆成若干实心块（门楣 / 窗台 / 窗楣 / 墙垛），
       * 靠墙端的整高块仍用裁剪后的 quad 挤出 → 斜接端头照旧闭合。
       * 没有洞口时就返回一块原 quad，几何与 M11/M12 完全一致。 */
      const wallOps = Array.isArray(seg.openings) ? seg.openings : [];
      const pieces = openingPieces(seg, quad);
      pieces.forEach((pc, pi) => {
        const pm = addWallPrism(wg, pc.quad, wallTW, Math.max(0.002, (pc.y1 - pc.y0) * SCALE), MAT.wall, {
          kind: 'wall', wallId: seg.id, len3d: lenMM, thick3d: Math.round(wallTW / SCALE),
          piece: pi, pieces: pieces.length,
        }, pc.y0 * SCALE);
        const wallEdge = new THREE.LineSegments(new THREE.EdgesGeometry(pm.geometry, 25), MAT.axis);
        wallEdge.position.y = pc.y0 * SCALE;
        wallEdge.userData = { kind: 'wall', wallId: seg.id };
        wg.add(wallEdge);
      });
      if (wallOps.length) {
        wallOps.forEach((rawOp) => addOpeningTrim(wg, seg, clampOpening(seg, rawOp), wallTW));
      }
    }

    /* 墙脚基准线 */
    const axisLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-ww / 2, 0.002, 0.002),
        new THREE.Vector3(ww / 2, 0.002, 0.002),
      ]),
      MAT.axis,
    );
    wg.add(axisLine);

    /* 构建上下文切到这面墙：buildCabinet 内部按局部坐标算 */
    buildSeg = seg;

    roomBlocks.filter((b) => (b.wallId || firstId) === seg.id).forEach((b) => {
      if (b.hidden) return;
      const bw = b.w * SCALE, bh = b.h * SCALE, bd = (b.d || 600) * SCALE;
      const x0 = b.x * SCALE - ww / 2;
      const y0 = wh - (b.y + b.h) * SCALE;
      const mesh = addBox(wg, bw, bh, bd, x0 + bw / 2, y0 + bh / 2, bd / 2, MAT.block, { kind: 'block', id: b.id, wallId: seg.id });
      const isSel = store.selection && store.selection.type === 'block' && store.selection.id === b.id;
      const edge = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(bw, bh, bd)),
        isSel ? MAT.blockEdgeSel : MAT.blockEdge,
      );
      edge.position.copy(mesh.position);
      edge.userData = { kind: 'block', id: b.id, wallId: seg.id };
      wg.add(edge);
    });

    /* 柜体：背板贴墙（z=0），向 +Z 延伸深度。
     * v3.6 柜体旋转：外层 holder 放在「旋转中心」并绕 Y 转 −rotation，
     * 内层把原点平移到柜体本地 (0,0) —— 柜体内部所有几何公式一字不用改。 */
    roomCabs.filter((cb) => (cb.wallId || firstId) === seg.id).forEach((cb) => {
      if (cb.hidden) return;
      const g = buildCabinet(cb);
      const fr = cabinetPlanFrame(cb);
      const side = Number(cb.side) < 0 ? -1 : 1;
      const x0 = cb.x * SCALE - ww / 2;
      const y0 = wh - (cb.y + cb.h) * SCALE;
      g.position.set(-fr.cx * SCALE, 0, -fr.cy * SCALE);
      /* 旋转中心（+侧口径）→ 反面镜像到同一条沿墙占位区间 */
      const ctr = fr.place(fr.cx, fr.cy);
      const cU = side > 0 ? ctr.u : fr.extent.u1 - ctr.u;
      const tw = Math.max(0.2, (Number(seg.thickness) || 120) * SCALE);
      const holder = new THREE.Group();
      holder.position.set(
        x0 + cU * SCALE,
        y0,
        side > 0 ? ctr.v * SCALE : -tw - ctr.v * SCALE,
      );
      /* 反面 = 再绕 Y 转 180°（整块掉头），门/内部陈设跟着转，不镜像 */
      holder.rotation.y = side > 0 ? -fr.rad : Math.PI - fr.rad;
      holder.userData = { kind: 'cabinetHolder', id: cb.id, wallId: seg.id };
      g.userData = { kind: 'cabinet', id: cb.id, wallId: seg.id };
      holder.add(g);
      wg.add(holder);
      const e = fr.extent;
      /* 深度取景要按旋转后的实际进深（90° 时柜深会变成柜宽） */
      maxDepth = Math.max(maxDepth, Math.max(cb.d, e.v1) * SCALE);
    });

    /* M19：台面（带孔挤出）+ 功能位简模，挂墙 group、不进柜体 holder */
    buildCounterAndFixtures(seg, wg, ww, wh, roomCabs);

    buildSeg = null;
  });

  /* 主光跟随场景中心，保证阴影范围罩住柜体 */
  const lightT = single
    ? { x: 0, y: wh0 / 2, z: Math.min(maxDepth, 8) / 2 }
    : { x: sp.center.x, y: sp.center.y, z: sp.center.z };
  if (scene && scene.children) {
    scene.children.forEach((o) => {
      if (o.isDirectionalLight && o.target) {
        o.target.position.set(lightT.x, lightT.y, lightT.z);
        o.target.updateMatrixWorld();
      }
    });
  }
  maxDepthRef = Math.max(maxDepth, 0.6);
  /* 重建后门扇是新的 pivot，把当前开合角度补上 */
  applyDoorAngle(doorCur);
  /* 重建后包围盒变了，轮廓要重画 */
  refreshOutline();
  /* 墙数变了（L/U 型加墙 / 删墙）→ 重新按整个空间取景；
   * 只是拖柜/改尺寸时不动相机，免得把用户已经转好的视角拽回去。 */
  if (wallCountRef !== walls.length) {
    wallCountRef = walls.length;
    if (camera) frameScene();
  }
}

let wallCountRef = -1;

let maxDepthRef = 0.6;

/* =============================================================
 * M19 / T3：台面（带孔）+ 功能位简模
 *
 * 台面由 core/fixtures.js 的 counterRuns 实时从地柜派生，开孔由 fixtureCutouts 派生；
 * 3D 用 THREE.Shape.holes + ExtrudeGeometry 一次挤出带孔板，**不需要 CSG、不加 GLB**。
 * 墙背面（side=-1）用 holder 绕 Y 转 π + 平移 −墙厚，内部几何一律按 +侧局部坐标写。
 * 所有几何 userData.kind='fixture'|'counter'，拾取与轮廓走既有链路。
 * ============================================================= */
const fixtureBounds = new Map();   // `${wallId}:${fxId}` -> 世界包围盒
const openingBounds = new Map();   // `${wallId}:${opId}` -> 世界包围盒（选中轮廓 / 快捷条锚点）

function roundedRectShape(path, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, Math.min(w, h) / 2));
  path.moveTo(x + rr, y);
  path.lineTo(x + w - rr, y);
  if (rr) path.quadraticCurveTo(x + w, y, x + w, y + rr); else path.lineTo(x + w, y);
  path.lineTo(x + w, y + h - rr);
  if (rr) path.quadraticCurveTo(x + w, y + h, x + w - rr, y + h); else path.lineTo(x + w, y + h);
  path.lineTo(x + rr, y + h);
  if (rr) path.quadraticCurveTo(x, y + h, x, y + h - rr); else path.lineTo(x, y + h);
  path.lineTo(x, y + rr);
  if (rr) path.quadraticCurveTo(x, y, x + rr, y); else path.lineTo(x, y);
  return path;
}

/** 墙段局部 x（点坐标，中心由调用方加半宽）；背面镜像 */
function fxLocalX(seg, side, ww, xmm) {
  return side > 0 ? xmm * SCALE - ww / 2 : ww / 2 - xmm * SCALE;
}

function fxHolder(wg, side, tw) {
  if (side > 0) return wg;
  const h = new THREE.Group();
  h.rotation.y = Math.PI;
  h.position.z = -tw;
  wg.add(h);
  return h;
}

/** 台面外轮廓：只在「前口」两角做圆角（贴墙侧保持直角，与墙边贴合） */
function roundedFrontShape(path, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, Math.min(w, h) / 2));
  path.moveTo(x, y);
  path.lineTo(x + w, y);
  path.lineTo(x + w, y + h - rr);
  if (rr) path.quadraticCurveTo(x + w, y + h, x + w - rr, y + h); else path.lineTo(x + w, y + h);
  path.lineTo(x + rr, y + h);
  if (rr) path.quadraticCurveTo(x, y + h, x, y + h - rr); else path.lineTo(x, y + h);
  path.lineTo(x, y);
  return path;
}

function addCounterRun(holder, seg, run, c, cuts, ww, wh, side) {
  const xa0 = fxLocalX(seg, side, ww, run.x1);
  const xb0 = fxLocalX(seg, side, ww, run.x2);
  const xa = Math.min(xa0, xb0);
  const xb = Math.max(xa0, xb0);
  const D = run.depth * SCALE;
  const T = c.thick * SCALE;
  const shape = roundedFrontShape(new THREE.Shape(), xa, -D, xb - xa, D, (Number(c.cornerR) > 0 ? Number(c.cornerR) * SCALE : 0.04));
  let holeCount = 0;
  cuts.forEach((cut) => {
    if (cut.side !== side) return;
    if (cut.x < run.x1 - 1 || cut.x + cut.w > run.x2 + 1) return;
    if (cut.shape === 'circle') {
      /* P1：圆形手挖孔（自留盆/自留灶圆孔）—— 直接往 Shape.holes 里塞圆路径 */
      const cx0 = fxLocalX(seg, side, ww, cut.x + cut.w / 2);
      const cy0 = -(cut.y + cut.h / 2) * SCALE;
      const rad = Math.max(0.01, (Math.min(cut.w, cut.h) / 2) * SCALE);
      const p = new THREE.Path();
      p.absarc(cx0, cy0, rad, 0, Math.PI * 2, true);
      shape.holes.push(p);
      holeCount++;
      return;
    }
    const hx0 = fxLocalX(seg, side, ww, cut.x);
    const hx1 = fxLocalX(seg, side, ww, cut.x + cut.w);
    const hx = Math.min(hx0, hx1);
    const hy = -(cut.y + cut.h) * SCALE;
    const p = roundedRectShape(new THREE.Path(), hx, hy, cut.w * SCALE, cut.h * SCALE, cut.r * SCALE);
    shape.holes.push(p);
    holeCount++;
  });
  const geo = new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false, steps: 1, curveSegments: 6 });
  /* Extrude 沿 +Z → 绕 X 转 −90° 躺平：(x,y,z) → (x, z, −y)；shape 的 y=−进深 → 世界 z=进深 */
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, MAT.counter);
  const yBottom = wh - run.baseY * SCALE;
  mesh.position.y = yBottom;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData = { kind: 'counter', wallId: seg.id, run: run.x1, holes: holeCount, len3d: Math.round(run.x2 - run.x1) };
  holder.add(mesh);
  const edge = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 28), MAT.counterEdge);
  edge.position.y = yBottom;
  edge.userData = { kind: 'counter', wallId: seg.id };
  holder.add(edge);
  /* 后挡水（贴墙）/ 前挡水（贴前沿） */
  const yTop = wh - run.topY * SCALE;
  if (c.back > 0) {
    const bh = c.back * SCALE;
    addBox(holder, xb - xa, bh, 0.18, (xa + xb) / 2, yTop + bh / 2, 0.09, MAT.counter,
      { kind: 'counter', wallId: seg.id, part: 'back' });
  }
  if (c.front > 0) {
    const fh = c.front * SCALE;
    addBox(holder, xb - xa, fh, 0.18, (xa + xb) / 2, yTop + fh / 2, D - 0.09, MAT.counter,
      { kind: 'counter', wallId: seg.id, part: 'front' });
  }
}

function registerFixtureBounds(seg, fx, side, tw, box) {
  const lx = side > 0 ? box.cx : -box.cx;
  const lz = side > 0 ? box.cz : -tw - box.cz;
  const p = toWorld(seg.id, lx, box.cy, lz);
  fixtureBounds.set(`${seg.id}:${fx.id}`, {
    cx: p.x, cy: p.y, cz: p.z,
    w: box.w, h: box.h, d: box.d,
    rot: rotOf(seg.id) + (side < 0 ? Math.PI : 0),
  });
}

/** 一个功能位的程序化简模（按目录 glyph 分类，零外部模型） */
function addFixtureModel(holder, seg, fx, c, ww, wh, side, tw, runDepth) {
  const sp = fixtureSpec(fx);
  const ud = { kind: 'fixture', id: fx.id, wallId: seg.id, fxKind: fx.kind };
  const W = fx.w * SCALE;
  const H = (sp.install === 'counter' ? (sp.body ? sp.body.h : 200) : Math.max(sp.panel.h, fx.h)) * SCALE;
  const D = Math.min((sp.body ? sp.body.d : 550) * SCALE, runDepth * SCALE);
  const cx = fxLocalX(seg, side, ww, fx.x + fx.w / 2);
  const cy = sp.install === 'counter'
    ? wh - fx.y * SCALE
    : wh - (fx.y + fx.h / 2) * SCALE;
  const cz = sp.install === 'counter' ? Math.min(D / 2, runDepth * SCALE / 2) : D / 2;
  const F = MAT.fx;
  const box = { cx, cy, cz, w: W, h: Math.max(0.08, H), d: Math.max(0.08, D) };

  switch (sp.glyph) {
    case 'sink':
    case 'basin': {
      /* 不锈钢盆：外沿 + 深色内凹 + 立柱龙头 */
      addBox(holder, W, 0.1, D, cx, cy - 0.06, cz, F.steel, ud);
      addBox(holder, W * 0.86, 0.16, D * 0.8, cx, cy - 0.22, cz, F.dark, ud);
      addBox(holder, W * 0.84, 0.04, D * 0.78, cx, cy - 0.3, cz, F.steel, ud);
      addBox(holder, 0.12, 0.5, 0.12, cx - W * 0.35, cy + 0.22, cz - D * 0.36, F.trim, ud);
      addBox(holder, 0.36, 0.1, 0.12, cx - W * 0.35 + 0.14, cy + 0.44, cz - D * 0.36, F.trim, ud);
      break;
    }
    case 'hob': {
      /* 黑色玻璃灶面 + 两个燃烧器圈 */
      addBox(holder, W, 0.06, D, cx, cy + 0.035, cz, F.glass, ud);
      [-0.23, 0.23].forEach((k) => {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(Math.min(0.42, W * 0.11), 0.035, 6, 20), F.trim);
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(cx + W * k, cy + 0.08, cz);
        ring.userData = ud;
        holder.add(ring);
      });
      break;
    }
    case 'hood':
    case 'hoodSide': {
      addBox(holder, W, H * 0.38, D, cx, cy - H * 0.18, cz, F.steel, ud);
      addBox(holder, W * 0.32, H * 0.5, D * 0.5, cx, cy + H * 0.26, cz - D * 0.2, F.steel, ud);
      addBox(holder, W, 0.05, D * 0.9, cx, cy - H * 0.38, cz, F.dark, ud);
      break;
    }
    case 'washer':
    case 'dryer': {
      addBox(holder, W, H, D, cx, cy, cz, F.white, ud);
      const door = new THREE.Mesh(new THREE.CylinderGeometry(Math.min(W, H) * 0.3, Math.min(W, H) * 0.3, 0.05, 24), F.glass);
      door.rotation.x = Math.PI / 2;
      door.position.set(cx, cy, cz + D / 2 + 0.03);
      door.userData = ud;
      holder.add(door);
      addBox(holder, W * 0.5, 0.08, 0.06, cx, cy + H * 0.38, cz + D / 2 + 0.03, F.trim, ud);
      break;
    }
    case 'fridge': {
      const mat = fx.front === 'panel' ? F.panel : F.white;
      addBox(holder, W, H, D, cx, cy, cz, mat, ud);
      addBox(holder, 0.025, H * 0.92, 0.03, cx, cy, cz + D / 2 + 0.02, F.trim, ud);
      addBox(holder, 0.06, H * 0.18, 0.08, cx + W * 0.38, cy + H * 0.12, cz + D / 2 + 0.04, F.trim, ud);
      addBox(holder, 0.06, H * 0.18, 0.08, cx + W * 0.38, cy - H * 0.2, cz + D / 2 + 0.04, F.trim, ud);
      break;
    }
    case 'dishwasher':
    case 'sterilizer':
    case 'microwave':
    case 'oven':
    default: {
      const frontMat = fx.front === 'panel' ? F.panel : (sp.glyph === 'oven' || sp.glyph === 'microwave' ? F.glass : F.dark);
      addBox(holder, W, H, D, cx, cy, cz, F.white, ud);
      addBox(holder, W * 0.96, H * 0.9, 0.06, cx, cy, cz + D / 2 + 0.035, frontMat, ud);
      addBox(holder, W * 0.5, 0.07, 0.08, cx, cy + H * 0.36, cz + D / 2 + 0.08, F.trim, ud);
      break;
    }
  }
  registerFixtureBounds(seg, fx, side, tw, box);
}

/** 一面墙的台面 + 全部功能位（在 rebuild 的 walls.forEach 里调用） */
function buildCounterAndFixtures(seg, wg, ww, wh, roomCabs) {
  const c = normalizeCounter(seg.counter);
  const tw = Math.max(0.2, (Number(seg.thickness) || 120) * SCALE);
  const cuts = fixtureCutouts(seg, roomCabs);
  const fxs = Array.isArray(seg.fixtures) ? seg.fixtures : [];
  const sides = [...new Set([1, ...fxs.map((f) => (Number(f.side) < 0 ? -1 : 1))])];
  sides.forEach((side) => {
    const holder = fxHolder(wg, side, tw);
    const runs = c.on ? counterRuns(seg, roomCabs, side) : [];
    runs.forEach((run) => addCounterRun(holder, seg, run, c, cuts, ww, wh, side));
    fxs.filter((f) => (Number(f.side) < 0 ? -1 : 1) === side).forEach((fx) => {
      const run = runs.find((r) => fx.x + fx.w / 2 >= r.x1 && fx.x + fx.w / 2 <= r.x2);
      addFixtureModel(holder, seg, fx, c, ww, wh, side, tw, run ? run.depth : 620);
    });
  });
}

/* 把相机对准内容（只在初始化 / 切换画布 / 重置视角时调用） */
function frameScene() {
  if (!camera) return;
  const r = store.room;
  const walls = roomWalls();
  if (walls.length <= 1) {
    /* 单墙：沿用原口径 */
    const wall = walls[0] || { length: (r && r.w) || 0, height: (r && r.h) || 0 };
    const ww = (Number(wall.length) || 0) * SCALE, wh = (Number(wall.height) || 0) * SCALE;
    SCALE_TARGET.x = 0;
    SCALE_TARGET.y = wh / 2;
    SCALE_TARGET.z = Math.min(maxDepthRef, 8) / 2;
    view.dist = fitDistance(ww, wh, maxDepthRef);
    updateCamera();
    return;
  }
  /* 多墙：按整个空间的包围盒取景（L/U 型自动全景居中） */
  const b = spaceBounds(walls, { maxDepth: Math.min(maxDepthRef, 8), wallT: maxWallTW() });
  SCALE_TARGET.x = b.center.x;
  SCALE_TARGET.y = Math.max(b.size.y / 2, b.center.y);
  SCALE_TARGET.z = b.center.z;
  /* 方位角对准「房间内侧」：否则实体墙会挡住另一面墙上的柜子 */
  const n = inwardNormal(walls);
  if (Math.hypot(n.x, n.z) > 1e-6) view.theta = Math.atan2(n.x, n.z);
  view.dist = fitDistance(b.size.x, b.size.y, Math.max(b.size.z, maxDepthRef)) * 1.06;
  updateCamera();
}

/* 按内容尺寸 + 当前画布比例计算合适的观察距离 */
function fitDistance(ww, wh, maxDepth) {
  const aspect = camera && camera.aspect ? camera.aspect : 1.6;
  const fovV = ((camera ? camera.fov : 42) * Math.PI) / 180;
  const needH = Math.max(wh, ww / aspect) * 0.5 + Math.min(maxDepth, 8) * 0.35;
  return Math.max(12, (needH / Math.tan(fovV / 2)) * 1.18);
}

/* 重建调度：rAF 合并同一帧内的多次变更 + **setTimeout 兜底**。
 * 只挂 rAF 会有个真实的坑：切到 2D 再切回 3D、或标签页在后台时，
 * rAF 可能长时间不回调（headless 合成器停顿也复现过）—— 于是
 * 「数据变了但 3D 不动」，而 rebuildQueued 永远卡 true，后续重建全部免疫。
 * 两个都排上，谁先到谁执行，执行时把另一个取消。 */
let rebuildRaf = 0;
let rebuildTimer = 0;
function runQueuedRebuild() {
  if (rebuildRaf) { cancelAnimationFrame(rebuildRaf); rebuildRaf = 0; }
  if (rebuildTimer) { clearTimeout(rebuildTimer); rebuildTimer = 0; }
  if (disposed) { rebuildQueued = false; return; }
  rebuild();
}
function queueRebuild() {
  if (rebuildQueued) return;
  rebuildQueued = true;
  rebuildRaf = requestAnimationFrame(runQueuedRebuild);
  rebuildTimer = setTimeout(runQueuedRebuild, 80);
}

/* ---------------- 相机 ---------------- */
function updateCamera() {
  if (!camera) return;
  const r = view.dist;
  const phi = Math.max(-0.2, Math.min(Math.PI / 2 - 0.02, view.phi));
  camera.position.set(
    SCALE_TARGET.x + r * Math.cos(phi) * Math.sin(view.theta),
    SCALE_TARGET.y + r * Math.sin(phi),
    SCALE_TARGET.z + r * Math.cos(phi) * Math.cos(view.theta),
  );
  camera.lookAt(SCALE_TARGET.x, SCALE_TARGET.y, SCALE_TARGET.z);
}

/* ---------------- 接触阴影（落地感的来源） ---------------- */
let _contactTex = null;
function contactShadowTexture() {
  if (_contactTex) return _contactTex;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 3, 64, 64, 63);
  g.addColorStop(0, 'rgba(0,0,0,0.62)');
  g.addColorStop(0.45, 'rgba(0,0,0,0.30)');
  g.addColorStop(0.78, 'rgba(0,0,0,0.09)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  _contactTex = new THREE.CanvasTexture(c);
  return _contactTex;
}

/* ---------------- 环境光照：程序化室内盒子（烘焙成 PMREM） ---------------- */
function buildEnvScene() {
  const env = new THREE.Scene();
  const geo = new THREE.BoxGeometry(26, 16, 26);
  geo.deleteAttribute('uv');
  const room = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    side: THREE.BackSide, color: 0x8b8b8b, roughness: 1, metalness: 0,
  }));
  env.add(room);

  const panel = (w, h, color, intensity, pos, rot) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }),
    );
    /* 乘到 1 以上 → HDR 亮度，PMREM 会保留，材质上才看得到真实高光 */
    m.material.color.multiplyScalar(intensity);
    m.position.set(pos[0], pos[1], pos[2]);
    if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
    env.add(m);
    return m;
  };

  panel(16, 16, 0xffffff, 1.0, [0, 7.9, 0], [Math.PI / 2, 0, 0]);      // 顶部天光
  panel(10, 7, 0xfff2e0, 0.95, [-12.9, 0.5, 0], [0, Math.PI / 2, 0]); // 左窗（暖）
  panel(10, 7, 0xdfe9ff, 0.6, [12.9, 0.5, 0], [0, -Math.PI / 2, 0]);  // 右补光（冷）
  panel(20, 20, 0x9a9a9a, 0.45, [0, -7.9, 0], [-Math.PI / 2, 0, 0]); // 地面反射
  panel(16, 8, 0xf2f2f2, 0.45, [0, 1, 12.9], [0, Math.PI, 0]);       // 前方柔光

  return env;
}

/* 3D 背景：柔和的纵向渐变（比纯色更有摄影棚的空间感） */
function makeBgTexture(dark) {
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 256);
  if (dark) {
    grad.addColorStop(0, '#272C33');
    grad.addColorStop(0.55, '#1B1F24');
    grad.addColorStop(1, '#12151A');
  } else {
    grad.addColorStop(0, '#FAFBFC');
    grad.addColorStop(0.5, '#EEF0F3');
    grad.addColorStop(1, '#E0E4E9');
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, 8, 256);
  const t = new THREE.CanvasTexture(c);
  if ('colorSpace' in t) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ---------------- 初始化 ---------------- */
function initScene() {
  const el = container.value;
  if (!el) return;
  const w = el.clientWidth || 900;
  const h = el.clientHeight || 600;

  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(w, h, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.display = 'block';
  if ('outputColorSpace' in renderer) renderer.outputColorSpace = THREE.SRGBColorSpace;
  if ('toneMapping' in renderer) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
  }
  el.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  scene.background = makeBgTexture(store.theme === 'dark');

  camera = new THREE.PerspectiveCamera(42, w / h, 0.05, 2000);

  /* 环境光照（IBL）：这是"照片感"最关键的一步。
   * 纯直射灯打出来的木纹是死板的，有了环境贴图，木纹才会反射周围的光。
   * 用一个程序化的"室内盒子"烘焙成 PMREM，不需要任何 HDR 文件。 */
  let envRT = null;
  try {
    const envScene = buildEnvScene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    envRT = pmrem.fromScene(envScene, 0.04);
    scene.environment = envRT.texture;
    pmrem.dispose();
  } catch (e) {
    /* 老设备/极端情况下失败就退回纯灯光 */
  }

  const hemi = new THREE.HemisphereLight(0xffffff, store.theme === 'dark' ? 0x33353c : 0xc6cad2, 0.3);
  scene.add(hemi);
  const amb = new THREE.AmbientLight(0xffffff, 0.06);
  scene.add(amb);
  const key = new THREE.DirectionalLight(0xfff6ea, 1.95);
  key.position.set(34, 58, 46);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 220;
  key.shadow.camera.left = -40;
  key.shadow.camera.right = 40;
  key.shadow.camera.top = 40;
  key.shadow.camera.bottom = -40;
  key.shadow.bias = -0.0005;
  key.shadow.normalBias = 0.03;
  key.shadow.radius = 2.2;
  /* 改完 frustum 必须手动更新投影矩阵，否则仍然用默认 ±5 的范围 */
  key.shadow.camera.updateProjectionMatrix();
  key.target.position.set(0, 1.2, 0);
  scene.add(key);
  scene.add(key.target);
  const fill = new THREE.DirectionalLight(0xdfe9ff, 0.26);
  fill.position.set(-40, 22, 26);
  scene.add(fill);
  const rim = new THREE.DirectionalLight(0xffffff, 0.3);
  rim.position.set(-10, 30, -30);
  scene.add(rim);

  group = new THREE.Group();
  scene.add(group);
  /* 轮廓层独立于 group：重建场景时不会把它一起清掉 */
  if (!outlineRoot) {
    outlineRoot = new THREE.Group();
    divRoot = new THREE.Group();
    outlineRoot.name = 'outline-overlay';
    divRoot.name = 'divider-handles';
  }
  scene.add(outlineRoot);
  scene.add(divRoot);

  rebuild();
  frameScene();
  animate();

  const api = {
    capture: (scale = 2) => {
      if (!renderer) return null;
      const old = renderer.getPixelRatio();
      renderer.setPixelRatio(Math.min(3, Math.max(1, scale)));
      renderer.render(scene, camera);
      const url = renderer.domElement.toDataURL('image/png');
      renderer.setPixelRatio(old);
      renderer.render(scene, camera);
      return url;
    },
    /* M14 调试：抽屉抽出状态（回归验证「开门时抽屉同步拉出」） */
    drawerInfo: () => drawerSlides.map((d) => ({
      z: +d.group.position.z.toFixed(3),
      travel: d.travel,
      parts: d.group.children.length,
    })),
    /* M15 调试：门板造型件统计（按造型 id 计件；flat 不计入） */
    doorStyleInfo: () => {
      const out = {};
      if (!group) return out;
      group.traverse((o) => {
        if (!o.isMesh || !o.userData) return;
        const sid = o.userData.doorStylePart || o.userData.doorStyle;
        if (!sid) return;
        out[sid] = (out[sid] || 0) + 1;
      });
      return out;
    },
    isReady: () => !!renderer,
    /* 调试：当前 3D 拖动状态（洞口/功能位吸附验证） */
    dragInfo: () => (objDrag ? {
      kind: objDrag.kind, id: objDrag.id, fxId: objDrag.fxId, openingId: objDrag.openingId,
      wallId: objDrag.wallId, side: objDrag.side, install: objDrag.install, armed: !!objDrag.armed, mmPerPxX: objDrag.mmPerPxX,
      mmPerPxY: objDrag.mmPerPxY, signX: objDrag.signX, signY: objDrag.signY,
      px: objDrag.px, py: objDrag.py, orig: objDrag.orig,
    } : null),
    /* 调试 / 出图：直接设定球面相机（theta 方位角、phi 俯仰、dist 距离）
     * —— 自动化截图不用靠右键拖拽「蒙」一个角度 */
    setCam: (o = {}) => {
      if (!renderer) return null;
      if (Number.isFinite(Number(o.theta))) view.theta = Number(o.theta);
      if (Number.isFinite(Number(o.phi))) view.phi = Number(o.phi);
      if (Number.isFinite(Number(o.dist))) view.dist = Number(o.dist);
      updateCamera();
      return { theta: +view.theta.toFixed(3), phi: +view.phi.toFixed(3), dist: +view.dist.toFixed(2) };
    },
    /* M15：视角预设（front / left / right / top）；返回是否生效 */
    setViewPreset: (id) => applyViewPreset(id),
    viewInfo: () => ({
      theta: +view.theta.toFixed(3), phi: +view.phi.toFixed(3), dist: +view.dist.toFixed(2),
      preset: viewPreset.value,
    }),
    /* 陈设在画布上的屏幕坐标（自动化测试 / 定位用） */
    screenOfDecor: (cbId, did) => {
      if (!renderer) return null;
      const cb = store.cabinetById(cbId);
      const d = cb && (cb.decos || []).find((k) => k.did === did);
      if (!cb || !d) return null;
      const body = bodyOf(cb);
      const seg = wallSegOf(cb);
      const ww = ((seg && seg.length) || ctxSize().w) * SCALE;
      const wh = ((seg && seg.height) || ctxSize().h) * SCALE;
      const dd = Math.max(0.004, (d.d || 200) * SCALE);
      /* Z 用统一的挂载 + dz 口径（和渲染完全一致），
       * 否则投影点会偏，自动化按坐标点击就打不中 */
      const mount = mountOf(cb, d);
      const zBack = decorZOf(cb, d, mount) * SCALE;
      const m = cabPlanToWall(cb, d.x + d.w / 2, zBack / SCALE + dd / SCALE / 2);
      const lp = toWorld(wallIdOf(cb),
        m.u * SCALE - ww / 2,
        wh - (cb.y + body.top + d.y + d.h / 2) * SCALE,
        m.z * SCALE);
      const v = new THREE.Vector3(lp.x, lp.y, lp.z);
      v.project(camera);
      const el = renderer.domElement;
      const r = el.getBoundingClientRect();
      return {
        x: (v.x + 1) / 2 * el.clientWidth,
        y: (1 - v.y) / 2 * el.clientHeight,
        /* 页面坐标（自动化直接用这个点鼠标） */
        pageX: r.left + (v.x + 1) / 2 * el.clientWidth,
        pageY: r.top + (1 - v.y) / 2 * el.clientHeight,
      };
    },
    /* 调试：把「墙段局部 mm 坐标」投到页面坐标（多墙自动化点击用）。
     * screenOf(wallId, xmm, ymm, zmm) —— x 沿墙、y 从墙顶往下、z 离墙深度。 */
    screenOf: (wallId, xmm, ymm, zmm) => {
      if (!renderer || !THREE) return null;
      const m = wallFrames.get(wallId);
      if (!m) return null;
      const lp = toWorld(wallId, (Number(xmm) || 0) * SCALE - m.ww / 2, m.wh - (Number(ymm) || 0) * SCALE, (Number(zmm) || 0) * SCALE);
      const v = new THREE.Vector3(lp.x, lp.y, lp.z).project(camera);
      const el = renderer.domElement;
      const r = el.getBoundingClientRect();
      return {
        x: (v.x + 1) / 2 * el.clientWidth,
        y: (1 - v.y) / 2 * el.clientHeight,
        pageX: r.left + (v.x + 1) / 2 * el.clientWidth,
        pageY: r.top + (1 - v.y) / 2 * el.clientHeight,
      };
    },
    /* 调试：从屏幕点投射，返回命中列表（kind / 距离 / 是否陈设）——自动化定位排障用 */
    pickAt: (px, py) => {
      if (!renderer || !THREE) return null;
      const rc = raycaster();
      const p = ndcFromEvent({ clientX: px, clientY: py });
      rc.setFromCamera(new THREE.Vector2(p.x, p.y), camera);
      return rc.intersectObjects(group.children, true).slice(0, 8).map((h) => ({
        kind: h.object.userData && h.object.userData.kind,
        dist: +h.distance.toFixed(3),
        type: h.object.type,
      }));
    },
    /* 调试：轮廓层状态（选中 / 悬停各一条线框） */
    debugOutline: () => ({
      total: outlineRoot ? outlineRoot.children.length : 0,
      sel: !!outlineSel,
      hover: !!outlineHover,
      hoverKey,
      decorBounds: decorBounds.size,
      cellBounds: cellBounds.size,
      wallBounds: wallBounds.size,
      /* 选中框是否跟着陈设朝向一起转（回归用） */
      selRot: outlineSel ? +outlineSel.rotation.y.toFixed(4) : null,
      /* M26：当前选中包围盒（世界中心 + 尺寸），验证墙体 / 面板轮廓位置 */
      selBox: outlineSelBox ? {
        cx: +outlineSelBox.cx.toFixed(3), cy: +outlineSelBox.cy.toFixed(3), cz: +outlineSelBox.cz.toFixed(3),
        w: +outlineSelBox.w.toFixed(3), h: +outlineSelBox.h.toFixed(3), d: +outlineSelBox.d.toFixed(3),
      } : null,
    }),
    /* 各陈设旋转枢轴的实际角度：验证「数据改了、3D 模型真的转了」 */
    decorRotations: () => {
      const out = {};
      group.traverse((o) => {
        if (o.userData && o.userData.decorPivotId) {
          out[o.userData.decorPivotId] = {
            rad: +o.rotation.y.toFixed(4),
            deg: Math.round(o.rotation.y * 180 / Math.PI),
          };
        }
      });
      return out;
    },
    debug: () => ({
      cam: camera.position.toArray().map((v) => +v.toFixed(2)),
      target: [SCALE_TARGET.x, SCALE_TARGET.y, SCALE_TARGET.z].map((v) => +v.toFixed(2)),
      dist: +view.dist.toFixed(2),
      aspect: +camera.aspect.toFixed(2),
      env: !!scene.environment,
      contactPlanes: (() => { let n = 0; group.traverse((o) => { if (o.isMesh && o.geometry && o.geometry.type === 'PlaneGeometry') n++; }); return n; })(),
      shadowCaster: (() => { let n = 0; group.traverse((o) => { if (o.isMesh && o.castShadow) n++; }); return n; })(),
      toneMapping: renderer.toneMapping,
      exposure: renderer.toneMappingExposure,
      size: [renderer.domElement.clientWidth, renderer.domElement.clientHeight],
      children: group.children.length,
      rebuilds: rebuildCount,
      roomWatchHits,
      queued: rebuildQueued,
      mesh: (() => { let n = 0; group.traverse((o) => { if (o.isMesh) n++; }); return n; })(),
      decorMeshes: (() => { let n = 0; group.traverse((o) => { if (o.userData && o.userData.kind === 'decor') n++; }); return n; })(),
      /* 回转体数量：花瓶/水壶/台灯/果盘/花盆这些不该再是圆柱 */
      latheMeshes: (() => { let n = 0; group.traverse((o) => { if (o.isMesh && o.geometry && o.geometry.type === 'LatheGeometry') n++; }); return n; })(),
      panelMeshes: (() => { let n = 0; group.traverse((o) => { if (o.userData && o.userData.kind === 'panel') n++; }); return n; })(),
      /* M2.2 异形柜：挤出壳体 / 顶底板薄片数量（自动化验证圆角确实进了 3D） */
      extrudeMeshes: (() => { let n = 0; group.traverse((o) => { if (o.isMesh && o.geometry && o.geometry.type === 'ExtrudeGeometry') n++; }); return n; })(),
      roundShells: (() => { let n = 0; group.traverse((o) => { if (o.isMesh && o.userData && o.userData.m22) n++; }); return n; })(),
      /* M3：每面墙一个 group（绕 Y 旋转 -angle + 平移到墙段中心） */
      wallGroups: wallFrames.size,
      /* M18：门窗构件数量（3D 自动开洞后门窗套 / 玻璃件数） */
      openingFrames: (() => { let n = 0; group.traverse((o) => { if (o.isMesh && o.userData && o.userData.kind === 'openingFrame') n++; }); return n; })(),
      openingGlass: (() => { let n = 0; group.traverse((o) => { if (o.isMesh && o.userData && o.userData.kind === 'openingGlass') n++; }); return n; })(),
      wallFrames: [...wallFrames.entries()].map(([id, m]) => {
        /* 直接量墙体网格：长度/厚度必须与 2D 的墙段一致（M4 反馈 #4 的守门断言） */
        const wm = m.group.children.find((c) => c.isMesh && c.userData && c.userData.kind === 'wall');
        const ud = (wm && wm.userData) || {};
        return {
          wallId: id,
          angle: Number(m.seg.angle) || 0,
          rotY: +m.frame.rad.toFixed(4),
          pos: [+m.frame.tx.toFixed(3), +m.frame.tz.toFixed(3)],
          wmm: Math.round(m.ww / SCALE),
          hmm: Math.round(m.wh / SCALE),
          len3d: ud.len3d != null ? ud.len3d : null,
          thick3d: ud.thick3d != null ? ud.thick3d : null,
          /* M11：两端延展量（mm），回归用它验证「接头闭合」而不是只看总长 */
          ext: (() => {
            const r = wallSolidMap.get(id);
            if (!r) return [0, 0];
            return [Math.round(r.s.ext), Math.round(r.e.ext)];
          })(),
          children: m.group.children.length,
        };
      }),
      /* v3.6：柜体旋转 holder（绕 Y 转 −rotation，枢轴 = footprint 中心） */
      cabHolders: (() => {
        const out = [];
        group.traverse((o) => {
          if (!o.userData || o.userData.kind !== 'cabinetHolder') return;
          const p = new THREE.Vector3();
          o.getWorldPosition(p);
          out.push({
            id: o.userData.id,
            rotY: +o.rotation.y.toFixed(4),
            deg: Math.round((-o.rotation.y * 180) / Math.PI),
            pos: [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2)],
          });
        });
        return out;
      })(),
      /* 柜体世界位置（分组后 position 是墙局部坐标 → 这里给世界坐标，回归口径不变）
       * 只取「柜体根 Group」，别把内部带 kind:'cabinet' 的网格也算进来 */
      cabs: (() => {
        const out = [];
        const p = new THREE.Vector3();
        group.traverse((o) => {
          if (!o.isGroup || !o.userData || o.userData.kind !== 'cabinet') return;
          o.getWorldPosition(p);
          out.push([+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2), o.userData.wallId || null]);
        });
        return out;
      })(),
      doors: doorPivots.length,
      drawers: drawerSlides.length,
      drawerZ: drawerSlides.map((d) => +d.group.position.z.toFixed(3)),
      /* M26：上下翻门枢轴（绕水平轴 rotation.x 开合） */
      flaps: flapPivots.length,
      flapX: flapPivots.map((d) => +d.pivot.rotation.x.toFixed(4)),
      flapParts: flapPivots.map((d) => d.pivot.children.length),
      doorAngle: +(doorCur * DOOR_MAX).toFixed(3),
      doorTarget: +(Number(store.doorOpen) || 0).toFixed(3),
      doorCur: +Number(doorCur || 0).toFixed(4),
      frames: frameCount,
      disposed,
      rafOn: !!rafId,
      wallVisible: !!store.showWall3d,
      /* M3：实体墙面网格数（每面墙一块，墙体显隐开关的守门断言） */
      wallMeshes: (() => { let n = 0; group.traverse((o) => { if (o.isMesh && o.userData && o.userData.kind === 'wall') n++; }); return n; })(),
      /* v3.7：接头墙柱网格数（v3.8 起墙柱已下线，恒为 0；字段保留给旧断言） */
      jointMeshes: (() => { let n = 0; group.traverse((o) => { if (o.isMesh && o.userData && o.userData.kind === 'wallJoint') n++; }); return n; })(),
      /* M19：台面 / 功能位 3D 构件（回归验证带孔挤出和简模真的建出来） */
      counterMeshes: (() => { let n = 0; group.traverse((o) => { if (o.isMesh && o.userData && o.userData.kind === 'counter') n++; }); return n; })(),
      counterHoles: (() => { let n = 0; group.traverse((o) => { if (o.isMesh && o.userData && o.userData.kind === 'counter') n += o.userData.holes || 0; }); return n; })(),
      fixtureMeshes: (() => { let n = 0; group.traverse((o) => { if (o.userData && o.userData.kind === 'fixture') n++; }); return n; })(),
      /* P1：功能位适配 3D 表现（防水盘 / 散热槽 / 通风孔 / 过管孔）网格数 */
      fixtureExtras: (() => { let n = 0; group.traverse((o) => { if (o.isMesh && o.userData && o.userData.kind === 'fixtureExtra') n++; }); return n; })(),
      fixtureBoxes: [...fixtureBounds.entries()].map(([key, b]) => ({ key, cx: +b.cx.toFixed(2), cy: +b.cy.toFixed(2), cz: +b.cz.toFixed(2), w: +b.w.toFixed(2), h: +b.h.toFixed(2), d: +b.d.toFixed(2) })),
      wallT: +maxWallTW().toFixed(3),
      wallColor: MAT.wall ? '#' + MAT.wall.color.getHexString() : null,
      bg: scene && scene.background ? (scene.background.isColor ? '#' + scene.background.getHexString() : 'gradient') : null,
    }),
    /* M2.2 调试：异形柜挤出壳体 / 薄片的世界包围盒 + 最前缘 maxX（自动化验证圆角真的进了 3D） */
    m22Shells: () => {
      const out = [];
      if (!group) return out;
      group.traverse((o) => {
        if (!o.isMesh || !o.userData || !o.userData.m22) return;
        o.updateWorldMatrix(true, false);
        const attr = o.geometry && o.geometry.attributes ? o.geometry.attributes.position : null;
        if (!attr) return;
        const v = new THREE.Vector3();
        let minX = Infinity;
        let maxX = -Infinity;
        let minZ = Infinity;
        let maxZ = -Infinity;
        for (let i = 0; i < attr.count; i++) {
          v.fromBufferAttribute(attr, i).applyMatrix4(o.matrixWorld);
          minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x);
          minZ = Math.min(minZ, v.z); maxZ = Math.max(maxZ, v.z);
        }
        /* 最前缘（z 接近 maxZ）那批点的 x 范围：圆角柜应明显小于总宽 */
        let frontMaxX = -Infinity;
        let frontMinX = Infinity;
        for (let i = 0; i < attr.count; i++) {
          v.fromBufferAttribute(attr, i).applyMatrix4(o.matrixWorld);
          if (v.z < maxZ - 1e-3) continue;
          frontMaxX = Math.max(frontMaxX, v.x);
          frontMinX = Math.min(frontMinX, v.x);
        }
        out.push({ kind: o.userData.m22, verts: attr.count, minX, maxX, minZ, maxZ, frontMinX, frontMaxX });
      });
      return out;
    },
    /* M12 调试：墙身网格（世界包围盒，mm）—— 回归用来确认斜接后的墙身真的落在墙带里 */
    wallSolids: () => {
      const out = [];
      if (!group) return out;
      group.traverse((o) => {
        if (!o.isMesh || !o.userData || o.userData.kind !== 'wall') return;
        o.updateWorldMatrix(true, false);
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        const bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
        out.push({
          id: o.userData.wallId,
          geo: o.geometry.type,
          len3d: o.userData.len3d,
          thick3d: o.userData.thick3d,
          box: [bb.min.x, bb.max.x, bb.min.z, bb.max.z]
            .map((v) => Math.round((v / SCALE) * 100) / 100),
        });
      });
      return out;
    },
    /* M18 调试：门窗洞口 → 墙体分块数 / 框料件数 / 玻璃件数（自动化验证开洞真的进了 3D） */
    openingInfo: () => {
      const out = [];
      if (!group) return out;
      const walls = (store.room && store.room.walls) || [];
      walls.forEach((w) => {
        const m = wallFrames.get(w.id);
        const ops = Array.isArray(w.openings) ? w.openings : [];
        if (!m || !ops.length) return;
        const wallPieces = m.group.children.filter((c) => c.isMesh && c.userData && c.userData.kind === 'wall').length;
        ops.forEach((raw) => {
          const op = clampOpening(w, raw);
          let frame = 0;
          let glass = 0;
          m.group.traverse((o) => {
            if (!o.isMesh || !o.userData || o.userData.openingId !== op.id) return;
            if (o.userData.kind === 'openingFrame') frame++;
            if (o.userData.kind === 'openingGlass') glass++;
          });
          out.push({
            wallId: w.id, id: op.id, kind: op.kind, x: op.x, w: op.w, sill: op.sill, h: op.h,
            wallPieces, frameMeshes: frame, glassMeshes: glass,
          });
        });
      });
      return out;
    },
    /* 调试：柜体每个网格在「柜体本地坐标」下的包围盒
     *   本地口径：x = 沿墙 0..cb.w，y = 向上 0..cb.h，z = 深度 0..cb.d（单位 mm）
     * 用途：验证圆弧柜的封顶 / 踢脚 / 门板有没有穿出平面轮廓（自动化守门） */
    cabParts: (cbId) => {
      const out = [];
      let cg = null;
      group.traverse((o) => {
        if (!cg && o.isGroup && o.userData && o.userData.kind === 'cabinet' && o.userData.id === cbId) cg = o;
      });
      if (!cg) return out;
      const inv = new THREE.Matrix4().copy(cg.matrixWorld).invert();
      const m = new THREE.Matrix4();
      const b = new THREE.Box3();
      cg.traverse((o) => {
        if (!o.isMesh || !o.geometry) return;
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        o.updateWorldMatrix(true, false);
        m.multiplyMatrices(inv, o.matrixWorld);
        b.copy(o.geometry.boundingBox).applyMatrix4(m);
        out.push({
          kind: (o.userData && o.userData.kind) || 'mesh',
          m22: (o.userData && o.userData.m22) || null,
          cell: (o.userData && o.userData.cellIndex) >= 0 ? o.userData.cellIndex : null,
          geo: o.geometry.type,
          box: [b.min.x, b.max.x, b.min.y, b.max.y, b.min.z, b.max.z].map((v) => Math.round(v / SCALE)),
        });
      });
      return out;
    },
    /* M10 调试：3D 分格抓手清单（自动化/人眼都用它确认「抓手画出来了」）
     * 每项：{ dir:'h'|'v', pos(分格线坐标 mm), a/b(线段范围 mm), 世界位置 } */
    divHandles: () => divHandles.map((h) => ({
      dir: h.dir, pos: Math.round(h.pos), a: Math.round(h.a), b: Math.round(h.b),
      world: [h.axes.p.x, h.axes.p.y, h.axes.p.z].map((v) => Math.round(v * 1000) / 1000),
    })),
    /* 调试：当前分格拖动状态（回归用它判断「按下是否抓到了抓手」） */
    divDragInfo: () => (divDrag ? {
      id: divDrag.id, dir: divDrag.dir, orig: divDrag.orig, cur: divDrag.cur,
      moved: divDrag.moved, mmPerPx: Math.round(divDrag.mmPerPx * 1000) / 1000,
      ux: Math.round(divDrag.ux * 100) / 100, uy: Math.round(divDrag.uy * 100) / 100,
    } : null),
    /* 调试：把某个抓手的世界坐标投影到画布像素，回归脚本用它算点击位置 */
    divHandleScreen: (idx = 0) => {
      const h = divHandles[idx];
      if (!h || !renderer || !camera) return null;
      const el = renderer.domElement;
      const r = el.getBoundingClientRect();
      const s = screenOf(h.axes.p);
      return { x: r.left + s.x, y: r.top + s.y, dir: h.dir, pos: Math.round(h.pos) };
    },
  };
  registerThree(api);
  /* 便于自动化回归检查场景状态 */
  if (typeof window !== 'undefined') {
    window.__three = api;
    /* 快捷条定位用的屏幕包围盒（自动化测试要能读到） */
    window.__threeAnchor = () => getThreeAnchor();
  }
}

let frameCount = 0;
function animate() {
  if (disposed) return;
  rafId = requestAnimationFrame(animate);
  frameCount++;
  const nowT = performance.now();
  const dt = lastDoorT ? Math.min(0.1, Math.max(0, (nowT - lastDoorT) / 1000)) : 1 / 60;
  lastDoorT = nowT;
  stepDoors(dt);
  if (renderer && scene && camera) renderer.render(scene, camera);
  /* 相机移动后选中对象的屏幕位置会变 → 快捷操作条要跟着走 */
  if (anchorTick++ % 3 === 0) updateAnchor();
}
let anchorTick = 0;

function onResize() {
  if (!renderer || !container.value) return;
  const w = container.value.clientWidth;
  const h = container.value.clientHeight;
  if (!w || !h) return;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
}

/* 陈设当前的世界坐标（中心），用于 Z 轴拖动时反算深度增量 */
function decorWorldPos(cb, d) {
  const body = bodyOf(cb);
  const seg = wallSegOf(cb);
  const ww = ((seg && seg.length) || ctxSize().w) * SCALE;
  const wh = ((seg && seg.height) || ctxSize().h) * SCALE;
  const dd = Math.max(0.004, (d.d || 200) * SCALE);
  const mount = mountOf(cb, d);
  const zBack = decorZOf(cb, d, mount) * SCALE;
  /* v3.6/v3.7：柜体可旋转、可换面 → 本地 (沿墙, 深度) 过 cabPlanToWall 再换世界 */
  const m = cabPlanToWall(cb, d.x + d.w / 2, zBack / SCALE + dd / SCALE / 2);
  const p = toWorld(wallIdOf(cb), m.u * SCALE - ww / 2,
    wh - (cb.y + body.top + d.y + d.h / 2) * SCALE, m.z * SCALE);
  return new THREE.Vector3(p.x, p.y, p.z);
}

/* ---------------- 拾取与编辑 ---------------- */
function ndcFromEvent(e) {
  const el = renderer.domElement;
  const r = el.getBoundingClientRect();
  pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
  pointer.y = -((e.clientY - r.top) / r.height) * 2 + 1;
  return { x: pointer.x, y: pointer.y };
}

function pick(e) {
  const rc = raycaster();
  if (!rc) return null;
  const p = ndcFromEvent(e);
  rc.setFromCamera(new THREE.Vector2(p.x, p.y), camera);
  const hits = rc.intersectObjects(group.children, true);
  for (const hit of hits) {
    const u = hit.object.userData;
    if (u && u.kind) return { ...u, point: hit.point, object: hit.object };
  }
  return null;
}

/* 屏幕点 → 当前活动墙面（局部 z=0 平面）上的毫米坐标。
 * M3：先把射线打到世界，再逆变换进墙段局部；单墙时等价于原实现。 */
function pointOnWall(e) {
  const rc = raycaster();
  if (!rc) return null;
  const p = ndcFromEvent(e);
  rc.setFromCamera(new THREE.Vector2(p.x, p.y), camera);
  const seg = ctxSeg();
  const wid = seg ? seg.id : null;
  const m = wid ? wallFrames.get(wid) : null;
  const frame = m ? m.frame : { rad: 0, tx: 0, tz: 0, identity: true };
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const out = new THREE.Vector3();
  if (!rc.ray.intersectPlane(plane, out)) return null;
  const lp = frame.identity ? { x: out.x, y: out.y, z: 0 } : worldToLocal(frame, out.x, out.y, 0);
  const ww = ((seg && seg.length) || ctxSize().w) * SCALE;
  const wh = ((seg && seg.height) || ctxSize().h) * SCALE;
  return { x: (lp.x + ww / 2) / SCALE, y: (wh - out.y) / SCALE, wallId: wid };
}

function onPointerDown(e) {
  if (e.button === 2) { orbit = { x: e.clientX, y: e.clientY }; return; }
  if (e.button !== 0) return;
  /* M10：分格抓手优先于柜体本体（抓手就在柜体前脸） */
  const dh = pickDiv(e);
  if (dh) { startDivDrag(e, dh); return; }
  const hit = pick(e);

  if (!hit || hit.kind === 'wall' || hit.kind === 'floor' || hit.kind === 'counter') {
    if (hit && hit.kind === 'wall') {
      /* M3：多墙下点哪面墙就切哪面墙（2D 立面跟着走，属性面板显示该墙） */
      if (roomWalls().length > 1 && hit.wallId) store.selectWall(hit.wallId);
      else store.setSelection({ type: 'wall' });
    } else if (hit && hit.kind === 'floor') {
      store.setSelection({ type: 'wall' });
    }
    orbit = { x: e.clientX, y: e.clientY };
    return;
  }

  /* 陈设：3D 里也要能拖动（原来点到摆件会走下面的 cabinet 分支，把整个柜子拖走） */
  if (hit.kind === 'decor') {
    const cb = store.cabinetById(hit.id);
    const dec = cb && (cb.decos || []).find((k) => k.did === hit.decorId);
    if (cb && dec) {
      store.setSelection({ type: 'decor', id: cb.id, decorId: dec.did });
      const body3 = bodyOf(cb);
      /* 比例要在「物品实际所在的深度」上量，否则斜视角下跟手度会偏 */
      const decMount = mountOf(cb, dec);
      const decZ = (decorZOf(cb, dec, decMount) + (dec.d || 200) / 2) * SCALE;
      const sc = dragScaleAt({ x: cb.x + dec.x, y: cb.y + body3.top + dec.y, w: dec.w, h: dec.h, d: dec.d, wallId: cb.wallId }, decZ);
      objDrag = {
        kind: 'decor', id: cb.id, decorId: dec.did,
        orig: { x: dec.x, y: dec.y },
        origRot: Number(dec.rotY) || 0,
        armed: false, px: e.clientX, py: e.clientY,
        mmPerPxX: sc.x, mmPerPxY: sc.y, signX: sc.sx || 1, signY: sc.sy || 1,
        /* Alt + 拖动 = 绕 Y 轴转朝向；Shift + 拖动 = 沿深度轴（Z）移动 */
        axis: e.altKey ? 'rot' : (e.shiftKey ? 'z' : 'xy'),
        worldPos: decorWorldPos(cb, dec),
      };
      renderer.domElement.style.cursor = 'grabbing';
      return;
    }
  }

  if (hit.kind === 'cell') {
    store.setSelection({ type: 'board', id: hit.id, boardIndex: hit.cellIndex });
  } else if (hit.kind === 'panel') {
    /* M20：跨格门板（两个开放格共用一扇门）在 3D 里也要能点选 */
    store.setSelection({ type: 'panel', id: hit.id, pid: hit.pid });
  } else if (hit.kind === 'cabinet') {
    store.setSelection({ type: 'cabinet', id: hit.id });
  } else if (hit.kind === 'block') {
    store.setSelection({ type: 'block', id: hit.id });
  } else if (hit.kind === 'fixture') {
    /* M23：3D 里可直接拖动功能位（水平沿墙 + 墙面/嵌入式可上下），带吸附对齐 */
    const seg = wallSegOf({ wallId: hit.wallId });
    const fx = seg && (seg.fixtures || []).find((f) => f.id === hit.id);
    if (fx) {
      store.setSelection({ type: 'fixture', wallId: seg.id, id: fx.id });
      const sp = fixtureSpec(fx);
      const side = Number(fx.side) < 0 ? -1 : 1;
      const tw = Math.max(0.2, (Number(seg.thickness) || 120) * SCALE);
      const sc = dragScaleAt(
        { x: fx.x, y: fx.y, w: fx.w, h: fx.h, d: 500, wallId: seg.id },
        side > 0 ? 0.35 : -(tw + 0.35),
      );
      objDrag = {
        kind: 'fixture', id: seg.id, wallId: seg.id, fxId: fx.id,
        orig: { x: fx.x, y: fx.y }, install: sp.install, side,
        armed: false, px: e.clientX, py: e.clientY,
        mmPerPxX: sc.x, mmPerPxY: sc.y, signX: sc.sx || 1, signY: sc.sy || 1,
      };
      renderer.domElement.style.cursor = 'grabbing';
      return;
    }
    store.setSelection({ type: 'fixture', wallId: hit.wallId, id: hit.id });
    return;
  } else if (hit.kind === 'openingFrame' || hit.kind === 'openingGlass' || hit.kind === 'openingHit') {
    /* M23：3D 里直接拖门窗洞口：沿墙改 x；窗洞还可上下改窗台高 */
    const room = store.room;
    const wall = (room.walls || []).find((w) => w.id === hit.wallId);
    const op = wall && (wall.openings || []).find((o) => o.id === hit.openingId);
    if (wall && op) {
      store.setSelection({ type: 'opening', wallId: wall.id, id: op.id });
      const H = Number(wall.height) || 2800;
      const sc = dragScaleAt(
        { x: op.x, y: H - (op.sill + op.h), w: op.w, h: op.h, d: wall.thickness || 120, wallId: wall.id },
        ((Number(wall.thickness) || 120) * SCALE) / 2,
      );
      objDrag = {
        kind: 'opening', id: wall.id, wallId: wall.id, openingId: op.id,
        orig: { x: op.x, sill: op.sill },
        armed: false, px: e.clientX, py: e.clientY,
        mmPerPxX: sc.x, mmPerPxY: sc.y, signX: sc.sx || 1, signY: sc.sy || 1,
      };
      renderer.domElement.style.cursor = 'grabbing';
      return;
    }
  }

  const obj = hit.kind === 'block' ? store.blockById(hit.id) : store.cabinetById(hit.id);
  if (obj) {
    /* 拖拽用「屏幕位移 × 抓取点处的 mm/px 比例」。
     * 早先是把光标反投影到墙平面（z=0）再和起点相减：斜视角下屏幕上的水平移动
     * 会同时改变 x 和 y，柜子一边往墙边拖一边往上飘，永远贴不到墙脚。 */
    const scale = dragScaleAt(obj);
    objDrag = {
      kind: hit.kind === 'block' ? 'block' : 'cabinet',
      id: obj.id,
      orig: { x: obj.x, y: obj.y },
      armed: false,
      px: e.clientX,
      py: e.clientY,
      mmPerPxX: scale.x,
      mmPerPxY: scale.y,
      signX: scale.sx || 1,
      signY: scale.sy || 1,
    };
    renderer.domElement.style.cursor = 'grabbing';
  }
}

/* 抓取点处「1px = 多少 mm」。
 *
 * 做法：把物体中心沿世界 X / Y 各挪 0.1 个单位，投影到屏幕，
 * 看挪了多少像素 —— 反推 1px 等于多少 mm。
 *
 * 关键：**必须在物体实际所在的深度上量**（worldZ）。
 * 以前固定用 d/2，物品被挂到墙上（z=0）时，量的是 z=0.25 处的比例，
 * 与物品真实深度不符，斜视角下比例会偏 30% 以上，表现为拖拽「跑偏」。
 */
function dragScaleAt(obj, worldZ) {
  const seg = wallSegOf(obj);
  const wid = seg ? seg.id : null;
  const ww = ((seg && seg.length) || ctxSize().w) * SCALE;
  const wh = ((seg && seg.height) || ctxSize().h) * SCALE;
  const cz = worldZ != null ? worldZ : Math.min((obj.d || 600) * SCALE * 0.5, 0.8);
  const lx = (obj.x + obj.w / 2) * SCALE - ww / 2;
  const ly = wh - (obj.y + obj.h / 2) * SCALE;
  /* 基准点取世界坐标；单墙（identity）时与旧实现完全一致 */
  const bw = toWorld(wid, lx, ly, cz);
  const base = new THREE.Vector3(bw.x, bw.y, bw.z);
  /* 轴方向也用世界向量：沿墙 +X、沿墙向下（store 的 +Y 方向） */
  const dw = toWorld(wid, lx + 0.1, ly, cz);
  const dd = toWorld(wid, lx, ly - 0.1, cz);
  const dirX = new THREE.Vector3(dw.x - bw.x, dw.y - bw.y, dw.z - bw.z);
  const dirDown = new THREE.Vector3(dd.x - bw.x, dd.y - bw.y, dd.z - bw.z);
  const W = renderer.domElement.clientWidth || 1;
  const H = renderer.domElement.clientHeight || 1;
  const a = base.clone().project(camera);
  const bx = base.clone().add(dirX).project(camera);
  const by = base.clone().add(dirDown).project(camera);
  const pxX = Math.abs(bx.x - a.x) * W * 0.5;   // 0.1 世界单位对应多少像素
  const pxY = Math.abs(by.y - a.y) * H * 0.5;
  /* 0.1 世界单位 = 0.1 / SCALE 毫米（SCALE=0.01 时是 10mm）。
   * 早先按 100mm 换算（把 SCALE 当 0.001），mm/px 放大了 10 倍 ——
   * 表现为「指针挪一点、物件飞出去」。 */
  const MM = 0.1 / SCALE;
  /* 墙转过 90°/180° 后局部 +X 在屏幕上可能指向左、局部向下可能指向上，
   * 用投影方向的符号把「拖右 = 沿墙右移」的直观手感找回来 */
  return {
    x: pxX > 0.001 ? MM / pxX : 1,
    y: pxY > 0.001 ? MM / pxY : 1,
    sx: bx.x - a.x >= 0 ? 1 : -1,
    /* 注意：project() 得到的是 NDC，y 轴朝上 —— 世界「向下」的向量在 NDC 里是 y 变小，
     * 所以这里必须用 <= 0 判正向，否则竖向拖动会整体反向（用户实测反馈 #3）。 */
    sy: by.y - a.y <= 0 ? 1 : -1,
  };
}

function onPointerMove(e) {
  if (divDrag) { moveDivDrag(e); return; }
  if (orbit) {
    const dx = e.clientX - orbit.x;
    const dy = e.clientY - orbit.y;
    orbit.x = e.clientX;
    orbit.y = e.clientY;
    view.theta -= dx * 0.008;
    view.phi += dy * 0.006;
    viewPreset.value = '';
    updateCamera();
    return;
  }
  if (objDrag) {
    if (!objDrag.armed) {
      if (Math.abs(e.clientX - objDrag.px) + Math.abs(e.clientY - objDrag.py) < 4) return;
      objDrag.armed = true;
      store.commit();
    }
    /* 拖动过程中随时可以按下 / 松开修饰键切换「平移 ↔ 深度 ↔ 旋转」 */
    const wantRot = objDrag.kind === 'decor' && (e.altKey || objDrag.axis === 'rot');
    const wantZ = objDrag.kind === 'decor' && !wantRot && (e.shiftKey || objDrag.axis === 'z');
    const dx = (e.clientX - objDrag.px) * (objDrag.mmPerPxX || 1) * (objDrag.signX || 1);
    const dy = (e.clientY - objDrag.py) * (objDrag.mmPerPxY || 1) * (objDrag.signY || 1);
    if (objDrag.kind === 'decor') {
      const cb = store.cabinetById(objDrag.id);
      if (!cb) return;
      if (wantRot) {
        /* 横向拖动 → 绕 Y 轴旋转：0.6°/px，100px 约 60°，松手不吸附角度。
         * armed 时已经 commit 过，这里用 noCommit 免得逐帧塞满 undo 栈。 */
        const deg = objDrag.origRot + (e.clientX - objDrag.px) * 0.6;
        store.setDecorRotation(cb, objDrag.decorId, deg, { noCommit: true });
      } else if (wantZ) {
        /* 深度移动：屏幕纵向位移 → Z 增量（1 世界单位 = 100mm）。
         * 斜视角下 Z 轴在屏幕上是斜的，用垂直位移近似（够用且好上手）。 */
        const mmPerPxZ = (objDrag.mmPerPxY || 1) * 0.85;
        store.nudgeDecorDepth(cb, objDrag.decorId, -dy * mmPerPxZ);
      } else {
        store.moveDecor(cb, objDrag.decorId, objDrag.orig.x + dx, objDrag.orig.y + dy);
      }
      return;
    }
    if (objDrag.kind === 'fixture') {
      const seg = (store.room.walls || []).find((w) => w.id === objDrag.wallId);
      const fx = seg && (seg.fixtures || []).find((f) => f.id === objDrag.fxId);
      if (!seg || !fx) return;
      const th = { threshold: store.showSnap ? 18 : -1 };
      const snX = snapFixtureX(seg, fx, objDrag.orig.x + dx * (objDrag.side || 1), store.room.cabinets || [], th);
      const patch = { x: snX.value };
      /* 台面器具的 y 由台面派生；落地电器（bay）保持落地 —— 只允许墙面 / 嵌入式上下拖 */
      if (objDrag.install === 'wall' || objDrag.install === 'cabinet') {
        const snY = snapFixtureY(seg, fx, objDrag.orig.y + dy, store.room.cabinets || [], th);
        patch.y = snY.value;
      }
      store.updateFixture(seg.id, objDrag.fxId, patch, { noCommit: true });
      return;
    }
    if (objDrag.kind === 'opening') {
      const seg = (store.room.walls || []).find((w) => w.id === objDrag.wallId);
      const op = seg && (seg.openings || []).find((o) => o.id === objDrag.openingId);
      if (!seg || !op) return;
      const th = { threshold: store.showSnap ? 18 : -1 };
      const snX = snapOpeningX(seg, op, objDrag.orig.x + dx, store.room.cabinets || [], th);
      const patch = { x: snX.value };
      if (op.kind === 'window') {
        const snS = snapOpeningSill(seg, op, objDrag.orig.sill - dy, store.room.cabinets || [], th);
        patch.sill = snS.value;
      }
      store.updateOpening(seg.id, objDrag.openingId, patch, { noCommit: true });
      return;
    }
    store.moveObject(objDrag.kind, objDrag.id, objDrag.orig.x + dx, objDrag.orig.y + dy);
    return;
  }
  const el = renderer.domElement;
  /* M10：悬停在分格抓手上 → 换光标并跳过普通 hover（否则会高亮整格） */
  const dh = pickDiv(e);
  if (setDivHover(dh)) {
    el.style.cursor = dh.dir === 'h' ? 'ns-resize' : 'ew-resize';
    store.setHover(null);
    return;
  }
  const hit = pick(e);
  let tip = '';
  const isOpeningHit = !!hit && (hit.kind === 'openingFrame' || hit.kind === 'openingGlass' || hit.kind === 'openingHit');
  if (hit && hit.kind !== 'wall' && hit.kind !== 'floor') {
    el.style.cursor = hit.kind === 'decor' && e.altKey ? 'ew-resize'
      : (e.shiftKey && hit.kind === 'decor' ? 'ns-resize' : 'move');
    tip = hit.kind === 'decor'
      ? '拖拽移动 · Shift 拖拽改离墙距离 · Alt 拖拽改朝向'
      : hit.kind === 'cell' ? '点击选中面板 · 拖拽移动柜体'
        : hit.kind === 'panel' ? '点击选中共用门板 · 拖拽移动柜体'
        : hit.kind === 'cabinet' ? '点击选中柜体 · 拖拽移动'
          : (isOpeningHit || hit.kind === 'fixture') ? '拖拽移动 · 自动吸附对齐' : '拖拽移动预留块';
  } else {
    el.style.cursor = 'grab';
  }
  /* 悬停：浅色外轮廓（只在对象变化时写 state，不引起无谓重绘） */
  const hoverType = isOpeningHit ? 'opening' : (hit && hit.kind === 'cell' ? 'board' : (hit && hit.kind));
  const hoverId = isOpeningHit ? hit.openingId : (hit && hit.id);
  store.setHover(hit && hit.kind !== 'wall' && hit.kind !== 'floor' && hit.kind !== 'counter'
    ? { type: hoverType, id: hoverId, wallId: hit.wallId,
        decorId: hit.decorId, boardIndex: hit.cellIndex, pid: hit.pid }
    : null);
}

function onPointerUp() {
  if (divDrag) { endDivDrag(); orbit = null; return; }
  orbit = null;
  /* 深度拖动结束 → 吸附到墙面 / 柜体表面 */
  if (objDrag && objDrag.kind === 'decor' && objDrag.axis === 'z') {
    const cb = store.cabinetById(objDrag.id);
    if (cb) store.setDecorDepth(cb, objDrag.decorId, store.decorDepthOf(cb, objDrag.decorId).dz, { snap: true });
  }
  objDrag = null;
  if (renderer) renderer.domElement.style.cursor = 'grab';
}

/* 滚轮：严格以光标所在位置为中心缩放。
 * 做法：取光标射线与「过观察目标、垂直于视线」平面的交点 P；
 * 相机与目标同时向 P 缩放 k = newDist / oldDist：
 *   C' = P + k(C - P)，T' = P + k(T - P)
 * 视线方向不变，且 P 在屏幕上的投影位置严格不变（曲面/柜体前方同样成立）。
 * 旧实现把落点投到墙平面再乘 0.9，斜视角/柜体前脸会有明显漂移。 */
function onWheel(e) {
  if (!THREE) return;
  e.preventDefault();
  const oldDist = view.dist;
  const factor = e.deltaY > 0 ? 1.12 : 1 / 1.12;
  const nd = Math.max(3, Math.min(500, oldDist * factor));
  if (Math.abs(nd - oldDist) < 0.001) return;

  const p = ndcFromEvent(e);
  const rc = raycaster();
  if (rc) {
    rc.setFromCamera(new THREE.Vector2(p.x, p.y), camera);
    const T = new THREE.Vector3(SCALE_TARGET.x, SCALE_TARGET.y, SCALE_TARGET.z);
    const nrm = new THREE.Vector3(
      camera.position.x - T.x, camera.position.y - T.y, camera.position.z - T.z,
    ).normalize();
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(nrm, T);
    const hit = new THREE.Vector3();
    if (rc.ray.intersectPlane(plane, hit)) {
      const k = nd / oldDist;
      SCALE_TARGET.x = hit.x + (SCALE_TARGET.x - hit.x) * k;
      SCALE_TARGET.y = hit.y + (SCALE_TARGET.y - hit.y) * k;
      SCALE_TARGET.z = hit.z + (SCALE_TARGET.z - hit.z) * k;
      /* 单墙：给一个宽松边界，避免极端缩放到墙外无限远 */
      const seg = ctxSeg();
      const ww = ((seg && seg.length) || ctxSize().w) * SCALE;
      const wh = ((seg && seg.height) || ctxSize().h) * SCALE;
      if (roomWalls().length <= 1) {
        SCALE_TARGET.x = Math.max(-ww * 2, Math.min(ww * 2, SCALE_TARGET.x));
        SCALE_TARGET.y = Math.max(-wh * 2, Math.min(wh * 3, SCALE_TARGET.y));
      }
    }
  }
  view.dist = nd;
  updateCamera();
}

function resetView() {
  view.theta = 0.62;
  view.phi = 0.32;
  viewPreset.value = '';
  frameScene();
}

/* M15：视角预设（正面 / 左前 / 右前 / 俯视）—— 保持当前距离，只改角度 */
function applyViewPreset(id) {
  const p = VIEW_PRESETS.find((x) => x.id === id);
  if (!p || !renderer) return false;
  view.theta = p.theta;
  view.phi = p.phi;
  viewPreset.value = p.id;
  updateCamera();
  return true;
}

function onDoorSlide(e) {
  store.setDoorOpen(Number(e.target.value) / 100);
}

/* ---------------- 生命周期 ---------------- */
watch(() => store.theme, () => {
  if (scene) scene.background = makeBgTexture(store.theme === 'dark');
  queueRebuild();
});
/* 监听 room（而不是 store.wall）：多墙下 wall 是每次新建的合成视图，
 * 深监听会因为「引用永远不等」而在无关变更时反复重建（见交接报告 §11.4）。 */
let roomWatchHits = 0;   // 调试：room 深监听命中次数
watch(() => store.room, () => { roomWatchHits++; queueRebuild(); }, { deep: true });
/* 墙体显隐是 store 顶层状态，不在 wall 里 —— 不单独监听就得切视图才刷新 */
watch(() => store.showWall3d, () => queueRebuild());
/* 门板 / 抽面 / 翻门显隐：showDoors 也是 store 顶层状态，
 * 不单独 watch 的话切到 3D 里看内部结构要等下次重建才生效 */
watch(() => store.showDoors, () => queueRebuild());
/* 选中 / 悬停变化：只刷新轮廓层，不再整场重建
 * （以前选中一次要重建全部几何体，装饰品更是一片空白） */
watch(() => store.selection, () => refreshOutline(), { deep: true });
watch(() => store.hover, () => refreshOutline(), { deep: true });
watch(() => store.currentCanvas, () => {
  nextTick(() => { rebuild(); frameScene(); });
});
watch(() => store.viewMode, (v) => {
  if (v === '3d') {
    nextTick(() => {
      onResize();
      rebuild();
      frameScene();
    });
  }
});

onMounted(async () => {
  /* 加载 3D 引擎：这是首屏之后才发生的事（Canvas3D 只在切到 3D 时才挂载） */
  loadingEngine.value = true;
  await loadThree();
  loadingEngine.value = false;
  if (!THREE) return;
  initScene();
  if (!container.value || !renderer) return;
  window.addEventListener('resize', onResize);
  const el = container.value;
  el.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  el.addEventListener('wheel', onWheel, { passive: false });
  el.addEventListener('contextmenu', (ev) => ev.preventDefault());
  if (window.ResizeObserver) {
    ro = new ResizeObserver(() => onResize());
    ro.observe(el);
  }
  nextTick(onResize);

  /* 订阅模型加载进度（状态条显示「模型加载中 2/6」） */
  unsubProgress = onProgress((st) => { modelProgress.value = st; });

  /* 空闲时预取常用品类：
   * 等首屏渲染完、用户手上的活干完了，再慢慢把常用模型拉下来。
   * 这样「先出操作页面，再逐步加载模型」是自动发生的，用户不用管。 */
  schedulePrefetch();
});

/* 空闲时预取。
 *
 * 场景里已经用到的品类，在 buildCabinet 时就已自动排队（默认优先级 100），
 * 这里做的是**同组补齐**：用户放了花瓶，大概率也要放台灯 / 果盘 ——
 * 把同组的其它品类排到低优先级（80），用户往面板里拖新摆件时
 * 就不用等网络往返。
 *
 * 刻意不做「全量预取」：用户只放了一个花瓶却要下 6 个模型（2.7MB），
 * 与按需加载的原则相悖。并发由 assets3d 的队列限死（最多 2 个同时下载）。 */
function schedulePrefetch() {
  const run = () => {
    if (disposed || !THREE) return;
    /* 找出场景里已用到的品类 → 取它们的分组 → 同组其它品类一并预取 */
    const groups = new Set();
    (store.room && store.room.cabinets || []).forEach((cb) => {
      (cb.decos || []).forEach((d) => {
        const it = DECOR_BY_ID[d.kind];
        if (it && it.group) groups.add(it.group);
      });
    });
    if (!groups.size) return;
    const kinds = [];
    groups.forEach((g) => {
      (DECOR_ITEMS[g] || []).forEach((it) => {
        if (hasDecorModel(it.id)) kinds.push(it.id);
      });
    });
    if (!kinds.length) return;
    prefetchDecorModels(THREE, kinds, 80, renderer);
  };
  if (typeof window !== 'undefined' && window.requestIdleCallback) {
    window.requestIdleCallback(run, { timeout: 3000 });
  } else {
    setTimeout(run, 1500);
  }
}

onBeforeUnmount(() => {
  disposed = true;
  cancelAnimationFrame(rafId);
  if (unsubProgress) { unsubProgress(); unsubProgress = null; }
  window.removeEventListener('resize', onResize);
  window.removeEventListener('pointermove', onPointerMove);
  window.removeEventListener('pointerup', onPointerUp);
  if (container.value) {
    container.value.removeEventListener('pointerdown', onPointerDown);
    container.value.removeEventListener('wheel', onWheel);
  }
  registerThree(null);
  if (ro) { ro.disconnect(); ro = null; }
  if (renderer) {
    renderer.dispose();
    if (renderer.domElement && renderer.domElement.parentNode) {
      renderer.domElement.parentNode.removeChild(renderer.domElement);
    }
  }
});
</script>

<template>
  <div class="d3-wrap">
    <div ref="container" class="d3-container"></div>
    <div v-if="errorMsg" class="d3-error">{{ errorMsg }}</div>
    <div v-else-if="loadingEngine" class="d3-loading">
      <span class="spin" /> 正在载入 3D 引擎…
    </div>
    <!-- 模型加载进度：占位件已经在画面上了，这里只告诉用户「真模型正在来」 -->
    <div v-if="modelProgress.loading + modelProgress.queued > 0" class="d3-models">
      模型加载中 {{ modelProgress.ready }}/{{ modelProgress.total }}
      <span v-if="modelProgress.queued" class="q">· 排队 {{ modelProgress.queued }}</span>
    </div>
    <div class="d3-doors" :class="{ open: store.doorOpen > 0.02 }">
      <button class="d3-door-btn" :title="store.doorOpen > 0.5 ? '把所有门板和抽屉关回去' : '打开所有门板，抽屉同步抽出，看清内部格局'" @click="store.toggleDoors()">
        {{ store.doorOpen > 0.5 ? '关门' : '开门' }}
      </button>
      <input
        class="d3-door-range"
        type="range"
        min="0"
        max="100"
        step="1"
        :value="Math.round(store.doorOpen * 100)"
        @input="onDoorSlide"
      />
      <span class="d3-door-val">{{ Math.round(store.doorOpen * 100) }}%</span>
    </div>
    <div class="d3-views">
      <button v-for="p in VIEW_PRESETS" :key="p.id" class="d3-view-btn" :class="{ active: viewPreset === p.id }"
        :data-view="p.id" :title="'切到' + p.name + '视角'" @click="applyViewPreset(p.id)">{{ p.name }}</button>
    </div>
    <button class="d3-reset" @click="resetView">重置视角</button>

  </div>
</template>

<style scoped>
.d3-wrap {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}
.d3-container {
  position: absolute;
  inset: 0;
  cursor: grab;
  touch-action: none;
}
.d3-error {
  position: absolute;
  pointer-events: none;
  color: var(--text-3);
  font-size: 13px;
  text-align: center;
  padding: 0 20px;
}
/* 3D 引擎加载中（首屏不加载，切到 3D 才出现） */
.d3-loading {
  position: absolute;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 30px;
  padding: 0 14px;
  border-radius: 15px;
  background: var(--panel);
  border: 1px solid var(--border-strong);
  box-shadow: var(--shadow-2);
  color: var(--text-2);
  font-size: 12px;
  pointer-events: none;
}
.d3-loading .spin {
  width: 13px;
  height: 13px;
  border-radius: 50%;
  border: 2px solid var(--border-strong);
  border-top-color: var(--primary);
  animation: d3-spin 0.8s linear infinite;
}
@keyframes d3-spin { to { transform: rotate(360deg); } }
/* 模型加载进度：贴在左下角，不挡画面 */
.d3-models {
  position: absolute;
  left: 14px;
  bottom: 84px;
  height: 26px;
  padding: 0 11px;
  border-radius: var(--radius-pill);
  background: var(--glass-strong);
  border: 1px solid var(--border);
  box-shadow: var(--shadow-1);
  color: var(--text-2);
  font-size: 11px;
  display: flex;
  align-items: center;
  gap: 3px;
  pointer-events: none;
}
.d3-models .q { color: var(--text-3); }

/* 3D 浮层统一玻璃质感 */
/* ⚠️ 这些浮层压在 WebGL 画布上：背景已 92% 不透明，不再叠 backdrop-filter —
 *    每帧对 WebGL 做模糊回读在软件渲染 / 平板上非常贵（会拖慢 3D 帧率）。 */
.d3-reset,
.d3-views,
.d3-doors {
  background: var(--glass-strong);
  border: 1px solid var(--border);
  box-shadow: 0 1px 2px rgba(16, 24, 40, 0.06), 0 10px 26px -12px rgba(16, 24, 40, 0.32);
}
.d3-reset {
  position: absolute;
  right: 14px;
  bottom: 56px;
  height: 28px;
  padding: 0 12px;
  border-radius: var(--radius-pill);
  color: var(--text-2);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  transition: color var(--dur-1) var(--ease), border-color var(--dur-1) var(--ease),
    background var(--dur-1) var(--ease);
}
.d3-reset:hover { border-color: var(--ink-300); color: var(--text); background: var(--glass-strong); }

/* M15：视角预设（重置视角上方一排） */
.d3-views {
  position: absolute;
  right: 14px;
  bottom: 92px;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: var(--radius-pill);
}
.d3-view-btn {
  height: 24px;
  padding: 0 10px;
  border-radius: var(--radius-pill);
  border: none;
  background: transparent;
  color: var(--text-2);
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  transition: color var(--dur-1) var(--ease), background var(--dur-1) var(--ease),
    box-shadow var(--dur-1) var(--ease);
}
.d3-view-btn:hover { color: var(--text); background: var(--hover-bg); }
.d3-view-btn.active {
  color: var(--on-primary);
  background: var(--primary);
  font-weight: 600;
  box-shadow: 0 1px 2px rgba(16, 24, 40, 0.2);
}

/* 门板开合控件：3D 里唯一「看内部」的入口，放在左下角不挡视线 */
.d3-doors {
  position: absolute;
  bottom: 44px;
  left: 14px;
  display: flex;
  align-items: center;
  gap: 9px;
  height: 34px;
  padding: 0 12px 0 4px;
  border-radius: var(--radius-pill);
}
.d3-door-btn {
  height: 26px;
  padding: 0 12px;
  border-radius: var(--radius-pill);
  border: none;
  background: var(--primary);
  color: var(--on-primary);
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: 0 1px 2px rgba(16, 24, 40, 0.2), var(--shadow-inset);
  transition: background var(--dur-1) var(--ease);
}
.d3-door-btn:hover { background: var(--primary-dark); }
.d3-door-range {
  width: 104px;
  height: 4px;
  border-radius: 999px;
  accent-color: var(--accent);
  cursor: pointer;
}
.d3-door-val {
  min-width: 32px;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-2);
  font-variant-numeric: tabular-nums;
}
.d3-doors.open .d3-door-val { color: var(--accent); }
</style>
