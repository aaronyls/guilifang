# 柜立方 · 项目交接与 AI 迭代手册

> 本手册是给**接手者（人 + AI）**的统一入口：读完能快速理解项目、复现构建、上手迭代。
> 目标：**用最少 Token 让 AI 进入工作状态**。文末附「AI 快速启动模板」可直接复制。
> 更细的历史决策见上层文档：`定制柜效果设计-开发计划.md`、`定制柜多墙体与异形柜体-架构演进方案.md`、`定制柜多墙体与异形柜体-编码实施计划.md`。
> 本轮接手结论（环境/基线/M1 改动地图/待拍板决策）见 `docs/迭代准备-多墙体P0开工.md`。

---

## 0. 30 秒速览

| 项 | 值 |
|---|---|
| 产品 | **柜立方 CabiCube** · 定制柜效果设计工具（纯前端、离线单文件、file:// 双击即用） |
| 一句话定位 | 快速搭出柜子基础框架 → 看效果调到满意 → **导出带标注尺寸的设计图交设计师**（工程图与精确报价由设计师做） |
| 技术栈 | Vue 3 + Vite + Pinia + Element Plus + Three.js（无后端、无构建时外部请求） |
| 唯一交付物 | `dist/柜立方-离线单文件版.html`（≈7.29MB，文件名不可变） |
| 当前版本 | v4.8 = v3.0 R1/R1+ + **M1 多墙地基** + **M2 平面图/异形** + **M3 多墙 3D** + **M4 墙体几何** + **M5 柜体旋转** + **M6 双面墙 / 四分之一圆弧 / 2D 立面下线** + **M7 画墙工具** + **M8 接头端面贴侧面 / 接墙角度吸附** + **M9 交付闭环（面积口径 + 方案包平面图/按面立面 + 转角吸附/干涉）** + **M10 3D 直改分格（拖层板/中竖板抓手）** + **M11 3D 墙身接头闭合（2D/3D 墙带口径分离）** + **M12 3D 墙身斜接（斜墙端面沿宿主外表面切）** + **M13 搭建效率（R2：柜内布局模板 / 场景模板 / 镜像柜体）** + **M14 把手对齐（预设 / 布局 / 场景）+ 3D 抽屉随开门抽出** + **M15 样式效果（R3：门板造型库 / 一键换装 / 3D 视角预设）** + **M16 设计助手（R4：方案体检 / 新手引导 / 平板触控）** + **M17 界面视觉升级（Architectural Studio 设计语言 / 玻璃浮层 / 自适应顶栏 / 3D 渐变棚景）** + **M18 墙体厚度自定义（60–400）+ 门窗洞口（门/窗贯穿开洞、平面符号与沿墙拖动、3D 门窗套与玻璃、导出与持久化、体检挡洞口）** + **M19 功能位系统 P0（功能件目录 / 挂墙功能位 / 台面实时派生与开孔 / 非破坏性 drops / 3D 带孔台面 / 6 条体检 / 场景升级 / 点位表与开孔图 / 报价参考项）** + **M20 界面三修（分层弹窗按钮单行 / 开放格宽高直改联动柜体 / 3D 拖层板实时读数）** + **M21 共用门板 3D 可选 + 板材单价自定义（工程级覆盖表 / 报价·BOM·方案包全链路）** + **M22 品牌识别（柜立方 CabiCube + 产品 LOGO 落位顶栏 / 加载页 / favicon / 方案包 / 图纸）** + **M23 设置与交互深化（设置抽屉：中英双语 / 12 种计价货币 / 5 种长度单位；3D 拖洞口与功能位吸附对齐；滚轮光标锚定缩放；开门 100%=原 85%；报价/开料单按画布统计）** + **M24 功能位 P1-A（自动模数：对齐宿主柜宽/高/深标准档位；体检新增 7 条散热/净距/台面规则 + 自动调整按钮；自由开孔圆孔/圆角矩形可编辑；3D 防水盘/散热槽/通风孔/过管孔表现）** + **M25 功能位 P1-B（水电点位图例库 wall.points[] 可拖 + 水电点位图与方案包/导出；台面参数 前伸/挡水/圆角 R 与高低台快捷；场景扩展：厨房可选件 洗碗机/蒸烤箱/冰箱 + 餐边水吧 + 浴室柜）** + **M26 3D 选区与翻门修（开放格/面板选中轮廓对齐柜身顶；上/下翻门绕水平合页轴开合；长柜翻门条形把手横装贴开启边；选中墙体 3D 蓝框 + 快捷条锚点/标签）** + **M27 计价方式与导出弹窗（报价新增按板件净面积 / 按投影面积切换；投影综合单价 = 板价加权 × 3.6 × 2.2；导出弹窗加宽至 860px + 单行说明，一屏完整显示）** |
| 验证水位 | 在线 **1769 PASS / 0 FAIL**（57 套）= M26 1750（56 套）+ **19（r47 M27）**；离线 **23 + 8 PASS / 0 FAIL**、构建自检 15 项；离线包 **7,295,994 B**（sha256 `c24bbf1a…`） |
| 接手状态 | 2026-11-11 M1/M2；2026-11-13 M3/M4/M5；2026-11-16 M6 → M7 → M8 → **M9（M4 交付闭环）** → **M10（3D 直改分格）** → **M11（3D 墙身接头闭合）** → **M12（3D 墙身斜接）** → **M13（R2 搭建效率：布局模板 / 场景模板 / 镜像）** → **M14（把手对齐 + 3D 抽屉抽出）** → **M15（R3 门板造型库 / 一键换装 / 视角预设）** → **M16（R4 方案体检 / 新手引导 / 平板触控）** → **M17（界面视觉升级 v4.7，2026-12-28）** → **M18（墙厚自定义 + 门窗洞口 v4.8，2026-12-28）** → **M19（功能位系统 P0 v4.9，2026-12-29）** → **M20（界面三修 v4.10，2026-12-30）** → **M21（共用门板可选 + 板材单价自定义 v4.11，2026-12-30）** → **M22（品牌识别：柜立方 CabiCube + LOGO，v4.12，2026-12-30）** → **M23（设置抽屉 / 3D 洞口与功能位拖动 / 光标锚定缩放 / 开门 85% 口径 / 按画布统计，v4.13，2026-12-30）** → **M24（功能位 P1-A：自动模数 / 7 条新体检 + 自动调整 / 圆形开孔编辑 / 3D 适配表现，v4.14，2026-12-30）** → **M25（功能位 P1-B：水电点位图例与点位图 / 台面参数与高低台 / 场景可选件 + 餐边水吧 + 浴室柜，v4.15，2026-12-30）** → **M26（3D 选区与翻门修：格选中轮廓对齐 / 翻门开合 / 翻门把手横装 / 墙体选中轮廓与锚点，v4.16，2026-12-30）** → **M27（计价方式：按板件净面积 / 按投影面积切换 + 导出弹窗加宽一屏显示，v4.17，2026-12-30）**（记录见 `docs/迭代准备-多墙体P0开工.md` §15–§30；M19 方案见 `docs/定制柜功能位系统-研究与实施计划.md`） |

---

## 1. 产品边界（决定「该做什么 / 不做什么」的准绳）

- **核心价值**：搭建效率（场景预设/布局生成）+ 图纸交付（带标注立面图 → 交设计师）。
- **报价只做粗估**，不是核心价值，不再深化。
- **明确砍掉/延后**：排料优化、铰链建模、五金/滑轨选型、开料单精细化、工厂级施工图册。**不做 CAD 级精度、不做任意多边形柜编辑器。**
- **品牌名铁律（2026-12-30 用户定）**：正式产品名 = **柜立方**，英文名 = **CabiCube**（大小写固定：Cabi、Cube 首字母大写）。面向用户的标题 / 品牌露出统一写「柜立方 CabiCube」；技术标识不要动（`app:'guilifang'`、`STORAGE_KEY='guilifang.project.v1'`、`window.__GLF_BOOT`、CSS `glf-*` 前缀、离线包文件名 `柜立方-离线单文件版.html` 等，改了会破坏旧工程兼容 / 已有回归）。
- **产品 LOGO**：用户设计稿 = 深棕圆角立方 + 木色柜门（左上顶面白 + 左侧开放层板）。已裁切为 256×256 白底 JPEG `src/assets/logo-cabicube.jpg`（约 12.8KB），并生成 `src/brand/logo.js`（`CABICUBE_LOGO_URI` data URI）供代码内引用；`index.html` 的加载页与 favicon 各内联一份同源 data URI（加载页在 JS 之前显示，必须直接写在 HTML）。⚠️ 不要依赖 Vite 的 `?inline` / 资源 URL（开发态仍返回 URL，离线单文件会丢图）；`src/brand/logo.js` 改动后需同步更新 `index.html` 的两处 base64。
- **界面文案铁律（2026-12-30 用户定，后续所有功能默认遵守）**：功能说明、使用提示、取值范围解释、免责声明一律收进 `src/components/HelpModal.vue` 的「使用说明」，**不在界面直接展示**；界面只留字段、数值、状态与交互控件（必要提示可用 `title` 悬停）。除非用户特别说明，不要新增 `.hint` / `.dc-tip` 说明块、说明性 badge 或卡片副标题描述。删除界面说明时**必须同步补进使用说明**，保证信息不丢。守门用例：`qa/regression39-ui.mjs`（U1 / U4）。

---

## 2. 运行与构建

```powershell
# 开发（⚠️ vite.config.js 默认端口是 5173，但全部 QA 脚本硬编码 5183，必须显式传参）
node node_modules/vite/bin/vite.js --port 5183 --host 127.0.0.1

# 在线回归（⚠️ 本机没有 playwright-cli，统一用仓库自带 runner，详见 §6）
node qa/_runner.mjs qa/regression4.js qa/regression12.js qa/regression13.js qa/regression14.js `
  qa/regression15-p23.mjs qa/regression16-rotation.mjs qa/regression17-designpack.mjs `
  qa/regression18-r2optim.mjs qa/regression19-quickfixes.mjs `
  qa/unit-dim.mjs qa/unit-geom.mjs qa/unit-handle.mjs --channel chromium

# 构建离线单文件（⚠️ 先停 dev server，否则 dist 被锁；本机 esbuild 需绕过，已封装成一条命令）
node scripts/build-offline.mjs

# 等价手工四步（需先准备好 qa/tmp/esbuild-bin/esbuild.exe 并设 ESBUILD_BINARY_PATH）
# node scripts/vendor-glb.mjs → node scripts/clean-dist.mjs
# → node node_modules/vite/bin/vite.js build → node scripts/build-standalone.mjs

# 离线冒烟（file://，不需要 dev server）
node qa/_runner.mjs qa/verify-offline.mjs
```

> **每轮编码结束的交付验收（强制）**：`node scripts/accept-offline.mjs`（构建 + 冒烟 + 浏览器打开），详见 §6.1。

**构建链**：`vendor-glb.mjs`（打包模型）→ `clean-dist.mjs`（移旧产物到 `qa/tmp/dist-trash`，勿删）→ `vite build` → `build-standalone.mjs`（惰性内联 + **14 项自检**）。

> ⚠️ **本机 esbuild 坑**：工程根/node_modules 下的 `esbuild.exe` 会被本机权限拒绝，`vite build`/`vendor-glb` 直接失败。绕过：把 `node_modules/@esbuild/win32-x64/esbuild.exe` 复制到 `qa/tmp/esbuild-bin/`，构建前设 `$env:ESBUILD_BINARY_PATH` 指向该副本，再跑上面四步。实测产物与旧构建**字节级一致**。

---

## 3. 目录地图（每个文件一句话）

```
src/
  store/design.js       ★ 唯一数据中枢（Pinia）：state/getters/actions/undo
  core/
    cabinet.js          分格引擎：splitCells/removeDivider/bodyOf/ensureSpecs + 平面轮廓生成器 makePlanOutline/cabinetPlanOutline
    parts.js            BOM/开料/报价：buildBOM/summarizeParts + 面积三口径
                        （cabinetFacadeRect / wallProjectionArea / cabinetFootprintArea / roomPlanFootprintArea）
    render2d.js         2D 渲染：renderWallSVG / renderFloorplanSVG（含闭合区域）/ renderMiniPlanSVG / drawCabinet / pickAt2D
    layouts.js          ★ M13 柜内布局模板（LAYOUTS/buildLayoutCells）+ 场景模板（SCENES/buildSceneBays）
                        + mirrorCellsX；纯函数、无 store 依赖，unit-layouts 直接单测
    checks.js           ★ M16 方案体检纯函数 checkRoom(room) → 10 条规则（越墙/重叠/门宽/门高/抽屉高/
                        柜深/柜高/层板跨度/小格/挂衣净高）；只提示不改数据，unit-checks 直接单测
    planGeom.js         ★ M9 平面几何唯一实现：floorplanSegments / planLocalToWorld / cabPlanWorld /
                        planOutlineWorld / planWallEdge / snapPlanX（转角吸附）/ roomInterferences（干涉检测）
    geometry.js         几何：矩形运算 + outline 轮廓（path/命中/面积/并集/投影，二次贝塞尔近似）+ 接头判定

    frame3d.js          ★ M3 3D 空间坐标系：墙段中心/锚点/墙变换(绕Y -angle+平移)/局部↔世界/空间包围盒/内侧法线
    decorPlace.js       陈设挂载：mount(inside/top/face/floor/wall)+dz+rotY
    exporters.js        导出：三视图/标注立面/CSV/JSON + M9 平面布置图(buildFloorplanExportSVG) +
                        按面拆分的展开立面(wallFaceViews/buildWallFaceSVG)+ 全空间编号(cabinetTagMap)
    designerPack.js     设计师方案包（自包含 HTML，含 3D 截图 captureShot）
    assets3d.js         3D 模型：REGISTRY/懒加载/进度/__decorModelState
    persist.js          持久化：SCHEMA=3/normalizeProject/snapshot/幂等迁移（判据=walls 是否存在）
    sceneBridge.js      3D API 桥（registerThree/getThreeApi/capture）
    modelSources.json   模型唯一真相源 → modelManifest.json（61 件）
  components/
    Canvas2D.vue        2D 画布：立面 / 平面图 两模式 + 全部指针交互（墙体拖拽、柜体圆角、跨墙拖柜）
    MiniPlan.vue        画布左上角半透明迷你平面图（点击切平面图）
    Canvas3D.vue        ★ 3D 场景（v-if 按需挂载）：多墙 group / 拾取拖动 / 分格抓手(divRoot) / 轮廓层(outlineRoot)
    LeftPanel/RightPanel/TopBar/StatusBar  图层（画布→墙→对象三级）/属性/顶栏/底栏
    ExportModal/QuoteModal/BomModal/HelpModal/GenModal/SplitModal  各类弹窗
    StyleModal.vue      M15 一键换装弹窗（8 套风格 + 6 种门板造型）
    CheckModal.vue      M16 方案体检弹窗（警告/建议清单，点条目定位到柜体或格子）
    GuideModal.vue      M16 新手引导（三步上手 + 一键示例衣柜墙；首次启动无工程时自动弹）
  data/                 presets/styles/doorStyles/decor/prices/materials/index
scripts/                构建 + 模型生成（Python：pack/optimize/gen-parametric）
qa/                     ★ 回归脚本 55 套（含 unit-*）+ 统一 runner `qa/_runner.mjs` + verify-offline
index.html             启动 Loading（#glf-boot 遮罩）
```

**★ = 改动最频繁、最需要先读的文件。**

---

## 4. 核心架构（必须知道，否则必踩坑）

### 4.1 三套坐标系（勿混）

| 场景 | 原点 | X | Y | 单位 |
|---|---|---|---|---|
| store（墙/柜体） | 墙面左上 | 右 | **下** | mm |
| 柜身坐标 | 柜身左上（去留空） | 右 | 下 | mm |
| 3D 世界 | 墙内表面中心 | 右 | **上** | 世界单位（`SCALE=0.01`，1=100mm） |

3D 世界 Z 正方向 = 从墙面指向观众，z=0 是墙面。

### 4.2 数据模型（简，SCHEMA 3 / M1 后）

```js
canvases[]          // 一个画布 = 一个「空间 room」（M1 起；单墙即退化情形）
 └─ { id, name, w, h, walls[], activeWallIdx, blocks[], cabinets[] }
wall    = { id, name, length, height, angle, x, y, curve, thickness }  // thickness 默认 120
cabinet = { id, name, x, y, w, h, d, wallId, rotation, cornerR{}, outline, cells[], specs{}, decos[], panels[] }
block   = { id, name, x, y, w, h, d, wallId, hidden }
cell    = { type: 'open'|'door'|'drawer', mat, x, y, w, h, leaves, hinge, handle }
decor   = { did, kind, x, y, w, h, d, dz, rotY }   // 坐标相对柜身左上
```
- `cabinet.outline` = **平面 footprint**（x 沿墙、y 深度，深度 0 = 墙内表面；顶点可带 `r` 圆角），`cornerR={br,bl}` 是**平面图里拖前侧两角**写入的圆角半径（贴墙侧 `tl/tr` 恒为 0，保证贴墙边是直边），`commit()`/normalize 用 `makePlanOutline` 派生 outline；`outline=null` = 矩形。
- `cabinet.x` **允许越出墙面**（阳角转角柜可负值/超墙宽）。

- **真相源**：`walls[activeWallIdx].length/height`；`room.w/h` 只是活动墙尺寸的**兼容镜像**（`commit()` 会把裸写的 `room.w/h` 反推回墙段）。
- `wall` getter：**单墙 room 直接返回 room 本体**（身份稳定，187 项回归与 QA ~50 处直写依赖它）；多墙返回按 `wallId` 过滤的只读合成视图 → **多墙下所有写操作必须走 `room`/actions**。
- `commit()/undo/redo` 存的是 `JSON.stringify(this.room)`（空间快照，含 walls/activeWallIdx/全部墙柜体）。
- 柜体 `specs` 字段极多（板厚/背板/封边/脚线/顶板工艺/拉条等），统一由 `ensureSpecs(cb)` 补默认值。
- 墙体/画布 action：`addWall/addWallFromPoint/switchActiveWall/setWallProp/deleteWall/deleteCanvas/selectWall`；柜体 action：`moveCabinetInPlan/setCabinetCornerRadius/setCabinetOutline/setCabinetRotation`；视图 `setCanvasMode('elevation'|'floorplan'|'top')`。
- 图层树三级 getter：`wallsWithObjects`（空间 → 墙 → 该墙的柜体/块）。

### 4.3 陈设挂载（v2.3+）

- `mount`：inside/top/face/floor/wall，判定统一在 `decorPlace.js`。
- **Z 用「物品背面 Z」**（不是中心）；`dz`=相对挂载基准偏移，`null`=默认；`rotY`=绕 Y 朝向（0~359）。
- 3D：Shift+拖动沿深度轴移动；越界自动夹取；挂载切换用 `remapDz` 按绝对 Z 迁移防跳位。

### 4.4 报价口径（易错）

- **投影面积** = 柜体投影到墙面的**矩形并集**（重叠只算一次），唯一实现 `parts.cabinetFootprintArea(wall)`（Y 扫线+X 合并）。
- **板件净面积 ≠ 投影面积**（前者是展开用料，天然更大）—— 曾因此出「墙 11㎡ 柜 24㎡」bug。
- **板材类型计价**：`prices.BOARD_TYPES`（颗粒板118/多层实木板158/大芯板172/实木板320 元/㎡），`store.boardBody/boardDoor` 分开选；面板贴皮只影响花色**不计价差**；玻璃/镜面/金属走 `cat='special'` 按饰面价。
- 费用自洽：`board = boardBody+boardDoor+special`；`material = board+band+hardware`；`total = material × 2.2`（逐级取整）。

### 4.5 3D 加载策略（v2.4+）

- **Canvas3D 用 `v-if`（非 v-show）**，切 3D 才执行 Three.js。
- 模型按品类懒加载 + 并发上限 2 + 优先级队列 + 就绪后**定点替换**（不整场重建）。
- 离线单文件：three/GLTFLoader/DRACO/61 件 GLB base64/draco_decoder 以 `<script type="application/json">` 文本放 `</body>` 前；切 3D 时 `__GLF_BOOT.runVendor(name)` 执行；解码器走 `blobUrl('dracoDecoder')` + `setURLModifier`（file:// 零外部请求）。
- **KTX2 变体绝不进离线包**（仅公网/dev）；离线只内联 WebP/Draco（2334KB ≤ 4096KB 预算）。
- 61 件模型 = 35 polyhaven + 26 parametric（`gen-parametric-models.py` 手写 glTF）；唯一真相源 `modelSources.json` → `modelManifest.json`。

### 4.6 验证「模型真加载」

别用 `decorMeshes` 数量判断（程序化占位也有网格，会假阳性）。查 `window.__decorModelState()`：

```js
const m = window.__decorModelState();
const ready = Object.values(m).filter(v => v.state === 'ready').length;
// 还要校验 size 有效（x>0 && y>0）
```

### 4.7 多墙 3D（M3）

3D 世界里**每面墙一个 `THREE.Group`**，墙 / 柜体 / 预留块 / 陈设全部挂在自己那面墙的 group 下：

```
世界 = Group(绕 Y 旋转 −angle, 平移到墙段中心) × 墙段局部坐标（M2 的单墙公式，一字未改）
```

- 换算唯一入口 `src/core/frame3d.js`：`wallCenter / roomAnchor / wallFrame / localToWorld / worldToLocal / spaceBounds / inwardNormal`。
- **锚点规则**：单墙 → 锚点 = 该墙中心 ⇒ group 是单位变换（与 M2 单墙 3D 像素级等价，640 项回归零破坏）；多墙 → 锚点 = 所有墙段端点包围盒中心 ⇒ L/U 型居中。
- **角度符号**：plan 的角度 θ（Y 向下、顺时针为正）→ `rotation.y = −θ`。plan 的 +y 映射世界 +Z（朝室内）。
- 局部坐标口径不变：`lx = x*SCALE − 墙长/2`、`ly = 墙高 − (y+h)*SCALE`、`lz = 深度*SCALE`。需要世界坐标（包围盒 / 拾取 / 拖动比例）时统一过 `toWorld(wallId, ...)`。
- **相机**：多墙按 `spaceBounds` 取景，方位角取 `inwardNormal`（各墙内侧法线平均）——否则实体墙会挡住另一面墙上的柜子。单墙仍走原 `fitDistance` 口径。
- **跨墙查找**：`cabinetById / blockById` 查整个 room（不再只查活动墙）；拖动夹取与陈设夹取都走 `_wallViewOf(wallId)`，按**对象所在墙**的尺寸算。
- **3D 点墙 = 切活动墙**：`userData.wallId` 带上墙 id，多墙时点墙调 `selectWall`。
- 调试：`__three.debug().wallFrames`（每墙 rotY/pos/尺寸/子节点数）、`__three.debug().wallGroups / wallMeshes`、`__three.debug().cabs`（**世界坐标** + wallId）、`__three.screenOf(wallId, xmm, ymm, zmm)`（局部 mm → 页面坐标，自动化点击用）。
- 已知取舍：相邻墙的柜体在**转角处会互相侵入**（真实转角柜也是重叠量，M4 做投影面积/干涉时统一处理）；墙盒两端各外扩 `WALL_T`（150mm），L/U 转角不留缺口。

### 4.8 柜体朝向（v3.6）

柜体可以绕自身中心旋转，改变面向。**唯一换算入口 `cabinet.cabinetPlanFrame(cb)`**，2D 平面 / 3D / 拾取 / 包围盒全部走它：

```
本地 (u = 沿墙 0..w, v = 深度 0..d)  --旋转 rad-->  墙局部平面 (u', v')
去程 place(u,v) / 回程 unplace(u',v')，两者必须成对使用
```

- **旋转支点 = 轮廓中心 `(w/2, d/2)`**，转完再平移，使 **u' 最小 = 0、v' 最小 = 0**。
  ⇒ `cb.x` 永远是 **footprint 沿墙左边缘**；⇒ 柜体永远在墙内侧，**不会转进墙里**。
- **角度语义**（plan 视角，+ 为顺时针）：`0°` 背板贴墙；`90°/270°` 一侧贴墙、向房间深处伸出（岛柜/隔断柜）；`180°` 原地掉头。
- 0° 时 `du = dv = 0`，`place` 是恒等映射 ⇒ **与 v3.5 之前逐像素一致**（764 项旧回归零破坏）。
- **3D**：每个柜体外面多套一层 `holder`（`userData.kind = 'cabinetHolder'`），`holder.rotation.y = −rad`、位置在旋转中心，内层 group 把原点平移回柜体本地 ⇒ `buildCabinet()` 内部所有几何公式一字未改。调试：`__three.debug().cabHolders`。
- **2D 立面画的是「柜体自己的正视图」**（与平面朝向无关，否则转 90° 就没法编辑内部），左上角有 `↻ 90°` 角标提示；平面图里标签也带角度。
- 入口：属性面板「基础 › 朝向」（0/90/180/270 + ↶↷ + 归零，附「左侧贴墙/向房间伸出」人话说明）、画布快捷条 `↶ 90° / ↷ 90°`（选中柜体时出现）、store `setCabinetRotation(cbId, deg)` / `rotateCabinet(cbId, delta)`。旋转进 undo 栈。
- 旋转后 `decor` / `panel` / 单元格的包围盒都按同一 frame 换算，所以选中框、悬停、快捷条锚点不会脱位。

### 4.9 墙体接头 / 接墙拉直 / 双面墙 / 圆角上限（v3.7–v3.9）

**① 墙体接头：端面贴到宿主侧面（`geometry.wallAttachments` + `wallJointExtends`）**

`wall.length` 是**「含相交位置」的输入长度**（转角量到对方墙中心线）。绘制/建模时：

```
接头 = 一条墙的**端点**落在另一条墙的中线上（容差 3mm）且两者不共线（|sin Δ| ≥ 0.15）
      · 落在宿主端点 → L 型转角（mid=false，不标距离）
      · 落在宿主中段 → T 型接头（mid=true，平面图标 d1 / d2 = 到宿主两端的距离）
延展量（2D）= 宿主墙厚 / 2   → 墙带对称，端面正好落在宿主**外表面**
延展量（3D）= 宿主墙厚       → 墙身偏中心线一侧（z∈[−t,0]），穿到外表面要走整厚
宿主墙不动（T 型贯穿墙保持整段）；各端延展夹取到「半墙长」
共线续接（一面长墙拆两段）→ 不算接头、不延展、不标
```

- 唯一实现：`wallAttachments(walls) → Map<wallId, {s,e}>`，每端 `{hostId, hostAngle, along, d1, d2, t, mid}`；
  **`wallJointExtends(walls)`（正值 = 向外延展）**与 `wallTJoints(walls)`（T 型标注点）都从它派生。
  v3.8 的 `wallJointTrims`（缩回）已删除 —— 那会在角部留 t×t 缺口，看起来像「换一条边相交」。
- 2D：`floorplanSegments` 画 `sx = x − dx·es`、`vlen = len + es + ee`（`ts/te` 恒 0，只喂旧调用方）；
  T 型标注在 `<g data-tjoint>` 里（接头刻度 + 两根尺寸线 + 两个数字，同墙多接头自动**错行**）。
- 3D：`Canvas3D` 建墙 `wallLen = ww + extS + extE`、`wallCx = (extE − extS)/2`，`EdgesGeometry` 同步；
  柜体/陈设照旧按 `ww` 定位，不受影响。`debug().wallFrames[].len3d` 读的是盒子实际宽度。
- ⚠️ **2D 画 3060、3D 建 3120 是口径差异不是 bug**（对称带 vs 单侧墙身），别拿两个数字互相比。
- **别再拿 2D 可见长度反推数据**：它是 `len + es + ee`，不是 `wall.length`。

**①a 接墙拉直（v3.9，`geometry.straightenOntoWall`）**

```
方向落在「与宿主成 0/90/180°」±12° 内 → 角度吸附成整角，
端点 = 「从固定端沿该角度射向宿主中线」的交点（所以角度正、接头又不断）
共线续接（方向与宿主平行、无交点）→ 只校准角度（{keep:true}），端点保持吸附点
斜接（与宿主差 > 12°）→ 不拉直
```

- 唯一入口 `straightenOntoWall(walls, hostId, anchor, dir, tol=12)`：
  `moveWallEndpoint`（`end` / `start` 两个分支）与 `Canvas2D.buildDraft` 都调它，别再各写一份。
- 自由拖拽（未吸到墙）仍按 45° 倍数吸附角度，容差 **10°**，否则保持原角度只改长度。
- 求交点前会校验交点确实落在宿主墙身上；固定端不在中线上时共线场景直接放弃（接不上）。

**①b 画墙工具（v3.8，平面图操作条「✎ 画墙」）**

| 操作 | 行为 |
|---|---|
| 在墙上按下 | 起点吸附到该墙**中线任意位置**（T 型）→ 立刻显示到两边的距离 |
| 在空白按下 | 自由起笔；终点靠近任一墙 → 吸附到中线或端点（端点优先，容差 180mm） |
| 拖动中 | 虚线墙带 + 长度气泡；没吸到墙时按 45° 倍数吸附角度、长度取 10mm 整 |
| 松开 | 长度 ≥ 100mm 才落墙；落墙后进撤销栈、切活动墙、**画墙模式保持开启**（可连画）；Esc 退出 |

- store：`setWallDraw(bool)` / `addWallDrawn({x1,y1,x2,y2})` / `planDraft`（草稿，不进历史）。
- 吸附入口：`snapToWallNetwork(walls, pt, {excludeWallId, tolEnd, tolLine})`；`moveWallEndpoint` / `moveWall` 也用它。
- ⚠️ 角度必须保留 2 位小数（`addWallDrawn` / `dirAngle`）：取整到 1° 在 3m 墙上偏 5mm，端点就落不到中线。
- ⚠️ 端点吸附到墙时**直接写吸附点坐标**，不要用「终点 − 长度 × 方向」反算（长度取整会把起点推离中线 1mm）。
- ⚠️ 已知限制：拖动宿主墙**不会**带着依附墙一起走（各墙独立）；接头靠坐标重合判定，拖远了就断开，重拖端点即可。

**② 一面墙两个面（`cabinet.side` / `block.side`）**

`side = +1` = 墙法线正侧（原来的「室内侧」），`side = −1` = 另一面。

- 平面：`planLocalToWorld(sg, along0, u, v, side)` 只翻法线符号；柜体的沿墙占位区间**不变**（整块绕竖直轴转 180°，靠 `fr.extent.u1 − u` 镜像）。
- 3D：`holder.rotation.y = π − rotation`，深度走 −z（背面柜体退到墙厚之后）；`cabPlanToWall(cb, u, v)` 是唯一换算入口，包围盒 / 陈设 / 单元格 / 屏幕投影全走它。
- 入口：属性面板「朝向 › 所在面」；平面图里把柜子**拖到墙的另一侧**会自动换面（`nearestPlanWall` 返回带符号深度 → `moveCabinetInPlan({side})`）。
- 持久化：`persist.normalizeCabinet/normalizeBlock` 都写 `side`。

**③ 圆角上限 = 短边长度（四分之一圆弧）**

- `setCabinetCornerRadius` / `makePlanOutline` / `persist.normalizeCornerR` 三处同口径：单个角 ≤ `min(w,d)`，
  同一条边（前脸 `w`）两角之和 ≤ `w`；**冲突时以刚拖的那个角为准**，另一个角自动让位（否则「拖不动」）。
- 1/4 圆弧时 `planExtrudeLoops` 的内轮廓半径会被夹到 `min(innerW, innerD)`，板带在极端处略厚 —— 属已知取舍。

**④ 2D 立面视图下线**

- 顶部只剩 **平面图 / 3D 效果**；`canvasMode` 默认 `floorplan`，切空间/删墙都不再自动跳立面。
- `renderWallSVG` **保留**（导出三视图 / 方案包 `ExportModal` 仍在用），Canvas2D 里立面分支退化为**兼容层**：
  只有代码显式 `setCanvasMode('elevation')` 才会渲染（老回归脚本正是这么做的）。
- 交互口径变化：Esc = 清空选择（不再回立面）；双击平面图墙体 = 切 3D；MiniPlan 入口随立面一起下线（组件保留、不再渲染）。
- 柜体创建/调整的主场是 3D：点柜体/门板/单元格都走 `pick()` → `store.setSelection`，分格走快捷条「横/纵分层」，尺寸位置走属性面板。

**⑤ 3D 重建调度加兜底（顺手修的真 bug）**

`queueRebuild()` 原来只挂 `requestAnimationFrame`。切到 2D 再切回 3D、或标签页在后台时，rAF 可能长时间不回调
（headless 合成器停顿也复现过）→ **数据变了但 3D 不动，且 `rebuildQueued` 永远卡 true，后续重建全部免疫**。
现在 rAF 与 `setTimeout(80ms)` 双保险，谁先到谁执行并取消另一个。调试：`__three.debug().rebuilds / roomWatchHits / queued`。


### 4.8 界面设计系统（M17 / v4.7）

- 设计语言：**Architectural Studio**（温润纸面 + 墨色主色 + 黄铜点缀 + 玻璃浮层）。颜色 / 圆角 / 阴影 / 玻璃 / 画布底纹全部在 `src/styles/tokens.css`（primitive → semantic → component），Element Plus 映射在 `global.css`；组件 `<style scoped>` 里不写原始色值。
- ⚠️ 样式红线（改 UI 前先看）：
  1. `--radius` 必须保持 `6px`（r10 断言）；需要 9–14px 的组件用显式值或 `--radius-lg`。
  2. 报价弹窗（QuoteModal）内**不能出现任何 gradient**（r12 断言），`.q-hero` 纯色。
  3. `.ctx` 上下文工具条**右对齐对象右上角**（r12 断言 `dx ≤ 16`），`CW=70` 与 `right` 定位算法别改；改按钮高度需保持整体 ≈70px。
  4. MiniPlan 背景必须半透明（r22：`0.3 < alpha < 0.995`），尺寸 176×132。
  5. `Canvas3D` 的 `scene.background` 是渐变 `CanvasTexture`；`debug().bg` 返回 `'gradient'`（别直接 `getHexString()`）。
  6. 3D 门/抽屉缓动按 dt 归一（`stepDoors(dt)`，别改回固定每帧步长）；压在 WebGL 画布上方的浮层（视图 Tab / 工具条 / 3D 控件）不要加 `backdrop-filter` —— 软件渲染会掉帧，r34 抽屉动画断言会超时。
- 浮层材质：`--glass` / `--glass-strong` + `backdrop-filter: blur(14px) saturate(1.2)`，用于视图切换、缩放条、MiniPlan、工具条、3D 浮层。
- 画布：`--canvas-bg`（柔光渐变）+ `.canvas-area::before` 点阵；图纸 SVG 投影在 `Canvas2D.vue`。
- toast：`.el-message { margin-top: calc(var(--topbar-h) + 4px) }` 落在顶栏下方。
- 顶栏两档响应：≤1180（缩间距 / 隐藏 meta）、≤980（隐藏品牌字）；新增按钮要保证 1500 / 1180 / 1024 / 980 不溢出。
- 证据与约束见 `docs/迭代准备-多墙体P0开工.md` §29。

### 4.9 墙厚与门窗洞口（M18 / v4.8）

- **墙厚**：`wall.thickness` 60–400 mm（默认 120）。右栏「墙面尺寸 › 墙厚」改；2D 墙带（`floorplanSegments.t`）、3D 墙身（`thick3d` / `wallJoinSolids` / 窗洞深度）、柜体贴墙偏移、门窗洞分块深度共用它。`setWallSize` / 改长度 / 拖端点 / 整墙平移后都会 `clampWallOpenings`。
- **洞口数据**：`wall.openings = [{ id, kind:'door'|'window', x, w, sill, h, hinge, swing }]`（mm；x 距墙起点、sill 为洞口下沿离地高，门洞恒 0）。纯函数都在 `src/core/openings.js`（夹取 / 空闲位 / 展示名 / `openingPieces` 分块）；`persist.normalizeWall` 白名单保留 openings，旧数据补 `[]`；`resetCanvas` 清空洞口。
- **2D**：`renderFloorplanSVG` 在墙带之上画洞口（门 = 门垛 + 门扇 + 虚线开启弧；窗 = 三线窗）；`[data-opening][data-opening-wall]` 可直接点选、沿墙拖动（`drag.type='openingMove'`，一次拖动一步撤销）。有洞口的墙，墙名再抬高 240 避开洞口标签。
- **3D**：`openingPieces` 把墙身拆成「x 区间 × 竖向实心带」——靠墙端整高块用 `clipQuadByS` 裁剪 quad → 斜接端头照旧闭合；洞口区间用整厚矩形（门楣 / 窗台 / 窗楣）；重叠洞口按竖向并集只挖一次。门洞加 3 件门框套，窗洞 4 件 + 宽窗中梃（w ≥ 1200 才加）+ 1 片半透明玻璃。调试：`__three.openingInfo()`（wallPieces / frameMeshes / glassMeshes）、`debug().openingFrames/openingGlass`。
- **导出 / 体检**：`buildFloorplanExportSVG` 平面带洞口；`buildWallFaceSVG`（展开立面）与 `renderWallSVG`（三视图）画门窗；`checks.js` 第 11 条 `opening-blocked`（柜体立面与同墙洞口重叠 > 20mm → warn）。
- ⚠️ **改 3D 墙体不要绕开 `openingPieces`**：没洞口时它返回原 quad 一整块（M11/M12 几何零变化，r32/r33 全绿的前提）；有洞口时端头块必须保留裁剪后的 quad，不能全换成方盒子（斜接端头会露缝）。


### 4.10 功能位系统（M19 / v4.9）

- **五层模型**：① 功能件目录 `src/data/fixtures.js`（14 件，含冰箱/洗衣机/水槽/灶/烟机/洗碗机/蒸烤箱/微波炉/消毒柜/台盆；面板/机体/净空/开孔/水电点位/散热/扣减规则单一真相源）→ ② 台面与开孔 `src/core/fixtures.js`（`wall.counter` 参数 + `wall.cutouts` 手挖孔，派生 `counterRuns` / `fixtureCutouts`）→ ③ 功能位实例 `wall.fixtures[]`（**挂墙**、可跨柜、`side=±1`）→ ④ 柜体非破坏性适配 `fixtureDrops`（读时派生，不改 `cells`/`panels`）→ ⑤ 体检 / 点位表 / 开孔图 / 报价参考项。
- **挂墙坐标**：`x` 从墙左端、`y` 从墙顶向下（mm），离地高 = `wall.height − (y + h)`；台面平面 `x` 沿墙、`y` 沿进深（从墙内表面指向观众）。SCHEMA 仍为 3，`normalizeWall` 补 `counter/cutouts/fixtures`，`COUNTER_DEFAULT.on=false` → 旧工程零变化。
- **台面实时派生**：同面、同侧、贴地、顶高一致（±5）且间隙 ≤30 的地柜合并成一段；顶高不同自动分段（高低台）。台面不是可拖对象，只存参数；3D 用 `THREE.Shape.holes + ExtrudeGeometry` 一次挤出带孔台面（不引 CSG / 不加 GLB）；功能位用程序化简模。
- **非破坏性 drops**：`fixtureDrops(cb, wall)` 返回 `cells/panels/shelves/dividers/hideParts/decorDoors/extras/hits`，`buildParts(cb,{wall})` / `cabinetHardware(cb,{wall})` / `Canvas3D` / `drawCabinet` 都消费同一份；删功能位即恢复门板/抽面/层板/底板。⚠️ 跨柜功能位会「擦到」邻柜，找宿主柜要取覆盖宽度最大的那个，不要用 `find` 第一个命中。
- **场景专用隐藏布局**：`SCENE_LAYOUTS`（`kitchen-fx` / `top-fx`）经 `layoutById` 回落解析，**不进右栏「柜内布局」按钮**（`LAYOUTS` 恒 10 个）。功能位场景各跨按设备净空定宽，必须显式锁 `leaves:1` + `handle:'dot'`，否则同排混用单开门/对开门、把手档位不齐，破 M14 对齐规则。
- **场景 / 落位**：`buildScenePlan(sceneId,W,H)` → `{bays,counter,fixtures}`，`applyScene` 同一 commit 落库。`kitchen-wall` 升级为地柜 + 台面 + 5 类功能位 + 吊柜（吊柜顶 `y=H−2240`，即台面完成面上方 700 净空），新增 `balcony-laundry`。⚠️ `applyScene` 的 `findFreePosFor` 必须 `{preferBottom:true}`，否则柜体组不贴墙顶时会被整体上移、地柜悬空（旧场景 `bh=墙高`，结果不变）。
- **交付 / 报价**：`designerPack` 增「功能位与水电点位表」+ 内嵌台面开孔图（`exporters.buildCounterCutoutSVG`）；`ExportModal` 增「台面开孔图 PNG」与「功能位与水电点位表 CSV」；`QuoteModal` 把 `bom.counter.items` 列为**参考项（不计入板材 ×2.2 主报价）**。
- **体检**：`checks.js` 6 条 `fx-*` 规则（净宽 / 净高 / 净深 / 烟机同轴 / 洗碗机距水槽 ≤3m / 灶下禁装电器），`CheckModal.goto` 可定位功能位。

### 4.11 开放格直改 / 拖层板实时读数 / 分层弹窗按钮（M20 / v4.10）

- **开放格宽高直改**：右栏单元格面板（`selType === 'board'`）的「宽 / 高」对开放格启用 `DimInput`，门板/抽屉格仍只读；`data-role="cell-size"` 是测试锚点。
  - store 新增 `resizeCell(cellIndex, key, value)`：贴柜身外轮廓（`body.ow/oh`）的格 → 走 `dragCellEdge → dragCabinetEdge` 联动改柜体 `w/h`（**左上角锚定：宽向右长、高向下长**，与 `setCabinetSize` 同口径）；内部格 → 只挪分隔线。贴墙/重叠被拒时 `_undo.pop()` + 保留原值。
  - `DimInput` 聚焦期间不吃外部 prop 更新 → 输入被夹取/拒绝后要 `nextTick` 递增 `:key`（`boardSizeKey`）强制回显真实值，否则框里留着用户输的越界数字。
- **3D 拖层板实时读数**：`Canvas3D.moveDivDrag` 每次移动调 `store.previewDividerPos(id, want)`（只改 `selection.pos` 显示值，**不动 `cells`**）；松手 `endDivDrag` 才 `commit + dragDivider`。右栏「位置」是 `el-input-number :model-value="store.selection.pos"`，天然跟着刷新。2D 拖层板本来就走 `dragDivider` 实时改数据+选区。
- **分层弹窗快捷按钮**：`.quick button` 加 `white-space: nowrap; flex: 0 0 auto; line-height: 1; display: inline-flex`，`.quick` `flex-shrink: 0`，避免 380px 弹窗里把「2 份」折成两行。测试读 `getBoundingClientRect().height === 28` 与 `scrollHeight <= clientHeight`。
- 回归：`qa/regression40-m20.mjs`（21 条：G1 弹窗按钮 / G2 开放格改宽高+撤销+内部格+外轮廓格+门板只读+越界回显 / G3 3D 拖层板中途读数+松手落库）。

### 4.12 共用门板可选 + 板材单价自定义（M21 / v4.11）

- **共用门板（跨格门板 `cb.panels`）在 3D 可选**：`Canvas3D.onPointerDown` 的命中分支必须显式处理 `hit.kind === 'panel'` →
  `store.setSelection({ type:'panel', id: hit.id, pid: hit.pid })`；之前缺这一支，命中后直接落入柜体拖动，
  选区永远停在旧对象（右栏也就打不开「合并门板」）。选中后仍可拖动柜体（与 cell 同口径），悬停 `hover.type='panel'` 已带 `pid`。
  ⚠️ 选中面板时 `refreshDivHandles` 仍会在门板前画分格抓手（M10 既有设计「门板也挡不住」），贴着分格缝点会优先抓到抓手；点门板其他位置即选中面板。
- **板材单价自定义（工程级覆盖表 `store.boardPrices`）**：
  - 数据：`{ [基材key]: 元/㎡ }`，缺省 `{}`；`data/prices.js` 新增 `normalizeBoardPrices(raw)`（只留合法、>0、与默认价不同的 key，保留 2 位小数）与 `boardUnitPrice(key, prices)`（覆盖优先、非法回落默认）。同一基材的柜体/柜门共用覆盖价（两行输入框同材质时同步显示）。
  - 计算：`summarizeParts(parts, { boardBody, boardDoor, boardPrices })` 的 bodyUnitBase/doorUnitBase 用 `boardUnitPrice`，`boardTypes.bodyUnit/doorUnit`、`groups[].unit`、`cost` 全跟着变；`buildBOM(room, opts)` 透传 `boardPrices`。
  - UI：`QuoteModal`「板材类型」区每行：板材 select + 单价 `el-input-number`（1–9999，`data-role="board-price-body|door"`）+「恢复默认」按钮（`data-role="board-price-reset-body|door"`，无覆盖时禁用），板材下拉 label 也显示当前有效单价；`BomModal.rowCost` 同步用 `boardUnitPrice`；方案包汇总卡片显示「柜体/柜门 板材名 ¥单价/㎡」；复制报价单文本带单价。
  - store：`setBoardPrice(key, val)`（空/非法/等于默认 → 删覆盖）、`resetBoardPrice(key)`；`state.boardPrices` 随 `saveNow` / `applyProject` / `normalizeProject` / `snapshot` / `buildProjectJSON` 全链路持久化（旧工程缺省 `{}`，SCHEMA 仍 3）。
  - 「板材单价」用法写进 `HelpModal.vue`「报价与出图」章节（界面不新增说明文案）。
- 回归：`qa/unit-boardprice.mjs`（20：纯函数/计价/持久化）、`qa/regression41-m20b.mjs`（18：3D 点选共用门板 + 报价弹窗改价/换材/恢复默认/工程往返）。

### 4.13 品牌识别（M22 / v4.12）

- **产品名**：柜立方 CabiCube（技术标识保持 `guilifang` / `glf-*` 不变，见 §1 品牌名铁律）。
- **LOGO 落位**：① 加载页 `.glf-mark` 换 `<img>`（78×78 白底圆角卡片 + `glf-bounce` 上下跳动 2.2s）；标题三行「柜立方 / CabiCube / 定制柜效果设计 · 离线工作台」；② 顶栏 `.logo`：30×30 圆角 LOGO 图 + 两行字标（柜立方 / CabiCube），窄屏 ≤980px 只留 LOGO；③ favicon = LOGO data URI；④ 方案包页头 `.brandbar` 内嵌 LOGO + `h1`「柜立方 CabiCube · 定制柜设计方案包」；⑤ 导出图纸标题统一「柜立方 CabiCube · …」；⑥ 报价单文本 / 新手引导标题带 CabiCube。
- **实现**：`src/brand/logo.js`（`CABICUBE_LOGO_URI`），`index.html` 独立内联同一 data URI（flight 前可显示）。`designerPack` 与 `TopBar` 均从 `src/brand/logo.js` 导入，不产生额外资源请求，离线单文件自包含。
- 回归：`qa/regression42-brand.mjs`（12：标题/favicon/顶栏 LOGO/加载页跳动图标与三行品牌/方案包品牌与内嵌 LOGO/引导标题/零报错）。

### 4.14 设置与交互深化（M23 / v4.13）

- **设置抽屉（`SettingsDrawer.vue` + `core/prefs.js`）**：顶栏「使用说明」左侧齿轮按钮（`data-role="btn-settings"`），鼠标移入向下滑出抽屉（`.settings-drawer`，fixed 顶栏下方，hover 延迟 180ms 关闭；点击保持展开；点击外部 / Esc 关闭）。
  - 语言 `zh|en`：`core/i18n.js` 以 DOM 翻译层覆盖属性 `title/placeholder/aria-label` 与文本（`MutationObserver` 补翻动态节点，切回中文按 WeakMap 原文还原）；不再渲染中文原生元素但动态数据名走词表 / 正则；`HelpModal` 有独立 `SECTIONS_EN` 英文版；Element Plus 用 `el-config-provider` 切换 zh-cn / en 语言包。
  - 货币：`CURRENCIES` 12 种（CNY/USD/EUR/GBP/JPY/HKD/AUD/CAD/SGD/KRW/MYR/THB，参考汇率静态配置）。`fmtMoney(cny)` 统一格式化；报价弹窗 / 开料单 / 方案包 / 状态栏金额全部走它，报价板材单价输入按当前货币显示并回写 CNY；工程内部永远是 CNY。`toCny/convertMoney` 往返。
  - 长度单位：`LENGTH_UNITS`（mm/cm/m/in/ft）。`DimInput` 默认按当前单位显示 / 解析（算式也按当前单位解释），提交后仍写 mm；**角度输入（rotation / rotY）必须加 `unitless` 属性**，否则会被当成 cm 缩放；`fmtLength/fmtDims` 用于顶栏 / 状态栏 / 右栏读显；工程内部永远是 mm。
  - 持久化：`localStorage['cabicube.prefs.v1']`（不写工程文件、不进撤销栈）；`window.__prefs` / `window.__setPref` 供自动化。
  - 守门：`regression43-m23.mjs` G1（按钮在帮助左侧且 ≥28px；hover 展开；en/zh 切回；cm 输入 450 → 存 4500mm；USD 报价 / 改价 10 → 72.46 CNY；恢复存储）。
- **3D 拖动门窗洞口**：`Canvas3D` 对 `openingFrame / openingGlass / openingHit` 命中统一先选中 `{type:'opening',wallId,id}` 再进入 `objDrag.kind='opening'`；水平拖改 `x`，窗洞竖向拖改 `sill`（`orig.sill - dy`）。**门洞中心是空的，所以 `addOpeningTrim` 必须加一块 opacity=0 的 `openingHit` 拾取面（整洞大小、z=+0.02，不能复用 openingFrame 以免改 frame 计数）**；同时登记 `openingBounds` 供选中轮廓 / 快捷条锚点。
- **3D 拖动功能位**：`hit.kind==='fixture'` 选中后 `objDrag.kind='fixture'`；`x` 拖沿墙（背面 `side=-1` 轴反向：`dx * side`）；`install` 为 `wall/cabinet` 时可上下拖 `y`，`counter`（台面派生）与 `bay`（落地）只水平拖；拖动比例用 `dragScaleAt({x,y,w,h,d:500,wallId}, side>0?0.35:-(tw+0.35))`。
- **吸附对齐 `core/snapAlign.js`（纯函数）**：`snapAxis` 一维吸附（左/右/中心、阈值默认 18mm、未命中按 10mm 取整；`showSnap` 关闭时阈值 -1）；`snapOpeningX`（墙端/墙中线/同侧柜体边与中心/其他洞口边与中心）、`snapOpeningSill`（地面/柜体上下沿/其他洞口上下沿）、`snapFixtureX/Y`（再加其他功能位边与中心）。2D 平面拖动（`Canvas2D` openingMove / fixtureMove）与 3D 拖动共用同一函数。
- **光标锚定缩放**：3D `onWheel` 取光标射线与「过目标、垂直于视线」平面交点 P，`C'/T' = P + k(C/T − P)`（严格不动点）；2D 不再改 transform-origin（改 origin 会跳），改为 `CanvasPanel` 维护 `panX/panY` 补偿 `pan += pRel*(oldZ-newZ)`，`Canvas2D` transform = `translate(var(--zoom-pan-x/y)) scale(zoom)`。回归判据：缩放前后同一墙点 / 柜体中心屏幕漂移 ≤2px。
- **开门 100% 口径**：`DOOR_MAX = 1.75 × 0.85 ≈ 1.4875rad`（抽屉仍按 `travel × v` 全行程）；`r34` G2.4 断言同步到 1.42–1.56；`debug()` 增 `doorCur/frames/disposed/rafOn`。⚠️ 无头浏览器空闲时 rAF 可能暂停，开门动画回归用页内 rAF 帧推进等待，别用固定 `waitForTimeout` 判死。
- **报价 / 开料单按画布统计**：数据层 `store.bom = buildBOM(state.canvases[currentCanvas])` 本来就按整张画布（多墙全部计入）；本轮修掉的是**展示与入口仍按活动墙**：TopBar 报价前置检查改 `store.room.cabinets.length`（活动墙空也能报价）；TopBar / QuoteModal / BomModal / ExportModal BOM CSV 的标题与文件名改用 `room.name`（多墙下 `store.wall.name` 是活动墙名）；`QuoteModal.cabCount` 仍按全画布。回归 G6：两墙 2 柜 → 切活动墙不变；空墙可报价；切换画布变 1 柜，切回恢复 2。
- 回归：`qa/unit-prefs.mjs`（33：货币 / 长度单位 / 吸附纯函数）、`qa/regression43-m23.mjs`（24：设置抽屉 / 双语 / 货币 / 单位 / 3D 洞口与功能位拖动+吸附 / 3D+2D 缩放锚点 / 开门 85% / 画布统计 / 零报错）。

### 4.15 功能位系统 P1-A（M24 / v4.14）

- **自动模数**（`core/fixtures.js`）：`FIXTURE_MODULES`（300–1200 每 50 一档）+ `standardModule(mm)`；`hostCabinetFor(wall, fx, cabinets)` 取覆盖交集最大的宿主柜；`fitFixtureToHost(wall, fx, cabs)` 就地放大：
  - 柜宽 → 向上取标准档（≥ max(fx.w, niche.w)），右侧放不下时 `cb.x = min(cb.x, L − targetW)` 整柜左移；贴右边单元格 / 跨格门板拉长；**只放大不缩小**；
  - 嵌入类 `fx.h < niche.h` 先补到 `niche.h`，柜高不足再向上取 50 模数（贴地柜向上长 `y -= grow`，否则不动 y）；
  - 柜深 < `niche.d` → 升到 `ceil(niche.d/10)*10`；功能位居中 / `floor` 回落地面；**独立位无宿主柜只把功能位宽度对齐模数**。
  - `store.autoFitFixture(wallId, id)`：一次 commit，无改动时 `_undo.pop()` 不进撤销栈；UI：功能位属性「对齐模数（自动调整柜体）」`data-role="fx-autofit"`；体检弹窗 `fx-fit-width / fx-fit-height / fx-fit-depth` 条目带「自动调整」`data-role="check-autofix"`（`issue.fix = 'fixture'`，点击不关闭弹窗）。
- **体检 7 条新规则**（`checks.js`，`CHECK_RULE_NAMES` 共 13 条 `fx-*`）：
  - `fx-clearance` 冰箱散热：上方 `fx.y < 50` 或与灶/烤箱/蒸烤箱/消毒柜水平净距 < 100；
  - `fx-hood-height` 烟机底距台面（顶吸 650–750 / 侧吸 350–450，±10 容差，按 `counterRuns` 完成面算）；
  - `fx-sink-hob-gap` 水槽与灶中心距 < 600；
  - `fx-steam-above-oven` 蒸烤箱/烤箱正上方 450mm 内叠嵌电器；
  - `fx-washer-box` 洗衣机/烘干机位宽 < niche.w、宿主柜深不足、洗烘叠放净高 < 1700 / > 1900；
  - `fx-counter-margin` 开孔距台面四边 < 50（自动孔带 `fixtureId`，手工孔 `fixtureId:''` + `otherId:cutId`）；
  - `fx-counter-height` 台面完成面离地 < 780 或 > 920。
  - ⚠️ 台面两条规则只在 `counter.on && fxs.length` 时跑（满足「无功能位零 fx 提醒」的旧断言）；`fx-counter-*` 无 fixtureId 时 CheckModal goto 选中墙面。
- **自由开孔**：`normalizeCutouts` 支持 `shape:'rect'|'circle'`（圆孔 h=w=直径、r=半径）；`wall.cutouts` 可编辑：`store.updateCutout(wallId, id, patch)`；右栏台面区手工孔列表点击展开（`[data-cut-edit]`）：名称 / 形状 / 宽深（圆形为直径）/ 沿墙 X / 进深 Y / 圆角 R；3D 圆孔用 `Path.absarc` 塞 `Shape.holes`，2D 平面图圆孔 `<circle data-cut-shape="circle">`，开孔图圆孔 `<circle>` + `Ø` 标注。
- **3D 适配表现**：`Canvas3D.buildCabinet` 末尾按 `drops.extras` 生成 `kind:'fixtureExtra'` 网格（raycast 置空不参与拾取）：水槽柜底板防水金属片 / 烤箱背板 3 条散热槽 / 灶下通风孔格栅 / 邻柜 100×100 过管孔；`debug().fixtureExtras` 计数。
- 回归：`qa/unit-fixtures-p1.mjs`（原 35 条，M25 扩到 43）、`qa/regression44-m24.mjs`（18）；`qa/regression38-m19.mjs` G7.3 同步为 13 条 fx 规则。

### 4.16 功能位系统 P1-B（M25 / v4.15）

- **水电点位图例库**（`data/points.js` + `core/points.js`）：`wall.points = [{ id, type, x, h, side }]`（x 沿墙、h 离地高、side 安装面）；9 类 `POINT_TYPES`（socket10/socket16/cold/hot/drain/floorDrain/gas/flue/switch，带默认离地高与颜色/短字）；`normalizePoints / makePoint / clampPoint / pointElev`；`persist.normalizeWall` 白名单加 `points`（缺省 []，SCHEMA 3）。
  - store：`pointsOf / findPoint / curPoint / addPoint(type, opts) / updatePoint(wallId, id, patch, {noCommit}) / removePoint`；选区 `{type:'point', wallId, id}`。
  - 2D 平面图：`render2d.drawPlanFixtures` 末尾画点位圆标（`[data-point][data-point-wall]`，在墙内表面线），Canvas2D `onFloorplanDown` 新增 `pointMove` 拖动（`snapPointX`，吸附墙端 / 柜体边 / 功能位边 / 其他点位，未命中 10mm）；`selPoint` 高亮。
  - 右栏：墙面属性「水电点位」区（类型下拉 `data-role="point-type"` + 添加 `add-point` + 列表 `[data-point-row]`）；选中点位属性分支（类型 / 沿墙 X / 离地高 h / 安装面 / 删除）。
  - 导出：`exporters.buildUtilityPointsSVG(room)`（按墙×面立面展开：墙框 / 柜体虚线参考 / 台面线 / 点位圆标 + P1 编号 + 离地高 + 点位表）；方案包在平面图之后渲染（`r.pointsOn`，**放在「无柜体早退」之前**，空房间也能出图）；ExportModal 新增「水电点位图 PNG」（`utility` 项）。
- **台面参数 / 高低台**：`normalizeCounter` 增 `cornerR`（0–150，`COUNTER_DEFAULT.cornerR=0`）；右栏台面区加 前伸 / 后挡水 / 前挡水 / 台面圆角 R（`data-role="counter-overhang|back|front|corner"`）；3D `roundedFrontShape` 只圆前口两角（cornerR=0 时保留原 0.04 圆角）；`store.bumpCabinetTop(cbId, delta)` 贴地地柜柜顶抬高/降低（底边仍贴地、贴底单元格与跨格门板伸缩、`y -= delta`），右栏柜体属性「台面抬高」`data-role="counter-bump"`（+20 / +60 / −20，仅 `cbIsFloor && counterCfg.on`）；抬高的地柜台面由 `counterRuns` 自动分段成高低台。
- **场景扩展**：
  - `buildKitchenScene(W, H, opts)`：opts `{ dishwasher, steamOven, fridge }`（默认 `{true,false,true}` 保持 P0 行为不变）；`steamOven` 时在 tall 跨补中段「电器柜」（`y=topY+700, h=720, d=600, layout kitchen-fx`）并放蒸烤一体（居中有 1293 → 中心离地 ≈1167，在 800–1200）；`dishwasher/fridge=false` 只跳过对应功能位；
  - `buildDiningBarScene`：台面完成面 900（柜高 880、深 550、前伸 20、后挡水 20）+ 小水槽（w≤500，spec 覆盖 panel/body/cutout/niche）+ 吊柜（底距台面 600、高 700）；
  - `buildBathVanityScene`：台盆柜（高 800、深 550）+ 台面完成面 820 + `basin`（spec 覆盖 cutout 440×300 避免贴边）+ 镜柜（底离地 1150、高 700、深 350）；
  - `buildScenePlan(sceneId, W, H, opts)` 透传 opts，`store.applyScene(sceneId, opts)`；`SCENES` 由 6 → 8（r33 G6.2 同步）；右栏场景 Tab 顶部 3 个勾选（`[data-role="scene-opts"]` / `scene-opt-dishwasher|steam|fridge`）只作用于 kitchen-wall。
- 回归：`qa/regression45-m25.mjs`（23：点位 UI/2D 拖动/点位图/方案包/持久化、台面参数与高低台、场景 8 张 + 蒸烤电器柜 + 餐边水吧 + 浴室柜）；`qa/unit-fixtures-p1.mjs` D 组（8：normalizePoints / makePoint / clampPoint / pointElev / snapPointX）。

### 4.17 3D 选区与翻门修（M26 / v4.16）

- **格选中轮廓对齐柜身顶**：`registerCellBounds` 的世界 y 改用 `body.bottom + body.oh`（原误用 `body.top`）→ 带底部离地 / 顶部留空的柜体，选中开放格 / 面板时蓝框不再整体下移。选中轮廓的包围盒另存 `outlineSelBox`，`debugOutline().selBox` 暴露世界中心与尺寸供回归断言。
- **翻门开合动画**：`buildCabinet` 的 `flapUp / flapDown` 分支改为建 pivot（上翻合页在顶边、下翻在底边，pivot z = D），`flapPivots`（独立于 `doorPivots`，不污染 `doors` 计数）随 `doorOpen` 进度绕 X 轴转：下翻 `+a`、上翻 `−a`，幅值沿用 `DOOR_MAX = 1.4875`（85% 口径）。把手挂进同一 pivot 随门扇一起转。`debug()` 增 `flaps / flapX / flapParts`。
- **翻门把手横装**（`core/handles.js`）：`isFlap` 时 `vertical=false`（再高也不做竖条）；长度取 `snapLen(clamp(leafW×0.45, 128, 400))`；`y` 保持下翻 60 / 上翻 `h−60`；竖条高度夹取改按杆径 `spec.dia/2`（旧代码误用横杆 `len/2` 把翻门把手往中间推）。2D 与 3D 共用此函数，自动同步。
- **选中墙体轮廓 + 标记**：`wallBounds`（每面墙按 `wallJoinSolids` 实际四边形：含接头外延 / 斜接）→ `boundsOf('wall')`；`refreshOutline` / `updateAnchor` 不再跳过 `type:'wall'`，3D 选中墙出现蓝框 + 快捷条锚点与「墙面」标签（`.dot.wall` 补蓝点样式）。`debugOutline()` 增 `wallBounds / selBox`。
- 回归：`qa/regression46-m26.mjs`（22：轮廓对齐 / 翻门把手 6 项 / 翻门 3D 开合 5 项 / 单墙点选与轮廓锚点 / 多墙 L 型旋转轮廓 / 零报错）。

### 4.18 报价计价方式与导出弹窗（M27 / v4.17）

- **数据与纯函数**：`data/prices.js` 增 `PROJECTION_BOARD_COEF=3.6`、`PROJECTION_BODY_SHARE=0.7`、`PROJECTION_DOOR_SHARE=0.3`、`PRICING_MODES`、`normalizePricingMode`；`core/parts.js` 增 `projectionPricing({ area, boardBody, boardDoor, boardPrices })` → `{ area, unitRaw, unit, total, bodyUnit, doorUnit, bodyShare, doorShare, coef, factor }`（`unit = round((body×70%+door×30%)×3.6×2.2)`、`total = round(area×unit)`）；`summarizeParts` 返回 `projection` 子树（`buildBOM` 用 `cabinetFootprintArea(wall)` 并集口径传入 `projectionArea`）。**净面积 `cost` 与 `projection` 同时返回、由调用方按模式选用**。
- **状态与持久化**：`store.pricingMode`（`'net'` 默认 / `'projection'`）+ `setPricingMode`；随 `snapshot` / `buildProjectJSON` / `normalizeProject` / `applyProject` / 本地自动保存往返（旧工程缺省 net）。
- **报价弹窗**：顶部 `[data-role=pricing-mode]` 单选（`pricing-group` 下两个 `el-radio-button`）；投影模式 hero 总价改用 `summary.projection.total`，显示「投影面积 × 综合单价 = 预估报价」块 `[data-role=projection-quote]`，隐藏净面积的材料构成 / 分项明细；板材类型、板材单价、台面参考项两侧共用；复制文本首行带「计价方式：…」，投影模式给出公式与净面积明细作为参考。BOM/方案包顶部「预估报价 / 粗估价格」跟随 `store.pricingMode`（BOM 明细始终按板件净面积）。
- **导出弹窗（同轮）**：`width 860px`、`top=3vh`；10 个选项改「名称固定列 196px + 说明单行（nowrap/ellipsis）」+ checkbox 高度 20px、收紧行距 → 整窗高约 634px（1366×768 / 1500×940 均一屏完整、说明无折行/无截断）；desc 文案去掉硬换行。
- 回归：`qa/regression47-m27.mjs`（19：投影计价纯函数 5 / 报价弹窗 6 / 持久化 / BOM 与方案包各 1 / 导出弹窗一屏 3 / 零报错）。


---

## 5. 唯一交付物与构建守门

- 交付只有 **1 个文件**：`dist/柜立方-离线单文件版.html`（双击即用，文件名不变）。
- 构建脚本末尾有 **14 项自检**（单文件 + Loading + 惰性标签 + 61 件逐件对齐 + 体积守门 + Draco 内联 + KTX2 未进包 + 无外部引用 + 无第二个离线 HTML），不合格 exit 1。
- ⚠️ **`vite build` 会清空 `dist/`**；`clean-dist.mjs` 把旧产物移到**同盘** `qa/tmp/dist-trash`（跨盘 rename 会 ENOENT/EPERM）。
- 惰性资源注入必须 `lastIndexOf('</body>')` 定位文档末尾（业务 bundle 内也含 `</body>`，replace 第一个会插错位置）。

---

## 6. 回归 / QA 工作流

- **统一入口 `qa/_runner.mjs`**（替代本机不存在的 `playwright-cli`）：直接驱动 Playwright，兼容既有脚本形态（裸箭头 `async (page) => string[]`、`qa/unit-*.mjs` Node 单测），输出逐行 `PASS |/FAIL |` 与 `### TALLY PASS=n FAIL=m`。
- **必须用自带 Chromium（`--channel chromium`）**：系统 Edge 跑 `regression13` 有 3 条浏览器相关假失败，自带 Chromium 158 全绿。
- **187 口径 = 固定 9 套**：`regression4`(26) + `regression12`(42) + `regression13`(16) + `regression14`(18) + `regression15-p23`(11) + `regression16-rotation`(16) + `regression17-designpack`(21) + `regression18-r2optim`(28) + `regression19-quickfixes`(9) = **187**。
- **M1 起新增专项 `regression20-m1`（66 条）**：单墙身份/room 形状/创建点 wallId/多墙切换与撤销/尺寸镜像/迁移幂等/outline 往返/导出 schema。**它的 G1 身份断言是「多墙改造不破坏单墙」的守门人。**
- **门禁合计 933**（27 套）= 187 主口径 + 30（r10 图层）+ 66（r20 M1）+ 79（r21 M2）+ 80（r22 M2.1）+ 58（r23 M2.2/M2.3）+ 45（r24 M3）+ 31（r25 墙体几何）+ 26（r26 柜体旋转）+ 29（r27 双面墙 / 四分之一圆弧 / 2D 立面下线）+ 25（r28 画墙 / T 型接头 + 两点距离）+ **21（r29 端面贴侧面 / 角度吸附）** + 127 单测（`unit-dim`28 + `unit-geom`13 + `unit-handle`13 + `unit-outline`87）+ 36（`unit-frame3d`）+ **40（`unit-walljoint` 延展 + 拉直）** + 39（`unit-cabrot`）；离线 `verify-offline` 23 + `verify-offline-m3` 8 另算。**任何一项红都不合并。**
- **专项清单**：`regression25-m4`（31：端面延展 60 / 共线不延展 / 拖拽实时伸缩与尺寸 / 3D 墙长墙厚 / 竖向拖动方向 / 新墙同空间）、`regression28-m7`（25：L 角贴合 / 画墙开关 / 草稿预览 / 从墙上任意位置起笔 / 从外部接到墙中段 / 拖端点吸附到中线 / T 型标注两点距离 / 3D 无墙柱）、`regression29-m8`（21：L 角无缺口 / T 墙延展 / 3D 墙身同步 / 拖起点与终点拉直 / 共线校准 / 画墙草稿拉直）、`unit-walljoint`（40：接头判定 / 延展量 / T 型与偏心 T / 共线 / 容差 / 不同墙厚 / 三墙共点 / 短墙保护 / 吸附 / 脏数据 / `straightenOntoWall`）、`regression24-m3`（45：单墙 group 单位变换 / L 型 2 组 / U 型 3 组 / 相机按空间取景 / 跨墙拾取与拖动 / 点墙切墙 / 多墙异形挤出 / 墙体显隐 / undo 回单墙 / 零报错）、`unit-frame3d`（36：墙心/锚点/±角度/局部↔世界往返/包围盒/内侧法线/脏数据）、`regression20-m1`（66：单墙身份/迁移幂等/多墙/undo/创建点归属）、`regression21-m2`（79：几何库/平面轮廓/平面图渲染/拖端点/导航）、`regression22-ux`（80：画布删除/三级图层/删墙级联/MiniPlan/缩放与端点建墙/跨墙拖柜/顶封板三块）、`regression23-m22`（58：去顶视图/顶栏精简/平面图圆角/墙体拖拽吸附/闭合区域/柜体贴墙/3D 圆弧/Tab 切换/手柄缩放）、`unit-outline`（87：轮廓几何/平面轮廓/投影）。
- **legacy 脚本**（`regression.js`/`2`/`3`/`5~9`/`11`）：仍在跑 **v3.7 已下线的 2D 立面**，因此会红（click 超时 / 立面断言），**不在门禁内**，不要为它们改业务代码。
- **M23 门禁 = 52 套 / 1644 PASS**：34 非 legacy `regression*` + 18 `unit-*`（新增 `regression43-m23.mjs` 守设置抽屉/双语/货币/单位/3D 拖动与吸附/缩放锚点/开门口径/画布统计，`unit-prefs.mjs` 守偏好与吸附纯函数）。一键命令：
  `FILES=$(ls qa/regression*.js qa/regression*.mjs qa/unit-*.mjs | grep -vE "qa/regression(\.js|2\.js|3\.js|5\.js|6\.js|7\.js|8\.js|9\.js|11\.js)$" | sort -V) && node qa/_runner.mjs $FILES`（需 5183/5193 dev server；禁止用 `--all`，它会把 legacy 脚本也算进来）。
- **M27 门禁 = 57 套 / 1769 PASS**（M26 56 套 1750 → + `qa/regression47-m27.mjs`(19)）：守门投影计价纯函数 / 报价弹窗两种计价方式切换与联动 / 持久化往返 / BOM 与方案包跟随 / 导出弹窗 1366×768 与 1500×940 一屏完整且说明单行。一键命令：
- 每个回归脚本要**自己 `page.goto(...)`**（runner 每套用新 context，不共享页面状态）。
- 断言「真模型就绪」前先 `viewMode='3d'` 并等 3 秒（3D 按需挂载）。
- 离线包校验：`node qa/_runner.mjs qa/verify-offline.mjs`（打开 `dist/*.html` 的 file://，不需要 dev server）。

### 6.1 每轮编码后的交付验收（强制流程）

> 规则（用户 2026-11-11 明确）：**每轮编码完成必须产出离线单文件，并直接在浏览器中打开供人工验收。**

```powershell
node scripts/accept-offline.mjs     # 构建 → 离线冒烟(23 项) → 默认浏览器打开
```

- 一条命令覆盖三件事：重建 `dist/柜立方-离线单文件版.html`、跑 `qa/verify-offline.mjs`、用系统默认浏览器以 `file://` 打开。
- 脚本会打印**体积 + sha256 前 16 位 + 修改时间**，用于确认人眼看到的是本轮构建，而不是缓存/旧包。
- 构建前必须停 dev server（脚本探测 5173/5183/5184 并提示）；`--no-build` 只冒烟+打开，`--no-open` 只构建+冒烟。
- 冒烟有 FAIL 时脚本退出码非 0，但**仍会打开页面**便于排查；FAIL 必须当轮修掉，不留到下一轮。

### QA 坑（浓缩清单）

| 坑 | 规避 |
|---|---|
| `playwright-cli` 相关旧坑（`$(cat x.js)` 展开、`--filename`、跨命令会话回收） | 本机已无该命令，统一改用 `qa/_runner.mjs`，坑自然消失 |
| 内容含 `*/` 提前闭合注释 | 先 `node --check` 预检 |
| `page.route()` 用完不 unroute 污染后续脚本 | 用完 `page.unroute()` |
| 环境批量删除守门（>50 文件）拦 vite build | 已用 clean-dist.mjs 固化，别手动删 dist |
| `window.__design` 是 store 调试挂钩（App.vue 里 `window.__design = store`） | 回归脚本用它操作数据 |
| QuoteModal 等 import 漏引会 ReferenceError 但 dialog 不渲染 | 用 `page.on('console')` 捕获 |

---

## 7. 已知设计行为（不是 bug）

- 3D 拖拽 y 向视觉偏移含两部分：吸附落座（几十 mm）+ 挂载迁移的 Z 重算。
- 3D 拖拽比例必须在**物品实际深度**上量（`dragScaleAt(obj, worldZ)`），固定 d/2 会偏 30%+。
- 门板/抽面后的陈设，**2D 立面也绘制**（v2.1 起 `render2d.js decorVisibleIn2D()` 恒 true；旧文「按施工图惯例不画」已过时）。
- **异形柜 `outline` 是「平面 footprint」**（M2.1 起）：`x`=沿墙方向、`y`=深度（0=墙内表面），单位 mm；与 `cells` 矩形分格解耦。2D 立面**不按 outline 裁切**（立面永远看正面矩形），形状只在**平面图**表达：选中柜体后直接拖**前侧两角**手柄写 `cabinet.cornerR` 并派生 outline（贴墙侧不允许圆角）。3D 按轮廓 `ExtrudeGeometry` 挤出（前脸敞开的 U 形壳体 + 顶/底板），圆弧在 3D 可见。旧的「立面轮廓」语义已废止。
- **柜体允许越出墙面**（阳角转角柜）：persist 不再把 `cb.x` 夹回墙内（仅极端范围保护）；平面图取景会把越界部分包进来。
- **顶封板 = 前 + 左 + 右三面围合、内部中空**：2D 立面看到的是前板整条（标签仍 `顶封板 N`），3D 是三块竖板围合、开料单出三块（`topFill` + `topFillL/topFillR`，侧板深度=柜身深），靠墙一面不封。
- **2D 只剩平面图**（v3.7 用户确认下线立面视图）：顶部 Tab = **平面图 / 3D 效果**（`[data-role=tab-floorplan|tab-3d]`），`canvasMode` 默认 `'floorplan'`。`renderWallSVG` 仍保留给导出三视图/方案包；Canvas2D 的立面分支退化为**兼容层**（只有显式 `setCanvasMode('elevation')` 才渲染，老回归脚本用它）。交互：**双击墙体 = 切 3D**、**Esc = 清空选择**、MiniPlan 不再渲染。加墙方式：**操作条「✎ 画墙」**在平面图任意位置按下拖出一面新墙（起止点可落在任意墙的中线上，见 §4.9 ①b），或**单击墙端点**从该点 ±90° 续接新墙（按「内法线朝向已有柜子」择优）。
- **平面图手柄尺寸随缩放自适应**（M2.3）：`renderFloorplanSVG` 接收 `opts.handleR`，Canvas2D 按 `12/zoom` 传入并夹在 30–170mm，保证不同缩放下屏幕尺寸一致、不遮挡柜体（柜体角手柄 = 0.85×墙端点手柄）。
- **墙体拖拽与闭合区域**：平面图里可拖**墙体本体**平移（`moveWall`）或拖**端点**改长（`moveWallEndpoint`），端点会**吸附到其它墙的中线任意位置**（v3.8；端点优先，容差 180/220mm），两端都吸附时按两点重定角度/长度；`geometry.findClosedLoops` 检测首尾相接的墙环，平面图用浅色 `data-loop` 多边形填充（可拼出密闭房间）。
- **柜体贴墙**：平面图里柜体深度 0 = **墙内表面**（离墙中心线 `thickness/2`），拖柜改墙/改位置时贴墙边始终贴合；贴墙侧两角不允许圆角（`setCabinetCornerRadius('tl'|'tr')` 被拒绝）。
- **多墙 3D 的相机朝向是「朝房间内侧」**（M3）：方位角由 `inwardNormal` 自动取，所以进入 3D 时看到的是柜子正面而不是另一面墙的背面。用户右键拖拽可任意绕行；绕到墙背后会看到墙体背面（墙是实体盒，不做单面剔除）。
- **平面图拖拽期只冻结「视口尺寸」**（M3/M4）：`opts.vp` 只提供 `minX/minY/vbW/vbH`，墙段几何永远用实时数据 —— 拖动时墙会**实时伸缩**；同时画一条虚线尺寸线 + 长度气泡（`opts.dragWall`），该墙的原标签自动隐藏。
- **墙体接头「端面贴到宿主侧面」**（v3.9，推翻 v3.8 的「各缩回一半」与 v3.7 的墙柱）：`wall.length` 是**含相交位置**的输入长度（量到对方墙中心线），绘制时搭接方**向外延展**（2D 宿主墙厚/2、3D 宿主墙厚）→ 端面正好落在宿主**外表面**，角部实体闭合；**宿主墙不动、共线续接不延展**。口径见 §4.9 ①。
- **接墙自动拉直**（v3.9）：方向落在与宿主成 0/90/180° 的 ±12° 内就把角度吸附成整角，端点重算到宿主中线上（`straightenOntoWall`）；共线续接只校准角度。见 §4.9 ①a。
- **墙体端点可以接在任意一面墙的任意位置**（v3.8）：画墙工具（操作条「✎ 画墙」）可以从墙上任意位置起笔拉出新墙，也可以从空白画一面墙接到现有墙的中段；落点是 T 型接头时，平面图标出「到两边的距离」（d1 / d2），拖拽中实时更新、落墙后常驻。拖端点/整墙平移用的是同一套吸附。见 §4.9 ①b。
- **拖动宿主墙不会带着依附墙一起走**（v3.8 已知限制）：各墙独立，接头靠坐标重合判定；拖远了接头自然断开，把端点重新拖回去就恢复。
- **3D 墙体按真实尺寸**（M4）：墙盒长度 = `wall.length`、厚度 = `wall.thickness`（默认 120mm，不再是常量 150）。因为墙身整个在室内面之后，L 角两面墙在中心线处天然贴合，不需要 2D 那种裁剪。
- **新增墙体的朝向**（M4）：`addWallFromPoint` 在 4 个候选（±90° × 从端点出发/终止于端点）里按「内法线最朝向已有柜子重心」择优，保证新墙上的柜子与已有柜子在同一空间（旧实现从起点续接会把室内侧翻到房间外）。
- **旋转柜体在立面里仍是自己的正视图**（v3.6）：2D 立面按 `cells` 画柜体正面，不按平面朝向投影（转 90° 也照样编辑内部分格），左上角 `↻ 90°` 角标 + 平面图标签「↻90°」作为提示。要看真实朝向请用平面图或 3D。
- **旋转柜体的「深度」会变成沿墙宽度**（v3.6）：90°/270° 时 footprint = `d × w`（如 1800×600 的衣柜转 90° 后沿墙占 600、进深 1800），这是物理事实；夹取/取景都按旋转后的实际包围盒算。
- **顶部 Tab**（v3.7）：**平面图 / 3D 效果**（2D 立面已下线，见 §4.9 ④）。
- **圆弧柜的顶封板 / 踢脚板 / 底座跟轮廓走**（v3.6）：`useShell`（有圆角）时这三件不再是「方块 + 直板」，而是
  `planRingShape()` 生成的**环形截面挤出**（外轮廓 + 内缩一个板厚的孔）：
  顶封板 `inset=0`、踢脚板 `inset=max(2, plinthBack)`、底座 = 柜身壳体的板带按 `botGap` 再挤一次。
  矩形柜（无圆角）仍走原来的 box 路径，行为不变。
- **柜体/预留块可以挂在墙的任意一面**（v3.7）：`side=+1` 正面、`-1` 背面；平面图里拖到哪一侧就落哪一侧，属性面板也能改。详见 §4.9 ②。
- **圆角半径可以拉到短边长度**（v3.7）：1800×600 的柜子最大 R600 = 四分之一圆弧；同一条前脸边上两角之和 ≤ 柜宽，冲突时「后拖的角优先」。详见 §4.9 ③。
- **2D 立面上的「↻ N°」角标只对老模式生效**（v3.7）：立面已不在界面里，角标仅为导出/兼容层保留。

---

## 8. 当前进度与待办

### 已完成（v3.0 R1 + R1+ + **M1 数据地基** + **M2 平面图/异形轮廓** + **M3 多墙 3D**）

- **图纸交付闭环**：`buildDesignSheetSVG`（标注立面图）+ `designerPack.js`（设计师方案包，自包含可打印 HTML）。
- **三视图双版本**（含柜门/无柜门 + 每格净宽×高）、**投影面积修正**（并集）、**板材类型计价**。
- **61 件模型 100% 覆盖** + 陈设 Y 轴旋转（rotY）。
- **启动 Loading** + 惰性内联 + 离线单文件（唯一交付）。
- **M1 多墙数据地基**：`canvases[]` 语义升级为「空间 room」+ `walls[]/activeWallIdx`；柜/块带 `wallId`，柜体带 `outline/rotation`；`wall` getter 单墙返回本体（零破坏）、多墙返回 `wallId` 过滤视图；`commit/undo/redo` 改存 room 快照；`persist SCHEMA 3` 幂等迁移 + 导出侧 schema 单一真相源；`qa/regression20-m1.mjs`（66）。
- **M2 平面图 + 异形轮廓**（2026-11-11）：
  - 几何库 `geometry.js` 新增 7 个 outline 纯函数（展开点列 / SVG path / 命中 / 包围盒 / 面积 / 5mm 扫描线并集 / 缩放），圆角用二次贝塞尔近似（整柜面积误差 ≈0.18%，P0 报价口径够用）；
  - `cabinet.js` 新增轮廓生成器（矩形 / 圆角 / 转角 / 斜接）；`presets.js` 新增「圆弧转角柜」`corner-arc`；
  - `render2d.js` 新增 `renderFloorplanSVG` + `floorplanViewport/floorplanSegments`（**viewBox 单位=mm**，交互靠 `data-wall/data-wall-end/data-cab`）；`drawCabinet` 支持 outline（clipPath 裁切 + 轮廓描边）；`pickAt2D` 轮廓精确命中；
  - UI：TopBar「＋墙面 / 立面↔平面图」、LeftPanel 墙面列表、Canvas2D 按 `canvasMode` 双视图 + 平面图指针交互（点墙选中、双击进立面、拖端点改墙长、点柜体俯视选中，**冻结 CTM 防拖拽正反馈**）；
  - `addWall` 链式接续（上一墙末端 +90°，默认 3000mm）→ 一键搭 L/U 型；`moveWallEndpoint` 角度只在 0/45/90 吸附容差内改变，否则保持方向只改长度；
  - `qa/regression21-m2.mjs`（79）+ `qa/unit-outline.mjs`（86）。
- **M2.1 用户反馈 7 条**（2026-11-11，用户实测 M2 后提出）：
  - #1 画布可删除（`deleteCanvas`，最后 1 个禁用）；
  - #2 图层三级：画布 → 墙体 → 该墙下柜体/物体（`wallsWithObjects`，非活动墙对象置灰、点击先切墙）；
  - #3 墙体可删除且**级联**删除其下所有柜体/块（`deleteWall`，剩 1 面墙禁用；Delete 键亦可）；
  - #4 画布左上角**半透明迷你平面图**（`MiniPlan.vue`，点击切平面图、平面图模式隐藏、任何墙数都显示；M2.3 起顶部 Tab 也可直接进平面图）；
  - #5 平面图增强：缩放范围 **8%–400%**；**单击墙端点 = 从该端点 +90° 续接新墙**（位移 ≤4px 算单击、>4px 算拖拽改长）；选中墙 Delete 删除；**柜体可拖拽跨墙**且允许越出墙面；
  - #6 **异形柜改由顶视图编辑**（*M2.2 已撤销顶视图，改为平面图直接拖前侧两角*）：新增第三视图「顶视图」（墙带在上、柜体按深度向下），拖柜体四角 → `cornerR` 圆角 → `makePlanOutline` 派生平面 outline；**撤掉「圆弧转角柜」预置**（不再靠预置，任意柜都能异形）；柜体允许超出墙面（阳角柜）；
  - #7 **顶封板改三面围合中空**（3D U 形三块竖板、开料单三块、靠墙不封）。
  - 新增/更新测试：`regression22-ux`（M2.2 后 80）、`regression21-m2`（79）、`unit-outline`（86）；r4/r10/r18/r20 零改动仍全绿。
- **M2.2 用户第二轮反馈 5 条**（2026-11-11，用户实测 M2.1 后提出）：
  - #1 **删除顶视图**：圆角改为在平面图里直接拖柜体前侧两角；顶栏墙面操作区（＋墙面 / 立面 / 平面图 / 顶视）**整组移除**；导航改为 左上角迷你平面图（单墙也显示）→平面图，双击墙体 / Esc →立面。
  - #2 **墙体拖拽 + 端点吸附**：`moveWall`（整面墙平移）/ `moveWallEndpoint`（改长）都会吸附到其它墙端点（220mm），两端吸附时按两点重定角度/长度；新增 `findClosedLoops` 闭合环检测，平面图填充 `data-loop` 浅色区域表示空间已闭合。
  - #3 **删除平面图比例尺与操作提示文字**。
  - #4 **柜体始终贴合墙体**：平面图柜体深度 0 = 墙内表面（离中心线 `thickness/2`）；贴墙侧 `tl/tr` 圆角被强制为 0；跨墙拖动时贴墙边保持贴合。
  - #5 **3D 显示圆弧结构**：Canvas3D 按平面轮廓 `ExtrudeGeometry` 挤出（外轮廓 + 内缩 t 的 U 形三面壳体 + 顶/底板），门板/层板按轮廓可用宽度收窄；无圆角柜完全走原 box 路径。
  - 新增 `regression23-m22`（56）；r21→79、r22→80（口径更新），r4/r10/r18/r20 零改动。门禁 **638**。
- **M3 多墙 3D**（2026-11-13，本轮接手）：
  - 新增 `src/core/frame3d.js`（墙段中心 / 空间锚点 / 墙变换 / 局部↔世界 / 空间包围盒 / 内侧法线），单墙走 identity 快路径 → 单墙 3D 与 M2 像素级不变；
  - `Canvas3D.vue` 改为**逐墙 group** 构建（墙 / 预留块 / 柜体 / 陈设各归其墙），相机按空间包围盒 + 内侧法线取景，墙数变化时自动重新取景；
  - 跨墙能力修正：`cabinetById/blockById` 查整个 room、拖动/陈设夹取走 `_wallViewOf(wallId)`、点墙切活动墙、包围盒与快捷条锚点按墙变换算；
  - 异形柜挤出在多墙下继续生效（`ExtrudeGeometry` 壳体 + 顶底板，`debug().extrudeMeshes/roundShells` 可验）；
  - 平面图拖拽冻结 viewBox（M2 遗留优化）；
  - 新增 `qa/regression24-m3.mjs`（45）+ `qa/unit-frame3d.mjs`（36）+ `qa/verify-offline-m3.mjs`（8）；离线包 6,943,620 B / 自检 14 项 ✓。
- **M4 墙体几何 5 条修正**（2026-11-13，用户实测反馈）：
  - **墙体首尾贴合**：新增 `geometry.wallJointTrims`（非共线相接各缩回对方墙厚/2，共线不裁），平面图按裁剪段绘制并取消转角补圆；`wall.length` 仍为真实长度；
  - **拖拽实时伸缩 + 尺寸**：`renderFloorplanSVG` 只冻结视口尺寸（M3 曾把 segs 一起冻住导致拖动中画面不动），新增虚线尺寸线 + 长度气泡（`opts.dragWall`）；
  - **3D 竖向拖动方向**：`dragScaleAt` 的符号判据从 NDC y 改回屏幕口径（`<= 0`），两轴都跟手；
  - **3D 墙按真实尺寸**：墙盒长度 = `wall.length`、厚度 = `wall.thickness`（120），不再两端各外扩 150mm、不再固定 150 厚；
  - **新墙朝向**：`addWallFromPoint` 4 候选按「内法线朝向已有柜子重心」择优，新墙柜子与已有柜子同处一个空间；
  - 新增 `qa/regression25-m4.mjs`（30）+ `qa/unit-walljoint.mjs`（13）；离线包 6,946,728 B / 自检 14 项 ✓。
- **M5 三条实测**（2026-11-13，用户反馈）：
  - **柜体旋转**：新增 `cabinet.cabinetPlanFrame`（绕轮廓中心旋转 + 贴墙归位，`cb.x` 恒为沿墙左边缘）；
    3D 每个柜体套 `cabinetHolder`（`rotation.y = −rad`，内部几何零改动）；`boundsOf / registerDecorBounds /
    registerCellBounds / decorWorldPos / screenOfDecor` 全部接 frame；属性面板「朝向」+ 快捷条 ↶↷ + `rotateCabinet`；
    平面图标签与立面左上角都显示 `↻ N°`；
  - **顶部 Tab 顺序**：平面图排到最左（`平面图 / 2D 立面 / 3D 效果`）；
  - **圆弧柜封顶 + 踢脚**：新增 `planRingShape()` 环形截面挤出，`useShell` 时顶封板（inset 0）、踢脚板
    （inset = max(2, plinthBack)）、底座（柜身板带按 botGap 再挤一次）全部跟着圆弧走；矩形柜仍走原 box 路径；
  - 新增 `qa/regression26-m5.mjs`（26）+ `qa/unit-cabrot.mjs`（39）；门禁 **829 / 0**。
- **M6 三条实测 + 2D 立面下线**（2026-11-16，用户反馈）：
  - **一面墙两个面**：`cabinet.side / block.side`；2D `planLocalToWorld(..., side)` + 沿墙镜像，
    3D `holder.rotation.y = π − rotation` + 深度 −z，统一走 `cabPlanToWall()`；属性面板「所在面」+ 平面图拖到哪面落哪面；持久化补 `side`；
  - **圆角上限 = 短边**：`setCabinetCornerRadius / makePlanOutline / persist.normalizeCornerR` 同口径改到 `min(w,d)`，
    冲突时后拖的角优先（`br` 拉满后 `bl` 仍能拖）；
  - **2D 立面下线**：Tab 只剩「平面图 / 3D 效果」，默认 `floorplan`；`renderWallSVG` 保留给导出，
    立面分支成为兼容层；Esc = 清空选择、双击墙 = 切 3D、MiniPlan 不再渲染；
  - **顺手修真 bug**：`queueRebuild()` 只挂 rAF，切回 3D 后 rAF 不回调会让 3D 停更且重建标志卡死 → 加 `setTimeout(80ms)` 兜底；
  - 新增 `qa/regression27-m6.mjs`（29）；重写 `unit-walljoint`；门禁 **866 / 0**。
  - ⚠️ 本轮的「墙体接头补墙柱」在 **M7 被用户推翻并删除**，见下一条。
- **M7 墙长改回边缘贴合 + 画墙工具**（2026-11-16，用户反馈）：
  - **删除墙柱**：`geometry.wallJoints / wallJointEnds`、2D `[data-joint-caps]`、3D `kind:'wallJoint'` 全部下线；
    用户确认「墙长含相交位置」→ 恢复「显示时按宿主墙厚/2 缩回、两面墙边缘相互贴合」；
  - **接头判定泛化**：新增 `geometry.wallAttachments`（端点落在任意墙中线上，容差 3mm，含 `along/d1/d2/mid`），
    `wallJointTrims` / `wallTJoints` 从它派生 —— 于是 **T 型接头**（端点落在墙中段）天然支持，宿主墙不裁；
  - **画墙工具**：`store.wallDraw / planDraft / addWallDrawn` + `Canvas2D` 草稿交互 + 操作条「✎ 画墙」；
    `geometry.snapToWallNetwork` 统一「吸附到墙中线任意位置」（拖端点、整墙平移也用它）；
  - **T 型两点距离**：`render2d.tMarkSvg` 画接头刻度 + 两根尺寸线 + d1/d2，同一面墙多个接头自动错行、墙名外推；
  - **坑**：角度取 2 位小数（整数度在 3m 墙上偏 5mm，端点落不到中线）；吸附到墙时直接写吸附点坐标，不用长度反算；
  - 新增 `qa/regression28-m7.mjs`（25）；`unit-walljoint` 重写为接头口径（31）；门禁 **903 / 0**，离线包 6,962,303 B。
- **M8 接头端面贴侧面 + 接墙角度吸附**（2026-11-16 晚，用户第二次实测）：
  - **推翻 M7 的「各缩回一半」**：用户给的正例是「一堵墙的侧边一面贴合在另一堵墙上」（实心 L 角），
    而缩回方案在角部留 t×t 缺口，看起来像「换一条边相交」。改成**搭接方向外延展**：
    `geometry.wallJointTrims`（缩回）删除 → 新增 **`wallJointExtends`（正值 = 向外延展）**，
    2D 延展「宿主墙厚/2」（墙带对称）、3D 延展「宿主墙厚」（墙身偏中心线一侧，要走整厚才到外表面）；
    宿主墙不动、共线续接不延展、各端夹取到半墙长；
  - **2D**：`floorplanSegments` 画 `sx = x − dx·es`、`vlen = len + es + ee`（`ts/te` 恒 0 只喂旧调用方）；
    角部矩形采样断言（r29 G1.4）守住「无缺口」；
  - **3D**：`Canvas3D` 建墙 `wallLen = ww + extS + extE`、`wallCx = (extE − extS)/2`，`EdgesGeometry` 同步；
    ⚠️ 3D 比 2D 多 60mm 是口径差异（单侧墙身 vs 对称带），别拿两个数字互相比；
  - **接墙拉直**：新增 `geometry.straightenOntoWall(walls, hostId, anchor, dir, tol=12)` ——
    方向落在与宿主成 0/90/180° 的 ±12° 内就吸附成整角，端点重算成「从固定端沿该角度射向宿主中线的交点」
    （角度正、接头又不断）；共线续接（平行无交点）只校准角度；`moveWallEndpoint` 两个分支 + `Canvas2D.buildDraft` 都调它；
  - 新增 `qa/regression29-m8.mjs`（21）；`unit-walljoint` 重写并补拉直用例（40）；门禁 **933 / 0**，离线包 6,963,834 B。

### 待实施（M4 + 后续批）

1. **M4 交付闭环**：三视图/方案包升级为「平面图 + 各墙面展开立面 + 3D」，转角柜标圆弧半径 `R`；投影面积改「全部柜体 outline 投影并集」（`outlineUnionArea` 已就绪）；多墙投影面积统一到平面坐标取并集（D5，转角柜跨墙只算一次）。
   - ⚠️ 投影面积与开料单要按 **`cabinetPlanFrame` 旋转后的 footprint** 算（旋转柜的沿墙/进深已互换），别再用 `cb.w × cb.d` 反推位置。
   - 旋转柜在「各墙面展开立面」里画哪一面，需要产品定义（当前 2D 立面一律画柜体自身正视图）。
   - 「各墙面展开立面」还要处理 **side=−1 的柜子**：它挂在墙背面，展开图要单独出一张（或用虚线标注「背面」）。
   - 3D 目前**不支持拖动分格线**（2D 立面下线后，分格微调只能走属性面板的位置输入）；需要的话在 `pick()` 里补 `kind:'divider'` + 沿法线拖动。
2. 后续批：R2 场景预设/柜内布局生成、R3 门板样式库/视角预设、R4 方案体检。

> 交接资料：`docs/迭代准备-多墙体P0开工.md`（2026-11-11 接手报告 + M1/M2/M3 完成记录）。M2 按 D2/D4/D6 推荐值落地；**M3 已让 3D 完整支持 L/U 型多墙**，异形柜按平面轮廓挤出。转角处相邻柜体仍会互相侵入（尚未做干涉裁剪/吸附对齐），属 M4 一起解决的范围。

---

## 9. AI 快速迭代启动模板

> 接手者把下面这段 + 具体任务描述一起发给 AI，即可快速进入工作状态。

```text
你是「柜立方」项目的迭代工程师。项目是纯前端离线单文件的定制柜设计工具
（Vue3 + Vite + Pinia + Element Plus + Three.js），唯一交付物是
dist/柜立方-离线单文件版.html（双击即用，文件名不可变）。

【必读文件，按顺序】
1. src/store/design.js（数据中枢：state/getters/actions）
2. src/core/parts.js（开料/报价/投影面积）
3. src/core/render2d.js（2D 渲染与拾取：立面 + 平面图（含闭合区域）+ 迷你平面图）
4. src/core/planGeom.js（**平面几何唯一实现**：墙段定位 → 世界坐标、柜体 footprint、转角吸附、干涉检测）
5. src/core/geometry.js（矩形几何 + outline 轮廓）
6. src/components/Canvas2D.vue（2D 画布：canvasMode = elevation | floorplan）+ MiniPlan.vue（左上角迷你平面图）+ CanvasPanel 顶部 Tab（平面图 / 3D 效果）
7. src/components/Canvas3D.vue（3D 场景，v-if 按需挂载）
8. src/core/persist.js（持久化，SCHEMA=3）

【核心约定】
- 三套坐标系勿混：store 墙/柜体（mm，Y 向下）、柜身（mm，Y 向下）、3D 世界（SCALE=0.01，Y 向上）
- 数据模型是「空间 room（canvases[i]）→ 墙段 walls[]」；`wall` getter 单墙返回 room 本体、多墙返回 wallId 过滤视图；写操作一律走 room/actions
- **平面换算只有一个入口**：`core/planGeom.js`（2D 渲染 / 投影面积 / 方案包平面图三处同源，别再各写一份）
- **墙带两套口径（M11/M12，必须分清）**：2D 墙带以中心线**对称**（`wallJointExtends` → 延展 t/2）；
  3D 墙身**单侧**压在中线一侧（z ∈ [-t, 0]），端头几何由 `wallJoinSolids` 给出**平面四边形** ——
  斜墙沿宿主外表面**斜接**（方头端面在斜角下必然一边漏缝一边凸出），垂直相交才退化成整厚方头。
  2D 判定 3mm / 3D 判定 t/2+3mm，且**只外延不回切**（回切会把墙削短 = 看着错开）。
  **任何算墙长或接头闭合的代码，先想清楚走哪套**
- **面积三口径**（M9 起，别混）：
  ① 投影面积 = 每面墙各自「柜体投影矩形并集」后**相加**（`parts.cabinetFootprintArea(room)`）；
     跨墙不能合并 X 区间；旋转柜的沿墙跨度取 `cabinetPlanFrame(cb).extent.u1`（90° 时 = 进深）
  ② 占地 = 平面 footprint 并集（`parts.roomPlanFootprintArea(room)`，走 `outlineUnionArea`）
  ③ 板件净面积 = 展开用料，与①②无关
- 异形柜 outline 是**平面 footprint**（x 沿墙、y 深度），不是立面轮廓；2D 立面不按 outline 裁切
- 顶封板=前/左/右三面围合中空（开料单 topFill + topFillL/topFillR）
- 板材按类型计价（prices.BOARD_TYPES），面板贴皮不计价差
- 3D 模型懒加载，验证用 window.__decorModelState()（别数网格）
- 交付物：方案包 = 平面布置图 + **每面墙按正/背面拆分的展开立面**（side=±1 分开出图）+ 3D + 参数表（含旋转 ↻ / 圆弧 R）
- 平面拖动默认吸附墙端/同面邻柜边缘（容差 60mm，`opts.noSnap` 关掉）；转角两柜互相侵占用 `roomInterferences` **报告**，不自动改数据
- **M13 一键布局 / 场景 / 镜像**：`core/layouts.js` 是唯一实现 —— 布局模板按**柜身净尺寸**（`bodyOf` 的 ow×oh）
  生成单元格，铺满且每格 ≥ `MIN_CELL`（放不下返回 null，不改数据）；宽柜（≥1500）衣柜走三列 wide；
  场景按**活动墙**宽高整墙排布并 `findFreePosFor` 查空位（占着就拒绝）；镜像自反（x 翻转 + 单开门铰链互换 +
  跨格门板 / 竖拉条 / br↔bl 圆角 / 轮廓 / 陈设），每次都是一次 `commit()` = 一步撤销
- **M14 把手对齐（数据口径，不是渲染补丁）**：同顶边门板必须等高同朝向；同排相邻单开门只允许
  「整排同向 / 两两成对（左开+右开）/ 前后带单扇」——`unit-handle-align.mjs` 锁 R1/R2/R3（对称柜体镜像）；
  6 个预置柜全部左右对称。改预置/布局/场景的 cells 后必跑该单测
- **M14 3D 抽屉抽出**：`Canvas3D` 的 `drawerSlides`（抽面 + 抽屉盒 4 件 + 把手同挂一个 group），
  `applyDoorAngle(v)` 同时写 `group.position.z = v * travel`（travel = 盒深 72%）；`__three.drawerInfo()`
  给 `{z, travel, parts}`、`debug().drawers / drawerZ`；**抽面/盒子都带 `kind:'cell'`**，拾取不变
- **M15 门板造型（doorStyle）**：`data/doorStyles.js` 6 种（平板 flat / 回字框 frame / 玻璃框 glass /
  长虹 flute / 百叶 louver / 格栅 grille），存在 `cell.doorStyle` / `panel.doorStyle`（缺省 flat，只影响外观、
  不进 BOM）。2D 走 `render2d.drawDoorStyle2d`（每扇门单独一套叠层），3D 走 `Canvas3D.addDoorStyle3d`
  （挂在门扇 pivot 里一起开合；`__three.doorStyleInfo()` 返回各造型件数）
- **M15 一键换装**：`store.applyMakeover(styleId)` 改整个空间的饰面 / 造型 / 把手（`STYLES` 8 套：奶油/极简/
  原木/轻奢/新中式/法式/日式/通透玻璃）；门板 / 抽屉面一律改成方案饰面（含原玻璃门），开放格特殊内饰面保留；
  一次 commit = 一步撤销；**`_snap()` 撤销快照 = { styleIdx, room }**（换装同时改了两者，必须一起回退）
- **M15 3D 视角预设**：`VIEW_PRESETS`（正面/左前/右前/俯视）只改 theta/phi、保持当前距离；
  `__three.setViewPreset(id)` / `viewInfo()`；手动拖动旋转会清空高亮
- **M16 方案体检**：`core/checks.js` `checkRoom(room)` → `{issues, summary}`，store getter `checkReport`；
  规则见文件头注释（门扇宽>600、门高>2000、抽屉面<120 或 >400、柜深<350 或 >650、柜高>2440、
  层板跨度>900 无竖板、格口<150、挂衣净高按 `specs.labels['cell:i']` 含「挂衣/长衣/短衣」识别、
  越墙、同墙同面立面重叠）。**只提示不改数据**，TopBar「体检」角标 = total，点条目选中对应对象
- **M16 新手引导**：`GuideModal` 三步上手 + 「先套用示例衣柜墙」（`applyScene('wardrobe-wall')`）；
  仅「本地无工程且非 fresh 模式」时自动弹；`?fresh=<任意非0值>` 都算 fresh 模式（persist.isFreshMode）
- **M16 平板触控**：`global.css` 末尾 `pointer: coarse` 规则（顶部按钮 / Tab / 布局按钮 ≥ 34px）+ `touch-action: manipulation`
- 3D 改分格走「抓手」：`Canvas3D` 的 divRoot 层（不进 group，不触发整场重建），
  位置用 `cabPlanToWall + toWorld` 换算（旋转柜/墙背面通用），拖动量用「屏幕位移投影到轴向」算；
  **松手才写数据**（一次 commit），拖动中只移动抓手 + 半透明预览板
- **M19 功能位系统 P0（v4.9，2026-12-29，详见 §4.10）**：14 件功能件目录 + 挂墙功能位 + 台面实时派生 +
  自动/手挖开孔 + 非破坏性 `fixtureDrops` + 3D 带孔台面与简模 + 6 条 `fx-*` 体检 +
  `kitchen-wall` 升级 / `balcony-laundry` 新场景 + 点位表 / 开孔图 / 报价参考项 + 导出两项 + 持久化。
  新增 `qa/unit-fixtures.mjs`(80)、`qa/unit-checks-fx.mjs`(33)、`qa/regression38-m19.mjs`(32)；
  `unit-layouts`(35) / `unit-handle-align`(12) / `regression33-m13`(41) 同步到 M19 场景口径。
  ⚠️ 门禁抓到并修掉两个真 bug：`applyScene` 未 `preferBottom` 导致功能位场景地柜悬空；
  `render2d.js` 漏导入 `fixtureDrops` 导致 2D 立面整块不渲染（Vue computed 抛错后保留旧值，表现为「画布为空」）。
- **界面收口（2026-12-30，见 §1 界面文案铁律）**：右栏 `.hint` / `.dc-tip` / 说明性 badge 与卡片副标题全删，
  信息同步进 `HelpModal.vue`（新增「功能位与台面」章节 + 墙面尺寸 / 柜体旋转 / 陈设深度 / 预置模块条目）；
  底部标签栏改一行 `nowrap + overflow-x:auto`，鼠标拖拽（window 级监听，**不要 setPointerCapture**，
  否则 Chrome 把 click 派给容器、标签点不动）与滚轮横向映射；`.part.bottom` 34% / min-height 196px，
  功能件分类一行、卡片区独立滚动，默认可见 4 张卡。新增 `qa/regression39-ui.mjs`(19)。
- **三处界面修复（M20，2026-12-30，见 §4.11）**：① 分层设置快捷按钮单行不换行（`nowrap + flex:0 0 auto`）；
  ② 开放格宽高可手改（`store.resizeCell`：贴外轮廓联动柜体 w/h，内部格只挪分隔线；门板格仍只读；
  越界被拒后输入框回显真实值）；③ 3D 拖层板中途 `previewDividerPos` 实时更新右栏「位置」，松手才落库。
  新增 `qa/regression40-m20.mjs`(21)。
- **共用门板可选 + 板材单价自定义（M21，2026-12-30，见 §4.12）**：3D 命中 `kind:'panel'` 补选区分支（之前落在柜体拖动、
  永远选不中）；`boardPrices` 工程级覆盖表打通报价 / BOM / 方案包 / 复制文本 / 导出导入 / 本地保存，
  报价弹窗每行加「单价 + 恢复默认」。新增 `qa/unit-boardprice.mjs`(20) + `qa/regression41-m20b.mjs`(18)。
- **品牌识别（M22，2026-12-30，见 §4.13）**：正式名「柜立方 CabiCube」；用户设计的立方 LOGO 落位到顶栏
  （30px 图 + 两行中英文）、加载页跳动图标（78px + `glf-bounce`）、favicon、方案包页头与导出图纸标题；
  新增 `src/brand/logo.js`（data URI）与 `qa/regression42-brand.mjs`(12)。
- **设置与交互深化（M23，2026-12-30，见 §4.14）**：顶栏使用说明左侧新增设置抽屉（语言 中文/English、
  计价货币 12 种、长度单位 mm/cm/m/in/ft，localStorage 偏好；货币/单位只影响显示与输入，工程仍存 CNY/mm）；
  3D 直接拖门/窗洞与功能位（含不可见洞口拾取面、`core/snapAlign.js` 吸附墙端/柜体/其他洞口与功能位）；
  3D + 2D 滚轮缩放改为严格光标锚定；开门 100% = 原最大角 85%（抽屉仍全行程）；报价 / 开料单标题、入口、
  导出文件名统一按整张画布而非活动墙。新增 `qa/unit-prefs.mjs`(33) + `qa/regression43-m23.mjs`(24)，
  `r34` 开门角度断言与 `r40` 右栏位置选择器同步新口径。
- **功能位系统 P1-A（M24，2026-12-30，见 §4.15）**：自动模数（`fitFixtureToHost` + `autoFitFixture` + 右栏「对齐模数」/ 体检「自动调整」）；体检 7 条新规则（散热 / 烟机高度 / 水槽灶距 / 蒸烤箱上方 / 洗衣机净空 / 开孔边距 / 台面高度）；圆孔手挖孔与右栏编辑；3D 防水盘 / 散热槽 / 通风孔 / 过管孔表现。新增 `qa/unit-fixtures-p1.mjs`（35→43）、`qa/regression44-m24.mjs`(18)，门禁 **1697 PASS / 54 套**。
- **功能位系统 P1-B（M25，2026-12-30，见 §4.16）**：水电点位图例库（`wall.points[]` 9 类，右栏增删改 + 2D 沿墙拖动吸附 + 点位图 SVG + 方案包 / 导出 PNG）；台面参数（前伸 / 后挡水 / 前挡水 / 圆角 R）与高低台快捷（`bumpCabinetTop` + 右栏 `counter-bump`）；场景扩展（kitchen-wall 可选件 洗碗机 / 蒸烤箱 / 冰箱、`dining-bar` 餐边水吧、`bath-vanity` 浴室柜，SCENES 6→8）。新增 `qa/regression45-m25.mjs`(23)，门禁 **1728 PASS / 55 套**，离线包 **7,285,538 B**（sha256 `8328f232…`）。
- **3D 选区与翻门修（M26，2026-12-30，见 §4.17）**：开放格 / 面板选中轮廓对齐柜身顶；上翻门 / 下翻门 3D 绕水平合页轴开合（独立 `flapPivots`）；长柜翻门条形把手改为横装贴开启边；选中墙体显示 3D 蓝框 + 快捷条锚点 / 墙面色标。新增 `qa/regression46-m26.mjs`(22)，门禁 **1750 PASS / 56 套**，离线包 **7,286,725 B**（sha256 `650791e7…`）。
- **报价计价方式与导出弹窗（M27，2026-12-30，见 §4.18）**：报价弹窗新增「计价方式」切换（按板件净面积 / 按投影面积，投影综合单价 = 板价加权 × 3.6 × 2.2，随板材类型 / 自定义单价 / 货币联动；BOM 顶部与方案包汇总跟随）；导出弹窗加宽到 860px、说明改单行，1366×768 一屏完整显示。新增 `qa/regression47-m27.mjs`(19)，门禁 **1769 PASS / 57 套**，离线包 **7,295,994 B**（sha256 `c24bbf1a…`）。

【改代码后的验证（必做）】
1. 语法：node --check 改动的 .js/.mjs
2. 回归：先 node node_modules/vite/bin/vite.js --port 5183 --host 127.0.0.1 起服务，再
   node qa/_runner.mjs qa/regression4.js … qa/regression30-m9.mjs qa/unit-*.mjs --channel chromium --base 'http://127.0.0.1:5183/?fresh=1'
   （1253 PASS = 1169（v4.5 基线）+ 20 r35 M15 + 17 r36 M16 + 16 unit-doorstyle + 31 unit-checks；
      r21~r36 默认端口 5193，用 5183 起服务时加 QA_BASE=http://127.0.0.1:5183；本机没有 playwright-cli）
3. 离线包：停 dev server 后跑 node scripts/build-offline.mjs（自动绕过 esbuild 权限 + 四步链，自检 15 项全绿才算过）
4. 统计断言直接用 runner 输出里的 ### TALLY / ### TOTAL，别手动 grep

【红线】
- 不改离线包文件名、不破坏单文件自包含、KTX2 不进离线包、不手动删 dist
- 改需求时同步更新对应回归脚本的断言口径

现在开始任务：[在此填入具体任务]
```

---

## 附：项目文档索引

| 文档 | 用途 |
|---|---|
| `定制柜效果设计-开发计划.md` | 历史迭代记录（五点一 ~ 五点二十四） |
| `定制柜多墙体与异形柜体-架构演进方案.md` | 多墙体/异形柜架构决策 + 业界调研 |
| `定制柜多墙体与异形柜体-编码实施计划.md` | 上述功能的函数级编码计划（12 任务/4 里程碑） |
| 本手册 | 接手入口 + AI 启动模板 |
| `docs/迭代准备-多墙体P0开工.md` | **2026-11-11 接手报告**：环境命令 / 基线水位 / M1 改动地图（file:line）/ 7 条待拍板决策 / 风险登记 |
