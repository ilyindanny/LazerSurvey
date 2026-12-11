import { defineConfig } from 'vite';

export default defineConfig({
  server: { host: true, port: 5173 },
  // legacy/ и lab/ — не часть приложения: не сканировать их на зависимости
  optimizeDeps: { entries: ['index.html'] },
});
