import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig(({ mode }) => {
  const target =
    loadEnv(mode, ".", "").API_PROXY_TARGET || "http://127.0.0.1:8011";
  return {
    plugins: [react()],
    server: { proxy: { "/api": target, "/healthz": target } },
    preview: { proxy: { "/api": target, "/healthz": target } },
  };
});
