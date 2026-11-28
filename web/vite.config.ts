import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const apiProxy = process.env.API_PROXY ?? "http://localhost:4000";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    proxy: {
      "/api": apiProxy,
    },
    watch: {
      usePolling: true,
    },
  },
});
