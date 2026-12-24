// Builds a "double-click" preview into dist-preview/: classic scripts, relative paths, no CSP.
// For looking at the shop on your computer only. For the real site use the normal build (dist/).
import { build } from 'vite';
import { writeFileSync, rmSync, mkdirSync, copyFileSync } from 'node:fs';
rmSync('dist-preview', { recursive: true, force: true });
mkdirSync('dist-preview', { recursive: true });
for (const [name, entry] of [['store', 'src/store.js'], ['admin', 'src/admin.js']]) {
  await build({
    configFile: false, logLevel: 'warn', base: './',
    build: {
      outDir: 'dist-preview', emptyOutDir: false, cssCodeSplit: false,
      lib: { entry, name: `App_${name}`, formats: ['iife'], fileName: () => `${name}.js`, cssFileName: name },
    },
    define: { 'process.env.NODE_ENV': '"production"' },
  });
}
const page = (title, js, css, extra = '') => `<!doctype html>
<html lang="ka"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title}</title>${extra}
<link rel="stylesheet" href="./style.css"><link rel="stylesheet" href="./styles.css"></head>
<body><div id="app"></div><script src="./${js}.js"></script></body></html>`;
copyFileSync('src/styles.css', 'dist-preview/styles.css');
writeFileSync('dist-preview/index.html', page('მაღაზია', 'store', 'store'));
writeFileSync('dist-preview/admin.html', page('ადმინი', 'admin', 'admin', '<meta name="robots" content="noindex">'));
console.log('dist-preview ready');
