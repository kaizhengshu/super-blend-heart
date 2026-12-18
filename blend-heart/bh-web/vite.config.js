import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import Components from "unplugin-vue-components/vite";
import { ElementPlusResolver } from "unplugin-vue-components/resolvers";
import AutoImport from "unplugin-auto-import/vite";
import path from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

function gzipHashedAssets() {
  return {
    name: "bh-gzip-hashed-assets",
    apply: "build",
    enforce: "post",
    writeBundle({ dir }, bundle) {
      // Vite injects module preload code during generateBundle; use the final bytes.
      if (!dir) return;
      for (const file of Object.values(bundle)) {
        if (!/^assets\/[^/]+-[A-Za-z0-9_-]{8,}\.(?:js|css)$/.test(file.fileName)) continue;
        const fullPath = path.join(dir, file.fileName);
        const body = readFileSync(fullPath);
        const source = gzipSync(body);
        if (source.length < body.length) writeFileSync(fullPath + ".gz", source);
      }
    },
  };
}

export default defineConfig({
  plugins: [
    vue(),
    gzipHashedAssets(),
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
