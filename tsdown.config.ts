import { defineConfig } from "tsdown";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    "analytics/index": "src/analytics/index.ts",
    "auth/index": "src/auth/index.ts",
    "payments/index": "src/payments/index.ts",
    "server/index": "src/server/index.ts",
  },
  format: ["esm"],
  dts: true,
  outDir: "dist",
});
