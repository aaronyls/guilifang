/* =============================================================
 * 中英双语：DOM 文案翻译层（默认中文，零侵入既有模板）
 *
 * - 只翻「已登记的界面文案」：按文本节点 / title / placeholder / aria-label 精确匹配；
 * - 用户输入内容（画布名、柜名、备注、输入框值）不在词表内，不会被误翻；
 * - 画布 SVG（.canvas-stage）与输入控件内部不处理；
 * - 切回中文时按 WeakMap 里的原文还原；Vue 重渲染后的新节点由 MutationObserver 补翻。
 * ============================================================= */
import { watch } from 'vue';
import { prefs } from './prefs.js';

export const EN = {
  /* 顶栏 / 全局 */
  '撤销': 'Undo', '重做': 'Redo', '撤销 Ctrl+Z': 'Undo Ctrl+Z', '重做 Ctrl+Shift+Z': 'Redo Ctrl+Shift+Z',
  '网格': 'Grid', '吸附': 'Snap', '门板': 'Doors', '墙体': 'Walls',
  '显示 / 隐藏门板与抽面（关掉直接看内部）': 'Show / hide doors and drawer fronts',
  '3D 里显示 / 隐藏墙面': 'Show / hide walls in 3D',
  '换装': 'Restyle', '体检': 'Check', '报价': 'Quote', '开料单': 'Cut List', '打开': 'Open', '导出': 'Export', '保存': 'Save',
  '方案体检：检查不合理尺寸与摆放问题（只提示，不改方案）': 'Design check: warns about sizes and placement',
  '使用说明': 'Help', '设置': 'Settings', '切换浅色': 'Light mode', '切换深色': 'Dark mode',
  '离线版': 'Offline', '离线工作台': 'Offline Workbench',
  '搜索': 'Search', '全部': 'All', '当前': 'Current', '暂无对象': 'No objects', '取消': 'Cancel', '确定': 'OK',
  '关闭': 'Close', '完成': 'Done', '保存': 'Save', '删除': 'Delete', '重命名': 'Rename', '恢复默认': 'Reset',
  '重置': 'Reset', '清空': 'Clear', '导出 CSV': 'Export CSV', '复制': 'Copy', '知道了': 'Got it',
  '请至少选择一项导出内容': 'Select at least one export item',
  '开始导出': 'Export', '图片精度': 'Image scale', '标准 1x': 'Standard 1x', '高清 2x': 'HD 2x', '超清 3x': 'Ultra 3x',
  '推荐': 'Recommended', '取消': 'Cancel',

  /* 使用说明 */
  '使用说明': 'Help', '快捷键：Ctrl+Z 撤销 · Ctrl+D 复制 · Delete 删除 · Esc 取消选中': 'Shortcuts: Ctrl+Z Undo · Ctrl+D Duplicate · Delete Remove · Esc Deselect',
  '新手引导': 'Quick Start', '看完整说明': 'Open full help',
  '画布与视图': 'Canvas & View', '图层': 'Layers', '柜体属性': 'Cabinet', '收口与脚线': 'Fills & Plinth',
  '门板与把手': 'Doors & Handles', '柜内陈设': 'Accessories', '功能位与台面': 'Fixtures & Countertop', '报价与出图': 'Quote & Export',
  '三步上手 · 柜立方 CabiCube': 'Quick Start · CabiCube',
  '已恢复上次的工程，可继续编辑': 'Restored your last project — ready to continue',

  /* 顶栏文档信息 */
  '双击重命名': 'Double-click to rename', '尚未自动保存': 'Not saved yet',
  '本地自动保存已关闭（?fresh=1）': 'Local autosave is off (?fresh=1)',

  /* 左右栏 / 底部 */
  '画布': 'Canvas', '画布列表': 'Canvases', '新增画布': 'New canvas', '删除画布': 'Delete canvas',
  '清空画布': 'Clear canvas', '重置画布': 'Reset canvas', '删除墙体': 'Delete wall', '墙面': 'Wall',
  '预留块': 'Reserved block', '柜体': 'Cabinet', '面板': 'Panel', '板件': 'Parts', '层板': 'Shelf', '中竖板': 'Divider',
  '陈设': 'Accessory', '合并门板': 'Merged door', '洞': 'Opening', '门窗洞口': 'Openings', '功能位': 'Fixture',
  '显示 / 隐藏': 'Show / hide', '删除图层': 'Delete layer', '批量删除': 'Delete selected', '复制一份': 'Duplicate',
  '批量设为…': 'Apply to all…', '批量材质（所有面板）': 'Material (all panels)', '批量门板': 'All doors',
  '全部单开': 'All single', '全部双开': 'All double', '全左开': 'All left-hinged', '全右开': 'All right-hinged',
  '类型': 'Type', '材质': 'Material', '材质 / 颜色（单板变更）': 'Material / color', '面板材质': 'Panel material',
  '面板类型': 'Panel type', '把手': 'Handle', '显示面板': 'Show panel', '显示门板': 'Show door',
  '门板开向': 'Door swing', '开启方向（合页位置）': 'Hinge side', '开启方向': 'Swing', '按扇绘制': 'Per leaf',
  '左开': 'Left-hinged', '右开': 'Right-hinged', '单开': 'Single', '双开': 'Double',
  '门扇合页': 'Hinge side', '开启侧': 'Opening side', '正面（室内）': 'Front (interior)', '背面': 'Back', '正面': 'Front',
  '墙面尺寸': 'Wall size', '墙宽': 'Width', '墙高': 'Height', '墙厚': 'Thickness',
  '宽': 'Width', '高': 'Height', '深': 'Depth', '尺寸': 'Size', '位置': 'Position', '板厚': 'Panel thickness',
  '宽度': 'Width', '进深': 'Depth', '离墙距离': 'Wall offset', '恢复原尺寸': 'Restore size',
  '朝向': 'Orientation', '当前朝向（度）': 'Orientation (°)', '朝向归零': 'Reset orientation',
  '所在面': 'Side', '旋转': 'Rotation', '摆放': 'Placement', '↶ 转': '↺ 90°', '↷ 转': '↻ 90°',
  '逆时针转 90°': 'Rotate 90° CCW', '顺时针转 90°': 'Rotate 90° CW', '绕柜体自身中心逆时针旋转 90°': 'Rotate 90° CCW around cabinet center',
  '绕柜体自身中心顺时针旋转 90°': 'Rotate 90° CW around cabinet center', '左右镜像（门开向 / 抽屉 / 圆角 / 陈设一起翻）': 'Mirror horizontally (doors, drawers, corners, accessories)',
  '⇋ 镜像': '⇋ Mirror', '左右镜像：门开向 / 抽屉 / 圆角 / 陈设一起翻': 'Mirror left/right',
  '基础': 'Basics', '柜体规格': 'Cabinet spec', '背板': 'Back panel', '背板安装': 'Back panel mount',
  '外盖贴背': 'Overlay back', '四边进槽': 'Groove inset', '外盖': 'Overlay', '进槽': 'Groove',
  '顶板工艺': 'Top construction', '侧盖顶': 'Sides over top', '顶盖侧': 'Top over sides',
  '层板前缩': 'Shelf setback', '层板默认': 'Default shelf', '活动': 'Adjustable', '固定': 'Fixed',
  '柜身净高': 'Clear interior height', '收口（柜体轮廓与柜身之间）': 'Filler (outline to body)',
  '顶封': 'Top filler', '顶部收口': 'Top filler', '顶封板高': 'Top filler height', '脚线': 'Plinth',
  '底部构造': 'Base construction', '踢脚线高': 'Plinth height', '脚线板高': 'Plinth board height',
  '脚线后退': 'Plinth setback', '封边与收口': 'Edge band & fillers', '封边厚度': 'Edge band thickness',
  '左侧收口': 'Left filler', '右侧收口': 'Right filler', '顶到天花': 'To ceiling', '落到地面': 'To floor',
  '留空清零': 'Clear gaps', '收口': 'Filler', '侧收口': 'Side filler',
  '所有门板把手': 'All door handles', '所有门板开向': 'All door swings', '跨格门板': 'Merged door',
  '选中开放格后可合并相邻格': 'Select an open cell to merge adjacent ones', '拆回两个开放格': 'Split into two cells',
  '合并门板': 'Merge doors', '单门板': 'Single door', '双门板': 'Double door', '门板造型': 'Door style',
  '开料与板件': 'Cut list & parts', '查看开料单 / BOM': 'Open cut list / BOM', '开料单 · BOM': 'Cut List · BOM',
  '结构加强 · 拉条': 'Rails', '＋ 横拉条': '+ Horizontal rail', '＋ 竖拉条': '+ Vertical rail',
  '删除该拉条': 'Delete rail', '柜内陈设': 'Accessories', '清空陈设': 'Clear accessories', '已隐藏': 'Hidden',
  '进深': 'Depth', '操作': 'Actions', '层板类型': 'Shelf type', '活动层板': 'Adjustable shelf', '固定层板': 'Fixed shelf',
  '层板 活动': 'Shelves adjustable', '层板全活动': 'All shelves adjustable', '层板全固定': 'All shelves fixed',
  '柜内布局': 'Interior layout', '场景': 'Scenes', '功能件': 'Fixtures',
  '距墙左': 'From left', '距墙顶': 'From top', '安装面': 'Mount side', '门板处理': 'Door treatment',
  '备注（进点位表）': 'Note (in schedule)', '需净空': 'Clearance', '台面开孔': 'Countertop cutout', '水电点位': 'Utilities',
  '删除该功能位（恢复原柜体）': 'Delete fixture (restores cabinet)', '删除功能位': 'Delete fixture',
  '功能位与水电点位': 'Fixture & utility schedule', '功能件类型': 'Fixture type', '台面': 'Countertop',
  '＋ 自留孔': '+ Manual cutout', '孔': 'Holes', '自留孔': 'Manual cutout', '自留孔': 'Manual cutout',
  '洞口类型': 'Opening type', '门洞': 'Door', '窗洞': 'Window', '洞宽': 'Width', '洞高': 'Height',
  '距墙起点': 'From wall start', '离地高（窗台）': 'Sill height', '＋ 门洞': '+ Door', '＋ 窗洞': '+ Window',
  '删除洞口': 'Delete opening', '删除该洞口': 'Delete this opening', '型号 / 安装要求': 'Model / installation note',
  '门板': 'Doors', '抽屉': 'Drawer', '开放格': 'Open cell', '翻门': 'Flip door', '层板': 'Shelf',
  '玄关': 'Entry', '场景': 'Scenes', '柜体': 'Cabinets', '陈设': 'Decor',
  '预置模块': 'Presets', '已选': 'Selected', '个对象': 'objects', '无': 'None',

  /* 状态栏 */
  '画布为空': 'Canvas is empty', '已选中': 'Selected', '选中': 'Selected', '未选中': 'Nothing selected',
  '柜体': 'Cabinet', '投影面积': 'Projected area', '板件': 'Parts', '板材': 'Board', '五金': 'Hardware',

  /* 体检弹窗 */
  '方案体检': 'Design Check', '体检结果': 'Check results', '警告': 'Warnings', '建议': 'Tips',
  '定位 →': 'Locate →', '项提醒：': ' issues: ', '共': 'Total ',
  '✓ 未发现明显问题：尺寸与摆放都在常规范围内。': '✓ No issues found — sizes and placement look normal.',
  '没有发现问题': 'No issues found', '重新体检': 'Re-check',

  /* 导出弹窗 */
  '导出': 'Export', '勾选需要导出的内容，可多选，将分别下载到浏览器默认目录。': 'Select the items to export; each downloads to your browser default folder.',
  '设计师方案包': 'Designer Pack', '平面布置图': 'Floor Plan', '台面开孔图': 'Countertop Cutout Drawing',
  '功能位与水电点位表': 'Fixture & Utility Schedule', '3D 渲染效果图': '3D Render', '施工三视图': 'Three-view Drawing',
  '2D 立面图': '2D Elevation', '工程文件': 'Project File', '开料单': 'Cut List',
  '已导出': 'Exported', '个文件': 'file(s)',
  '画布没有柜体，已跳过开料单': 'No cabinets on this canvas — skipped cut list',
  '当前空间没有功能位，已跳过点位表': 'No fixtures in this space — skipped schedule',
  '3D 引擎尚未就绪，已跳过效果图': '3D engine not ready — skipped render',

  /* 报价弹窗 */
  '报价估算': 'Quote Estimate', '预估报价': 'Estimated Quote', '预估报价 · 按投影面积': 'Estimated quote · projected area',
  '计价方式': 'Pricing method', '按板件净面积': 'By net board area', '按投影面积': 'By projected area',
  '投影面积计价': 'Projected-area pricing', '综合单价': 'Blended unit price', '粗估价格': 'Rough estimate',
  '折合投影': 'Per projected m²',
  '板件净面积单价': 'Per net board m²', '板件 / 板材': 'Parts / Sheets', '占地（平面轮廓并集）': 'Footprint (plan union)',
  '投影面积': 'Projected area',
  '板材类型': 'Board type', '定制柜基材为非实木板材，面板贴皮饰面只影响花色不计价差': 'Panel veneer finish is decorative only; pricing is by board type.',
  '柜体板材': 'Carcass board', '柜门板材': 'Door board', '单价': 'Unit price', '元/㎡': 'CNY/m²',
  '恢复默认单价': 'Reset to default', '材料成本构成': 'Material cost breakdown', '分项明细': 'Item breakdown',
  '材料合计': 'Material total', '参考项 · 台面与开孔加工（不计入上方报价）': 'Reference · Countertop & cutouts (excluded from quote)',
  '复制报价单': 'Copy quote', '查看开料单': 'View cut list', '折合投影': 'Per projected m²',
  '板材': 'Board', '封边': 'Edge band', '五金': 'Hardware', '材料': 'Material', '数量': 'Qty', '说明': 'Notes',
  '类别': 'Category', '规格 / 说明': 'Spec / note', '材料成本': 'Material cost', '占比': 'Share', '计入报价': 'Quoted',
  '柜体': 'Carcass', '柜门': 'Door', '特殊面板': 'Special panel', '颗粒板': 'Particle board', '多层实木板': 'Plywood',
  '大芯板': 'Blockboard', '实木板': 'Solid wood', '活动层板': 'Adjustable shelves', '固定层板': 'Fixed shelves',
  '拉条': 'Rails', '报价已复制，可直接粘贴给客户': 'Quote copied', '浏览器未允许复制，请手动选择文本': 'Clipboard blocked — select the text manually',
  '画布还没有柜体，先添加柜体再报价': 'No cabinets yet — add one before quoting',
  '板材按 1220×2440、利用率 82% 折算张数。投影面积 = 柜体投影到墙面所占的面积（同一面墙重叠部分只算一次）；': 'Sheets assume 1220×2440 with 82% yield. Projected area = union of cabinets projected onto walls;',

  /* 开料单 */
  '板材与成本': 'Boards & cost', '板件明细': 'Part list', '五金': 'Hardware', '净面积': 'Net area',
  '全部柜体': 'All cabinets', '全部分组': 'All groups', '导出 CSV': 'Export CSV',
  '张（1220×2440，利用率 82%）': 'sheets (1220×2440, 82% yield)', '预估报价': 'Estimated quote',
  '柜体': 'Cabinet', '板件': 'Part', '材质': 'Material', '厚': 'T', '成品 长×宽': 'Finished L×W',
  '净锯 长×宽': 'Net cut L×W', '封边': 'Edge', '数量': 'Qty', '面积㎡': 'Area m²', '金额': 'Amount', '备注': 'Notes',
  '计价类别': 'Category', '板厚': 'Thickness', '规格行数': 'Rows', '块数': 'Pieces', '净面积㎡': 'Net m²',
  '板材张数': 'Sheets', '单价 元/㎡': 'Unit price', '五金': 'Hardware', '计取规则': 'Counting rule',

  /* 换装 / 分层 / 生成 / 引导 */
  '换装 · 门板样式': 'Restyle · Door styles', '整体风格': 'Overall style', '一次改完整个空间的饰面 / 门板造型 / 把手': 'Change finishes, door styles and handles for the whole space',
  '只改造型，不改材质颜色': 'Style only, keep material', '应用': 'Apply', '应用到整个空间': 'Apply to space',
  '分层设置': 'Split settings', '分层数量': 'Split count', '份': 'parts', '作用范围': 'Scope', '每份尺寸': 'Each size',
  '确定分层': 'Apply split', '横向等分': 'Split horizontally', '纵向等分': 'Split vertically',
  '作用范围': 'Scope', '整柜': 'Whole cabinet', '当前格': 'Current cell',
  '生成柜子': 'Generate cabinet', '生成': 'Generate', '＋ 添加柜体块': '+ Add block', '＋ 再加一块': '+ Add another',
  '＋ 柜体块': '+ Block', '横分层': 'Split H', '纵分层': 'Split V', '批量删除': 'Delete selected',
  '绕 Y 轴逆时针旋转 90°': 'Rotate 90° CCW around Y', '绕 Y 轴顺时针旋转 90°': 'Rotate 90° CW around Y',

  /* 3D 画布 */
  '平面图': 'Plan', '3D 效果': '3D View', '缩小': 'Zoom out', '放大': 'Zoom in',
  '正在载入 3D 引擎…': 'Loading 3D engine…', '重置视角': 'Reset view', '开门': 'Open doors', '关门': 'Close doors',
  '正面': 'Front', '左前': 'Front-left', '右前': 'Front-right', '俯视': 'Top', '切到': 'Switch to ',
  '点击选中面板 · 拖拽移动柜体': 'Click to select · drag to move cabinet',
  '点击选中共用门板 · 拖拽移动柜体': 'Click to select merged door · drag moves cabinet',
  '点击选中柜体 · 拖拽移动': 'Click to select · drag to move', '拖拽移动预留块': 'Drag to move block',
  '拖拽移动 · Shift 拖拽改离墙距离 · Alt 拖拽改朝向': 'Drag to move · Shift drag depth · Alt drag rotation',
  '双击重命名': 'Double-click to rename', '至少保留一个画布': 'Keep at least one canvas',
  '至少保留一面墙': 'Keep at least one wall', '至少保留一个画布': 'Keep at least one canvas',

  /* 设置抽屉 */
  '语言': 'Language', '计价货币': 'Currency', '长度单位': 'Length unit',
  '简体中文': '简体中文', '中文': '中文', '人民币': 'CNY', '美元': 'USD', '欧元': 'EUR', '英镑': 'GBP',
  '日元': 'JPY', '港元': 'HKD', '澳元': 'AUD', '加元': 'CAD', '新加坡元': 'SGD', '韩元': 'KRW',
  '毫米': 'mm', '厘米': 'cm', '米': 'm', '英寸': 'in', '英尺': 'ft',
  '偏好已保存': 'Preferences saved',
  "橱柜": "Base cabinets",
  "满墙电视柜": "Full TV wall",
  "转角柜": "Corner cabinet",
  "屏风柜": "Partition cabinet",
  "鞋柜": "Shoe cabinet",
  "衣柜": "Wardrobe",
  "挂衣": "Hanging",
  "挂衣区": "Hanging zone",
  "叠放区": "Folding zone",
  "书柜": "Bookcase",
  "开放书柜": "Open bookcase",
  "层板柜": "Shelf cabinet",
  "层板": "Shelf",
  "地柜": "Base cabinet",
  "吊柜": "Wall cabinet",
  "顶柜": "Top cabinet",
  "单抽": "Single drawer",
  "抽屉": "Drawer",
  "开放": "Open",
  "开放格": "Open cell",
  "门板": "Door",
  "功能地柜": "Base cabinet (fixture)",
  "功能吊柜": "Wall cabinet (fixture)",
  "冰箱位": "Fridge bay",
  "水槽柜": "Sink cabinet",
  "灶柜": "Hob cabinet",
  "备餐柜": "Prep cabinet",
  "洗碗机位": "Dishwasher bay",
  "电器高柜位": "Appliance tall cabinet",
  "整面衣柜墙": "Full wardrobe wall",
  "整面橱柜": "Full kitchen wall",
  "阳台洗衣柜": "Balcony laundry cabinet",
  "整面书柜墙": "Full bookcase wall",
  "整面玄关柜": "Full entry cabinet",
  "场景墙": "Scene wall",
  "奶油白": "Cream white",
  "橡木": "Oak",
  "胡桃木": "Walnut",
  "浅灰": "Light grey",
  "炭灰": "Charcoal",
  "玻璃": "Glass",
  "格栅": "Grille",
  "岩板": "Sintered stone",
  "布纹": "Fabric",
  "金属拉丝": "Brushed metal",
  "镜面": "Mirror",
  "石英石": "Quartz",
  "不锈钢": "Stainless steel",
  "亚克力": "Acrylic",
  "电器": "Appliances",
  "花艺": "Floral",
  "书籍": "Books",
  "游戏": "Games",
  "插座": "Outlets",
  "厨具": "Kitchenware",
  "收纳": "Storage",
  "灯具": "Lighting",
  "摆件": "Decor",
  "厨房": "Kitchen",
  "阳台洗衣": "Balcony laundry",
  "卫浴": "Bath",
  "其他": "Other",
  "水槽": "Sink",
  "燃气灶": "Gas hob",
  "顶吸油烟机": "Wall-mounted hood",
  "侧吸油烟机": "Side-suction hood",
  "嵌入式洗碗机": "Built-in dishwasher",
  "嵌入式蒸烤一体": "Steam oven",
  "嵌入式烤箱": "Built-in oven",
  "嵌入式微波炉": "Built-in microwave",
  "嵌入式消毒柜": "Sterilizer",
  "独立式冰箱位": "Freestanding fridge",
  "嵌入式冰箱位": "Built-in fridge",
  "滚筒洗衣机位": "Front-load washer",
  "烘干机位": "Dryer",
  "阳台洗手盆": "Balcony basin",
  "奶油风": "Cream",
  "极简": "Minimal",
  "原木": "Natural wood",
  "轻奢": "Light luxury",
  "新中式": "New Chinese",
  "法式": "French",
  "日式": "Japanese",
  "通透玻璃": "Glass",
  "未开启": "Off",
  "已开启": "On",
  "开启台面": "Enable countertop",
  "关闭台面": "Disable countertop",
  "开启": "Enable",
  "关闭": "Close",
  "窗": "Window",
  "门": "Door",
  "1 个": "1",
  "中文": "中文",
  "选中：": "Selected: ",
  "画布列表": "Canvases",
  "柜子画布": "Canvas",
  "墙面": "Wall",
  "支持四则运算，例如 3215-900*2": "Supports arithmetic, e.g. 3215-900*2",
  "显示开关": "Display switches",
  "显示 / 隐藏当前墙全部对象": "Show / hide all objects on this wall",
  "全部收起": "Collapse all",
  "全部展开": "Expand all",
  "画布 1 · 墙面": "Canvas 1 · Wall",
  "点画布右上角「＋ 添加柜体块」，或从右侧选预置柜子": "Use “+ Add block” at the canvas top-right, or pick a preset on the right.",
  "未选中": "Nothing selected",
  "已吸附": "Snapped",
  "平面干涉": "Plan clash",
  "视图": "View",
  "缩放": "Zoom",
  "面板": "Panels",
  "板件": "Parts",
  "板材": "Boards",
  "张": "sheets",
  "柜身": "Carcass",
  "外框": "Outer",
  "留空": "Gaps",
  "顶": "Top",
  "底": "Bottom",
  "脚线": "Plinth",
  "拉条": "Rails",
  "背板外盖": "Back overlay",
  "背板进槽": "Back groove",
  "左开": "Left-hinged",
  "右开": "Right-hinged",
  "双开": "Double",
  "单开": "Single",
  "中竖板": "Divider",
  "固定层板": "Fixed shelf",
  "活动层板": "Adjustable shelf",
  "距墙起点": "From wall start",
  "窗台": "Sill",
  "窗顶": "Window top",
  "背面开": "Back open",
  "正面开": "Front open",
  "翻门": "Flip",
  "门扇": "Leaf",
  "双门板": "Double door",
  "单门板": "Single door",
  "生成柜子": "Generate cabinet",
  "生成": "Generate",
  "生成柜体": "Generate cabinet",
  "按当前墙宽高生成": "Generate for current wall",
  "添加柜体块": "Add block",
  "添加": "Add",
  "删除": "Delete",
  "复制": "Copy",
  "粘贴": "Paste",
  "全选": "Select all",
  "快速搭建": "Quick Start",
  "三步上手": "Quick Start",
  "新手引导": "Quick Start",
  "示例衣柜墙": "Sample wardrobe wall",
  "正在加载 3D 引擎…": "Loading 3D engine…",
  "模型加载中": "Loading models",
  "排队": "queued",
  "型材": "Profile",
  "型号 / 安装要求": "Model / installation note",
  "窗户": "Window",
  "窗台高": "Sill height",
  "门扇开向": "Door swing",
  "开启侧": "Opening side",
  "台面材质": "Countertop material",
  "台面板厚": "Countertop thickness",
  "台面": "Countertop",
  "自留孔": "Manual cutout",
  "台面开孔": "Countertop cutout",
  "水电点位": "Utilities",
  "点位表": "Schedule",
  "开孔图": "Cutout drawing",
  "自带面板": "Own panel",
  "门板处理": "Door treatment",
  "安装面": "Mount side",
  "需净空": "Clearance",
  "柜体": "Cabinet",
  "功能位": "Fixture",
  "功能件": "Fixtures",
  "功能位类型": "Fixture type",
  "柜体板材": "Carcass board",
  "柜门板材": "Door board",
  "内嵌": "Built-in",
  "独立": "Freestanding",
  "已隐藏": "Hidden",
  "隐藏": "Hidden",
  "显示": "Show",
  "视图 2D": "View 2D",
  "视图 3D": "View 3D",
  "型号 / 安装要求": "Model / installation note",
  "背板贴墙 · 朝房间": "Back to wall · faces room",
  "9mm 背板": "9mm back panel",
  "5mm 背板": "5mm back panel",
  "18mm 背板": "18mm back panel",
  "顶柜 + 挂衣区 + 双抽屉": "Top + hanging + 2 drawers",
  "顶柜 + 挂衣区 + 底部开放格": "Top + hanging + open base",
  "顶柜 + 4 层开放层板": "Top + 4 open shelves",
  "5 层开放层板": "5 open shelves",
  "顶柜 + 5 层鞋格": "Top + 5 shoe shelves",
  "4 层抽屉": "4 drawers",
  "双抽屉 + 对开门": "2 drawers + double doors",
  "双抽屉 + 单开门（功能位场景）": "2 drawers + single door (fixture)",
  "整格门板": "Full door",
  "整格抽屉": "Full drawer",
  "整格开放格": "Open cell",
  "整格单开门 + 圆点拉手（功能位场景）": "Single door + knob (fixture)",
};

/* 动态短语（含数字 / 名称）→ 正则翻译 */
const RULES = [

  [/^(\d+) 个$/, (m) => String(m[1])],
  [/^(\d+) 张$/, (m) => `${m[1]} sheets`],
  [/^柜体 · (.+)$/, (m) => `Cabinet · ${lookup(m[1]) || m[1]}`],
  [/^功能位 · (.+)$/, (m) => `Fixture · ${lookup(m[1]) || m[1]}`],
  [/^窗洞 (\d+)$/, (m) => `Window ${m[1]}`],
  [/^门洞 (\d+)$/, (m) => `Door ${m[1]}`],
  [/^(.+) · (\d+) 组柜体$/, (m) => `${m[1]} · ${m[2]} cabinets`],
  [/^(\d+) 组柜体$/, (m) => `${m[1]} cabinets`],
  [/^(\d+) 面墙$/, (m) => `${m[1]} walls`],
  [/^柜身 (\d+) × (\d+)$/, (m) => `Carcass ${m[1]} × ${m[2]}`],
  [/^距左 (\d+)(.*)$/, (m) => `From left ${m[1]}${m[2]}`],
  [/^墙 (\d+) \/ 共 (\d+) 面$/, (m) => `Wall ${m[1]} / ${m[2]}`],
  [/^共 (\d+) 个$/, (m) => `${m[1]} total`],
  [/^(\d+) 块 · (\d+) 柜$/, (m) => `${m[1]} blocks · ${m[2]} cabinets`],
  [/^画布 (\d+) · (.+)$/, (m) => `Canvas ${m[1]} · ${m[2]}`],
  [/^(.+) · (\d+) 柜$/, (m) => `${m[1]} · ${m[2]} cabinets`],
  [/^墙 (\d+) \/ 共 (\d+) 面$/, (m) => `Wall ${m[1]} / ${m[2]}`],
  [/^已自动保存 (\d{2}:\d{2}:\d{2})$/, (m) => `Autosaved ${m[1]}`],
  [/^快速搭建 \(共 (\d+) 张\)$/, (m) => `Quick start (${m[1]})`],
  [/^(\d+) 组柜体$/, (m) => `${m[1]} cabinets`],
  [/^(\d+) 张$/, (m) => `${m[1]} sheets`],
  [/^(\d+) 块$/, (m) => `${m[1]} pcs`],
  [/^(\d+) 件$/, (m) => `${m[1]} pcs`],
  [/^(\d+) 块 \/ (\d+) 张$/, (m) => `${m[1]} pcs / ${m[2]} sheets`],
  [/^共 (\d+) 项提醒：$/, (m) => `${m[1]} issue(s):`],
  [/^已打开：(\d+) 张画布 \/ (\d+) 个柜体$/, (m) => `Opened: ${m[1]} canvas / ${m[2]} cabinets`],
  [/^已导出 (\d+) 个文件$/, (m) => `Exported ${m[1]} file(s)`],
  [/^已导出 (\d+) 行板件$/, (m) => `Exported ${m[1]} rows`],
  [/^已复制 (\d+) 个对象$/, (m) => `Copied ${m[1]} object(s)`],
  [/^已添加手挖孔（自留盆 \/ 自留灶）$/, () => 'Manual cutout added'],
  [/^已选中 (\d+) 个对象$/, (m) => `${m[1]} objects selected`],
  [/^已选 (\d+) 个对象$/, (m) => `${m[1]} objects selected`],
  [/^墙 (\d+) \/ 共 (\d+) 面$/, (m) => `Wall ${m[1]} / ${m[2]}`],
  [/^(\d+) 面墙$/, (m) => `${m[1]} walls`],
];

const ATTRS = ['title', 'placeholder', 'aria-label', 'alt'];
const SKIP_SELECTOR = '.canvas-stage, .no-i18n, script, style, input, textarea, select, [contenteditable="true"]';

let started = false;
let observer = null;
const origText = new WeakMap();   // TextNode → 原始中文
const origAttr = new WeakMap();   // Element → Map(attr → 原始中文)
let writing = false;

function lookup(src) {
  if (!src) return null;
  if (Object.prototype.hasOwnProperty.call(EN, src)) return EN[src];
  /* 布局模板 title：描述 +「（按柜身尺寸自适应，可撤销）」后缀 */
  const SUF = '（按柜身尺寸自适应，可撤销）';
  if (src.endsWith(SUF)) {
    const base = EN[src.slice(0, -SUF.length)];
    if (base) return base + ' (auto-fit, undoable)';
  }
  if (src.startsWith('窗洞 · ')) return 'Window · ' + src.slice(5);
  if (src.startsWith('门洞 · ')) return 'Door · ' + src.slice(5);
  for (let i = 0; i < RULES.length; i++) {
    const m = RULES[i][0].exec(src);
    if (m) return RULES[i][1](m);
  }
  return null;
}

function skipped(el) {
  if (!el) return true;
  if (el.closest && el.closest(SKIP_SELECTOR)) return true;
  return false;
}

function doText(node) {
  const raw = node.nodeValue;
  if (!raw || !/[\u4e00-\u9fff]/.test(raw)) return;
  const parent = node.parentElement;
  if (skipped(parent)) return;
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(raw);
  const core = m[2].replace(/\s+/g, ' ').trim();
  if (!core) return;
  const tr = lookup(core);
  if (!tr) return;
  origText.set(node, raw);
  const next = m[1] + tr + m[3];
  if (next === raw) return;
  writing = true;
  node.nodeValue = next;
  writing = false;
}

function doAttrs(el) {
  if (!el || el.nodeType !== 1 || skipped(el)) return;
  for (const a of ATTRS) {
    const v = el.getAttribute && el.getAttribute(a);
    if (!v || !/[\u4e00-\u9fff]/.test(v)) continue;
    const core = v.replace(/\s+/g, ' ').trim();
    const tr = lookup(core);
    if (!tr) continue;
    let map = origAttr.get(el);
    if (!map) { map = new Map(); origAttr.set(el, map); }
    if (!map.has(a)) map.set(a, v);
    if (el.getAttribute(a) !== tr) {
      writing = true;
      el.setAttribute(a, tr);
      writing = false;
    }
  }
}

function walk(root, en) {
  if (!root) return;
  if (root.nodeType === 3) { if (en) doText(root); return; }
  if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
  if (root.nodeType === 1 && skipped(root)) return;
  if (root.nodeType === 1) doAttrs(root);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let n;
  while ((n = w.nextNode())) {
    if (n.nodeType === 1) {
      if (skipped(n)) { /* 子树内的文本仍在遍历里，但 doText 会按 parent 再判断 */ }
      doAttrs(n);
    } else if (n.nodeType === 3) {
      doText(n);
    }
  }
}

function restoreAll() {
  /* 还原所有记录过的文本 / 属性 */
  walkRestore(document.body);
}

function walkRestore(root) {
  if (!root) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let n = root;
  if (n.nodeType === 3 && origText.has(n)) {
    writing = true; n.nodeValue = origText.get(n); writing = false;
  }
  if (n.nodeType === 1) {
    const map = origAttr.get(n);
    if (map) map.forEach((v, a) => { writing = true; n.setAttribute(a, v); writing = false; });
  }
  while ((n = w.nextNode())) {
    if (n.nodeType === 3 && origText.has(n)) {
      writing = true; n.nodeValue = origText.get(n); writing = false;
    } else if (n.nodeType === 1) {
      const map = origAttr.get(n);
      if (map) map.forEach((v, a) => { writing = true; n.setAttribute(a, v); writing = false; });
    }
  }
}

const TITLES = {
  zh: null,
  en: 'CabiCube · Custom Cabinet Designer',
};

function applyDoc(en) {
  const html = document.documentElement;
  if (html) html.setAttribute('lang', en ? 'en' : 'zh-CN');
  const t = document.title || '';
  if (en) {
    if (/离线版/.test(t)) document.title = 'Offline · CabiCube · Custom Cabinet Designer';
    else document.title = 'CabiCube · Custom Cabinet Designer';
  } else if (document.title === TITLES.en || document.title === 'Offline · CabiCube · Custom Cabinet Designer') {
    document.title = /^Offline/.test(document.title) || /离线版/.test(t)
      ? '离线版 · 柜立方 CabiCube · 定制柜效果设计'
      : '柜立方 CabiCube · 定制柜效果设计';
  }
}

export function translateNow() {
  const en = prefs.lang === 'en';
  applyDoc(en);
  if (!en) { restoreAll(); return; }
  walk(document.body, true);
}

export function initI18n() {
  if (started) return;
  started = true;
  if (typeof document === 'undefined') return;
  translateNow();
  observer = new MutationObserver((list) => {
    if (writing) return;
    const en = prefs.lang === 'en';
    if (!en) return;
    for (const rec of list) {
      if (rec.type === 'childList') {
        rec.addedNodes.forEach((n) => walk(n, true));
      } else if (rec.type === 'characterData') {
        doText(rec.target);
      } else if (rec.type === 'attributes') {
        doAttrs(rec.target);
      }
    }
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  watch(() => prefs.lang, () => translateNow());
}
