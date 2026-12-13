import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:5001",
        // Mimic the Hosting rewrite: the function receives the full /api/v1/... path.
        rewrite: (p) => "/demo-evidencegap/us-central1/api" + p,
        changeOrigin: true,
      },
    },
  },
});
