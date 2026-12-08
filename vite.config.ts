import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const PDFJS_ASSET_DIRS = ['wasm', 'cmaps', 'iccs', 'standard_fonts'] as const;

function mimeTypeFor(filePath: string): string {
  if (filePath.endsWith('.wasm')) return 'application/wasm';
  if (filePath.endsWith('.js') || filePath.endsWith('.mjs')) {
    return 'application/javascript; charset=utf-8';
  }
  return 'application/octet-stream';
}

function pdfjsAssetsPlugin(): Plugin {
  const pkgRoot = path.resolve(process.cwd(), 'node_modules/pdfjs-dist');

  return {
    name: 'pdfjs-assets',
    configureServer(server) {
      server.middlewares.use('/pdfjs', (req, res, next) => {
        const cleanUrl = (req.url ?? '').split('?')[0].replace(/^\/+/, '');
        const [dirName, ...rest] = cleanUrl.split('/');
        if (
          !dirName ||
          !PDFJS_ASSET_DIRS.includes(dirName as (typeof PDFJS_ASSET_DIRS)[number]) ||
          rest.length === 0
        ) {
          next();
          return;
        }
        const target = path.resolve(pkgRoot, dirName, rest.join('/'));
        const allowedBase = path.resolve(pkgRoot, dirName);
        if (!target.startsWith(allowedBase + path.sep) || !fs.existsSync(target)) {
          next();
          return;
        }
        res.setHeader('Content-Type', mimeTypeFor(target));
        fs.createReadStream(target).pipe(res);
      });
    },
    generateBundle() {
      for (const dirName of PDFJS_ASSET_DIRS) {
        const dirPath = path.join(pkgRoot, dirName);
        if (!fs.existsSync(dirPath)) {
          continue;
        }
        for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
          if (!entry.isFile()) {
            continue;
          }
          const fullPath = path.join(dirPath, entry.name);
          this.emitFile({
            type: 'asset',
            fileName: `pdfjs/${dirName}/${entry.name}`,
            source: fs.readFileSync(fullPath),
          });
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), pdfjsAssetsPlugin()],
  server: {
    allowedHosts: ['.trycloudflare.com', '.ngrok-free.app', 'notes.sdedev.io'],
  },
});
