import { defineConfig } from "vite";

export default defineConfig({
  define: { __BUILD__: JSON.stringify(parseInt(process.env.BUILD_NUMBER ?? "0", 10) || 0) },
  base: "./",
  build: {
    target: "es2022",
    sourcemap: true,
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        manualChunks: {
          babylon: ["@babylonjs/core"]
        }
      }
    }
  },
  server: { host: "0.0.0.0", watch: { ignored: ["**/*.png", "**/*.cjs", "**/*.txt", "www/**"] } }
});