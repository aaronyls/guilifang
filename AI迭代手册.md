# 柜立方 · 项目交接与 AI 迭代手册

> 本手册是给**接手者（人 + AI）**的统一入口：读完能快速理解项目、复现构建、上手迭代。
> 目标：**用最少 Token 让 AI 进入工作状态**。文末附「AI 快速启动模板」可直接复制。
> 更细的历史决策见上层文档：`定制柜效果设计-开发计划.md`、`定制柜多墙体与异形柜体-架构演进方案.md`、`定制柜多墙体与异形柜体-编码实施计划.md`。

---

## 0. 30 秒速览

| 项 | 值 |
|---|---|
| 产品 | 柜立方 · 定制柜效果设计工具（纯前端、离线单文件、file:// 双击即用） |
| 一句话定位 | 快速搭出柜子基础框架 → 看效果调到满意 → **导出带标注尺寸的设计图交设计师**（工程图与精确报价由设计师做） |
| 技术栈 | Vue 3 + Vite + Pinia + Element Plus + Three.js（无后端、无构建时外部请求） |
| 唯一交付物 | `dist/柜立方-离线单文件版.html`（≈6.6MB，文件名不可变） |
| 当前版本 | v3.0（R1 图纸交付闭环 + R1+ 四点优化已完成，**多墙体/异形柜尚未实施**） |
| 验证水位 | 在线回归 187 PASS / 0 FAIL + 离线 23 PASS / 0 FAIL |

---

## 1. 产品边界（决定「该做什么 / 不做什么」的准绳）

- **核心价值**：搭建效率（场景预设/布局生成）+ 图纸交付（带标注立面图 → 交设计师）。
- **报价只做粗估**，不是核心价值，不再深化。
- **明确砍掉/延后**：排料优化、铰链建模、五金/滑轨选型、开料单精细化、工厂级施工图册。**不做 CAD 级精度、不做任意多边形柜编辑器。**

---

## 2. 运行与构建

```bash
# 开发（端口固定 5183，回归脚本依赖它）
npx vite --port 5183 --host 127.0.0.1

# 构建离线单文件（⚠️ 先停 dev server，它会锁 dist 目录）
GOMEMLIMIT=1024MiB npm run build:offline
# 或在任意目录用：
GOMEMLIMIT=1024MiB npm --prefix <guilifang绝对路径> run build:offline

# 回归（open 与 run-code 必须写在同一条命令，跨命令浏览器会话会回收）
playwright-cli open --persistent "about:blank" && \
  playwright-cli run-code --filename qa/regressionX.mjs
```

**构建链**：`vendor-glb.mjs`（打包模型）→ `clean-dist.mjs`（移旧产物到 `qa/tmp/dist-trash`，勿删）→ `vite build` → `build-standalone.mjs`（惰性内联 + 15 项自检）。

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
qa/                     ★ 回归脚本 regression4~19 + verify-offline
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
- 构建脚本末尾有 **15 项自检**（单文件 + Loading + 惰性标签 + 61 件逐件对齐 + 体积守门 + Draco 内联 + KTX2 未进包 + 无外部引用 + 无第二个离线 HTML），不合格 exit 1。
- ⚠️ **`vite build` 会清空 `dist/`**；`clean-dist.mjs` 把旧产物移到**同盘** `qa/tmp/dist-trash`（跨盘 rename 会 ENOENT/EPERM）。
- 惰性资源注入必须 `lastIndexOf('</body>')` 定位文档末尾（业务 bundle 内也含 `</body>`，replace 第一个会插错位置）。

---

## 6. 回归 / QA 工作流

- 回归脚本：`qa/regression4.js`、`12~14.js`、`15~19.mjs`（19 个专项）+ `qa/verify-offline.mjs`（离线冒烟）。
- 断言输出单行 JSON 数组，统计用 `grep -o 'PASS |' | wc -l`，**别用 `grep -c`**。
- 每个回归脚本要**自己 `page.goto(...)`**（串跑时页面停在上一脚本的 URL）。
- 断言「真模型就绪」前先 `viewMode='3d'` 并等 3 秒（3D 按需挂载）。
- 校验离线包：`playwright-cli open --persistent "about:blank" && playwright-cli run-code --filename qa/verify-offline.mjs`。

### QA 坑（浓缩清单）

| 坑 | 规避 |
|---|---|
| `run-code $(cat x.js)` 里反引号被 bash 展开、函数结尾 `;` 报错 | 用 `--filename qa/x.mjs`；函数结尾**不能带 `;`** |
| 内容含 `*/` 提前闭合注释 | 先 `node --check` 预检 |
| `page.route()` 用完不 unroute 污染后续脚本 | 用完 `page.unroute()` |
| 环境批量删除守门（>50 文件）拦 vite build | 已用 clean-dist.mjs 固化，别手动删 dist |
| `window.__design` 是 store 调试挂钩（App.vue 里 `window.__design = store`） | 回归脚本用它操作数据 |
| QuoteModal 等 import 漏引会 ReferenceError 但 dialog 不渲染 | 用 `page.on('console')` 捕获 |

---

## 7. 已知设计行为（不是 bug）

- 3D 拖拽 y 向视觉偏移含两部分：吸附落座（几十 mm）+ 挂载迁移的 Z 重算。
- 3D 拖拽比例必须在**物品实际深度**上量（`dragScaleAt(obj, worldZ)`），固定 d/2 会偏 30%+。
- 门板/抽面后的陈设，2D 立面按施工图惯例不画（切 3D 才见）。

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
3. 兼容策略：`wall` getter 单墙 room 直接返回原对象（零破坏），多墙 room 返回合成视图；写操作已收敛在 store 内部（约 15 处）。
4. 3D 用「墙段变换矩阵」（绕 Y 旋转 -angle + 平移），单墙退化为单位变换。
5. 迁移：persist SCHEMA 2→3，旧 canvas 补 `walls` + `wallId`。
6. P0 拆 13 个任务 / 4 里程碑，**M1（数据地基）硬门槛 = 单墙 187 项回归全绿**。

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
2. 回归：先 npx vite --port 5183 --host 127.0.0.1 起服务，再
   playwright-cli open --persistent "about:blank" && playwright-cli run-code --filename qa/regressionX.mjs
   （open 和 run-code 必须同一条命令）
3. 离线包：停 dev server 后 GOMEMLIMIT=1024MiB npm run build:offline（自检全绿才算过）
4. 统计断言用 grep -o 'PASS |' | wc -l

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
| `定制柜多墙体与异形柜体-编码实施计划.md` | 上述功能的函数级编码计划（13 任务/4 里程碑） |
| 本手册 | 接手入口 + AI 启动模板 |
| `.workbuddy/memory/MEMORY.md` | 长期项目约定（架构/坐标系/坑） |
| `.workbuddy/memory/YYYY-MM-DD.md` | 每日工作日志（append-only） |
