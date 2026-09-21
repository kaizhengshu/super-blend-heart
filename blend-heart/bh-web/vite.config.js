import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import Components from "unplugin-vue-components/vite";
import { ElementPlusResolver } from "unplugin-vue-components/resolvers";
import AutoImport from "unplugin-auto-import/vite";
import path from "node:path";

export default defineConfig({
  plugins: [
    vue(),
    // Element Plus 按需引入：模板里的 el-* 组件、v-loading 指令，以及
    // ElMessage / ElMessageBox 等函数式 API 自动引入并带上各自样式。
    Components({ resolvers: [ElementPlusResolver()], dts: false }),
    AutoImport({ resolvers: [ElementPlusResolver()], dts: false }),
  ],
  base: "/",
  server: {
    port: 5173,
    fs: { allow: [path.resolve(__dirname, "..")] },
    proxy: {
      "/api": { target: "http://127.0.0.1:8787", changeOrigin: true },
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, "index.html"),
        dev: path.resolve(__dirname, "dev.html"),
      },
    },
  },
});
