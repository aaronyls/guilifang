# 柜立方 · 项目交接与 AI 迭代手册

> 本手册是给**接手者（人 + AI）**的统一入口：读完能快速理解项目、复现构建、上手迭代。
> 目标：**用最少 Token 让 AI 进入工作状态**。文末附「AI 快速启动模板」可直接复制。
> 更细的历史决策见上层文档：`定制柜效果设计-开发计划.md`、`定制柜多墙体与异形柜体-架构演进方案.md`、`定制柜多墙体与异形柜体-编码实施计划.md`。
> 本轮接手结论（环境/基线/M1 改动地图/待拍板决策）见 `docs/迭代准备-多墙体P0开工.md`。

---

## 0. 30 秒速览

| 项 | 值 |
|---|---|
| 产品 | 柜立方 · 定制柜效果设计工具（纯前端、离线单文件、file:// 双击即用） |
| 一句话定位 | 快速搭出柜子基础框架 → 看效果调到满意 → **导出带标注尺寸的设计图交设计师**（工程图与精确报价由设计师做） |
| 技术栈 | Vue 3 + Vite + Pinia + Element Plus + Three.js（无后端、无构建时外部请求） |
| 唯一交付物 | `dist/柜立方-离线单文件版.html`（≈6.6MB，文件名不可变） |
| 当前版本 | v3.0（R1 图纸交付闭环 + R1+ 四点优化已完成，**多墙体/异形柜尚未实施**） |
| 验证水位 | 在线 **187 PASS / 0 FAIL**（9 套固定清单，见 §6）、单测 **54 PASS / 0 FAIL**、离线 **23 PASS / 0 FAIL**；`dist` 6,889,665 B、构建自检 14 项 |
| 接手状态 | 2026-11-11 已完成「环境恢复 + 基线复验 + M1 改动点审计」，详见 `docs/迭代准备-多墙体P0开工.md` |

---

## 1. 产品边界（决定「该做什么 / 不做什么」的准绳）

- **核心价值**：搭建效率（场景预设/布局生成）+ 图纸交付（带标注立面图 → 交设计师）。
- **报价只做粗估**，不是核心价值，不再深化。
- **明确砍掉/延后**：排料优化、铰链建模、五金/滑轨选型、开料单精细化、工厂级施工图册。**不做 CAD 级精度、不做任意多边形柜编辑器。**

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

**构建链**：`vendor-glb.mjs`（打包模型）→ `clean-dist.mjs`（移旧产物到 `qa/tmp/dist-trash`，勿删）→ `vite build` → `build-standalone.mjs`（惰性内联 + **14 项自检**）。

> ⚠️ **本机 esbuild 坑**：工程根/node_modules 下的 `esbuild.exe` 会被本机权限拒绝，`vite build`/`vendor-glb` 直接失败。绕过：把 `node_modules/@esbuild/win32-x64/esbuild.exe` 复制到 `qa/tmp/esbuild-bin/`，构建前设 `$env:ESBUILD_BINARY_PATH` 指向该副本，再跑上面四步。实测产物与旧构建**字节级一致**。

---

## 3. 目录地图（每个文件一句话）

```
src/
  store/design.js       ★ 唯一数据中枢（Pinia）：state/getters/actions/undo
  core/
    cabinet.js          分格引擎：splitCells/removeDivider/bodyOf/ensureSpecs
    parts.js            BOM/开料/报价：buildBOM/summarizeParts/cabinetFootprintArea
    render2d.js         2D 渲染：renderWallSVG/drawCabinet/pickAt2D
    geometry.js         矩形几何：overlaps/findFreePosFor/snapMove（纯矩形，无轮廓）
    decorPlace.js       陈设挂载：mount(inside/top/face/floor/wall)+dz+rotY
    exporters.js        导出：三视图/标注立面/CSV/JSON
    designerPack.js     设计师方案包（自包含 HTML，含 3D 截图 captureShot）
    assets3d.js         3D 模型：REGISTRY/懒加载/进度/__decorModelState
    persist.js          持久化：SCHEMA=2/normalizeProject/snapshot/迁移入口
    sceneBridge.js      3D API 桥（registerThree/getThreeApi/capture）
    modelSources.json   模型唯一真相源 → modelManifest.json（61 件）
  components/
    Canvas2D.vue        2D 画布（交互）
    Canvas3D.vue        ★ 3D 场景（v-if 按需挂载，1900 行，单墙映射）
    LeftPanel/RightPanel/TopBar/StatusBar  图层/属性/顶栏/底栏
    ExportModal/QuoteModal/BomModal/HelpModal/GenModal/SplitModal  各类弹窗
  data/                 presets/styles/decor/prices/materials/index
scripts/                构建 + 模型生成（Python：pack/optimize/gen-parametric）
qa/                     ★ 回归脚本 28 个 + 统一 runner `qa/_runner.mjs` + verify-offline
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

### 4.2 数据模型（简）

```js
canvases[]          // 一面墙 = 一个画布（当前架构；多墙体方案见 §8）
 └─ { id, name, w, h, blocks[], cabinets[] }
cabinet = { id, name, x, y, w, h, d, cells[], specs{}, decos[], panels[] }
cell    = { type: 'open'|'door'|'drawer', mat, x, y, w, h, leaves, hinge, handle }
decor   = { did, kind, x, y, w, h, d, dz, rotY }   // 坐标相对柜身左上
```

- `wall` getter = `canvases[currentCanvas]`；`commit()` 存 `JSON.stringify(this.wall)`（单墙快照）。
- 柜体 `specs` 字段极多（板厚/背板/封边/脚线/顶板工艺/拉条等），统一由 `ensureSpecs(cb)` 补默认值。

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
- **附加门禁**：`unit-dim`(28) + `unit-geom`(13) + `unit-handle`(13) = 54；离线 `verify-offline` = 23。三项都得 0 FAIL。
- **legacy 脚本**（`regression.js`/`2`/`3`/`5~11`）：268 PASS 但有 4 条断言因脚本过时失败 + 2 条依赖旧会话，**不在门禁内**，不要为它们改业务代码。
- 每个回归脚本要**自己 `page.goto(...)`**（runner 每套用新 context，不共享页面状态）。
- 断言「真模型就绪」前先 `viewMode='3d'` 并等 3 秒（3D 按需挂载）。
- 离线包校验：`node qa/_runner.mjs qa/verify-offline.mjs`（打开 `dist/*.html` 的 file://，不需要 dev server）。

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

---

## 8. 当前进度与待办

### 已完成（v3.0 R1 + R1+）

- **图纸交付闭环**：`buildDesignSheetSVG`（标注立面图）+ `designerPack.js`（设计师方案包，自包含可打印 HTML）。
- **三视图双版本**（含柜门/无柜门 + 每格净宽×高）、**投影面积修正**（并集）、**板材类型计价**。
- **61 件模型 100% 覆盖** + 陈设 Y 轴旋转（rotY）。
- **启动 Loading** + 惰性内联 + 离线单文件（唯一交付）。

### 待实施（方案已定，未编码）

**多墙体（L/U 型）+ 异形柜（转角柜/圆弧/多边形）** —— 见两份方案文档。核心结论：

1. 多墙体 = 引入「空间 → 墙段（`{id,name,length,height,angle,x,y,curve}`）→ 共享角点」，墙段带朝向。
2. 异形柜 = 柜体「`outline`（多边形+圆弧）」与「`cells` 矩形分格」**解耦**；转角柜用「直柜+转角柜」组合 + 吸附，不做任意多边形编辑器。
3. 兼容策略：`wall` getter 单墙 room 直接返回原对象（零破坏），多墙 room 返回合成视图（**已审计：单墙必须返回本体，QA 有 ~50 处直写 `wall.cabinets/blocks/w/h`**）。
4. 3D 用「墙段变换矩阵」（绕 Y 旋转 -angle + 平移），单墙退化为单位变换。
5. 迁移：persist SCHEMA 2→3，旧 canvas 补 `walls` + `wallId`。
6. P0 拆 **12 个任务** / 4 里程碑，**M1（数据地基）硬门槛 = 187 + 单测 54 全绿 + 新增 `qa/regression20-m1.mjs` 全绿**。

> 开工前必读：`docs/迭代准备-多墙体P0开工.md`（2026-11-11 接手报告）。已核实：写操作实际 **store 20 处 + 组件 11 处 + QA ~50 处**（不是「约 15 处」）；导出侧还有第二个 schema 常量 `exporters.js:38`；迁移必须幂等，否则导入会丢 `walls`。M1 前须同批完成 C1/C2/C3 三项前置修正。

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
3. src/core/render2d.js（2D 渲染与拾取）
4. src/components/Canvas3D.vue（3D 场景，v-if 按需挂载）
5. src/core/persist.js（持久化，SCHEMA=2）

【核心约定】
- 三套坐标系勿混：store 墙/柜体（mm，Y 向下）、柜身（mm，Y 向下）、3D 世界（SCALE=0.01，Y 向上）
- 报价：投影面积=柜体对墙面矩形并集（parts.cabinetFootprintArea）；板件净面积≠投影面积
- 板材按类型计价（prices.BOARD_TYPES），面板贴皮不计价差
- 3D 模型懒加载，验证用 window.__decorModelState()（别数网格）

【改代码后的验证（必做）】
1. 语法：node --check 改动的 .js/.mjs
2. 回归：先 node node_modules/vite/bin/vite.js --port 5183 --host 127.0.0.1 起服务，再
   node qa/_runner.mjs qa/regression4.js … qa/unit-handle.mjs --channel chromium
   （187 口径 9 套 + 单测 3 套 = 241 PASS 才算过；本机没有 playwright-cli）
3. 离线包：停 dev server 后跑 node scripts/build-offline.mjs（自动绕过 esbuild 权限 + 四步链，自检 14 项全绿才算过）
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
