import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiPort = Number(process.env.API_PORT || 3101);

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': `http://127.0.0.1:${apiPort}` },
    // Build output and data change while the dev server runs (npm run package, SQLite files); don't watch them.
    watch: { ignored: ['**/build/**', '**/release/**', '**/dist/**', '**/data/**'] }
  },
  build: { outDir: 'dist' },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // Tests pin the planner's name and time zone; the app itself takes them from the computer.
    env: { PLANNER_NAME: 'Bernard', PLANNER_TIME_ZONE: 'Asia/Singapore' },
    pool: 'forks'
  }
} as Parameters<typeof defineConfig>[0]);
