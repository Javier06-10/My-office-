import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // PGlite carga su .wasm con `new URL(..., import.meta.url)`: si se empaqueta, se rompe. Se deja fuera del bundle.
  serverExternalPackages: ["@electric-sql/pglite"],
  output: "standalone",
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
