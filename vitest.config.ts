import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      { test: { name: "unit", include: ["tests/unit/**/*.test.ts"], environment: "node" } },
      { test: { name: "eval", include: ["tests/evaluation/**/*.test.ts"], environment: "node", hookTimeout: 120000, testTimeout: 300000 } },
      { test: { name: "e2e", include: ["tests/e2e/**/*.test.ts"], environment: "node", hookTimeout: 120000, testTimeout: 240000, fileParallelism: false } },
      { test: { name: "integration", include: ["tests/integration/**/*.test.ts"], environment: "node", hookTimeout: 60000, testTimeout: 120000 } },
    ],
  },
});
