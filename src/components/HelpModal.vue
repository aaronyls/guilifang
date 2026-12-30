<script setup>
import { computed } from 'vue';
import { useDesignStore } from '../store/design.js';
import { prefs } from '../core/prefs.js';

const store = useDesignStore();
const isEn = computed(() => prefs.lang === 'en');
const sections = computed(() => (isEn.value ? SECTIONS_EN : SECTIONS));
const visible = computed({
  get: () => !!store.helpVisible,
  set: (v) => { store.helpVisible = !!v; },
});
/* 从说明跳到新手引导：先关说明再开引导，避免两层弹窗叠在一起 */
function openGuide() {
  store.helpVisible = false;
  store.guideVisible = true;
}

/* 说明文字原本散在属性面板、生成弹窗、画布下方，读一次就再也用不上，
 * 却天天占着屏幕。统一收到这里，面板只留字段本身。 */
const SECTIONS = [
  {
    id: 'canvas',
    name: '画布与视图',
    items: [
      ['摆放', '柜体按 mm 1:1 摆在墙面上。拖柜体移动，拖四条边改尺寸，拖层板/中竖板改分格。'],
      ['留空', '顶部留空 = 顶封板，底部离地 = 踢脚线。顶封板是前 + 左 + 右三面竖板围合、内部中空（靠墙一面不封），用来吸收天花误差。它们不是把柜子缩小，柜体安装轮廓仍占满这块区域，方便对齐天花与地面。'],
      ['吸附', '顶栏「吸附」打开后，移动柜体会自动贴齐墙边与其他柜体的边；陈设拖到层板/侧板 18mm 内也会自动贴齐。'],
      ['3D', '3D 里左键拖物体移动（横拖只走横向、竖拖只走竖向）、空白处拖拽旋转、滚轮严格以光标所在位置为中心缩放；「开门」滑杆 0–100%（100% = 原最大开启角的 85%，再大相邻门扇会互相穿模），抽屉在 100% 时仍全行程抽出；「墙体」可一键隐藏墙面看内部。'],
      ['一键布局', '选中柜体后，右侧「基础」里有「柜内布局」模板（衣柜 / 挂衣 / 层板 / 书柜 / 鞋柜 / 抽屉 / 地柜…）：按当前柜身尺寸一键重排分格，宽柜自动分三列；套用后可继续用横/纵分层或 3D 抓手微调，一步可撤销。右下角「场景」Tab 提供整墙方案（整面衣柜墙 / 橱柜 / 电视柜 / 书柜墙 / 玄关柜），按当前活动墙宽高一次排满。'],
      ['镜像柜体', '选中柜体后点「⇋ 镜像」（快捷条或右侧「朝向」区）：左右翻转分格、门开向、抽屉、平面圆角、拉条、轮廓与柜内陈设；镜像两次回到原样。'],
      ['换装', '顶部「换装」可对整个空间一键换装：8 套风格（奶油 / 极简 / 原木 / 轻奢 / 新中式 / 法式 / 日式 / 通透玻璃）一次改完门板与柜身饰面、门板造型和把手型式；也可以只改「门板造型」。玻璃门、格栅门、镜面等特殊饰面门板保留原材质，不会被刷成木色；一次换装 = 一步撤销。'],
      ['门板造型', '选中门板 / 合并门板后，右侧「门板造型」可选 平板 / 回字框 / 玻璃框 / 长虹 / 百叶 / 格栅 六种造型（2D 与 3D 按扇绘制，双开门每扇各自一套框）。造型只改外观，不影响开料单与报价。'],
      ['视角预设', '3D 右下角（重置视角上方）有 正面 / 左前 / 右前 / 俯视 四个视角预设，只改观察角度、保留当前缩放距离；手动拖动旋转后高亮会取消。'],
      ['3D 调分格', '选中柜体后，柜子前方会出现蓝色抓手：横条上下拖 = 挪层板（横向分隔线），竖条左右拖 = 挪中竖板。拖动时只移动预览、松手才写数据（一次拖动算一步撤销）；拖动中右侧面板会同步显示该分格线的位置，可直接改数字微调。'],
      ['陈设朝向', '选中陈设后，在右侧「朝向」输入角度或用 0°/90°/180°/270° 快捷按钮绕 Y 轴旋转；3D 里按住 Alt 左右拖动可直接转，快捷条上的 ↶ / ↷ 每次转 90°。朝向会随方案一起保存。'],
      ['墙面尺寸', '选中墙面后在右侧「墙面尺寸」改墙宽 / 墙高（宽 500–20000、高 1000–5000 mm，按 100 步进）；上限是为了防止手滑多打一个 0 把画布撑得缩放成一根线。'],
      ['墙厚', '选中墙面（平面图点墙或左栏图层树「墙面」）→ 右侧「墙面尺寸」可改墙厚 60–400 mm（默认 120）。平面图墙带宽度、3D 墙身厚度、柜体贴墙位置与门窗洞口深度同步更新。'],
      ['门窗洞口', '选中墙面后在右侧「门窗洞口」点「＋门洞 / ＋窗洞」添加（门洞落地 2100 高；窗洞默认 1200×1500、窗台 900）。平面图与 3D 都可直接点选拖动：2D 沿墙拖，3D 横向沿墙拖、窗洞竖向拖还能改窗台高；拖动时自动吸附墙端、墙中线、柜体边与中线、其他洞口的边与中线，未命中自动按 10mm 取整。右侧可改类型 / 洞宽 / 洞高 / 距墙起点 / 窗台高 / 门扇开向。洞口贯穿墙厚：3D 自动挖洞并带门窗套（窗带玻璃与中梃），墙长或墙高改小时洞口自动夹回墙面；平面图与立面图导出都会画出洞口。'],
      ['柜体旋转', '在右侧「朝向」里改旋转角度或用 0°/90°/180°/270° 按钮：绕柜体自身中心转，转完始终贴墙、不会钻进墙里；2D 平面图会显示 ↻角度，3D 里柜体连同柜内陈设一起转。「所在面」可切正面 / 背面，在平面图里把柜子拖到墙的另一侧也会自动换面。'],
      ['陈设深度', '选中陈设后「离墙距离」可沿深度轴前后移动（贴墙值到可推远上限之间）；3D 里按住 Shift 拖动同样可调。'],
      ['预置模块', '右下角场景 / 功能件 / 柜体 / 各陈设分类共用一条标签栏，标签栏只有一行：可用鼠标按住左右拖动平移，或用滚轮 / 触控板横向滚动。分类里的卡片拖进柜子即可，触屏点一下会放进当前选中的柜体。'],
      ['设置', '顶栏「使用说明」左侧齿轮按钮：鼠标移入向下展开设置抽屉（点击也可固定 / 收起）。① 语言：简体中文 / English，整站界面与导出文字即时切换；② 计价货币：CNY / USD / EUR / GBP / JPY / HKD / AUD / CAD / SGD / KRW / MYR / THB，报价、开料单、方案包与板材单价输入按参考汇率换算，工程内部仍以人民币存储；③ 长度单位：mm / cm / m / in / ft，所有尺寸输入框（支持算式）与主要尺寸读显按当前单位显示与输入，工程内部仍以毫米存储。三项偏好存浏览器本地，不写入工程文件、不进撤销栈。'],
      ['撤销', 'Ctrl+Z / Ctrl+Shift+Z；Ctrl+D 就地复制，Ctrl+C / V 复制粘贴，Ctrl+A 全选，Delete 删除。'],
    ],
  },
  {
    id: 'layer',
    name: '图层',
    items: [
      ['更名', '双击图层名称就地改名，点任意位置失焦即保存（Enter 保存 / Esc 放弃）。板件、层板、单元格这类派生图层也可以起名，如「挂衣区」「鞋格」。'],
      ['删除', '每个图层行右侧的 ✕ 直接删除；板件（侧板/顶板/底板/背板）是派生的，「删除」等于拆掉这块板。开放格不可删，可先改成门板/抽屉。'],
      ['显隐', '眼睛图标控制显示 / 隐藏，隐藏后 2D 与 3D 都不画，但数据仍在（不影响报价与开料单）。'],
    ],
  },
  {
    id: 'cabinet',
    name: '柜体属性',
    items: [
      ['基础', '宽 / 高 / 深 / 板厚；柜体规格里选背板与层板前缩；材质一次改全柜所有面板。'],
      ['板厚', '板厚是全柜统一值：侧板、顶底板、层板、门板都用它。改门板厚度只需要改这一处。'],
      ['顶板工艺', '侧盖顶：两侧板通到顶，顶板夹在中间（长 = 柜宽 − 2 板厚）；顶盖侧：顶板通长压住两侧板（侧板高减 1 板厚）。'],
      ['面板显隐', '选中面板后，属性面板里的「显示面板」开关可单独隐藏它；合并门板同理。'],
      ['背板', '外盖贴背：背板盖在柜身背面，柜身板深 = 柜深 − 背板厚；四边进槽：柜身板通深，背板退 8mm 嵌槽、四周各入槽 6mm（开料尺寸含入槽量）。'],
      ['开料单', '成品尺寸 − 封边厚度 = 净锯尺寸；活动层板打 32mm 排钻、配层板销，固定层板用三合一/木销固定、不打排钻。'],
    ],
  },
  {
    id: 'seal',
    name: '收口与脚线',
    items: [
      ['顶封', '顶封板高 50–100mm 吸收天花误差；选「顶封板」= 前 + 左 + 右三面围合、内部中空（靠墙一面不封），选「暗影线」= 只在前脸留一条内缩暗缝。'],
      ['脚线', '踢脚线高 = 离地空间；脚线板高 ≤ 踢脚线高。脚线板高填 0 = 不装踢脚板但柜子照样落地（底部侧板与背板照出，踢脚位置留空）；脚线后退 50–80mm 避开地脚线与风口。'],
      ['封边', '封边厚度参与开料扣减；不封边的板件（如背板）在开料单里单独标注。'],
      ['侧收口', '左右收口按实测裁切，可填 0–60mm；「顶到天花 / 落到地面」会一次改掉对应留空。'],
    ],
  },
  {
    id: 'door',
    name: '门板与把手',
    items: [
      ['双开', '双开门为对开：合页在两侧，把手在中间缝处，不需要再选左右开。'],
      ['单开', '左开 = 合页在左、把手在右；右开 = 合页在右、把手在左，2D 与 3D 同步。'],
      ['把手尺寸', '条形把手杆径 12mm、离面 34mm，长度按门板比例取 128–1200mm 标准档；圆点把手直径 30mm。把手端点始终留 26mm 余量，不会伸出板边。'],
      ['跨格门板', '选中一个开放格 → 面板属性「合并门板」，可把上下或左右相邻的开放格合成一块门板（两格必须贴边且宽/高一致）。合并后按一块板出料，可在 3D / 图层面板 / 属性里点选，也能拆回去。'],
    ],
  },
  {
    id: 'decor',
    name: '柜内陈设',
    items: [
      ['放入', '从右下角「预置模块」拖进柜子；触屏点一下卡片会放进当前柜体（平板没有 HTML5 拖拽）。'],
      ['位置', '可放在柜内，也可放在柜顶。属性质里「放到柜顶 / 放进柜内」一键换位，拖拽时自动吸附到最近层板面。'],
      ['遮挡', '门板/抽面是实体面，2D 立面按施工图惯例不画门后的陈设，切 3D 才能看到。'],
      ['计价', '陈设只用于效果呈现，不进开料单、不计价。'],
    ],
  },
  {
    id: 'fixture',
    name: '功能位与台面',
    items: [
      ['放入功能件', '右下角切到「功能件」标签，先选分类（厨房 / 阳台洗衣 / 卫浴 / 其他）再点一件，即放到当前活动墙或选中的柜体上。功能位挂在墙段上，可跨柜、可选正面或背面；平面图与 3D 都能点选拖动，拖动自动吸附墙端、柜体边 / 中线、其他洞口与功能位的边 / 中线（未命中按 10mm 取整）。3D 里墙面类（烟机）与嵌入式电器还能上下拖动，台面器具与落地电器保持基准高度、只沿墙水平拖。'],
      ['自动适配', '放入功能件时自动按目录规格生成台面开孔、扣掉冲突的门板 / 抽面 / 层板 / 竖板，并补同饰面装饰门与水电点位；删掉功能位即恢复原来的门板 / 层板，柜体数据不被破坏。'],
      ['台面', '选中墙面 → 右侧「台面」区可开关台面、选材质与板厚，并可调前伸、后挡水高、前挡水高与台面前角圆角 R。台面按贴地地柜的顶高实时派生：同面同侧、顶高一致且间隙很小的地柜并成一段，顶高不同自动分段（高低台）。台面不是可拖对象，改地柜即可改台面；选中贴地地柜时可用「台面抬高」±20 / +60 快捷做高低台。'],
      ['自留孔', '墙面「台面」区的「＋ 自留孔」用于客户自购盆 / 灶；点开可编辑形状（圆角矩形 / 圆形）、宽 / 深（圆形为直径）、沿墙 X、进深 Y、圆角 R 与名称，也可删除。手挖孔与器具自动派生的开孔一起进台面开孔图、3D 带孔台面与平面图，并计入报价里的开孔加工参考项。'],
      ['水电点位', '墙面属性「水电点位」区可从图例库添加实际点位：10A / 16A 插座、冷 / 热水口、排水口、地漏、燃气阀、烟道口、开关；选中点位可改类型、沿墙 X、离地高与安装面，平面图里可沿墙拖动并吸附墙端 / 柜体边 / 功能位边 / 其他点位（未命中按 10mm 取整）。功能位属性里按目录列出的默认点位是「推荐值」，这里放的是「实际落位」。'],
      ['点位表与开孔图', '「导出方案包」里含功能位与水电点位表、台面开孔图与水电点位图；导出弹窗另可单独导出「台面开孔图 PNG」「水电点位图 PNG」与「功能位与水电点位表 CSV」。开孔图按台面分段俯视绘制，标尺寸、距段左端距离、左右余量与圆角 R（圆孔标 Ø 直径）；水电点位图按墙面立面展开，标点位编号与离地高并附点位表。'],
      ['报价参考项', '台面、挡水与开孔加工费在「粗估报价」里单列为参考项，也同步进方案包；不计入板材 ×2.2 的主报价，复制报价单时单列。'],
      ['自动模数', '净宽 / 净高 / 净深不足时，功能位属性里的「对齐模数」或体检条目上的「自动调整」会把宿主柜宽 / 高 / 深放大到上级标准模数（柜宽 300–1200 每 50 一档，如 600 / 800 / 900；柜高按 50、柜深按 10 取整），右侧放不下时整柜左移，贴右边的单元格与跨格门板跟着拉长，贴地柜向上长；只放大不缩小。'],
      ['体检', '「体检」会检查功能位净宽 / 净高 / 净深、烟机与灶是否同轴、洗碗机距水槽是否过远、灶下方是否装了蒸烤箱等电器；P1 起还检查冰箱上方与热源散热净距、烟机底距台面高度、水槽与灶中心距、蒸烤箱上方 450mm 内是否叠嵌电器、洗衣机位净宽 / 净深与洗烘叠放净高、台面开孔距边 <50mm、台面完成面离地是否在 780–920mm。只提醒不改方案，点提醒可定位到功能位；净宽 / 高 / 深警告带「自动调整」按钮。'],
      ['场景可选件', '底部「场景」Tab：整面橱柜可勾选洗碗机 / 蒸烤箱 / 冰箱（蒸烤箱会补一段电器高柜承载）；另有「餐边水吧」（小水槽 + 台面 + 吊柜）与「浴室柜」（台盆柜 + 台面 + 台盆 + 镜柜）两个场景。'],
      ['尺寸口径', '功能件目录尺寸为国内主流参考值，最终以具体型号安装说明书及现场复尺为准；台面离地高、开孔余量与净空都按实际型号复核。'],
    ],
  },
  {
    id: 'quote',
    name: '报价与出图',
    items: [
      ['体检', '顶部「体检」检查方案里的不合理尺寸与摆放：柜体越墙、同墙重叠、门扇宽 > 600、门板高 > 2000、抽屉面高 < 120 或 > 400、柜深 < 350 或 > 650、柜高 > 2440、层板跨度 > 900 无中竖板、格口 < 150、挂衣区净高不足（按图层名「挂衣区 / 长衣区 / 短衣区」识别）、柜体挡住门窗洞口。只提示不改方案，点任意一条会选中对应柜体 / 格子。'],
      ['报价', '先选柜体 / 柜门板材类型（颗粒板 / 多层板 / 大芯板 / 实木板），再选计价方式（默认按板件净面积，可切按投影面积）。按板件净面积时：净面积 × 板材单价 × 厚度系数 + 封边 + 五金，面板贴皮饰面不计价差，分板材 / 封边 / 五金三段构成；投影面积 = 柜体对墙面的投影（重叠只算一次）。可一键复制成文本报价单。报价与开料单按当前选中的画布（整个空间、全部墙体）统计与命名，不随活动墙体切换而变；多张画布间切换即切换统计范围。'],
      ['计价方式', '报价弹窗顶部可切换「按板件净面积」与「按投影面积」：按板件净面积是逐块板件净锯面积 × 所选板材单价 × 厚度系数，再加封边与五金，最后 × 2.2 综合系数；按投影面积是整包粗估，预估报价 = 投影面积 × 综合单价，综合单价 =（柜体板材单价 × 70% ＋ 柜门板材单价 × 30%）× 展开系数 3.6 × 综合系数 2.2，已含封边、五金、开料加工、人工与利润，特殊门板不单独加价。切换后弹窗总价与构成、复制文本、开料单顶部预估报价与方案包汇总卡同步更新；开料单明细始终按板件净面积列出。计价方式随工程保存与导出。'],
      ['板材单价', '报价弹窗「板材类型」区可直接修改柜体 / 柜门板材单价（元/㎡，1–9999），即时重算报价、开料单与方案包；自定义价按基材分别记住，同一工程里相同基材共用；点「恢复默认」回到内置单价。自定义单价随工程保存与导出。'],
      ['开料单', '按板件净面积汇总，含封边长度、层板销与五金数量，可直接给工厂。'],
      ['导出', '可导出方案包（含平面布置图、参数表、各墙面展开立面与 3D 效果）、平面布置图 PNG、台面开孔图 PNG、功能位与水电点位表 CSV、三视图与工程 JSON 备份；编辑过程一直自动保存到本地。'],
    ],
  },
];

/* English help: concise but covers every feature area (same anchors as zh). */
const SECTIONS_EN = [
  {
    id: 'canvas',
    name: 'Canvas & View',
    items: [
      ['Placement', 'Cabinets are placed 1:1 on walls in mm. Drag to move, drag edges to resize, drag shelves / dividers to re-partition.'],
      ['Gaps', 'Top gap = top filler (front/left/right boards, hollow inside, absorbs ceiling error); bottom gap = plinth. The cabinet still occupies the full outer envelope.'],
      ['Snap', 'With Snap on, moving a cabinet aligns to wall edges and other cabinets; accessories snap to shelves and side panels within 18 mm.'],
      ['3D', 'In 3D drag objects with the left button (horizontal / vertical), drag empty space to orbit, wheel zooms around the cursor. The door slider 0–100% maps 100% to 85% of the previous max angle (larger angles make adjacent doors clip); drawers still pull out fully.'],
      ['Layouts', 'With a cabinet selected, apply an interior layout from the right panel; wide cabinets turn into three columns automatically. Scenes fill the whole active wall from the Scenes tab.'],
      ['Mirror', 'Mirror flips cell layout, hinge sides, drawers, plan corners, rails, outline and accessories; mirror twice restores the original.'],
      ['Restyle', 'Restyle applies one of 8 styles (finish, door style, handle) to the whole room; glass / grille / mirror doors keep their special material.'],
      ['Door styles', 'Single or merged doors support Flat / Frame / Glass frame / Fluted / Louver / Grille styles; appearance only, cut list and quote are unchanged.'],
      ['Views', 'Four view presets (Front / Front-left / Front-right / Top) change camera angle only and keep the zoom distance.'],
      ['3D dividers', 'Select a cabinet to show blue divider handles: drag horizontal handles to move shelves and vertical handles to move dividers. Data is committed on release; the right panel shows the position live.'],
      ['Decor rotation', 'Rotate accessories in the right panel or with Alt-drag in 3D; the quick bar ↶ / ↷ steps 90°.'],
      ['Wall size', 'Wall length 500–20000 mm, height 1000–5000 mm, step 100 mm.'],
      ['Wall thickness', 'Wall thickness 60–400 mm (default 120). 2D wall band, 3D wall body, cabinet offsets and opening depth follow.'],
      ['Openings', 'Add doors / windows from the wall panel. Drag them along the wall in plan or 3D (windows can also be dragged vertically to change sill height). Snapping aligns to wall ends, wall center, cabinet edges/centers and other opening edges/centers; otherwise rounds to 10 mm. Openings cut through the wall with 3D frames (windows include glass and mullion).'],
      ['Settings', 'Gear button left of Help: hover to slide down the settings drawer. Language (简体中文 / English) switches the whole UI immediately. Currency (CNY/USD/EUR/GBP/JPY/HKD/AUD/CAD/SGD/KRW/MYR/THB) converts quotes, cut lists, designer packs and board unit-price inputs by reference rates; data stays in CNY. Length unit (mm/cm/m/in/ft) changes dimension inputs and readouts; data stays in mm. Preferences are saved in this browser only.'],
      ['Modules', 'The bottom tab strip stays on one line: drag with the mouse or scroll horizontally. Drag cards into the model (touch tap adds to the selected cabinet).'],
      ['Shortcuts', 'Ctrl+Z / Ctrl+Shift+Z undo/redo; Ctrl+D duplicate; Ctrl+C / V copy/paste; Ctrl+A select all; Delete removes; Esc clears selection.'],
    ],
  },
  {
    id: 'layer',
    name: 'Layers',
    items: [
      ['Rename', 'Double-click a layer name to rename; Enter saves, Esc cancels. Derived layers (panels, shelves, cells) can also be named.'],
      ['Delete', 'Use ✕ on a layer row. Structural boards (sides/top/bottom/back) are derived: deleting removes that board. Open cells cannot be deleted; change them to door/drawer first.'],
      ['Visibility', 'The eye icon hides an object in 2D and 3D; data stays and still contributes to quote / cut list.'],
    ],
  },
  {
    id: 'cabinet',
    name: 'Cabinet Properties',
    items: [
      ['Basics', 'Width / height / depth / board thickness; back panel mount and shelf setback; material changes all panels at once.'],
      ['Board thickness', 'One thickness for the whole cabinet: sides, top/bottom, shelves and doors.'],
      ['Top construction', 'Sides over top (sides run full height, top sits between them) or top over sides.'],
      ['Panel visibility', 'Hide a single panel or merged door with the panel visibility switch.'],
      ['Back panel', 'Overlay back: back board covers the rear, carcass panel depth = cabinet depth − back thickness. Groove inset: carcass runs full depth, back board sits 8 mm in a 6 mm groove.'],
      ['Cut list', 'Finished size − edge band thickness = net saw size. Adjustable shelves get 32 mm drilling and shelf pins; fixed shelves use dowels / connectors.'],
    ],
  },
  {
    id: 'seal',
    name: 'Fillers & Plinth',
    items: [
      ['Top filler', 'Top filler height 50–100 mm absorbs ceiling error. Choose top filler (three boards) or shadow gap (front recessed shadow line only).'],
      ['Plinth', 'Plinth height = bottom gap; plinth board height ≤ plinth height. Zero board height means no plinth board but the cabinet still stands on its body; plinth setback 50–80 mm.'],
      ['Edge band', 'Edge band thickness affects cut sizes; unbanded parts are marked in the cut list.'],
      ['Side fillers', 'Left/right fillers are cut on site, 0–60 mm. To ceiling / To floor clears the corresponding gap.'],
    ],
  },
  {
    id: 'door',
    name: 'Doors & Handles',
    items: [
      ['Double doors', 'Double doors open from the center: hinges on both sides, handles at the center gap.'],
      ['Single door', 'Left-hinged: hinge left, handle right; right-hinged: the opposite. 2D and 3D stay in sync.'],
      ['Handle sizes', 'Bar handles: 12 mm rod, 34 mm standoff, standard lengths 128–1200 mm by door ratio; knob Ø30 mm. Always 26 mm clear from the board edge.'],
      ['Merged doors', 'Select an open cell and merge it with an adjacent open cell of the same width (vertical) or height (horizontal). The merged door is a single part, selectable in 3D / layers / panel, and can be split back.'],
    ],
  },
  {
    id: 'decor',
    name: 'Accessories',
    items: [
      ['Add', 'Drag from the bottom preset tabs or tap a card on touch devices to add to the current cabinet.'],
      ['Position', 'Place inside or on top; switch with "on top / inside" in the panel; dragging snaps to the nearest shelf.'],
      ['Occlusion', 'Doors / drawer fronts are solid; 2D elevation hides accessories behind doors, switch to 3D to see them.'],
      ['Pricing', 'Accessories are for visualization only: not in the cut list or quote.'],
    ],
  },
  {
    id: 'fixture',
    name: 'Fixtures & Countertop',
    items: [
      ['Add fixtures', 'Open the Fixtures tab, pick a category (Kitchen / Balcony laundry / Bath / Other) and tap an item — it lands on the active wall or the selected cabinet. Fixtures live on the wall, can span cabinets and be placed on the front or back face. Drag in plan or 3D with snapping to wall ends, cabinet edges/centers and other openings / fixtures (otherwise 10 mm rounding). In 3D wall-mounted (hood) and built-in appliances can also move vertically; counter and floor-standing items keep their height.'],
      ['Auto adapt', 'Adding a fixture derives countertop cutouts, hides conflicting doors / drawers / shelves / dividers, adds matching decorative doors and utility points. Deleting the fixture restores everything from the untouched cabinet data.'],
      ['Countertop', 'Toggle countertop and choose material / thickness, overhang, upstand and front splash heights, and front-corner radius R on the wall panel. Countertop runs are derived live from floor-standing base cabinets: same face and top height merge when gaps are small; different heights split automatically (stepped counter). Select a floor-standing base cabinet to raise its top by +20 / +60 mm as a shortcut.'],
      ['Manual cutouts', 'Use "+ Manual cutout" on the wall countertop panel for customer-supplied sinks / hobs. Expand a cutout to edit shape (rounded rectangle / circle), width / depth (or diameter), wall offset X, depth offset Y, corner radius R and name. Manual and automatic cutouts both appear in the cutout drawing, the 3D holed countertop and the plan, and count as reference items in the quote.'],
      ['Utility points', 'The wall panel "Utility points" section adds actual point symbols from the library: 10A / 16A socket, cold / hot water, drain, floor drain, gas valve, flue, switch. Select a point to edit type, wall offset X, height above floor and side; drag it along the wall in plan with snapping to wall ends, cabinet edges, fixture edges and other points (otherwise 10 mm rounding). Catalog heights on fixtures are recommended values; these points are the actual placement.'],
      ['Schedule & drawing', 'The designer pack includes a fixture & utility schedule, a countertop cutout drawing and a utility point drawing; export them separately as PNG / CSV. Cutout drawings are top views per countertop run (sizes, offsets, margins, corner radius R, Ø for round holes); utility point drawings are wall elevations with numbered symbols, heights and a point table.'],
      ['Reference items', 'Countertop, upstand and cutout processing are listed separately as reference items (not included in the board × 2.2 main quote).'],
      ['Auto module', '"Fit module" on a fixture or "Auto adjust" on a check issue enlarges the host cabinet width / height / depth to the next standard module (width 300–1200 in 50 mm steps, e.g. 600 / 800 / 900; height in 50, depth in 10). Right-edge overflow shifts the cabinet left; trailing cells and merged doors stretch; floor-standing cabinets grow upward. It only enlarges, never shrinks.'],
      ['Checks', 'Checks cover fixture width / height / depth clearance, hood-to-hob axis, dishwasher distance to sink and appliances under a hob; plus fridge top / heat-source clearance, hood height above countertop, sink-hob centre distance, appliances stacked within 450 mm above an oven, washer niche width / depth and stacked washer-dryer height, cutouts closer than 50 mm to the countertop edge, and countertop finished height outside 780–920 mm. Click an issue to locate the fixture; fit width / height / depth warnings offer an "Auto adjust" button.'],
      ['Scene options', 'In the Scenes tab, the full kitchen can toggle dishwasher / steam oven / fridge (the steam oven adds a tall appliance bay); extra scenes "Sideboard bar" (small sink + countertop + wall cabinets) and "Bath vanity" (basin cabinet + countertop + basin + mirror cabinet) are available.'],
      ['Dimensions', 'Catalog sizes are typical domestic values; verify against the appliance manual and site measurements.'],
    ],
  },
  {
    id: 'quote',
    name: 'Quote & Export',
    items: [
      ['Checks', 'Check flags cabinets outside walls, overlaps, door leaf width > 600, door height > 2000, drawer front height < 120 or > 400, depth < 350 or > 650, height > 2440, shelf span > 900 without divider, cell < 150, hanging clearance, and cabinets blocking openings.'],
      ['Quote', 'Choose carcass / door board types (particle / plywood / blockboard / solid), then the pricing method (net board area by default, or projected area). Net board area: net area × board unit price × thickness factor + edge band + hardware; veneer finish has no price difference; board / edge band / hardware sections. Projected area = union of cabinets on each wall. Copy as text; quote and cut list are always scoped to the current canvas (all walls), not the active wall.'],
      ['Pricing method', 'Switch "By net board area" / "By projected area" at the top of the quote dialog. Net board area prices each part by its net saw area × board unit price × thickness factor plus edge band and hardware, then × 2.2. Projected area is a package estimate: quote = projected area × blended unit price, where blended unit price = (carcass board price × 70% + door board price × 30%) × 3.6 expansion factor × 2.2, including edge band, hardware, machining, labour and profit; special door panels are not surcharged. Switching updates the dialog total and breakdown, copied text, the estimated quote at the top of the cut list and the designer pack summary; cut-list rows always stay on net board area. The pricing method is saved with and exported in the project.'],
      ['Board price', 'Edit carcass / door board unit price (1–9999) in the quote dialog; quote, cut list and designer pack recalculate immediately. Overrides are stored per board type in the project; Reset restores the built-in price.'],
      ['Cut list', 'Summarized by net part area with edge banding, shelf pins and hardware quantities — ready for the factory.'],
      ['Export', 'Designer pack (plan, parameter table, wall elevations, 3D render), floor plan PNG, countertop cutout PNG, fixture & utility schedule CSV, three-view PNG and project JSON; work is auto-saved locally.'],
    ],
  },
];
</script>

<template>
  <el-dialog v-model="visible" :title="isEn ? 'Help' : '使用说明'" width="720px" append-to-body class="help-dlg" top="6vh">
    <div class="help">
      <section v-for="s in sections" :key="s.id" class="hs">
        <h4>{{ s.name }}</h4>
        <div v-for="(it, i) in s.items" :key="i" class="hi">
          <span class="hk">{{ it[0] }}</span>
          <span class="ht">{{ it[1] }}</span>
        </div>
      </section>
    </div>
    <template #footer>
      <span class="hfoot">{{ isEn ? 'Shortcuts: Ctrl+Z Undo · Ctrl+D Duplicate · Delete Remove · Esc Deselect' : '快捷键：Ctrl+Z 撤销 · Ctrl+D 复制 · Delete 删除 · Esc 取消选中' }}</span>
      <el-button size="small" @click="openGuide()">{{ isEn ? 'Quick Start' : '新手引导' }}</el-button>
      <el-button type="primary" @click="visible = false">{{ isEn ? 'Got it' : '知道了' }}</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
/* 单列纵向排版，内容自上而下滚动阅读 */
.help {
  max-height: 66vh;
  overflow-y: auto;
  padding-right: 4px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.hs {
  margin: 0;
  padding: 11px 14px 9px;
  border: 1px solid var(--border);
  border-radius: 11px;
  background: var(--input-bg);
}
.hs h4 {
  margin: 0 0 7px;
  font-size: 12px;
  font-weight: 650;
  color: var(--text);
  letter-spacing: 0.03em;
  display: flex;
  align-items: center;
  gap: 7px;
}
.hs h4::before {
  content: '';
  width: 3px;
  height: 11px;
  border-radius: 2px;
  background: var(--accent);
  flex-shrink: 0;
}
.hi { display: flex; gap: 8px; font-size: 11.5px; line-height: 1.65; margin-bottom: 4px; }
.hi:last-child { margin-bottom: 0; }
.hk {
  flex: 0 0 66px;
  color: var(--text-3);
  text-align: right;
}
.ht { flex: 1; color: var(--text-2); }
.hfoot { float: left; font-size: 11px; color: var(--text-3); line-height: 32px; }
</style>
