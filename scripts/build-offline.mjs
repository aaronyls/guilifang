#!/usr/bin/env node
/* =============================================================
 * 柜立方 · 离线单文件构建封装（本机专用，Node 实现避免 PowerShell 执行策略限制）
 *
 * 解决两件事（详见 docs/迭代准备-多墙体P0开工.md §2）：
 *   1) 本机 esbuild.exe 在工程根/node_modules 下被权限拒绝 → 自动复制同哈希副本到
 *      qa/tmp/esbuild-bin/ 并注入 ESBUILD_BINARY_PATH 给子进程。
 *   2) 四步构建链漏一步就会产出不可用 dist → 顺序固化，任一步非 0 立即中止。
 *
 * 用法（⚠️ 必须先停 dev server，否则 dist 被文件锁占用）：
 *   node scripts/build-offline.mjs
 *   node scripts/build-offline.mjs --skip-vendor   # 模型没变时可跳过第一步
 * ============================================================= */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { connect } from 'node:net';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const NODE = process.execPath;
const skipVendor = process.argv.includes('--skip-vendor');
const log = (m) => console.log(`[build-offline] ${m}`);

/* ---- 0. dev server 会锁 dist：只提醒，不阻断（可能被其它进程用） ---- */
const portBusy = (port) => new Promise((res) => {
  const s = connect({ port, host: '127.0.0.1' });
  s.once('connect', () => { s.destroy(); res(true); });
  s.once('error', () => res(false));
  s.setTimeout(500, () => { s.destroy(); res(false); });
});
for (const port of [5173, 5183]) {
  if (await portBusy(port)) log(`⚠️ 端口 ${port} 仍被占用，请确认已停 dev server（否则 dist 可能被锁）`);
}

/* ---- 1. esbuild 权限绕过 ---- */
const binDir = join(ROOT, 'qa/tmp/esbuild-bin');
const src = join(ROOT, 'node_modules/@esbuild/win32-x64/esbuild.exe');
const dst = join(binDir, 'esbuild.exe');
if (!existsSync(src)) throw new Error(`找不到 esbuild 二进制：${src}（请先 npm install）`);
mkdirSync(binDir, { recursive: true });
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
if (!existsSync(dst) || sha(src) !== sha(dst)) {
  copyFileSync(src, dst);
  log(`已刷新 esbuild 副本 → ${dst}`);
}
const env = { ...process.env, ESBUILD_BINARY_PATH: dst };
log(`ESBUILD_BINARY_PATH=${dst}`);

/* ---- 2. 四步构建链（顺序不可调换） ---- */
const steps = [
  ...(skipVendor ? [] : [['vendor-glb', ['scripts/vendor-glb.mjs']]]),
  ['clean-dist', ['scripts/clean-dist.mjs']],
  ['vite build', ['node_modules/vite/bin/vite.js', 'build']],
  ['build-standalone', ['scripts/build-standalone.mjs']],
];
for (const [label, args] of steps) {
  log(`=== ${label} ===`);
  const r = spawnSync(NODE, args, { cwd: ROOT, env, stdio: 'inherit' });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${label} 失败（exit ${r.status}）`);
}

/* ---- 3. 产物核对 ---- */
const out = join(ROOT, 'dist/柜立方-离线单文件版.html');
if (!existsSync(out)) throw new Error('未找到唯一交付物 dist/柜立方-离线单文件版.html');
const size = statSync(out).size;
log('');
log(`✅ 构建完成：${out}`);
log(`   体积：${size} B（${(size / 1024 / 1024).toFixed(2)} MiB）`);
log('   离线冒烟：node qa/_runner.mjs qa/verify-offline.mjs');
