import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

// Two pages: the landing site at / and the app at /app/.
// Same origin, so the app's IndexedDB/localStorage library is unaffected.
export default defineConfig({
  plugins: [
    react(),
    {
      // dev only: /app → /app/ (static hosts do this on their own)
      name: 'app-trailing-slash',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url === '/app' || req.url?.startsWith('/app?') || req.url?.startsWith('/app#')) {
            res.statusCode = 301;
            res.setHeader('Location', '/app/' + req.url.slice(4));
            return res.end();
          }
          next();
        });
      },
    },
  ],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        app: resolve(__dirname, 'app/index.html'),
      },
    },
  },
})
