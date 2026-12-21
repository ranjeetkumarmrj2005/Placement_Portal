import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const LOCAL_PROXY_TARGET = 'http://127.0.0.1:3001';
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

function assertLoopbackDevProxyTarget(rawTarget: string | undefined): string {
  if (!rawTarget || rawTarget.trim() === '') return LOCAL_PROXY_TARGET;
  const parsed = new URL(rawTarget.trim());
  const normalizedHost = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!LOOPBACK_HOSTS.has(normalizedHost)) {
    throw new Error(
      `SECURITY_VIOLATION: Vite dev /api proxy target must stay on loopback; got "${rawTarget}".`,
    );
  }
  return parsed.origin;
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    allowedHosts: ['127.0.0.1', 'localhost'],
    proxy: {
      '/api': {
        target: assertLoopbackDevProxyTarget(process.env.VITE_API_PROXY_TARGET),
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    // Emit hidden maps for private diagnostics without exposing sourceMappingURL publicly
    sourcemap: 'hidden',
  },
});
