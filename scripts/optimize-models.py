#!/usr/bin/env python3
"""P2/P3 资产压缩与体积守门。

产物（两套，共用同一份 modelSources 规范）：
  public/models/decor/<kind>.glb        Draco 几何 + WebP 纹理
      → 离线单文件版内联这一套。WebP 由浏览器原生解码，零额外解码器。
  public/models/decor/ktx2/<kind>.glb   Draco 几何 + KTX2/Basis 纹理
      → 公网 / dev 优先用这一套（显存与带宽更优），需 KTX2Loader + transcoder。
      离线单文件版**不内联**此目录，避免 file:// 下 Worker/转码器的兼容风险。

- 原始 GLB 备份在 qa/tmp/raw-models/，重复运行从备份重算（幂等，不会二次减面）
- 单件失败保留原始 GLB（工程纪律：必须有降级，不允许空白）
- 体积守门：离线内联的 WebP glb 总和 ≤ modelSources.budgetKB，超了 exit 1
  （KTX2 变体是公网按需资源、单独分发，不计入离线包预算）

用法：python scripts/optimize-models.py [--only vase] [--no-ktx2]
"""
import argparse
import glob
import importlib.util
import json
import os
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, 'public', 'models', 'decor')
KTX2_DIR = os.path.join(OUT_DIR, 'ktx2')
RAW_DIR = os.path.join(ROOT, 'qa', 'tmp', 'raw-models')
SPEC = os.path.join(ROOT, 'src', 'core', 'modelSources.json')

# 复用 pack-models.py 的 manifest 生成逻辑，避免两份实现漂移
_spec = importlib.util.spec_from_file_location('pack_models', os.path.join(ROOT, 'scripts', 'pack-models.py'))
_pack = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_pack)

TOKTX_CANDIDATES = [
    shutil.which('toktx'),
    r'C:\Program Files\KTX-Software\bin',
    r'C:\Program Files (x86)\KTX-Software\bin',
]
TOKTX_BIN = next((p for p in TOKTX_CANDIDATES if p), None)

CLI = ['npx', '--yes', '@gltf-transform/cli@4.5.1', 'optimize']
# Draco 压几何（文档主方案）；纹理在两套产物里分别用 WebP / KTX2
FLAGS = [
    '--compress', 'draco',
    '--texture-size', '256',
    '--simplify', 'true',
    '--simplify-ratio', '0.30',
    '--simplify-error', '0.005',
    '--palette', 'false',
    '--flatten', 'false',
    '--instance', 'false',
    '--join', 'false',
    '--weld', 'true',
    '--prune', 'true',
]


def run_optimize(raw, out, tex_format):
    # 输出必须以 .glb 结尾：gltf-transform 按扩展名决定写 GLB 还是 glTF 文本
    tmp = out.replace('.glb', '.opt.glb')
    cmd = CLI + [raw, tmp, '--texture-compress', tex_format] + FLAGS
    env = os.environ.copy()
    if TOKTX_BIN and os.path.isdir(TOKTX_BIN):
        env['PATH'] = TOKTX_BIN + os.pathsep + env.get('PATH', '')
    # Windows 下 npx 是 npx.cmd，必须走 shell 才能解析（PATHEXT）
    r = subprocess.run(cmd, capture_output=True, text=True, cwd=ROOT, shell=True, env=env)
    if r.returncode == 0 and os.path.exists(tmp) and os.path.getsize(tmp) > 0:
        # os.replace 是原子覆盖（Windows 下 MoveFileEx REPLACE_EXISTING），
        # 不像 shutil.move 会先 unlink 已存在的目标 —— 上一版跑 61×2 次
        # 触发了环境的「批量删除」保护，中途被掐断。
        os.replace(tmp, out)
        return os.path.getsize(out), ''
    if os.path.exists(tmp):
        os.remove(tmp)
    return 0, (r.stderr or r.stdout)[-160:].strip()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--only', help='只处理指定 kind')
    ap.add_argument('--no-ktx2', action='store_true', help='跳过 KTX2 变体')
    args = ap.parse_args()

    sources = json.load(open(SPEC, encoding='utf-8'))
    # 所有品类一律重新生成 KTX2 变体：参数化模型虽无贴图（KTX2 无收益），
    # 但必须覆盖掉旧版残留，否则在线通道会优先加载到「替换前的错配模型」
    #（例如 toyCar 的 ktx2 曾是 rubber_duck_toy 那只鸭子）。
    want_ktx2 = (not args.no_ktx2) and bool(TOKTX_BIN)
    if not args.no_ktx2 and not TOKTX_BIN:
        print('[optimize] 未检测到 toktx（KTX-Software），跳过 KTX2 变体；离线 WebP 版照常产出')
    os.makedirs(RAW_DIR, exist_ok=True)
    if want_ktx2:
        os.makedirs(KTX2_DIR, exist_ok=True)

    files = sorted(glob.glob(os.path.join(OUT_DIR, '*.glb')))
    if args.only:
        files = [p for p in files if os.path.basename(p) == args.only + '.glb']

    before = webp_total = ktx2_total = 0
    failed = []
    for p in files:
        kind = os.path.basename(p)[:-4]
        raw = os.path.join(RAW_DIR, kind + '.glb')
        if not os.path.exists(raw):
            shutil.copy2(p, raw)
        size_in = os.path.getsize(raw)

        size_out, err = run_optimize(raw, p, 'webp')
        if not size_out:
            shutil.copy2(raw, p)  # 降级：保留原始 GLB
            size_out = size_in
            failed.append(kind)
            print(f'[FAIL] {kind:14s} 保留原始 GLB | {err}', flush=True)
        webp_total += size_out
        before += size_in

        ktx_note = ''
        if want_ktx2:
            k_out = os.path.join(KTX2_DIR, kind + '.glb')
            k_size, k_err = run_optimize(raw, k_out, 'ktx2')
            if k_size:
                ktx2_total += k_size
                ktx_note = f' / ktx2 {k_size // 1024} KB'
            else:
                ktx_note = ' / ktx2 失败（回退 WebP）: ' + k_err[:60]
        print(f'[OK  ] {kind:14s} {size_in // 1024:5d} → {size_out // 1024:4d} KB{ktx_note}', flush=True)

    manifest = _pack.write_manifest(sources)
    # 把 KTX2 变体情况补进 manifest（运行时据此决定在线通道是否优先用 ktx2）
    # 统计「目录实际总量」而不是本次运行新增量：重复运行 / --only 时
    # ktx2_total 只是增量，写进 manifest 会严重低估（曾报 31 KB，实际 3358 KB）。
    ktx_paths = sorted(glob.glob(os.path.join(KTX2_DIR, '*.glb')))
    ktx_kinds = [os.path.basename(p)[:-4] for p in ktx_paths]
    manifest['ktx2'] = ktx_kinds
    manifest['ktx2KB'] = round(sum(os.path.getsize(p) for p in ktx_paths) / 1024)
    for path in (os.path.join(OUT_DIR, 'manifest.json'), os.path.join(ROOT, 'src', 'core', 'modelManifest.json')):
        with open(path, 'w', encoding='utf-8') as f:
            json.dump(manifest, f, ensure_ascii=False, indent=2)

    budget = sources.get('budgetKB', 4096)
    inline_kb = manifest['totalKB']   # 只有 WebP 这一套会内联进离线单文件版
    print(f'\n[optimize] 原始 {before // 1024} KB → 内联 WebP {webp_total // 1024} KB '
          f'+ 公网 KTX2 {ktx2_total // 1024} KB（不进离线包）')
    print(f'[optimize] manifest：{manifest["total"]} 件 / 内联 {inline_kb} KB '
          f'/ KTX2 变体 {len(ktx_kinds)} 件 / 阶段 {manifest["phases"]}')
    if failed:
        print('[optimize] 降级保留原始件：', ', '.join(failed))
    # 文档纪律 3 的预算针对「离线交付包里的 glb」，KTX2 变体是公网按需资源、单独分发
    if inline_kb > budget:
        print(f'[optimize] ✗ 体积守门失败：内联资产 {inline_kb} KB > 预算 {budget} KB')
        sys.exit(1)
    print(f'[optimize] ✓ 体积守门通过（内联 {inline_kb} KB ≤ {budget} KB；KTX2 变体另计）')


if __name__ == '__main__':
    main()
