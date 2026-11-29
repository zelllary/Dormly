import { defineConfig } from '@playwright/test';

try { process.loadEnvFile('config/.env'); }
catch (error) { if ((error as NodeJS.ErrnoException).code!=='ENOENT') throw error; }

export default defineConfig({
  testDir:'./tests',
  testMatch:'**/*.spec.ts',
  workers:1,
  timeout:70_000,
  use:{
    baseURL:'http://127.0.0.1:3211',
    ...(process.env.DORMLY_BROWSER==='chrome'?{channel:'chrome'}:{}),
  },
  webServer:{
    command:'node --env-file-if-exists=config/.env --import tsx tests/e2e-server.ts',
    url:'http://127.0.0.1:3211/api/v1/health/ready',
    reuseExistingServer:false,
  }
});
