import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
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
      '@vercel/analytics/react',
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
          if (id.includes('/@radix-ui/')) {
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