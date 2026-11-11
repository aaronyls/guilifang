/* ================= 材质库（接近真实贴图） ================= */
export const MATERIALS = {
  cream:  { name: '奶油白', render: 'solid',  color: '#f5eddd' },
  oak:    { name: '橡木',   render: 'wood',   base: '#d9b98a', grain: '#c3a16e' },
  walnut: { name: '胡桃木', render: 'wood',   base: '#7d5a3f', grain: '#63432e' },
  grey:   { name: '浅灰',   render: 'solid',  color: '#e8e8ec' },
  dark:   { name: '炭灰',   render: 'solid',  color: '#4b4b55' },
  glass:  { name: '玻璃',   render: 'glass',  color: 'rgba(180,200,220,0.26)' },
  grille: { name: '格栅',   render: 'grille', base: '#d9b98a' },
  slate:  { name: '岩板',   render: 'stone',  base: '#e7e4de', grain: '#b8b3aa' },
  fabric: { name: '布纹',   render: 'fabric', base: '#cdbfa8', grain: '#b8a88f' },
  metal:  { name: '金属拉丝', render: 'metal', base: '#c8ccd2', grain: '#9aa0a8' },
  mirror: { name: '镜面',   render: 'glass',  color: 'rgba(190,210,225,0.4)' },
};

export const MATERIAL_KEYS = Object.keys(MATERIALS);
