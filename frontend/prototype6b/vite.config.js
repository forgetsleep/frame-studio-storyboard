import vue from "@vitejs/plugin-vue";
export default {
  plugins: [vue()],
  publicDir: "../public",
  build: { outDir: "dist" },
  server: { host: "127.0.0.1" },
};
