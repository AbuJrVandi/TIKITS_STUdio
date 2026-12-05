import { defineConfig,devices } from '@playwright/test';
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
export default defineConfig({testDir:'tests/e2e',timeout:120_000,workers:1,use:{baseURL:'http://127.0.0.1:4317',trace:'retain-on-failure',...devices['Desktop Chrome'],...(executablePath?{launchOptions:{executablePath}}:{})},webServer:{command:'node dist/server/src/index.js',url:'http://127.0.0.1:4317/api/health',reuseExistingServer:!process.env.CI,timeout:30_000}});
