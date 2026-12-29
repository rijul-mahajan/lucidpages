import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  workers: 3,
  forbidOnly: Boolean(process.env.CI),
  use: { baseURL: "http://localhost:4173" },
  webServer: {
    command: "npx vite preview --config vite.site.config.ts --port 4173 --strictPort",
    url: "http://localhost:4173",
  },
});
