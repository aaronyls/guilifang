#!/usr/bin/env python3
"""参数化 GLB 生成器：为素材库没有、或语义错配的工业/规则制品精确建模。

背景：Poly Haven 是摄影测量素材库，冰箱 / 显示器 / 插座 / 游戏设备 / 车模这类
现代工业制品要么没有、要么只能用不相干的物件凑（历史上 toyCar 用了 rubber_duck_toy，
用户看到「车模是只鸭子」）。与其错配，不如用组合基本体建一个**名称与形态一致**的实体模型。

约定（与 modelSources.json 的 normalization 一致）：
  - 底面中心 y=0，+Z 为正面，包围盒中心 x/z≈0
  - 建模单位 mm（与 DECOR_ITEMS 的 w/h/d 同量级），运行期按包围盒缩放到 target
  - 每块基本体带独立 baseColorFactor 材质，无贴图；WebP 原生解码、Draco 压几何
  - 输出 public/models/decor/<kind>.glb，同时备份 qa/tmp/raw-models/<kind>.glb
    （optimize-models.py 从备份重算，保证幂等）

用法：python scripts/gen-parametric-models.py [--only toyCar]
"""
import argparse
import json
import math
import os
import struct
from array import array

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, 'public', 'models', 'decor')
RAW_DIR = os.path.join(ROOT, 'qa', 'tmp', 'raw-models')
SPEC = os.path.join(ROOT, 'src', 'core', 'modelSources.json')


# ---------------------------------------------------------------- 几何基元

def _rot(p, rot):
    """欧拉旋转（弧度）：绕 Y → X → Z，用于把圆柱横放、把杂志斜靠等。"""
    x, y, z = p
    rx, ry, rz = rot
    if ry:
        c, s = math.cos(ry), math.sin(ry)
        x, z = x * c + z * s, -x * s + z * c
    if rx:
        c, s = math.cos(rx), math.sin(rx)
        y, z = y * c - z * s, y * s + z * c
    if rz:
        c, s = math.cos(rz), math.sin(rz)
        x, y = x * c - y * s, x * s + y * c
    return (x, y, z)


def _quad(v, n, idx, pts, normals):
    base = len(v)
    for p, nn in zip(pts, normals):
        v.append(p)
        n.append(nn)
    idx.extend([base, base + 1, base + 2, base, base + 2, base + 3])


def _tri(v, n, idx, pts, normals):
    base = len(v)
    for p, nn in zip(pts, normals):
        v.append(p)
        n.append(nn)
    idx.extend([base, base + 1, base + 2])


def _finish(v, n, idx, x, y, z, rot, color, metal=0.0, rough=0.82):
    return {
        'v': [tuple(a + b for a, b in zip(_rot(p, rot), (x, y, z))) for p in v],
        'n': [_rot(p, rot) for p in n],
        'idx': idx,
        'color': color, 'metal': metal, 'rough': rough,
    }


def B(w, h, d, x, y, z, color, rot=(0, 0, 0), metal=0.0, rough=0.82):
    """长方体；x/y/z 是几何中心。"""
    x0, x1 = -w / 2, w / 2
    y0, y1 = -h / 2, h / 2
    z0, z1 = -d / 2, d / 2
    faces = [
        ([(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)], (0, 0, 1)),
        ([(x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0)], (0, 0, -1)),
        ([(x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1)], (1, 0, 0)),
        ([(x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0)], (-1, 0, 0)),
        ([(x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0)], (0, 1, 0)),
        ([(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)], (0, -1, 0)),
    ]
    v, n, idx = [], [], []
    for pts, normal in faces:
        _quad(v, n, idx, pts, [normal] * 4)
    return _finish(v, n, idx, x, y, z, rot, color, metal, rough)


def C(r, h, x, y, z, color, r2=None, seg=20, rot=(0, 0, 0), metal=0.0, rough=0.82):
    """圆柱 / 圆台，默认沿 Y；rot=(pi/2,0,0) 可横放成沿 Z（车轮、旋钮、镜片）。"""
    rt = r if r2 is None else r2
    v, n, idx = [], [], []
    for i in range(seg):
        a0, a1 = 2 * math.pi * i / seg, 2 * math.pi * (i + 1) / seg
        p = lambda a, yy, rr: (rr * math.cos(a), yy, rr * math.sin(a))
        n0, n1 = (math.cos(a0), 0, math.sin(a0)), (math.cos(a1), 0, math.sin(a1))
        _quad(v, n, idx,
              [p(a0, -h / 2, r), p(a0, h / 2, rt), p(a1, h / 2, rt), p(a1, -h / 2, r)],
              [n0, n0, n1, n1])
        # 顶盖 / 底盖：三角形扇，绕序按朝外方向（顶 +Y / 底 -Y）
        _tri(v, n, idx,
             [(0, h / 2, 0), p(a1, h / 2, rt), p(a0, h / 2, rt)],
             [(0, 1, 0)] * 3)
        _tri(v, n, idx,
             [(0, -h / 2, 0), p(a0, -h / 2, r), p(a1, -h / 2, r)],
             [(0, -1, 0)] * 3)
    return _finish(v, n, idx, x, y, z, rot, color, metal, rough)


def S(r, x, y, z, color, seg=14, rings=9, rot=(0, 0, 0), metal=0.0, rough=0.82):
    """UV 球。"""
    v, n, idx = [], [], []
    p = lambda t, a: (math.sin(t) * math.cos(a), math.cos(t), math.sin(t) * math.sin(a))
    for j in range(rings):
        t0, t1 = math.pi * j / rings, math.pi * (j + 1) / rings
        for i in range(seg):
            a0, a1 = 2 * math.pi * i / seg, 2 * math.pi * (i + 1) / seg
            pts = [p(t0, a0), p(t0, a1), p(t1, a1), p(t1, a0)]
            _quad(v, n, idx, [tuple(r * c for c in q) for q in pts], pts)
    return _finish(v, n, idx, x, y, z, rot, color, metal, rough)


# ---------------------------------------------------------------- 材质 / GLB

def _linear(hex_color):
    h = hex_color.lstrip('#')
    srgb = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb]


def to_glb(parts):
    """把若干带颜色的基本体打包成合法的单文件 GLB（glTF 2.0）。"""
    blob = bytearray()
    views, accessors, meshes, nodes, materials = [], [], [], [], []
    mat_map = {}

    def add_view(raw, target=None):
        while len(blob) % 4:
            blob.append(0)
        off = len(blob)
        blob.extend(raw)
        bv = {'buffer': 0, 'byteOffset': off, 'byteLength': len(raw)}
        if target:
            bv['target'] = target
        views.append(bv)
        return len(views) - 1

    def material(color, metal, rough):
        key = (color, metal, rough)
        if key not in mat_map:
            mat_map[key] = len(materials)
            materials.append({
                'name': 'm' + str(len(materials)),
                'pbrMetallicRoughness': {
                    'baseColorFactor': _linear(color) + [1.0],
                    'metallicFactor': metal,
                    'roughnessFactor': rough,
                },
                'doubleSided': True,
            })
        return mat_map[key]

    for part in parts:
        verts, norms, ids = part['v'], part['n'], part['idx']
        flat_v = [c for p in verts for c in p]
        flat_n = [c for p in norms for c in p]
        v_view = add_view(array('f', flat_v).tobytes(), 34962)
        n_view = add_view(array('f', flat_n).tobytes(), 34962)
        i_view = add_view(array('H', ids).tobytes(), 34963)
        p_acc = len(accessors)
        accessors.append({'bufferView': v_view, 'componentType': 5126,
                          'count': len(verts), 'type': 'VEC3',
                          'min': [min(flat_v[i::3]) for i in range(3)],
                          'max': [max(flat_v[i::3]) for i in range(3)]})
        n_acc = len(accessors)
        accessors.append({'bufferView': n_view, 'componentType': 5126,
                          'count': len(norms), 'type': 'VEC3'})
        i_acc = len(accessors)
        accessors.append({'bufferView': i_view, 'componentType': 5123,
                          'count': len(ids), 'type': 'SCALAR',
                          'min': [min(ids)], 'max': [max(ids)]})
        mi = len(meshes)
        meshes.append({'primitives': [{
            'attributes': {'POSITION': p_acc, 'NORMAL': n_acc},
            'indices': i_acc, 'material': material(part['color'], part['metal'], part['rough']),
            'mode': 4,
        }]})
        nodes.append({'mesh': mi})

    while len(blob) % 4:
        blob.append(0)
    doc = {
        'asset': {'version': '2.0', 'generator': 'guilifang parametric models'},
        'scene': 0,
        'scenes': [{'nodes': list(range(len(nodes)))}],
        'nodes': nodes, 'meshes': meshes, 'materials': materials,
        'accessors': accessors, 'bufferViews': views,
        'buffers': [{'byteLength': len(blob)}],
    }
    j = json.dumps(doc, separators=(',', ':')).encode('utf-8')
    j += b' ' * ((4 - len(j) % 4) % 4)
    total = 12 + 8 + len(j) + 8 + len(blob)
    return (struct.pack('<III', 0x46546C67, 2, total)
            + struct.pack('<II', len(j), 0x4E4F534A) + j
            + struct.pack('<II', len(blob), 0x004E4942) + bytes(blob))


# ---------------------------------------------------------------- 模型模板
# 尺寸取自 src/data/decor.js 的 DECOR_ITEMS（mm）；y=0 是底面。
Q = math.pi / 2  # 把沿 Y 的圆柱横放成沿 Z

MODELS = {
    # ---------------- 电器 ----------------
    'monitor': [
        B(220, 12, 140, 0, 6, 0, '#2b3036'),                       # 底座
        B(36, 92, 30, 0, 58, -12, '#3a4149'),                      # 支架
        B(600, 280, 22, 0, 240, 0, '#20252b'),                     # 屏幕外框
        B(566, 246, 4, 0, 240, 12, '#22527c'),                     # 屏幕（暗蓝）
        B(600, 14, 24, 0, 108, 0, '#3a4149'),                      # 下边框
    ],
    'fridge': [
        B(600, 1800, 650, 0, 900, 0, '#e8edf2', metal=0.15),
        B(588, 618, 26, 0, 1491, 328, '#f6f8fa', metal=0.15),      # 上（冷冻）门
        B(588, 1128, 26, 0, 624, 328, '#f6f8fa', metal=0.15),       # 下（冷藏）门
        B(600, 10, 8, 0, 1180, 332, '#b9c2cc'),                     # 门缝
        B(16, 250, 26, 218, 1460, 348, '#9aa5b1', metal=0.6),        # 上把手
        B(16, 300, 26, 218, 980, 348, '#9aa5b1', metal=0.6),         # 下把手
        B(120, 42, 6, -180, 1680, 342, '#4b5563'),                  # 显示面板
    ],
    'oven': [
        B(600, 590, 550, 0, 295, 0, '#3c424a', metal=0.25),
        B(576, 372, 18, 0, 246, 276, '#b9c2cc', metal=0.5),         # 门框
        B(520, 316, 6, 0, 246, 287, '#18212c', metal=0.35, rough=0.2),  # 玻璃
        B(500, 18, 34, 0, 462, 296, '#8f9aa6', metal=0.7),           # 门把手
        B(576, 116, 20, 0, 528, 276, '#dfe4ea', metal=0.2),          # 控制面板
        *[C(20, 12, -190 + i * 125, 528, 290, '#8f9aa6', rot=(Q, 0, 0), metal=0.7)
          for i in range(4)],                                       # 旋钮
        B(160, 14, 6, 170, 528, 288, '#2b3036'),                    # 显示屏
    ],
    'coffee': [
        B(280, 16, 300, 0, 8, 0, '#8f9aa6', metal=0.4),             # 底盘
        B(300, 286, 250, 0, 159, -30, '#2f353d', metal=0.2),         # 机身
        C(104, 66, -60, 335, -60, '#6d8ba6', r2=96, rough=0.25),     # 水箱
        B(74, 42, 70, 0, 214, 108, '#b9c2cc', metal=0.5),            # 出水嘴
        C(46, 78, 0, 55, 150, '#f2f4f7'),                            # 咖啡杯
        C(30, 8, 0, 96, 150, '#5a3a28'),                             # 杯中咖啡
        B(90, 32, 8, 0, 232, 98, '#20252b'),                         # 操作面板
    ],
    'riceCooker': [
        C(134, 186, 0, 95, 0, '#eef1f5', r2=126, metal=0.1),
        C(138, 24, 0, 200, 0, '#dfe4ea', r2=130, metal=0.15),
        B(86, 16, 32, 0, 222, 0, '#8f9aa6', metal=0.5),             # 提手
        C(13, 18, 0, 220, 62, '#8f9aa6'),                            # 蒸汽口
        B(132, 62, 8, 0, 100, 134, '#3a4149'),                       # 控制面板
        B(72, 18, 4, 0, 106, 139, '#7fb0d0'),                        # 显示屏
    ],
    'spiceJar': [
        B(260, 14, 140, 0, 7, 0, '#b98f6e'),                         # 托盘
        *[C(33, 168, cx, 98, 0, col, r2=30) for cx, col in
          [(-82, '#c96f6f'), (0, '#e0b164'), (82, '#8fae7a')]],       # 三个调料瓶
        *[C(35, 18, cx, 191, 0, '#8f6a4a', metal=0.3) for cx in (-82, 0, 82)],
    ],
    # ---------------- 书 / 杂志 ----------------
    'bookStack': [
        B(252, 28, 192, -6, 14, 4, '#5f88b0'),
        B(246, 24, 188, 8, 40, -6, '#c96f6f'),
        B(256, 26, 196, -4, 65, 2, '#e0b164'),
        B(240, 22, 184, 6, 89, -4, '#6fa05c'),
        B(230, 4, 176, 6, 102, -4, '#f2ede2'),                       # 最上层书页
    ],
    'magazine': [
        B(300, 18, 150, 0, 9, 0, '#8fb0c9'),                         # 底板
        B(300, 300, 10, 0, 160, -70, '#a8b8c4'),                     # 后挡板
        *[B(208, 282, 10, -40 + i * 26, 160, 10 + i * 18, col, rot=(0, 0, 0.05 * (i - 1)))
          for i, col in enumerate(['#c96f6f', '#e0b164', '#5f88b0'])],  # 竖放杂志
    ],
    # ---------------- 游戏设备 ----------------
    'handheld': [
        B(250, 100, 20, 0, 50, 0, '#3a4658', metal=0.15),
        B(126, 78, 3, 0, 50, 12, '#7fb0d0', rough=0.25),
        B(40, 40, 5, -88, 50, 13, '#20252b'),                        # 方向键
        *[C(10, 5, 80 + (i % 2) * 24, 62 - (i // 2) * 24, 13, '#c96f6f', rot=(Q, 0, 0))
          for i in range(4)],                                        # 功能键
        B(46, 8, 3, 0, 14, 12, '#20252b'),                           # 扬声器槽
    ],
    'vrHeadset': [
        B(200, 90, 92, 0, 62, 0, '#2b3036', metal=0.2),
        B(190, 62, 12, 0, 62, 50, '#3a4149'),                        # 面部衬垫
        *[C(27, 6, cx, 64, 58, '#1a3a5c', rot=(Q, 0, 0), rough=0.15)
          for cx in (-46, 46)],                                      # 双镜片
        B(200, 16, 100, 0, 108, -38, '#5a626d'),                     # 顶绑带
        B(16, 46, 86, -100, 80, -10, '#5a626d'),                     # 左侧带
        B(16, 46, 86, 100, 80, -10, '#5a626d'),                      # 右侧带
    ],
    'arcade': [
        B(400, 500, 350, 0, 250, 0, '#3a2f4a'),
        B(340, 210, 16, 0, 362, 168, '#20252b'),                     # 屏幕框
        B(300, 172, 4, 0, 362, 178, '#1b3a5c'),                      # 屏幕
        B(400, 28, 180, 0, 238, 224, '#4a4058', rot=(0.18, 0, 0)),   # 操作台
        C(9, 44, -70, 272, 236, '#b9c2cc', metal=0.7),               # 摇杆
        S(15, -70, 300, 236, '#c96f6f'),
        *[C(12, 7, 30 + (i % 3) * 26, 258 + (i // 3) * 22, 242,
            ['#e0b164', '#5f88b0', '#6fa05c'][i % 3], rot=(Q, 0, 0))
          for i in range(6)],                                        # 按钮
        *[B(8, 420, 22, sx, 262, 176, '#e08a6a') for sx in (-198, 198)],  # 侧边彩条
        B(400, 22, 350, 0, 11, 0, '#20252b'),                        # 底座
    ],
    # ---------------- 插座 / 开关 ----------------
    'socket5': [
        B(86, 86, 12, 0, 43, 0, '#f2f4f7', rough=0.55),
        B(78, 78, 2, 0, 43, 7, '#e6ebf0'),
        B(22, 7, 3, -16, 55, 9, '#5a626d'),                          # 两孔
        B(7, 20, 3, -16, 55, 9, '#5a626d'),
        B(16, 7, 3, 18, 32, 9, '#5a626d'),                           # 三孔
        B(7, 16, 3, 12, 38, 9, '#5a626d'),
        B(7, 16, 3, 24, 38, 9, '#5a626d'),
    ],
    'socketMulti': [
        B(600, 86, 12, 0, 43, 0, '#eef1f5', metal=0.2),
        B(580, 12, 3, 0, 43, 7, '#b9c2cc', metal=0.5),               # 轨道槽
        *[B(74, 66, 8, -190 + i * 190, 43, 9, '#f7f9fb') for i in range(3)],
        *[B(18, 6, 3, -190 + i * 190, 50, 14, '#5a626d') for i in range(3)],
        *[B(6, 16, 3, -190 + i * 190 - 8, 36, 14, '#5a626d') for i in range(3)],
    ],
    'switchPanel': [
        B(86, 86, 10, 0, 43, 0, '#f2f4f7', rough=0.55),
        B(34, 62, 3, -19, 43, 7, '#eef1f5'),                         # 左翘板
        B(34, 62, 3, 19, 43, 7, '#eef1f5'),                          # 右翘板
        B(30, 3, 2, -19, 43, 9, '#cfd6df'),
        B(30, 3, 2, 19, 43, 9, '#cfd6df'),
    ],
    'usbSocket': [
        B(86, 86, 12, 0, 43, 0, '#f2f4f7', rough=0.55),
        *[B(22, 8, 4, 0, 56 - i * 22, 8, '#3a4149') for i in range(2)],  # USB 口
        *[B(16, 3, 2, 0, 56 - i * 22, 10, '#7fb0d0') for i in range(2)],
        B(34, 12, 2, 0, 14, 8, '#cfd6df'),
    ],
    'floorSocket': [
        B(120, 120, 10, 0, 5, 0, '#dfe4ea', metal=0.55),             # 方形地插（平放）
        B(104, 104, 3, 0, 7, 0, '#b9c2cc', metal=0.6),
        B(76, 60, 4, 0, 10, 0, '#eef1f5'),
        B(60, 4, 3, 0, 12, 0, '#8f9aa6'),
        B(24, 7, 3, -18, 12, 0, '#5a626d'),
        B(7, 18, 3, -18, 12, 0, '#5a626d'),
    ],
    # ---------------- 厨房 ----------------
    'potSet': [
        C(140, 126, 0, 65, 0, '#b3bcc7', r2=132, metal=0.55, rough=0.35),
        C(144, 14, 0, 135, 0, '#cfd6df', metal=0.6, rough=0.3),      # 锅盖
        S(18, 0, 150, 0, '#8f9aa6', metal=0.6),                       # 盖钮
        *[B(54, 14, 20, sx, 108, 0, '#8f9aa6', metal=0.5) for sx in (-166, 166)],
        C(46, 6, 0, 2, 0, '#4b5158', metal=0.4),                      # 锅底
    ],
    'dishRack': [
        B(400, 12, 300, 0, 6, 0, '#b9c2cc', metal=0.4),
        *[B(8, 186, 300, sx, 99, 0, '#8f9aa6', metal=0.5) for sx in (-196, 196)],
        *[B(5, 168, 286, -150 + i * 43, 96, 0, '#cfd6df', metal=0.4) for i in range(8)],
        *[C(72, 5, -110 + i * 110, 100, 0, '#eef1f5', rot=(Q, 0, 0), r2=72)
          for i in range(3)],                                        # 立着的盘子
    ],
    'cutlery': [
        C(52, 126, 0, 63, 0, '#dfe4ea', r2=54, metal=0.2),
        C(54, 8, 0, 8, 0, '#b9c2cc', metal=0.4),
        *[B(9, 96, 9, -28 + i * 19, 140, -8 + (i % 2) * 16, '#b3bcc7', metal=0.7)
          for i in range(4)],                                        # 刀叉柄
        *[S(12, -28 + i * 19, 182, -8 + (i % 2) * 16, '#c9d1d9', metal=0.7)
          for i in range(2)],                                        # 勺头
    ],
    'spiceRack': [
        *[B(300, 10, 150, 0, y, 0, '#b98f6e') for y in (6, 132)],
        *[B(10, 250, 10, sx, 125, sz, '#8f6a4a') for sx in (-145, 145) for sz in (-70, 70)],
        *[C(23, 86, cx, y + 52, 0, col, r2=21)
          for y in (10, 136) for cx, col in [(-86, '#c96f6f'), (0, '#e0b164'), (86, '#8fae7a')]],
        *[C(25, 12, cx, y + 100, 0, '#6b4f37') for y in (10, 136) for cx in (-86, 0, 86)],
    ],
    'wineRack': [
        *[B(350, 12, 300, 0, y, 0, '#a98a63') for y in (6, 294)],
        *[B(12, 300, 300, sx, 150, 0, '#a98a63') for sx in (-169, 169)],
        *[B(8, 280, 280, 0, 150, 0, '#8a5a3f', rot=(0, 0, a)) for a in (0.72, -0.72)],
        *[C(23, 168, -95 + i * 95, 120, 90, '#2f4a35', r2=13, rot=(Q, 0, 0), rough=0.3)
          for i in range(3)],                                        # 横放酒瓶
        *[C(9, 14, -95 + i * 95, 120, 176, '#8a5a3f', rot=(Q, 0, 0)) for i in range(3)],
    ],
    # ---------------- 收纳 / 布艺 ----------------
    'tray': [
        B(300, 10, 200, 0, 5, 0, '#c9a97b'),
        *[B(300, 36, 8, 0, 28, sz, '#b08d63') for sz in (-96, 96)],
        *[B(8, 36, 200, sx, 28, 0, '#b08d63') for sx in (-146, 146)],
        *[B(36, 8, 12, sx, 48, 0, '#8f6a4a') for sx in (-146, 146)],  # 提手缺口
    ],
    'shoeRow': [
        *[
            p
            for i, col in enumerate(['#8f9aa6', '#b98f6e', '#5f88b0'])
            for p in [
                B(150, 16, 78, -200 + i * 200, 9, -60, '#3a4149'),     # 鞋底
                B(142, 48, 72, -200 + i * 200, 40, -60, col),          # 鞋身
                S(38, -200 + i * 200 + 48, 38, -60, col, seg=12, rings=7),  # 鞋头
                B(96, 44, 70, -200 + i * 200 - 18, 66, -60, col),      # 鞋帮
            ]
        ],
    ],
    # ---------------- 桌面小物 ----------------
    'fruitBowl': [
        C(72, 12, 0, 6, 0, '#eef1f5'),
        C(72, 92, 0, 58, 0, '#eef1f5', r2=146, rough=0.5),           # 碗（锥台）
        C(146, 6, 0, 106, 0, '#dfe4ea'),
        *[S(32, x, 118, z, col) for x, z, col in
          [(-62, -20, '#c0392b'), (0, 28, '#e0a13c'), (58, -18, '#6fa05c'),
           (-24, 52, '#e08a6a'), (34, -56, '#b5763a')]],              # 水果
    ],
    'candle': [
        C(58, 10, 0, 5, 0, '#b9a07a', metal=0.5),
        C(42, 108, 0, 64, 0, '#f2e6d6', rough=0.9),
        C(42, 4, 0, 120, 0, '#e8d9c2'),
        B(3, 14, 3, 0, 128, 0, '#3a3028'),
        C(9, 24, 0, 148, 0, '#efb04f', r2=0, seg=12),                 # 火焰
    ],
    'toyCar': [
        B(250, 38, 100, 0, 40, 0, '#d1483f', metal=0.25, rough=0.4),  # 车身
        B(122, 36, 92, -14, 76, 0, '#b83b33', metal=0.25, rough=0.4), # 驾驶舱
        B(104, 22, 94, -14, 78, 0, '#7fb0d0', rough=0.2),             # 车窗
        B(240, 6, 96, 0, 60, 0, '#e6ded0'),                           # 腰线
        *[C(22, 14, sx, 22, sz, '#2b3036', rot=(Q, 0, 0), seg=16)
          for sx in (-78, 78) for sz in (-50, 50)],                    # 四个轮子
        *[C(10, 16, sx, 22, sz, '#c9d1d9', rot=(Q, 0, 0), metal=0.6)
          for sx in (-78, 78) for sz in (-52, 52)],                    # 轮毂
        *[B(6, 14, 32, 125, 44, sz, '#f2e6b0') for sz in (-30, 30)],  # 前灯
        *[B(6, 12, 30, -125, 44, sz, '#c0392b') for sz in (-30, 30)], # 尾灯
        *[B(8, 16, 96, sx, 30, 0, '#8f9aa6', metal=0.4) for sx in (-124, 124)],
    ],
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--only', help='只生成指定 kind')
    args = ap.parse_args()

    sources = json.load(open(SPEC, encoding='utf-8'))
    targets = [m for m in sources['models'] if m.get('source') == 'parametric']
    if args.only:
        targets = [m for m in targets if m['kind'] == args.only]
    if not targets:
        print('[parametric] modelSources.json 里没有 source=parametric 的模型')
        return

    os.makedirs(OUT_DIR, exist_ok=True)
    os.makedirs(RAW_DIR, exist_ok=True)
    for m in targets:
        kind = m['kind']
        if kind not in MODELS:
            print(f'[parametric] ✗ {kind} 没有建模模板，请补 MODELS')
            continue
        parts = MODELS[kind]
        glb = to_glb(parts)
        for path in (os.path.join(OUT_DIR, kind + '.glb'),
                     os.path.join(RAW_DIR, kind + '.glb')):
            with open(path, 'wb') as f:
                f.write(glb)
        print(f'[parametric] {kind:14s} {len(parts):2d} 部件  {len(glb) // 1024:3d} KB', flush=True)
    print(f'[parametric] 完成 {len(targets)} 件')


if __name__ == '__main__':
    main()
