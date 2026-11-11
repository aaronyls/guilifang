import { createApp } from 'vue';
import { createPinia } from 'pinia';
import ElementPlus from 'element-plus';
import zhCn from 'element-plus/es/locale/lang/zh-cn';
import 'element-plus/dist/index.css';
import 'element-plus/theme-chalk/dark/css-vars.css';
import * as ElementPlusIconsVue from '@element-plus/icons-vue';

import App from './App.vue';
import './styles/tokens.css';
import './styles/global.css';

const app = createApp(App);

app.use(createPinia());
app.use(ElementPlus, { locale: zhCn });

for (const [key, component] of Object.entries(ElementPlusIconsVue)) {
  app.component(key, component);
}

app.mount('#app');

/* 启动遮罩收尾：Vue 已挂载 → 工作台可以操作了。
   3D 引擎和 GLB 模型仍是按需加载，不在这里等它们。
   boot 自带最小展示时长，避免快设备上遮罩一闪而过。 */
const boot = window.__GLF_BOOT;
if (boot) {
  boot.step(88, '正在渲染工作台…');
  requestAnimationFrame(() => requestAnimationFrame(() => boot.ready()));
}
