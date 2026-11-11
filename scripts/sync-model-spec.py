#!/usr/bin/env python3
"""模型资产守门：保证 DECOR_ITEMS 里的每一件陈设都有实体模型。

v2.6 之前出过两个真问题：
  1. 61 件陈设只有 43 件登记了模型，冰箱 / 电视 / 游戏机 / 插座等一直用程序化方块占位
  2. toyCar 的 slug 是 rubber_duck_toy —— 用户看到「车模是只鸭子」

这个脚本把「陈设库 ↔ 规范清单 ↔ 建模模板 ↔ 产物文件」四处对齐做成一次可失败的检查，
以后再加陈设项却忘了配模型，会直接在这里报错，而不是等用户在 3D 里发现。

用法：python scripts/sync-model-spec.py
"""
import glob
import importlib.util
import json
import os
import re
import struct
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DECOR = os.path.join(ROOT, 'src', 'data', 'decor.js')
SPEC = os.path.join(ROOT, 'src', 'core', 'modelSources.json')
MODELS_DIR = os.path.join(ROOT, 'public', 'models', 'decor')
GEN = os.path.join(ROOT, 'scripts', 'gen-parametric-models.py')


def parse_decor():
    out, group = {}, None
    for line in open(DECOR, encoding='utf-8').read().splitlines():
        m = re.match(r'^\s{2}(\w+):\s*\[', line)
        if m:
            group = m.group(1)
        d = re.search(r"D\('([^']+)',\s*'([^']+)',\s*(\d+),\s*(\d+),\s*(\d+)", line)
        if d and group:
            out[d.group(1)] = {
                'name': d.group(2), 'group': group,
                'w': int(d.group(3)), 'h': int(d.group(4)), 'd': int(d.group(5)),
            }
    return out


def load_templates():
    spec_ = importlib.util.spec_from_file_location('gen_parametric', GEN)
    mod = importlib.util.module_from_spec(spec_)
    spec_.loader.exec_module(mod)
    return set(mod.MODELS.keys())


def is_glb(path):
    with open(path, 'rb') as f:
        h = f.read(12)
    return len(h) == 12 and struct.unpack('<III', h)[0] == 0x46546C67


def main():
    decor = parse_decor()
    spec = json.load(open(SPEC, encoding='utf-8'))
    by_kind = {m['kind']: m for m in spec['models']}
    templates = load_templates()
    errors = []

    if len(decor) != len(by_kind):
        errors.append(f'件数不一致：DECOR_ITEMS {len(decor)} / modelSources {len(by_kind)}')

    missing = sorted(set(decor) - set(by_kind))
    extra = sorted(set(by_kind) - set(decor))
    if missing:
        errors.append('陈设库里没有配模型的 kind：' + ', '.join(missing))
    if extra:
        errors.append('模型清单里有多余 kind：' + ', '.join(extra))

    for kind, item in decor.items():
        m = by_kind.get(kind)
        if not m:
            continue
        for key in ('w', 'h', 'd'):
            if m.get(key) != item[key]:
                errors.append(f'{kind}.{key} 与 DECOR_ITEMS 不一致：{m.get(key)} != {item[key]}')
        if m.get('group') != item['group']:
            errors.append(f'{kind}.group 不一致：{m.get("group")} != {item["group"]}')
        source = m.get('source', 'polyhaven')
        if source == 'parametric' and kind not in templates:
            errors.append(f'{kind} 标记为参数化，但 gen-parametric-models.py 里没有模板')
        if source == 'polyhaven' and not str(m.get('slug', '')).startswith('parametric'):
            if not m.get('slug'):
                errors.append(f'{kind} 缺少 Poly Haven slug')
        glb = os.path.join(MODELS_DIR, kind + '.glb')
        if not os.path.exists(glb):
            errors.append(f'{kind} 缺少产物 {kind}.glb')
        elif not is_glb(glb):
            errors.append(f'{kind}.glb 不是合法 GLB')

    poly = [k for k, m in by_kind.items() if m.get('source', 'polyhaven') != 'parametric']
    ktx2 = set(os.path.basename(p)[:-4] for p in glob.glob(os.path.join(MODELS_DIR, 'ktx2', '*.glb')))
    no_ktx2 = sorted(set(poly) - ktx2)
    if no_ktx2:
        errors.append('在线 KTX2 变体缺失：' + ', '.join(no_ktx2))

    print(f'[model-check] DECOR_ITEMS {len(decor)} 件 / 规范 {len(by_kind)} 件 / '
          f'参数化模板 {len(templates)} 个 / KTX2 变体 {len(ktx2)} 件')
    print(f'[model-check] 来源：' + ', '.join(
        f'{s}={sum(1 for m in spec["models"] if m.get("source", "polyhaven") == s)}'
        for s in sorted({m.get('source', 'polyhaven') for m in spec['models']})))
    if errors:
        print('[model-check] ✗ 不通过：')
        for e in errors:
            print('  -', e)
        sys.exit(1)
    print('[model-check] ✓ 全量覆盖，尺寸 / 分组 / 产物 / 双变体一致')


if __name__ == '__main__':
    main()
