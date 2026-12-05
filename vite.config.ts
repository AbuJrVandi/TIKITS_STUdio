import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
export default defineConfig({ plugins: [react(), tailwindcss()], publicDir: 'assets', server: { port: 5173, strictPort: true, proxy: { '/api': 'http://127.0.0.1:4317' } }, build: { outDir: 'dist/client' } });
