import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Em desenvolvimento, o Vite serve a SPA e repassa /api (REST e WebSocket)
// para o `wrangler dev` (seção 15 do LLD).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": { target: "http://localhost:8787", ws: true },
    },
  },
});
