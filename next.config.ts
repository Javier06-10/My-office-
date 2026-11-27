import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // PGlite carga su .wasm con `new URL(..., import.meta.url)`: si se empaqueta, se rompe. Se deja fuera del bundle.
  // just-bash y los adaptadores de sandbox cargan dependencias nativas opcionales al vuelo: tampoco se empaquetan.
  serverExternalPackages: ["@electric-sql/pglite", "just-bash", "@ai-sdk/sandbox-just-bash", "@ai-sdk/sandbox-vercel", "@vercel/sandbox"],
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
