import { defineConfig } from "@playwright/test";

const channel = process.env.PLAYWRIGHT_CHANNEL;
const liveAdministration = process.env.MEDAXIS_ADMIN_SMOKE === "1";

export default defineConfig({
  testDir: "./tests",
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:5176",
    ...(channel ? { channel } : {}),
    screenshot: "only-on-failure",
  },
  webServer: [
    ...(liveAdministration
      ? [
          {
            command: "node --import tsx ../api/test-fixtures/admin-smoke.ts",
            url: "http://127.0.0.1:3199/api/v1/ready",
            timeout: 90_000,
          },
        ]
      : []),
    {
      command: "npm run dev -- --port 5176 --bypass-lock",
      url: "http://127.0.0.1:5176/design-system",
      timeout: 30_000,
      ...(liveAdministration ? { env: { API_PORT: "3199" } } : {}),
    },
  ],
});
