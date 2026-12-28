import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { fileURLToPath } from "node:url";
// 后台任务 harness 构建：agent-harness 入口 + fieldOptions 桩 alias（见 fixtures）。
export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: [
      {
        find: /.*api\/fieldOptions$/,
        replacement: fileURLToPath(
          new URL("./tests/fixtures/fieldOptions-stub.ts", import.meta.url),
        ),
      },
    ],
  },
  build: { rollupOptions: { input: "agent-harness.html" } },
});
