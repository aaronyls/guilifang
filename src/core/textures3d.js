/* =============================================================
 * 3D 材质：程序化 PBR 三件套（颜色 / 法线 / 粗糙度）
 *
 * 为什么要三张图：
 *   - 只有颜色图（map）时，木纹是"印"在平面上的，转动视角不会变；
 *   - 法线图（normalMap）让木纹沟槽随光线方向产生明暗，才有"凹凸"；
 *   - 粗糙度图（roughnessMap）让亮部与哑部共存，才有木蜡油的油润感。
 * 全部用 Canvas 现场生成，不依赖任何外部图片，离线单文件不增体积。
 *
 * 每种材质的随机布局只算一次（plan），颜色/高度/粗糙三张图共用同一份
 * 布局，保证纹理严格对齐。
 * ============================================================= */
import { MATERIALS } from '../data/materials.js';

const TEX_SIZE = 256;
const SEED = 20261106;

const texCache = new Map();
const matCache = new Map();
const planCache = new Map();

/* ---------------- 基础工具 ---------------- */
function canvas2d(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, ctx: c.getContext('2d') };
}

/* 固定种子随机数：同一材质每次生成的纹路一致 */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a += 0x6D2B79F5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MODE_COLOR = 'color';
const MODE_HEIGHT = 'height';
const MODE_ROUGH = 'rough';

/* ---------------- 木纹 ---------------- */
function planWood(W, H) {
  const rnd = rng(SEED);
  const lines = [];
  for (let i = 0; i < 96; i++) {
    lines.push({
      x: rnd() * W,
      lw: 0.5 + rnd() * 2.2,
      amp: 2 + rnd() * 7,
      phase: rnd() * Math.PI * 2,
      dark: rnd() > 0.5,
      a: 0.2 + rnd() * 0.42,
      freq: (H / 256) * 42,
    });
  }
  const knots = [];
  for (let i = 0; i < 2; i++) knots.push({ x: 24 + rnd() * (W - 48), y: 24 + rnd() * (H - 48), s: 0.7 + rnd() * 0.8 });
  return { lines, knots };
}

function paintWood(ctx, W, H, mm, plan, mode) {
  const base = mm.base || '#d9b98a';
  const grain = mm.grain || '#c3a16e';
  const deep = '#5b3f2a';

  if (mode === MODE_COLOR) { ctx.fillStyle = base; ctx.fillRect(0, 0, W, H); }
  else if (mode === MODE_HEIGHT) { ctx.fillStyle = '#787878'; ctx.fillRect(0, 0, W, H); }
  else { ctx.fillStyle = 'rgb(150,150,150)'; ctx.fillRect(0, 0, W, H); }

  plan.lines.forEach((l) => {
    if (mode === MODE_COLOR) {
      ctx.strokeStyle = l.dark ? grain : deep;
      ctx.globalAlpha = l.a;
      ctx.lineWidth = l.lw;
    } else if (mode === MODE_HEIGHT) {
      /* 沟槽 = 低，木纹高处保持中性 */
      ctx.strokeStyle = l.dark ? '#5e5e5e' : '#6a6a6a';
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = l.lw;
    } else {
      /* 沟槽更哑（亮），表面略亮（数值小 = 更光滑） */
      ctx.strokeStyle = l.dark ? '#bdbdbd' : '#b0b0b0';
      ctx.globalAlpha = 0.4;
      ctx.lineWidth = l.lw;
    }
    ctx.beginPath();
    for (let y = 0; y <= H; y += 6) {
      const px = l.x + Math.sin(y / l.freq + l.phase) * l.amp;
      if (y === 0) ctx.moveTo(px, y); else ctx.lineTo(px, y);
    }
    ctx.stroke();
  });

  plan.knots.forEach((k) => {
    for (let r = 2; r < 13 * k.s; r += 2.1) {
      if (mode === MODE_COLOR) { ctx.strokeStyle = deep; ctx.globalAlpha = 0.2; ctx.lineWidth = 0.85; }
      else if (mode === MODE_HEIGHT) { ctx.strokeStyle = '#606060'; ctx.globalAlpha = 0.45; ctx.lineWidth = 0.9; }
      else { ctx.strokeStyle = '#c2c2c2'; ctx.globalAlpha = 0.3; ctx.lineWidth = 0.9; }
      ctx.beginPath();
      ctx.ellipse(k.x, k.y, r * 0.55, r, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  });
  ctx.globalAlpha = 1;
}

/* ---------------- 岩板 / 石纹 ---------------- */
function planStone(W, H) {
  const rnd = rng(SEED + 7);
  const veins = [];
  for (let i = 0; i < 30; i++) {
    const pts = [];
    let x = rnd() * W;
    let y = 0;
    pts.push([x, y]);
    while (y < H) {
      x += (rnd() - 0.5) * (W / 10);
      y += H / 18 + rnd() * (H / 22);
      pts.push([x, y]);
    }
    veins.push({ pts, lw: 0.5 + rnd() * 2.2, a: 0.05 + rnd() * 0.16 });
  }
  const specks = [];
  for (let i = 0; i < 320; i++) specks.push({ x: rnd() * W, y: rnd() * H, v: rnd() });
  return { veins, specks };
}

function paintStone(ctx, W, H, mm, plan, mode) {
  const base = mm.base || '#e7e4de';
  const grain = mm.grain || '#b8b3aa';

  if (mode === MODE_COLOR) { ctx.fillStyle = base; ctx.fillRect(0, 0, W, H); }
  else if (mode === MODE_HEIGHT) { ctx.fillStyle = '#7c7c7c'; ctx.fillRect(0, 0, W, H); }
  /* 抛光岩板：整体略光滑，靠粗糙度图做出"亮哑不均" */
  else { ctx.fillStyle = 'rgb(72,72,72)'; ctx.fillRect(0, 0, W, H); }

  plan.veins.forEach((v) => {
    if (mode === MODE_COLOR) { ctx.strokeStyle = grain; ctx.globalAlpha = v.a; ctx.lineWidth = v.lw; }
    else if (mode === MODE_HEIGHT) { ctx.strokeStyle = '#6e6e6e'; ctx.globalAlpha = 0.4; ctx.lineWidth = v.lw; }
    else { ctx.strokeStyle = '#9a9a9a'; ctx.globalAlpha = 0.35; ctx.lineWidth = v.lw * 1.4; }
    ctx.beginPath();
    v.pts.forEach(([x, y], i) => { if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
    ctx.stroke();
  });

  plan.specks.forEach((s) => {
    if (mode === MODE_COLOR) { ctx.fillStyle = s.v > 0.5 ? grain : '#ffffff'; ctx.globalAlpha = 0.04 + s.v * 0.12; }
    else if (mode === MODE_HEIGHT) { ctx.fillStyle = s.v > 0.5 ? '#6a6a6a' : '#909090'; ctx.globalAlpha = 0.25; }
    else { ctx.fillStyle = s.v > 0.5 ? '#8c8c8c' : '#c8c8c8'; ctx.globalAlpha = 0.3; }
    ctx.fillRect(s.x, s.y, 1.4, 1.4);
  });
  ctx.globalAlpha = 1;
}

/* ---------------- 布纹 ---------------- */
function paintFabric(ctx, W, H, mm, plan, mode) {
  const base = mm.base || '#cdbfa8';
  const grain = mm.grain || '#b8a88f';
  const step = W / 42;

  if (mode === MODE_COLOR) { ctx.fillStyle = base; ctx.fillRect(0, 0, W, H); }
  else if (mode === MODE_HEIGHT) { ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, W, H); }
  else { ctx.fillStyle = 'rgb(228,228,228)'; ctx.fillRect(0, 0, W, H); }

  for (let i = 0; i < W; i += step) {
    if (mode === MODE_COLOR) { ctx.strokeStyle = grain; ctx.globalAlpha = 0.3; }
    else if (mode === MODE_HEIGHT) { ctx.strokeStyle = i % (step * 2) < step ? '#a0a0a0' : '#606060'; ctx.globalAlpha = 0.5; }
    else { ctx.strokeStyle = '#f0f0f0'; ctx.globalAlpha = 0.5; }
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, i + 0.5); ctx.lineTo(W, i + 0.5); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(i + 0.5, 0); ctx.lineTo(i + 0.5, H); ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/* ---------------- 金属拉丝 ---------------- */
function planMetal(W, H) {
  const rnd = rng(SEED + 13);
  const lines = [];
  for (let i = 0; i < 190; i++) lines.push({ y: rnd() * H, v: rnd() });
  return { lines };
}

function paintMetal(ctx, W, H, mm, plan, mode) {
  const base = mm.base || '#c8ccd2';
  const grain = mm.grain || '#9aa0a8';

  if (mode === MODE_COLOR) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, base);
    g.addColorStop(0.45, '#eef1f5');
    g.addColorStop(0.55, base);
    g.addColorStop(1, grain);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  } else if (mode === MODE_HEIGHT) {
    ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, W, H);
  } else {
    ctx.fillStyle = 'rgb(64,64,64)'; ctx.fillRect(0, 0, W, H);
  }

  plan.lines.forEach((l) => {
    if (mode === MODE_COLOR) { ctx.strokeStyle = l.v > 0.5 ? '#ffffff' : grain; ctx.globalAlpha = 0.14; }
    else if (mode === MODE_HEIGHT) { ctx.strokeStyle = l.v > 0.5 ? '#8a8a8a' : '#767676'; ctx.globalAlpha = 0.5; }
    else { ctx.strokeStyle = l.v > 0.5 ? '#5a5a5a' : '#787878'; ctx.globalAlpha = 0.6; }
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, l.y); ctx.lineTo(W, l.y); ctx.stroke();
  });
  ctx.globalAlpha = 1;
}

/* ---------------- 格栅 ---------------- */
function paintGrille(ctx, W, H, mm, plan, mode) {
  const base = mm.base || '#d9b98a';
  const step = W / 8;

  if (mode === MODE_COLOR) { ctx.fillStyle = '#3a3128'; ctx.fillRect(0, 0, W, H); }
  else { ctx.fillStyle = '#3a3a3a'; ctx.fillRect(0, 0, W, H); }

  for (let x = step * 0.16; x < W; x += step) {
    const bw = step * 0.62;
    if (mode === MODE_COLOR) {
      const g = ctx.createLinearGradient(x, 0, x + bw, 0);
      g.addColorStop(0, base);
      g.addColorStop(0.5, '#efd6ac');
      g.addColorStop(1, '#b8935f');
      ctx.fillStyle = g;
    } else if (mode === MODE_HEIGHT) {
      ctx.fillStyle = '#d0d0d0';
    } else {
      ctx.fillStyle = 'rgb(128,128,128)';
    }
    ctx.fillRect(x, 0, bw, H);
  }
}

/* ---------------- 生成三张画布 ---------------- */
const PAINTERS = {
  wood: { plan: planWood, paint: paintWood },
  stone: { plan: planStone, paint: paintStone },
  fabric: { plan: () => ({}), paint: paintFabric },
  metal: { plan: planMetal, paint: paintMetal },
  grille: { plan: () => ({}), paint: paintGrille },
};

function buildSurface(key) {
  if (texCache.has(key)) return texCache.get(key);
  const mm = MATERIALS[key] || MATERIALS.cream;
  const def = PAINTERS[mm.render];
  if (!def) { texCache.set(key, null); return null; }

  const W = TEX_SIZE;
  const H = mm.render === 'metal' ? TEX_SIZE / 2 : TEX_SIZE;
  const plan = def.plan(W, H);

  const layers = {};
  [MODE_COLOR, MODE_HEIGHT, MODE_ROUGH].forEach((mode) => {
    const { c, ctx } = canvas2d(W, H);
    def.paint(ctx, W, H, mm, plan, mode);
    layers[mode] = c;
  });

  const set = {
    color: layers[MODE_COLOR],
    normal: normalFromHeight(layers[MODE_HEIGHT], 2.6),
    rough: layers[MODE_ROUGH],
  };
  texCache.set(key, set);
  return set;
}

/* 高度图 → 切线空间法线图（Sobel 梯度） */
function normalFromHeight(hCanvas, strength) {
  const W = hCanvas.width, H = hCanvas.height;
  const src = hCanvas.getContext('2d').getImageData(0, 0, W, H).data;
  const { c, ctx } = canvas2d(W, H);
  const out = ctx.createImageData(W, H);
  const at = (x, y) => {
    const xx = (x + W) % W;
    const yy = (y + H) % H;
    return src[(yy * W + xx) * 4] / 255;
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      let nx = -dx, ny = dy, nz = 1;
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= len; ny /= len; nz /= len;
      const i = (y * W + x) * 4;
      out.data[i] = Math.round((nx * 0.5 + 0.5) * 255);
      out.data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out.data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out.data[i + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  return c;
}

/* ---------------- 贴图实例（按尺寸设 repeat） ---------------- */
function makeTexture(THREE, canvas, rx, ry, srgb) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = 8;
  t.needsUpdate = true;
  if (srgb && 'colorSpace' in t) t.colorSpace = THREE.SRGBColorSpace || 'srgb';
  return t;
}

const NORMAL_SCALE = { wood: 0.7, stone: 0.32, fabric: 0.9, metal: 0.25, grille: 1.2 };

function pbrTextures(THREE, key, rx, ry) {
  const set = buildSurface(key);
  if (!set) return null;
  return {
    map: makeTexture(THREE, set.color, rx, ry, true),
    normalMap: makeTexture(THREE, set.normal, rx, ry, false),
    roughnessMap: makeTexture(THREE, set.rough, rx, ry, false),
  };
}

/* ---------------- 对外接口 ---------------- */

/**
 * 取材质（带 PBR 贴图），全局缓存
 * @param {object} THREE
 * @param {string} key 材质 key
 * @param {object} [opt] { roughness, metalness, repeat }
 */
export function getMat(THREE, key, opt = {}) {
  const ck = `${key}|${opt.roughness ?? ''}|${opt.metalness ?? ''}|${opt.repeat ?? ''}`;
  if (matCache.has(ck)) return matCache.get(ck);
  const mm = MATERIALS[key] || MATERIALS.cream;

  /* 玻璃 / 镜面 */
  if (mm.render === 'glass') {
    const mat = new THREE.MeshPhysicalMaterial({
      color: 0xcfe2f0,
      transparent: true,
      opacity: key === 'mirror' ? 0.55 : 0.34,
      roughness: key === 'mirror' ? 0.04 : 0.06,
      metalness: key === 'mirror' ? 0.95 : 0.1,
      transmission: key === 'mirror' ? 0 : 0.7,
      thickness: 0.05,
      envMapIntensity: 1.25,
      side: THREE.DoubleSide,
    });
    matCache.set(ck, mat);
    return mat;
  }

  const tex = pbrTextures(THREE, key, opt.repeat || 2, opt.repeat || 2);
  if (!tex) {
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(mm.color || mm.base || '#dddddd').getHex(),
      roughness: opt.roughness ?? 0.62,
      metalness: opt.metalness ?? 0.02,
      envMapIntensity: 0.85,
    });
    matCache.set(ck, mat);
    return mat;
  }

  const mat = new THREE.MeshStandardMaterial({
    map: tex.map,
    normalMap: tex.normalMap,
    normalScale: new THREE.Vector2(NORMAL_SCALE[mm.render] || 0.5, NORMAL_SCALE[mm.render] || 0.5),
    roughnessMap: tex.roughnessMap,
    roughness: opt.roughness ?? 1,
    metalness: opt.metalness ?? (mm.render === 'metal' ? 0.85 : 0.02),
    envMapIntensity: mm.render === 'metal' ? 1.15 : 0.8,
  });
  matCache.set(ck, mat);
  return mat;
}

/**
 * 按板件尺寸取材质：repeat 随尺寸变化，纹理密度才和真实板材一致
 */
export function getMatSized(THREE, key, wU, hU, opt = {}) {
  const mm = MATERIALS[key] || MATERIALS.cream;
  if (!PAINTERS[mm.render]) return getMat(THREE, key, opt);
  const rx = Math.min(4, Math.max(1, Math.round(wU / 4)));
  const ry = Math.min(4, Math.max(1, Math.round(hU / 4)));
  const ck = `${key}|r${rx}x${ry}|${opt.roughness ?? ''}|${opt.metalness ?? ''}`;
  if (matCache.has(ck)) return matCache.get(ck);

  const tex = pbrTextures(THREE, key, rx, ry);
  const mat = new THREE.MeshStandardMaterial({
    map: tex.map,
    normalMap: tex.normalMap,
    normalScale: new THREE.Vector2(NORMAL_SCALE[mm.render] || 0.5, NORMAL_SCALE[mm.render] || 0.5),
    roughnessMap: tex.roughnessMap,
    roughness: opt.roughness ?? 1,
    metalness: opt.metalness ?? (mm.render === 'metal' ? 0.85 : 0.02),
    envMapIntensity: 0.8,
  });
  matCache.set(ck, mat);
  return mat;
}

/**
 * 柜内（背板/层板/竖板）材质：同套贴图 + 压暗，让开放格有纵深
 */
export function getInteriorMat(THREE, key, wU, hU) {
  const mm = MATERIALS[key] || MATERIALS.cream;
  if (!PAINTERS[mm.render]) {
    return new THREE.MeshStandardMaterial({
      color: new THREE.Color(mm.base || mm.color || '#cccccc').multiplyScalar(0.74).getHex(),
      roughness: 0.86,
      metalness: 0.02,
      envMapIntensity: 0.6,
    });
  }
  const rx = Math.min(4, Math.max(1, Math.round(wU / 4)));
  const ry = Math.min(4, Math.max(1, Math.round(hU / 4)));
  const ck = `${key}|in|r${rx}x${ry}`;
  if (matCache.has(ck)) return matCache.get(ck);

  const tex = pbrTextures(THREE, key, rx, ry);
  const mat = new THREE.MeshStandardMaterial({
    map: tex.map,
    normalMap: tex.normalMap,
    normalScale: new THREE.Vector2((NORMAL_SCALE[mm.render] || 0.5) * 0.8, (NORMAL_SCALE[mm.render] || 0.5) * 0.8),
    roughnessMap: tex.roughnessMap,
    color: new THREE.Color(0x8d8d8d),
    roughness: 1,
    metalness: 0.02,
    envMapIntensity: 0.55,
  });
  matCache.set(ck, mat);
  return mat;
}

/* 供回归脚本检查 PBR 是否真的生效 */
export function textureStats(THREE, key) {
  const t = getMat(THREE, key);
  return {
    key,
    hasMap: !!t.map,
    hasNormal: !!t.normalMap,
    hasRough: !!t.roughnessMap,
    normalScale: t.normalScale ? t.normalScale.x : 0,
    size: t.map ? `${t.map.image.width}x${t.map.image.height}` : null,
  };
}

/* =============================================================
 * 陈设贴图（程序化，0 外部资源）
 *
 * 「更真实」不等于堆模型：书脊、屏幕、编织篮这类东西，
 * 造型已经到位了，缺的是表面信息。用 Canvas 现场画 128–256px 的小图，
 * 比引入几 MB 的 GLB 划算得多 —— 离线单文件不会被撑大。
 * 每张图只生成一次（cache），同一类物品共用。
 * ============================================================= */
const decorTexCache = new Map();

function decorCanvas(key) {
  const { c, ctx } = canvas2d(256, 256);
  const r = rng(20261109);
  if (key === 'bookRow') {
    /* 书脊：竖向色带 + 烫金细线，随机宽窄 */
    let x = 0;
    const palette = ['#c96f6f', '#5f88b0', '#e0b164', '#7ba07a', '#9d7bb0', '#cf8f5f', '#6f9aa8'];
    while (x < 256) {
      const w = 10 + Math.floor(r() * 22);
      ctx.fillStyle = palette[Math.floor(r() * palette.length)];
      ctx.fillRect(x, 0, w, 256);
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fillRect(x + 3, 26 + r() * 60, Math.max(1, w - 6), 2);
      ctx.fillRect(x + 3, 150 + r() * 40, Math.max(1, w - 6), 2);
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      ctx.fillRect(x + w - 2, 0, 2, 256);
      x += w;
    }
    ctx.fillStyle = 'rgba(0,0,0,0.10)';
    ctx.fillRect(0, 236, 256, 20);
  } else if (key === 'bookStack') {
    const palette = ['#5f88b0', '#e0b164', '#c96f6f', '#7ba07a'];
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = palette[i];
      ctx.fillRect(0, i * 64, 256, 60);
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.fillRect(0, i * 64 + 50, 256, 2);
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.fillRect(0, i * 64 + 60, 256, 4);
    }
  } else if (key === 'screen') {
    /* 屏幕：深蓝渐变 + 边缘暗角 + 一条高光，模拟关机玻璃 */
    const g = ctx.createLinearGradient(0, 0, 256, 200);
    g.addColorStop(0, '#20313f');
    g.addColorStop(0.45, '#16222c');
    g.addColorStop(1, '#0d151b');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    const v = ctx.createRadialGradient(128, 118, 30, 128, 128, 190);
    v.addColorStop(0, 'rgba(120,165,205,0.22)');
    v.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(150,190,220,0.20)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(20, 190);
    ctx.lineTo(150, 40);
    ctx.stroke();
  } else if (key === 'weave') {
    /* 编织：经纬交织的明暗格 */
    ctx.fillStyle = '#b99a72';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 16) {
      for (let x = 0; x < 256; x += 16) {
        const alt = ((x / 16) + (y / 16)) % 2 === 0;
        ctx.fillStyle = alt ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.14)';
        ctx.fillRect(x + 1, y + 1, 14, 14);
      }
    }
  } else if (key === 'fabric') {
    for (let i = 0; i < 2200; i++) {
      ctx.fillStyle = `rgba(0,0,0,${0.02 + r() * 0.05})`;
      ctx.fillRect(r() * 256, r() * 256, 2, 1);
    }
  } else {
    return null;
  }
  return c;
}

/** 陈设贴图；key: bookRow | bookStack | screen | weave | fabric */
export function getDecorTexture(THREE, key, rx = 1, ry = 1) {
  const ck = key + '|' + rx + 'x' + ry;
  if (decorTexCache.has(ck)) return decorTexCache.get(ck);
  const canvas = decorCanvas(key);
  if (!canvas) return null;
  const tex = makeTexture(THREE, canvas, rx, ry, true);
  decorTexCache.set(ck, tex);
  return tex;
}
