// 将 three 的本地 ES Module 构建产物复制到 public/vendors/，保证离线可运行
import { mkdirSync, copyFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');

const srcDir = join(root, 'node_modules', 'three', 'build');
const dstDir = join(root, 'public', 'vendors', 'three');

function copyRecursive(from, to) {
  if (!existsSync(from)) return false;
  if (statSync(from).isDirectory()) {
    mkdirSync(to, { recursive: true });
    for (const f of readdirSync(from)) {
      copyRecursive(join(from, f), join(to, f));
    }
  } else {
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(from, to);
  }
  return true;
}

if (!existsSync(srcDir)) {
  console.warn('[copy-vendors] 未找到 node_modules/three/build，跳过（可运行 npm install 后重试）');
  process.exit(0);
}

// 复制 three.min.js（UMD，全局 window.THREE，通过 <script> 标签离线加载，避免 Vite 对 public 模块的转换限制）
const copiedMin = copyRecursive(join(srcDir, 'three.min.js'), join(dstDir, 'three.min.js'));
// 同时保留 ES Module 版本供参考
copyRecursive(join(srcDir, 'three.module.js'), join(dstDir, 'three.module.js'));
console.log(copiedMin
  ? '[copy-vendors] three.min.js / three.module.js 已复制到 public/vendors/three/'
  : '[copy-vendors] three 复制失败');
