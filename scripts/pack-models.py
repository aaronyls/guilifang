#!/usr/bin/env python3
"""P2/P3 资产管线：按 modelSources.json 把 Poly Haven CC0 模型打包成 <kind>.glb。

规范见 src/core/modelSources.json（命名 / 尺寸归一 / 分组 / 阶段的唯一真相源）。

- 只拉 glTF 1k 的 .bin 与 baseColor(diff) 贴图，法线/ARM 贴图在材质里摘除
  （柜内摆件不需要 1k 法线，去掉后单件体积降一个数量级）
- 贴图统一缩到 256px / JPEG q72
- 输出 public/models/decor/<kind>.glb（单文件、纹理内嵌 bufferView）
- 生成 public/models/decor/manifest.json 与 src/core/modelManifest.json
  （运行时的 AssetRegistry 只认 manifest 里真实存在的 kind，缺件自动走程序化兜底）

用法：
  python scripts/pack-models.py                 # 全量（跳过已存在的）
  python scripts/pack-models.py --only vase    # 只处理一件
  python scripts/pack-models.py --force        # 强制重下
"""
import argparse
import base64
import concurrent.futures
import hashlib
import io
import json
import os
import struct
import sys
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, 'public', 'models', 'decor')
SPEC = os.path.join(ROOT, 'src', 'core', 'modelSources.json')
RUNTIME_MANIFEST = os.path.join(ROOT, 'src', 'core', 'modelManifest.json')

TEX_MAX = 256
TEX_QUALITY = 72
WORKERS = 6
UA = {'User-Agent': 'guilifang/1.0 (CC0 asset pipeline)'}
# 1×1 透明 PNG：占位未下载的贴图（随后被材质摘除 / gltf-transform prune 清掉）
PLACEHOLDER_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg=='


def http_json(url):
    req = urllib.request.Request(url, headers=UA)
    return json.load(urllib.request.urlopen(req, timeout=40))


def http_bytes(url):
    req = urllib.request.Request(url, headers=UA)
    return urllib.request.urlopen(req, timeout=90).read()


def compress_jpeg(raw):
    from PIL import Image
    im = Image.open(io.BytesIO(raw)).convert('RGB')
    if max(im.size) > TEX_MAX:
        im.thumbnail((TEX_MAX, TEX_MAX), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, 'JPEG', quality=TEX_QUALITY, optimize=True)
    return buf.getvalue()


def strip_unused_textures(doc, files):
    """摘掉材质里指向未下载贴图的槽位；未下载的 image 换成占位 data URI，保证 glb 合法。"""
    images = doc.get('images', [])
    textures = doc.get('textures', [])
    keep_img = set()
    for i, img in enumerate(images):
        uri = img.get('uri', '')
        if uri.startswith('data:') or uri in files or os.path.basename(uri) in [os.path.basename(k) for k in files]:
            keep_img.add(i)
    keep_tex = {i for i, t in enumerate(textures) if t.get('source') in keep_img}

    def clean(obj, keys):
        for k in keys:
            v = obj.get(k)
            if isinstance(v, dict) and isinstance(v.get('index'), int) and v['index'] not in keep_tex:
                obj.pop(k, None)

    for m in doc.get('materials', []):
        clean(m, ['normalTexture', 'occlusionTexture', 'emissiveTexture',
                  'clearcoatNormalTexture', 'sheenColorTexture', 'transmissionTexture'])
        pbr = m.get('pbrMetallicRoughness')
        if isinstance(pbr, dict):
            clean(pbr, ['baseColorTexture', 'metallicRoughnessTexture'])
        ext = m.get('extensions', {})
        for ext_name in ('KHR_materials_specular', 'KHR_materials_clearcoat'):
            if isinstance(ext.get(ext_name), dict):
                clean(ext[ext_name], ['specularTexture', 'clearcoatNormalTexture'])

    for i, img in enumerate(images):
        if i not in keep_img:
            img.pop('uri', None)
            img.pop('bufferView', None)
            img['uri'] = PLACEHOLDER_PNG
            # Poly Haven 的 glTF 会给每张图写 mimeType，占位图必须同步改成 PNG，
            # 否则下游 sharp / gltf-transform 按 JPEG 解 PNG 会报 "Corrupt JPG"
            img['mimeType'] = 'image/png'
    return doc


def pack_gltf_to_glb(gltf_json, files):
    """多文件 glTF → 单文件 GLB（纹理转 bufferView 内嵌，GLTFLoader.parse 可直接用）。"""
    doc = gltf_json
    bin_data = b''
    for buf in doc.get('buffers', []):
        uri = buf.get('uri')
        if uri and not uri.startswith('data:'):
            data = files.get(uri) or files.get(os.path.basename(uri))
            if data is None:
                raise RuntimeError('missing buffer: ' + uri)
            bin_data += data
            buf.pop('uri', None)

    buffer_views = doc.setdefault('bufferViews', [])

    def append_bin(data):
        nonlocal bin_data
        pad = (4 - len(bin_data) % 4) % 4
        bin_data += b'\x00' * pad
        offset = len(bin_data)
        bin_data += data
        return offset, len(data)

    for img in doc.get('images', []):
        uri = img.get('uri')
        if uri and not uri.startswith('data:'):
            raw = files.get(uri) or files.get(os.path.basename(uri))
            if raw is None:
                raise RuntimeError('missing image: ' + uri)
            off, ln = append_bin(raw)
            buffer_views.append({'buffer': 0, 'byteOffset': off, 'byteLength': ln})
            img.pop('uri', None)
            img['bufferView'] = len(buffer_views) - 1
            img['mimeType'] = 'image/jpeg'

    for bv in buffer_views:
        bv['buffer'] = 0
    doc['buffers'] = [{'byteLength': 0}]  # 长度在 4 字节对齐后回填

    bin_data += b'\x00' * ((4 - len(bin_data) % 4) % 4)
    doc['buffers'][0]['byteLength'] = len(bin_data)
    json_bytes = json.dumps(doc, separators=(',', ':')).encode('utf-8')
    json_bytes += b' ' * ((4 - len(json_bytes) % 4) % 4)
    total = 12 + 8 + len(json_bytes) + 8 + len(bin_data)
    header = struct.pack('<III', 0x46546C67, 2, total)
    chunk_json = struct.pack('<II', len(json_bytes), 0x4E4F534A) + json_bytes
    chunk_bin = struct.pack('<II', len(bin_data), 0x004E4942) + bin_data
    return header + chunk_json + chunk_bin


def fetch_one(model, force):
    kind, slug = model['kind'], model['slug']
    out = os.path.join(OUT_DIR, kind + '.glb')
    if os.path.exists(out) and not force:
        return kind, 'skip', os.path.getsize(out), ''
    try:
        meta = http_json('https://api.polyhaven.com/files/' + slug)
        g = meta['gltf']['1k']['gltf']
        gltf_json = http_json(g['url'])

        inc = g.get('include', {})
        rels = [r for r in inc if r.lower().endswith('.bin') or 'diff' in r.lower() or 'col' in r.lower()]
        if not any('diff' in r.lower() or 'col' in r.lower() for r in rels):
            rels = [r for r in inc if r.lower().endswith(('.bin', '.jpg', '.jpeg', '.png'))]
        files = {}
        for rel in rels:
            raw = http_bytes(inc[rel]['url'])
            if rel.lower().endswith(('.jpg', '.jpeg', '.png')):
                raw = compress_jpeg(raw)
            files[rel] = raw

        gltf_json = strip_unused_textures(gltf_json, files)
        glb = pack_gltf_to_glb(gltf_json, files)
        with open(out, 'wb') as f:
            f.write(glb)
        return kind, 'ok', len(glb), ''
    except Exception as e:
        return kind, 'fail', 0, str(e)[:180]


def write_manifest(sources):
    by_kind = {m['kind']: m for m in sources['models']}
    models = []
    for kind, spec in by_kind.items():
        p = os.path.join(OUT_DIR, kind + '.glb')
        if not os.path.exists(p):
            continue
        raw = open(p, 'rb').read()
        models.append({
            'kind': kind,
            'slug': spec['slug'],
            'source': spec.get('source', 'polyhaven'),
            'group': spec['group'],
            'phase': spec['phase'],
            'target': {'w': spec['w'], 'h': spec['h'], 'd': spec['d']},
            'bytes': len(raw),
            'sha1': hashlib.sha1(raw).hexdigest()[:12],
        })
    manifest = {
        'schema': 1,
        'total': len(models),
        'phases': {p: sum(1 for m in models if m['phase'] == p)
                   for p in ('P1', 'P2', 'P3', 'P4')},
        'groups': {g: sum(1 for m in models if m['group'] == g)
                   for g in sorted({m['group'] for m in models})},
        'sources': {s: sum(1 for m in models if m['source'] == s)
                    for s in sorted({m['source'] for m in models})},
        'totalKB': round(sum(m['bytes'] for m in models) / 1024),
        'models': models,
    }
    for p in (os.path.join(OUT_DIR, 'manifest.json'), RUNTIME_MANIFEST):
        with open(p, 'w', encoding='utf-8') as f:
            json.dump(manifest, f, ensure_ascii=False, indent=2)
    return manifest


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--only', help='只处理指定 kind')
    ap.add_argument('--force', action='store_true', help='强制重新下载')
    args = ap.parse_args()

    os.makedirs(OUT_DIR, exist_ok=True)
    sources = json.load(open(SPEC, encoding='utf-8'))
    # 参数化模型由 scripts/gen-parametric-models.py 产出，不走 Poly Haven 下载
    parametric = [m['kind'] for m in sources['models'] if m.get('source') == 'parametric']
    targets = [m for m in sources['models'] if m.get('source', 'polyhaven') != 'parametric']
    if args.only:
        if args.only in parametric:
            print(args.only, '是参数化模型，请运行 scripts/gen-parametric-models.py --only', args.only)
            return
        targets = [m for m in targets if m['kind'] == args.only]
        if not targets:
            print('未找到 kind:', args.only)
            sys.exit(1)

    results = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=WORKERS) as ex:
        futs = {ex.submit(fetch_one, m, args.force): m for m in targets}
        for fut in concurrent.futures.as_completed(futs):
            kind, state, size, err = fut.result()
            results.append((kind, state, size, err))
            flag = {'ok': 'OK  ', 'skip': 'SKIP', 'fail': 'FAIL'}[state]
            print(f'[{flag}] {kind:14s} {size // 1024:5d} KB {err}', flush=True)

    manifest = write_manifest(sources)
    ok = sum(1 for r in results if r[1] in ('ok', 'skip'))
    fail = [r for r in results if r[1] == 'fail']
    print(f'\n[pack-models] 成功 {ok}/{len(results)}，失败 {len(fail)}')
    print(f'[pack-models] manifest: {manifest["total"]} 件 / {manifest["totalKB"]} KB '
          f'/ 阶段 {manifest["phases"]}')
    if fail:
        print('[pack-models] 失败清单（自动降级到程序化几何）：', ', '.join(r[0] for r in fail))


if __name__ == '__main__':
    main()
