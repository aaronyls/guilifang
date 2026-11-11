/* =============================================================
 * 3D 陈设真实模型资源注册表（P1 → P2/P3）
 *
 * 资产规范见 src/core/modelSources.json，可交付清单见 src/core/modelManifest.json
 * （由 scripts/pack-models.py + optimize-models.py 生成，运行时只认 manifest 里真实存在的件）。
 *
 * 设计目标：
 *   1. 首屏不碰 3D 资源 —— three.js / 加载器 / 模型全部按需（见 Canvas3D 的 v-if）
 *   2. 按品类懒加载 + 并发上限 2 + 就绪后定点替换占位，不整场重建
 *   3. 两套压缩产物：
 *      · 离线单文件版：内联 WebP 变体（浏览器原生解码）+ Draco 几何，
 *        Draco 解码器以 Blob URL 提供，file:// 下不产生任何外部请求
 *      · 公网 / dev：优先 KTX2/Basis 纹理变体（KTX2Loader + transcoder），
 *        失败自动回落 WebP 变体，再失败回落程序化几何
 *   4. 工程纪律：模型归一（底面 / 正面 / w-h-d 对齐）、必须有降级、体积守门
 * ============================================================= */
import { DECOR_BY_ID } from '../data/decor.js';
import MANIFEST from './modelManifest.json';

/* kind → 资源位置与目标尺寸。唯一真相源是 modelManifest.json */
const REGISTRY = {};
MANIFEST.models.forEach((m) => {
  REGISTRY[m.kind] = {
    url: 'models/decor/' + m.kind + '.glb',
    ktx2Url: (MANIFEST.ktx2 || []).includes(m.kind)
      ? 'models/decor/ktx2/' + m.kind + '.glb'
      : null,
    target: m.target,
    group: m.group,
    phase: m.phase,
    slug: m.slug,
  };
});

/* 同时最多加载几个模型（排队，避免 43 件一起抢带宽 / 抢解码线程） */
const MAX_CONCURRENT = 2;

const cache = new Map(); // kind -> { state, scene, size, raw, fit, error }
let loaderPromise = null;

/* 等待队列：{ kind, priority, resolve }，priority 越小越先 */
const queue = [];
let active = 0;

/* 进度订阅者（状态栏用它显示「模型加载中 2/43」） */
const listeners = new Set();

const BASE = import.meta.env.BASE_URL;

function emit() {
  const st = progressState();
  listeners.forEach((fn) => {
    try { fn(st); } catch (e) { /* 订阅者出错不影响加载 */ }
  });
}

/** 当前加载进度汇总 */
export function progressState() {
  const kinds = Object.keys(REGISTRY);
  let loading = 0, ready = 0, failed = 0;
  kinds.forEach((k) => {
    const c = cache.get(k);
    if (!c) return;
    if (c.state === 'loading') loading++;
    else if (c.state === 'ready') ready++;
    else if (c.state === 'failed') failed++;
  });
  return { total: kinds.length, loading, ready, failed, queued: queue.length };
}

/** 订阅进度变化，返回取消订阅函数 */
export function onProgress(fn) {
  listeners.add(fn);
  fn(progressState());
  return () => listeners.delete(fn);
}

function loadScript(src) {
  return new Promise((resolve) => {
    const el = document.createElement('script');
    el.src = src;
    el.onload = () => resolve(true);
    el.onerror = () => resolve(false);
    document.head.appendChild(el);
  });
}

function isFileProtocol() {
  return typeof location !== 'undefined' && location.protocol === 'file:';
}
function isOfflineBundle() {
  return typeof document !== 'undefined' && !!document.getElementById('glf-inline-models');
}

/* 取一份 UMD 加载器：优先执行单文件版里的内联副本，否则从 vendors/ 动态拉 */
async function ensureVendor(THREE, name, file, prop) {
  if (THREE[prop]) return true;
  const boot = typeof window !== 'undefined' ? window.__GLF_BOOT : null;
  if (boot && boot.hasVendor(name)) {
    boot.runVendor(name);
    if (THREE[prop]) return true;
  }
  await loadScript(BASE + 'vendors/three/' + file);
  return !!THREE[prop];
}

/* 解码器加载用的 LoadingManager：单文件版把 decoder 文件名换成内联 Blob URL。
   DRACOLoader / KTX2Loader 内部都是 new FileLoader(this.manager)，
   setURLModifier 就能在不改 three 源码的前提下避开 file:// 的 fetch 限制。 */
function decoderManager(THREE) {
  const manager = new THREE.LoadingManager();
  const boot = typeof window !== 'undefined' ? window.__GLF_BOOT : null;
  if (!boot || !boot.blobUrl) return manager;
  const MAP = {
    'draco_decoder.js': 'dracoDecoder',
    'draco_decoder.wasm': 'dracoDecoderWasm',
    'draco_wasm_wrapper.js': 'dracoWasmWrapper',
    'basis_transcoder.js': 'basisTranscoderJs',
    'basis_transcoder.wasm': 'basisTranscoderWasm',
  };
  manager.setURLModifier((url) => {
    const name = (url.split('/').pop() || '').split('?')[0];
    return MAP[name] ? (boot.blobUrl(MAP[name]) || url) : url;
  });
  return manager;
}

/* 懒加载 GLTFLoader + DRACOLoader（+ 在线通道的 KTX2Loader） */
function ensureLoader(THREE, renderer) {
  if (!loaderPromise) {
    loaderPromise = (async () => {
      await ensureVendor(THREE, 'gltf', 'GLTFLoader.js', 'GLTFLoader');
      await ensureVendor(THREE, 'draco', 'DRACOLoader.js', 'DRACOLoader');
      if (!THREE.GLTFLoader) return null;
      const gltf = new THREE.GLTFLoader();
      if (THREE.DRACOLoader) {
        const draco = new THREE.DRACOLoader(decoderManager(THREE));
        draco.setDecoderPath(BASE + 'vendors/three/draco/');
        // js 解码器：避免 wasm 在 file:// 下再发一次 fetch
        draco.setDecoderConfig({ type: 'js' });
        gltf.setDRACOLoader(draco);
      }
      /* KTX2 变体只走公网：离线单文件版内联的是 WebP 版，
         不该为了一个用不上的加载器在 file:// 下产生 404。 */
      if (!isFileProtocol() && !isOfflineBundle()) {
        await ensureVendor(THREE, 'ktx2', 'KTX2Loader.js', 'KTX2Loader');
        if (THREE.KTX2Loader && renderer) {
          try {
            const ktx2 = new THREE.KTX2Loader(decoderManager(THREE));
            ktx2.setTranscoderPath(BASE + 'vendors/three/basis/');
            ktx2.detectSupport(renderer);
            gltf.setKTX2Loader(ktx2);
          } catch (e) {
            // 不支持压缩纹理的 GPU：GLTFLoader 会自动回落普通纹理路径
            if (window.console) console.warn('[assets3d] KTX2 不可用，回退 WebP', e);
          }
        }
      }
      return gltf;
    })();
  }
  return loaderPromise;
}

/* ---------------- 取模型二进制 ---------------- */

/* 离线单文件版：base64 以 JSON 文本惰性放在 <script id="glf-inline-models">，
   首屏完全不解析；第一次请求某个品类时才 JSON.parse 一次并缓存。 */
let inlineParsed = null;
function inlineModels() {
  if (typeof window === 'undefined') return null;
  if (window.__GLB_BLOB) return window.__GLB_BLOB;
  if (inlineParsed) return inlineParsed;
  const node = document.getElementById('glf-inline-models');
  if (!node) return null;
  try {
    inlineParsed = JSON.parse(node.textContent);
    window.__GLB_BLOB = inlineParsed;   // 保留全局出口，便于控制台 / 回归脚本核对
  } catch (e) {
    inlineParsed = {};
    if (window.console) console.error('[assets3d] 内联模型数据解析失败', e);
  }
  return inlineParsed;
}

function decodeBase64(b64) {
  const bin = atob(b64);
  const buf = new ArrayBuffer(bin.length);
  const u8 = new Uint8Array(buf);
  /* 取的是**解码后**二进制串的字符码，不是 base64 文本的字符码 —— 写错会让模型全成乱码 */
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return buf;
}

function fromInlineBlob(kind) {
  const blob = inlineModels();
  if (!blob || !blob[kind]) return null;
  return decodeBase64(blob[kind]);
}

/* 可依次尝试的数据源。
   离线单文件版：只有内联的 WebP/Draco 一份，零请求；
   公网 / dev：KTX2 优先、WebP 兜底。回退发生在「解析」层而不是只判 fetch 状态，
   因为 KTX2 变体可能下载成功但转码失败（GPU 不支持 / transcoder 缺失）。
   variant 会记进缓存，方便回归脚本核对到底走了哪条通道。 */
function candidatesFor(kind, THREE) {
  const entry = REGISTRY[kind];
  const inline = fromInlineBlob(kind);
  if (inline) return [{ buf: inline, variant: 'inline-webp' }];
  if (isFileProtocol()) return [];
  const out = [];
  if (entry.ktx2Url && THREE && THREE.KTX2Loader) {
    out.push({ url: BASE + entry.ktx2Url, variant: 'ktx2' });
  }
  out.push({ url: BASE + entry.url, variant: 'webp' });
  return out;
}

async function fetchArrayBuffer(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('fetch ' + url + ' -> ' + res.status);
  return res.arrayBuffer();
}

/* 测量原始基准：中心 x/z 与底面 y（不改模型 position —— 平移交给放置方按 scale 换算，
 * 否则 position 会被放置时的 set() 覆盖，模型渲染位置偏离投影点、拾取落空） */
function measure(scene, THREE) {
  const box = new THREE.Box3().setFromObject(scene);
  if (box.isEmpty()) {
    return { size: { x: 0.2, y: 0.2, z: 0.2 }, raw: { cx: 0, bottom: 0, cz: 0 } };
  }
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  return {
    size: { x: size.x, y: size.y, z: size.z },
    raw: { cx: center.x, bottom: box.min.y, cz: center.z },
  };
}

/** 同步取已就绪的模型（clone 由调用方做）。仅缓存 ready 时返回，否则 null。 */
export function getDecorModelSync(THREE, kind) {
  const c = cache.get(kind);
  return c && c.state === 'ready' && c.scene ? c : null;
}

/** 该品类是否登记了真实模型（决定是否要触发异步加载） */
export function hasDecorModel(kind) {
  return !!REGISTRY[kind] && !!DECOR_BY_ID[kind];
}

/* ---------------- 并发队列 ---------------- */

function pump() {
  while (active < MAX_CONCURRENT && queue.length) {
    queue.sort((a, b) => a.priority - b.priority);
    const job = queue.shift();
    active++;
    job.run().finally(() => {
      active--;
      emit();
      pump();
    });
  }
}

/**
 * 异步请求模型；就绪后回调 onReady(kind)（调用方负责替换占位）。
 * 幂等：重复调用不会重复 fetch。失败后标记 failed，不再重试。
 */
export function requestDecorModel(THREE, kind, onReady, opts = {}) {
  if (!REGISTRY[kind]) return null;
  const existing = cache.get(kind);
  if (existing) {
    if (existing.state === 'ready') { onReady && onReady(kind); return existing; }
    if (existing.state === 'loading' || existing.state === 'failed') return existing;
  }
  const c = { state: 'loading', scene: null, size: null };
  cache.set(kind, c);
  emit();

  const run = async () => {
    try {
      const loader = await ensureLoader(THREE, opts.renderer || null);
      if (!loader) { c.state = 'failed'; return c; }
      const candidates = candidatesFor(kind, THREE);
      if (!candidates.length) throw new Error('离线包缺少内置模型数据：' + kind);
      let parsed = null, variant = null, lastErr = null;
      for (const cand of candidates) {
        try {
          const buf = cand.buf || await fetchArrayBuffer(cand.url);
          const gltf = await new Promise((resolve, reject) => {
            loader.parse(buf, '', resolve, reject);
          });
          parsed = gltf;
          variant = cand.variant;
          break;
        } catch (e) {
          lastErr = e;
          /* KTX2 转码失败就继续试 WebP；两次都失败最终降级到程序化几何 */
        }
      }
      if (!parsed) throw lastErr || new Error('no model candidate: ' + kind);
      const scene = parsed.scene || parsed.scenes[0];
      const m = measure(scene, THREE);
      c.scene = scene;
      c.size = m.size;
      c.raw = m.raw;
      /* 尺寸归一记录：运行期按 w/h/d 铺满包围盒，这里留下 native/target 供回归核对 */
      c.fit = { native: m.size, target: REGISTRY[kind].target, group: REGISTRY[kind].group };
      c.variant = variant;
      c.state = 'ready';
      onReady && onReady(kind);
    } catch (e) {
      c.state = 'failed';
      c.error = String(e && e.message || e).slice(0, 200);
      // 静默降级到程序化几何，不打扰用户
    }
    emit();
    return c;
  };

  queue.push({ kind, priority: opts.priority == null ? 100 : opts.priority, run });
  pump();
  return c;
}

/** 预取：把若干品类排进队列（priority 小的先）。 */
export function prefetchDecorModels(THREE, kinds, priority = 50, renderer = null) {
  kinds.forEach((k, i) => {
    if (!hasDecorModel(k)) return;
    requestDecorModel(THREE, k, null, { priority: priority + i, renderer });
  });
}

/* 调试 / 回归：各品类加载状态。 */
export function decorModelState() {
  const out = {};
  cache.forEach((v, k) => {
    out[k] = {
      state: v.state, size: v.size, fit: v.fit,
      variant: v.variant || null, error: v.error || null,
    };
  });
  return out;
}
if (typeof window !== 'undefined' && !window.__decorModelState) {
  window.__decorModelState = () => decorModelState();
  window.__glfModelSpec = () => ({
    total: Object.keys(REGISTRY).length,
    phases: MANIFEST.phases,
    groups: MANIFEST.groups,
    inlineKB: MANIFEST.totalKB,
    ktx2: (MANIFEST.ktx2 || []).length,
    kinds: Object.keys(REGISTRY),
  });
}
