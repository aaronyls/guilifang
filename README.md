<p align="center">
  <img src="docs/assets/logo-cabicube.jpg" alt="柜立方 CabiCube" width="480">
</p>

<h1 align="center">柜立方 CabiCube</h1>

<p align="center">
  <strong>在浏览器里把定制柜「搭」出来：2D 平面 + 3D 效果，一键导出带标注尺寸的设计图，交给专业设计师</strong><br>
  纯前端 · 零后端 · 可离线单文件运行
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Vue-3.4-42b883?logo=vue.js&logoColor=white" alt="Vue 3">
  <img src="https://img.shields.io/badge/Three.js-r160-000000?logo=three.js&logoColor=white" alt="Three.js">
  <img src="https://img.shields.io/badge/Vite-5-646CFF?logo=vite&logoColor=white" alt="Vite">
  <img src="https://img.shields.io/badge/version-v4.17-2563EB" alt="version">
  <img src="https://img.shields.io/badge/offline-single--file-16a34a" alt="offline">
</p>

---

## 它解决什么问题

一句话定位：**快速搭出柜体框架 → 确认效果 → 导出带标注尺寸的设计图给专业设计师**（工程图与精确报价由设计师做）。

- **不是 CAD**：不做任意多边形柜体编辑器，不追求工厂级施工图册；
- **报价只做粗估**：按板材 / 封边 / 五金 / 系数快速估个量级，方便方案阶段心里有数；
- **明确不做**：排料优化、铰链建模、五金滑轨选型、开料单精细化。

## 功能地图

| 模块 | 能力 |
|---|---|
| **快速搭建** | 6 套预置柜体（衣柜 / 橱柜 / 满墙电视柜 / 转角柜 / 屏风柜 / 鞋柜）、10 种柜内布局、8 个整墙场景模板（整面衣柜墙 / 整面橱柜 / 阳台洗衣柜 / 餐边水吧 / 浴室柜 / 满墙电视柜 / 整面书柜墙 / 整面玄关柜；整面橱柜可选洗碗机 / 蒸烤箱 / 冰箱）、一键镜像 |
| **多墙空间** | 平面图自由画墙，2D / 3D 双视图同步；L 转角与 T 接头自动延伸闭合，斜墙端面斜接；墙厚 60–400 mm 可调；门 / 窗洞口贯穿开洞，3D 带门窗套与玻璃；3D / 2D 可直接拖动门窗洞口与功能位，并按墙端、中线、柜体边、其他洞口 / 功能位自动吸附对齐；滚轮缩放以光标位置为锚点 |
| **柜体与异形** | 柜体旋转（90° 步进）、双面墙（同一面墙两侧都能放柜）、跨格合并门板（2D / 3D 可直接选中）、任意角圆角、四分之一圆弧柜、顶封板 / 踢脚 / 收口 |
| **样式与效果** | 8 套整体风格一键换装（奶油 / 极简 / 原木 / 轻奢 / 新中式 / 法式 / 日式 / 通透玻璃）、6 种门板造型（平板 / 回字框 / 玻璃框 / 长虹 / 百叶 / 格栅）、3D 视角预设、浅色 / 深色主题 |
| **3D 直改** | 选中柜体直接拖层板 / 中竖板抓手，松手落库（一次拖动 = 一步撤销）；3D 开门时抽屉同步抽出、上翻 / 下翻门绕水平合页轴开合（翻门条形把手自动横装贴开启边）；选中墙体有蓝色轮廓与快捷条；2D 立面拖分格线实时改数据 |
| **功能位系统** | 14 类安装型功能件（水槽 / 灶 / 烟机 / 洗碗机 / 蒸烤箱 / 微波炉 / 消毒柜 / 冰箱 / 洗衣机 / 烘干机 / 台盆…），挂墙可跨柜；台面随柜体自动派生并开孔（圆角矩形 / 圆形手挖孔可编辑）；自动模数一键对齐宿主柜（宽 300–1200 标准档 / 高 / 深）；非破坏性适配（删掉功能位即还原门板 / 层板，3D 有防水盘 / 散热槽 / 通风孔表现）；水电点位图例库（9 类点位可沿墙拖动）与水电点位图；台面参数（前伸 / 前后挡水 / 前角圆角）与高低台快捷 |
| **设计助手** | 方案体检（越墙 / 重叠 / 门宽 / 门高 / 层板跨度 / 挂衣净高 / 功能位净宽净高净深 / 烟机同轴与高度 / 洗碗机距水槽 / 灶下禁装 / 冰箱散热 / 水槽灶间距 / 蒸烤箱上方叠嵌 / 洗衣机净空 / 开孔距台面边 / 台面高度等 20 条规则，点击定位；净空类警告带「自动调整」）、新手三步引导 + 示例衣柜墙、平板触控适配 |
| **交付与报价** | 一键生成自包含「设计师方案包」（平面布置图、参数表、分格明细、按墙面拆分的展开立面、3D 截图、点位表、开孔图、水电点位图）；导出标注立面图 / 三视图 / CSV / JSON / PNG；投影面积、占地、板件净面积三套面积口径；粗估报价支持按板件净面积 / 按投影面积两种计价方式切换，板材单价支持按工程自定义（覆盖默认价，报价 / BOM / 方案包同链路） |
| **设置与偏好** | 顶栏设置抽屉：中 / 英双语界面、12 种计价货币（USD / EUR / GBP / JPY / HKD / AUD 等，按静态参考汇率换算显示）、5 种长度单位（mm / cm / m / in / ft）；偏好只存浏览器本地，工程数据内部始终按 CNY 与 mm 存储 |
| **离线单文件** | `npm run build:offline` 产出单个 HTML（约 7.3 MB），Three.js、模型、加载器按需惰性内联，双击 `file://` 即可运行 |

## 界面预览

| 3D 效果 | 2D 视图 |
|:---:|:---:|
| ![3D 效果](docs/assets/m17-ui-3d.png) | ![2D 视图](docs/assets/m17-ui-2d.png) |
| **整墙橱柜（含台面与功能位）** | **墙体门窗洞口** |
| ![整墙橱柜](docs/assets/m13-kitchen-3d.png) | ![门窗洞口](docs/assets/m18-3d.png) |
| **一键换装 · 门板造型** | **方案体检** |
| ![一键换装](docs/assets/m15-makeover.png) | ![方案体检](docs/assets/m16-check.png) |
| **多墙 L 型空间** | **平面图** |
| ![L 型空间](docs/assets/m3-3d-lshape.png) | ![平面图](docs/assets/m21-floorplan.png) |

## 快速开始

环境要求：Node.js ≥ 18（Vite 5）。

```bash
git clone https://github.com/aaronyls/guilifang.git
cd guilifang
npm install              # postinstall 会把 three 的本地构建复制到 public/vendors
npm run dev              # 打开 http://localhost:5173
npm run build:offline    # 生成 dist/柜立方-离线单文件版.html，双击即用
```

| 脚本 | 作用 |
|---|---|
| `npm run dev` | 本地开发（Vite dev server，默认 5173 端口） |
| `npm run build` | 常规生产构建 |
| `npm run build:offline` | **离线单文件构建**：打包模型 → 清旧产物 → `vite build` → 惰性内联生成单个 HTML |
| `npm run preview` | 预览构建产物 |
| `npm run models:pack` / `models:optimize` | 模型打包 / Draco + WebP 压缩（Python 工具链） |

> 离线包里的 3D 模型均为程序化生成的简模或压缩后的 GLB，不依赖任何在线资源。

## 质量与测试

仓库自带一套 **Playwright 回归 + 纯函数单测**，统一入口 `qa/_runner.mjs`（同时支持浏览器脚本 `qa/regression*.mjs` 与 Node 单测 `qa/unit-*.mjs`）。

```bash
# 1) 先起一个 dev server（QA 脚本默认连 5183 端口）
npm run dev -- --port 5183 --host 127.0.0.1

# 2) 另开终端跑指定用例（可一次传多个）
node qa/_runner.mjs qa/unit-layouts.mjs qa/unit-fixtures.mjs qa/regression40-m20.mjs

# 3) 离线单文件冒烟（需先 npm run build:offline）
node qa/_runner.mjs qa/verify-offline.mjs
```

最近一次门禁水位：**57 套 / 1769 PASS / 0 FAIL**（记录于 `AI迭代手册.md`）。
`qa/regression.js`、`regression2/3/5~9/11` 为早期遗留脚本（针对已下线的旧 2D 立面），不在门禁内。

## 目录结构

```
src/
  store/design.js     Pinia 数据中枢：工程状态 / undo / 持久化
  core/               纯逻辑层：几何、平面几何、3D 坐标、分格引擎、布局与场景、
                      方案体检、功能位与水电点位、吸附对齐、偏好（语言 / 货币 / 单位）、
                      BOM 与面积、导出、方案包
  components/         2D 画布、3D 场景、图层 / 属性面板、各类弹窗
  data/               预置柜体、布局、场景、风格、门板造型、功能件、材料、价格
  brand/              品牌资源（CabiCube Logo 的 data URI，供界面与导出复用）
  assets/             静态图片（Logo 等）
  styles/             设计令牌与全局样式
qa/                   回归脚本（regression*）、单元测试（unit-*）、统一 runner
scripts/              构建、离线单文件打包、模型生成 / 优化
public/               3D 模型（GLB）与本地依赖（three 等）
docs/                 方案与架构文档、界面截图
AI迭代手册.md          交接 / 架构 / 踩坑 / QA 门禁总入口
```

## 几处关键设计

- **三套坐标系**：store（墙面左上、Y 向下、mm）、柜身（去上下留空）、3D 世界（墙内表面中心、Y 向上、1 = 100 mm），换算统一走 `src/core/` 里的几何入口，业务代码不手算。
- **平面几何单一真相**：`src/core/planGeom.js` 同时服务 2D 渲染、投影面积与方案包平面图，避免「画出来」和「算出来」不一致。
- **面积三口径**：投影面积（各面墙矩形并集后相加）、占地（平面轮廓并集）、板件净面积（展开用料），三者不混用。
- **非破坏性适配**：功能位、布局模板、换装都不改用户的原始分格数据，而是读时派生，删掉即还原。
- **离线单文件**：Three.js、GLTFLoader、DRACO 解码器、GLB 模型以 JSON 脚本形式追加在 `</body>` 前，启动时由 `__GLF_BOOT` 按需执行，首屏只加载一个 HTML。

## 文档

- [`AI迭代手册.md`](AI迭代手册.md) — 上手必读：产品边界、目录地图、核心架构、踩坑清单、QA 门禁
- [`docs/定制柜效果设计-产品方案.md`](docs/定制柜效果设计-产品方案.md) — 产品定位与范围
- [`docs/定制柜多墙体与异形柜体-架构演进方案.md`](docs/定制柜多墙体与异形柜体-架构演进方案.md) — 多墙 / 异形柜体架构
- [`docs/定制柜功能位系统-研究与实施计划.md`](docs/定制柜功能位系统-研究与实施计划.md) — 功能位系统设计与实施
- [`docs/定制柜留空与收口-知识参考.md`](docs/定制柜留空与收口-知识参考.md) — 定制柜行业知识参考

## 浏览器支持

建议使用桌面版 Chrome / Edge（Chromium 内核，需 WebGL 2）；平板触控布局可用，复杂编辑体验以桌面端为准。

## 声明

- 本仓库代码用于学习与交流，**暂未附带开源许可证（LICENSE）**；在添加许可证前保留所有权利，商用或二次分发请先联系作者。
- 第三方依赖（Vue、Element Plus、Pinia、Three.js 等）遵循各自的开源许可证。
- 功能件尺寸参考公开行业资料整理，最终以具体型号的安装说明书为准。
