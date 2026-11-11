import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  base: './',
  plugins: [vue()],
  server: {
    port: 5173,
    open: false,
    /* Windows：QA 跑方案包/导出会往 qa/（含 qa/ 根与 qa/dl/）写 png，构建写 dist；
       未忽略会命中文件锁（EBUSY）把 dev server 打挂。qa/ 不被业务代码 import，整体忽略安全。 */
    watch: {
      ignored: ['**/qa/**', '**/dist/**', '**/.git/**', '**/*.tmpdir/**', '**/*.tmp/**'],
    },
  },
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 1600,
  },
});
