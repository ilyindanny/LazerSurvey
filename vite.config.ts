import { createHash } from 'node:crypto';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import { swSource } from './tools/sw-source.ts';

/** Файлы из public/, которые тоже нужны без сети (в бандл Vite они не попадают). */
const PUBLIC_FILES = ['manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];

/** Кладёт в сборку sw.js со списком всех файлов и версией: новая сборка — новый кэш. */
function precache(): Plugin {
  return {
    name: 'laser-survey-precache',
    apply: 'build',
    generateBundle(_o, bundle) {
      const files = [...new Set(['./', 'index.html', ...Object.keys(bundle), ...PUBLIC_FILES])].sort();
      const hash = createHash('sha256');
      for (const k of Object.keys(bundle).sort()) {
        const item = bundle[k]!;
        hash.update(k);
        hash.update(item.type === 'chunk' ? item.code : (item.source as string | Uint8Array));
      }
      const version = hash.digest('hex').slice(0, 12);
      const source = swSource(version, files);
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig({
  base: './',
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
  // legacy/ и lab/ — не часть приложения: не сканировать их на зависимости
  optimizeDeps: { entries: ['index.html'] },
  plugins: [precache()],
});
