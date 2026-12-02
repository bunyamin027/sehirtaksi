import { defineConfig } from 'vite';
import pkg from './package.json' with { type: 'json' };
import { createReadStream, existsSync, statSync } from 'node:fs';
import { join, normalize } from 'node:path';

// Geliştirmede indirilebilir şehir paketlerini (data/release/cities) sahte CDN olarak sun: /cdn/cities/...
const devCdn = {
  name: 'dev-city-cdn',
  configureServer(server: { middlewares: { use(p: string, f: (req: { url?: string }, res: any, next: () => void) => void): void } }) {
    const root = join(process.cwd(), 'data/release/cities');
    server.middlewares.use('/cdn/cities', (req, res, next) => {
      const f = normalize(join(root, decodeURIComponent((req.url ?? '/').split('?')[0])));
      if (!f.startsWith(root) || !existsSync(f) || !statSync(f).isFile()) return next();
      res.setHeader('Content-Type', f.endsWith('.json') ? 'application/json' : 'application/octet-stream');
      res.setHeader('Access-Control-Allow-Origin', '*');
      createReadStream(f).pipe(res);
    });
  },
};

export default defineConfig({
  base: './',
  plugins: [devCdn],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  build: { target: 'es2022' },
  worker: { format: 'es' },
  server: { host: true },
});
