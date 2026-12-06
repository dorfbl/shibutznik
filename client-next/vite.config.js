import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// SQUADIO "Matchday" — the new client. Served under /next/ next to the
// original app (which stays at /), same origin, same API.
export default defineConfig({
  root: __dirname,
  base: "/next/",
  plugins: [react()],
  server: {
    host: "0.0.0.0",
    port: 4216,
    // Dev only: same-origin /api, proxied to whichever API you point it at.
    proxy: { "/api": process.env.SQ_API_PROXY || "http://localhost:3015" }
  },
  build: { outDir: "dist", emptyOutDir: true }
});
