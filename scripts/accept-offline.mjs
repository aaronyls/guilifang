#!/usr/bin/env node
/* =============================================================
 * 柜立方 · 每轮编码后的「人工验收」入口
 *
 * 一条命令完成：构建离线单文件 → 离线冒烟（verify-offline）→ 用默认浏览器打开。
 * 这是本项目约定的交付验收流程：每轮编码结束都必须能双击/直接打开的同一个 HTML。
 *
 * 用法：
 *   node scripts/accept-offline.mjs              # 构建 + 冒烟 + 打开（默认）
 *   node scripts/accept-offline.mjs --no-build   # 只用现有 dist，冒烟后打开
 *   node scripts/accept-offline.mjs --no-open    # 只构建+冒烟，不打开
 *   node scripts/accept-offline.mjs --no-smoke   # 跳过冒烟（仅构建+打开）
 *
 * 注意：
 *   - 构建前必须停掉 dev server（dist 会被锁），脚本会先探测 5173/5183 并提示。
 *   - 冒烟失败仍会打开文件（方便人眼排查），但退出码非 0 并打印失败断言。
 * ============================================================= */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { connect } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const NODE = process.execPath;
const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const OUT = join(ROOT, 'dist/柜立方-离线单文件版.html');
const log = (m) => console.log(`[accept] ${m}`);

const portBusy = (port) => new Promise((res) => {
  const s = connect({ port, host: '127.0.0.1' });
  s.once('connect', () => { s.destroy(); res(true); });
  s.once('error', () => res(false));
  s.setTimeout(500, () => { s.destroy(); res(false); });
});

for (const port of [5173, 5183, 5184]) {
  if (await portBusy(port)) log(`⚠️ 端口 ${port} 被占用，请确认已停 dev server（否则构建可能失败）`);
}

/* ---- 1. 构建 ---- */
if (!has('--no-build')) {
  log('构建离线单文件（scripts/build-offline.mjs）…');
  const r = spawnSync(NODE, ['scripts/build-offline.mjs'], { cwd: ROOT, stdio: 'inherit' });
  if (r.status !== 0) {
    console.error('[accept] ✗ 构建失败，终止');
    process.exit(r.status || 1);
  }
}
if (!existsSync(OUT)) {
  console.error(`[accept] ✗ 未找到产物：${OUT}`);
  process.exit(1);
}

/* ---- 2. 离线冒烟 ---- */
let fail = 0;
if (!has('--no-smoke')) {
  log('离线冒烟（qa/verify-offline.mjs）…');
  const r = spawnSync(NODE, ['qa/_runner.mjs', 'qa/verify-offline.mjs'], { cwd: ROOT, stdio: 'pipe', encoding: 'utf8' });
  const lines = `${r.stdout || ''}${r.stderr || ''}`.split(/\r?\n/);
  lines.filter((l) => /^### TALLY|^FAIL \|/.test(l)).forEach((l) => log(l));
  fail = (r.stdout || '').match(/^FAIL \|/gm)?.length || 0;
  if (r.status !== 0 || fail > 0) {
    console.error(`[accept] ✗ 离线冒烟未通过（exit=${r.status}, FAIL=${fail}）`);
  }
}

/* ---- 3. 产物信息 ---- */
const size = statSync(OUT).size;
const sha = createHash('sha256').update(readFileSync(OUT)).digest('hex').slice(0, 16);
log(`产物：${OUT}`);
log(`体积：${size} B（${(size / 1024 / 1024).toFixed(2)} MiB）｜ sha256:${sha}…`);
log(`修改时间：${statSync(OUT).mtime.toLocaleString('zh-CN')}`);

/* ---- 4. 浏览器打开（file://，零外部请求） ---- */
if (!has('--no-open')) {
  let r;
  if (process.platform === 'win32') {
    r = spawnSync('cmd.exe', ['/c', 'start', '', OUT], { cwd: ROOT, windowsHide: true });
  } else if (process.platform === 'darwin') {
    r = spawnSync('open', [OUT]);
  } else {
    r = spawnSync('xdg-open', [OUT]);
  }
  if (r.status !== 0) console.error('[accept] ⚠️ 自动打开浏览器失败，请手动双击上面的产物路径');
  else log('已在默认浏览器打开，请人工验收');
}

process.exit(fail > 0 ? 1 : 0);
