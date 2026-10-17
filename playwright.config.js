import { defineConfig } from '@playwright/test';
export default defineConfig({
    testDir: './test/browser',
    use: { channel: 'chrome', headless: true, viewport: { width: 1280, height: 1000 } },
    workers: 1,
    reporter: 'list'
});
