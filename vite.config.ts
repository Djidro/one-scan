// Standard TanStack Start + Vite configuration (no hosting-platform wrapper).
//
// Plugin order matters: tanstackStart() must run before viteReact().
// Hosting target: Nitro builds a Node server (`.output/server/index.mjs`) by default.
// To deploy elsewhere (Vercel, Netlify, Cloudflare, ...), set NITRO_PRESET at build
// time, e.g. `NITRO_PRESET=vercel bun run build`. See DEPLOYMENT.md.
import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsConfigPaths from "vite-tsconfig-paths";
import { nitro } from "nitro/vite";

export default defineConfig({
  plugins: [
    tsConfigPaths(),
    tanstackStart({
      // Use src/server.ts (our SSR error wrapper) as the server entry.
      server: { entry: "server" },
    }),
    nitro({ preset: "vercel" }),
    viteReact(),
    tailwindcss(),
  ],
  resolve: {
    // One copy of React and TanStack packages, otherwise context/hooks break.
    dedupe: [
      "react",
      "react-dom",
      "@tanstack/react-router",
      "@tanstack/react-query",
      "@tanstack/react-start",
    ],
  },
});
