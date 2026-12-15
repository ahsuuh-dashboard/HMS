import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import { fileURLToPath } from "node:url";

const envDir = fileURLToPath(new URL("../../", import.meta.url));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, envDir, ["API_", "WEB_"]);
  const proxy = { "/api": "http://127.0.0.1:" + (env.API_PORT || "3001") };
  const port = Number(env.WEB_PORT || 5173);
  return {
    plugins: [react(), tailwindcss()],
    envDir,
    resolve: {
      alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    },
    server: { host: "127.0.0.1", port, strictPort: true, proxy },
    preview: { host: "127.0.0.1", proxy },
  };
});
