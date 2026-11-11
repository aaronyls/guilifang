// 把 dist 打包成「离线单文件版」
//
// =============================================================
// 唯一产物：dist/柜立方-离线单文件版.html
//
//   v2.4 起只维护这一个文件（分离版已下线 —— 两个 HTML + models/ 分片
//   对分发和后期维护都是负担）。双击即用、随便拷走都行，不依赖任何同级目录。
//
//   为了「一个文件」不至于拖慢首屏，大资源全部改成**惰性文本**：
//     · three.js / GLTFLoader / DRACOLoader / 43 件 GLB 的 base64
//       / Draco 解码器，一律以 <script type="application/json"> 放在 </body> 前
//     · 浏览器只把它们当文本节点，不编译、不执行、不发请求
//     · 页面一打开就先画出 Loading（index.html 里的纯 HTML/CSS 遮罩）
//       和 2D 操作界面；第一次切到 3D 时才由 window.__GLF_BOOT
//       取出 three 源码执行，并按需解码对应品类的模型
//
// 用法：npm run build:offline （会先跑 vendor-glb.mjs + vite build）
// =============================================================
import { readFileSync, writeFileSync, existsSync, readdirSync, unlinkSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');

/* 兼容旧命令：--inline / --split 已废弃，只打印提示，不再改变产物 */
if (process.argv.includes('--inline') || process.argv.includes('--split')) {
  console.log('[standalone] 提示：--inline / --split 已废弃，现在始终只产出单文件版');
}

const html = readFileSync(join(dist, 'index.html'), 'utf8');
const cssMatch = html.match(/<link[^>]+href="\.\/(assets\/[^"]+\.css)"[^>]*>/);
const jsMatch = html.match(/<script[^>]+src="\.\/(assets\/[^"]+\.js)"[^>]*><\/script>/);

if (!cssMatch || !jsMatch) {
  console.error('[standalone] 未在 dist/index.html 中找到 assets 引用，请先执行 vite build');
  process.exit(1);
}

const css = readFileSync(join(dist, cssMatch[1]), 'utf8');
const js = readFileSync(join(dist, jsMatch[1]), 'utf8');

/* 函数式替换：内联内容里的 $` / $' / $& 不能被当成 replace 占位符 */
const shell = html
  .replace(cssMatch[0], () => `<style>\n${css}\n</style>`)
  .replace(jsMatch[0], () => `<script type="module">\n${js}\n</script>`);

/* ---------- 内联资源（惰性 JSON 文本） ---------- */
function vendor(name) {
  const p = join(dist, 'vendors/three', name);
  if (!existsSync(p)) {
    console.error('[standalone] ✗ 缺少 ' + p + '，请先执行 npm run build:offline');
    process.exit(1);
  }
  return readFileSync(p, 'utf8');
}
const three = vendor('three.min.js');
const gltfLoader = vendor('GLTFLoader.js');
const dracoLoader = vendor('DRACOLoader.js');
/* Draco 几何解码器：离线单文件版必须自带（模型全部走 KHR_draco_mesh_compression） */
const dracoDecoderPath = join(dist, 'vendors/three/draco/draco_decoder.js');
if (!existsSync(dracoDecoderPath)) {
  console.error('[standalone] ✗ 缺少 draco_decoder.js，请先执行 npm run build:offline');
  process.exit(1);
}
const dracoDecoder = readFileSync(dracoDecoderPath);

const modelsDir = join(dist, 'models/decor');
const modelFiles = existsSync(modelsDir)
  ? readdirSync(modelsDir).filter((f) => f.endsWith('.glb'))
  : [];
if (!modelFiles.length) {
  console.error('[standalone] ✗ dist/models/decor 下没有 .glb，模型不会被内联');
  process.exit(1);
}
const glbBlob = {};
modelFiles.forEach((f) => {
  const kind = f.replace(/\.glb$/, '');
  glbBlob[kind] = readFileSync(join(modelsDir, f)).toString('base64');
});

/* JSON 字符串里把 "<" 转义成 \u003c，避免源码内出现 </script> 提前闭合标签；
   JSON.parse 会原样还原，不影响执行。 */
function safeJson(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}
function inlineTag(id, value) {
  return `<script type="application/json" id="${id}">${safeJson(value)}</script>`;
}
/* 二进制解码器以 base64 惰性存放，运行时由 __GLF_BOOT.blobUrl() 转成 Blob URL */
function assetTag(name, bytes, mime) {
  const value = { mime, b64: bytes.toString('base64') };
  return `<script type="application/json" id="glf-asset-${name}">${safeJson(value)}</script>`;
}

const payload = [
  '<!-- 惰性内联资源：仅作文本存放，切到 3D 时才执行 / 解码 -->',
  inlineTag('glf-vendor-three', three),
  inlineTag('glf-vendor-gltf', gltfLoader),
  inlineTag('glf-vendor-draco', dracoLoader),
  inlineTag('glf-inline-models', glbBlob),
  assetTag('dracoDecoder', dracoDecoder, 'text/javascript'),
  '<!-- /惰性内联资源 -->',
].join('\n');

/* 放在 </body> 前：启动 Loading 与 #app 已先解析、先绘制，
   再遇到这几兆文本也不会把首屏卡成白屏。
   ⚠️ 必须用「最后一个 </body>」定位：业务 bundle 内联后，其字符串里
   （designerPack 的 HTML 模板）也含 </body>，replace 第一个会插进
   JS 代码中间，产生 SyntaxError（v3.0 实际踩坑）。 */
if (!shell.includes('</body>')) {
  console.error('[standalone] ✗ dist/index.html 缺少 </body>，无法注入内联资源');
  process.exit(1);
}
const lastBody = shell.lastIndexOf('</body>');
let out = shell.slice(0, lastBody) + payload + '\n' + shell.slice(lastBody);
out = out.replace('<title>', '<title>离线版 · ');

const target = join(dist, '柜立方-离线单文件版.html');
writeFileSync(target, out, 'utf8');
console.log(`[standalone] 已生成 dist/柜立方-离线单文件版.html（${(Buffer.byteLength(out, 'utf8') / 1024 / 1024).toFixed(2)} MB，内联模型 ${modelFiles.length} 件）`);

/* ---------- 清理旧时代的分离版产物 ----------
 * vite build 会清空 dist，但本地残留/手工拷贝仍可能让两个版本同时出现，
 * 用户会拿错文件。这里主动删掉，保证 dist 里只有一份可双击的 HTML。 */
const legacy = join(dist, '柜立方-离线版.html');
if (existsSync(legacy)) {
  unlinkSync(legacy);
  console.log('[standalone] 已移除旧的分离版 HTML（柜立方-离线版.html）');
}
if (existsSync(modelsDir)) {
  readdirSync(modelsDir).filter((f) => f.endsWith('.js')).forEach((f) => {
    unlinkSync(join(modelsDir, f));
  });
}

/* ---------- 交付物自检 ----------
 * 漏生成 / 漏内联 / 少了 Loading，都要在构建时以非零码暴露，
 * 而不是等用户双击打开才发现。 */
const checks = [];
const kb = readFileSync(target).length / 1024;
checks.push(['单文件版已生成', kb >= 4000, `${kb.toFixed(0)} KB`]);
checks.push(['启动 Loading 已内联', out.includes('id="glf-boot"') && out.includes('__GLF_BOOT'), '']);
checks.push(['three.js 惰性内联', out.includes('id="glf-vendor-three"'), '']);
checks.push(['GLTFLoader 惰性内联', out.includes('id="glf-vendor-gltf"'), '']);
checks.push(['DRACOLoader 惰性内联', out.includes('id="glf-vendor-draco"'), '']);
checks.push(['模型数据惰性内联', out.includes('id="glf-inline-models"'), `${modelFiles.length} 件`]);
/* v3.0 防回归：designerPack 的 HTML 模板里也有 </body>，注入必须落在
   文档末尾（惰性资源注释后紧跟 </body></html>），否则就是插进了 JS 代码中间 */
checks.push(['惰性资源注入点位于文档末尾',
  /<!-- \/惰性内联资源 -->\s*<\/body>\s*<\/html>\s*$/.test(out), '']);
checks.push(['业务 CSS/JS 已内联（无外部资源引用）',
  !out.includes('src="./assets/') && !out.includes('href="./assets/'), '']);
checks.push(['dist 中不再有第二个离线 HTML', !existsSync(legacy), '']);
/* P2/P3：资产清单与体积守门（文档工程纪律 3） */
const manifestPath = join(dist, 'models/decor/manifest.json');
let mf = null;
if (existsSync(manifestPath)) {
  mf = JSON.parse(readFileSync(manifestPath, 'utf8'));
  checks.push(['内联模型件数与清单一致', Object.keys(glbBlob).length === mf.total,
    `${Object.keys(glbBlob).length}/${mf.total} 件`]);
  /* 逐件比对 kind：防止漏内联 / 混入 KTX2 子目录产物 / 清单与资源漂移 */
  const want = (mf.models || []).map((m) => m.kind).sort().join(',');
  const got = Object.keys(glbBlob).sort().join(',');
  checks.push(['内联 kind 与 modelManifest 完全一致', got === want,
    got === want ? `${mf.total} 件` : `want=${want.slice(0, 80)}… got=${got.slice(0, 80)}…`]);
  checks.push(['内联资产体积守门', mf.totalKB <= 4096, `${mf.totalKB} KB / 4096 KB`]);
}
checks.push(['Draco 解码器已内联', out.includes('id="glf-asset-dracoDecoder"'), '']);
/* 业务 JS 里必然含字符串 'models/decor/ktx2/'（在线通道的 URL 拼接），
   所以不能拿字符串直接判失败，要查「是否真的有 KTX2 资源被内联 / 被外链」。 */
checks.push(['KTX2 变体与 Basis 转码器不进离线包',
  !out.includes('id="glf-vendor-ktx2"') &&
  !out.includes('id="glf-asset-basisTranscoderJs"') &&
  !out.includes('id="glf-asset-basisTranscoderWasm"') &&
  !/<(?:script|link|img)[^>]+(?:src|href)="[^"]*models\/decor\/ktx2\//.test(out),
  mf ? `离线仅内联 WebP/Draco ${mf.totalKB} KB` : '离线仅内联 WebP/Draco']);

let bad = 0;
checks.forEach(([name, ok, extra]) => {
  console.log(`[standalone] ${ok ? '✓' : '✗'} ${name}${extra ? '（' + extra + '）' : ''}`);
  if (!ok) bad++;
});
if (bad) {
  console.error(`[standalone] 自检未通过（${bad} 项）—— 请检查构建脚本`);
  process.exit(1);
}
console.log('[standalone] 完成：只需分发 dist/柜立方-离线单文件版.html 这一个文件');
