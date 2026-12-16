import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // unpdf, Node tarafında PDF okumak için kullanılıyor; bundle dışında kalsın.
  serverExternalPackages: ["unpdf"],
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
