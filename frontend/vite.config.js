import localVoices from "./localVoices.js";
import vue from "@vitejs/plugin-vue";
const server = {
  host: "127.0.0.1",
  port: 5200,
  strictPort: true,
  proxy: { "/api": "http://127.0.0.1:18950" },
};
export default {
  optimizeDeps: { include: ["mediabunny"] },
  plugins: [vue(), localVoices],
  base: "./",
  server,
  preview: server,
};
