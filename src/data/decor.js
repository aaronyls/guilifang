/* =============================================================
 * 预置模块 · 装饰物品库
 *
 * 柜体只能表达「空间」，方案能不能打动人靠的是陈设。这里按 Tab 分组
 * 收录可以直接拖进柜子里的物品：电器、花艺、书籍、游戏、插座，
 * 再补上厨具、收纳、灯具、摆件 —— 这五类是现场最容易漏、也最能
 * 体现「有人住」的细节。
 *
 * 每个物品只描述「真实尺寸 + 一个 100×100 的剪影图标」：
 *   - 2D 立面：把图标按真实比例缩放贴进柜身，和柜体同一套 mm 坐标系
 *   - 3D：按 shape 用基本体拼（box / cyl / sphere / flat / tv）
 * 图标统一用 viewBox="0 0 100 100" 的字符串，面板卡片和画布共用一份，
 * 避免「面板好看、画布不像」的两套美术。
 * ============================================================= */

/* Tab 顺序：柜体永远第一个（它是主入口），装饰按「体积大 → 小」排 */
export const DECOR_TABS = [
  { id: 'cabinet', name: '柜体' },
  { id: 'appliance', name: '电器' },
  { id: 'floral', name: '花艺' },
  { id: 'book', name: '书籍' },
  { id: 'game', name: '游戏' },
  { id: 'outlet', name: '插座' },
  { id: 'kitchen', name: '厨具' },
  { id: 'storage', name: '收纳' },
  { id: 'light', name: '灯具' },
  { id: 'deco', name: '摆件' },
];

/* ---------- 图标片段（0..100 坐标系，笔画宽度按比例给，缩小时不会糊成一团） ---------- */

const I = {
  /* 电器 */
  tv: '<rect x="6" y="18" width="88" height="58" rx="3" fill="#33383f" stroke="#1e2227" stroke-width="3"/><rect x="11" y="23" width="78" height="48" rx="2" fill="#4a5563"/><path d="M11 60 L35 40 L52 55 L70 32 L89 50 L89 71 L11 71 Z" fill="#7fa6c9" opacity=".55"/><rect x="44" y="76" width="12" height="10" fill="#2a2f36"/><rect x="30" y="86" width="40" height="5" rx="2" fill="#2a2f36"/>',
  monitor: '<rect x="14" y="20" width="72" height="48" rx="3" fill="#2f343b" stroke="#1e2227" stroke-width="3"/><rect x="19" y="25" width="62" height="38" fill="#5b7fa6"/><rect x="44" y="68" width="12" height="14" fill="#3a4048"/><rect x="28" y="82" width="44" height="6" rx="2" fill="#3a4048"/>',
  fridge: '<rect x="18" y="8" width="64" height="86" rx="4" fill="#e9edf2" stroke="#b9c2cc" stroke-width="3"/><line x1="18" y1="40" x2="82" y2="40" stroke="#b9c2cc" stroke-width="3"/><rect x="72" y="20" width="4" height="14" rx="2" fill="#8f9aa6"/><rect x="72" y="48" width="4" height="20" rx="2" fill="#8f9aa6"/>',
  microwave: '<rect x="8" y="26" width="84" height="50" rx="3" fill="#dfe4ea" stroke="#a9b3bf" stroke-width="3"/><rect x="14" y="32" width="58" height="38" rx="2" fill="#3c424a"/><circle cx="68" cy="51" r="3" fill="#a9b3bf"/><circle cx="68" cy="63" r="3" fill="#a9b3bf"/><rect x="76" y="32" width="10" height="38" rx="2" fill="#c6ced8"/>',
  oven: '<rect x="10" y="18" width="80" height="66" rx="3" fill="#4b5158" stroke="#2b3036" stroke-width="3"/><rect x="17" y="26" width="66" height="30" rx="2" fill="#2b3036"/><line x1="17" y1="66" x2="83" y2="66" stroke="#8f9aa6" stroke-width="3"/><circle cx="28" cy="74" r="4" fill="#c9d1da"/><circle cx="44" cy="74" r="4" fill="#c9d1da"/>',
  coffee: '<path d="M22 26 h44 v22 a22 22 0 0 1 -44 0 Z" fill="#3c424a"/><path d="M66 32 h10 a9 9 0 0 1 0 18 h-10" fill="none" stroke="#3c424a" stroke-width="5"/><rect x="16" y="20" width="56" height="8" rx="3" fill="#8f9aa6"/><rect x="30" y="62" width="28" height="6" rx="3" fill="#8f9aa6"/>',
  speaker: '<rect x="28" y="10" width="44" height="80" rx="4" fill="#3a3f46" stroke="#23272c" stroke-width="3"/><circle cx="50" cy="38" r="15" fill="#585f68"/><circle cx="50" cy="38" r="6" fill="#2a2e33"/><circle cx="50" cy="70" r="9" fill="#585f68"/>',
  kettle: '<path d="M28 34 h34 v26 a17 17 0 0 1 -34 0 Z" fill="#c9d1da" stroke="#9aa5b1" stroke-width="3"/><path d="M62 40 q12 4 12 14 q0 6 -6 8" fill="none" stroke="#9aa5b1" stroke-width="5"/><rect x="32" y="26" width="26" height="8" rx="3" fill="#8f9aa6"/>',
  riceCooker: '<rect x="18" y="34" width="64" height="44" rx="10" fill="#eef1f5" stroke="#b3bcc7" stroke-width="3"/><rect x="16" y="26" width="68" height="12" rx="5" fill="#cfd6df"/><circle cx="50" cy="56" r="6" fill="#8f9aa6"/>',

  /* 花艺 */
  vase: '<path d="M36 40 q-6 34 14 44 q20 -10 14 -44 Z" fill="#c8b39a" stroke="#a08a72" stroke-width="3"/><rect x="34" y="34" width="32" height="8" rx="4" fill="#a08a72"/><path d="M50 34 V12 M50 22 q-14 -4 -18 -14 M50 26 q14 -2 18 -12" fill="none" stroke="#6f9a5e" stroke-width="4" stroke-linecap="round"/><circle cx="30" cy="12" r="7" fill="#e08a9a"/><circle cx="68" cy="16" r="6" fill="#e8b76a"/>',
  bouquet: '<path d="M38 46 L50 30 L62 46 Z" fill="#dfe8ee" opacity=".7"/><circle cx="50" cy="26" r="13" fill="#e08a9a"/><circle cx="34" cy="34" r="10" fill="#efc46f"/><circle cx="66" cy="34" r="10" fill="#c98fb0"/><path d="M50 40 V86 M34 44 L44 82 M66 44 L56 82" fill="none" stroke="#6f9a5e" stroke-width="4" stroke-linecap="round"/><path d="M40 60 q-10 -6 -14 4 q10 6 14 -4 Z" fill="#7fae6a"/>',
  plant: '<path d="M34 54 h32 l-5 34 h-22 Z" fill="#b98f6e" stroke="#95704f" stroke-width="3"/><path d="M50 54 V18" stroke="#5d8a4e" stroke-width="4"/><path d="M50 34 q-18 -4 -22 -20 q18 -2 22 20 Z" fill="#6fa05c"/><path d="M50 26 q18 -6 22 -22 q-18 0 -22 22 Z" fill="#83b46c"/><path d="M50 44 q-16 0 -20 -12 q16 -2 20 12 Z" fill="#6fa05c"/>',
  succulent: '<path d="M32 52 h36 l-4 32 h-28 Z" fill="#d8c3a5" stroke="#b5a086" stroke-width="3"/><circle cx="50" cy="44" r="10" fill="#7fae6a"/><circle cx="36" cy="48" r="7" fill="#93c07d"/><circle cx="64" cy="48" r="7" fill="#93c07d"/><circle cx="50" cy="32" r="6" fill="#a8d091"/>',
  driedFlower: '<path d="M50 88 V38" stroke="#b08a5e" stroke-width="3"/><path d="M50 56 q-16 -2 -20 -16 M50 66 q16 -2 20 -16" fill="none" stroke="#b08a5e" stroke-width="3"/><ellipse cx="50" cy="28" rx="9" ry="16" fill="#d9b99a"/><ellipse cx="30" cy="34" rx="7" ry="13" fill="#cfa98a" transform="rotate(-20 30 34)"/><ellipse cx="70" cy="34" rx="7" ry="13" fill="#cfa98a" transform="rotate(20 70 34)"/>',

  /* 书籍 */
  bookRow: '<rect x="8" y="20" width="12" height="62" rx="2" fill="#c96f6f"/><rect x="21" y="16" width="10" height="66" rx="2" fill="#5f88b0"/><rect x="32" y="22" width="14" height="60" rx="2" fill="#e0b164"/><rect x="47" y="14" width="9" height="68" rx="2" fill="#7ba07a"/><rect x="57" y="24" width="12" height="58" rx="2" fill="#9d7bb0"/><rect x="70" y="18" width="10" height="64" rx="2" fill="#cf8f5f"/><rect x="81" y="26" width="11" height="56" rx="2" fill="#6f9aa8"/><path d="M8 82 h84" stroke="#8a8f98" stroke-width="3"/>',
  bookStack: '<rect x="14" y="62" width="72" height="14" rx="2" fill="#5f88b0"/><rect x="20" y="48" width="62" height="13" rx="2" fill="#e0b164"/><rect x="16" y="34" width="68" height="13" rx="2" fill="#c96f6f"/><rect x="26" y="20" width="50" height="13" rx="2" fill="#7ba07a"/>',
  magazine: '<rect x="22" y="24" width="56" height="66" rx="2" fill="#eef1f5" stroke="#b3bcc7" stroke-width="3"/><rect x="28" y="32" width="44" height="26" fill="#8fb0c9"/><path d="M28 70 h44 M28 78 h30" stroke="#c2cad3" stroke-width="3"/><path d="M30 24 L50 8 L70 24" fill="none" stroke="#b3bcc7" stroke-width="3"/>',
  photoFrame: '<rect x="18" y="12" width="64" height="76" rx="3" fill="#a98a63" stroke="#8a6f4d" stroke-width="3"/><rect x="26" y="20" width="48" height="52" fill="#dfe8ee"/><path d="M26 60 L42 44 L54 56 L64 46 L74 56 L74 72 L26 72 Z" fill="#8fb0c9"/><circle cx="62" cy="32" r="5" fill="#efc46f"/>',

  /* 游戏 */
  console: '<rect x="12" y="34" width="76" height="34" rx="6" fill="#3a3f46" stroke="#23272c" stroke-width="3"/><circle cx="30" cy="51" r="7" fill="#585f68"/><rect x="52" y="44" width="26" height="4" rx="2" fill="#8f9aa6"/><rect x="52" y="54" width="18" height="4" rx="2" fill="#8f9aa6"/><rect x="24" y="70" width="52" height="6" rx="3" fill="#2a2e33"/>',
  controller: '<path d="M20 40 q10 -8 22 -2 h16 q12 -6 22 2 q10 14 4 30 q-4 10 -14 6 l-12 -10 h-20 l-12 10 q-10 4 -14 -6 q-6 -16 8 -30 Z" fill="#3a3f46" stroke="#23272c" stroke-width="3"/><circle cx="34" cy="52" r="5" fill="#585f68"/><circle cx="64" cy="50" r="4" fill="#c96f6f"/><circle cx="74" cy="58" r="4" fill="#5f88b0"/>',
  handheld: '<rect x="16" y="30" width="68" height="40" rx="5" fill="#5f88b0" stroke="#456a90" stroke-width="3"/><rect x="24" y="36" width="40" height="28" rx="2" fill="#cfe0ee"/><circle cx="72" cy="44" r="4" fill="#eef1f5"/><circle cx="72" cy="56" r="4" fill="#eef1f5"/>',
  vrHeadset: '<path d="M14 40 h72 a8 8 0 0 1 8 8 v14 a8 8 0 0 1 -8 8 h-18 l-8 -8 h-16 l-8 8 h-22 a8 8 0 0 1 -8 -8 v-14 a8 8 0 0 1 8 -8 Z" fill="#2f343b" stroke="#1e2227" stroke-width="3"/><rect x="24" y="46" width="20" height="16" rx="4" fill="#5b7fa6"/><rect x="56" y="46" width="20" height="16" rx="4" fill="#5b7fa6"/>',
  arcade: '<rect x="20" y="14" width="60" height="72" rx="4" fill="#4b5158" stroke="#2b3036" stroke-width="3"/><rect x="27" y="22" width="46" height="28" rx="2" fill="#5b7fa6"/><circle cx="36" cy="60" r="5" fill="#c96f6f"/><circle cx="50" cy="60" r="5" fill="#efc46f"/><circle cx="64" cy="60" r="5" fill="#7ba07a"/><rect x="30" y="70" width="40" height="6" rx="2" fill="#8f9aa6"/>',

  /* 插座 */
  socket5: '<rect x="16" y="16" width="68" height="68" rx="8" fill="#f2f4f7" stroke="#b9c2cc" stroke-width="4"/><circle cx="50" cy="34" r="4" fill="#5a626d"/><circle cx="62" cy="34" r="4" fill="#5a626d"/><rect x="42" y="60" width="5" height="10" rx="2" fill="#5a626d"/><rect x="54" y="60" width="5" height="10" rx="2" fill="#5a626d"/><circle cx="50" cy="52" r="3" fill="#8f9aa6"/>',
  socketMulti: '<rect x="4" y="28" width="92" height="44" rx="6" fill="#eef1f5" stroke="#b9c2cc" stroke-width="4"/><rect x="12" y="38" width="20" height="24" rx="3" fill="#cfd6df"/><rect x="40" y="38" width="20" height="24" rx="3" fill="#cfd6df"/><rect x="68" y="38" width="20" height="24" rx="3" fill="#cfd6df"/>',
  switchPanel: '<rect x="16" y="16" width="68" height="68" rx="6" fill="#f2f4f7" stroke="#b9c2cc" stroke-width="4"/><rect x="30" y="30" width="16" height="34" rx="3" fill="#dde3ea" stroke="#a9b3bf" stroke-width="2"/><rect x="54" y="30" width="16" height="34" rx="3" fill="#dde3ea" stroke="#a9b3bf" stroke-width="2"/>',
  usbSocket: '<rect x="16" y="16" width="68" height="68" rx="8" fill="#f2f4f7" stroke="#b9c2cc" stroke-width="4"/><rect x="36" y="26" width="28" height="10" rx="2" fill="#5a626d"/><circle cx="50" cy="56" r="6" fill="#8f9aa6"/><circle cx="50" cy="72" r="5" fill="#5a626d"/>',
  floorSocket: '<rect x="14" y="30" width="72" height="40" rx="4" fill="#dfe4ea" stroke="#a9b3bf" stroke-width="4"/><rect x="30" y="40" width="16" height="20" rx="2" fill="#cfd6df"/><rect x="54" y="40" width="16" height="20" rx="2" fill="#cfd6df"/>',

  /* 厨具 */
  potSet: '<ellipse cx="50" cy="66" rx="30" ry="10" fill="#8f9aa6"/><path d="M20 44 h60 v14 a30 12 0 0 1 -60 0 Z" fill="#b3bcc7" stroke="#8f9aa6" stroke-width="3"/><rect x="14" y="36" width="72" height="10" rx="5" fill="#c9d1da" stroke="#8f9aa6" stroke-width="3"/><rect x="44" y="20" width="12" height="14" rx="4" fill="#5a626d"/>',
  dishRack: '<rect x="12" y="52" width="76" height="10" rx="3" fill="#b3bcc7"/><rect x="18" y="62" width="64" height="20" rx="3" fill="#cfd6df" stroke="#a9b3bf" stroke-width="2"/><circle cx="34" cy="40" r="13" fill="#eef1f5" stroke="#b9c2cc" stroke-width="3"/><circle cx="58" cy="40" r="13" fill="#eef1f5" stroke="#b9c2cc" stroke-width="3"/><ellipse cx="76" cy="44" rx="8" ry="9" fill="#dfe8ee" stroke="#b9c2cc" stroke-width="3"/>',
  cutlery: '<ellipse cx="50" cy="46" rx="16" ry="6" fill="#c9d1da"/><rect x="34" y="46" width="32" height="36" rx="5" fill="#dfe4ea" stroke="#a9b3bf" stroke-width="3"/><path d="M42 44 V18 M50 44 V14 M58 44 V18" stroke="#8f9aa6" stroke-width="4" stroke-linecap="round"/>',
  spiceRack: '<rect x="8" y="56" width="84" height="10" rx="3" fill="#b98f6e"/><rect x="14" y="30" width="12" height="26" rx="2" fill="#c96f6f"/><rect x="30" y="34" width="12" height="22" rx="2" fill="#e0b164"/><rect x="46" y="28" width="12" height="28" rx="2" fill="#7ba07a"/><rect x="62" y="32" width="12" height="24" rx="2" fill="#5f88b0"/><rect x="78" y="36" width="10" height="20" rx="2" fill="#9d7bb0"/>',
  wineRack: '<rect x="12" y="14" width="76" height="72" rx="3" fill="none" stroke="#a98a63" stroke-width="4"/><path d="M12 38 h76 M12 62 h76 M38 14 v72 M62 14 v72" stroke="#a98a63" stroke-width="3"/><path d="M22 24 h10 v10 h-10 Z M46 48 h10 v10 h-10 Z M70 70 h10 v10 h-10 Z" fill="#7a5d3f"/>',

  /* 收纳 */
  basket: '<path d="M18 36 h64 l-8 48 h-48 Z" fill="#c9a97b" stroke="#a8895e" stroke-width="3"/><path d="M24 36 q26 -16 52 0" fill="none" stroke="#a8895e" stroke-width="4"/><path d="M32 44 v32 M44 44 v32 M56 44 v32 M68 44 v32" stroke="#b99a6e" stroke-width="2.5"/>',
  box: '<rect x="16" y="34" width="68" height="48" rx="4" fill="#dfe4ea" stroke="#a9b3bf" stroke-width="3"/><rect x="12" y="26" width="76" height="14" rx="4" fill="#eef1f5" stroke="#a9b3bf" stroke-width="3"/><rect x="42" y="56" width="16" height="6" rx="3" fill="#8f9aa6"/>',
  tray: '<rect x="10" y="40" width="80" height="22" rx="6" fill="#dfe4ea" stroke="#a9b3bf" stroke-width="3"/><rect x="22" y="34" width="18" height="14" rx="3" fill="#c9d1da"/><rect x="44" y="30" width="16" height="18" rx="3" fill="#e0b164"/>',
  laundryBin: '<path d="M20 30 h60 l-6 56 h-48 Z" fill="#eef1f5" stroke="#b9c2cc" stroke-width="3"/><path d="M18 30 q32 -14 64 0" fill="none" stroke="#b9c2cc" stroke-width="4"/><path d="M32 44 v34" stroke="#dde3ea" stroke-width="3"/><path d="M50 44 v34" stroke="#dde3ea" stroke-width="3"/>',
  shoeRow: '<path d="M10 62 h22 l10 -10 h8 l4 6 h6 l6 -4 h10 v18 h-66 Z" fill="#8f9aa6"/><path d="M6 76 h88 v6 H6 Z" fill="#b98f6e"/><path d="M46 62 h20 l4 -10 h8 l6 8 v8 h-38 Z" fill="#a9b3bf"/>',

  /* 灯具 */
  tableLamp: '<path d="M34 44 h32 l-6 -24 h-20 Z" fill="#efd9a8" stroke="#d4b878" stroke-width="3"/><rect x="47" y="44" width="6" height="30" fill="#8f9aa6"/><ellipse cx="50" cy="78" rx="18" ry="5" fill="#b3bcc7"/>',
  pendant: '<path d="M50 6 v18" stroke="#8f9aa6" stroke-width="3"/><path d="M28 52 q22 -28 44 0 Z" fill="#c9d1da" stroke="#a9b3bf" stroke-width="3"/><circle cx="50" cy="56" r="6" fill="#efd9a8"/>',
  stripLight: '<rect x="4" y="44" width="92" height="12" rx="6" fill="#efd9a8" stroke="#d4b878" stroke-width="3"/><rect x="4" y="56" width="92" height="8" rx="4" fill="#dfe4ea"/><circle cx="20" cy="50" r="3" fill="#fff6dd"/><circle cx="50" cy="50" r="3" fill="#fff6dd"/><circle cx="80" cy="50" r="3" fill="#fff6dd"/>',
  nightLight: '<rect x="30" y="34" width="40" height="34" rx="6" fill="#f2f4f7" stroke="#b9c2cc" stroke-width="3"/><circle cx="50" cy="51" r="8" fill="#efd9a8"/><rect x="42" y="68" width="16" height="14" rx="3" fill="#8f9aa6"/>',
  spotLight: '<circle cx="50" cy="40" r="20" fill="#4b5158"/><circle cx="50" cy="40" r="10" fill="#efd9a8"/><path d="M50 60 v24" stroke="#8f9aa6" stroke-width="4"/><ellipse cx="50" cy="86" rx="14" ry="4" fill="#dfe4ea"/>',

  /* 摆件 */
  sculpture: '<path d="M44 84 q-14 -18 -2 -30 q8 -8 2 -18 q-4 -8 6 -14 q10 6 6 14 q-6 10 2 18 q12 12 -2 30 Z" fill="#c9b39a" stroke="#a08a72" stroke-width="3"/><ellipse cx="50" cy="88" rx="20" ry="5" fill="#a08a72"/>',
  candle: '<rect x="36" y="40" width="28" height="44" rx="4" fill="#f2e6d6" stroke="#d8c3a5" stroke-width="3"/><path d="M50 40 V22" stroke="#8f9aa6" stroke-width="3"/><path d="M50 22 q-6 -8 0 -14 q6 6 0 14 Z" fill="#efc46f"/>',
  clock: '<circle cx="50" cy="50" r="34" fill="#f2f4f7" stroke="#a9b3bf" stroke-width="4"/><circle cx="50" cy="50" r="28" fill="#fbfcfd"/><path d="M50 50 V32 M50 50 L66 58" stroke="#5a626d" stroke-width="4" stroke-linecap="round"/><circle cx="50" cy="50" r="3" fill="#5a626d"/>',
  mirror: '<ellipse cx="50" cy="46" rx="34" ry="40" fill="#dfe8ee" stroke="#a98a63" stroke-width="5"/><path d="M32 34 q10 -12 24 -6" fill="none" stroke="#fff" stroke-width="4" opacity=".7"/>',
  fruitBowl: '<path d="M16 52 h68 q-6 30 -34 30 q-28 0 -34 -30 Z" fill="#eef1f5" stroke="#b9c2cc" stroke-width="3"/><circle cx="34" cy="46" r="9" fill="#e08a6a"/><circle cx="52" cy="42" r="10" fill="#e8b76a"/><circle cx="68" cy="47" r="8" fill="#7ba07a"/>',
  toyCar: '<path d="M8 60 h84 v14 H8 Z" fill="#5f88b0"/><path d="M26 60 l10 -14 h28 l12 14 Z" fill="#7ba6c9"/><circle cx="28" cy="76" r="9" fill="#3a3f46"/><circle cx="72" cy="76" r="9" fill="#3a3f46"/><rect x="14" y="54" width="12" height="6" rx="3" fill="#efc46f"/>',

  /* v2.4 P2/P3 新增品类：与 modelSources.json 的 kind 一一对应 */
  teapot: '<path d="M24 42 h44 v20 a22 22 0 0 1 -44 0 Z" fill="#e3e7ec" stroke="#a9b3bf" stroke-width="3"/><path d="M68 46 q14 6 12 18 q-2 6 -8 8" fill="none" stroke="#a9b3bf" stroke-width="5"/><path d="M24 48 q-14 2 -12 14 q2 8 10 8" fill="none" stroke="#a9b3bf" stroke-width="5"/><rect x="30" y="34" width="32" height="9" rx="4" fill="#c9d1da"/><circle cx="46" cy="30" r="5" fill="#8f9aa6"/>',
  spiceJar: '<rect x="14" y="36" width="20" height="46" rx="3" fill="#c96f6f"/><rect x="40" y="30" width="20" height="52" rx="3" fill="#e0b164"/><rect x="66" y="38" width="20" height="44" rx="3" fill="#7ba07a"/><rect x="16" y="28" width="16" height="8" rx="2" fill="#8f9aa6"/><rect x="42" y="22" width="16" height="8" rx="2" fill="#8f9aa6"/><rect x="68" y="30" width="16" height="8" rx="2" fill="#8f9aa6"/>',
  plantSmall: '<path d="M34 58 h32 l-5 30 h-22 Z" fill="#c9a97b" stroke="#a8895e" stroke-width="3"/><path d="M50 58 V26" stroke="#5d8a4e" stroke-width="4"/><path d="M50 44 q-14 -2 -18 -16 q14 -2 18 16 Z" fill="#7fae6a"/><path d="M50 36 q14 -4 18 -18 q-14 0 -18 18 Z" fill="#93c07d"/>',
  plantTall: '<path d="M36 66 h28 l-4 26 h-20 Z" fill="#b98f6e" stroke="#95704f" stroke-width="3"/><path d="M50 66 V10" stroke="#5d8a4e" stroke-width="4"/><path d="M50 40 q-20 -4 -24 -22 q20 -2 24 22 Z" fill="#6fa05c"/><path d="M50 28 q20 -6 24 -24 q-20 0 -24 24 Z" fill="#83b46c"/><path d="M50 54 q-16 0 -20 -14 q16 -2 20 14 Z" fill="#7fae6a"/>',
  clayPot: '<path d="M28 40 h44 l-7 46 h-30 Z" fill="#c98f6f" stroke="#a06a4d" stroke-width="3"/><rect x="24" y="34" width="52" height="9" rx="3" fill="#dcaa88"/><path d="M50 34 V18 M50 26 q-12 -2 -14 -10 M50 24 q12 -2 14 -10" fill="none" stroke="#7fae6a" stroke-width="3"/>',
  brassVase: '<path d="M40 26 h20 l-3 16 q10 14 6 34 q-4 12 -13 12 q-9 0 -13 -12 q-4 -20 6 -34 Z" fill="#b7791f" stroke="#8a5a00" stroke-width="3"/><rect x="38" y="22" width="24" height="6" rx="2" fill="#d6a63c"/>',
  ceramicJar: '<path d="M30 40 q-6 34 20 44 q26 -10 20 -44 Z" fill="#dfe8ee" stroke="#a9b3bf" stroke-width="3"/><rect x="28" y="34" width="44" height="9" rx="4" fill="#c9d1da"/><path d="M40 58 q10 6 20 0" fill="none" stroke="#a9b3bf" stroke-width="2"/>',
  wallLamp: '<rect x="12" y="20" width="10" height="60" rx="3" fill="#8f9aa6"/><path d="M22 34 h30 l10 24 h-50 Z" fill="#c9d1da" stroke="#8f9aa6" stroke-width="3"/><circle cx="42" cy="62" r="7" fill="#efd9a8"/>',
  ceilingLamp: '<rect x="44" y="6" width="12" height="18" fill="#8f9aa6"/><ellipse cx="50" cy="46" rx="38" ry="20" fill="#dfe4ea" stroke="#a9b3bf" stroke-width="3"/><ellipse cx="50" cy="56" rx="28" ry="8" fill="#efd9a8"/>',
  cagedLight: '<path d="M50 6 v16" stroke="#8f9aa6" stroke-width="3"/><path d="M24 32 h52 l-8 42 h-36 Z" fill="none" stroke="#4b5158" stroke-width="3"/><path d="M32 32 v42 M50 30 v46 M68 32 v42" stroke="#4b5158" stroke-width="2"/><circle cx="50" cy="56" r="9" fill="#efd9a8"/>',
  throwPillow: '<rect x="16" y="28" width="68" height="52" rx="12" fill="#c98f9f" stroke="#a86d7d" stroke-width="3"/><path d="M28 40 q22 14 44 0 M28 68 q22 -14 44 0" fill="none" stroke="#e8bcc6" stroke-width="3"/>',
  alarmClock: '<circle cx="50" cy="56" r="28" fill="#dfe4ea" stroke="#8f9aa6" stroke-width="4"/><circle cx="50" cy="56" r="22" fill="#fbfcfd"/><path d="M50 56 V42 M50 56 L62 62" stroke="#5a626d" stroke-width="4" stroke-linecap="round"/><path d="M26 30 q8 -12 16 -6 M74 30 q-8 -12 -16 -6" fill="none" stroke="#8f9aa6" stroke-width="5"/><path d="M38 84 h24" stroke="#8f9aa6" stroke-width="4"/>',
};

/* shape: box 方体 | cyl 圆柱 | sphere 球 | flat 薄板 | tv 屏幕 */
/* c1 主体色 / c2 次要色（3D 用） */
const D = (id, name, w, h, d, shape, c1, c2, icon) => ({ id, name, w, h, d, shape, c1, c2, icon });

export const DECOR_ITEMS = {
  appliance: [
    D('tv', '电视', 1200, 700, 70, 'tv', 0x33383f, 0x4a5563, I.tv),
    D('monitor', '显示器', 600, 380, 180, 'tv', 0x2f343b, 0x5b7fa6, I.monitor),
    D('fridge', '冰箱', 600, 1800, 650, 'box', 0xe9edf2, 0xb9c2cc, I.fridge),
    D('microwave', '微波炉', 500, 300, 350, 'box', 0xdfe4ea, 0x3c424a, I.microwave),
    D('oven', '烤箱', 600, 590, 550, 'box', 0x4b5158, 0x2b3036, I.oven),
    D('coffee', '咖啡机', 300, 380, 350, 'box', 0x3c424a, 0x8f9aa6, I.coffee),
    D('speaker', '音响', 180, 300, 200, 'box', 0x3a3f46, 0x585f68, I.speaker),
    D('kettle', '电热水壶', 200, 250, 180, 'cyl', 0xc9d1da, 0x9aa5b1, I.kettle),
    D('riceCooker', '电饭煲', 280, 250, 280, 'cyl', 0xeef1f5, 0xcfd6df, I.riceCooker),
    D('teapot', '茶壶', 240, 220, 180, 'cyl', 0xe3e7ec, 0xa9b3bf, I.teapot),
    D('spiceJar', '调料瓶组', 260, 220, 140, 'box', 0xc96f6f, 0xe0b164, I.spiceJar),
  ],
  floral: [
    D('plant', '绿植', 350, 600, 350, 'sphere', 0x6fa05c, 0xb98f6e, I.plant),
    D('bouquet', '花束', 250, 400, 250, 'sphere', 0xe08a9a, 0x6f9a5e, I.bouquet),
    D('vase', '花瓶', 200, 350, 200, 'cyl', 0xc8b39a, 0xa08a72, I.vase),
    D('driedFlower', '干花', 200, 450, 200, 'cyl', 0xd9b99a, 0xb08a5e, I.driedFlower),
    D('succulent', '多肉', 150, 180, 150, 'sphere', 0x7fae6a, 0xd8c3a5, I.succulent),
    D('plantSmall', '小盆栽', 200, 300, 200, 'sphere', 0x7fae6a, 0xc9a97b, I.plantSmall),
    D('plantTall', '高枝绿植', 400, 900, 400, 'sphere', 0x6fa05c, 0xb98f6e, I.plantTall),
    D('clayPot', '陶土花盆', 220, 240, 220, 'cyl', 0xc98f6f, 0xa06a4d, I.clayPot),
    D('brassVase', '铜花器', 180, 320, 180, 'cyl', 0xb7791f, 0x8a5a00, I.brassVase),
    D('ceramicJar', '陶瓷罐', 200, 280, 200, 'cyl', 0xdfe8ee, 0xa9b3bf, I.ceramicJar),
  ],
  book: [
    D('bookRow', '书架书列', 400, 280, 200, 'box', 0x5f88b0, 0xe0b164, I.bookRow),
    D('bookStack', '平放书堆', 260, 140, 200, 'box', 0xe0b164, 0xc96f6f, I.bookStack),
    D('magazine', '杂志架', 300, 350, 150, 'box', 0xeef1f5, 0x8fb0c9, I.magazine),
    D('photoFrame', '相框', 200, 250, 30, 'flat', 0xa98a63, 0xdfe8ee, I.photoFrame),
  ],
  game: [
    D('console', '游戏主机', 350, 90, 250, 'box', 0x3a3f46, 0x585f68, I.console),
    D('controller', '手柄', 160, 110, 60, 'box', 0x3a3f46, 0xc96f6f, I.controller),
    D('handheld', '掌机', 250, 100, 20, 'flat', 0x5f88b0, 0xcfe0ee, I.handheld),
    D('vrHeadset', 'VR 头显', 200, 120, 120, 'box', 0x2f343b, 0x5b7fa6, I.vrHeadset),
    D('arcade', '街机摆件', 400, 500, 350, 'box', 0x4b5158, 0x5b7fa6, I.arcade),
  ],
  outlet: [
    D('socket5', '五孔插座', 86, 86, 12, 'flat', 0xf2f4f7, 0xb9c2cc, I.socket5),
    D('socketMulti', '轨道插座', 600, 86, 12, 'flat', 0xeef1f5, 0xcfd6df, I.socketMulti),
    D('switchPanel', '开关面板', 86, 86, 10, 'flat', 0xf2f4f7, 0xb9c2cc, I.switchPanel),
    D('usbSocket', 'USB 插座', 86, 86, 12, 'flat', 0xf2f4f7, 0x5a626d, I.usbSocket),
    D('floorSocket', '地插', 120, 120, 10, 'flat', 0xdfe4ea, 0xa9b3bf, I.floorSocket),
  ],
  kitchen: [
    D('potSet', '锅具套装', 350, 250, 350, 'cyl', 0xb3bcc7, 0x8f9aa6, I.potSet),
    D('dishRack', '碗碟架', 400, 200, 300, 'box', 0xcfd6df, 0xb3bcc7, I.dishRack),
    D('cutlery', '餐具筒', 120, 180, 120, 'cyl', 0xdfe4ea, 0xa9b3bf, I.cutlery),
    D('spiceRack', '调料架', 300, 250, 150, 'box', 0xb98f6e, 0xe0b164, I.spiceRack),
    D('wineRack', '酒瓶架', 350, 300, 300, 'box', 0xa98a63, 0x7a5d3f, I.wineRack),
  ],
  storage: [
    D('basket', '收纳筐', 350, 250, 350, 'box', 0xc9a97b, 0xa8895e, I.basket),
    D('box', '收纳盒', 300, 200, 300, 'box', 0xdfe4ea, 0xa9b3bf, I.box),
    D('tray', '托盘', 300, 60, 200, 'box', 0xdfe4ea, 0xc9d1da, I.tray),
    D('laundryBin', '脏衣篮', 400, 600, 400, 'cyl', 0xeef1f5, 0xb9c2cc, I.laundryBin),
    D('shoeRow', '鞋履一排', 600, 150, 350, 'box', 0x8f9aa6, 0xb98f6e, I.shoeRow),
    D('throwPillow', '抱枕', 400, 120, 400, 'box', 0xc98f9f, 0xa86d7d, I.throwPillow),
  ],
  light: [
    D('tableLamp', '台灯', 250, 450, 250, 'cyl', 0xefd9a8, 0xd4b878, I.tableLamp),
    D('pendant', '吊灯', 300, 400, 300, 'sphere', 0xc9d1da, 0xefd9a8, I.pendant),
    D('stripLight', '灯带', 800, 30, 20, 'flat', 0xefd9a8, 0xdfe4ea, I.stripLight),
    D('nightLight', '小夜灯', 100, 120, 80, 'box', 0xf2f4f7, 0xefd9a8, I.nightLight),
    D('spotLight', '射灯', 90, 120, 90, 'cyl', 0x4b5158, 0xefd9a8, I.spotLight),
    D('wallLamp', '壁灯', 180, 260, 160, 'box', 0xc9d1da, 0x8f9aa6, I.wallLamp),
    D('ceilingLamp', '吸顶灯', 400, 180, 400, 'sphere', 0xdfe4ea, 0xefd9a8, I.ceilingLamp),
    D('cagedLight', '笼式吊灯', 260, 420, 260, 'sphere', 0x4b5158, 0xefd9a8, I.cagedLight),
  ],
  deco: [
    D('sculpture', '雕塑摆件', 200, 350, 200, 'cyl', 0xc9b39a, 0xa08a72, I.sculpture),
    D('candle', '香薰蜡烛', 120, 150, 120, 'cyl', 0xf2e6d6, 0xefc46f, I.candle),
    D('clock', '台钟', 200, 200, 80, 'cyl', 0xf2f4f7, 0x5a626d, I.clock),
    D('mirror', '装饰镜', 500, 800, 30, 'flat', 0xdfe8ee, 0xa98a63, I.mirror),
    D('fruitBowl', '果盘', 300, 150, 300, 'cyl', 0xeef1f5, 0xe08a6a, I.fruitBowl),
    D('toyCar', '车模', 250, 100, 100, 'box', 0x5f88b0, 0x3a3f46, I.toyCar),
    D('alarmClock', '闹钟', 140, 160, 90, 'cyl', 0xdfe4ea, 0x8f9aa6, I.alarmClock),
  ],
};

/* 扁平索引：拖拽只传 id，渲染时按 id 取回定义 */
export const DECOR_BY_ID = Object.keys(DECOR_ITEMS).reduce((acc, k) => {
  DECOR_ITEMS[k].forEach((it) => { acc[it.id] = { ...it, group: k }; });
  return acc;
}, {});

/* 面板里按 Tab 取列表；柜体 Tab 返回空（由 PRESETS 单独渲染） */
export function decorOf(groupId) {
  return DECOR_ITEMS[groupId] || [];
}

/* 图标包一层 svg（面板卡片用；画布直接内联片段做 transform 缩放） */
export function decorCardSvg(item) {
  return `<svg viewBox="0 0 100 100">${item.icon}</svg>`;
}
