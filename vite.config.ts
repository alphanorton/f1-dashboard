import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';

type ServerlessRes = ServerResponse & {
  status: (code: number) => ServerlessRes;
  json: (payload: unknown) => ServerlessRes;
  send: (body: string | Buffer) => ServerlessRes;
};

type ServerlessHandler = (req: IncomingMessage, res: ServerlessRes) => Promise<unknown> | unknown;

function adaptServerlessRes(res: ServerResponse): ServerlessRes {
  const sres = res as ServerlessRes;
  sres.status = (code: number) => {
    res.statusCode = code;
    return sres;
  };
  sres.json = (payload: unknown) => {
    if (!res.headersSent) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
    }
    res.end(JSON.stringify(payload));
    return sres;
  };
  sres.send = (body: string | Buffer) => {
    res.end(body);
    return sres;
  };
  return sres;
}

function liveApiDevPlugin(): Plugin {
  const routes: Record<string, string> = {
    '/api/live/session': path.resolve(__dirname, 'api/live/session.js'),
    '/api/live/stream': path.resolve(__dirname, 'api/live/stream.js'),
  };

  return {
    name: 'live-api-dev-middleware',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = req.url?.split('?')[0] ?? '';
        const modulePath = routes[pathname];
        if (!modulePath) return next();

        import(/* @vite-ignore */ pathToFileURL(modulePath).href)
          .then((mod: { default: ServerlessHandler }) => mod.default(req, adaptServerlessRes(res)))
          .catch(() => {
            if (!res.headersSent) {
              res.statusCode = 502;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
            }
            if (!res.writableEnded) {
              res.end(JSON.stringify({ error: 'Live API unavailable' }));
            }
          });
      });
    },
  };
}

const VALID_STATIC_ROUTES = new Set([
  '/',
  '/grand-prix',
  '/standings',
  '/drivers',
  '/teams',
  '/teams/legends',
  '/track-map',
  '/tyres',
  '/pit-stops',
  '/fastest-laps',
  '/telemetry',
  '/live',
  '/replay',
  '/settings',
]);

function loadVercelRouteMatchers(): {
  redirects: Map<string, string>;
  rewriteRegexes: RegExp[];
} {
  try {
    const config = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'vercel.json'), 'utf8')) as {
      redirects?: Array<{ source: string; destination: string }>;
      rewrites?: Array<{ source: string; destination: string }>;
    };
    const redirects = new Map((config.redirects ?? []).map((r) => [r.source, r.destination]));
    const rewriteRegexes = (config.rewrites ?? []).map((r) => {
      const pattern = r.source.replace(/:[A-Za-z0-9_]+\(([^)]+)\)/g, '(?:$1)');
      return new RegExp(`^${pattern}$`);
    });
    return { redirects, rewriteRegexes };
  } catch {
    return { redirects: new Map(), rewriteRegexes: [] };
  }
}

function shouldCheckHtmlRoute(req: IncomingMessage): string | null {
  const method = req.method?.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return null;
  const rawUrl = req.url ?? '/';
  const rawPath = rawUrl.split('?')[0] ?? '/';
  let pathname = rawPath;
  try {
    pathname = decodeURIComponent(rawPath);
  } catch {
    pathname = rawPath;
  }
  if (
    pathname.startsWith('/api/') ||
    pathname.startsWith('/assets/') ||
    pathname.startsWith('/@') ||
    pathname.startsWith('/src/') ||
    pathname.startsWith('/node_modules/') ||
    pathname.startsWith('/__')
  ) {
    return null;
  }
  if (path.posix.extname(pathname)) return null;
  const normalized = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
  return normalized;
}

function spaStatus404Plugin(): Plugin {
  const { redirects, rewriteRegexes } = loadVercelRouteMatchers();

  const isKnownRoute = (normalized: string) =>
    VALID_STATIC_ROUTES.has(normalized) || rewriteRegexes.some((re) => re.test(normalized));

  return {
    name: 'spa-status-404',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const normalized = shouldCheckHtmlRoute(req);
        if (!normalized) return next();
        const redirectTarget = redirects.get(normalized);
        if (redirectTarget) {
          res.statusCode = 301;
          res.setHeader('Location', redirectTarget);
          res.end();
          return;
        }
        if (isKnownRoute(normalized)) return next();

        const rawHtml = fs.readFileSync(path.resolve(__dirname, 'index.html'), 'utf8');
        const transformed = await server.transformIndexHtml(req.url ?? normalized, rawHtml);
        res.statusCode = 404;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(req.method?.toUpperCase() === 'HEAD' ? undefined : transformed);
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        const normalized = shouldCheckHtmlRoute(req);
        if (!normalized) return next();
        const redirectTarget = redirects.get(normalized);
        if (redirectTarget) {
          res.statusCode = 301;
          res.setHeader('Location', redirectTarget);
          res.end();
          return;
        }
        if (isKnownRoute(normalized)) return next();

        const distDir = path.resolve(__dirname, 'dist');
        const notFoundFile = path.join(distDir, '404.html');
        const fallbackFile = fs.existsSync(notFoundFile) ? notFoundFile : path.join(distDir, 'index.html');
        if (!fs.existsSync(fallbackFile)) return next();
        res.statusCode = 404;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(req.method?.toUpperCase() === 'HEAD' ? undefined : fs.readFileSync(fallbackFile));
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), liveApiDevPlugin(), spaStatus404Plugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
    dedupe: ['react', 'react-dom', 'react-router-dom'],
  },
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      'react-router-dom',
      '@tanstack/react-query',
      'zustand',
      'zustand/middleware',
      'lucide-react',
      'recharts',
    ],
  },
  build: {
    chunkSizeWarningLimit: 450,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (
            id.includes('/node_modules/react/') ||
            id.includes('/node_modules/react-dom/') ||
            id.includes('/node_modules/react-router') ||
            id.includes('/node_modules/scheduler/')
          ) {
            return 'vendor-react';
          }
          if (id.includes('/@tanstack/react-query') || id.includes('/zustand/')) {
            return 'vendor-query';
          }
          // clsx/tailwind-merge are used by the app shell (cn()) as well as
          // recharts. Without an explicit chunk Rollup parked clsx inside
          // vendor-recharts, which dragged recharts + lodash + d3 into the
          // initial modulepreload set on every page.
          if (
            id.includes('/node_modules/clsx/') ||
            id.includes('/node_modules/tailwind-merge/') ||
            id.includes('/node_modules/class-variance-authority/')
          ) {
            return 'vendor-utils';
          }
          if (id.includes('/@radix-ui/')) {
            // The shell needs tooltip/toast (and their shared primitives);
            // switch/tabs are only used by lazy routes, so they get their
            // own chunks instead of riding along in the initial preload.
            if (id.includes('/@radix-ui/react-switch/')) return 'vendor-ui-switch';
            if (id.includes('/@radix-ui/react-tabs/')) return 'vendor-ui-tabs';
            if (id.includes('/@radix-ui/react-dialog/')) return 'vendor-ui-dialog';
            return 'vendor-ui';
          }
          if (id.includes('/lucide-react/')) {
            return 'vendor-icons';
          }
          if (id.includes('/lodash/')) {
            return 'vendor-lodash';
          }
          if (id.includes('/victory-vendor/') || id.includes('/d3-')) {
            return 'vendor-d3';
          }
          if (id.includes('/recharts/') || id.includes('/recharts-scale/') || id.includes('/react-smooth/')) {
            return 'vendor-recharts';
          }
        },
      },
    },
  },
  server: {
    port: 3000,
    host: '0.0.0.0',
    allowedHosts: true,
    hmr: false,
    proxy: {
      '/api/openf1': {
        target: 'https://api.openf1.org',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api\/openf1/, '/v1'),
      },
      '/api/jolpica': {
        target: 'https://api.jolpi.ca',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api\/jolpica/, '/ergast/f1'),
      },
      '/api/weather': {
        target: 'https://api.open-meteo.com',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api\/weather/, '/v1'),
      },
      '/api/metno': {
        target: 'https://api.met.no',
        changeOrigin: true,
        headers: {
          'User-Agent': 'f1-dashboard-weather/1.0 (https://github.com/alphanorton/f1-dashboard)',
        },
        rewrite: (p) => p.replace(/^\/api\/metno/, '/weatherapi/locationforecast/2.0'),
      },
    },
  },
});