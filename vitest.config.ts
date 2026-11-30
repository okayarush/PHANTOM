import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@phantom/domain": path.resolve(__dirname, "packages/domain/src/index.ts"),
      "@phantom/db": path.resolve(__dirname, "packages/db/src/index.ts"),
      "@phantom/privacy": path.resolve(__dirname, "packages/privacy/src/index.ts"),
      "@phantom/evidence": path.resolve(__dirname, "packages/evidence/src/index.ts"),
      "@phantom/safety": path.resolve(__dirname, "packages/safety/src/index.ts"),
      "@phantom/connectors": path.resolve(__dirname, "packages/connectors/src/index.ts"),
      "@phantom/resolution": path.resolve(__dirname, "packages/resolution/src/index.ts"),
      "@phantom/graph": path.resolve(__dirname, "packages/graph/src/index.ts"),
      "@phantom/rfm": path.resolve(__dirname, "packages/rfm/src/index.ts"),
      "@phantom/ala": path.resolve(__dirname, "packages/ala/src/index.ts"),
      "@phantom/controls": path.resolve(__dirname, "packages/controls/src/index.ts"),
      "@phantom/incident-signals": path.resolve(__dirname, "packages/incident-signals/src/index.ts"),
      "@phantom/threat-scenarios": path.resolve(__dirname, "packages/threat-scenarios/src/index.ts"),
      "@phantom/recommendations": path.resolve(__dirname, "packages/recommendations/src/index.ts"),
      "@phantom/observability": path.resolve(__dirname, "packages/observability/src/index.ts"),
      "@phantom/integrations": path.resolve(__dirname, "packages/integrations/src/index.ts"),
      "@phantom/synthesis": path.resolve(__dirname, "packages/synthesis/src/index.ts"),
      "@phantom/workers": path.resolve(__dirname, "apps/workers/src/index.ts"),
      "@phantom/api": path.resolve(__dirname, "apps/api/src/index.ts")
    }
  },
  test: {
    include: ["tests/**/*.test.ts", "packages/**/*.test.ts"],
    environment: "node",
    globals: false,
    testTimeout: 15000
  }
});
