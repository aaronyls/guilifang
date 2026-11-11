// 把 three 的 GLTFLoader / DRACOLoader 从 ESM 转成 UMD，挂到全局 THREE（window.THREE）
// 目的：与 three.min.js（UMD 全局）保持同一个 three 实例，避免打包出第二份 three，
//       且能像 three.min.js 一样被离线单文件版内联。
// 同时复制 draco 解码器（wasm + wrapper）供 DRACOLoader 使用。
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const examples = join(root, 'node_modules', 'three', 'examples', 'jsm');
const dstDir = join(root, 'public', 'vendors', 'three');

function read(p) { return readFileSync(p, 'utf8'); }
function copy(from, to) { mkdirSync(dirname(to), { recursive: true }); copyFileSync(from, to); }
function copyDir(from, to) {
  mkdirSync(to, { recursive: true });
  for (const f of readdirSync(from)) {
    const s = join(from, f), d = join(to, f);
    if (existsSync(s) && statSync(s).isFile()) copyFileSync(s, d); // 只复制文件，跳过子目录（如 draco/gltf）
  }
}

/* ---- 1. GLTFLoader：import → 全局 THREE 解构 ---- */
const gltfSrc = join(examples, 'loaders', 'GLTFLoader.js');
const bguSrc = join(examples, 'utils', 'BufferGeometryUtils.js');
let gltf = read(gltfSrc);

// 提取 toTrianglesDrawMode（GLTFLoader 依赖它，但它单独一个文件）——内联进来
const bgu = read(bguSrc);
const fnStart = bgu.indexOf('function toTrianglesDrawMode');
const fnEnd = bgu.indexOf('\n/**\n * Calculates the morphed attributes', fnStart);
const ttdm = bgu.slice(fnStart, fnEnd)
  .replace(/(?<![A-Za-z])TrianglesDrawMode\b/g, 'GLOBAL_THREE.TrianglesDrawMode')
  .replace(/(?<![A-Za-z])TriangleFanDrawMode\b/g, 'GLOBAL_THREE.TriangleFanDrawMode')
  .replace(/(?<![A-Za-z])TriangleStripDrawMode\b/g, 'GLOBAL_THREE.TriangleStripDrawMode');

gltf = gltf.replace(/import \{[\s\S]*?\} from 'three';/, (m) => m.replace(/^import \{/, 'const {').replace(/\} from 'three';$/, '} = GLOBAL_THREE;'));
gltf = gltf.replace(/import \{ toTrianglesDrawMode \} from '\.\.\/utils\/BufferGeometryUtils\.js';\s*\n/, '');
gltf = gltf.replace(/export \{ GLTFLoader \};\s*$/, '');
gltf += '\n' + ttdm + '\nGLOBAL_THREE.GLTFLoader = GLTFLoader;\n';
const gltfOut = `/* GLTFLoader (UMD, three r160) — 由 scripts/vendor-glb.mjs 自动生成，勿手改 */\n(function (GLOBAL_THREE) {\n${gltf}\n})(typeof window !== 'undefined' ? window.THREE : globalThis.THREE);\n`;
writeFileSync(join(dstDir, 'GLTFLoader.js'), gltfOut, 'utf8');

/* ---- 2. DRACOLoader：import → 全局 THREE 解构 ---- */
let draco = read(join(examples, 'loaders', 'DRACOLoader.js'));
draco = draco.replace(/import \{[\s\S]*?\} from 'three';/, (m) => m.replace(/^import \{/, 'const {').replace(/\} from 'three';$/, '} = GLOBAL_THREE;'));
draco = draco.replace(/export \{ DRACOLoader \};\s*$/, '');
draco += '\nGLOBAL_THREE.DRACOLoader = DRACOLoader;\n';
const dracoOut = `/* DRACOLoader (UMD, three r160) — 由 scripts/vendor-glb.mjs 自动生成，勿手改 */\n(function (GLOBAL_THREE) {\n${draco}\n})(typeof window !== 'undefined' ? window.THREE : globalThis.THREE);\n`;
writeFileSync(join(dstDir, 'DRACOLoader.js'), dracoOut, 'utf8');

/* ---- 3. draco 解码器 ---- */
copyDir(join(examples, 'libs', 'draco'), join(dstDir, 'draco'));

/* ---- 4. KTX2Loader（P3）：依赖多个相对模块，用 esbuild 打成 UMD，
 *     把 'three' 解析成 window.THREE，保证与 three.min.js 是同一个实例。
 *     只服务于公网 / dev 的 KTX2 变体；离线单文件版用 WebP 变体，不加载它。 */
const ktx2Out = join(dstDir, 'KTX2Loader.js');
await build({
  entryPoints: [join(examples, 'loaders', 'KTX2Loader.js')],
  bundle: true,
  format: 'iife',
  globalName: 'THREE_KTX2',
  outfile: ktx2Out,
  logLevel: 'silent',
  plugins: [{
    name: 'three-as-global',
    setup(b) {
      b.onResolve({ filter: /^three$/ }, () => ({ path: 'three', namespace: 'three-global' }));
      b.onLoad({ filter: /.*/, namespace: 'three-global' }, () => ({
        contents: 'module.exports = window.THREE;',
        loader: 'js',
      }));
    },
  }],
});
writeFileSync(ktx2Out, read(ktx2Out) + '\nwindow.THREE.KTX2Loader = THREE_KTX2.KTX2Loader;\n', 'utf8');

/* ---- 5. Basis transcoder（KTX2 运行期解码，在线通道从同目录加载） ---- */
copyDir(join(examples, 'libs', 'basis'), join(dstDir, 'basis'));

console.log('[vendor-glb] GLTFLoader / DRACOLoader / KTX2Loader + draco/ + basis/ 已生成到 public/vendors/three/');
