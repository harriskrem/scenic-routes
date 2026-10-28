import { defineConfig, loadEnv } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    root: 'frontend',
    plugins: [vue()],
    build: { outDir: '../dist', emptyOutDir: true },
    server: {
      port: 5173,
      strictPort: true,
      proxy: { '/api': env.API_PROXY_TARGET || 'http://127.0.0.1:8000' },
    },
    preview: { proxy: { '/api': env.API_PROXY_TARGET || 'http://127.0.0.1:8000' } },
  };
});
