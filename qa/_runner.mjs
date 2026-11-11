#!/usr/bin/env node
/* =============================================================
 * 柜立方 · QA 统一 runner（替代缺失的 playwright-cli）
 *
 * 背景：手册里的回归命令是 playwright-cli，本机没有该命令。
 * 本 runner 直接驱动 Playwright，兼容既有 qa/*.js|*.mjs 的两种形态：
 *   1) 浏览器脚本：文件内容基本是裸箭头函数 `async (page) => { ...; return log; }`
 *      （前面可带块注释）→ 读文件 → `(0, eval)('(' + src + ')')` → `await fn(page)`。
 *   2) Node 单测：`qa/unit-*.mjs`（直接 `import '../src/...'` + console.log + exit code）
 *      → 在临时副本里执行（不改原文件），回收 stdout。
 *
 * 用法：
 *   node qa/_runner.mjs <脚本...>               例：node qa/_runner.mjs qa/regression.js
 *   node qa/_runner.mjs --all                   跑全部在线回归 + 单测（顺序固定）
 *   node qa/_runner.mjs qa/verify-offline.mjs   跑离线单文件冒烟（file://，需先构建 dist）
 *
 * 常用参数：
 *   --base <url>       浏览器脚本的引导 URL，默认 http://127.0.0.1:5183/?fresh=1
 *                      （只对自身没有 page.goto 的脚本做引导导航；显式给 about:blank 时跳过）
 *   --channel <name>   浏览器通道：不填=依次尝试 自带 headless shell → 自带完整 chromium → 系统 msedge
 *                      （本机已验证自带 chromium/headless shell 均可用，版本 158.0.8127.18）
 *   --viewport WxH     默认 1500x940（与既有脚本里 setViewportSize 一致）
 *   --timeout <ms>     单个脚本超时，默认 240000
 *   --headed           显示浏览器窗口
 *   --no-pathmap       禁止把脚本里硬编码的旧工程绝对路径改写到本仓库
 *   --mode auto|browser|node   强制执行方式（默认自动识别）
 *   --keep-temp        保留 Node 单测临时副本（系统临时目录 glf-qa-runner）
 *   --verbose          打印页面 console/pageerror 明细
 *
 * 输出：逐行 PASS | / FAIL | 断言；每套结尾 `### TALLY PASS=n FAIL=m SCRIPT=<path>`；
 *       多套时结尾 `### TOTAL PASS=n FAIL=m SCRIPTS=k`。
 *
 * 路径改写（默认开启，原因：脚本来自旧工作目录，硬编码了旧绝对路径）：
 *   file:///D:/ProgramData/WorkBuddy/2026-11-05-18-07-16/guilifang/...
 *   D:/ProgramData/WorkBuddy/2026-11-05-18-07-16/guilifang/...（截图等本地路径）
 *     → 本仓库根目录（路径含中文，file:// 形式按段 URL 编码）
 *   只改内存中的源码文本，qa/ 下既有脚本一个字节都不动。
 * ============================================================= */
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname, resolve, relative, basename } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, '..');
const LEGACY_DIR = 'D:/ProgramData/WorkBuddy/2026-11-05-18-07-16/guilifang';

/* ---------------- 参数解析 ---------------- */
const opts = {
  base: 'http://127.0.0.1:5183/?fresh=1',
  channel: '',
  viewport: { width: 1500, height: 940 },
  timeout: 240000,
  headed: false,
  pathmap: true,
  mode: 'auto',
  keepTemp: false,
  verbose: false,
  all: false,
  scripts: [],
};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a === '--all') opts.all = true;
  else if (a === '--headed') opts.headed = true;
  else if (a === '--no-pathmap') opts.pathmap = false;
  else if (a === '--keep-temp') opts.keepTemp = true;
  else if (a === '--verbose') opts.verbose = true;
  else if (a === '--base') opts.base = process.argv[++i];
  else if (a === '--channel') opts.channel = process.argv[++i];
  else if (a === '--timeout') opts.timeout = Number(process.argv[++i]);
  else if (a === '--mode') opts.mode = process.argv[++i];
  else if (a === '--viewport') {
    const m = /^(\d+)x(\d+)$/.exec(process.argv[++i] || '');
    if (!m) fail('--viewport 需要 WxH，例如 1500x940');
    opts.viewport = { width: Number(m[1]), height: Number(m[2]) };
  } else if (a.startsWith('--')) fail('未知参数：' + a);
  else opts.scripts.push(a);
}

function fail(msg) {
  console.error('[runner] ' + msg);
  process.exit(2);
}

if (opts.all) {
  const qaDir = here;
  const names = readdirSafe(qaDir);
  const reg = names
    .filter((n) => /^regression\d*(?:-[^/]+)?\.(?:js|mjs)$/.test(n))
    .sort((a, b) => numOf(a) - numOf(b) || a.localeCompare(b));
  const units = names.filter((n) => /^unit-.*\.mjs$/.test(n)).sort();
  for (const n of [...reg, ...units]) opts.scripts.push(join('qa', n));
  if (!opts.scripts.length) fail('--all 没找到 regression*/unit-* 脚本');
}
function numOf(n) {
  const m = /^regression(\d+)/.exec(n);
  return m ? Number(m[1]) : 1; // regression.js 视为 1
}
function readdirSafe(dir) {
  try { return readdirSync(dir); } catch { return []; }
}

if (!opts.scripts.length) {
  console.log('用法：node qa/_runner.mjs <脚本...> [--all] [--base <url>] [--channel chromium|msedge] ...');
  process.exit(2);
}
if (opts.base === 'about:blank') opts.base = '';

/* ---------------- 源码路径改写 ---------------- */
const newDir = ROOT.replace(/\\/g, '/');
const urlDir = newDir.split('/').map((s, i) => (i === 0 ? s : encodeURIComponent(s))).join('/');
function rewriteBrowserSrc(src) {
  if (!opts.pathmap) return src;
  return src
    .split('file:///' + LEGACY_DIR).join('file:///' + urlDir)
    .split(LEGACY_DIR).join(newDir)
    .split('D:\\ProgramData\\WorkBuddy\\2026-11-05-18-07-16\\guilifang').join(ROOT);
}
function rewriteNodeSrc(src, tempFile) {
  if (!opts.pathmap) return src;
  /* Node 单测放系统临时目录（不落在仓库里，避免 vite dev server 的文件监听被临时文件干扰），
   * 因此 import 说明符改成绝对 file:// URL（Node 支持百分号编码的 file URL）。 */
  const baseUrl = 'file:///' + urlDir + '/';
  let out = src.split('file:///' + LEGACY_DIR + '/').join(baseUrl);
  out = out.split(LEGACY_DIR + '/').join(baseUrl);
  out = out.split(LEGACY_DIR).join('file:///' + urlDir);
  out = out.split('D:\\ProgramData\\WorkBuddy\\2026-11-05-18-07-16\\guilifang').join('file:///' + urlDir);
  /* 原本放 qa/ 下的相对 import '../src/...' → 改成绝对 file URL */
  out = out.split("'../src/").join("'" + baseUrl + 'src/');
  out = out.split('"../src/').join('"' + baseUrl + 'src/');
  return out;
}

/* ---------------- 通用工具 ---------------- */
function detectMode(file, src) {
  if (opts.mode !== 'auto') return opts.mode;
  const body = src.replace(/^\s*\/\*[\s\S]*?\*\//, '').trimStart();
  if (/^async\s*(?:\(|\w)/.test(body)) return 'browser';
  if (/^\s*(?:import|export|const|let|var|function|\/\/)/m.test(body) && !/page\.evaluate/.test(src.slice(0, 800))) return 'node';
  return /page\.evaluate|page\.goto|page\.locator|page\.getByRole/.test(src) ? 'browser' : 'node';
}

function normalizeResult(res) {
  if (res == null) return [];
  let v = res;
  if (typeof v === 'string') {
    const t = v.trim();
    if (t.startsWith('[')) {
      try { v = JSON.parse(t); } catch { return t.split(/\r?\n/).map((s) => s.trimEnd()).filter(Boolean); }
    } else {
      return t.split(/\r?\n/).map((s) => s.trimEnd()).filter(Boolean);
    }
  }
  if (!Array.isArray(v)) return [typeof v === 'object' ? JSON.stringify(v) : String(v)];
  return v.map((x) => {
    if (typeof x === 'string') return x;
    if (x && typeof x === 'object' && 'n' in x) {
      return `${x.pass ? 'PASS' : 'FAIL'} | ${x.n}${x.extra ? ' | ' + x.extra : ''}`;
    }
    return JSON.stringify(x);
  });
}

function tally(lines) {
  let p = 0, f = 0;
  for (const l of lines) {
    if (/^PASS\s*\|/.test(l)) p++;
    else if (/^FAIL\s*\|/.test(l)) f++;
  }
  return { p, f };
}

function withTimeout(promise, ms, label) {
  let timer;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`脚本超时（>${ms}ms）：${label}`)), ms); }),
  ]);
}

/* ---------------- 浏览器执行 ---------------- */
async function launchBrowser() {
  const { chromium } = await import('playwright');
  const args = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  const tries = [];
  if (opts.channel) tries.push(opts.channel);
  /* '' = Playwright 自带 headless shell；'chromium' = 自带完整 Chromium（headless=new）；
   * 'msedge' = 系统 Edge 兜底（本机已确认存在）。 */
  else tries.push('', 'chromium', 'msedge');
  let lastErr;
  for (const channel of tries) {
    try {
      const b = await chromium.launch({
        headless: !opts.headed,
        args,
        ...(channel ? { channel } : {}),
      });
      console.log(`[runner] browser=chromium${channel ? ' channel=' + channel : ''} viewport=${opts.viewport.width}x${opts.viewport.height}`);
      return b;
    } catch (e) {
      lastErr = e;
      console.log(`[runner] 启动 ${channel || 'chromium(自带)'} 失败：${String(e.message || e).split('\n')[0]}`);
    }
  }
  throw lastErr;
}

async function runBrowserScript(browser, file, src) {
  const pageErrors = [];
  const consoleErrors = [];
  const ctx = await browser.newContext({ viewport: opts.viewport });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 300)));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300)); });
  /* 页面级默认超时；脚本里自己的 waitForTimeout 不受影响 */
  page.setDefaultTimeout(30000);
  page.setDefaultNavigationTimeout(60000);

  let lines = [];
  let thrown = null;
  try {
    /* 老脚本大多自己 goto；没有 goto 的（regression.js / 2 / 3 / 5~11 等）靠这里引导 */
    if (opts.base && !/page\.goto\s*\(/.test(src)) {
      await page.goto(opts.base, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(600);
    }
    const injected = src.replace(/const (log|R) = \[\];/, 'const $1 = []; globalThis.__QA_LOG = $1;');
    delete globalThis.__QA_LOG;
    const fn = (0, eval)('(' + injected + ')');
    const res = await withTimeout(fn(page), opts.timeout, file);
    lines = normalizeResult(res);
  } catch (e) {
    thrown = e;
    const stash = globalThis.__QA_LOG;
    if (stash) lines = normalizeResult(stash);
    lines.push(`FAIL | [runner] 脚本异常中断：${String(e.message || e).split('\n')[0]}`);
  } finally {
    if (opts.verbose || thrown) {
      pageErrors.slice(0, 5).forEach((t) => console.log('[runner] pageerror: ' + t));
      consoleErrors.slice(0, 5).forEach((t) => console.log('[runner] console.error: ' + t));
    }
    if (thrown && opts.verbose) console.log('[runner] stack: ' + String(thrown.stack || thrown).split('\n').slice(0, 8).join('\n[runner]   '));
    await ctx.close().catch(() => {});
  }
  return lines;
}

/* ---------------- Node 单测执行 ---------------- */
function runNodeScript(file, src) {
  const tmpDir = join(tmpdir(), 'glf-qa-runner');
  mkdirSync(tmpDir, { recursive: true });
  const tmpFile = join(tmpDir, 'run-' + basename(file).replace(/[^\w.-]/g, '_'));
  const body = rewriteNodeSrc(src, tmpFile);
  writeFileSync(tmpFile, body, 'utf8');
  try {
    const r = spawnSync(process.execPath, [tmpFile], { cwd: ROOT, encoding: 'utf8', timeout: opts.timeout });
    const out = `${r.stdout || ''}${r.stderr || ''}`;
    const lines = out.split(/\r?\n/).map((s) => s.trimEnd()).filter(Boolean);
    if (typeof r.status === 'number' && r.status !== 0) {
      lines.push(`FAIL | [runner] 进程退出码 ${r.status}${r.error ? ' / ' + r.error.message : ''}`);
    }
    return lines;
  } finally {
    if (!opts.keepTemp) rmSync(tmpFile, { force: true });
  }
}

/* ---------------- 主流程 ---------------- */
const allLines = [];
let passTotal = 0, failTotal = 0, count = 0;
let browser = null;
const browserScripts = [];

for (const file of opts.scripts) {
  const abs = resolve(ROOT, file);
  if (!existsSync(abs)) fail('脚本不存在：' + abs);
  const src = readFileSync(abs, 'utf8');
  const mode = detectMode(file, src);
  const rel = relative(ROOT, abs).replace(/\\/g, '/');
  console.log(`\n## SCRIPT: ${rel} [${mode}]`);
  const t0 = Date.now();
  let lines;
  if (mode === 'node') {
    lines = runNodeScript(rel, src);
  } else {
    if (!browser) browser = await launchBrowser();
    lines = await runBrowserScript(browser, rel, rewriteBrowserSrc(src));
  }
  const dt = ((Date.now() - t0) / 1000).toFixed(1);
  lines.forEach((l) => console.log(l));
  const { p, f } = tally(lines);
  console.log(`### TALLY PASS=${p} FAIL=${f} SCRIPT=${rel} TIME=${dt}s`);
  passTotal += p; failTotal += f; count++;
  allLines.push(...lines);
  if (mode === 'browser' && browserScripts.length === 0 && browser) browserScripts.push(rel);
}
if (browser) await browser.close().catch(() => {});
if (count > 1) console.log(`### TOTAL PASS=${passTotal} FAIL=${failTotal} SCRIPTS=${count}`);
/* 失败断言清单，方便直接贴报告 */
const failed = allLines.filter((l) => /^FAIL\s*\|/.test(l));
if (failed.length) {
  console.log('### FAILED_ASSERTIONS');
  failed.forEach((l) => console.log(l));
}
process.exit(failTotal > 0 ? 1 : 0);
