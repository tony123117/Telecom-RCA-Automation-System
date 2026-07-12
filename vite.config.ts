import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import path from "path";
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig({
  root: path.resolve(__dirname, "src"),
  plugins: [
    tsconfigPaths({
      projects: [path.resolve(__dirname, 'tsconfig.json')],
      ignoreConfigErrors: true,
    }),
    tailwind(),
    react(),
  ],
  build: {
    outDir: path.resolve(__dirname, "dist"),
    emptyOutDir: true,
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        manualChunks(id) {
          // React + TanStack in one chunk Ã¢â‚¬â€ must never be split
          if (
            id.includes("node_modules/react/") ||
            id.includes("node_modules/react-dom") ||
            id.includes("node_modules/scheduler") ||
            id.includes("node_modules/react-is") ||
            id.includes("node_modules/@tanstack/react-router") ||
            id.includes("node_modules/@tanstack/react-start") ||
            id.includes("node_modules/@tanstack/start") ||
            id.includes("node_modules/@tanstack/router")
          ) return "vendor-react";

          // XLSX Ã¢â‚¬â€ only loaded by the Web Worker
          if (id.includes("node_modules/xlsx")) return "vendor-xlsx";

          // Supabase Ã¢â‚¬â€ only needed for data ops
          if (id.includes("node_modules/@supabase")) return "vendor-supabase";

          // RCA logic chunks Ã¢â‚¬â€ loaded lazily at Step 3+
          if (
            id.includes("geminiClassify") ||
            id.includes("partnerClassify") ||
            id.includes("rnaParser") ||
            id.includes("textParser") ||
            id.includes("exporter")
          ) return "chunk-rca";

          // Everything else Ã¢â‚¬â€ let Vite decide (no vendor-misc)
        },
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      'node:async_hooks': path.resolve(__dirname, 'src/shims/async_hooks_browser.ts'),
      '#tanstack-start-entry': path.resolve(__dirname, 'src/start.ts'),
      '#tanstack-router-entry': path.resolve(__dirname, 'src/router.tsx'),
      '#tanstack-start-plugin-adapters': path.resolve(__dirname, 'src/start-plugin-adapters.ts'),
    },
    dedupe: ["react", "react-dom"],
  },
  optimizeDeps: {
    include: ["react", "react-dom", "@tanstack/react-router"],
    exclude: ["xlsx"],
  }
  ,
});